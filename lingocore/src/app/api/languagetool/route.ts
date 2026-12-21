import { NextResponse } from 'next/server';
import {
  classifyLanguageToolCategory,
  runLocalSpanishL1Check,
} from '@/lib/languagetool/localFallback';
import type { WritingIssue } from '@/types/domain';

// In-memory rate limiter: max 18 requests per rolling 60s window
const requestTimestamps: number[] = [];
const MAX_REQ_PER_MIN = 18;
const MAX_CHUNK_BYTES = 18000;

function checkRateLimit(): boolean {
  const now = Date.now();
  while (requestTimestamps.length > 0 && now - requestTimestamps[0]! > 60000) {
    requestTimestamps.shift();
  }
  if (requestTimestamps.length >= MAX_REQ_PER_MIN) {
    return false;
  }
  requestTimestamps.push(now);
  return true;
}

function chunkText(text: string): string[] {
  if (Buffer.byteLength(text, 'utf8') <= MAX_CHUNK_BYTES) return [text];
  const chunks: string[] = [];
  let current = '';
  for (const para of text.split(/\n+/)) {
    if (Buffer.byteLength(current + '\n' + para, 'utf8') > MAX_CHUNK_BYTES && current) {
      chunks.push(current);
      current = para;
    } else {
      current = current ? `${current}\n${para}` : para;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

interface LTMatch {
  message: string;
  shortMessage?: string;
  offset: number;
  length: number;
  replacements?: { value: string }[];
  rule?: { id?: string; description?: string };
}

export async function POST(request: Request) {
  let body: { text?: string };
  try {
    body = (await request.json()) as { text?: string };
  } catch {
    return NextResponse.json({ error: 'Cuerpo JSON inválido' }, { status: 400 });
  }

  const text = (body.text ?? '').trim();
  if (!text) {
    return NextResponse.json({ issues: [], source: 'empty' });
  }

  const localIssues = runLocalSpanishL1Check(text);

  if (!checkRateLimit()) {
    return NextResponse.json({
      issues: localIssues,
      source: 'local_fallback_ratelimited',
      notice: 'Límite de 18 req/min alcanzado en LanguageTool; usando reglas contrastivas L1 locales.',
    });
  }

  const chunks = chunkText(text);
  const ltIssues: WritingIssue[] = [];
  let offsetBase = 0;
  let usedRemote = false;

  try {
    for (const chunk of chunks) {
      const form = new URLSearchParams();
      form.set('text', chunk);
      form.set('language', 'en-US');
      form.set('motherTongue', 'es');
      form.set('level', 'picky');

      const res = await fetch('https://api.languagetool.org/v2/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
        signal: AbortSignal.timeout(7000),
      });

      if (!res.ok) break;
      usedRemote = true;
      const data = (await res.json()) as { matches?: LTMatch[] };

      for (const m of data.matches ?? []) {
        const ruleId = m.rule?.id ?? 'LT_GENERIC';
        const badText = chunk.slice(m.offset, m.offset + m.length);
        const replacement = m.replacements?.[0]?.value ?? badText;
        const category = classifyLanguageToolCategory(ruleId, m.message);

        ltIssues.push({
          id: `LT-${ruleId}-${offsetBase + m.offset}`,
          offset: offsetBase + m.offset,
          length: m.length,
          badText,
          replacement,
          category,
          ruleId,
          hintEs: `Pista (${category.replace('_', ' ')}): Revisa "${badText}". ${m.shortMessage || m.message}`,
          explanationEs: `${m.message} Sugerencia óptima: "${replacement}".`,
          stage: 'prompted',
          attempts: 0,
        });
      }

      offsetBase += chunk.length + 1;
    }
  } catch {
    // Graceful offline fallback
  }

  // Merge local L1 contrastive issues with LanguageTool issues without duplicate overlapping offsets
  const merged: WritingIssue[] = [...localIssues];
  for (const lt of ltIssues) {
    const overlaps = merged.some(
      (loc) => Math.abs(loc.offset - lt.offset) < Math.max(loc.length, lt.length, 4)
    );
    if (!overlaps) {
      merged.push(lt);
    }
  }

  return NextResponse.json({
    issues: merged,
    source: usedRemote ? 'languagetool+local_l1' : 'local_l1_offline',
  });
}
