import type { MajorityBase, Poll, WinRule } from '../types';

/**
 * 당선·가결 판정. 집계(results)와 투표 문서 필드만으로 계산하고, 따로 읽지 않는다.
 *
 * 분모(majorityBase)
 * - 'attendees': 투표를 시작할 때 이번 투표에 들어간 인원(참석 인원). 기권과 미투표는 반대와 같다.
 * - 'excludeAbstain': 기권을 뺀 표만 센다. 필드가 없는 예전 투표의 기본값이다.
 *
 * 필요 표 수(requiredVotes)
 * - 과반(0.5): 절반을 넘는 수. floor(n/2)+1. 120명 → 61표, 121명 → 61표.
 * - 2/3: 올림. ceil(n*2/3). 66~67%를 입력해도 2/3로 본다. 120명 → 80표, 100명 → 67표.
 * - 그 밖의 비율: ceil(n*비율) 이상.
 */

export const TWO_THIRDS = 2 / 3;

export function normalizeRatio(ratio?: number | null): number {
  if (typeof ratio !== 'number' || !Number.isFinite(ratio) || ratio <= 0) return 0.5;
  if (Math.abs(ratio - TWO_THIRDS) < 0.01) return TWO_THIRDS;
  return Math.min(1, ratio);
}

export function requiredVotes(n: number, ratio: number | null | undefined = 0.5): number {
  if (!Number.isFinite(n) || n <= 0) return 0;
  const r = normalizeRatio(ratio);
  if (r === 0.5) return Math.floor(n / 2) + 1;
  if (r === TWO_THIRDS) return Math.ceil((n * 2) / 3);
  return Math.ceil(n * r - 1e-9);
}

export function ratioLabel(ratio?: number | null): string {
  const r = normalizeRatio(ratio);
  if (r === 0.5) return '과반';
  if (r === TWO_THIRDS) return '2/3';
  return `${Math.round(r * 100)}%`;
}

export function getWinRule(poll: Poll): WinRule | undefined {
  return poll.type === 'choice' ? poll.winRule : undefined;
}

/** 필드가 없는 예전 투표는 기권 제외(예전 동작)로 본다. */
export function getMajorityBase(poll: Poll): MajorityBase {
  return poll.majorityBase ?? 'excludeAbstain';
}

function sumResults(poll: Poll): number {
  return Object.values(poll.results ?? {}).reduce((sum, count) => sum + (count ?? 0), 0);
}

/**
 * 참석 인원.
 * 1) 마감 때 굳힌 attendeeCount
 * 2) 진행 중이면 현황판 번호 수(이번 투표에 들어간 입장, 제외한 번호는 빠짐)
 * 3) 진행 중 값이 없으면 투표 인원(expectedCount), 마감된 예전 투표는 총 참여(castCount, 미투표 기권 포함)
 */
export function getAttendeeCount(poll: Poll, liveCount?: number): number | null {
  if (typeof poll.attendeeCount === 'number' && poll.attendeeCount > 0) return poll.attendeeCount;
  if (typeof liveCount === 'number' && liveCount > 0) return liveCount;
  if (poll.status === 'closed') {
    const total = Math.max(poll.castCount ?? 0, sumResults(poll));
    if (total > 0) return total;
  }
  if (typeof poll.expectedCount === 'number' && poll.expectedCount > 0) return poll.expectedCount;
  return null;
}

export interface Threshold {
  attendees: number;
  required: number;
  label: string;
}

/** 참석 인원 기준 투표의 '참석 N명 · 과반 M표'. 기권 제외 기준은 마감 전엔 분모를 모르므로 없다. */
export function getThreshold(poll: Poll, liveCount?: number): Threshold | null {
  const usesAttendees =
    getMajorityBase(poll) === 'attendees' &&
    (poll.type === 'yesno' || getWinRule(poll) === 'majority');
  if (!usesAttendees) return null;
  const attendees = getAttendeeCount(poll, liveCount);
  if (!attendees) return null;
  const ratio = poll.type === 'yesno' ? poll.passRatio : 0.5;
  return { attendees, required: requiredVotes(attendees, ratio), label: ratioLabel(ratio) };
}

