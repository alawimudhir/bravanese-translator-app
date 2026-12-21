import { checkTyped, fold } from './answer.ts';
import type { Exercise } from './exercises.ts';

export type Answer = string | string[];
export type Grade = { correct: boolean; typo?: boolean; solution: string };

export function solutionOf(ex: Exercise): string {
  switch (ex.kind) {
    case 'typeIt':
      return ex.word.cm;
    case 'build':
      return ex.sentence.cm;
    case 'gap':
      return ex.gap.words.map((w, i) => (i === ex.gap.gap ? ex.answer : w)).join(' ');
    case 'intro':
    case 'teach':
    case 'match':
      return '';
    default:
      return ex.answer;
  }
}

export function grade(ex: Exercise, answer: Answer): Grade {
  const solution = solutionOf(ex);
  switch (ex.kind) {
    case 'typeIt': {
      // Either spelling counts: Kisseberth's or the community word list's.
      const v = checkTyped(String(answer), ex.word.comm ? [ex.word.cm, ex.word.comm] : ex.word.cm);
      return { correct: v !== 'wrong', typo: v === 'typo', solution };
    }
    case 'build': {
      const given = Array.isArray(answer) ? answer.join(' ') : answer;
      return { correct: fold(given) === fold(ex.answer.join(' ')), solution };
    }
    case 'intro':
    case 'teach':
    case 'match':
      return { correct: true, solution };
    default:
      return { correct: answer === ex.answer, solution };
  }
}
