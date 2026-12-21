import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Rating,
  type Card,
  type Grade,
  type RecordLogItem,
  type ReviewLog,
} from 'ts-fsrs';

export type RatingValue = 1 | 2 | 3 | 4;

export interface RatingPreview {
  rating: RatingValue;
  label: string;
  shortDescEs: string;
  intervalText: string;
  due: Date;
  card: Card;
  log: ReviewLog;
}

export const RATING_METADATA: Record<
  RatingValue,
  { label: string; shortDescEs: string; grade: Grade }
> = {
  1: {
    label: 'Again',
    shortDescEs: 'Olvidado (reiniciar paso)',
    grade: Rating.Again,
  },
  2: {
    label: 'Hard',
    shortDescEs: 'Recordado con esfuerzo (nunca tras fallo)',
    grade: Rating.Hard,
  },
  3: {
    label: 'Good',
    shortDescEs: 'Recordado con normalidad',
    grade: Rating.Good,
  },
  4: {
    label: 'Easy',
    shortDescEs: 'Recordado sin esfuerzo',
    grade: Rating.Easy,
  },
};

export function clampRetention(value: number): number {
  if (Number.isNaN(value)) return 0.9;
  return Math.min(0.95, Math.max(0.75, Math.round(value * 100) / 100));
}

export function createFsrsScheduler(desiredRetention = 0.9) {
  const params = generatorParameters({
    request_retention: clampRetention(desiredRetention),
    enable_fuzz: true,
    enable_short_term: true,
    learning_steps: ['1m', '10m'],
    relearning_steps: ['10m'],
  });
  return fsrs(params);
}

export function createNewFsrsCard(now: Date = new Date()): Card {
  return createEmptyCard(now);
}

export function formatIntervalEs(now: Date, due: Date): string {
  const diffMs = Math.max(0, due.getTime() - now.getTime());
  const diffMin = Math.round(diffMs / 60000);
  if (diffMin < 1) return '<1 min';
  if (diffMin < 60) return `${diffMin} min`;
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) return `${diffHours} h`;
  const diffDays = Math.round(diffHours / 24);
  if (diffDays < 30) return `${diffDays} d`;
  const diffMonths = Math.round(diffDays / 30);
  return `${diffMonths} mes${diffMonths === 1 ? '' : 'es'}`;
}

export function previewCardRatings(
  card: Card,
  desiredRetention = 0.9,
  now: Date = new Date()
): RatingPreview[] {
  const scheduler = createFsrsScheduler(desiredRetention);
  const recordLog = scheduler.repeat(card, now);

  const ratings: RatingValue[] = [1, 2, 3, 4];
  return ratings.map((rating) => {
    const meta = RATING_METADATA[rating];
    const item: RecordLogItem = recordLog[meta.grade];
    return {
      rating,
      label: meta.label,
      shortDescEs: meta.shortDescEs,
      intervalText: formatIntervalEs(now, new Date(item.card.due)),
      due: new Date(item.card.due),
      card: item.card,
      log: item.log,
    };
  });
}

export function reviewFsrsCard(
  card: Card,
  rating: RatingValue,
  desiredRetention = 0.9,
  now: Date = new Date()
): RecordLogItem {
  const scheduler = createFsrsScheduler(desiredRetention);
  const grade = RATING_METADATA[rating].grade;
  return scheduler.next(card, now, grade);
}

export function rollbackFsrsCard(
  card: Card,
  log: ReviewLog,
  desiredRetention = 0.9
): Card {
  const scheduler = createFsrsScheduler(desiredRetention);
  return scheduler.rollback(card, log);
}

export interface ForecastDay {
  dateKey: string;
  labelEs: string;
  dueCount: number;
}

export function forecastSevenDays(
  cards: { fsrs: Card }[],
  now: Date = new Date()
): ForecastDay[] {
  const days: ForecastDay[] = [];
  const dayNames = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  for (let i = 0; i < 7; i++) {
    const d = new Date(startOfToday);
    d.setDate(startOfToday.getDate() + i);
    const nextD = new Date(d);
    nextD.setDate(d.getDate() + 1);

    let dueCount = 0;
    for (const c of cards) {
      const dueDate = new Date(c.fsrs.due);
      if (i === 0) {
        if (dueDate.getTime() < nextD.getTime()) dueCount += 1;
      } else {
        if (dueDate.getTime() >= d.getTime() && dueDate.getTime() < nextD.getTime()) {
          dueCount += 1;
        }
      }
    }

    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    days.push({
      dateKey: `${yyyy}-${mm}-${dd}`,
      labelEs: i === 0 ? 'Hoy' : `${dayNames[d.getDay()]} ${d.getDate()}`,
      dueCount,
    });
  }

  return days;
}
