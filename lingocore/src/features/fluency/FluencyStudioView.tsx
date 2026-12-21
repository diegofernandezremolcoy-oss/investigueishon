'use client';

import { useEffect, useRef, useState } from 'react';
import { SHADOWING_PASSAGES } from '@/data/ngsl-seed';
import { logStudySession } from '@/db/database';
import { speakEnglish, stopSpeaking } from '@/lib/speech/speechProvider';
import {
  CheckCircle2,
  Headphones,
  Mic,
  Play,
  RotateCcw,
  Square,
  Timer,
} from 'lucide-react';

type ShadowingStage = 1 | 2 | 3;

const STAGE_INFO: Record<ShadowingStage, { title: string; desc: string }> = {
  1: {
    title: 'Etapa 1 · Murmullo (Mumbling)',
    desc: 'Repite en voz baja siguiendo solo el ritmo y la melodía sin mirar el texto.',
  },
  2: {
    title: 'Etapa 2 · Lectura paralela',
    desc: 'Habla al unísono mirando el texto y las sílabas tónicas / schwa /ə/.',
  },
  3: {
    title: 'Etapa 3 · Shadowing de contenido',
    desc: 'Texto oculto: repite simultáneamente concentrándote en el significado.',
  },
};

export function FluencyStudioView() {
  const [passageIdx, setPassageIdx] = useState(0);
  const [stage, setStage] = useState<ShadowingStage>(2);
  const [cycles, setCycles] = useState(0);
  const [rate, setRate] = useState(1.0);
  const [isPlaying, setIsPlaying] = useState(false);

  // Local MediaRecorder
  const [isRecording, setIsRecording] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [recError, setRecError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  // 4/3/2 Fluency Timer
  const [roundIdx, setRoundIdx] = useState<0 | 1 | 2>(0); // 4m, 3m, 2m
  const roundDurations = [240, 180, 120] as const;
  const [secondsLeft, setSecondsLeft] = useState<number>(roundDurations[0]);
  const [timerRunning, setTimerRunning] = useState(false);
  const [topic432, setTopic432] = useState(
    'Describe a skill you learned recently, why it mattered, and how you practiced it.'
  );
  const [preFormNotes, setPreFormNotes] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const passage = SHADOWING_PASSAGES[passageIdx] ?? SHADOWING_PASSAGES[0]!;

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  const handlePlayPassage = () => {
    setIsPlaying(true);
    speakEnglish(passage.text, {
      rate,
      onEnd: () => {
        setIsPlaying(false);
        setCycles((c) => Math.min(5, c + 1));
      },
      onError: () => setIsPlaying(false),
    });
  };

  const handleStopPassage = () => {
    stopSpeaking();
    setIsPlaying(false);
  };

  const toggleRecording = async () => {
    setRecError(null);
    if (isRecording && recorderRef.current) {
      recorderRef.current.stop();
      setIsRecording(false);
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setRecError('Grabación local no soportada en este navegador.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mr.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        if (audioUrl) URL.revokeObjectURL(audioUrl);
        setAudioUrl(URL.createObjectURL(blob));
        stream.getTracks().forEach((t) => t.stop());
      };
      recorderRef.current = mr;
      mr.start();
      setIsRecording(true);
    } catch {
      setRecError('Permiso de micrófono denegado o no disponible.');
    }
  };

  const handleSaveFluencySession = async (label: string, mins: number) => {
    await logStudySession('fluency', mins, Math.max(1, cycles), label);
    setToast(`Sesión de Fluidez registrada (+${mins} min en Cuatro Pilares).`);
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-white sm:text-2xl">
          Pilar 4 · Estudio de Shadowing (3 Etapas) y Técnica 4/3/2
        </h1>
        <p className="text-sm text-slate-400">
          Automatiza el bucle fonológico y la prosodia con material ya conocido (límite óptimo: 5
          ciclos por pasaje corto).
        </p>
      </div>

      {toast && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          {toast}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* SHADOWING STUDIO */}
        <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-amber-300">
              <Headphones className="h-5 w-5" />
              <h2 className="text-base font-semibold text-white">Shadowing guiado</h2>
            </div>
            <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 font-mono text-xs text-amber-300">
              Ciclos: {cycles}/5
            </span>
          </div>

          {/* Passage selector */}
          <div className="flex flex-wrap gap-1.5">
            {SHADOWING_PASSAGES.map((p, i) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  handleStopPassage();
                  setPassageIdx(i);
                  setCycles(0);
                }}
                className={`rounded-lg border px-2.5 py-1 text-xs ${
                  passageIdx === i
                    ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                }`}
              >
                {p.title}
              </button>
            ))}
          </div>

          {/* 3-Stage Selector */}
          <div className="grid grid-cols-3 gap-2">
            {([1, 2, 3] as ShadowingStage[]).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStage(st)}
                className={`rounded-xl border p-2 text-center text-xs font-medium transition ${
                  stage === st
                    ? 'border-sky-500 bg-sky-500/15 text-sky-200'
                    : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                }`}
              >
                Etapa {st}
              </button>
            ))}
          </div>
          <p className="text-xs text-slate-300">
            <strong className="text-white">{STAGE_INFO[stage].title}:</strong>{' '}
            {STAGE_INFO[stage].desc}
          </p>

          {/* Passage Text (visible in Stage 2, blurred/hidden in Stage 1 & 3) */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            {stage === 2 ? (
              <p className="text-sm leading-relaxed text-slate-100">{passage.text}</p>
            ) : (
              <p className="text-center text-xs italic text-slate-400">
                Texto oculto en Etapa {stage} para entrenar decodificación auditiva bottom-up.
                Cambia a Etapa 2 si necesitas lectura paralela.
              </p>
            )}
          </div>

          {/* IPA / Schwa Highlights */}
          <div className="flex flex-wrap gap-2">
            {passage.ipaHighlights.map((item) => (
              <div
                key={item.word}
                className="rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-1.5 text-xs"
              >
                <span className="font-semibold text-white">{item.word}</span>{' '}
                <span className="font-mono text-sky-300">{item.ipa}</span>
                <div className="text-[11px] text-slate-400">{item.tip}</div>
              </div>
            ))}
          </div>

          {/* Speed & Audio Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-1.5">
              {[0.75, 0.9, 1.0, 1.15, 1.25].map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => setRate(spd)}
                  className={`rounded-lg px-2 py-1 font-mono text-xs ${
                    rate === spd
                      ? 'bg-sky-500 font-bold text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>

            <div className="flex gap-2">
              {!isPlaying ? (
                <button
                  type="button"
                  onClick={handlePlayPassage}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                >
                  <Play className="h-3.5 w-3.5" />
                  Reproducir pasaje
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStopPassage}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-400"
                >
                  <Square className="h-3.5 w-3.5" />
                  Detener
                </button>
              )}
              <button
                type="button"
                onClick={toggleRecording}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium ${
                  isRecording
                    ? 'border-rose-500 bg-rose-500/20 text-rose-200'
                    : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
              >
                <Mic className="h-3.5 w-3.5" />
                {isRecording ? 'Detener voz' : 'Grabar mi voz'}
              </button>
            </div>
          </div>

          {recError && <p className="text-xs text-rose-300">{recError}</p>}
          {audioUrl && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="mb-1 text-[11px] text-slate-400">Tu grabación local (100% privada):</div>
              <audio controls src={audioUrl} className="h-9 w-full" />
            </div>
          )}

          <button
            type="button"
            onClick={() => handleSaveFluencySession(`Shadowing: ${passage.title}`, 5)}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
          >
            <CheckCircle2 className="h-4 w-4" />
            Guardar sesión de Shadowing (+5 min Fluidez)
          </button>
        </section>

        {/* 4/3/2 FLUENCY TECHNIQUE */}
        <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sky-300">
              <Timer className="h-5 w-5" />
              <h2 className="text-base font-semibold text-white">Técnica narrativa 4 / 3 / 2</h2>
            </div>
            <span className="text-xs text-slate-400">Misma historia, mayor velocidad</span>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <label className="block text-[11px] font-semibold uppercase text-slate-400">
              Tema para narrar en voz alta
            </label>
            <textarea
              rows={2}
              value={topic432}
              onChange={(e) => setTopic432(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-900 p-2 text-xs text-slate-100"
            />
            <label className="mt-3 block text-[11px] font-semibold uppercase text-amber-300">
              Revisión breve de forma previa (clave SLA antes del intento 1)
            </label>
            <input
              type="text"
              value={preFormNotes}
              onChange={(e) => setPreFormNotes(e.target.value)}
              placeholder="Anota 3 verbos o conectores clave (ej. However, I realized, depends on...)"
              className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            {(['4 min', '3 min', '2 min'] as const).map((lbl, idx) => (
              <button
                key={lbl}
                type="button"
                onClick={() => {
                  setTimerRunning(false);
                  setRoundIdx(idx as 0 | 1 | 2);
                  setSecondsLeft(roundDurations[idx as 0 | 1 | 2]);
                }}
                className={`rounded-xl border py-2 text-xs font-semibold ${
                  roundIdx === idx
                    ? 'border-sky-500 bg-sky-500/20 text-sky-200'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                }`}
              >
                Ronda {idx + 1}: {lbl}
              </button>
            ))}
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-950 py-6 text-center">
            <div className="font-mono text-5xl font-bold tracking-wider text-white">
              {formatTimer(secondsLeft)}
            </div>
            <div className="mt-4 flex justify-center gap-3">
              <button
                type="button"
                onClick={() => setTimerRunning((r) => !r)}
                className="rounded-xl bg-sky-500 px-5 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
              >
                {timerRunning ? 'Pausar' : 'Iniciar ronda'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setTimerRunning(false);
                  setSecondsLeft(roundDurations[roundIdx]);
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs text-slate-200 hover:bg-slate-700"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reiniciar
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleSaveFluencySession('Técnica narrativa 4/3/2', 9)}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
          >
            <CheckCircle2 className="h-4 w-4" />
            Completar ciclo 4/3/2 (+9 min Fluidez)
          </button>
        </section>
      </div>
    </div>
  );
}
