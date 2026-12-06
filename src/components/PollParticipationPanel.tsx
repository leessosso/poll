import { useState } from 'react';
import { usePollParticipation, type SharedBoardLamps } from '../hooks/usePollParticipation';
import type { RosterCheckin } from '../hooks/useMeetingCheckins';
import { releaseMeetingCheckin } from '../lib/vote-service';
import type { Poll } from '../types';

interface PollParticipationPanelProps {
  poll: Poll;
  /** 관리자 화면의 현황판 번호. 있으면 현장 입장 투표는 participation 을 따로 구독하지 않는다. */
  boardLamps?: SharedBoardLamps;
  /** 이번 모임의 활성 입장. 있으면 미참여 번호 옆에 '제외' 버튼을 보여 준다(연결이 끊겨 남은 번호 정리용). */
  checkins?: RosterCheckin[];
}

/** 미참여 번호 행의 id(lamp_N)에서 번호를 꺼낸다. */
function badgeFromParticipantId(id: string): number | null {
  const match = /^lamp_(\d+)$/.exec(id);
  return match ? Number(match[1]) : null;
}

export default function PollParticipationPanel({ poll, boardLamps, checkins }: PollParticipationPanelProps) {
  const { pending, completed, participants, loading } = usePollParticipation(poll, boardLamps);
  const [showCompleted, setShowCompleted] = useState(false);
  const [releasingBadge, setReleasingBadge] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const total = participants.length;
  const completedCount = completed.length;
  const percent = total > 0 ? Math.round((completedCount / total) * 100) : 0;

  if (poll.eligibilityMode !== 'attendance' && poll.eligibilityMode !== 'roster') return null;

  const canExclude = poll.eligibilityMode === 'roster' && poll.status === 'active' && Boolean(checkins);

  const excludeBadge = async (badge: number) => {
    const checkin = checkins?.find((row) => row.badge === badge);
    if (!checkin) {
      setNotice({ text: `${badge}번 입장 정보를 찾지 못했습니다. 아래 '현장 입장' 목록에서 확인해 주세요.`, tone: 'error' });
      return;
    }
    if (!confirm(`${badge}번을 이번 투표에서 제외할까요?\n이 번호의 입장이 해제되고 현황판에서 사라집니다. 연결이 끊겨 새 번호로 다시 입장한 사람의 이전 번호를 정리할 때 쓰세요.`)) {
      return;
    }
    setReleasingBadge(badge);
    setNotice(null);
    try {
      await releaseMeetingCheckin(checkin.id, checkin.voterId, checkin.badge, poll);
      setNotice({ text: `${badge}번을 제외했습니다.`, tone: 'ok' });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : '제외하지 못했습니다.', tone: 'error' });
    } finally {
      setReleasingBadge(null);
    }
  };

  return (
    <div className="bg-surface rounded-2xl shadow-sm border border-border p-5 space-y-4">
      <div>
        <div className="flex justify-between items-center mb-2">
          <h3 className="font-bold text-gray-800">실시간 참여 현황</h3>
          <span className="text-sm text-gray-500">
            {loading ? '불러오는 중...' : `${completedCount} / ${total}명`}
          </span>
        </div>
        <div className="w-full bg-gray-200 rounded-full h-4 overflow-hidden">
          <div
            className="bg-primary h-4 rounded-full transition-all duration-500"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>

      {loading ? null : total === 0 ? (
        <p className="text-sm text-gray-500 bg-gray-50 rounded-lg p-3">
          {poll.eligibilityMode === 'roster'
            ? '투표 시작 전에 입장한 사람이 없습니다. 입장 코드를 입력해 입장한 뒤 투표를 시작하면 참여 현황이 표시됩니다.'
            : '아직 이 투표에 연결된 출석 세션이 없습니다. 출석 세션을 만든 뒤 투표를 시작하면 미참여 목록이 표시됩니다.'}
        </p>
      ) : pending.length === 0 ? (
        <div className="bg-green-50 text-green-700 rounded-lg p-3 font-medium text-center">
          전원 참여 완료
        </div>
      ) : (
        <div>
          <p className="text-sm font-semibold text-gray-700 mb-2">미참여 ({pending.length}명)</p>
          <div className="max-h-48 overflow-y-auto rounded-lg border border-gray-100 divide-y divide-gray-100">
            {pending.map((person) => (
              <div key={person.id} className="px-3 py-2 text-sm text-gray-700 flex items-center justify-between gap-2">
                <span>{person.voterName}</span>
                {canExclude && badgeFromParticipantId(person.id) !== null && (
                  <button
                    type="button"
                    onClick={() => void excludeBadge(badgeFromParticipantId(person.id) as number)}
                    disabled={releasingBadge !== null}
                    className="text-xs text-red-500 disabled:opacity-40"
                  >
                    {releasingBadge === badgeFromParticipantId(person.id) ? '제외 중...' : '제외'}
                  </button>
                )}
              </div>
            ))}
          </div>
          {notice && (
            <p className={`text-xs mt-2 ${notice.tone === 'ok' ? 'text-green-600' : 'text-red-500'}`}>{notice.text}</p>
          )}
        </div>
      )}

      {completed.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setShowCompleted((prev) => !prev)}
            className="text-sm font-medium text-primary"
          >
            {showCompleted ? '참여 완료 명단 숨기기' : `참여 완료 명단 보기 (${completed.length}명)`}
          </button>
          {showCompleted && (
            <div className="mt-2 max-h-36 overflow-y-auto rounded-lg border border-gray-100 divide-y divide-gray-100">
              {completed.map((person) => (
                <div key={person.id} className="px-3 py-2 text-sm text-gray-500">
                  {person.voterName} · 완료
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
