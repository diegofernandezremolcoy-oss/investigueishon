import Dexie, { type Table } from 'dexie';
import { STARTER_CARDS } from '@/data/ngsl-seed';
import {
  createNewFsrsCard,
  reviewFsrsCard,
  rollbackFsrsCard,
  type RatingValue,
} from '@/lib/fsrs/scheduler';
import type {
  DictionaryCacheEntry,
  L1ErrorCategory,
  L1ErrorRecord,
  LingoCard,
  Pillar,
  StoredRevlog,
  StudySession,
  UserSettings,
} from '@/types/domain';

export class LingoCoreDB extends Dexie {
  cards!: Table<LingoCard, string>;
  revlogs!: Table<StoredRevlog, number>;
  studySessions!: Table<StudySession, number>;
  l1Errors!: Table<L1ErrorRecord, number>;
  settings!: Table<UserSettings, string>;
  dictionaryCache!: Table<DictionaryCacheEntry, string>;

  constructor(dbName = 'LingoCoreDB') {
    super(dbName);
    this.version(1).stores({
      cards: 'id, lemma, ngslBand, cefr, l1Category, kind, createdAt',
      revlogs: '++id, cardId, reviewedAt, rating',
      studySessions: '++id, pillar, createdAt',
      l1Errors: '++id, category, lastSeenAt',
      settings: 'id',
      dictionaryCache: 'word, cachedAt',
    });
  }
}

export const db = new LingoCoreDB();

export const DEFAULT_SETTINGS: UserSettings = {
  id: 'default',
  targetCefr: 'B2',
  currentCefr: 'A2',
  desiredRetention: 0.9,
  weeklyGoalMinutes: 240,
  knownLemmas: [],
  estimatedNgslBand: 2,
  diagnosticCompleted: false,
  speechMode: 'web_speech',
  webGpuConsent: false,
  updatedAt: new Date().toISOString(),
};

let seedPromise: Promise<void> | null = null;

export async function ensureSeeded(database: LingoCoreDB = db): Promise<void> {
  if (database === db && seedPromise) {
    return seedPromise;
  }

  const run = async () => {
    const existingSettings = await database.settings.get('default');
    if (!existingSettings) {
      await database.settings.put({
        ...DEFAULT_SETTINGS,
        updatedAt: new Date().toISOString(),
      });
    }

    const cardCount = await database.cards.count();
    if (cardCount === 0) {
      const now = new Date();
      const iso = now.toISOString();
      const initialCards: LingoCard[] = STARTER_CARDS.map((bp) => ({
        ...bp,
        fsrs: createNewFsrsCard(now),
        createdAt: iso,
        updatedAt: iso,
      }));
      await database.cards.bulkPut(initialCards);
    }

    const l1Count = await database.l1Errors.count();
    if (l1Count === 0) {
      const iso = new Date().toISOString();
      await database.l1Errors.bulkAdd([
        {
          category: 'false_cognate',
          exampleWrong: 'I bought a novel at the library.',
          exampleRight: 'I bought a novel at the bookstore.',
          hintEs: 'Library = biblioteca; bookstore = librería.',
          occurrences: 2,
          lastSeenAt: iso,
          injectedAsCard: true,
        },
        {
          category: 'pro_drop',
          exampleWrong: 'Is important to study every day.',
          exampleRight: 'It is important to study every day.',
          hintEs: 'El inglés requiere sujeto explícito ("It") en oraciones impersonales.',
          occurrences: 2,
          lastSeenAt: iso,
          injectedAsCard: true,
        },
        {
          category: 'vowel_contrast',
          exampleWrong: 'ship (/iː/) vs sheep (/iː/)',
          exampleRight: 'ship (/ʃɪp/) vs sheep (/ʃiːp/)',
          hintEs: 'Contrasta /ɪ/ relajada y breve con /iː/ tensa y larga.',
          occurrences: 1,
          lastSeenAt: iso,
          injectedAsCard: false,
        },
      ]);
    }
  };

  if (database === db) {
    seedPromise = run();
    return seedPromise;
  }
  return run();
}

export async function submitCardReview(
  cardId: string,
  rating: RatingValue,
  now: Date = new Date(),
  database: LingoCoreDB = db
): Promise<{ card: LingoCard; revlogId: number }> {
  return database.transaction('rw', database.cards, database.revlogs, database.settings, async () => {
    const existing = await database.cards.get(cardId);
    if (!existing) {
      throw new Error(`Card not found: ${cardId}`);
    }
    const settings = (await database.settings.get('default')) ?? DEFAULT_SETTINGS;
    const result = reviewFsrsCard(existing.fsrs, rating, settings.desiredRetention, now);

    const updatedCard: LingoCard = {
      ...existing,
      fsrs: result.card,
      updatedAt: now.toISOString(),
    };

    await database.cards.put(updatedCard);
    const revlogId = await database.revlogs.add({
      cardId,
      rating,
      log: result.log,
      reviewedAt: now.toISOString(),
    });

    return { card: updatedCard, revlogId };
  });
}

export async function undoLastReview(
  cardId: string,
  database: LingoCoreDB = db
): Promise<LingoCard | null> {
  return database.transaction('rw', database.cards, database.revlogs, database.settings, async () => {
    const existing = await database.cards.get(cardId);
    if (!existing) return null;

    const logs = await database.revlogs.where('cardId').equals(cardId).toArray();
    if (logs.length === 0) return null;

    logs.sort((a, b) => (b.id ?? 0) - (a.id ?? 0));
    const latest = logs[0]!;

    const settings = (await database.settings.get('default')) ?? DEFAULT_SETTINGS;
    const restoredFsrs = rollbackFsrsCard(existing.fsrs, latest.log, settings.desiredRetention);

    const restoredCard: LingoCard = {
      ...existing,
      fsrs: restoredFsrs,
      updatedAt: new Date().toISOString(),
    };

    await database.cards.put(restoredCard);
    if (latest.id !== undefined) {
      await database.revlogs.delete(latest.id);
    }
    return restoredCard;
  });
}

