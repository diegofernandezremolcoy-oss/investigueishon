'use client';

export interface SpeechCapabilities {
  hasTTS: boolean;
  hasSTT: boolean;
  hasWebGPU: boolean;
  hasMediaRecorder: boolean;
}

export function detectSpeechCapabilities(): SpeechCapabilities {
  if (typeof window === 'undefined') {
    return { hasTTS: false, hasSTT: false, hasWebGPU: false, hasMediaRecorder: false };
  }
  const win = window as unknown as {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
  const nav = navigator as unknown as { gpu?: unknown };

  return {
    hasTTS: 'speechSynthesis' in window,
    hasSTT: Boolean(win.SpeechRecognition || win.webkitSpeechRecognition),
    hasWebGPU: Boolean(nav.gpu),
    hasMediaRecorder: typeof MediaRecorder !== 'undefined',
  };
}

let cachedVoices: SpeechSynthesisVoice[] = [];

function loadEnglishVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (voices.length > 0) cachedVoices = voices;
  const list = cachedVoices.length > 0 ? cachedVoices : voices;
  return (
    list.find((v) => v.lang === 'en-US' && v.localService) ??
    list.find((v) => v.lang.startsWith('en-US')) ??
    list.find((v) => v.lang.startsWith('en')) ??
    null
  );
}

export function initVoicesListener(): () => void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return () => {};
  const onVoicesChanged = () => {
    cachedVoices = window.speechSynthesis.getVoices();
  };
  window.speechSynthesis.addEventListener('voiceschanged', onVoicesChanged);
  onVoicesChanged();
  return () => {
    window.speechSynthesis.removeEventListener('voiceschanged', onVoicesChanged);
  };
}

export function speakEnglish(
  text: string,
  options?: { rate?: number; onEnd?: () => void; onError?: () => void }
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    options?.onError?.();
    return false;
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    utterance.rate = options?.rate ?? 1.0;
    const voice = loadEnglishVoice();
    if (voice) utterance.voice = voice;
    if (options?.onEnd) utterance.onend = options.onEnd;
    if (options?.onError) utterance.onerror = options.onError;
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    options?.onError?.();
    return false;
  }
}

export function stopSpeaking(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

interface RecognitionEventLike {
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((ev: RecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
}

export interface SttController {
  stop: () => void;
}

/**
 * Web Speech API STT con reinicio automático si Chrome corta tras ~60s de silencio.
 */
export function startEnglishRecognition(callbacks: {
  onTranscript: (text: string, isFinal: boolean) => void;
  onError?: (reason: string) => void;
  onEnd?: () => void;
  keepAlive?: boolean;
}): SttController | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
  if (!Ctor) {
    callbacks.onError?.('Tu navegador no soporta Web Speech API STT; usa el modo texto.');
    return null;
  }

  const recognition = new Ctor();
  recognition.lang = 'en-US';
  recognition.continuous = Boolean(callbacks.keepAlive);
  recognition.interimResults = true;

  let manualStop = false;

  recognition.onresult = (event) => {
    let combined = '';
    let isFinal = false;
    for (let i = 0; i < event.results.length; i++) {
      const res = event.results[i];
      if (res?.[0]) {
        combined += res[0].transcript + ' ';
        if (res.isFinal) isFinal = true;
      }
    }
    callbacks.onTranscript(combined.trim(), isFinal);
  };

  recognition.onerror = (ev) => {
    if (ev.error === 'no-speech' && callbacks.keepAlive && !manualStop) {
      return;
    }
    callbacks.onError?.(ev.error);
  };

  recognition.onend = () => {
    if (callbacks.keepAlive && !manualStop) {
      try {
        recognition.start();
        return;
      } catch {
        // fall through
      }
    }
    callbacks.onEnd?.();
  };

  try {
    recognition.start();
  } catch {
    callbacks.onError?.('No se pudo iniciar el micrófono.');
    return null;
  }

  return {
    stop: () => {
      manualStop = true;
      try {
        recognition.stop();
      } catch {
        // ignore
      }
    },
  };
}
