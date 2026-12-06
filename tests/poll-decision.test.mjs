import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getAttendeeCount,
  getPollVerdict,
  getThreshold,
  pickRunoff,
  rankChoices,
  requiredVotes,
  runoffTitle,
  thresholdText,
} from '../src/lib/poll-decision.ts';
import { POLL_PRESETS } from '../src/lib/poll-form.ts';

function poll(overrides = {}) {
  return {
    id: 'p1',
    title: '회장 선출',
    type: 'choice',
    options: ['가', '나', '다'],
    status: 'closed',
    createdAt: 1,
    results: {},
    castCount: 0,
    showResults: true,
    eligibilityMode: 'roster',
    allowAbstain: true,
    ...overrides,
  };
}

test('과반은 절반을 넘는 수다: 120명 61표, 121명 61표, 1명 1표, 2명 2표', () => {
  assert.equal(requiredVotes(120), 61);
  assert.equal(requiredVotes(121), 61);
  assert.equal(requiredVotes(122), 62);
  assert.equal(requiredVotes(1), 1);
  assert.equal(requiredVotes(2), 2);
  assert.equal(requiredVotes(0), 0);
});

test('2/3 는 올림이고 66·67% 입력도 2/3 로 본다', () => {
  assert.equal(requiredVotes(120, 2 / 3), 80);
  assert.equal(requiredVotes(100, 2 / 3), 67);
  assert.equal(requiredVotes(121, 0.67), 81);
  assert.equal(requiredVotes(121, 0.66), 81);
  assert.equal(requiredVotes(10, 0.6), 6);
});

test('단일 후보 찬반: 120명 중 찬성 55 반대 30 기권 35 는 참석 기준 부결', () => {
  const p = poll({
    type: 'yesno',
    options: ['찬성', '반대', '기권'],
    passRatio: 0.5,
    majorityBase: 'attendees',
    attendeeCount: 120,
    castCount: 120,
    results: { 찬성: 55, 반대: 30, 기권: 35 },
  });
  const v = getPollVerdict(p);
  assert.equal(v.kind, 'rejected');
  assert.equal(v.threshold.required, 61);
  assert.match(v.detail, /참석 120명 · 과반 61표/);
  // 같은 표를 기권 제외로 보면 가결
  assert.equal(getPollVerdict({ ...p, majorityBase: 'excludeAbstain' }).kind, 'passed');
});

test('찬성이 정확히 과반 수에 닿으면 가결, 한 표 모자라면 부결 (기권·미투표는 반대)', () => {
  const base = { type: 'yesno', options: ['찬성', '반대', '기권'], passRatio: 0.5, majorityBase: 'attendees', attendeeCount: 121 };
  assert.equal(getPollVerdict(poll({ ...base, results: { 찬성: 61, 반대: 0, 기권: 60 } })).kind, 'passed');
  assert.equal(getPollVerdict(poll({ ...base, results: { 찬성: 60, 반대: 0, 기권: 61 } })).kind, 'rejected');
});

test('예전 찬반 투표(majorityBase 없음)는 찬성/(찬성+반대) >= 기준 그대로다', () => {
  const legacy = poll({ type: 'yesno', options: ['찬성', '반대', '기권'], passRatio: 0.5, results: { 찬성: 30, 반대: 30, 기권: 60 } });
  assert.equal(getPollVerdict(legacy).kind, 'passed');
  assert.match(getPollVerdict(legacy).detail, /기준 50%/);
  // 기준이 없는 예전 찬반·선택 투표는 판정을 보이지 않는다
  assert.equal(getPollVerdict(poll({ type: 'yesno', options: ['찬성', '반대'], results: { 찬성: 1 } })).kind, 'none');
  assert.equal(getPollVerdict(poll({ results: { 가: 3 } })).kind, 'none');
});

