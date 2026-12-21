import data from '../data/course.json';

export type Word = {
  cm: string;
  en: string;
  ascii: string;
  pl?: string;
  plAscii?: string;
  comm?: string; // community spelling, where the community word list has the word
  commPl?: string;
  cls?: string;
  note?: string;
  kw?: string[];
  page?: number | null;
};

export type Sentence = { cm: string; en: string; ascii: string; page?: number | string | null };

export type Lesson = {
  id: string;
  title: string;
  words: Word[];
  sentences: Sentence[];
  replies?: [string, string][];
  gaps?: Gap[];
};

/** A sentence from the dictionary with one just-learned word blanked out. */
export type Gap = {
  words: string[];
  gap: number; // index of the blanked word
  answer: string;
  wordAscii: string;
  en: string;
  hints: string[]; // meaning of each word, '' when unknown
};

export type TeachPoint = { text: string; examples: [string, string][] };

export type Unit = { id: string; title: string; tip: string; hint?: string; teach?: TeachPoint[]; lessons: Lesson[] };

export type Course = {
  course: { id: string; title: string; source: string };
  spelling?: [string, string][];
  units: Unit[];
};

export const course = data as unknown as Course;

export const allLessons: Lesson[] = course.units.flatMap((u) => u.lessons);

export const allWords: Word[] = allLessons.flatMap((l) => l.words);

export function findLesson(id: string): { unit: Unit; lesson: Lesson; index: number } | undefined {
  let index = 0;
  for (const unit of course.units) {
    for (const lesson of unit.lessons) {
      if (lesson.id === id) return { unit, lesson, index };
      index++;
    }
  }
  return undefined;
}
