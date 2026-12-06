import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { usePolls } from '../hooks/usePolls';
import { useVoterAuth } from '../hooks/useVoterAuth';
import { useRosterClaim } from '../hooks/useRosterClaim';
import { useVote } from '../hooks/useVote';
import { useVoterParticipationStatus } from '../hooks/useVoterParticipationStatus';
import { useVoterSession } from '../hooks/useVoterSession';
import ActivePollCard from '../components/ActivePollCard';
import ClosedPollCard from '../components/ClosedPollCard';
import ExitDeviceModal from '../components/ExitDeviceModal';
import RosterClaimGate from '../components/RosterClaimGate';
import VoterAuthGate from '../components/VoterAuthGate';
import { exitOwnCheckin } from '../lib/vote-service';
import { pollTitle } from '../lib/org-config';

export default function VoterPage() {
  const { ready, error } = useVoterAuth();

  if (error) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center px-4">
        <div className="bg-surface rounded-2xl shadow-sm border border-border p-8 w-full max-w-sm text-center">
          <p className="text-gray-800 font-semibold mb-2">투표 화면을 열 수 없습니다</p>
          <p className="text-sm text-gray-500">{error}</p>
        </div>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-gray-400 text-lg">불러오는 중...</div>
      </div>
    );
  }

  return <VoterScreen />;
}