export async function logStudySession(
  pillar: Pillar,
  minutes: number,
  itemsCompleted: number,
  notes?: string,
  database: LingoCoreDB = db
): Promise<number> {
  const safeMinutes = Math.max(0.5, Math.round(minutes * 10) / 10);
  return database.studySessions.add({
    pillar,
    minutes: safeMinutes,
    itemsCompleted,
    notes,
    createdAt: new Date().toISOString(),
  });
}

export async function recordL1Error(
  category: L1ErrorCategory,
  exampleWrong: string,
  exampleRight: string,
  hintEs: string,
  database: LingoCoreDB = db
): Promise<L1ErrorRecord> {
  const existing = await database.l1Errors.where('category').equals(category).first();
  const iso = new Date().toISOString();

  if (existing && existing.id !== undefined) {
    const updated: L1ErrorRecord = {
      ...existing,
      exampleWrong,
      exampleRight,
      hintEs,
      occurrences: existing.occurrences + 1,
      lastSeenAt: iso,
    };
    await database.l1Errors.put(updated);
    return updated;
  }

  const record: L1ErrorRecord = {
    category,
    exampleWrong,
    exampleRight,
    hintEs,
    occurrences: 1,
    lastSeenAt: iso,
    injectedAsCard: false,
  };
  const id = await database.l1Errors.add(record);
  return { ...record, id };
}

export async function addAtomicCard(
  input: Omit<LingoCard, 'id' | 'fsrs' | 'createdAt' | 'updatedAt'> & { id?: string },
  database: LingoCoreDB = db
): Promise<LingoCard> {
  const now = new Date();
  const iso = now.toISOString();
  const id = input.id ?? `card-${input.lemma.toLowerCase().replace(/[^a-z0-9]/g, '')}-${Date.now()}`;
  const card: LingoCard = {
    ...input,
    id,
    fsrs: createNewFsrsCard(now),
    createdAt: iso,
    updatedAt: iso,
  };
  await database.cards.put(card);
  return card;
}

export interface BackupPayload {
  version: 1;
  exportedAt: string;
  cards: LingoCard[];
  revlogs: StoredRevlog[];
  studySessions: StudySession[];
  l1Errors: L1ErrorRecord[];
  settings: UserSettings[];
  dictionaryCache: DictionaryCacheEntry[];
}

export async function exportBackupJson(database: LingoCoreDB = db): Promise<string> {
  const [cards, revlogs, studySessions, l1Errors, settings, dictionaryCache] = await Promise.all([
    database.cards.toArray(),
    database.revlogs.toArray(),
    database.studySessions.toArray(),
    database.l1Errors.toArray(),
    database.settings.toArray(),
    database.dictionaryCache.toArray(),
  ]);

  const payload: BackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    cards,
    revlogs,
    studySessions,
    l1Errors,
    settings,
    dictionaryCache,
  };

  return JSON.stringify(payload, null, 2);
}

export async function importBackupJson(
  rawJson: string,
  database: LingoCoreDB = db
): Promise<{ cardsCount: number; revlogsCount: number }> {
  const parsed = JSON.parse(rawJson) as Partial<BackupPayload>;
  if (parsed.version !== 1 || !Array.isArray(parsed.cards)) {
    throw new Error('Formato de respaldo JSON inválido para LingoCore v1.');
  }

  // Hydrate Date fields in FSRS cards and revlogs
  const hydratedCards: LingoCard[] = parsed.cards.map((c) => ({
    ...c,
    fsrs: {
      ...c.fsrs,
      due: new Date(c.fsrs.due),
      last_review: c.fsrs.last_review ? new Date(c.fsrs.last_review) : undefined,
    },
  }));

  const hydratedRevlogs: StoredRevlog[] = (parsed.revlogs ?? []).map((r) => ({
    ...r,
    log: {
      ...r.log,
      due: new Date(r.log.due),
      review: new Date(r.log.review),
    },
  }));

  await database.transaction(
    'rw',
    [
      database.cards,
      database.revlogs,
      database.studySessions,
      database.l1Errors,
      database.settings,
      database.dictionaryCache,
    ],
    async () => {
      await Promise.all([
        database.cards.clear(),
        database.revlogs.clear(),
        database.studySessions.clear(),
        database.l1Errors.clear(),
        database.settings.clear(),
        database.dictionaryCache.clear(),
      ]);

      if (hydratedCards.length) await database.cards.bulkPut(hydratedCards);
      if (hydratedRevlogs.length) await database.revlogs.bulkPut(hydratedRevlogs);
      if (parsed.studySessions?.length) await database.studySessions.bulkPut(parsed.studySessions);
      if (parsed.l1Errors?.length) await database.l1Errors.bulkPut(parsed.l1Errors);
      if (parsed.settings?.length) await database.settings.bulkPut(parsed.settings);
      if (parsed.dictionaryCache?.length) {
        await database.dictionaryCache.bulkPut(parsed.dictionaryCache);
      }
    }
  );

  return {
    cardsCount: hydratedCards.length,
    revlogsCount: hydratedRevlogs.length,
  };
}
