import { describe, expect, it, beforeEach } from 'vitest';
import {
  createNewFsrsCard,
  previewCardRatings,
  reviewFsrsCard,
  rollbackFsrsCard,
  forecastSevenDays,
} from '@/lib/fsrs/scheduler';
import { LingoCoreDB, ensureSeeded, submitCardReview, undoLastReview } from '@/db/database';
import { analyzeTextCoverage } from '@/lib/profiler/textProfiler';
import { runLocalSpanishL1Check } from '@/lib/languagetool/localFallback';

describe('FSRS v6 Scheduler & Dexie Local-First Persistence', () => {
  let testDb: LingoCoreDB;

  beforeEach(async () => {
    testDb = new LingoCoreDB(`LingoCoreTest_${Math.random().toString(36).slice(2)}`);
    await ensureSeeded(testDb);
  });

  it('creates a new FSRS card, previews 4 ratings, reviews, and rolls back cleanly', () => {
    const now = new Date('2026-12-21T12:00:00Z');
    const card = createNewFsrsCard(now);
    expect(card.reps).toBe(0);

    const previews = previewCardRatings(card, 0.9, now);
    expect(previews).toHaveLength(4);
    expect(previews.map((p) => p.label)).toEqual(['Again', 'Hard', 'Good', 'Easy']);

    const reviewed = reviewFsrsCard(card, 3, 0.9, now); // Good
    expect(reviewed.card.reps).toBe(1);
    expect(reviewed.log.rating).toBe(3);

    const restored = rollbackFsrsCard(reviewed.card, reviewed.log, 0.9);
    expect(restored.reps).toBe(0);
    expect(restored.state).toBe(card.state);
  });

  it('persists immutable revlogs in Dexie transaction and supports undoLastReview (rollback)', async () => {
    const cards = await testDb.cards.toArray();
    expect(cards.length).toBeGreaterThanOrEqual(5);

    const target = cards[0]!;
    const initialReps = target.fsrs.reps;

    const now = new Date('2026-12-21T12:00:00Z');
    const { card: updated, revlogId } = await submitCardReview(target.id, 3, now, testDb);
    expect(updated.fsrs.reps).toBe(initialReps + 1);
    expect(revlogId).toBeGreaterThan(0);

    const logsAfter = await testDb.revlogs.where('cardId').equals(target.id).toArray();
    expect(logsAfter).toHaveLength(1);
    expect(logsAfter[0]!.rating).toBe(3);

    const rolledBack = await undoLastReview(target.id, testDb);
    expect(rolledBack).not.toBeNull();
    expect(rolledBack!.fsrs.reps).toBe(initialReps);

    const logsAfterUndo = await testDb.revlogs.where('cardId').equals(target.id).toArray();
    expect(logsAfterUndo).toHaveLength(0);
  });

  it('computes 7-day FSRS load forecast accurately', async () => {
    const cards = await testDb.cards.toArray();
    const forecast = forecastSevenDays(cards, new Date());
    expect(forecast).toHaveLength(7);
    expect(forecast[0]!.labelEs).toBe('Hoy');
    expect(forecast[0]!.dueCount).toBe(cards.length);
  });
});

describe('NGSL Lexical Coverage Profiler', () => {
  it('calculates exact coverage percentage and flags <95% vs >=98%', () => {
    const easyText = 'The good student reads a new book every day at home.';
    const easyRes = analyzeTextCoverage(easyText, { knownBandMax: 1 });
    expect(easyRes.totalTokens).toBe(11);
    expect(easyRes.knownTokens).toBe(11);
    expect(easyRes.coveragePercent).toBe(100);
    expect(easyRes.bandStatus).toBe('fluent_optimal');

    const hardText = 'The student analyzed quintessential idiosyncrasies with meticulous acumen.';
    const hardRes = analyzeTextCoverage(hardText, { knownBandMax: 1 });
    expect(hardRes.coveragePercent).toBeLessThan(95);
    expect(hardRes.bandStatus).toBe('too_hard');
    expect(hardRes.unknownLemmas).toContain('quintessential');
  });
});

describe('Spanish L1 Contrastive Interference Rules', () => {
  it('detects pro-drop, false cognates, and preposition calques with metalinguistic prompts', () => {
    const text = 'Is important to study. I have 25 years and it depends of practice.';
    const issues = runLocalSpanishL1Check(text);
    const categories = issues.map((i) => i.category);

    expect(categories).toContain('pro_drop');
    expect(categories).toContain('false_cognate');
    expect(categories).toContain('preposition_article');
    expect(issues.every((i) => i.stage === 'prompted' && i.hintEs.length > 10)).toBe(true);
  });
});
