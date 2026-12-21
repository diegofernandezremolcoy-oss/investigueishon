'use client';

import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { GRADED_SAMPLE_TEXTS } from '@/data/ngsl-seed';
import {
  addAtomicCard,
  db,
  DEFAULT_SETTINGS,
  logStudySession,
} from '@/db/database';
import { analyzeTextCoverage } from '@/lib/profiler/textProfiler';
import { speakEnglish } from '@/lib/speech/speechProvider';
import type { DictionaryCacheEntry } from '@/types/domain';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Globe,
  Plus,
  RefreshCw,
  Volume2,
  X,
} from 'lucide-react';

export function ReaderView() {
  const settings = useLiveQuery(() => db.settings.get('default')) ?? DEFAULT_SETTINGS;

  const [title, setTitle] = useState(GRADED_SAMPLE_TEXTS[0]!.title);
  const [text, setText] = useState(GRADED_SAMPLE_TEXTS[0]!.text);
  const [sourceLabel, setSourceLabel] = useState(GRADED_SAMPLE_TEXTS[0]!.source);
  const [customMode, setCustomMode] = useState(false);
  const [loadingWiki, setLoadingWiki] = useState(false);

  const [selectedWord, setSelectedWord] = useState<string | null>(null);
  const [selectedSentence, setSelectedSentence] = useState<string>('');
  const [gloss, setGloss] = useState<DictionaryCacheEntry | null>(null);
  const [loadingGloss, setLoadingGloss] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const coverage = useMemo(
    () =>
      analyzeTextCoverage(text, {
        knownBandMax: settings.estimatedNgslBand,
        extraKnownLemmas: settings.knownLemmas,
      }),
    [text, settings.estimatedNgslBand, settings.knownLemmas]
  );

  const fetchWikipedia = async (lang: 'simple' | 'en') => {
    setLoadingWiki(true);
    setToast(null);
    try {
      const res = await fetch(`/api/wikipedia?lang=${lang}`);
      if (!res.ok) throw new Error('HTTP error');
      const data = (await res.json()) as {
        title: string;
        extract: string;
        license: string;
      };
      if (data.extract) {
        setTitle(data.title);
        setText(data.extract);
        setSourceLabel(`${data.license} (${lang}.wikipedia.org)`);
        setCustomMode(false);
      }
    } catch {
      setToast('Wikipedia no disponible sin conexión; usa los textos graduados locales o pega un texto.');
    } finally {
      setLoadingWiki(false);
    }
  };

  const extractSentenceContaining = (fullText: string, word: string): string => {
    const sentences = fullText.split(/(?<=[.!?])\s+/);
    const regex = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    return sentences.find((s) => regex.test(s))?.trim() || fullText.slice(0, 140);
  };

  const handleWordClick = async (rawWord: string, lemma: string) => {
    const lookup = (lemma || rawWord).toLowerCase();
    setSelectedWord(rawWord);
    setSelectedSentence(extractSentenceContaining(text, rawWord));
    setLoadingGloss(true);
    setGloss(null);

    try {
      const cached = await db.dictionaryCache.get(lookup);
      if (cached) {
        setGloss(cached);
        setLoadingGloss(false);
        return;
      }

      const res = await fetch(`/api/dictionary?word=${encodeURIComponent(lookup)}`);
      const data = (await res.json()) as Omit<DictionaryCacheEntry, 'cachedAt'>;
      const entry: DictionaryCacheEntry = {
        word: lookup,
        ipa: data.ipa,
        audioUrl: data.audioUrl,
        partOfSpeech: data.partOfSpeech,
        definitionEn: data.definitionEn || 'Sin definición disponible.',
        example: data.example,
        collocations: data.collocations ?? [],
        source: data.source || 'Free Dictionary + Datamuse',
        cachedAt: new Date().toISOString(),
      };
      await db.dictionaryCache.put(entry);
      setGloss(entry);
    } catch {
      setGloss({
        word: lookup,
        definitionEn: 'Modo offline: puedes escuchar la pronunciación o añadirla a FSRS.',
        collocations: [],
        source: 'offline',
        cachedAt: new Date().toISOString(),
      });
    } finally {
      setLoadingGloss(false);
    }
  };

  const handleMarkKnown = async (lemma: string) => {
    const existing = (await db.settings.get('default')) ?? DEFAULT_SETTINGS;
    const nextKnown = Array.from(new Set([...existing.knownLemmas, lemma.toLowerCase()]));
    await db.settings.put({
      ...existing,
      knownLemmas: nextKnown,
      updatedAt: new Date().toISOString(),
    });
    setToast(`"${lemma}" marcada como conocida. Cobertura recalculada.`);
  };

  const handleAddToFsrs = async () => {
    if (!selectedWord || !gloss) return;
    const regex = new RegExp(
      `\\b${selectedWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`,
      'i'
    );
    const clozeSentence = regex.test(selectedSentence)
      ? selectedSentence.replace(regex, '_______')
      : `${selectedSentence} (_______)`;

    await addAtomicCard({
      kind: 'cloze',
      lemma: gloss.word,
      targetWord: selectedWord,
      sentence: selectedSentence,
      clozeSentence,
      meaningEs: gloss.definitionEn,
      ipa: gloss.ipa ?? '',
      stressPattern: '',
      ngslBand: Math.min(7, settings.estimatedNgslBand + 1),
      cefr: settings.currentCefr,
      sourceAttribution: `Lector LingoCore (${gloss.source})`,
    });
    setToast(`"${selectedWord}" añadida como tarjeta atómica FSRS en 1 clic.`);
  };

  const handleCompleteReading = async () => {
    const mins = Math.max(2, Math.round(coverage.totalTokens / 120));
    await logStudySession('input', mins, 1, `Lectura: ${title} (${coverage.coveragePercent}%)`);
    setToast(`Sesión de Input registrada (+${mins} min en Cuatro Pilares).`);
  };

  const coverageBannerStyle =
    coverage.bandStatus === 'fluent_optimal'
      ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
      : coverage.bandStatus === 'guided_optimal'
        ? 'border-sky-500/40 bg-sky-950/30 text-sky-200'
        : 'border-amber-500/50 bg-amber-950/30 text-amber-200';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-white sm:text-2xl">
            Pilar 1 · Lector Graduado con Cobertura NGSL y Glosas
          </h1>
          <p className="text-sm text-slate-400">
            Objetivo SLA: 95% lectura guiada · 98% lectura autónoma fluida. Haz clic en cualquier
            palabra para abrir su glosa multimodal.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={loadingWiki}
            onClick={() => fetchWikipedia('simple')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs font-medium text-sky-300 hover:bg-sky-500/20"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingWiki ? 'animate-spin' : ''}`} />
            Simple Wikipedia
          </button>
          <button
            type="button"
            disabled={loadingWiki}
            onClick={() => fetchWikipedia('en')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <Globe className="h-3.5 w-3.5" />
            Wikipedia EN
          </button>
          <button
            type="button"
            onClick={() => setCustomMode((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <BookOpen className="h-3.5 w-3.5" />
            {customMode ? 'Ver lector' : 'Pegar texto propio'}
          </button>
        </div>
      </div>

      {/* Graded Seed Selector */}
      <div className="flex flex-wrap gap-2">
        {GRADED_SAMPLE_TEXTS.map((sample) => (
          <button
            key={sample.id}
            type="button"
            onClick={() => {
              setTitle(sample.title);
              setText(sample.text);
              setSourceLabel(sample.source);
              setCustomMode(false);
            }}
            className={`rounded-lg border px-3 py-1.5 text-xs transition ${
              title === sample.title
                ? 'border-sky-500 bg-sky-500/20 text-sky-200'
                : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
          >
            {sample.title}
          </button>
        ))}
      </div>

      {toast && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          {toast}
        </div>
      )}

      {/* Real-time NGSL Lexical Coverage Meter */}
      <div className={`rounded-2xl border p-4 ${coverageBannerStyle}`}>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            {coverage.bandStatus === 'too_hard' ? (
              <AlertTriangle className="h-5 w-5 shrink-0 text-amber-400" />
            ) : (
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
            )}
            <div>
              <div className="text-sm font-bold">
                Cobertura léxica NGSL: {coverage.coveragePercent}% ({coverage.knownTokens}/
                {coverage.totalTokens} tokens conocidos)
              </div>
              <div className="text-xs opacity-90">
                {coverage.bandStatus === 'fluent_optimal'
                  ? 'Zona óptima de lectura fluida y aprendizaje incidental (>=98%).'
                  : coverage.bandStatus === 'guided_optimal'
                    ? 'Zona óptima de lectura guiada con glosas emergentes (95%–98%).'
                    : 'Alerta (<95%): demasiadas palabras desconocidas inducen carga cognitiva dividida. Usa Simple Wikipedia o glosas.'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCompleteReading}
            className="shrink-0 rounded-xl bg-slate-950/60 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-950"
          >
            Registrar lectura (+Input)
          </button>
        </div>
      </div>

      {/* Main Content + Gloss Pop-up Layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-white">{title}</h2>
              <p className="text-[11px] text-slate-400">{sourceLabel}</p>
            </div>
            <button
              type="button"
              onClick={() => speakEnglish(text, { rate: 0.92 })}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
            >
              <Volume2 className="h-3.5 w-3.5 text-sky-400" />
              Escuchar texto
            </button>
          </div>

          {customMode ? (
            <textarea
              rows={10}
              value={text}
              onChange={(e) => {
                setTitle('Texto pegado por el usuario');
                setSourceLabel('Análisis local en cliente');
                setText(e.target.value);
              }}
              placeholder="Pega aquí cualquier artículo en inglés para medir su cobertura NGSL en tiempo real..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 p-4 text-sm leading-relaxed text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          ) : (
            <div className="whitespace-pre-wrap text-base leading-8 text-slate-200">
              {coverage.tokens.map((tok, idx) => {
                if (!tok.isWord) {
                  return <span key={idx}>{tok.raw}</span>;
                }
                const isSelected = selectedWord === tok.raw;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleWordClick(tok.raw, tok.lemma)}
                    className={`rounded px-0.5 transition ${
                      isSelected
                        ? 'bg-sky-500 text-slate-950 font-semibold'
                        : !tok.known
                          ? 'border-b border-dashed border-amber-400/70 text-amber-200 hover:bg-amber-500/20'
                          : 'hover:bg-slate-800'
                    }`}
                  >
                    {tok.raw}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Multimodal Pop-up Gloss Panel */}
        <aside className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Glosa emergente multimodal</h3>
            {selectedWord && (
              <button
                type="button"
                onClick={() => {
                  setSelectedWord(null);
                  setGloss(null);
                }}
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {!selectedWord ? (
            <p className="mt-4 text-xs leading-relaxed text-slate-400">
              Haz clic sobre cualquier palabra del texto (especialmente las subrayadas en ámbar
              fuera de tu banda NGSL {settings.estimatedNgslBand}) para ver su IPA, audio,
              colocaciones Datamuse y añadirla a FSRS en 1 clic.
            </p>
          ) : loadingGloss ? (
            <p className="mt-4 text-xs text-sky-300">Consultando caché IndexedDB / diccionario...</p>
          ) : gloss ? (
            <div className="mt-4 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xl font-bold text-white">{selectedWord}</div>
                  {gloss.ipa && <div className="font-mono text-xs text-sky-300">{gloss.ipa}</div>}
                </div>
                <button
                  type="button"
                  onClick={() => speakEnglish(selectedWord, { rate: 0.85 })}
                  className="rounded-xl bg-slate-800 p-2.5 text-sky-300 hover:bg-slate-700"
                  aria-label="Pronunciar palabra"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs leading-relaxed text-slate-200">
                {gloss.partOfSpeech && (
                  <span className="mr-1.5 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase text-slate-400">
                    {gloss.partOfSpeech}
                  </span>
                )}
                {gloss.definitionEn}
              </div>

              {gloss.collocations.length > 0 && (
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    Colocaciones frecuentes (Datamuse)
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {gloss.collocations.map((col) => (
                      <span
                        key={col}
                        className="rounded-lg bg-slate-800 px-2 py-0.5 text-xs text-slate-300"
                      >
                        {col}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleAddToFsrs}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-violet-500 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-violet-400"
                >
                  <Plus className="h-4 w-4" />
                  Añadir a FSRS en 1 clic
                </button>
                <button
                  type="button"
                  onClick={() => handleMarkKnown(gloss.word)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  Ya la conozco (actualizar cobertura)
                </button>
              </div>

              <div className="text-[10px] text-slate-500">Fuente: {gloss.source} (caché local)</div>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
