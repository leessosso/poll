import { getPollVerdict } from '../lib/poll-decision';
import { getPollTotal, getQuorumStatus } from '../lib/poll-utils';
import type { Poll } from '../types';

interface PollDecisionBadgeProps {
  poll: Poll;
  /** 진행 중 참석 인원(현황판 번호 수). 마감 투표는 attendeeCount 를 쓴다. */
  liveCount?: number;
}

/** 마감 후 당선·가결 판정. 기준이 없는 예전 투표는 아무것도 표시하지 않는다. */
export default function PollDecisionBadge({ poll, liveCount }: PollDecisionBadgeProps) {
  const verdict = getPollVerdict(poll, liveCount);
  if (verdict.kind === 'none') return null;
  const box =
    verdict.tone === 'pass'
      ? 'bg-primary-soft border-primary/20'
      : verdict.tone === 'fail'
        ? 'bg-red-50 border-red-200'
        : 'bg-accent/10 border-accent/30';
  const head = verdict.tone === 'pass' ? 'text-primary' : verdict.tone === 'fail' ? 'text-red-600' : 'text-accent';
  const sub = verdict.tone === 'pass' ? 'text-primary/80' : verdict.tone === 'fail' ? 'text-red-500' : 'text-gray-600';
  return (
    <div className={`rounded-xl px-4 py-3 text-center border ${box}`}>
      <p className={`font-bold ${head}`}>{verdict.headline}</p>
      <p className={`text-xs mt-1 break-keep ${sub}`}>{verdict.detail}</p>
    </div>
  );
}

/** 진행 중인 투표의 정족수 충족 현황을 실시간으로 보여준다 (선택 내용은 노출하지 않음). */
export function QuorumProgress({ poll }: PollDecisionBadgeProps) {
  if (!poll.quorumTarget) return null;
  const status = getQuorumStatus(poll);
  const total = getPollTotal(poll);
  const percent = Math.min(100, Math.round((total / poll.quorumTarget) * 100));

  return (
    <div className="rounded-xl border border-gray-100 bg-gray-50 px-4 py-3">
      <div className="flex justify-between text-xs font-medium text-gray-500 mb-1">
        <span>정족수 진행률</span>
        <span>
          {total} / {poll.quorumTarget}명
        </span>
      </div>
      <div className="w-full bg-gray-200 rounded-full h-2 overflow-hidden">
        <div
          className={`h-2 rounded-full transition-all duration-500 ${
            status === 'met' ? 'bg-green-500' : 'bg-primary/60'
          }`}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}