export function thresholdText(t: Threshold): string {
  return `참석 ${t.attendees}명 · ${t.label} ${t.required}표`;
}

export type VerdictKind =
  | 'none'
  | 'quorum-not-met'
  | 'passed'
  | 'rejected'
  | 'elected'
  | 'tie'
  | 'runoff'
  | 'no-votes';

export interface RunoffPick {
  /** 자동으로 정해지는 결선 후보. ambiguous 면 확정된 후보만 들어 있다. */
  candidates: string[];
  /** 동점이라 관리자가 골라야 한다. */
  ambiguous: boolean;
  /** 동점인 후보들 */
  tied: string[];
}

export interface PollVerdict {
  kind: VerdictKind;
  headline: string;
  detail: string;
  tone: 'pass' | 'fail' | 'warn';
  threshold?: Threshold;
  ranking?: Array<{ option: string; votes: number }>;
  runoff?: RunoffPick;
}

const NONE: PollVerdict = { kind: 'none', headline: '', detail: '', tone: 'warn' };

function quorumVerdict(poll: Poll): PollVerdict | null {
  if (!poll.quorumTarget || poll.quorumTarget <= 0) return null;
  const total = Math.max(poll.castCount ?? 0, sumResults(poll));
  if (total >= poll.quorumTarget) return null;
  return {
    kind: 'quorum-not-met',
    headline: '정족수 미달',
    detail: `참여 ${total}명 / 정족수 ${poll.quorumTarget}명`,
    tone: 'warn',
  };
}

/** 후보(기권 제외)를 득표순으로. 같은 표는 선택지 순서를 지킨다. */
export function rankChoices(poll: Poll): Array<{ option: string; votes: number }> {
  return poll.options
    .filter((option) => option !== '기권')
    .map((option, index) => ({ option, votes: poll.results?.[option] ?? 0, index }))
    .sort((a, b) => b.votes - a.votes || a.index - b.index)
    .map(({ option, votes }) => ({ option, votes }));
}

/**
 * 결선 후보. 1위 2명 동점이면 그 둘, 1위 단독이고 2위 단독이면 1·2위.
 * 1위가 3명 이상 동점이거나 2위가 동점이면 자동으로 고르지 않는다.
 */
export function pickRunoff(ranking: Array<{ option: string; votes: number }>): RunoffPick {
  if (ranking.length < 2) return { candidates: ranking.map((r) => r.option), ambiguous: false, tied: [] };
  const top = ranking[0].votes;
  const topGroup = ranking.filter((r) => r.votes === top).map((r) => r.option);
  if (topGroup.length >= 3) return { candidates: [], ambiguous: true, tied: topGroup };
  if (topGroup.length === 2) return { candidates: topGroup, ambiguous: false, tied: [] };
  const second = ranking[1].votes;
  const secondGroup = ranking.filter((r) => r.votes === second).map((r) => r.option);
  if (secondGroup.length === 1) return { candidates: [ranking[0].option, secondGroup[0]], ambiguous: false, tied: [] };
  return { candidates: [ranking[0].option], ambiguous: true, tied: secondGroup };
}

