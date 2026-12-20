import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Course } from './course.ts';
import { checkTyped, fold } from './answer.ts';
import { buildLesson, buildPractice } from './exercises.ts';
import { seeded } from './random.ts';
import { emptyProgress, finishLesson, currentStreak, reviewWord, weakestWords } from './progress-core.ts';

const course: Course = JSON.parse(readFileSync(new URL('../data/course.json', import.meta.url), 'utf8'));
const lessons = course.units.flatMap((u) => u.lessons);
const pool = lessons.flatMap((l) => l.words);
const sentences = lessons.flatMap((l) => l.sentences);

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

import { grade } from './grade.ts';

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
