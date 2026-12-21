'use client';

import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  db,
  DEFAULT_SETTINGS,
  exportBackupJson,
  importBackupJson,
} from '@/db/database';
import { clampRetention } from '@/lib/fsrs/scheduler';
import { detectSpeechCapabilities, type SpeechCapabilities } from '@/lib/speech/speechProvider';
import { CEFR_GUIDED_HOURS, type CEFRLevel } from '@/types/domain';
import {
  AlertTriangle,
  Download,
  Info,
  ShieldCheck,
  Upload,
} from 'lucide-react';

export function SettingsView() {
  const settings = useLiveQuery(() => db.settings.get('default')) ?? DEFAULT_SETTINGS;

  const [caps, setCaps] = useState<SpeechCapabilities>({
    hasTTS: false,
    hasSTT: false,
    hasWebGPU: false,
    hasMediaRecorder: false,
  });
  const [byokStatus, setByokStatus] = useState<{
    azureConfigured: boolean;
    geminiConfigured: boolean;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    setCaps(detectSpeechCapabilities());
    fetch('/api/azure-pronunciation')
      .then((r) => r.json())
      .then((d) => setByokStatus(d))
      .catch(() => {});
  }, []);

  const updateSetting = async (patch: Partial<typeof DEFAULT_SETTINGS>) => {
    const current = (await db.settings.get('default')) ?? DEFAULT_SETTINGS;
    await db.settings.put({
      ...current,
      ...patch,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleExport = async () => {
    const json = await exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lingocore-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setToast('Respaldo JSON local-first exportado correctamente.');
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await importBackupJson(text);
      setToast(`Respaldo restaurado: ${res.cardsCount} tarjetas y ${res.revlogsCount} revlogs.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Error al importar respaldo JSON.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-white sm:text-2xl">
          Ajustes, Capa de Voz Híbrida, Respaldo y Licencias
        </h1>
        <p className="text-sm text-slate-400">
          Privacidad 100% local-first en IndexedDB. Ninguna clave API se expone en el navegador.
        </p>
      </div>

      {toast && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          {toast}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Learning & FSRS Settings */}
        <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
          <h2 className="text-base font-semibold text-white">Parámetros FSRS y Meta MCER</h2>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Nivel objetivo MCER (Calibración honesta de horas)
            </label>
            <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
              {(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as CEFRLevel[]).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => updateSetting({ targetCefr: lvl })}
                  className={`rounded-lg border py-1.5 text-xs font-bold ${
                    settings.targetCefr === lvl
                      ? 'border-sky-500 bg-sky-500/20 text-sky-200'
                      : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-white'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] text-slate-400">
              {settings.targetCefr}: {CEFR_GUIDED_HOURS[settings.targetCefr].min}–
              {CEFR_GUIDED_HOURS[settings.targetCefr].max} h guiadas · Vocabulario:{' '}
              {CEFR_GUIDED_HOURS[settings.targetCefr].vocab}
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs">
              <label className="font-medium text-slate-300">
                Retención objetivo FSRS (desiredRetention)
              </label>
              <span className="font-mono font-bold text-violet-300">
                {Math.round(settings.desiredRetention * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.75}
              max={0.95}
              step={0.01}
              value={settings.desiredRetention}
              onChange={(e) =>
                updateSetting({ desiredRetention: clampRetention(Number(e.target.value)) })
              }
              className="mt-2 w-full accent-violet-500"
            />
            {settings.desiredRetention > 0.92 && (
              <div className="mt-2 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-950/30 p-2.5 text-xs text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <span>
                  Advertencia de carga: superar 92% reduce drásticamente los intervalos y puede
                  duplicar tus repasos diarios. El valor óptimo recomendado es 90%.
                </span>
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between text-xs">
              <label className="font-medium text-slate-300">
                Meta flexible semanal (Cuatro Pilares)
              </label>
              <span className="font-mono text-sky-300">{settings.weeklyGoalMinutes} min/semana</span>
            </div>
            <input
              type="range"
              min={60}
              max={600}
              step={20}
              value={settings.weeklyGoalMinutes}
              onChange={(e) => updateSetting({ weeklyGoalMinutes: Number(e.target.value) })}
              className="mt-2 w-full accent-sky-500"
            />
          </div>
        </section>

        {/* Hybrid Speech & BYOK Status */}
        <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-400" />
            <h2 className="text-base font-semibold text-white">Capa de Voz Híbrida y BYOK</h2>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5">
              <span className="text-slate-300">1. Web Speech API (Gratis por defecto)</span>
              <span className="font-mono text-emerald-300">
                TTS: {caps.hasTTS ? 'OK' : 'No'} · STT: {caps.hasSTT ? 'OK' : 'Texto'}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5">
              <span className="text-slate-300">2. Whisper / Kokoro Local (WebGPU)</span>
              <span className="font-mono text-slate-300">
                {caps.hasWebGPU ? 'WebGPU detectado' : 'Sin WebGPU (desactivado)'}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5">
              <span className="text-slate-300">3. Azure Pronunciation F0 (.env.local)</span>
              <span className="font-mono text-sky-300">
                {byokStatus?.azureConfigured ? 'Configurado' : 'Opcional (no configurado)'}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5">
              <span className="text-slate-300">4. Gemini Live / Tutor (.env.local)</span>
              <span className="font-mono text-sky-300">
                {byokStatus?.geminiConfigured ? 'Configurado' : 'Modo local SLA activo'}
              </span>
            </div>
          </div>

          <label className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-300">
            <input
              type="checkbox"
              disabled={!caps.hasWebGPU}
              checked={settings.webGpuConsent}
              onChange={(e) => updateSetting({ webGpuConsent: e.target.checked })}
              className="mt-0.5 accent-sky-500"
            />
            <span>
              Consentimiento explícito WebGPU: autorizo descargar modelos locales (&gt;50 MB) si
              activo Whisper/Kokoro en el futuro (nunca se descargan automáticamente).
            </span>
          </label>
        </section>

        {/* Backup Export / Import */}
        <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
          <h2 className="text-base font-semibold text-white">Respaldo Local-First (JSON)</h2>
          <p className="text-xs text-slate-400">
            Exporta todas tus tarjetas, historial inmutable revlog, sesiones de los Cuatro Pilares
            y errores L1 en un archivo JSON portable.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
            >
              <Download className="h-4 w-4" />
              Exportar respaldo JSON
            </button>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-medium text-slate-200 hover:bg-slate-700">
              <Upload className="h-4 w-4" />
              Importar respaldo JSON
              <input type="file" accept="application/json" onChange={handleImport} className="hidden" />
            </label>
          </div>
        </section>

        {/* About & Open Linguistic Licenses */}
        <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex items-center gap-2">
            <Info className="h-5 w-5 text-sky-400" />
            <h2 className="text-base font-semibold text-white">Acerca de y Licencias Abiertas</h2>
          </div>
          <ul className="space-y-1.5 text-xs text-slate-300">
            <li>
              <strong>NGSL 1.2 & NGSL-S</strong> (Browne, Culligan & Phillips) — CC BY-SA 4.0
            </li>
            <li>
              <strong>CEFR-J Vocabulary & Grammar Profiles</strong> (TUFS) / Octanove C1-C2 — CC
              BY-SA 4.0
            </li>
            <li>
              <strong>ipa-dict & CMUdict</strong> — Transcripciones IPA y acento silábico 0/1/2
            </li>
            <li>
              <strong>Tatoeba</strong> — Oraciones CC BY 2.0 FR (audios NC/sin licencia excluidos)
            </li>
            <li>
              <strong>Wiktionary (kaikki.org) & Wikipedia REST API</strong> — CC BY-SA 4.0
            </li>
            <li>
              <strong>ts-fsrs</strong> (Open Spaced Repetition, MIT) ·{' '}
              <strong>Free Dictionary / Datamuse / LanguageTool</strong>
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
}
