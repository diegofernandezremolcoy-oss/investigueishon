import type { L1ErrorCategory, WritingIssue } from '@/types/domain';

interface LocalRule {
  id: string;
  regex: RegExp;
  category: L1ErrorCategory;
  replacement: (match: RegExpExecArray) => string;
  hintEs: string;
  explanationEs: string;
}

const SPANISH_L1_RULES: LocalRule[] = [
  {
    id: 'L1_PRO_DROP_IS',
    regex: /(?:^|[.!?]\s+)(Is\s+(?:important|possible|necessary|easy|hard|raining|cold|hot|good|bad|true|false))/g,
    category: 'pro_drop',
    replacement: (m) => m[0].replace(/Is\s+/, 'It is '),
    hintEs: 'Pista (sujeto obligatorio): En inglés las oraciones impersonales no pueden empezar sin sujeto. ¿Qué pronombre falta antes de "is"?',
    explanationEs: 'En español el sujeto impersonal es tácito ("Es importante"), pero en inglés siempre requiere "It" ("It is important").',
  },
  {
    id: 'L1_HAVE_YEARS',
    regex: /\b(I|you|he|she|we|they)\s+(?:have|has)\s+(\d{1,2}|ten|twenty|thirty|forty|fifty)\s+years(?:\s+old)?\b/gi,
    category: 'false_cognate',
    replacement: (m) => {
      const subj = (m[1] ?? 'I').toLowerCase();
      const verb = subj === 'i' ? 'am' : subj === 'he' || subj === 'she' ? 'is' : 'are';
      return `${m[1]} ${verb} ${m[2]} years old`;
    },
    hintEs: 'Pista (calco de edad): En inglés la edad no se "tiene" (have), se "es". ¿Qué verbo debes usar?',
    explanationEs: 'A diferencia del español ("tengo 20 años"), en inglés se usa el verbo "to be" ("I am 20 years old").',
  },
  {
    id: 'L1_HAVE_HUNGER',
    regex: /\b(I|you|he|she|we|they)\s+(?:have|has)\s+(hunger|thirst|cold|sleep|fear)\b/gi,
    category: 'false_cognate',
    replacement: (m) => {
      const subj = (m[1] ?? 'I').toLowerCase();
      const verb = subj === 'i' ? 'am' : subj === 'he' || subj === 'she' ? 'is' : 'are';
      const map: Record<string, string> = {
        hunger: 'hungry',
        thirst: 'thirsty',
        cold: 'cold',
        sleep: 'sleepy',
        fear: 'afraid',
      };
      return `${m[1]} ${verb} ${map[(m[2] ?? '').toLowerCase()] ?? m[2]}`;
    },
    hintEs: 'Pista (calco con "have"): Las sensaciones físicas en inglés usan "be + adjetivo", no "have + sustantivo".',
    explanationEs: 'En inglés se dice "I am hungry / thirsty / sleepy", nunca "I have hunger".',
  },
  {
    id: 'L1_DEPEND_OF',
    regex: /\b(depend|depends|depended|depending)\s+of\b/gi,
    category: 'preposition_article',
    replacement: (m) => `${m[1]} on`,
    hintEs: 'Pista (preposición): Revisa la preposición tras "depend". En inglés no se calca "de" ("of").',
    explanationEs: 'El verbo "depend" siempre rige "on" ("depends on"), no "of".',
  },
  {
    id: 'L1_LISTEN_MISSING_TO',
    regex: /\b(listen|listens|listened|listening)\s+(music|the\s+music|podcasts|english|me)\b/gi,
    category: 'preposition_article',
    replacement: (m) => `${m[1]} to ${m[2]}`,
    hintEs: 'Pista (preposición): El verbo "listen" necesita una preposición antes del objeto.',
    explanationEs: 'Siempre se usa "listen to" + objeto ("listen to music / listen to me").',
  },
  {
    id: 'L1_PEOPLE_IS',
    regex: /\bpeople\s+is\b/gi,
    category: 'verb_morphology',
    replacement: () => 'people are',
    hintEs: 'Pista (concordancia): "People" en inglés es siempre plural, a diferencia de "la gente" en español.',
    explanationEs: '"People" concuerda en plural: "people are", "people have".',
  },
  {
    id: 'L1_FALSE_FRIEND_ACTUAL',
    regex: /\b(actually)\b(?=\s+(?:working|living|studying|in\s+20\d\d))/gi,
    category: 'false_cognate',
    replacement: () => 'currently',
    hintEs: 'Pista (falso cognado): ¿Quieres decir "de hecho" o "en la actualidad"? Revisa "actually".',
    explanationEs: '"Actually" significa "en realidad / de hecho"; para "actualmente" usa "currently".',
  },
  {
    id: 'L1_WORD_ORDER_SHIRT',
    regex: /\b(shirt|car|house|book|idea|problem)\s+(formal|big|small|new|good|important|interesting)\b/gi,
    category: 'word_order',
    replacement: (m) => `${m[2]} ${m[1]}`,
    hintEs: 'Pista (orden adjetivo-sustantivo): En inglés el adjetivo va antes del sustantivo.',
    explanationEs: 'Invierte el orden respecto al español: "formal shirt", "big house", "important idea".',
  },
  {
    id: 'L1_3RD_PERSON_NO_S',
    regex: /\b(he|she|it|the\s+dog|my\s+friend)\s+(work|drink|eat|live|study|like|want|need|play)\b/gi,
    category: 'verb_morphology',
    replacement: (m) => {
      const verb = m[2] ?? '';
      const fixed = verb.endsWith('y') ? verb.slice(0, -1) + 'ies' : `${verb}s`;
      return `${m[1]} ${fixed}`;
    },
    hintEs: 'Pista (3.ª persona singular): Revisa la terminación del verbo en presente simple con he/she/it.',
    explanationEs: 'En presente simple afirmativo con 3.ª persona singular el verbo lleva -s/-es ("he works", "the dog drinks").',
  },
];

export function runLocalSpanishL1Check(text: string): WritingIssue[] {
  const issues: WritingIssue[] = [];
  for (const rule of SPANISH_L1_RULES) {
    rule.regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = rule.regex.exec(text)) !== null) {
      const full = match[0];
      const offset = match.index;
      issues.push({
        id: `${rule.id}-${offset}`,
        offset,
        length: full.length,
        badText: full.trim(),
        replacement: rule.replacement(match).trim(),
        category: rule.category,
        ruleId: rule.id,
        hintEs: rule.hintEs,
        explanationEs: rule.explanationEs,
        stage: 'prompted',
        attempts: 0,
      });
    }
  }
  return issues;
}

export function classifyLanguageToolCategory(ruleId: string, message: string): L1ErrorCategory {
  const combined = `${ruleId} ${message}`.toLowerCase();
  if (combined.includes('false_friend') || combined.includes('falso') || combined.includes('actually')) {
    return 'false_cognate';
  }
  if (combined.includes('prep') || combined.includes('article') || combined.includes('a_an')) {
    return 'preposition_article';
  }
  if (combined.includes('agreement') || combined.includes('verb') || combined.includes('tense')) {
    return 'verb_morphology';
  }
  if (combined.includes('subject') || combined.includes('pronoun')) {
    return 'pro_drop';
  }
  if (combined.includes('order')) {
    return 'word_order';
  }
  return 'verb_morphology';
}
