'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  addAtomicCard,
  db,
  DEFAULT_SETTINGS,
  logStudySession,
  recordL1Error,
} from '@/db/database';
import {
  detectSpeechCapabilities,
  speakEnglish,
  startEnglishRecognition,
  type SttController,
} from '@/lib/speech/speechProvider';
import {
  L1_CATEGORY_LABELS,
  type L1ErrorCategory,
  type WritingIssue,
} from '@/types/domain';
import {
  CheckCircle2,
  Eye,
  MessageSquare,
  Mic,
  MicOff,
  PenTool,
  Plus,
  Send,
  Sparkles,
  Volume2,
} from 'lucide-react';

interface ChatTurn {
  id: string;
  role: 'user' | 'tutor';
  textEn: string;
  promptHintEs?: string | null;
  revealedCorrection?: string | null;
  l1Category?: L1ErrorCategory | null;
  mode?: string;
}

const SCENARIOS = [
  'Job Interview',
  'Coffee Shop & Small Talk',
  'Mediation: Summarize an Article',
] as const;

export function OutputWorkshopView() {
  const settings = useLiveQuery(() => db.settings.get('default')) ?? DEFAULT_SETTINGS;
  const l1Errors = useLiveQuery(() => db.l1Errors.toArray()) ?? [];

  const [mode, setMode] = useState<'writing' | 'tutor'>('writing');

  // Writing workshop state
  const [draft, setDraft] = useState(
    'Is important to practice English every day. I have 25 years and I listen music, because my progress depends of daily habits.'
  );
  const [checking, setChecking] = useState(false);
  const [checkSource, setCheckSource] = useState<string | null>(null);
  const [issues, setIssues] = useState<WritingIssue[]>([]);
  const [repairInputs, setRepairInputs] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<string | null>(null);

  // Tutor chat state
  const [scenario, setScenario] = useState<string>(SCENARIOS[0]);
  const [chatInput, setChatInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [pendingRepairAttempt, setPendingRepairAttempt] = useState(1);
  const [isListening, setIsListening] = useState(false);
  const [hasStt, setHasStt] = useState(false);
  const sttRef = useRef<SttController | null>(null);

  const [messages, setMessages] = useState<ChatTurn[]>([
    {
      id: 'welcome-1',
      role: 'tutor',
      textEn:
        'Hi! Welcome to our Job Interview role-play. Tell me briefly about a project you are proud of, and why it mattered.',
      mode: 'local_sla_tutor',
    },
  ]);

  useEffect(() => {
    setHasStt(detectSpeechCapabilities().hasSTT);
    return () => {
      sttRef.current?.stop();
    };
  }, []);

  const topL1Categories = useMemo(
    () =>
      [...l1Errors]
        .sort((a, b) => b.occurrences - a.occurrences)
        .slice(0, 3)
        .map((e) => e.category),
    [l1Errors]
  );

  const handleAnalyzeWriting = async () => {
    if (!draft.trim()) return;
    setChecking(true);
    setToast(null);
    try {
      const res = await fetch('/api/languagetool', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: draft }),
      });
      const data = (await res.json()) as {
        issues?: WritingIssue[];
        source?: string;
        notice?: string;
      };
      setIssues(data.issues ?? []);
      setCheckSource(data.source ?? 'local');
      setRepairInputs({});
      if (data.notice) setToast(data.notice);
      await logStudySession('output', 3, Math.max(1, (data.issues ?? []).length), 'Taller de escritura');
    } catch {
      setToast('No se pudo analizar el texto en este momento.');
    } finally {
      setChecking(false);
    }
  };

  const handleSubmitRepair = async (issue: WritingIssue) => {
    const attemptText = (repairInputs[issue.id] ?? '').trim().toLowerCase();
    const expected = issue.replacement.trim().toLowerCase();
    const success = attemptText === expected || attemptText.includes(expected);

    if (success) {
      setIssues((prev) =>
        prev.map((it) =>
          it.id === issue.id ? { ...it, stage: 'repaired', attempts: it.attempts + 1 } : it
        )
      );
      setToast('¡Excelente autocorrección! El esfuerzo de reparación consolida la traza sintáctica.');
      return;
    }

    const nextAttempts = issue.attempts + 1;
    if (nextAttempts >= 2) {
      await recordL1Error(issue.category, issue.badText, issue.replacement, issue.explanationEs);
      setIssues((prev) =>
        prev.map((it) =>
          it.id === issue.id ? { ...it, stage: 'revealed', attempts: nextAttempts } : it
        )
      );
    } else {
      setIssues((prev) =>
        prev.map((it) => (it.id === issue.id ? { ...it, attempts: nextAttempts } : it))
      );
      setToast('Casi: vuelve a leer la pista metalingüística e inténtalo una vez más.');
    }
  };

  const handleRevealIssue = async (issue: WritingIssue) => {
    await recordL1Error(issue.category, issue.badText, issue.replacement, issue.explanationEs);
    setIssues((prev) =>
      prev.map((it) => (it.id === issue.id ? { ...it, stage: 'revealed' } : it))
    );
  };

  const handleInjectCard = async (issue: WritingIssue) => {
    await addAtomicCard({
      kind: 'cloze',
      lemma: issue.replacement.split(' ')[0]?.toLowerCase() || 'grammar',
      targetWord: issue.replacement,
      sentence: draft.replace(issue.badText, issue.replacement),
      clozeSentence: draft.replace(issue.badText, '_______'),
      meaningEs: issue.explanationEs,
      ipa: '',
      stressPattern: '',
      ngslBand: 2,
      cefr: settings.currentCefr,
      l1Category: issue.category,
      sourceAttribution: 'Inyectada desde Taller de Escritura (L1 ES)',
    });
    setToast(`Tarjeta correctiva "${issue.replacement}" inyectada en FSRS.`);
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text || sendingChat) return;

    const userTurn: ChatTurn = { id: `u-${Date.now()}`, role: 'user', textEn: text };
    setMessages((prev) => [...prev, userTurn]);
    setChatInput('');
    setSendingChat(true);

    try {
      const res = await fetch('/api/tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          scenario,
          cefr: settings.currentCefr,
          ngslBand: settings.estimatedNgslBand,
          topL1Errors: topL1Categories,
          attemptNumber: pendingRepairAttempt,
        }),
      });
      const data = (await res.json()) as {
        replyEn: string;
        hasError: boolean;
        promptHintEs?: string | null;
        revealedCorrection?: string | null;
        l1Category?: L1ErrorCategory | null;
        exampleWrong?: string;
        exampleRight?: string;
        mode?: string;
      };

      if (data.hasError && !data.revealedCorrection) {
        setPendingRepairAttempt((n) => n + 1);
      } else {
        setPendingRepairAttempt(1);
      }

      if (data.hasError && data.revealedCorrection && data.l1Category) {
        await recordL1Error(
          data.l1Category,
          data.exampleWrong || text,
          data.exampleRight || data.revealedCorrection,
          data.promptHintEs || 'Error L1 detectado en diálogo'
        );
      }

      const tutorTurn: ChatTurn = {
        id: `t-${Date.now()}`,
        role: 'tutor',
        textEn: data.replyEn,
        promptHintEs: data.promptHintEs,
        revealedCorrection: data.revealedCorrection,
        l1Category: data.l1Category,
        mode: data.mode,
      };
      setMessages((prev) => [...prev, tutorTurn]);
      speakEnglish(data.replyEn, { rate: 0.96 });
      await logStudySession('output', 2, 1, `Tutor role-play: ${scenario}`);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'tutor',
          textEn: 'Could you repeat that? Connection to the local tutor endpoint was interrupted.',
        },
      ]);
    } finally {
      setSendingChat(false);
    }
  };

  const toggleVoiceInput = () => {
    if (isListening) {
      sttRef.current?.stop();
      setIsListening(false);
      return;
    }
    const ctrl = startEnglishRecognition({
      keepAlive: true,
      onTranscript: (t) => setChatInput(t),
      onError: (err) => {
        setToast(`Voz STT: ${err}`);
        setIsListening(false);
      },
      onEnd: () => setIsListening(false),
    });
    if (ctrl) {
      sttRef.current = ctrl;
      setIsListening(true);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-white sm:text-2xl">
            Pilar 2 · Producción Forzada, LanguageTool y Tutor IA
          </h1>
          <p className="text-sm text-slate-400">
            Retroalimentación correctiva por Prompts (Lyster & Saito): pista metalingüística antes
            de revelar la solución.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-800 bg-slate-900 p-1">
          <button
            type="button"
            onClick={() => setMode('writing')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              mode === 'writing' ? 'bg-emerald-500 text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            <PenTool className="h-3.5 w-3.5" />
            Taller de Escritura
          </button>
          <button
            type="button"
            onClick={() => setMode('tutor')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              mode === 'tutor' ? 'bg-emerald-500 text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Tutor Role-Play (4 Capas)
          </button>
        </div>
      </div>

      {toast && (
        <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-200">
          {toast}
        </div>
      )}

      {mode === 'writing' ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">
                Redacción breve / Mediación (resumir y explicar en inglés)
              </h2>
              <span className="font-mono text-[11px] text-slate-400">motherTongue=es</span>
            </div>

            <textarea
              rows={8}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Escribe 3–5 oraciones en inglés o resume el texto que acabas de leer..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 p-4 text-sm leading-relaxed text-slate-100 focus:border-emerald-500 focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-400">
                {checkSource ? `Motor: ${checkSource}` : 'Proxy LanguageTool + reglas L1 locales'}
              </span>
              <button
                type="button"
                disabled={checking}
                onClick={handleAnalyzeWriting}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60"
              >
                <Sparkles className="h-4 w-4" />
                {checking ? 'Analizando...' : 'Analizar con Prompts L1'}
              </button>
            </div>
          </section>

          <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
            <h2 className="text-sm font-semibold text-white">
              Pistas de autocorrección ({issues.length})
            </h2>

            {issues.length === 0 ? (
              <p className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-400">
                Pulsa &ldquo;Analizar con Prompts L1&rdquo; para detectar interferencias del español
                (sujeto obligatorio, falsos cognados, preposiciones y morfología verbal) sin
                reescritura pasiva.
              </p>
            ) : (
              <div className="space-y-3">
                {issues.map((issue) => (
                  <div
                    key={issue.id}
                    className={`rounded-xl border p-4 ${
                      issue.stage === 'repaired'
                        ? 'border-emerald-500/40 bg-emerald-950/20'
                        : 'border-slate-800 bg-slate-950/70'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                        {L1_CATEGORY_LABELS[issue.category].short}
                      </span>
                      <span className="font-mono text-xs text-rose-300">
                        &ldquo;{issue.badText}&rdquo;
                      </span>
                    </div>

                    <p className="mt-2 text-xs leading-relaxed text-slate-200">{issue.hintEs}</p>

                    {issue.stage === 'prompted' && (
                      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                        <input
                          type="text"
                          value={repairInputs[issue.id] ?? ''}
                          onChange={(e) =>
                            setRepairInputs((prev) => ({ ...prev, [issue.id]: e.target.value }))
                          }
                          placeholder="Escribe tu autocorrección..."
                          className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={() => handleSubmitRepair(issue)}
                          className="rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
                        >
                          Verificar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRevealIssue(issue)}
                          className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Ver
                        </button>
                      </div>
                    )}

                    {issue.stage === 'repaired' && (
                      <div className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                        <CheckCircle2 className="h-4 w-4" />
                        Autocorregido con éxito: &ldquo;{issue.replacement}&rdquo;
                      </div>
                    )}

                    {issue.stage === 'revealed' && (
                      <div className="mt-3 space-y-2 rounded-lg border border-slate-800 bg-slate-900 p-3">
                        <div className="text-xs font-semibold text-emerald-300">
                          Forma óptima: &ldquo;{issue.replacement}&rdquo;
                        </div>
                        <p className="text-xs text-slate-400">{issue.explanationEs}</p>
                        <button
                          type="button"
                          onClick={() => handleInjectCard(issue)}
                          className="inline-flex items-center gap-1 rounded-lg bg-violet-500/20 px-2.5 py-1 text-[11px] font-semibold text-violet-200 hover:bg-violet-500/30"
                        >
                          <Plus className="h-3 w-3" />
                          Inyectar en FSRS
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : (
        /* 4-LAYER CONVERSATIONAL TUTOR */
        <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              {SCENARIOS.map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => {
                    setScenario(sc);
                    setPendingRepairAttempt(1);
                    setMessages([
                      {
                        id: `sc-${Date.now()}`,
                        role: 'tutor',
                        textEn: `Let's start "${sc}". Ready when you are — share your opening thought in English!`,
                      },
                    ]);
                  }}
                  className={`rounded-lg border px-3 py-1.5 text-xs ${
                    scenario === sc
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-200'
                      : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {sc}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-slate-400">
              Adaptado a {settings.currentCefr} · Banda NGSL {settings.estimatedNgslBand}
            </span>
          </div>

          <div className="max-h-96 space-y-3 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${
                    m.role === 'user'
                      ? 'bg-sky-500/20 text-sky-100 border border-sky-500/30'
                      : 'bg-slate-900 text-slate-100 border border-slate-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="leading-relaxed">{m.textEn}</p>
                    {m.role === 'tutor' && (
                      <button
                        type="button"
                        onClick={() => speakEnglish(m.textEn, { rate: 0.95 })}
                        className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-sky-300"
                        aria-label="Escuchar respuesta del tutor"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  {m.promptHintEs && (
                    <div className="mt-2 rounded-lg border border-amber-500/30 bg-amber-950/30 p-2.5 text-xs text-amber-200">
                      {m.promptHintEs}
                    </div>
                  )}
                  {m.revealedCorrection && (
                    <div className="mt-1.5 text-xs font-semibold text-emerald-300">
                      Forma recomendada: {m.revealedCorrection}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleSendChat} className="flex gap-2">
            {hasStt && (
              <button
                type="button"
                onClick={toggleVoiceInput}
                className={`rounded-xl border px-3 py-2.5 text-xs font-medium ${
                  isListening
                    ? 'border-rose-500 bg-rose-500/20 text-rose-200'
                    : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
                aria-label="Dictar por voz"
              >
                {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
            )}
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Escribe o dicta tu respuesta en inglés..."
              className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={sendingChat}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" />
              Enviar
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
