/**
 * Offline Chimini ⇄ English translator: dictionary lookup, word-by-word phrase
 * translation and example-sentence search. Pure functions, so the app screen,
 * the AI API route and the tests all share them.
 *
 * The two sources spell Chimini differently. The community word list writes
 * `Ntratru`, `Mbiŕi`, `Muntru`; the 2019 Kisseberth lexicon writes `tatu`,
 * `wili`/`-biri`, `muuntʰu`. `foldCm` maps both to one search key so a word
 * typed in either spelling finds both.
 */

export type Entry = {
  cm: string;
  en: string;
  /** d = community word list (Chimini.json), k = Kisseberth 2019 lexicon */
  src: 'd' | 'k';
  pos?: string;
  pl?: string;
};

/** [Chimini sentence, English translation] from the 2019 lexicon */
export type Example = [string, string];

export type Direction = 'en-cm' | 'cm-en';

export type Match = { entry: Entry; how: 'exact' | 'plural' | 'stem' | 'close' | 'gloss' };

export type Chunk = { text: string; matches: Match[]; skipped?: boolean };

export type Index = {
  entries: Entry[];
  examples: Example[];
  byCm: Map<string, Entry[]>;
  byPl: Map<string, Entry[]>;
  bySense: Map<string, Entry[]>;
  byEnWord: Map<string, Entry[]>;
  cmKeys: string[];
  exTokens: { cm: Set<string>; en: Set<string> }[] | null;
};

