'use client';

import { useState } from 'react';
import { DIAGNOSTIC_ITEMS } from '@/data/ngsl-seed';
import { db } from '@/db/database';
import type { CEFRLevel } from '@/types/domain';
import { CheckCircle2, HelpCircle, Sparkles, X } from 'lucide-react';

interface DiagnosticModalProps {
  onClose: () => void;
  onCompleted: () => void;
}

export function DiagnosticModal({ onClose, onCompleted }: DiagnosticModalProps) {
  const [index, setIndex] = useState(0);
  const [knownByBand, setKnownByBand] = useState<Record<number, number>>({});
  const [knownLemmas, setKnownLemmas] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const current = DIAGNOSTIC_ITEMS[index];
  const progress = Math.round(((index) / DIAGNOSTIC_ITEMS.length) * 100);

  const handleAnswer = async (knowsWord: boolean) => {
    if (!current) return;

    const nextKnownByBand = { ...knownByBand };
    const nextLemmas = [...knownLemmas];
    if (knowsWord) {
      nextKnownByBand[current.band] = (nextKnownByBand[current.band] ?? 0) + 1;
      nextLemmas.push(current.lemma);
    }

    const nextIndex = index + 1;
    if (nextIndex < DIAGNOSTIC_ITEMS.length) {
      setKnownByBand(nextKnownByBand);
      setKnownLemmas(nextLemmas);
      setIndex(nextIndex);
      return;
    }

    // Compute highest band with >= 2/3 known
    setSaving(true);
    let estimatedBand = 1;
    for (let b = 1; b <= 7; b++) {
      if ((nextKnownByBand[b] ?? 0) >= 2) {
        estimatedBand = b;
      } else {
        break;
      }
    }

    const bandToCefr: Record<number, CEFRLevel> = {
      1: 'A1',
      2: 'A2',
      3: 'B1',
      4: 'B2',
      5: 'C1',
      6: 'C1',
      7: 'C2',
    };

    const existing = await db.settings.get('default');
    const mergedKnown = Array.from(new Set([...(existing?.knownLemmas ?? []), ...nextLemmas]));

    await db.settings.put({
      id: 'default',
      targetCefr: existing?.targetCefr ?? 'B2',
      currentCefr: bandToCefr[estimatedBand] ?? 'A2',
      desiredRetention: existing?.desiredRetention ?? 0.9,
      weeklyGoalMinutes: existing?.weeklyGoalMinutes ?? 240,
      knownLemmas: mergedKnown,
      estimatedNgslBand: estimatedBand,
      diagnosticCompleted: true,
      speechMode: existing?.speechMode ?? 'web_speech',
      webGpuConsent: existing?.webGpuConsent ?? false,
      updatedAt: new Date().toISOString(),
    });

    setSaving(false);
    onCompleted();
    onClose();
  };

  if (!current) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-slate-700/80 bg-slate-900 p-6 shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sky-400">
            <Sparkles className="h-5 w-5" />
            <h2 className="text-base font-semibold text-slate-100">
              Diagnóstico adaptativo NGSL (Bandas 1–7)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label="Cerrar diagnóstico"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-2 text-xs text-slate-400">
          Responde con honestidad para calibrar tu nivel MCER y el medidor de cobertura léxica (95%–98%).
        </p>

        <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            className="h-full rounded-full bg-sky-500 transition-all duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>
        <div className="mt-1.5 flex justify-between text-xs text-slate-400">
          <span>
            Ítem {index + 1} de {DIAGNOSTIC_ITEMS.length}
          </span>
          <span>
            Banda NGSL {current.band} · {current.cefr}
          </span>
        </div>

        <div className="mt-6 rounded-xl border border-slate-800 bg-slate-950/70 p-6 text-center">
          <div className="text-3xl font-bold tracking-tight text-white">{current.lemma}</div>
          <div className="mt-1 font-mono text-sm text-sky-300">{current.ipa}</div>
          <p className="mt-4 text-xs text-slate-400">
            ¿Puedes reconocer su significado en un texto y usarla en una frase sin traductor?
          </p>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => handleAnswer(false)}
            className="flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800/80 px-4 py-3 text-sm font-medium text-slate-200 transition hover:bg-slate-800"
          >
            <HelpCircle className="h-4 w-4 text-amber-400" />
            No la domino aún
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleAnswer(true)}
            className="flex items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-3 text-sm font-semibold text-slate-950 transition hover:bg-sky-400"
          >
            <CheckCircle2 className="h-4 w-4" />
            Sí, la domino
          </button>
        </div>
      </div>
    </div>
  );
}
