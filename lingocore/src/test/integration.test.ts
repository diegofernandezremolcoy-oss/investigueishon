import { describe, expect, it, beforeEach } from 'vitest';
import {
  LingoCoreDB,
  ensureSeeded,
  submitCardReview,
  logStudySession,
  exportBackupJson,
  importBackupJson,
} from '@/db/database';

describe('LingoCore Integration: 5 FSRS Reviews + Backup Export/Import', () => {
  let testDb: LingoCoreDB;

  beforeEach(async () => {
    testDb = new LingoCoreDB(`LingoCoreInt_${Math.random().toString(36).slice(2)}`);
    await ensureSeeded(testDb);
  });

  it('completes 5 consecutive reviews, logs study session, and round-trips JSON backup', async () => {
    const cards = await testDb.cards.toArray();
    expect(cards.length).toBeGreaterThanOrEqual(5);

    const now = new Date('2026-12-21T15:00:00Z');
    for (let i = 0; i < 5; i++) {
      await submitCardReview(cards[i]!.id, 3, now, testDb);
    }
    await logStudySession('language', 6, 5, 'Integración 5 repasos', testDb);

    const revlogs = await testDb.revlogs.toArray();
    expect(revlogs).toHaveLength(5);

    const sessions = await testDb.studySessions.toArray();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.pillar).toBe('language');

    // Export & import into a fresh DB
    const json = await exportBackupJson(testDb);
    const restoredDb = new LingoCoreDB(`LingoCoreRestored_${Math.random().toString(36).slice(2)}`);
    const result = await importBackupJson(json, restoredDb);

    expect(result.cardsCount).toBe(cards.length);
    expect(result.revlogsCount).toBe(5);

    const restoredSessions = await restoredDb.studySessions.toArray();
    expect(restoredSessions).toHaveLength(1);
  });
});
