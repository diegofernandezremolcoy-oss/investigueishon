'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  addAtomicCard,
  db,
  DEFAULT_SETTINGS,
  logStudySession,
  recordL1Error,
  submitCardReview,
  undoLastReview,
} from '@/db/database';
import { previewCardRatings, type RatingValue } from '@/lib/fsrs/scheduler';
import { initVoicesListener, speakEnglish } from '@/lib/speech/speechProvider';
import { L1_CATEGORY_LABELS, type L1ErrorCategory } from '@/types/domain';
import {
  CheckCircle2,
  Plus,
  RotateCcw,
  Volume2,
  XCircle,
} from 'lucide-react';

export function ReviewSessionView() {
  const settings = useLiveQuery(() => db.settings.get('default')) ?? DEFAULT_SETTINGS;
  const allCards = useLiveQuery(() => db.cards.toArray()) ?? [];

  const [answer, setAnswer] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [isCorrect, setIsCorrect] = useState<boolean | null>(null);
  const [lastReviewedCardId, setLastReviewedCardId] = useState<string | null>(null);
  const [sessionReviewedCount, setSessionReviewedCount] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  // Add card form state
  const [newWord, setNewWord] = useState('');
  const [newSentence, setNewSentence] = useState('');
  const [newMeaning, setNewMeaning] = useState('');
  const [newIpa, setNewIpa] = useState('');

  const sessionStartRef = useRef<number>(Date.now());

  useEffect(() => {
    return initVoicesListener();
  }, []);

  const dueCards = useMemo(() => {
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    return allCards
      .filter((c) => new Date(c.fsrs.due).getTime() <= endOfToday.getTime())
      .sort((a, b) => new Date(a.fsrs.due).getTime() - new Date(b.fsrs.due).getTime());
  }, [allCards]);

  const currentCard = dueCards[0] ?? null;

  const previews = useMemo(() => {
    if (!currentCard) return [];
    return previewCardRatings(currentCard.fsrs, settings.desiredRetention, new Date());
  }, [currentCard, settings.desiredRetention]);

  const handleCheckAnswer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentCard) return;

    const normalizedInput = answer.trim().toLowerCase().replace(/[.,!?]/g, '');
    const normalizedTarget = currentCard.targetWord.trim().toLowerCase().replace(/[.,!?]/g, '');
    const exact = normalizedInput === normalizedTarget;
    setIsCorrect(exact);
    setRevealed(true);
    speakEnglish(currentCard.sentence, { rate: 0.95 });
  };

  const handleRate = async (rating: RatingValue) => {
    if (!currentCard) return;
    await submitCardReview(currentCard.id, rating, new Date());

    if (rating === 1 && currentCard.l1Category) {
      await recordL1Error(
        currentCard.l1Category,
        answer.trim() || '(sin respuesta)',
        currentCard.targetWord,
        currentCard.meaningEs
      );
    }

    setLastReviewedCardId(currentCard.id);
    const nextCount = sessionReviewedCount + 1;
    setSessionReviewedCount(nextCount);

    // Log session time every review increment cleanly
    const elapsedMin = Math.max(0.5, (Date.now() - sessionStartRef.current) / 60000);
    sessionStartRef.current = Date.now();
    await logStudySession('language', elapsedMin, 1, `FSRS rating ${rating}: ${currentCard.lemma}`);

    setAnswer('');
    setRevealed(false);
    setIsCorrect(null);
    setStatusMessage(`Calificado como "${previews.find((p) => p.rating === rating)?.label}" y guardado en IndexedDB.`);
  };

  const handleUndo = async () => {
    if (!lastReviewedCardId) return;
    const restored = await undoLastReview(lastReviewedCardId);
    if (restored) {
      setStatusMessage(`Rollback FSRS aplicado: "${restored.targetWord}" volvió a su estado anterior.`);
      setLastReviewedCardId(null);
      setRevealed(false);
      setAnswer('');
    }
  };

  const handleCreateCard = async (e: React.FormEvent) => {
    e.preventDefault();
    const word = newWord.trim();
    const sent = newSentence.trim();
    if (!word || !sent) return;

    const regex = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    const clozeSentence = regex.test(sent) ? sent.replace(regex, '_______') : `${sent} (_______)`;

    await addAtomicCard({
      kind: 'cloze',
      lemma: word.toLowerCase(),
      targetWord: word,
      sentence: sent,
      clozeSentence,
      meaningEs: newMeaning.trim() || 'Significado personalizado',
      ipa: newIpa.trim() || '',
      stressPattern: '',
      ngslBand: 2,
      cefr: settings.currentCefr,
      sourceAttribution: 'Tarjeta atómica creada por el usuario',
    });

    setNewWord('');
    setNewSentence('');
    setNewMeaning('');
    setNewIpa('');
    setShowAddForm(false);
    setStatusMessage(`Tarjeta atómica "${word}" añadida a la cola FSRS.`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-white sm:text-2xl">
            Pilar 3 · Estudio Activo FSRS e Interferencia L1
          </h1>
          <p className="text-sm text-slate-400">
            Recuerdo productivo (cloze, dictado y pares mínimos IPA) · Pendientes hoy:{' '}
            <span className="font-semibold text-violet-300">{dueCards.length}</span> · Repasadas en
            sesión: <span className="font-semibold text-emerald-300">{sessionReviewedCount}</span>
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {lastReviewedCardId && (
            <button
              type="button"
              onClick={handleUndo}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs font-medium text-amber-300 transition hover:bg-amber-500/20"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Deshacer (Rollback)
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Nueva tarjeta atómica
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-200">
          {statusMessage}
        </div>
      )}

      {showAddForm && (
        <form
          onSubmit={handleCreateCard}
          className="space-y-3 rounded-2xl border border-slate-700 bg-slate-900 p-5"
        >
          <h2 className="text-sm font-semibold text-white">
            Crear tarjeta atómica (1 significado + 1 oración contextual)
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              type="text"
              required
              value={newWord}
              onChange={(e) => setNewWord(e.target.value)}
              placeholder="Palabra objetivo (ej. reliable)"
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500"
            />
            <input
              type="text"
              value={newIpa}
              onChange={(e) => setNewIpa(e.target.value)}
              placeholder="IPA opcional (ej. /rɪˈlaɪəbl/)"
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-white placeholder:text-slate-500"
            />
          </div>
          <input
            type="text"
            required
            value={newSentence}
            onChange={(e) => setNewSentence(e.target.value)}
            placeholder="Oración completa en inglés que contenga la palabra"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500"
          />
          <input
            type="text"
            value={newMeaning}
            onChange={(e) => setNewMeaning(e.target.value)}
            placeholder="Significado en español o nota contrastiva L1"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="rounded-lg px-3 py-1.5 text-xs text-slate-400 hover:text-white"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-violet-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-violet-400"
            >
              Guardar en FSRS
            </button>
          </div>
        </form>
      )}

      {!currentCard ? (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-950/20 p-8 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-400" />
          <h2 className="mt-3 text-lg font-bold text-white">
            ¡Cola FSRS al día!
          </h2>
          <p className="mt-1 text-sm text-slate-300">
            No quedan tarjetas vencidas hoy. Aprovecha para equilibrar los otros pilares: Lectura
            graduada, Shadowing o Escritura con Prompts.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-xl">
          {/* Card Metadata Badges */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full bg-violet-500/15 px-2.5 py-0.5 font-medium text-violet-300">
              {currentCard.kind === 'cloze'
                ? 'Cloze productivo'
                : currentCard.kind === 'dictation'
                  ? 'Dictado auditivo'
                  : 'Par mínimo fonético IPA'}
            </span>
            <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-slate-300">
              NGSL Banda {currentCard.ngslBand} · {currentCard.cefr}
            </span>
            {currentCard.l1Category && (
              <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-amber-300">
                L1 ES: {L1_CATEGORY_LABELS[currentCard.l1Category as L1ErrorCategory].short}
              </span>
            )}
          </div>

          {/* Prompt Area */}
          <div className="mt-5 space-y-4">
            {currentCard.kind === 'minimal_pair' && currentCard.contrastPair && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-amber-200">
                    Escucha y distingue el par mínimo:
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => speakEnglish(currentCard.targetWord, { rate: 0.85 })}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      Escuchar palabra objetivo
                    </button>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-3 font-mono text-sm">
                  <span className="rounded-lg bg-slate-900 px-3 py-1 text-slate-200">
                    {currentCard.contrastPair.wordA}{' '}
                    <span className="text-sky-300">{currentCard.contrastPair.ipaA}</span>
                  </span>
                  <span className="text-slate-500">vs</span>
                  <span className="rounded-lg bg-slate-900 px-3 py-1 text-slate-200">
                    {currentCard.contrastPair.wordB}{' '}
                    <span className="text-sky-300">{currentCard.contrastPair.ipaB}</span>
                  </span>
                </div>
              </div>
            )}

            {currentCard.kind === 'dictation' && (
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => speakEnglish(currentCard.sentence, { rate: 0.9 })}
                  className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400"
                >
                  <Volume2 className="h-4 w-4" />
                  Reproducir oración (TTS)
                </button>
                <button
                  type="button"
                  onClick={() => speakEnglish(currentCard.targetWord, { rate: 0.8 })}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-slate-200 hover:bg-slate-700"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  Solo palabra (0.8x)
                </button>
              </div>
            )}

            <p className="text-xl font-medium leading-relaxed text-white sm:text-2xl">
              {revealed ? currentCard.sentence : currentCard.clozeSentence}
            </p>

            <p className="text-sm text-slate-400">
              Pista de significado: <span className="text-slate-200">{currentCard.meaningEs}</span>
            </p>
          </div>

          {/* Productive Recall Input */}
          {!revealed ? (
            <form onSubmit={handleCheckAnswer} className="mt-6 flex flex-col gap-3 sm:flex-row">
              <input
                type="text"
                autoFocus
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                placeholder="Escribe la palabra faltante (recuerdo activo)..."
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-base text-white placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-xl bg-sky-500 px-6 py-3 text-sm font-semibold text-slate-950 transition hover:bg-sky-400"
              >
                Comprobar respuesta
              </button>
            </form>
          ) : (
            <div className="mt-6 space-y-5">
              {/* Immediate Corrective Feedback */}
              <div
                className={`rounded-xl border p-4 ${
                  isCorrect
                    ? 'border-emerald-500/40 bg-emerald-950/30'
                    : 'border-rose-500/40 bg-rose-950/30'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {isCorrect ? (
                      <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                    ) : (
                      <XCircle className="h-5 w-5 text-rose-400" />
                    )}
                    <span className="text-sm font-semibold text-white">
                      {isCorrect
                        ? '¡Recuerdo exacto!'
                        : `Respuesta esperada: "${currentCard.targetWord}" (escribiste: "${answer || 'vacío'}")`}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => speakEnglish(currentCard.sentence, { rate: 0.95 })}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    Escuchar
                  </button>
                </div>

                <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-300">
                  {currentCard.ipa && (
                    <span className="font-mono text-sky-300">IPA: {currentCard.ipa}</span>
                  )}
                  {currentCard.stressPattern && (
                    <span className="text-slate-300">Acento: {currentCard.stressPattern}</span>
                  )}
                </div>

                {currentCard.contrastPair?.tipEs && (
                  <p className="mt-2 text-xs text-amber-200">{currentCard.contrastPair.tipEs}</p>
                )}
              </div>

              {/* 4 Honest FSRS Rating Buttons */}
              <div>
                <p className="mb-2.5 text-xs text-slate-400">
                  Califica con honestidad (usa <strong className="text-rose-300">Again</strong> al
                  olvidar; usa <strong className="text-amber-300">Hard</strong> solo si recordaste
                  con esfuerzo, nunca tras un fallo):
                </p>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {previews.map((p) => {
                    const styles: Record<RatingValue, string> = {
                      1: 'border-rose-500/50 bg-rose-500/10 hover:bg-rose-500/20 text-rose-200',
                      2: 'border-amber-500/50 bg-amber-500/10 hover:bg-amber-500/20 text-amber-200',
                      3: 'border-emerald-500/50 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-200',
                      4: 'border-sky-500/50 bg-sky-500/10 hover:bg-sky-500/20 text-sky-200',
                    };
                    return (
                      <button
                        key={p.rating}
                        type="button"
                        onClick={() => handleRate(p.rating)}
                        className={`flex flex-col items-start rounded-xl border p-3 text-left transition ${styles[p.rating]}`}
                      >
                        <div className="flex w-full items-center justify-between">
                          <span className="text-sm font-bold">{p.label}</span>
                          <span className="font-mono text-xs opacity-90">{p.intervalText}</span>
                        </div>
                        <span className="mt-1 text-[11px] opacity-80">{p.shortDescEs}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
