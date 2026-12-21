'use client';

import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, DEFAULT_SETTINGS } from '@/db/database';
import { forecastSevenDays } from '@/lib/fsrs/scheduler';
import {
  CEFR_GUIDED_HOURS,
  L1_CATEGORY_LABELS,
  type Pillar,
} from '@/types/domain';
import { DiagnosticModal } from './DiagnosticModal';
import {
  ArrowRight,
  BookOpen,
  Brain,
  Clock,
  Compass,
  Headphones,
  MessageSquare,
  Sparkles,
  Target,
} from 'lucide-react';

export type NavTab = 'dashboard' | 'review' | 'reader' | 'fluency' | 'output' | 'settings';

interface DashboardViewProps {
  onNavigate: (tab: NavTab) => void;
}

const PILLAR_META: Record<
  Pillar,
  { name: string; subtitle: string; tab: NavTab; color: string; bg: string }
> = {
  input: {
    name: 'Input (25%)',
    subtitle: 'Lectura 95–98% + Glosas',
    tab: 'reader',
    color: 'bg-sky-500',
    bg: 'text-sky-300',
  },
  output: {
    name: 'Output (25%)',
    subtitle: 'Escritura + Tutor Prompts',
    tab: 'output',
    color: 'bg-emerald-500',
    bg: 'text-emerald-300',
  },
  language: {
    name: 'Lengua (25%)',
    subtitle: 'FSRS + Contraste L1',
    tab: 'review',
    color: 'bg-violet-500',
    bg: 'text-violet-300',
  },
  fluency: {
    name: 'Fluidez (25%)',
    subtitle: 'Shadowing + 4/3/2',
    tab: 'fluency',
    color: 'bg-amber-500',
    bg: 'text-amber-300',
  },
};

