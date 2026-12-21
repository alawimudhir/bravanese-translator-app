import { fold } from './answer.ts';
import type { Gap, Lesson, Sentence, TeachPoint, Word } from './course.ts';
import { type Rng, sample, shuffle } from './random.ts';

export type Exercise =
  | { kind: 'teach'; title: string; points: TeachPoint[] }
  | { kind: 'intro'; word: Word }
  | { kind: 'gap'; gap: Gap; choices: string[]; answer: string }
  | { kind: 'pickMeaning'; word: Word; choices: string[]; answer: string }
  | { kind: 'pickWord'; word: Word; choices: string[]; answer: string }
  | { kind: 'match'; pairs: { cm: string; en: string }[] }
  | { kind: 'typeIt'; word: Word }
  | { kind: 'plural'; word: Word; choices: string[]; answer: string }
  | { kind: 'reply'; prompt: string; choices: string[]; answer: string }
  | { kind: 'sentenceMeaning'; sentence: Sentence; choices: string[]; answer: string }
  | { kind: 'build'; sentence: Sentence; tiles: string[]; answer: string[] };

/** Words in an exercise, so progress can track how well each one is known. */
export function wordsIn(ex: Exercise): string[] {
  switch (ex.kind) {
    case 'intro':
    case 'pickMeaning':
    case 'pickWord':
    case 'typeIt':
    case 'plural':
      return [ex.word.ascii];
    case 'gap':
      return [ex.gap.wordAscii];
    case 'match':
      return [];
    default:
      return [];
  }
}

function choicesFor(answer: string, pool: string[], n: number, rng: Rng): string[] {
  const others = Array.from(new Set(pool.filter((p) => p !== answer)));
  return shuffle([answer, ...sample(others, n - 1, rng)], rng);
}

/**
 * Wrong answers for a gap: other taught words in the same form (singular or plural),
 * this lesson's words first. Never the blanked word itself in either form.
 */
function gapChoices(g: Gap, lessonWords: Word[], pool: Word[], rng: Rng): string[] {
  const blanked = pool.filter((w) => w.ascii === g.wordAscii);
  const isPlural = blanked.some((w) => w.pl && fold(w.pl) === fold(g.answer));
  const banned = new Set([fold(g.answer), g.wordAscii, ...blanked.map((w) => w.plAscii ?? '')]);
  const formOf = (w: Word) => (isPlural ? w.pl : w.cm);
  const ok = (f: string | undefined): f is string => !!f && !f.includes(' ') && !banned.has(fold(f)) && !g.words.includes(f);
  const near = Array.from(new Set(lessonWords.map(formOf).filter(ok)));
  const far = Array.from(new Set(pool.map(formOf).filter(ok))).filter((f) => !near.includes(f));
  let wrong = [...sample(near, 2, rng), ...sample(far, 3, rng)].slice(0, 3);
  if (wrong.length < 3) {
    // Early on there are few plurals to choose from; top up with any other taught form.
    const any = pool.flatMap((w) => [w.cm, w.pl]).filter(ok).filter((f) => !wrong.includes(f));
    wrong = [...wrong, ...sample(Array.from(new Set(any)), 3 - wrong.length, rng)];
  }
  return shuffle([g.answer, ...wrong], rng);
}

export function gapExercise(g: Gap, lessonWords: Word[], pool: Word[], rng: Rng): Exercise {
  return { kind: 'gap', gap: g, answer: g.answer, choices: gapChoices(g, lessonWords, pool, rng) };
}

function sentenceWords(s: Sentence): string[] {
  return s.cm.replace(/[.!?,]+$/g, '').split(/\s+/).filter(Boolean);
}

/**
 * Build one lesson's exercise list.
 * pool: every word in the course, used for wrong-answer choices.
 * sentencePool: every sentence in the course, for distractor tiles and meanings.
 */
