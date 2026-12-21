import type { Card as FSRSCard, ReviewLog as FSRSReviewLog } from 'ts-fsrs';

export type Pillar = 'input' | 'output' | 'language' | 'fluency';

export type CEFRLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

export type L1ErrorCategory =
  | 'vowel_contrast'
  | 'schwa_rhythm'
  | 'consonant_cluster'
  | 'pro_drop'
  | 'word_order'
  | 'verb_morphology'
  | 'preposition_article'
  | 'false_cognate';

export type CardKind = 'cloze' | 'dictation' | 'minimal_pair';

export interface LingoCard {
  id: string;
  kind: CardKind;
  lemma: string;
  targetWord: string;
  sentence: string;
  clozeSentence: string;
  meaningEs: string;
  ipa: string;
  stressPattern?: string;
  ngslBand: number; // 1..7 (0 = spoken core / custom)
  cefr: CEFRLevel;
  l1Category?: L1ErrorCategory;
  contrastPair?: {
    wordA: string;
    ipaA: string;
    wordB: string;
    ipaB: string;
    tipEs: string;
  };
  sourceAttribution?: string;
  fsrs: FSRSCard;
  createdAt: string;
  updatedAt: string;
}

export interface StoredRevlog {
  id?: number;
  cardId: string;
  rating: 1 | 2 | 3 | 4; // Again=1, Hard=2, Good=3, Easy=4
  log: FSRSReviewLog;
  reviewedAt: string;
}

export interface StudySession {
  id?: number;
  pillar: Pillar;
  minutes: number;
  itemsCompleted: number;
  notes?: string;
  createdAt: string;
}

export interface L1ErrorRecord {
  id?: number;
  category: L1ErrorCategory;
  exampleWrong: string;
  exampleRight: string;
  hintEs: string;
  occurrences: number;
  lastSeenAt: string;
  injectedAsCard: boolean;
}

export interface UserSettings {
  id: 'default';
  targetCefr: CEFRLevel;
  currentCefr: CEFRLevel;
  desiredRetention: number; // 0.75 - 0.95, default 0.90
  weeklyGoalMinutes: number; // default 240 (60m per pillar)
  knownLemmas: string[];
  estimatedNgslBand: number; // 1..7
  diagnosticCompleted: boolean;
  speechMode: 'web_speech' | 'webgpu_local' | 'byok_cloud';
  webGpuConsent: boolean;
  updatedAt: string;
}

export interface DictionaryCacheEntry {
  word: string;
  ipa?: string;
  audioUrl?: string;
  partOfSpeech?: string;
  definitionEn: string;
  definitionEs?: string;
  example?: string;
  collocations: string[];
  source: string;
  cachedAt: string;
}

export interface NGSLSeedEntry {
  lemma: string;
  band: number; // 1..7
  cefr: CEFRLevel;
  ipa: string;
  stress?: string;
  meaningEs: string;
  spokenCore?: boolean;
}

export interface TokenAnalysis {
  raw: string;
  normalized: string;
  lemma: string;
  isWord: boolean;
  known: boolean;
  ngslBand: number | null;
  cefr: CEFRLevel | null;
}

export interface TextCoverageResult {
  totalTokens: number;
  knownTokens: number;
  unknownTokens: number;
  coveragePercent: number;
  bandStatus: 'too_hard' | 'guided_optimal' | 'fluent_optimal';
  unknownLemmas: string[];
  tokens: TokenAnalysis[];
}

export interface WritingIssue {
  id: string;
  offset: number;
  length: number;
  badText: string;
  replacement: string;
  category: L1ErrorCategory;
  ruleId: string;
  hintEs: string;
  explanationEs: string;
  stage: 'prompted' | 'repaired' | 'revealed';
  attempts: number;
}

export const CEFR_GUIDED_HOURS: Record<
  CEFRLevel,
  { min: number; max: number; vocab: string; canDoEs: string }
> = {
  A1: {
    min: 90,
    max: 100,
    vocab: '<1,500 pal.',
    canDoEs: 'Comprende y usa expresiones cotidianas muy frecuentes y frases sencillas.',
  },
  A2: {
    min: 180,
    max: 200,
    vocab: '1,500–2,500 pal.',
    canDoEs: 'Comunica tareas simples y rutinarias sobre temas familiares e inmediatos.',
  },
  B1: {
    min: 350,
    max: 400,
    vocab: '2,500–3,250 pal.',
    canDoEs: 'Se desenvuelve en viajes y produce textos coherentes sobre temas conocidos.',
  },
  B2: {
    min: 500,
    max: 600,
    vocab: '3,250–3,750 pal.',
    canDoEs: 'Interactúa con fluidez y naturalidad; defiende posturas en textos complejos.',
  },
  C1: {
    min: 700,
    max: 800,
    vocab: '3,750–4,500 pal.',
    canDoEs: 'Expresa ideas con fluidez y espontaneidad en contextos académicos y profesionales.',
  },
  C2: {
    min: 1000,
    max: 1200,
    vocab: '4,500–5,000+ pal.',
    canDoEs: 'Comprende prácticamente todo y reconstruye argumentos con matices precisos.',
  },
};

export const L1_CATEGORY_LABELS: Record<
  L1ErrorCategory,
  { label: string; short: string; focus: string }
> = {
  vowel_contrast: {
    label: 'Contraste vocálico (/ɪ/ vs /iː/, /æ/ vs /ʌ/)',
    short: 'Vocales',
    focus: 'Distinguir las 12 posiciones vocálicas del inglés frente a las 5 del español.',
  },
  schwa_rhythm: {
    label: 'Ritmo acentual y schwa /ə/',
    short: 'Ritmo /ə/',
    focus: 'Reducir vocales átonas a schwa en lugar de pronunciar cada sílaba llena.',
  },
  consonant_cluster: {
    label: 'Consonantes y clústeres (s+C, /v/-/b/, /ʃ/-/s/)',
    short: 'Consonantes',
    focus: 'Evitar /e/ epentética antes de s+consonante (school, not eschool) y aspirar /p,t,k/.',
  },
  pro_drop: {
    label: 'Sujeto obligatorio (evitar pro-drop)',
    short: 'Sujeto',
    focus: 'Incluir siempre el pronombre sujeto (It is raining, no Is raining).',
  },
  word_order: {
    label: 'Orden sintáctico (Adj+Sust, preguntas)',
    short: 'Orden',
    focus: 'Colocar adjetivos antes del sustantivo y usar auxiliares en preguntas.',
  },
  verb_morphology: {
    label: 'Morfología verbal (-s 3.ª pers., do/does)',
    short: 'Verbos',
    focus: 'Marcar la -s de 3.ª persona singular y usar auxiliares do/does/did.',
  },
  preposition_article: {
    label: 'Preposiciones y artículos (in/on/at, the/a)',
    short: 'Prep./Art.',
    focus: 'Evitar calcos preposicionales del español (depend on, listen to, in the morning).',
  },
  false_cognate: {
    label: 'Falsos cognados y calcos (have vs be)',
    short: 'Falsos amigos',
    focus: 'Diferenciar library/bookstore, parents/relatives, exit/success y be hungry/years old.',
  },
};