function decideYesNo(poll: Poll, liveCount?: number): PollVerdict {
  const yes = poll.results?.['찬성'] ?? 0;
  const no = poll.results?.['반대'] ?? 0;
  const abstain = poll.results?.['기권'] ?? 0;
  const counts = `찬성 ${yes} · 반대 ${no}${poll.allowAbstain ? ` · 기권 ${abstain}` : ''}`;

  if (!poll.majorityBase) {
    // 예전 투표: 찬성 / (찬성 + 반대) >= 기준. 기록된 결과가 바뀌지 않도록 그대로 둔다.
    const passRatio = poll.passRatio ?? 0.5;
    const decisive = yes + no;
    const passed = decisive > 0 && yes / decisive >= passRatio;
    return {
      kind: passed ? 'passed' : 'rejected',
      headline: passed ? '가결' : '부결',
      detail: `찬성 ${yes} · 반대 ${no} · 기준 ${Math.round(passRatio * 100)}%`,
      tone: passed ? 'pass' : 'fail',
    };
  }

  const n = poll.majorityBase === 'attendees' ? getAttendeeCount(poll, liveCount) ?? 0 : yes + no;
  const required = requiredVotes(n, poll.passRatio);
  const passed = n > 0 && yes >= required;
  const threshold: Threshold = { attendees: n, required, label: ratioLabel(poll.passRatio) };
  const base =
    poll.majorityBase === 'attendees'
      ? thresholdText(threshold)
      : `찬반 ${n}표 · ${threshold.label} ${required}표`;
  return {
    kind: passed ? 'passed' : 'rejected',
    headline: passed ? '가결' : '부결',
    detail: `${counts} · ${base}`,
    tone: passed ? 'pass' : 'fail',
    threshold,
  };
}

function decideChoice(poll: Poll, liveCount?: number): PollVerdict {
  const rule = getWinRule(poll);
  if (!rule) return NONE;
  const ranking = rankChoices(poll);
  const top = ranking[0]?.votes ?? 0;
  if (top <= 0) return { kind: 'no-votes', headline: '득표 없음', detail: '후보 득표가 없습니다', tone: 'warn', ranking };
  const topGroup = ranking.filter((r) => r.votes === top);

  if (rule === 'plurality') {
    if (topGroup.length > 1) {
      return {
        kind: 'tie',
        headline: '동점',
        detail: `${topGroup.map((r) => r.option).join(', ')} 각 ${top}표`,
        tone: 'warn',
        ranking,
        runoff: { candidates: topGroup.map((r) => r.option), ambiguous: false, tied: topGroup.map((r) => r.option) },
      };
    }
    return {
      kind: 'elected',
      headline: `${ranking[0].option} 당선`,
      detail: `최다 득표 ${top}표`,
      tone: 'pass',
      ranking,
    };
  }

  const candidateVotes = ranking.reduce((sum, r) => sum + r.votes, 0);
  const n = getMajorityBase(poll) === 'attendees' ? getAttendeeCount(poll, liveCount) ?? 0 : candidateVotes;
  const required = requiredVotes(n, 0.5);
  const threshold: Threshold = { attendees: n, required, label: '과반' };
  const base =
    getMajorityBase(poll) === 'attendees' ? thresholdText(threshold) : `유효 ${n}표 · 과반 ${required}표`;

  if (n > 0 && top >= required) {
    return {
      kind: 'elected',
      headline: `${ranking[0].option} 당선`,
      detail: `${top}표 · ${base}`,
      tone: 'pass',
      threshold,
      ranking,
    };
  }
  const runoff = pickRunoff(ranking);
  const tieNote = runoff.ambiguous ? ` · 동점: ${runoff.tied.join(', ')}` : '';
  return {
    kind: 'runoff',
    headline: '과반 미달 — 결선 필요',
    detail: `최다 ${top}표 · ${base}${tieNote}`,
    tone: 'warn',
    threshold,
    ranking,
    runoff,
  };
}

/**
 * 마감된 투표의 판정. 설정이 없는 예전 투표는 'none' 이다
 * (찬반은 정족수·가결 기준이 있을 때만, 선택 투표는 winRule 이 있을 때만).
 */
export function getPollVerdict(poll: Poll, liveCount?: number): PollVerdict {
  if (poll.type === 'yesno') {
    if (!poll.quorumTarget && poll.passRatio == null && !poll.majorityBase) return NONE;
  } else if (!getWinRule(poll)) {
    return NONE;
  }
  const quorum = quorumVerdict(poll);
  if (quorum) return quorum;
  return poll.type === 'yesno' ? decideYesNo(poll, liveCount) : decideChoice(poll, liveCount);
}

/** 결선 투표 제목 */
export function runoffTitle(title: string): string {
  return `${title} (결선)`.slice(0, 200);
}