/** Search key for Chimini text: ignores accents, long vowels and the spelling differences between the sources. */
export function foldCm(s: string): string {
  let t = s.toLowerCase();
  t = t.replace(/[ñń]/g, 'ny').replace(/ð/g, 'dh').replace(/ŕ/g, 'l').replace(/ʰ/g, '');
  t = t.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  t = t.replace(/[’'`ʼ‘ᴺ\-–=]/g, '');
  t = t.replace(/tr/g, 't');
  t = t.replace(/([aeiou])\1+/g, '$1');
  t = t.replace(/([aeiou])h\b/g, '$1');
  return t.replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
}

const EN_STOP = new Set(
  'a an the is are am was were be been being do does did to will would shall should can could may might must please very just'.split(' '),
);

export function foldEn(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Light English stemmer, only for matching ("houses" → "house", "going" → "go"). */
export function stemEn(w: string): string {
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
  if (w.endsWith('ing') && w.length > 5) return w.slice(0, -3);
  if (w.endsWith('ed') && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('es') && /(sh|ch|x|ss)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

/** The separate meanings in a gloss: "metal rod; the metal stick" → ["metal rod", "the metal stick"]. */
export function senses(en: string): string[] {
  return en
    .replace(/\([^)]*\)/g, ' ')
    .split(/[,;/]| or /)
    .map((s) => foldEn(s).replace(/^(to|a|an|the) /, '').trim())
    .filter(Boolean);
}

function push<K>(map: Map<K, Entry[]>, key: K, e: Entry) {
  const list = map.get(key);
  if (list) {
    if (!list.includes(e)) list.push(e);
  } else map.set(key, [e]);
}

export function buildIndex(entries: Entry[], examples: Example[]): Index {
  const byCm = new Map<string, Entry[]>();
  const byPl = new Map<string, Entry[]>();
  const bySense = new Map<string, Entry[]>();
  const byEnWord = new Map<string, Entry[]>();
  for (const e of entries) {
    const k = foldCm(e.cm);
    push(byCm, k, e);
    if (k.includes(' ')) push(byCm, k.replace(/ /g, ''), e);
    if (e.pl) push(byPl, foldCm(e.pl), e);
    for (const s of senses(e.en)) {
      push(bySense, s, e);
      push(bySense, s.split(' ').map(stemEn).join(' '), e);
      for (const w of s.split(' ')) if (!EN_STOP.has(w)) push(byEnWord, stemEn(w), e);
    }
  }
  return { entries, examples, byCm, byPl, bySense, byEnWord, cmKeys: [...byCm.keys()], exTokens: null };
}

/** Community entries first, then short, plain glosses. */
function rank(list: Entry[]): Entry[] {
  return [...list].sort((a, b) => (a.src === b.src ? a.en.length - b.en.length : a.src === 'd' ? -1 : 1));
}

function editDistanceAtMost1(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

// Subject, tense, object and noun-class prefixes, longest first, and common endings.
const CM_PREFIXES = [
  'nakhu', 'naku', 'chiku', 'ku', 'kh', 'k', 'chi', 'cha', 'ni', 'na', 'wa', 'ha', 'hu', 'si', 'ka', 'ta', 'tu', 'mu', 'mi', 'ma', 'zi', 'm', 'n', 'i', 'u', 'a', 'o', 'w', 'y',
];
const CM_SUFFIXES = ['ini', 'ni', 'we', 'ye', 'ke', 'ko', 'po', 'mo', 'o'];
const CM_HEAD_PREFIXES = ['', 'ku', 'kh', 'k', 'm', 'mu', 'mw', 'chi', 'i', 'n'];

function lookupCmStem(ix: Index, w: string): Entry[] {
  for (const hp of CM_HEAD_PREFIXES) {
    const hit = ix.byCm.get(hp + w);
    if (hit) return hit;
  }
  return [];
}

/** Chimini word → dictionary entries. Tries the word as written, as a plural, then with prefixes and endings removed. */
export function lookupCm(ix: Index, word: string): Match[] {
  const w = foldCm(word);
  if (!w) return [];
  const exact = ix.byCm.get(w) ?? ix.byCm.get(w.replace(/ /g, ''));
  if (exact) return rank(exact).map((entry) => ({ entry, how: 'exact' }));
  const pl = ix.byPl.get(w);
  if (pl) return rank(pl).map((entry) => ({ entry, how: 'plural' }));
  if (w.includes(' ')) return [];

  // Strip a prefix and/or an ending and look for a headword with that stem.
  const tried = new Set<string>();
  for (const pre of ['', ...CM_PREFIXES]) {
    if (!w.startsWith(pre)) continue;
    const rest = w.slice(pre.length);
    for (const suf of ['', ...CM_SUFFIXES]) {
      if (suf && !rest.endsWith(suf)) continue;
      const stem = suf ? rest.slice(0, -suf.length) : rest;
      if (stem.length < 2 || tried.has(stem) || (pre === '' && suf === '')) continue;
      tried.add(stem);
      const hit = lookupCmStem(ix, stem);
      if (hit.length) return rank(hit).slice(0, 4).map((entry) => ({ entry, how: 'stem' }));
    }
  }
  // Verb tenses: -ile/-iile/-eele/-ize perfect endings back to -a.
  const perfect = w.match(/^(.*?)(iile|eele|ile|ele|ize|iize|ize|ile)$/);
  if (perfect) {
    for (const pre of ['', ...CM_PREFIXES]) {
      if (!perfect[1].startsWith(pre)) continue;
      const stem = perfect[1].slice(pre.length) + 'a';
      const hit = stem.length > 2 ? lookupCmStem(ix, stem) : [];
      if (hit.length) return rank(hit).slice(0, 4).map((entry) => ({ entry, how: 'stem' }));
    }
  }
  if (w.length >= 5) {
    const close = ix.cmKeys.filter((k) => k[0] === w[0] && editDistanceAtMost1(k, w)).slice(0, 3);
    return close.flatMap((k) => rank(ix.byCm.get(k) ?? []).slice(0, 2)).map((entry) => ({ entry, how: 'close' }));
  }
  return [];
}

/** English word or phrase → dictionary entries. Exact meaning first, then entries whose gloss mentions the word. */
export function lookupEn(ix: Index, phrase: string): Match[] {
  const q = foldEn(phrase).replace(/^(to|a|an|the) /, '');
  if (!q) return [];
  const exact = ix.bySense.get(q) ?? ix.bySense.get(q.split(' ').map(stemEn).join(' '));
  if (exact) return rank(exact).slice(0, 6).map((entry) => ({ entry, how: 'exact' }));
  if (q.includes(' ')) return [];
  const loose = ix.byEnWord.get(stemEn(q)) ?? [];
  return rank(loose)
    .filter((e) => e.en.length < 80)
    .slice(0, 6)
    .map((entry) => ({ entry, how: 'gloss' }));
}

export function lookup(ix: Index, text: string, dir: Direction): Match[] {
  return dir === 'en-cm' ? lookupEn(ix, text) : lookupCm(ix, text);
}

function words(text: string, dir: Direction): string[] {
  return dir === 'en-cm' ? foldEn(text).split(' ').filter(Boolean) : text.split(/[\s/.,!?;:"“”()]+/).filter(Boolean);
}

/**
 * Word-by-word translation. English is matched greedily on the longest phrase the
 * dictionary knows ("thank you", "good morning"), so set phrases come out whole.
 */
export function translateWords(ix: Index, text: string, dir: Direction): Chunk[] {
  const ws = words(text, dir);
  const out: Chunk[] = [];
  let i = 0;
  while (i < ws.length) {
    let done = false;
    if (dir === 'en-cm') {
      for (let n = Math.min(4, ws.length - i); n >= 2; n--) {
        const phrase = ws.slice(i, i + n).join(' ');
        const hit = ix.bySense.get(phrase);
        if (hit) {
          out.push({ text: phrase, matches: rank(hit).slice(0, 4).map((entry) => ({ entry, how: 'exact' })) });
          i += n;
          done = true;
          break;
        }
      }
      if (!done && EN_STOP.has(ws[i])) {
        out.push({ text: ws[i], matches: [], skipped: true });
        i++;
        done = true;
      }
    } else {
      // Two-word Chimini entries such as "Ku Xarkhika".
      if (i + 1 < ws.length) {
        const two = ix.byCm.get(foldCm(ws[i] + ws[i + 1]));
        if (two) {
          out.push({ text: `${ws[i]} ${ws[i + 1]}`, matches: rank(two).slice(0, 4).map((entry) => ({ entry, how: 'exact' })) });
          i += 2;
          done = true;
        }
      }
    }
    if (!done) {
      out.push({ text: ws[i], matches: lookup(ix, ws[i], dir).slice(0, 4) });
      i++;
    }
  }
  return out;
}

function exampleTokens(ix: Index) {
  if (!ix.exTokens) {
    ix.exTokens = ix.examples.map(([cm, en]) => ({
      cm: new Set(foldCm(cm).split(' ')),
      en: new Set(foldEn(en).split(' ').map(stemEn)),
    }));
  }
  return ix.exTokens;
}

/**
 * Example sentences from the lexicon that share the most words with the query.
 * For English queries, the Chimini words the dictionary gives for each English
 * word count as well, so "my child is sick" also finds sentences with "mwaana".
 */
export function findExamples(ix: Index, text: string, dir: Direction, limit = 6): Example[] {
  const toks = exampleTokens(ix);
  const enQ = dir === 'en-cm' ? [...new Set(foldEn(text).split(' ').filter((w) => w && !EN_STOP.has(w)).map(stemEn))] : [];
  const cmQ =
    dir === 'cm-en'
      ? [...new Set(foldCm(text).split(' ').filter((w) => w.length > 1))]
      : [...new Set(enQ.flatMap((w) => (ix.byEnWord.get(w) ?? []).filter((e) => senses(e.en).includes(w)).slice(0, 3).map((e) => foldCm(e.cm))))];
  const size = Math.max(enQ.length, cmQ.length, 1);
  const scored: { i: number; score: number }[] = [];
  toks.forEach((t, i) => {
    let score = 0;
    for (const w of enQ) if (t.en.has(w)) score += 1;
    for (const w of cmQ) if (t.cm.has(w)) score += 1.2;
    if (score > 0) scored.push({ i, score });
  });
  const need = size > 2 ? 1.5 : 0.9;
  return scored
    .filter((s) => s.score >= need || size === 1)
    .sort((a, b) => b.score - a.score || ix.examples[a.i][0].length - ix.examples[b.i][0].length)
    .slice(0, limit)
    .map((s) => ix.examples[s.i]);
}

/** Dictionary entries and example sentences to ground an AI translation of `text`. */
export function gatherContext(ix: Index, text: string, dir: Direction) {
  const chunks = translateWords(ix, text, dir);
  const entries: Entry[] = [];
  for (const c of chunks) for (const m of c.matches.slice(0, 4)) if (!entries.includes(m.entry)) entries.push(m.entry);
  // Also look English words up on their own, so "children" finds "child" and every meaning is offered.
  if (dir === 'en-cm') {
    for (const w of foldEn(text).split(' ')) {
      if (EN_STOP.has(w)) continue;
      for (const m of lookupEn(ix, w).slice(0, 4)) if (!entries.includes(m.entry)) entries.push(m.entry);
    }
  }
  const examples = findExamples(ix, text, dir, 30);
  return { chunks, entries: entries.slice(0, 60), examples };
}
