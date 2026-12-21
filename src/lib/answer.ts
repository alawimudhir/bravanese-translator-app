// Typed answers are compared without diacritics, case or punctuation, so a
// learner on a normal phone keyboard is never marked wrong for a missing accent.

export function fold(s: string): string {
  return s
    .replace(/ʰ/g, '')
    .replace(/[’‘ʼ`]/g, "'")
    .replace(/ð/g, 'dh')
    .replace(/Ð/g, 'Dh')
    .replace(/β/g, 'b')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return dp[a.length][b.length];
}

export type Verdict = 'correct' | 'typo' | 'wrong';

/** Exact (after folding) is correct; one slip in a word of 5+ letters counts as a typo, which still passes. */
export function checkTyped(input: string, expected: string | string[]): Verdict {
  if (Array.isArray(expected)) {
    const verdicts = expected.map((e) => checkTyped(input, e));
    return verdicts.includes('correct') ? 'correct' : verdicts.includes('typo') ? 'typo' : 'wrong';
  }
  const a = fold(input);
  const b = fold(expected);
  if (!a) return 'wrong';
  if (a === b) return 'correct';
  if (b.length >= 5 && editDistance(a, b) === 1) return 'typo';
  return 'wrong';
}
