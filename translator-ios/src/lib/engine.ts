/**
 * Dictionary-backed sentence translation. A port of ml/translator/translate.py:
 *
 * - A word or short phrase the dictionary has is answered from the dictionary.
 * - For a sentence, the model proposes several translations and the one using the most
 *   dictionary words for the input's words wins.
 * - A noun the model still missed is swapped for a common noun of the same class
 *   ("chocolate" -> "food"), translated again, and the dictionary word is put back.
 */
import type { Seq2Seq } from './beam.ts';
import type { ModelData, Tokenizer } from './tokenizer.ts';
import type { Direction } from '../../../src/lib/translate.ts';

export type Translation = {
  text: string;
  /** Other words or wordings, best first */
  alternatives: string[];
  source: 'dictionary' | 'model';
};

const CANDIDATES = 8;

const STOP = new Set(
  (
    'a an the to of and or in on at is are was were be i you he she it we they my your his her ' +
    'its our their this that these those with for from by as not no do does did have has had me him us them'
  ).split(' '),
);

// Letters as Python's \w sees them, for the Latin-based spellings used here.
const LETTER = "0-9A-Za-z_\\u00aa\\u00b5\\u00ba\\u00c0-\\u00d6\\u00d8-\\u00f6\\u00f8-\\u02c1\\u02c6-\\u02d1\\u02e0-\\u02e4\\u1e00-\\u1eff";
const WORD = new RegExp(`[${LETTER}'’]+`, 'g');

/** Lowercase and drop accents and aspiration marks, for loose matching. */
export function fold(text: string): string {
  return text.toLowerCase().normalize('NFD').replaceAll('ʰ', 'h').replace(/[\u0300-\u036f]/g, '');
}

export function words(text: string): string[] {
  return fold(text).match(WORD) ?? [];
}

const unique = <T>(list: T[]) => [...new Set(list)];

/** 'to spit' -> ['spit']; 'tough, stubborn' -> ['tough', 'stubborn'] */
function englishKeys(gloss: string): string[] {
  const keys = gloss
    .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
    .split(/[,;/]| or /)
    .map((s) => words(s).join(' ').replace(/^(to|a|an|the) /, '').trim())
    .filter((s) => s && s.split(' ').length <= 3);
  return unique(keys);
}

function uses(hyp: string, options: string[]): boolean {
  const h = fold(hyp);
  // Chimini words take prefixes and endings, so match on the stem.
  return options.some((o) =>
    words(o).some((part) => {
      const stem = part.length > 5 ? part.slice(0, 5) : part;
      return stem.length >= 3 && h.includes(stem);
    }),
  );
}

function sameCase(word: string, like: string): string {
  const first = like[0];
  return first !== first.toLowerCase() ? word[0].toUpperCase() + word.slice(1) : word;
}

/** Replace the first word that passes the test, keeping its capital letter. */
function swapWord(text: string, test: (folded: string) => boolean, replacement: string): string | null {
  for (const m of text.matchAll(WORD)) {
    if (test(fold(m[0]))) return text.slice(0, m.index) + sameCase(replacement, m[0]) + text.slice(m.index + m[0].length);
  }
  return null;
}

