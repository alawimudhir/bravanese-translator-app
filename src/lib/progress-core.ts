// Pure progress rules (XP, streak, word review schedule), kept apart from
// storage so they can be tested without React Native.

export type WordState = { box: number; due: number; seen: number; wrong: number };

export type Progress = {
  xp: number;
  streak: number;
  lastDay: string | null; // YYYY-MM-DD in the learner's local time
  completed: Record<string, number>; // lesson id -> times completed
  words: Record<string, WordState>; // word ascii -> review state
};

export const emptyProgress: Progress = { xp: 0, streak: 0, lastDay: null, completed: {}, words: {} };

const DAY = 24 * 60 * 60 * 1000;
// Days until a word comes back, by how many times in a row it was right.
export const INTERVALS = [0, 1, 2, 4, 7, 15, 30];

export function localDay(d: Date): string {
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function daysBetween(a: string, b: string): number {
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb, db] = b.split('-').map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / DAY);
}

export function reviewWord(p: Progress, ascii: string, correct: boolean, now: number): Progress {
  const prev = p.words[ascii] ?? { box: 0, due: now, seen: 0, wrong: 0 };
  const box = correct ? Math.min(prev.box + 1, INTERVALS.length - 1) : 0;
  const next: WordState = {
    box,
    due: now + INTERVALS[box] * DAY,
    seen: prev.seen + 1,
    wrong: prev.wrong + (correct ? 0 : 1),
  };
  return { ...p, words: { ...p.words, [ascii]: next } };
}

export function finishLesson(p: Progress, lessonId: string, xpEarned: number, now: Date): Progress {
  const today = localDay(now);
  let streak = p.streak;
  if (p.lastDay !== today) {
    streak = p.lastDay && daysBetween(p.lastDay, today) === 1 ? p.streak + 1 : 1;
  }
  return {
    ...p,
    xp: p.xp + xpEarned,
    streak,
    lastDay: today,
    completed: lessonId === 'practice' ? p.completed : { ...p.completed, [lessonId]: (p.completed[lessonId] ?? 0) + 1 },
  };
}

/** The streak shown on screen: it lapses if the learner missed a whole day. */
export function currentStreak(p: Progress, now: Date): number {
  if (!p.lastDay) return 0;
  return daysBetween(p.lastDay, localDay(now)) <= 1 ? p.streak : 0;
}

/** Words due for review first, then the ones missed most often. */
export function weakestWords(p: Progress, known: string[], n: number, now: number): string[] {
  return known
    .filter((a) => p.words[a])
    .sort((a, b) => {
      const wa = p.words[a];
      const wb = p.words[b];
      const dueA = wa.due <= now ? 0 : 1;
      const dueB = wb.due <= now ? 0 : 1;
      return dueA - dueB || wa.box - wb.box || wb.wrong - wa.wrong;
    })
    .slice(0, n);
}
