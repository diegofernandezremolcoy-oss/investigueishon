import { NGSL_WORD_INDEX } from '@/data/ngsl-seed';
import type { TextCoverageResult, TokenAnalysis } from '@/types/domain';

const IRREGULAR_LEMMAS: Record<string, string> = {
  am: 'be',
  is: 'be',
  are: 'be',
  was: 'be',
  were: 'be',
  been: 'be',
  being: 'be',
  has: 'have',
  had: 'have',
  having: 'have',
  does: 'do',
  did: 'do',
  done: 'do',
  doing: 'do',
  went: 'go',
  gone: 'go',
  going: 'go',
  goes: 'go',
  said: 'say',
  says: 'say',
  saying: 'say',
  made: 'make',
  makes: 'make',
  making: 'make',
  took: 'take',
  taken: 'take',
  taking: 'take',
  came: 'come',
  coming: 'come',
  saw: 'see',
  seen: 'see',
  got: 'get',
  gotten: 'get',
  getting: 'get',
  gave: 'give',
  given: 'give',
  found: 'find',
  thought: 'think',
  told: 'tell',
  became: 'become',
  left: 'leave',
  felt: 'feel',
  brought: 'bring',
  began: 'begin',
  begun: 'begin',
  kept: 'keep',
  held: 'hold',
  wrote: 'write',
  written: 'write',
  stood: 'stand',
  heard: 'hear',
  meant: 'mean',
  met: 'meet',
  ran: 'run',
  paid: 'pay',
  sat: 'sit',
  spoke: 'speak',
  spoken: 'speak',
  led: 'lead',
  grew: 'grow',
  grown: 'grow',
  lost: 'lose',
  fell: 'fall',
  fallen: 'fall',
  sent: 'send',
  built: 'build',
  understood: 'understand',
  drew: 'draw',
  drawn: 'draw',
  broke: 'break',
  broken: 'break',
  spent: 'spend',
  rose: 'rise',
  risen: 'rise',
  drove: 'drive',
  driven: 'drive',
  bought: 'buy',
  wore: 'wear',
  worn: 'wear',
  chose: 'choose',
  chosen: 'choose',
  children: 'child',
  men: 'man',
  women: 'woman',
  feet: 'foot',
  teeth: 'tooth',
  better: 'good',
  best: 'good',
  worse: 'bad',
  worst: 'bad',
  my: 'i',
  me: 'i',
  your: 'you',
  his: 'he',
  him: 'he',
  her: 'she',
  its: 'it',
  our: 'we',
  us: 'we',
  their: 'they',
  them: 'they',
  these: 'this',
  those: 'that',
  an: 'a',
  'don\'t': 'do',
  'doesn\'t': 'do',
  'didn\'t': 'do',
  'isn\'t': 'be',
  'aren\'t': 'be',
  'wasn\'t': 'be',
  'weren\'t': 'be',
  'can\'t': 'can',
  'won\'t': 'will',
  'i\'m': 'i',
  'you\'re': 'you',
  'we\'re': 'we',
  'they\'re': 'they',
  'it\'s': 'it',
  'that\'s': 'that',
};