/** Other candidates worth showing: not bracketed or "cf." notes copied from the lexicon's style, nor mere punctuation changes. */
function alternatives(candidates: string[], best: string): string[] {
  const seen = new Set([words(best).join(' ')]);
  return candidates
    .filter((c) => {
      const key = words(c).join(' ');
      if (!key || seen.has(key) || /[()[\]]|^or,|\bcf\b/i.test(c)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 2);
}

/** One sentence per item: the models were trained on single sentences. */
export function sentences(text: string): string[] {
  return (text.match(/[^.!?\n]+[.!?]*["”')]*|[.!?]+/g) ?? []).map((s) => s.trim()).filter(Boolean);
}

export class Translator {
  private index = new Map<string, string[]>();
  private englishOf = new Map<string, string>();
  private nouns: Map<string, string[]>;
  private standIns: Map<string, [string, string]>;
  private direction: Direction;
  private tokenizer: Tokenizer;
  private model: Seq2Seq;

  constructor(direction: Direction, data: ModelData, tokenizer: Tokenizer, model: Seq2Seq) {
    this.direction = direction;
    this.tokenizer = tokenizer;
    this.model = model;
    const add = (key: string, value: string) => {
      const list = this.index.get(key);
      if (!list) this.index.set(key, [value]);
      else if (!list.includes(value)) list.push(value);
    };
    for (const [cm, en] of data.dictionary) {
      if (direction === 'en-cm') for (const k of englishKeys(en)) add(k, cm);
      else {
        const k = words(cm.replace(/\(([^)]*)\)/g, '$1')).join(' ');
        if (k) add(k, en);
      }
    }
    this.nouns = new Map(Object.entries(data.nouns.nouns));
    this.standIns = new Map(Object.entries(data.nouns.stand_ins));
    for (const [en, forms] of this.nouns) for (const f of forms) this.englishOf.set(fold(f), en);
  }

  lookup(text: string): string[] {
    let k = words(text).join(' ');
    if (this.direction === 'en-cm') k = k.replace(/^(to|a|an|the) /, '');
    return this.index.get(k) ?? [];
  }

  /** The model's own translations, best first, without any help from the dictionary. */
  async generate(text: string, beams: number, cancelled?: () => boolean): Promise<string[]> {
    const ids = await this.model.generate(this.tokenizer.encode(text), beams, cancelled);
    return ids.map((i) => this.tokenizer.decode(i));
  }

  async translate(text: string, cancelled?: () => boolean): Promise<Translation> {
    if (words(text).length <= 3) {
      const found = this.lookup(text);
      if (found.length) return { text: found[0], alternatives: found.slice(1), source: 'dictionary' };
    }
    const parts = sentences(text);
    if (parts.length <= 1) return this.sentence(text, cancelled);
    const done: string[] = [];
    for (const p of parts) done.push((await this.sentence(p, cancelled)).text);
    return { text: done.join(' '), alternatives: [], source: 'model' };
  }

  private async sentence(text: string, cancelled?: () => boolean): Promise<Translation> {
    const candidates = await this.generate(text, CANDIDATES, cancelled);
    if (!candidates.length) return { text: '', alternatives: [], source: 'model' };
    const hints = unique(words(text))
      .filter((w) => !STOP.has(w) && w.length > 2)
      .map((w) => this.lookup(w))
      .filter((found) => found.length);
    let best = candidates[0];
    if (hints.length) {
      const coverage = candidates.map((c) => hints.filter((options) => uses(c, options)).length);
      best = candidates[coverage.indexOf(Math.max(...coverage))];
      best = await this.withStandIns(text, best, cancelled);
    }
    return { text: best, alternatives: alternatives(candidates, best), source: 'model' };
  }

  private async withStandIns(text: string, best: string, cancelled?: () => boolean): Promise<string> {
    const again = async (src: string | null) => (src ? ((await this.generate(src, 4, cancelled))[0] ?? null) : null);
    for (const w of unique(words(text))) {
      let fixed: string | null = null;
      if (this.direction === 'en-cm') {
        const forms = this.nouns.get(w);
        if (!forms || uses(best, forms)) continue;
        const form = forms[0].toLowerCase();
        const stand = this.standIns.get(form.slice(0, 2));
        if (!stand || stand[0] === w) continue;
        const out = await again(swapWord(text, (f) => f === w, stand[0]));
        const stem = fold(stand[1]).slice(0, Math.max(3, Math.min(5, stand[1].length - 1)));
        fixed = out && swapWord(out, (f) => f.startsWith(stem), form);
      } else {
        const en = this.englishOf.get(w);
        if (!en || ` ${words(best).join(' ')} `.includes(` ${words(en).join(' ')} `)) continue;
        const stand = this.standIns.get(w.slice(0, 2));
        if (!stand || fold(stand[1]) === w) continue;
        const out = await again(swapWord(text, (f) => f === w, stand[1]));
        fixed = out && swapWord(out, (f) => f === stand[0], en);
      }
      if (fixed) best = fixed;
    }
    return best;
  }
}