export function DashboardView({ onNavigate }: DashboardViewProps) {
  const [showDiagnostic, setShowDiagnostic] = useState(false);

  const settings = useLiveQuery(() => db.settings.get('default')) ?? DEFAULT_SETTINGS;
  const cards = useLiveQuery(() => db.cards.toArray()) ?? [];
  const sessions = useLiveQuery(() => db.studySessions.toArray()) ?? [];
  const l1Errors = useLiveQuery(() => db.l1Errors.toArray()) ?? [];

  const now = useMemo(() => new Date(), []);

  // Due FSRS cards today
  const dueCardsCount = useMemo(() => {
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
    return cards.filter((c) => new Date(c.fsrs.due).getTime() < endOfToday).length;
  }, [cards, now]);

  // Weekly minutes per pillar (last 7 days)
  const weeklyPillarMinutes = useMemo(() => {
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const totals: Record<Pillar, number> = { input: 0, output: 0, language: 0, fluency: 0 };
    for (const s of sessions) {
      if (new Date(s.createdAt).getTime() >= sevenDaysAgo) {
        totals[s.pillar] = Math.round((totals[s.pillar] + s.minutes) * 10) / 10;
      }
    }
    return totals;
  }, [sessions]);

  const totalHoursAllTime = useMemo(() => {
    const totalMin = sessions.reduce((acc, s) => acc + s.minutes, 0);
    return Math.round((totalMin / 60) * 10) / 10;
  }, [sessions]);

  // Most neglected pillar for prescriptive card
  const neglectedPillar = useMemo<Pillar>(() => {
    const order: Pillar[] = ['language', 'input', 'output', 'fluency'];
    let minPillar: Pillar = 'input';
    let minVal = Infinity;
    for (const p of order) {
      if (weeklyPillarMinutes[p] < minVal) {
        minVal = weeklyPillarMinutes[p];
        minPillar = p;
      }
    }
    return minPillar;
  }, [weeklyPillarMinutes]);

  // Prescriptive daily recommendation
  const recommendation = useMemo(() => {
    if (dueCardsCount > 0) {
      return {
        title: `Repasa ${dueCardsCount} tarjeta${dueCardsCount === 1 ? '' : 's'} FSRS vencida${dueCardsCount === 1 ? '' : 's'}`,
        reason: `Mantener tu retención objetivo (${Math.round(settings.desiredRetention * 100)}%) antes de que caiga la recuperabilidad. Luego dedica 15 min a ${PILLAR_META[neglectedPillar].name}.`,
        cta: 'Iniciar sesión FSRS',
        targetTab: 'review' as NavTab,
        badge: 'Pilar 3 · Recuperación activa',
      };
    }
    const meta = PILLAR_META[neglectedPillar];
    return {
      title: `Equilibra tus Cuatro Pilares: ${meta.name}`,
      reason: `No tienes tarjetas vencidas hoy. Tu pilar menos trabajado esta semana es ${meta.name} (${weeklyPillarMinutes[neglectedPillar]} min).`,
      cta: `Ir a ${meta.subtitle}`,
      targetTab: meta.tab,
      badge: 'Prescripción 25/25/25/25',
    };
  }, [dueCardsCount, neglectedPillar, settings.desiredRetention, weeklyPillarMinutes]);

  // 7-day FSRS forecast
  const forecast = useMemo(() => forecastSevenDays(cards, now), [cards, now]);
  const maxForecast = Math.max(4, ...forecast.map((f) => f.dueCount));

  // Sorted L1 interferences
  const topL1 = useMemo(
    () => [...l1Errors].sort((a, b) => b.occurrences - a.occurrences).slice(0, 5),
    [l1Errors]
  );

  const targetHours = CEFR_GUIDED_HOURS[settings.targetCefr];
  const currentCefrInfo = CEFR_GUIDED_HOURS[settings.currentCefr];
  const hoursProgressPct = Math.min(100, Math.round((totalHoursAllTime / targetHours.min) * 100));
  const perPillarWeeklyTarget = Math.max(15, Math.round(settings.weeklyGoalMinutes / 4));

  return (
    <div className="space-y-6">
      {/* Header + Optional Diagnostic CTA */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
            Modelo Abierto del Aprendiz
          </h1>
          <p className="text-sm text-slate-400">
            Nivel actual <span className="font-semibold text-sky-300">{settings.currentCefr}</span> ·
            Meta <span className="font-semibold text-emerald-300">{settings.targetCefr}</span> ·
            Banda NGSL {settings.estimatedNgslBand}/7
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowDiagnostic(true)}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-2 text-sm font-medium text-sky-300 transition hover:bg-sky-500/20"
        >
          <Compass className="h-4 w-4" />
          {settings.diagnosticCompleted ? 'Recalibrar bandas NGSL' : 'Hacer diagnóstico NGSL (2 min)'}
        </button>
      </div>

      {/* 1. SINGLE PRESCRIPTIVE PRIMARY CARD (Low Cognitive Load) */}
      <section className="rounded-2xl border border-sky-500/30 bg-gradient-to-br from-slate-900 via-slate-900 to-sky-950/40 p-5 shadow-lg sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/30 bg-sky-500/10 px-3 py-0.5 text-xs font-medium text-sky-300">
              <Sparkles className="h-3.5 w-3.5" />
              Sesión recomendada de hoy · {recommendation.badge}
            </span>
            <h2 className="text-lg font-bold text-white sm:text-xl">{recommendation.title}</h2>
            <p className="max-w-2xl text-sm leading-relaxed text-slate-300">
              {recommendation.reason}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate(recommendation.targetTab)}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-sky-500 px-5 py-3 text-sm font-semibold text-slate-950 shadow-md transition hover:bg-sky-400"
          >
            {recommendation.cta}
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </section>

      {/* 4 CLEAR OPEN LEARNER MODEL VIEWS */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* VIEW 1: Four Strands Weekly Balance (25/25/25/25) */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-white">
                Equilibrio de los Cuatro Pilares (7 días)
              </h3>
              <p className="text-xs text-slate-400">
                Meta flexible de Paul Nation: {perPillarWeeklyTarget} min/pilar (25% cada uno)
              </p>
            </div>
            <Target className="h-5 w-5 text-slate-400" />
          </div>

          <div className="mt-5 space-y-4">
            {(['input', 'output', 'language', 'fluency'] as Pillar[]).map((pillar) => {
              const meta = PILLAR_META[pillar];
              const mins = weeklyPillarMinutes[pillar];
              const pct = Math.min(100, Math.round((mins / perPillarWeeklyTarget) * 100));
              return (
                <div key={pillar} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <button
                      type="button"
                      onClick={() => onNavigate(meta.tab)}
                      className="font-medium text-slate-200 hover:text-sky-300"
                    >
                      {meta.name} <span className="text-slate-400">· {meta.subtitle}</span>
                    </button>
                    <span className="font-mono text-slate-300">
                      {mins} / {perPillarWeeklyTarget} min
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full ${meta.color} transition-all duration-500`}
                      style={{ width: `${Math.max(pct, mins > 0 ? 4 : 0)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* VIEW 2: 7-Day FSRS Load Forecast (Single Y-Axis SVG Bar Chart) */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-white">Previsión de carga FSRS (7 días)</h3>
              <p className="text-xs text-slate-400">
                Tarjetas programadas por día · Retención objetivo{' '}
                {Math.round(settings.desiredRetention * 100)}%
              </p>
            </div>
            <Brain className="h-5 w-5 text-violet-400" />
          </div>

          <div className="mt-4 w-full">
            <svg
              viewBox="0 0 360 150"
              className="h-40 w-full"
              role="img"
              aria-label="Previsión de tarjetas FSRS a 7 días"
            >
              {/* Horizontal single-Y-axis grid lines */}
              {[0, 0.5, 1].map((ratio) => {
                const y = 115 - ratio * 90;
                const val = Math.round(maxForecast * ratio);
                return (
                  <g key={ratio}>
                    <line x1="28" y1={y} x2="352" y2={y} stroke="#1e293b" strokeWidth="1" />
                    <text x="22" y={y + 3} textAnchor="end" fontSize="9" fill="#94a3b8">
                      {val}
                    </text>
                  </g>
                );
              })}

              {forecast.map((day, idx) => {
                const barWidth = 28;
                const gap = 16;
                const x = 38 + idx * (barWidth + gap);
                const barHeight = Math.max(
                  day.dueCount > 0 ? 6 : 2,
                  (day.dueCount / maxForecast) * 90
                );
                const y = 115 - barHeight;
                return (
                  <g key={day.dateKey}>
                    <rect
                      x={x}
                      y={y}
                      width={barWidth}
                      height={barHeight}
                      rx="5"
                      fill={idx === 0 ? '#38bdf8' : '#8b5cf6'}
                      opacity={day.dueCount > 0 ? 0.9 : 0.25}
                    />
                    <text
                      x={x + barWidth / 2}
                      y={y - 5}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="600"
                      fill="#e2e8f0"
                    >
                      {day.dueCount}
                    </text>
                    <text
                      x={x + barWidth / 2}
                      y="134"
                      textAnchor="middle"
                      fontSize="9"
                      fill="#94a3b8"
                    >
                      {day.labelEs}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </section>

        {/* VIEW 3: 7 NGSL Bands Mastery Map + Honest CEFR 2020 Hours & Can-Do */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-white">
                Mapa de Bandas NGSL (1–7) y Horizonte MCER
              </h3>
              <p className="text-xs text-slate-400">
                Calibración honesta Cambridge English: {settings.targetCefr} requiere{' '}
                {targetHours.min}–{targetHours.max} h guiadas
              </p>
            </div>
            <Clock className="h-5 w-5 text-emerald-400" />
          </div>

          <div className="mt-4 grid grid-cols-7 gap-1.5">
            {[1, 2, 3, 4, 5, 6, 7].map((band) => {
              const mastered = band <= settings.estimatedNgslBand;
              const isCurrent = band === settings.estimatedNgslBand + 1;
              return (
                <div
                  key={band}
                  className={`flex flex-col items-center rounded-xl border p-2 text-center ${
                    mastered
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                      : isCurrent
                        ? 'border-sky-500/50 bg-sky-500/15 text-sky-200'
                        : 'border-slate-800 bg-slate-950/50 text-slate-500'
                  }`}
                >
                  <span className="text-[10px] font-medium">B{band}</span>
                  <span className="mt-0.5 text-xs font-bold">{band * 400}</span>
                </div>
              );
            })}
          </div>

          <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-300">
                Horas acumuladas hacia {settings.targetCefr}
              </span>
              <span className="font-mono text-emerald-300">
                {totalHoursAllTime} h / {targetHours.min}–{targetHours.max} h
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-emerald-500"
                style={{ width: `${Math.max(hoursProgressPct, totalHoursAllTime > 0 ? 3 : 0)}%` }}
              />
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-slate-400">
              <strong className="text-slate-200">Descriptor Can-Do ({settings.currentCefr}):</strong>{' '}
              {currentCefrInfo.canDoEs}
            </p>
          </div>
        </section>

        {/* VIEW 4: Spanish L1 Interference Diagnostic Panel */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-white">
                Panel de Interferencias L1 Español → Inglés
              </h3>
              <p className="text-xs text-slate-400">
                Errores sistemáticos detectados (no equivocaciones aisladas)
              </p>
            </div>
            <MessageSquare className="h-5 w-5 text-amber-400" />
          </div>

          <div className="mt-4 space-y-2.5">
            {topL1.length === 0 ? (
              <p className="rounded-xl border border-slate-800 bg-slate-950/50 p-4 text-xs text-slate-400">
                Aún no se registran interferencias L1 recurrentes. Usa el Taller de Escritura o el
                Repaso FSRS para diagnosticar patrones.
              </p>
            ) : (
              topL1.map((err) => {
                const meta = L1_CATEGORY_LABELS[err.category];
                return (
                  <div
                    key={err.id ?? err.category}
                    className="rounded-xl border border-slate-800 bg-slate-950/60 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-amber-300">{meta.label}</span>
                      <span className="rounded-md bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] text-amber-300">
                        {err.occurrences}x
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">{err.hintEs}</p>
                    <div className="mt-1.5 flex flex-wrap gap-2 text-[11px]">
                      <span className="text-rose-300 line-through">{err.exampleWrong}</span>
                      <span className="text-emerald-300">→ {err.exampleRight}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* Quick Pillar Shortcuts */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate('reader')}
          className="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 text-left transition hover:border-sky-500/50"
        >
          <BookOpen className="h-5 w-5 shrink-0 text-sky-400" />
          <div>
            <div className="text-xs font-semibold text-white">Lector 95–98%</div>
            <div className="text-[11px] text-slate-400">Glosas y NGSL</div>
          </div>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('output')}
          className="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 text-left transition hover:border-emerald-500/50"
        >
          <MessageSquare className="h-5 w-5 shrink-0 text-emerald-400" />
          <div>
            <div className="text-xs font-semibold text-white">Escritura & Tutor</div>
            <div className="text-[11px] text-slate-400">Prompts L1 ES</div>
          </div>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('review')}
          className="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 text-left transition hover:border-violet-500/50"
        >
          <Brain className="h-5 w-5 shrink-0 text-violet-400" />
          <div>
            <div className="text-xs font-semibold text-white">Estudio FSRS</div>
            <div className="text-[11px] text-slate-400">{dueCardsCount} vencidas hoy</div>
          </div>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('fluency')}
          className="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 text-left transition hover:border-amber-500/50"
        >
          <Headphones className="h-5 w-5 shrink-0 text-amber-400" />
          <div>
            <div className="text-xs font-semibold text-white">Shadowing 4/3/2</div>
            <div className="text-[11px] text-slate-400">Fluidez y prosodia</div>
          </div>
        </button>
      </div>

      {showDiagnostic && (
        <DiagnosticModal
          onClose={() => setShowDiagnostic(false)}
          onCompleted={() => setShowDiagnostic(false)}
        />
      )}
    </div>
  );
}
