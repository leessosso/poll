export type PollType = 'yesno' | 'choice';
export type PollStatus = 'waiting' | 'active' | 'closed';
export type EligibilityMode = 'open' | 'roster' | 'attendance';
export type VoteChoice = '찬성' | '반대' | '기권' | string;
/** 선택 투표 당선 기준: 최다 득표 / 과반 필요 */
export type WinRule = 'plurality' | 'majority';
/** 과반 분모: 참석 인원(기권·미투표 포함) / 기권 제외 */
export type MajorityBase = 'attendees' | 'excludeAbstain';
export type ParticipationStatus = 'pending' | 'completed';
export type AttendanceSessionStatus = 'active' | 'revoked';

export interface Poll {
  id: string;
  title: string;
  type: PollType;
  options: string[];
  status: PollStatus;
  createdAt: number;
  /** 클라이언트에서 tally/current 를 읽어 채운다. 투표 문서에는 저장하지 않는다. */
  results: Record<string, number>;
  /**
   * 선택지를 드러내지 않는 참여 총원.
   * 진행 중 값은 polls/{id}/progress/current 에만 있고, 관리자 화면이 그 값을 여기에 덮어쓴다.
   * 투표 문서의 castCount 는 마감 때 굳히거나, 예전 투표에 남아 있는 값이다.
   */
  castCount: number;
  showResults: boolean;
  eligibilityMode: EligibilityMode;
  allowAbstain: boolean;
  eventId?: string;
  /** 명단 투표를 시작할 때 고정한 모임. 이 모임의 입장만 투표한다. */
  meetingId?: string;
  durationSeconds?: number;
  startedAt?: number;
  endsAt?: number;
  closedAt?: number;
  /**
   * 현장에서 확인한 인원. 이 수만큼만 투표가 집계된다.
   * 없는 예전 투표는 상한이 없다.
   */
  expectedCount?: number;
  /** 정족수: 유효 투표로 인정하기 위한 최소 참여 인원 (미설정 시 정족수 검사 안 함) */
  quorumTarget?: number;
  /** 가결 기준: 찬성 / (찬성 + 반대) 비율. 0~1. 미설정 시 과반(0.5) 기준 */
  passRatio?: number;
  /** 선택 투표 당선 기준. 없으면 판정을 표시하지 않는다(예전 투표). */
  winRule?: WinRule;
  /** 과반 분모. 없으면 'excludeAbstain'(예전 동작). 새 투표 기본값은 'attendees'. */
  majorityBase?: MajorityBase;
  /** 마감 때 굳힌 참석 인원(투표한 사람 + 미투표로 기권 처리된 사람). */
  attendeeCount?: number;
  /** 결선 투표면 원래 투표 id */
  runoffOf?: string;
}

export interface Voter {
  id: string;
  name: string;
  externalQrId?: string;
  memberNo?: string;
  active: boolean;
  createdAt: number;
}

export interface AttendanceSession {
  id: string;
  eventId: string;
  voterId: string;
  voterName: string;
  checkedInAt: number;
  expiresAt: number;
  scannerId?: string;
  status: AttendanceSessionStatus;
}

export interface VoterSession {
  sessionId: string;
  voterId: string;
  voterName: string;
  eventId: string;
  expiresAt: number;
}

/** 현장 명단에서 이름을 잡은 브라우저. 선택값은 포함하지 않는다. */
export interface RosterClaim {
  /** 입장한 모임. 새 모임이 열리면 이 입장은 더 쓰이지 않는다. */
  meetingId: string;
  voterId: string;
  voterName: string;
  claimToken: string;
  /** 현황판에 보이는 번호. 예전 입장에는 없다. */
  badge?: number;
}

/** 현황판 한 칸. 이름은 넣지 않는다. */
export interface BoardLamp {
  badge: number;
  state: 'seated' | 'pending' | 'voted';
  pollId: string;
}

export interface Participation {
  id: string;
  voterId: string;
  voterName: string;
  status: ParticipationStatus;
  completedAt?: number;
}