export function lemmatizeWord(rawWord: string): string {
  const w = rawWord.toLowerCase().replace(/^['’]+|['’]+$/g, '');
  if (!w) return '';
  if (IRREGULAR_LEMMAS[w]) return IRREGULAR_LEMMAS[w]!;
  if (NGSL_WORD_INDEX.has(w)) return w;

  // Possessive 's
  if (w.endsWith("'s") || w.endsWith('’s')) {
    const base = w.slice(0, -2);
    if (NGSL_WORD_INDEX.has(base)) return base;
  }

  // Regular suffixes
  const candidates: string[] = [];
  if (w.endsWith('ies') && w.length > 4) candidates.push(w.slice(0, -3) + 'y');
  if (w.endsWith('ied') && w.length > 4) candidates.push(w.slice(0, -3) + 'y');
  if (w.endsWith('es') && w.length > 3) candidates.push(w.slice(0, -2));
  if (w.endsWith('s') && w.length > 2) candidates.push(w.slice(0, -1));
  if (w.endsWith('ing') && w.length > 5) {
    candidates.push(w.slice(0, -3));
    candidates.push(w.slice(0, -3) + 'e');
    if (w[w.length - 4] === w[w.length - 5]) {
      candidates.push(w.slice(0, -4));
    }
  }
  if (w.endsWith('ed') && w.length > 4) {
    candidates.push(w.slice(0, -2));
    candidates.push(w.slice(0, -1));
    if (w[w.length - 3] === w[w.length - 4]) {
      candidates.push(w.slice(0, -3));
    }
  }
  if (w.endsWith('ly') && w.length > 4) {
    candidates.push(w.slice(0, -2));
  }
  if (w.endsWith('er') && w.length > 4) {
    candidates.push(w.slice(0, -2));
    candidates.push(w.slice(0, -1));
  }

  for (const cand of candidates) {
    if (NGSL_WORD_INDEX.has(cand)) return cand;
  }

  return w;
}

/**
 * Calcula cobertura léxica sobre palabras totales (tokens) contra NGSL
 * hasta la banda dominada por el usuario + palabras marcadas como conocidas.
 */
export function analyzeTextCoverage(
  text: string,
  options?: {
    knownBandMax?: number; // e.g., 2 means bands 1..2 are considered known
    extraKnownLemmas?: Iterable<string>;
  }
): TextCoverageResult {
  const knownBandMax = options?.knownBandMax ?? 2;
  const extraKnown = new Set<string>();
  if (options?.extraKnownLemmas) {
    for (const l of options.extraKnownLemmas) {
      extraKnown.add(l.toLowerCase());
    }
  }

  // Split preserving whitespace and punctuation so UI can render clickable words seamlessly
  const parts = text.match(/([A-Za-z]+(?:['’][A-Za-z]+)?|[^A-Za-z]+)/g) ?? [];

  let totalTokens = 0;
  let knownTokens = 0;
  const unknownSet = new Set<string>();
  const tokens: TokenAnalysis[] = [];

  for (const raw of parts) {
    const isWord = /^[A-Za-z]/.test(raw);
    if (!isWord) {
      tokens.push({
        raw,
        normalized: raw,
        lemma: '',
        isWord: false,
        known: true,
        ngslBand: null,
        cefr: null,
      });
      continue;
    }

    totalTokens += 1;
    const normalized = raw.toLowerCase();
    const lemma = lemmatizeWord(normalized);
    const ngslEntry = NGSL_WORD_INDEX.get(lemma) ?? NGSL_WORD_INDEX.get(normalized) ?? null;

    const known =
      extraKnown.has(lemma) ||
      extraKnown.has(normalized) ||
      (ngslEntry !== null && ngslEntry.band <= knownBandMax);

    if (known) {
      knownTokens += 1;
    } else {
      unknownSet.add(lemma || normalized);
    }

    tokens.push({
      raw,
      normalized,
      lemma,
      isWord: true,
      known,
      ngslBand: ngslEntry?.band ?? null,
      cefr: ngslEntry?.cefr ?? null,
    });
  }

  const unknownTokens = totalTokens - knownTokens;
  const coveragePercent =
    totalTokens === 0 ? 100 : Math.round((knownTokens / totalTokens) * 1000) / 10;

  let bandStatus: TextCoverageResult['bandStatus'] = 'too_hard';
  if (coveragePercent >= 98) {
    bandStatus = 'fluent_optimal';
  } else if (coveragePercent >= 95) {
    bandStatus = 'guided_optimal';
  }

  return {
    totalTokens,
    knownTokens,
    unknownTokens,
    coveragePercent,
    bandStatus,
    unknownLemmas: Array.from(unknownSet),
    tokens,
  };
}
