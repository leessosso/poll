import { useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  CHOICE_OPTIONS_TOO_FEW,
  MIN_CHOICE_OPTIONS,
  POLL_PRESETS,
  finalizeChoiceOptions,
  type PollPreset,
  type PollPresetId,
} from '../lib/poll-form';
import { createPoll } from '../lib/vote-service';
import type { EligibilityMode, MajorityBase, Poll, PollType, WinRule } from '../types';

interface CreatePollFormProps {
  onClose: () => void;
  editPoll?: Poll;
}

export default function CreatePollForm({ onClose, editPoll }: CreatePollFormProps) {
  const isEdit = !!editPoll;

  const [title, setTitle] = useState(editPoll?.title ?? '');
  const [type, setType] = useState<PollType>(editPoll?.type ?? 'yesno');
  // 새 투표는 입장 코드(roster)만 만든다. 예전에 만든 open/attendance 투표는 수정 시 방식을 유지한다.
  const eligibilityMode: EligibilityMode = editPoll?.eligibilityMode ?? 'roster';
  const [allowAbstain, setAllowAbstain] = useState(editPoll?.allowAbstain ?? true);
  const [eventId, setEventId] = useState(editPoll?.eventId ?? 'elder-vote');
  const [durationMinutes, setDurationMinutes] = useState(
    Math.max(1, Math.round((editPoll?.durationSeconds ?? 120) / 60)),
  );
  const [options, setOptions] = useState<string[]>(
    editPoll?.type === 'choice' ? editPoll.options : ['', '']
  );
  const [useQuorum, setUseQuorum] = useState(Boolean(editPoll?.quorumTarget));
  const [quorumTarget, setQuorumTarget] = useState(
    editPoll?.quorumTarget ? String(editPoll.quorumTarget) : '',
  );
  const [passPercent, setPassPercent] = useState(
    editPoll?.passRatio ? String(Math.round(editPoll.passRatio * 100)) : '50',
  );
  const [winRule, setWinRule] = useState<WinRule>(editPoll?.winRule ?? 'plurality');
  // 새 투표는 참석 인원 기준(기권·미투표는 반대). 필드가 없는 예전 투표는 기권 제외를 유지한다.
  const [majorityBase, setMajorityBase] = useState<MajorityBase>(
    editPoll ? (editPoll.majorityBase ?? 'excludeAbstain') : 'attendees',
  );
  const [presetId, setPresetId] = useState<PollPresetId | null>(null);
  const [loading, setLoading] = useState(false);

  const applyPreset = (preset: PollPreset) => {
    setPresetId(preset.id);
    setType(preset.type);
    setWinRule(preset.winRule);
    setMajorityBase(preset.majorityBase);
    setPassPercent(String(preset.passPercent));
    setUseQuorum(false);
    if (!title.trim() && preset.id === 'president') setTitle('회장 선출');
  };
  const activePreset = POLL_PRESETS.find((preset) => preset.id === presetId);
  const showsBase = type === 'yesno' || winRule === 'majority';
  const [error, setError] = useState('');

  const addOption = () => setOptions([...options, '']);
  const removeOption = (i: number) => {
    if (options.length <= MIN_CHOICE_OPTIONS) return;
    setOptions(options.filter((_, idx) => idx !== i));
  };
  const updateOption = (i: number, val: string) =>
    setOptions(options.map((o, idx) => (idx === i ? val : o)));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const choiceOptions = type === 'choice' ? finalizeChoiceOptions(options) : [];
    if (type === 'choice' && choiceOptions.length < MIN_CHOICE_OPTIONS) {
      setError(CHOICE_OPTIONS_TOO_FEW);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const nextAllowAbstain = eligibilityMode === 'roster' && type === 'yesno' ? true : allowAbstain;
      const finalOptions =
        type === 'yesno'
          ? nextAllowAbstain
            ? ['찬성', '반대', '기권']
            : ['찬성', '반대']
          : choiceOptions;
      const durationSeconds = durationMinutes * 60;
      const parsedQuorum = useQuorum ? Number(quorumTarget) : 0;
      const parsedPassRatio = Number(passPercent) / 100;

      const quorumFields: { quorumTarget?: number; passRatio?: number } = {};
      if (type === 'yesno') {
        quorumFields.passRatio = Number.isFinite(parsedPassRatio) && parsedPassRatio > 0 ? parsedPassRatio : 0.5;
        if (useQuorum && Number.isFinite(parsedQuorum) && parsedQuorum > 0) {
          quorumFields.quorumTarget = parsedQuorum;
        }
      }
      const ruleFields = {
        winRule: type === 'choice' ? winRule : undefined,
        majorityBase,
      };

      if (isEdit && editPoll) {
        await updateDoc(doc(db, 'polls', editPoll.id), {
          title: title.trim(),
          type,
          options: finalOptions,
          eligibilityMode,
          allowAbstain: nextAllowAbstain,
          eventId: eligibilityMode === 'attendance' ? eventId.trim() : '',
          durationSeconds,
          quorumTarget: quorumFields.quorumTarget ?? null,
          passRatio: quorumFields.passRatio ?? null,
          winRule: ruleFields.winRule ?? null,
          majorityBase: ruleFields.majorityBase,
        });
      } else {
        await createPoll({
          title: title.trim(),
          type,
          options: finalOptions,
          eligibilityMode,
          allowAbstain: nextAllowAbstain,
          eventId: eligibilityMode === 'attendance' ? eventId.trim() : '',
          durationSeconds,
          ...quorumFields,
          ...ruleFields,
        });
      }
      onClose();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center">
      <div className="flex min-h-0 max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-surface shadow-xl border border-border">
        <h2 className="px-6 pt-6 pb-4 text-xl font-bold text-gray-800">
          {isEdit ? '투표 수정' : '새 투표 만들기'}
        </h2>
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="space-y-4 overflow-y-auto px-6 pb-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">투표 주제</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="예) 2025년 수련회 장소 결정"
              className="w-full border border-gray-300 rounded-lg px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/35"
              required
            />
          </div>

          {!isEdit && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">빠른 설정</label>
              <div className="grid grid-cols-2 gap-2">
                {POLL_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className={`min-h-11 rounded-lg px-2 py-2 text-sm font-medium border transition-colors ${
                      presetId === preset.id
                        ? 'bg-primary text-white border-primary'
                        : 'bg-surface text-primary border-primary/25 hover:bg-primary-soft'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              {activePreset?.hint && <p className="mt-1 text-xs text-gray-500">{activePreset.hint}</p>}
            </div>
          )}

          {isEdit && eligibilityMode !== 'roster' && (
            <p className="text-sm text-gray-500">
              이 투표는 {eligibilityMode === 'attendance' ? 'QR 출석 인증' : '누구나 참여'} 방식입니다.
              새 투표는 입장 코드 방식으로만 만들 수 있어요.
            </p>
          )}

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">투표 유형</label>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setType('yesno')}
                className={`flex-1 py-2.5 rounded-lg text-sm font-medium border transition-colors ${
                  type === 'yesno'
                    ? 'bg-primary-soft text-primary border-primary/25'
                    : 'bg-surface text-muted border-border'
                }`}
              >
                찬반 투표
              </button>
              <button
                type="button"
                onClick={() => setType('choice')}
                className={`flex-1 py-2.5 rounded-lg text-sm font-medium border transition-colors ${
                  type === 'choice'
                    ? 'bg-primary-soft text-primary border-primary/25'
                    : 'bg-surface text-muted border-border'
                }`}
              >
                다중 선택
              </button>
            </div>
          </div>

          {type === 'yesno' && eligibilityMode === 'roster' && (
            <p className="text-sm text-gray-500">
              시작 전까지 입장 코드로 들어온 기기가 이번 투표 대상입니다. 제한시간까지 선택하지 않은 표는 기권으로 집계되고, 누가 무엇을 골랐는지는 저장되지 않습니다.
            </p>
          )}

          {type === 'yesno' && eligibilityMode !== 'roster' && (
            <>
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={allowAbstain}
                  onChange={(e) => setAllowAbstain(e.target.checked)}
                  className="w-4 h-4"
                />
                기권 선택지를 포함합니다
              </label>
            </>
          )}

          {type === 'yesno' && (
            <>
              <div className="border border-gray-200 rounded-lg p-3 space-y-3">
                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <input
                    type="checkbox"
                    checked={useQuorum}
                    onChange={(e) => setUseQuorum(e.target.checked)}
                    className="w-4 h-4"
                  />
                  정족수(최소 참여 인원) 설정
                </label>
                {useQuorum && (
                  <input
                    type="number"
                    min={1}
                    value={quorumTarget}
                    onChange={(e) => setQuorumTarget(e.target.value)}
                    placeholder="예) 30 (명)"
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/35"
                  />
                )}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    가결 기준 (찬성 비율 %)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={passPercent}
                    onChange={(e) => setPassPercent(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/35"
                  />
                  <p className="text-xs text-gray-400 mt-1">
                    50은 과반(절반 초과), 67은 2/3(올림)입니다.
                  </p>
                </div>
              </div>
            </>
          )}

          {type === 'choice' && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">당선 기준</label>
              <Segment
                value={winRule}
                onChange={setWinRule}
                items={[
                  { value: 'plurality', label: '최다 득표' },
                  { value: 'majority', label: '과반 필요' },
                ]}
              />
              {winRule === 'majority' && (
                <p className="text-xs text-gray-400 mt-1">과반 득표자가 없으면 마감 후 결선 투표를 만들 수 있어요.</p>
              )}
            </div>
          )}

          {showsBase && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">과반 계산</label>
              <Segment
                value={majorityBase}
                onChange={setMajorityBase}
                items={[
                  { value: 'attendees', label: '참석 인원 기준' },
                  { value: 'excludeAbstain', label: '기권 제외' },
                ]}
              />
              <p className="text-xs text-gray-400 mt-1">
                {majorityBase === 'attendees'
                  ? '시작할 때 입장한 전원이 분모예요. 기권·미투표는 반대로 셉니다.'
                  : '기권을 뺀 표만으로 계산합니다.'}
              </p>
            </div>
          )}

          {eligibilityMode === 'roster' && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">제한시간(분)</label>
              <input
                type="number"
                min={1}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/35"
                required
              />
            </div>
          )}

          {eligibilityMode === 'attendance' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">행사 ID</label>
                <input
                  type="text"
                  value={eventId}
                  onChange={(e) => setEventId(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/35"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">제한시간(분)</label>
                <input
                  type="number"
                  min={1}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/35"
                  required
                />
              </div>
            </div>
          )}

          {type === 'choice' && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">선택지</label>
              <div className="space-y-2">
                {options.map((opt, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={opt}
                      onChange={(e) => updateOption(i, e.target.value)}
                      placeholder={`선택지 ${i + 1}`}
                      className="min-w-0 flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/35"
                    />
                    {options.length > MIN_CHOICE_OPTIONS && (
                      <button
                        type="button"
                        onClick={() => removeOption(i)}
                        aria-label={`${i + 1}번 선택지 삭제`}
                        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-base font-semibold text-red-600"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={addOption}
                className="mt-2 text-sm text-primary hover:text-primary-hover font-medium"
              >
                + 선택지 추가
              </button>
              <p className="mt-1 text-xs text-gray-400">
                빈 선택지는 만들 때 빠집니다. 선택지는 2개 이상이어야 합니다.
              </p>
            </div>
          )}

          {error && (
            <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-sm text-red-600 break-all">
              {error}
            </div>
          )}

          </div>
          <div className="flex gap-3 border-t border-gray-100 px-6 py-4">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 border border-gray-300 rounded-xl text-gray-600 font-medium hover:bg-gray-50"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 py-3 bg-primary text-white rounded-xl font-medium hover:bg-primary-hover disabled:opacity-50 shadow-sm"
            >
              {loading ? (isEdit ? '저장 중...' : '생성 중...') : isEdit ? '저장' : '만들기'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function Segment<T extends string>({
  value,
  onChange,
  items,
}: {
  value: T;
  onChange: (next: T) => void;
  items: Array<{ value: T; label: string }>;
}) {
  return (
    <div className="flex gap-2">
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          onClick={() => onChange(item.value)}
          className={`flex-1 min-h-11 py-2 rounded-lg text-sm font-medium border transition-colors ${
            value === item.value ? 'bg-primary-soft text-primary border-primary/25' : 'bg-surface text-muted border-border'
          }`}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
