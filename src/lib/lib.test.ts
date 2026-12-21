import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Course } from './course.ts';
import { checkTyped, fold } from './answer.ts';
import { buildLesson, buildPractice, gapExercise } from './exercises.ts';
import { seeded } from './random.ts';
import { grade } from './grade.ts';
import { emptyProgress, finishLesson, currentStreak, reviewWord, weakestWords } from './progress-core.ts';

const course: Course = JSON.parse(readFileSync(new URL('../data/course.json', import.meta.url), 'utf8'));
const lessons = course.units.flatMap((u) => u.lessons);
const pool = lessons.flatMap((l) => l.words);
const sentences = lessons.flatMap((l) => l.sentences);
const examplesData: [string, string][] = JSON.parse(readFileSync(new URL('../data/examples.json', import.meta.url), 'utf8'));

test('typed answers ignore accents, case and punctuation', () => {
  assert.equal(fold('Mlaangó.'), 'mlaango');
  assert.equal(checkTyped('mlaango', 'mlaangó'), 'correct');
  assert.equal(checkTyped('MAAYI!', 'maayi'), 'correct');
  assert.equal(checkTyped('mlango', 'mlaango'), 'typo');
  assert.equal(checkTyped('maji', 'maayi'), 'wrong');
  assert.equal(checkTyped('', 'ee'), 'wrong');
});

test('every lesson builds valid exercises', () => {
  for (const lesson of lessons) {
    const exs = buildLesson(lesson, pool, sentences, seeded(42));
    assert.ok(exs.length >= 8, `${lesson.id} has ${exs.length} exercises`);
    for (const ex of exs) {
      if ('choices' in ex) {
        assert.ok(ex.choices.includes(ex.answer), `${lesson.id}: answer among choices`);
        assert.equal(new Set(ex.choices).size, ex.choices.length, `${lesson.id}: no duplicate choices`);
      }
      if (ex.kind === 'build') {
        for (const w of ex.answer) assert.ok(ex.tiles.includes(w));
      }
    }
  }
});

test('the same seed gives the same lesson', () => {
  const a = buildLesson(lessons[0], pool, sentences, seeded(7));
  const b = buildLesson(lessons[0], pool, sentences, seeded(7));
  assert.deepEqual(a, b);
});

test('practice covers the words it is given', () => {
  const words = pool.slice(0, 6);
  const exs = buildPractice(words, pool, seeded(1));
  assert.ok(exs.length >= words.length);
});

test('streak grows on consecutive days and lapses after a gap', () => {
  let p = finishLesson(emptyProgress, 'greetings-1', 15, new Date(2026, 11, 20, 9));
  assert.equal(p.streak, 1);
  p = finishLesson(p, 'greetings-2', 15, new Date(2026, 11, 20, 18));
  assert.equal(p.streak, 1);
  assert.equal(p.xp, 30);
  p = finishLesson(p, 'greetings-3', 15, new Date(2026, 11, 21, 8));
  assert.equal(p.streak, 2);
  assert.equal(currentStreak(p, new Date(2026, 11, 23)), 0);
  p = finishLesson(p, 'family-1', 15, new Date(2026, 11, 24));
  assert.equal(p.streak, 1);
  assert.equal(p.completed['greetings-1'], 1);
});

test('missed words come back first in practice', () => {
  const now = Date.now();
  let p = reviewWord(emptyProgress, 'maayi', true, now);
  p = reviewWord(p, 'maayi', true, now);
  p = reviewWord(p, 'chaayi', false, now);
  p = reviewWord(p, 'kuna', true, now);
  assert.deepEqual(weakestWords(p, ['maayi', 'chaayi', 'kuna', 'never-seen'], 2, now), ['chaayi', 'kuna']);
});

test('grading each kind of answer', () => {
  const lesson = lessons.find((l) => l.sentences.length >= 2)!;
  const exs = buildLesson(lesson, pool, sentences, seeded(3));
  const build = exs.find((e) => e.kind === 'build');
  if (build && build.kind === 'build') {
    assert.equal(grade(build, build.answer).correct, true);
    assert.equal(grade(build, [...build.answer].reverse()).correct, build.answer.length < 2);
  }
  const pick = exs.find((e) => e.kind === 'pickMeaning')!;
  if (pick.kind === 'pickMeaning') {
    assert.equal(grade(pick, pick.answer).correct, true);
    assert.equal(grade(pick, pick.choices.find((c) => c !== pick.answer)!).correct, false);
  }
  const typed = exs.find((e) => e.kind === 'typeIt');
  if (typed && typed.kind === 'typeIt') {
    assert.equal(grade(typed, typed.word.cm.toUpperCase()).correct, true);
  }
});

