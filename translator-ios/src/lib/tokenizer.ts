/**
 * The models' SentencePiece tokenizer, in plain TypeScript. It gives the same ids as the
 * Python tokenizer the models were trained with (see engine.test.ts).
 */

export type ModelData = {
  source: { pieces: string[]; scores: number[]; unknown: [string, number][] };
  target: string[];
  /** [Chimini, English] word pairs */
  dictionary: [string, string][];
  nouns: { stand_ins: Record<string, [string, string]>; nouns: Record<string, string[]> };
};

// scripts/prepare_model.py puts these three first in both vocabularies.
export const EOS = 0;
export const UNK = 1;
export const PAD = 2;
const SPECIAL = 3;

const SPACE = '\u2581';

function normalize(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'") // iOS types curly apostrophes; the training text has straight ones
    .normalize('NFKC')
    .replace(/[\u200b-\u200f\u2028-\u202e\ufeff\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export class Tokenizer {
  private ids = new Map<string, number>();
  private scores: number[] = [];
  private longest = 1;
  private unkScore: number;
  private target: string[];

  constructor(data: Pick<ModelData, 'source' | 'target'>) {
    const { pieces, scores, unknown } = data.source;
    let min = 0;
    const add = (piece: string, score: number, id: number) => {
      this.ids.set(piece, this.scores.length);
      this.scores.push(score);
      this.modelIds.push(id);
      this.longest = Math.max(this.longest, [...piece].length);
      min = Math.min(min, score);
    };
    pieces.forEach((p, i) => add(p, scores[i], i + SPECIAL));
    for (const [p, s] of unknown) add(p, s, UNK);
    this.unkScore = min - 10;
    this.target = data.target;
  }

  private modelIds: number[] = [];

  /** Best split of the text into known pieces (Viterbi over the unigram scores). */
  encode(text: string): number[] {
    const norm = normalize(text);
    if (!norm) return [EOS];
    const chars = [...(SPACE + norm.replace(/ /g, SPACE))];
    const n = chars.length;
    const best = new Array<number>(n + 1).fill(-Infinity);
    const from = new Array<number>(n + 1).fill(0);
    const via = new Array<number>(n + 1).fill(-1);
    best[0] = 0;
    for (let i = 0; i < n; i++) {
      let piece = '';
      let single = false;
      for (let j = i + 1; j <= Math.min(n, i + this.longest); j++) {
        piece += chars[j - 1];
        const p = this.ids.get(piece);
        if (p === undefined) continue;
        if (j === i + 1) single = true;
        const score = best[i] + this.scores[p];
        if (score > best[j]) {
          best[j] = score;
          from[j] = i;
          via[j] = p;
        }
      }
      if (!single && best[i] + this.unkScore > best[i + 1]) {
        best[i + 1] = best[i] + this.unkScore;
        from[i + 1] = i;
        via[i + 1] = -1;
      }
    }
    const out: number[] = [];
    let lastWasUnknown = false;
    for (let j = n; j > 0; j = from[j]) {
      const p = via[j];
      // A run of characters the tokenizer has never seen counts as one unknown.
      if (p >= 0) out.push(this.modelIds[p]);
      else if (!lastWasUnknown) out.push(UNK);
      lastWasUnknown = p < 0;
    }
    out.reverse();
    out.push(EOS);
    return out;
  }

  decode(ids: number[]): string {
    return ids
      .filter((i) => i >= SPECIAL)
      .map((i) => this.target[i - SPECIAL])
      .join('')
      .replaceAll(SPACE, ' ')
      .trim();
  }
}
