export const MIN_CHOICE_OPTIONS = 2;

export const CHOICE_OPTIONS_TOO_FEW =
  '선택지는 내용을 채운 것이 2개 이상 필요해요. 빈 칸은 저장할 때 빠집니다.';

/** 앞뒤 공백을 지우고 빈 선택지를 빼서, 저장할 선택지만 남긴다. */
export function finalizeChoiceOptions(options: string[]): string[] {
  return options.map((option) => option.trim()).filter((option) => option.length > 0);
}

export type PollPresetId = 'president' | 'officer' | 'single' | 'general';

export interface PollPreset {
  id: PollPresetId;
  label: string;
  type: 'yesno' | 'choice';
  winRule: 'plurality' | 'majority';
  majorityBase: 'attendees' | 'excludeAbstain';
  passPercent: number;
  hint: string;
}

/** 프리셋은 입력값만 채운다. 관리자가 다시 고칠 수 있다. */
export const POLL_PRESETS: PollPreset[] = [
  {
    id: 'president',
    label: '회장 선출',
    type: 'choice',
    winRule: 'majority',
    majorityBase: 'attendees',
    passPercent: 50,
    hint: '참석 인원 과반 득표자가 당선. 없으면 상위 2명 결선.',
  },
  {
    id: 'officer',
    label: '임원 선출(복수 후보)',
    type: 'choice',
    winRule: 'plurality',
    majorityBase: 'attendees',
    passPercent: 50,
    hint: '최다 득표자가 당선.',
  },
  {
    id: 'single',
    label: '단일 후보 찬반',
    type: 'yesno',
    winRule: 'plurality',
    majorityBase: 'attendees',
    passPercent: 50,
    hint: '참석 인원 과반 찬성이면 선출. 기권·미투표는 반대로 셉니다.',
  },
  {
    id: 'general',
    label: '일반',
    type: 'yesno',
    winRule: 'plurality',
    majorityBase: 'attendees',
    passPercent: 50,
    hint: '',
  },
];