function VoterScreen() {
  const { sessionId } = useParams();
  const { polls, loading } = usePolls('voter', { tallyScope: 'none' });
  const { session, loading: sessionLoading, error: sessionError } = useVoterSession(sessionId);
  const { claim, ready: claimReady, meetingOpen, clearedStaleClaim, lostBadge, saveClaim, clearClaim } = useRosterClaim();
  const { votingFor, error: voteError, handleVote } = useVote();
  const [confirmingExit, setConfirmingExit] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [exitError, setExitError] = useState('');

  const activePoll = polls.find((p) => p.status === 'active');
  const rosterPollOpen = polls.some((poll) => poll.eligibilityMode === 'roster' && poll.status !== 'closed');
  const participation = useVoterParticipationStatus(
    activePoll?.eligibilityMode === 'roster' ? activePoll : activePoll?.eligibilityMode === 'attendance' ? activePoll : null,
    activePoll?.eligibilityMode === 'roster' ? claim?.voterId ?? null : session?.voterId ?? null,
  );
  const closedPolls = polls.filter((p) => p.status === 'closed');
  const requiresAttendance = activePoll?.eligibilityMode === 'attendance';
  const requiresRoster = activePoll?.eligibilityMode === 'roster';
  // 모임이 열려 있으면 투표 전에도 코드로 입장하고, 퇴장 뒤에는 다시 코드 입력으로 돌아온다.
  const needsRosterClaim = requiresRoster || (!activePoll && (rosterPollOpen || meetingOpen));
  // 투표가 진행 중이면 퇴장 버튼을 숨긴다. 이미 던진 표는 비밀투표라 거둘 수 없다.
  const canExit = Boolean(claim) && !activePoll;

  const handleExit = async () => {
    if (!claim) return;
    setExiting(true);
    setExitError('');
    try {
      await exitOwnCheckin(claim);
      clearClaim();
      setConfirmingExit(false);
    } catch (err) {
      setExitError(err instanceof Error ? err.message : '퇴장하지 못했습니다.');
    } finally {
      setExiting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-gray-400 text-lg">불러오는 중...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="bg-primary text-white px-5 py-4 shadow">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg font-bold">{pollTitle}</h1>
            {session && (
              <p className="text-white/80 text-sm mt-1">{session.voterName}님 출석 확인 완료</p>
            )}
            {claim && (
              <p className="text-white/80 text-sm mt-1">
                {claim.badge && claim.voterName === `${claim.badge}번`
                  ? `입장 완료 · ${claim.badge}번`
                  : `${claim.voterName}님 입장 완료${claim.badge ? ` · ${claim.badge}번` : ''}`}
              </p>
            )}
          </div>
          {canExit && (
            <button
              type="button"
              onClick={() => {
                setExitError('');
                setConfirmingExit(true);
              }}
              disabled={exiting}
              className="shrink-0 border border-white/70 text-white text-sm px-3 py-1.5 rounded-lg font-medium disabled:opacity-50"
            >
              퇴장
            </button>
          )}
        </div>
      </header>

      <main className="max-w-lg mx-auto px-4 py-6 space-y-6">
        {claim?.badge ? (
          <div className="bg-surface rounded-2xl border border-border px-5 py-4 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm text-gray-500">내 번호</p>
              <Link to="/board" target="_blank" rel="noreferrer" className="text-sm font-medium text-primary">
                현황판에서 이 번호를 확인하세요
              </Link>
              <p className="text-xs text-gray-400 mt-1 leading-snug">
                연결이 끊겨 다시 입장하면 새 번호가 나옵니다. 이전 번호를 안내자에게 알려 주세요.
              </p>
            </div>
            <p className="text-4xl font-bold tabular-nums text-primary">{claim.badge}</p>
          </div>
        ) : null}
        {activePoll && requiresAttendance && !session ? (
          <VoterAuthGate loading={sessionLoading} error={sessionError} />
        ) : needsRosterClaim && !claimReady ? (
          <div className="bg-surface rounded-2xl p-8 text-center shadow-sm border border-border">
            <p className="text-gray-500 font-medium">입장 정보를 확인 중입니다</p>
          </div>
        ) : needsRosterClaim && !claim ? (
          <RosterClaimGate meetingOpen={meetingOpen} onClaimed={saveClaim} lostBadge={lostBadge} />
        ) : activePoll && requiresRoster && participation === 'loading' ? (
          <div className="bg-surface rounded-2xl p-8 text-center shadow-sm border border-border">
            <p className="text-gray-500 font-medium">투표 대상 여부를 확인 중입니다</p>
          </div>
        ) : activePoll && requiresRoster && participation === 'absent' ? (
          <div className="bg-surface rounded-2xl p-8 text-center shadow-sm border border-border">
            <p className="text-gray-800 font-semibold mb-2">이번 투표 대상에 포함되지 않았습니다</p>
            <p className="text-gray-500 text-sm">투표가 시작된 뒤에 입장한 기기는 이번 투표에 포함되지 않습니다.</p>
          </div>
        ) : activePoll ? (
          <ActivePollCard
            poll={activePoll}
            onVote={(poll, choice) => handleVote(poll, choice, session, claim)}
            voting={votingFor === activePoll.id}
            voted={
              requiresAttendance || requiresRoster
                ? participation === 'completed'
                : undefined
            }
            error={voteError}
          />
        ) : (
          <div className="bg-surface rounded-2xl p-8 text-center shadow-sm border border-border">
            <div className="text-4xl mb-3">⏳</div>
            {clearedStaleClaim && !claim ? (
              <>
                <p className="text-gray-800 font-semibold mb-2">새 모임이 시작되어 이전 입장이 해제됐어요</p>
                <p className="text-gray-500 text-sm leading-relaxed">
                  다음 투표가 시작되면 새 코드로 다시 입장해 주세요.
                </p>
              </>
            ) : (
              <>
                <p className="text-gray-500 font-medium">다음 투표를 기다려주세요</p>
                <p className="text-gray-400 text-sm mt-1">관리자가 투표를 열면 바로 나타납니다</p>
              </>
            )}
          </div>
        )}

        {closedPolls.length > 0 && (
          <section>
            <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wide mb-3">
              완료된 투표
            </h2>
            <div className="space-y-4">
              {closedPolls.map((poll) => (
                <ClosedPollCard key={poll.id} poll={poll} />
              ))}
            </div>
          </section>
        )}
      </main>
      {confirmingExit && canExit && (
        <ExitDeviceModal
          loading={exiting}
          error={exitError}
          onConfirm={() => void handleExit()}
          onCancel={() => {
            if (!exiting) setConfirmingExit(false);
          }}
        />
      )}
    </div>
  );
}
