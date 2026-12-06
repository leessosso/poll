import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CHOICE_OPTIONS_TOO_FEW,
  MIN_CHOICE_OPTIONS,
  finalizeChoiceOptions,
} from '../src/lib/poll-form.ts';

test('빈 선택지와 공백만 있는 칸을 빼고 내용을 남긴다', () => {
  assert.deepEqual(finalizeChoiceOptions(['치킨', '  피자  ', '', '   ', '떡볶이']), [
    '치킨',
    '피자',
    '떡볶이',
  ]);
});

test('모두 비어 있으면 빈 배열을 돌려준다', () => {
  assert.deepEqual(finalizeChoiceOptions(['', '  ']), []);
});

test('선택지는 내용을 채운 것이 최소 2개여야 한다', () => {
  assert.equal(MIN_CHOICE_OPTIONS, 2);
  assert.equal(finalizeChoiceOptions(['치킨', '']).length < MIN_CHOICE_OPTIONS, true);
  assert.equal(finalizeChoiceOptions(['치킨', '피자', '']).length >= MIN_CHOICE_OPTIONS, true);
  assert.match(CHOICE_OPTIONS_TOO_FEW, /2개 이상/);
});
