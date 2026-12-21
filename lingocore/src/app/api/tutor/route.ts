import { NextResponse } from 'next/server';
import type { CEFRLevel, L1ErrorCategory } from '@/types/domain';
import { runLocalSpanishL1Check } from '@/lib/languagetool/localFallback';

interface TutorRequestBody {
  message: string;
  scenario: string;
  cefr: CEFRLevel;
  ngslBand: number;
  topL1Errors: L1ErrorCategory[];
  attemptNumber?: number;
}

/**
 * Arquitectura de prompting en 4 capas (Open TutorAI + Lyster & Saito):
 * 1. Global Context Layer
 * 2. Instructional Logic Layer (Prompts > Recasts)
 * 3. Adaptive Variable Layer (MCER, NGSL, Top-3 L1)
 * 4. Compositional Post-Turn Evaluation
 *
 * Si GEMINI_API_KEY está configurada en .env.local (nunca NEXT_PUBLIC_*),
 * consulta Gemini; de lo contrario, opera 100% gratis en modo local pedagógico.
 */
function buildFourLayerPrompt(body: TutorRequestBody): string {
  return [
    '### LAYER 1: GLOBAL CONTEXT',
    'You are LingoCore, a supportive English SLA tutor for a Spanish native speaker.',
    `Active Role-Play Scenario: ${body.scenario}. Keep turns concise (2-3 sentences).`,
    '',
    '### LAYER 2: INSTRUCTIONAL LOGIC (Lyster & Saito Prompts > Recasts)',
    'NEVER immediately rewrite/recast a learner error.',
    'Step 1: Acknowledge meaning naturally, then give a concise metalinguistic hint in Spanish pointing to the error type and ask the learner to self-repair.',
    'Step 2: Only if attemptNumber >= 2, reveal the corrected form with a brief Spanish L1 contrast.',
    '',
    '### LAYER 3: ADAPTIVE VARIABLES',
    `Learner CEFR: ${body.cefr} | NGSL Band: ${body.ngslBand}/7`,
    `Top recurring Spanish L1 interferences: ${body.topL1Errors.join(', ') || 'none yet'}`,
    '',
    '### LAYER 4: COMPOSITIONAL RESPONSE FORMAT (JSON)',
    'Return strict JSON: { "replyEn": string, "hasError": boolean, "promptHintEs": string | null, "revealedCorrection": string | null, "l1Category": string | null }',
  ].join('\n');
}

export async function POST(request: Request) {
  let body: TutorRequestBody;
  try {
    body = (await request.json()) as TutorRequestBody;
  } catch {
    return NextResponse.json({ error: 'Solicitud inválida' }, { status: 400 });
  }

  const userMsg = (body.message ?? '').trim();
  if (!userMsg) {
    return NextResponse.json({ error: 'Mensaje vacío' }, { status: 400 });
  }

  const attemptNumber = body.attemptNumber ?? 1;
  const geminiKey = process.env.GEMINI_API_KEY;

  // Optional BYOK Gemini call (server-side only)
  if (geminiKey) {
    try {
      const systemInstruction = buildFourLayerPrompt(body);
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: `${systemInstruction}\n\nLearner turn (attempt ${attemptNumber}): ${userMsg}` }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.5 },
          }),
          signal: AbortSignal.timeout(10000),
        }
      );

      if (res.ok) {
        const data = (await res.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        };
        const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (rawText) {
          const parsed = JSON.parse(rawText) as {
            replyEn?: string;
            hasError?: boolean;
            promptHintEs?: string | null;
            revealedCorrection?: string | null;
            l1Category?: L1ErrorCategory | null;
          };
          return NextResponse.json({
            mode: 'gemini_byok',
            replyEn: parsed.replyEn ?? 'Good point! Could you tell me a little more about that?',
            hasError: Boolean(parsed.hasError),
            promptHintEs: parsed.promptHintEs ?? null,
            revealedCorrection: parsed.revealedCorrection ?? null,
            l1Category: parsed.l1Category ?? null,
          });
        }
      }
    } catch {
      // Fall back gracefully to local pedagogical engine
    }
  }

  // Local deterministic SLA engine (100% free & offline-safe)
  const localIssues = runLocalSpanishL1Check(userMsg);
  if (localIssues.length > 0) {
    const first = localIssues[0]!;
    if (attemptNumber < 2) {
      return NextResponse.json({
        mode: 'local_sla_tutor',
        replyEn: `I understood your idea! Before we continue our "${body.scenario}" chat, try fixing one small detail in your sentence.`,
        hasError: true,
        promptHintEs: first.hintEs,
        revealedCorrection: null,
        l1Category: first.category,
        exampleWrong: first.badText,
        exampleRight: first.replacement,
      });
    }

    return NextResponse.json({
      mode: 'local_sla_tutor',
      replyEn: `Great effort! The natural way to say that is "${first.replacement}". Now let's keep going — what would you do next in this situation?`,
      hasError: true,
      promptHintEs: first.explanationEs,
      revealedCorrection: first.replacement,
      l1Category: first.category,
      exampleWrong: first.badText,
      exampleRight: first.replacement,
    });
  }

  // Natural conversational follow-up based on scenario
  const followUps: Record<string, string[]> = {
    'Job Interview': [
      'That sounds like a solid experience. Could you give me a specific example of a challenge you solved?',
      'Interesting! How did your team measure success on that project?',
    ],
    'Coffee Shop & Small Talk': [
      'Nice choice! Are you working on anything interesting today, or just taking a short break?',
      'That sounds great. Have you tried any other places around this neighborhood?',
    ],
    'Mediation: Summarize an Article': [
      'Clear summary! How would you explain the main takeaway to a friend who has only thirty seconds?',
      'Well structured. Which detail from the text surprised you the most, and why?',
    ],
  };

  const pool = followUps[body.scenario] ?? [
    'That was very clear and natural! Can you expand on your reason with one concrete example?',
  ];
  const replyEn = pool[userMsg.length % pool.length]!;

  return NextResponse.json({
    mode: 'local_sla_tutor',
    replyEn,
    hasError: false,
    promptHintEs: null,
    revealedCorrection: null,
    l1Category: null,
  });
}
