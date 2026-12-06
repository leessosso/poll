import { useState } from 'react';
import type { PollVerdict } from '../lib/poll-decision';

interface RunoffPanelProps {
  verdict: PollVerdict;
  created: boolean;
  onCreate: (candidates: string[]) => Promise<void>;
}

/** 과반 미달·동점일 때 결선 투표 만들기. 동점이면 관리자가 후보를 고른다. */
export default function RunoffPanel({ verdict, created, onCreate }: RunoffPanelProps) {
  const ranking = verdict.ranking ?? [];
  const pick = verdict.runoff;
  const [selected, setSelected] = useState<string[]>(pick?.candidates ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!pick || ranking.length < 2) return null;
  if (created) {
    return (
      <p className="rounded-xl border border-primary/20 bg-primary-soft px-4 py-3 text-sm text-primary">
        결선 투표를 만들었어요. 대기 중 목록에서 시작하세요.
      </p>
    );
  }

  const toggle = (option: string) =>
    setSelected((prev) => (prev.includes(option) ? prev.filter((o) => o !== option) : [...prev, option]));

  const submit = async () => {
    if (selected.length < 2) {
      setError('결선 후보를 2명 이상 골라 주세요.');
      return;
    }
    const ordered = ranking.map((r) => r.option).filter((o) => selected.includes(o));
    if (!confirm(`결선 투표를 만들까요?\n후보: ${ordered.join(', ')}\n당선 기준: 최다 득표`)) return;
    setBusy(true);
    setError('');
    try {
      await onCreate(ordered);
    } catch (err) {
      setError(err instanceof Error ? err.message : '결선 투표를 만들지 못했어요.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-border bg-background p-4 space-y-3">
      <p className="text-sm font-semibold text-gray-800">결선 후보</p>
      {pick.ambiguous && (
        <p className="text-sm text-accent">동점: {pick.tied.join(', ')} — 결선에 올릴 후보를 골라 주세요.</p>
      )}
      <ul className="space-y-1.5">
        {ranking.map((r) => (
          <li key={r.option}>
            <label className="flex min-h-11 items-center gap-3 rounded-lg bg-surface px-3 py-2 border border-border">
              <input
                type="checkbox"
                checked={selected.includes(r.option)}
                onChange={() => toggle(r.option)}
                className="h-5 w-5 accent-[#1E3A8A]"
              />
              <span className="flex-1 truncate text-sm text-gray-800">{r.option}</span>
              <span className="text-sm tabular-nums text-gray-500">{r.votes}표</span>
            </label>
          </li>
        ))}
      </ul>
      {error && <p className="text-sm text-red-500">{error}</p>}
      <button
        type="button"
        onClick={() => void submit()}
        disabled={busy || selected.length < 2}
        className="w-full py-3 bg-accent text-white rounded-xl text-sm font-semibold disabled:opacity-50"
      >
        {busy ? '만드는 중...' : `결선 투표 만들기 (${selected.length}명)`}
      </button>
    </div>
  );
}