test('회장: 참석 과반이면 당선, 아니면 결선 필요와 상위 2명', () => {
  const base = { winRule: 'majority', majorityBase: 'attendees', attendeeCount: 120 };
  const win = getPollVerdict(poll({ ...base, results: { 가: 61, 나: 40, 다: 10, 기권: 9 } }));
  assert.equal(win.kind, 'elected');
  assert.equal(win.headline, '가 당선');

  const miss = getPollVerdict(poll({ ...base, results: { 가: 60, 나: 40, 다: 10, 기권: 10 } }));
  assert.equal(miss.kind, 'runoff');
  assert.equal(miss.headline, '과반 미달 — 결선 필요');
  assert.deepEqual(miss.runoff, { candidates: ['가', '나'], ambiguous: false, tied: [] });
});

test('결선 후보: 2위 동점이나 1위 3명 동점이면 자동으로 고르지 않는다', () => {
  assert.deepEqual(pickRunoff([{ option: '가', votes: 50 }, { option: '나', votes: 30 }, { option: '다', votes: 30 }]), {
    candidates: ['가'],
    ambiguous: true,
    tied: ['나', '다'],
  });
  assert.deepEqual(pickRunoff([{ option: '가', votes: 30 }, { option: '나', votes: 30 }, { option: '다', votes: 30 }]), {
    candidates: [],
    ambiguous: true,
    tied: ['가', '나', '다'],
  });
  assert.deepEqual(pickRunoff([{ option: '가', votes: 40 }, { option: '나', votes: 40 }, { option: '다', votes: 10 }]), {
    candidates: ['가', '나'],
    ambiguous: false,
    tied: [],
  });
  const v = getPollVerdict(poll({ winRule: 'majority', majorityBase: 'attendees', attendeeCount: 120, results: { 가: 50, 나: 30, 다: 30, 기권: 10 } }));
  assert.equal(v.runoff.ambiguous, true);
  assert.match(v.detail, /동점: 나, 다/);
});

test('최다 득표: 1위 동점이면 동점으로 표시한다. 기권은 후보가 아니다', () => {
  const tie = getPollVerdict(poll({ winRule: 'plurality', results: { 가: 20, 나: 20, 다: 5, 기권: 50 } }));
  assert.equal(tie.kind, 'tie');
  assert.equal(tie.headline, '동점');
  assert.match(tie.detail, /가, 나 각 20표/);
  const win = getPollVerdict(poll({ winRule: 'plurality', results: { 가: 21, 나: 20, 기권: 80 } }));
  assert.equal(win.kind, 'elected');
  assert.deepEqual(rankChoices(poll({ results: { 가: 1, 나: 3, 기권: 9 } })).map((r) => r.option), ['나', '가', '다']);
});

test('참석 인원: 마감 값 → 진행 중 번호 수 → 투표 인원 순서', () => {
  assert.equal(getAttendeeCount(poll({ attendeeCount: 118, castCount: 118 })), 118);
  assert.equal(getAttendeeCount(poll({ status: 'active', expectedCount: 125 }), 120), 120);
  assert.equal(getAttendeeCount(poll({ status: 'active', expectedCount: 125 })), 125);
  assert.equal(getAttendeeCount(poll({ castCount: 99 })), 99);
  assert.equal(getAttendeeCount(poll({ status: 'waiting' })), null);
  const t = getThreshold(poll({ status: 'active', winRule: 'majority', majorityBase: 'attendees' }), 120);
  assert.equal(thresholdText(t), '참석 120명 · 과반 61표');
  assert.equal(getThreshold(poll({ status: 'active', winRule: 'plurality', majorityBase: 'attendees' }), 120), null);
  assert.equal(getThreshold(poll({ status: 'active', winRule: 'majority', majorityBase: 'excludeAbstain' }), 120), null);
});

test('결선 제목과 프리셋', () => {
  assert.equal(runoffTitle('회장 선출'), '회장 선출 (결선)');
  const byId = Object.fromEntries(POLL_PRESETS.map((p) => [p.id, p]));
  assert.deepEqual([byId.president.type, byId.president.winRule, byId.president.majorityBase], ['choice', 'majority', 'attendees']);
  assert.deepEqual([byId.officer.type, byId.officer.winRule], ['choice', 'plurality']);
  assert.deepEqual([byId.single.type, byId.single.majorityBase, byId.single.passPercent], ['yesno', 'attendees', 50]);
  assert.ok(byId.general);
});
