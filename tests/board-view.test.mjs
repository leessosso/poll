import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardView, sortBoardLamps } from '../src/lib/board-view.ts';

const mixed = [
  { badge: 305, state: 'voted', pollId: 'p1' },
  { badge: 112, state: 'pending', pollId: 'p1' },
  { badge: 208, state: 'voted', pollId: 'p1' },
  { badge: 401, state: 'pending', pollId: 'p1' },
  { badge: 150, state: 'voted', pollId: 'p1' },
];

test('진행 중에는 미투표 번호를 앞에 두고, 그룹 안에서는 번호 오름차순이다', () => {
  assert.deepEqual(
    sortBoardLamps(mixed, 'live').map((lamp) => lamp.badge),
    [112, 401, 150, 208, 305],
  );
});

test('입장 전·마감 화면은 번호 순이다', () => {
  assert.deepEqual(
    sortBoardLamps(mixed, 'before').map((lamp) => lamp.badge),
    [112, 150, 208, 305, 401],
  );
  assert.deepEqual(
    sortBoardLamps(mixed, 'closed').map((lamp) => lamp.badge),
    [112, 150, 208, 305, 401],
  );
});

test('원본 배열은 바꾸지 않는다', () => {
  const badges = mixed.map((lamp) => lamp.badge);
  sortBoardLamps(mixed, 'live');
  assert.deepEqual(mixed.map((lamp) => lamp.badge), badges);
});

test('boardView 는 진행 중인 투표에만 미투표 우선 정렬을 쓴다', () => {
  const now = Date.now();
  const poll = {
    id: 'p1',
    title: '회장 선출',
    type: 'choice',
    options: ['가', '나'],
    status: 'active',
    createdAt: now,
    startedAt: now,
    results: {},
    castCount: 0,
    showResults: false,
    eligibilityMode: 'roster',
    allowAbstain: true,
  };
  const live = boardView([poll], mixed);
  assert.equal(live.phase, 'live');
  assert.deepEqual(live.lamps.map((lamp) => lamp.badge), [112, 401, 150, 208, 305]);

  const closed = boardView([{ ...poll, status: 'closed', closedAt: now }], mixed);
  assert.equal(closed.phase, 'closed');
  assert.deepEqual(closed.lamps.map((lamp) => lamp.badge), [112, 150, 208, 305, 401]);
});
