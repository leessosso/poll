import type { Poll } from '../types';

export function getOptions(poll: Poll): string[] {
  if (poll.type === 'yesno') return poll.allowAbstain ? ['찬성', '반대', '기권'] : ['찬성', '반대'];
  return poll.options;
}

export function getPollTotal(poll: Poll): number {
  const results = poll.results ?? {};
  if (Object.keys(results).length > 0) {
    return Object.values(results).reduce((sum, count) => sum + count, 0);
  }
  return poll.castCount ?? 0;
}

export function isPollExpired(poll: Poll, now = Date.now()): boolean {
  return typeof poll.endsAt === 'number' && now >= poll.endsAt;
}

export function getDefaultDurationSeconds(poll: Partial<Poll>): number {
  return poll.durationSeconds ?? 120;
}

export function hasVoted(pollId: string): boolean {
  return localStorage.getItem(`voted_${pollId}`) === 'true';
}

export function markVoted(pollId: string): void {
  localStorage.setItem(`voted_${pollId}`, 'true');
}

export type QuorumStatus = 'not-configured' | 'met' | 'not-met';

/** 정족수(quorumTarget) 대비 현재 참여 인원 충족 여부 */
export function getQuorumStatus(poll: Poll): QuorumStatus {
  if (!poll.quorumTarget || poll.quorumTarget <= 0) return 'not-configured';
  return getPollTotal(poll) >= poll.quorumTarget ? 'met' : 'not-met';
}