export function buildLesson(
  lesson: Lesson,
  pool: Word[],
  sentencePool: Sentence[],
  rng: Rng,
  opts: { intros?: boolean; teach?: { title: string; points: TeachPoint[] } } = {},
): Exercise[] {
  const intros = opts.intros ?? true;
  const words = lesson.words;
  const enPool = pool.map((w) => w.en);
  const cmPool = pool.map((w) => w.cm);
  const out: Exercise[] = [];
  if (opts.teach?.points.length) out.push({ kind: 'teach', ...opts.teach });

  // New words: introduce each one, then test it straight away both ways.
  // A word can have two meanings (keendra is "nine" and "to go"), so never offer
  // its other meaning as a wrong answer.
  const otherMeanings = (w: Word) => pool.filter((p) => p.ascii === w.ascii && p.en !== w.en).map((p) => p.en);
  const meaningPool = (w: Word) => enPool.filter((e) => !otherMeanings(w).includes(e));
  for (const word of words) {
    if (intros) out.push({ kind: 'intro', word });
    out.push({ kind: 'pickMeaning', word, choices: choicesFor(word.en, meaningPool(word), 4, rng), answer: word.en });
  }
  for (const word of shuffle(words, rng)) {
    out.push({ kind: 'pickWord', word, choices: choicesFor(word.cm, cmPool, 4, rng), answer: word.cm });
  }

  if (words.length >= 3) {
    out.push({ kind: 'match', pairs: sample(words, Math.min(5, words.length), rng).map((w) => ({ cm: w.cm, en: w.en })) });
  }

  for (const [prompt, answer] of lesson.replies ?? []) {
    const replyPool = (lesson.replies ?? []).map((r) => r[1]).concat(cmPool);
    out.push({ kind: 'reply', prompt, answer, choices: choicesFor(answer, replyPool, 3, rng) });
  }

  const withPlural = words.filter((w) => w.pl);
  if (withPlural.length) {
    const plPool = pool.filter((w) => w.pl).map((w) => w.pl as string).concat(withPlural.map((w) => w.cm));
    for (const word of sample(withPlural, 2, rng)) {
      out.push({ kind: 'plural', word, answer: word.pl as string, choices: choicesFor(word.pl as string, plPool, 3, rng) });
    }
  }

  const sentences = sample(lesson.sentences, 4, rng);
  const allEn = sentencePool.map((s) => s.en);
  const allTiles = Array.from(new Set([...sentencePool.flatMap(sentenceWords), ...cmPool.filter((c) => !c.includes(' '))]));
  const enchoices = new Set(allEn);
  sentences.forEach((sentence, i) => {
    // A meaning question needs at least two wrong answers; otherwise build the sentence instead.
    if (i % 2 === 0 && enchoices.size >= 3) {
      out.push({ kind: 'sentenceMeaning', sentence, answer: sentence.en, choices: choicesFor(sentence.en, allEn, 3, rng) });
    } else {
      const answer = sentenceWords(sentence);
      const extra = sample(allTiles.filter((t) => !answer.includes(t)), 2, rng);
      out.push({ kind: 'build', sentence, answer, tiles: shuffle([...answer, ...extra], rng) });
    }
  });

  // Real sentences from the dictionary with a new word blanked out, one per word where possible.
  const gaps = lesson.gaps ?? [];
  const byWord = new Map<string, Gap[]>();
  for (const g of gaps) byWord.set(g.wordAscii, [...(byWord.get(g.wordAscii) ?? []), g]);
  const picked = shuffle(Array.from(byWord.values()), rng).map((gs) => sample(gs, 1, rng)[0]);
  for (const g of picked.slice(0, GAPS_PER_LESSON)) out.push(gapExercise(g, words, pool, rng));

  for (const word of sample(words.filter((w) => !w.cm.includes(' ')), 2, rng)) {
    out.push({ kind: 'typeIt', word });
  }
  return out;
}

const GAPS_PER_LESSON = 4;

/** A review lesson built from the learner's weakest words. */
export function buildPractice(words: Word[], pool: Word[], rng: Rng, gapPool: Gap[] = []): Exercise[] {
  const enPool = pool.map((w) => w.en);
  const cmPool = pool.map((w) => w.cm);
  const out: Exercise[] = [];
  for (const word of shuffle(words, rng)) {
    const r = rng();
    const others = pool.filter((p) => p.ascii === word.ascii && p.en !== word.en).map((p) => p.en);
    const meanings = enPool.filter((e) => !others.includes(e));
    const gaps = gapPool.filter((g) => g.wordAscii === word.ascii);
    if (gaps.length && r < 0.3) out.push(gapExercise(sample(gaps, 1, rng)[0], [], pool, rng));
    else if (r < 0.5) out.push({ kind: 'pickMeaning', word, choices: choicesFor(word.en, meanings, 4, rng), answer: word.en });
    else if (r < 0.75 || word.cm.includes(' ')) out.push({ kind: 'pickWord', word, choices: choicesFor(word.cm, cmPool, 4, rng), answer: word.cm });
    else out.push({ kind: 'typeIt', word });
  }
  if (words.length >= 3) {
    out.push({ kind: 'match', pairs: sample(words, Math.min(5, words.length), rng).map((w) => ({ cm: w.cm, en: w.en })) });
  }
  return out;
}