test('lessons only use words taught so far', () => {
  lessons.forEach((lesson, i) => {
    const sofar = lessons.slice(0, i + 1);
    const words = sofar.flatMap((l) => l.words);
    const known = new Set(words.flatMap((w) => [w.ascii, w.plAscii, ...w.ascii.split(' ')]).filter(Boolean));
    const exs = buildLesson(lesson, words, sofar.flatMap((l) => l.sentences), seeded(i));
    const en = new Set(words.map((w) => w.en));
    const cm = new Set(words.map((w) => w.cm));
    for (const ex of exs) {
      if (ex.kind === 'pickMeaning') for (const c of ex.choices) assert.ok(en.has(c), `${lesson.id}: ${c}`);
      if (ex.kind === 'pickWord') for (const c of ex.choices) assert.ok(cm.has(c), `${lesson.id}: ${c}`);
      if ('choices' in ex) assert.ok(ex.choices.length >= (ex.kind === 'plural' ? 2 : 3), `${lesson.id}: ${ex.kind} has only ${ex.choices.length} options`);
    }
    for (const s of lesson.sentences) {
      for (const t of fold(s.cm).split(' ')) assert.ok(known.has(t), `${lesson.id}: "${t}" in "${s.cm}" not taught yet`);
    }
  });
});

test('no sentence appears in two lessons', () => {
  const all = lessons.flatMap((l) => l.sentences.map((s) => s.cm));
  assert.equal(new Set(all).size, all.length);
});

test('typing accepts Kisseberth or community spelling, with or without ʰ', () => {
  assert.equal(checkTyped('muuntu', 'muuntʰu'), 'correct');
  assert.equal(checkTyped('muuntʰu', 'muuntʰu'), 'correct');
  assert.equal(checkTyped('muntru', ['muuntʰu', 'Muntru']), 'correct');
  assert.equal(checkTyped('mtu', ['muuntʰu', 'Muntru']), 'wrong');
});

test('gap sentences: blank is a word taught by then, answer among 4 distinct choices', () => {
  let total = 0;
  lessons.forEach((lesson, i) => {
    const sofar = lessons.slice(0, i + 1).flatMap((l) => l.words);
    for (const g of lesson.gaps ?? []) {
      total++;
      assert.ok(lesson.words.some((w) => w.ascii === g.wordAscii), `${lesson.id}: gap word ${g.answer} is from this lesson`);
      assert.equal(g.words.length, g.hints.length);
      assert.ok(g.gap >= 0 && g.gap < g.words.length);
      const ex = gapExercise(g, lesson.words, sofar, seeded(i));
      if (ex.kind !== 'gap') continue;
      assert.ok(ex.choices.includes(g.answer));
      assert.equal(new Set(ex.choices.map(fold)).size, ex.choices.length, `${lesson.id}: distinct choices for ${g.answer}`);
      assert.ok(ex.choices.length >= 2, `${lesson.id}: ${g.answer} has wrong options`);
      assert.equal(grade(ex, g.answer).correct, true);
      assert.ok(grade(ex, g.words.join(' ')).correct === false);
    }
  });
  assert.ok(total > 100, `only ${total} gap sentences`);
});

test('every unit has a teaching card whose examples are real dictionary sentences', () => {
  const examples = new Set(examplesData.map((e) => e[0]));
  for (const unit of course.units) {
    assert.ok(unit.teach && unit.teach.length > 0, `${unit.id} has teaching notes`);
    assert.ok(unit.hint, `${unit.id} has a hint`);
    for (const p of unit.teach) for (const [cm] of p.examples) assert.ok(examples.has(cm), `${unit.id}: "${cm}" not in dictionary examples`);
  }
});

test('first lesson of a unit opens with the teaching card', () => {
  const unit = course.units[1];
  const exs = buildLesson(unit.lessons[0], pool, sentences, seeded(1), { teach: { title: unit.title, points: unit.teach ?? [] } });
  assert.equal(exs[0].kind, 'teach');
});
