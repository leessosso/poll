import { getPollVerdict, getThreshold, thresholdText } from '../lib/poll-decision';
import { getPollTotal } from '../lib/poll-utils';
import type { Poll } from '../types';
import PollCountdown from './PollCountdown';
import PollDecisionBadge, { QuorumProgress } from './PollDecisionBadge';
import ResultsBar from './ResultsBar';
import RunoffPanel from './RunoffPanel';

const STATUS_COLOR: Record<Poll['status'], string> = {
  waiting: 'bg-primary-soft text-primary',
  active: 'bg-primary-soft text-primary ring-1 ring-accent/40',
  closed: 'bg-gray-100 text-gray-500',
};

const STATUS_LABEL: Record<Poll['status'], string> = {
  waiting: '대기 중',
  active: '진행 중',
  closed: '완료',
};

interface PollAdminCardProps {
  poll: Poll;
  expanded: boolean;
  onToggle: () => void;
  onActivate?: () => void;
  onEdit?: () => void;
  onClose?: (poll: Poll) => void;
  onDelete: (poll: Poll) => void;
  onToggleResults: (poll: Poll) => void;
  /** 진행 중 참석 인원(이번 투표에 들어간 번호 수) */
  liveCount?: number;
  /** 이 투표의 결선 투표가 이미 있다 */
  runoffCreated?: boolean;
  onCreateRunoff?: (poll: Poll, candidates: string[]) => Promise<void>;
}

export default function PollAdminCard({
  poll,
  expanded,
  onToggle,
  onActivate,
  onEdit,
  onClose,
  onDelete,
  onToggleResults,
  liveCount,
  runoffCreated = false,
  onCreateRunoff,
}: PollAdminCardProps) {
  const total = getPollTotal(poll);
  const threshold = poll.status === 'waiting' ? null : getThreshold(poll, poll.status === 'active' ? liveCount : undefined);
  const verdict = poll.status === 'closed' ? getPollVerdict(poll) : null;
  const canRunoff = verdict && (verdict.kind === 'runoff' || verdict.kind === 'tie') && onCreateRunoff;

  return (
    <div className="bg-surface rounded-2xl shadow-sm border border-border overflow-hidden">
      <button onClick={onToggle} className="w-full text-left px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <span
              className={`inline-block text-xs font-medium px-2 py-0.5 rounded-full mb-1 ${STATUS_COLOR[poll.status]}`}
            >
              {STATUS_LABEL[poll.status]}
            </span>
            <p className="text-gray-800 font-semibold truncate">{poll.title}</p>
            <p className="text-xs text-gray-400 mt-0.5">
              {poll.type === 'yesno' ? '찬반' : `${poll.options.length}개 선택지`} ·{' '}
              {poll.eligibilityMode === 'attendance'
                ? 'QR 출석 인증'
                : poll.eligibilityMode === 'roster'
                  ? '현장 입장'
                  : '누구나 참여'}{' '}
              · 총 {total}표
            </p>
            {threshold && (
              <p className="text-sm font-semibold text-primary mt-1">{thresholdText(threshold)}</p>
            )}
            {verdict && verdict.kind !== 'none' && (
              <p className={`text-sm font-semibold mt-1 ${verdict.tone === 'pass' ? 'text-primary' : verdict.tone === 'fail' ? 'text-red-600' : 'text-accent'}`}>
                {verdict.headline}
              </p>
            )}
          </div>
          <span className="text-gray-400 mt-1">{expanded ? '▲' : '▼'}</span>
        </div>
      </button>

      {expanded && (
        <div className="px-5 pb-5 border-t border-gray-50 space-y-4">
          <div className="pt-4 space-y-3">
            <PollCountdown poll={poll} />
            {poll.status === 'active' && <QuorumProgress poll={poll} />}
            {poll.status === 'closed' && <PollDecisionBadge poll={poll} />}
            {canRunoff && verdict && (
              <RunoffPanel
                verdict={verdict}
                created={runoffCreated}
                onCreate={(candidates) => onCreateRunoff(poll, candidates)}
              />
            )}
          </div>
          <div className="pt-4">
            {poll.status === 'closed' ? (
              <ResultsBar poll={poll} />
            ) : poll.status === 'active' ? (
              <div className="rounded-xl border border-gray-100 bg-gray-50 px-4 py-3 text-center">
                <p className="text-2xl font-bold tabular-nums text-gray-800">
                  {poll.castCount}
                  {typeof poll.expectedCount === 'number' ? ` / ${poll.expectedCount}` : ''}표
                </p>
                <p className="text-sm text-gray-500 mt-1">
                  비밀투표라 진행 중에는 선택별 표 수를 보여 주지 않습니다. 마감 후 확인하세요.
                </p>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2">
            {poll.status === 'waiting' && onActivate && (
              <button
                onClick={onActivate}
                className="px-4 py-2 bg-primary text-white rounded-xl text-sm font-medium hover:bg-primary-hover shadow-sm"
              >
                투표 시작
              </button>
            )}
            {poll.status === 'waiting' && onEdit && (
              <button
                onClick={onEdit}
                className="px-4 py-2 bg-surface text-primary border border-primary/30 rounded-xl text-sm font-medium hover:bg-primary-soft"
              >
                수정
              </button>
            )}
            {poll.status === 'active' && onClose && (
              <button
                onClick={() => onClose(poll)}
                className="px-4 py-2 bg-surface text-gray-700 border border-border rounded-xl text-sm font-medium hover:bg-background"
              >
                투표 마감
              </button>
            )}
            {(poll.status === 'active' || poll.status === 'closed') && (
              <button
                onClick={() => onToggleResults(poll)}
                className={`px-4 py-2 rounded-xl text-sm font-medium border transition-colors ${
                  poll.showResults
                    ? 'bg-primary-soft text-primary border-primary/25'
                    : 'bg-surface text-primary border-primary/30'
                }`}
              >
                {poll.showResults ? '결과 공개 중' : '결과 공개'}
              </button>
            )}
            <button
              onClick={() => onDelete(poll)}
              className="px-4 py-2 bg-surface text-red-500 border border-red-200 rounded-xl text-sm font-medium hover:bg-red-50"
            >
              삭제
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
