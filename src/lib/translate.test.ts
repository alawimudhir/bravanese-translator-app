import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildUserPrompt } from './ai-prompt.ts';
import { buildIndex, findExamples, foldCm, gatherContext, lookupCm, lookupEn, translateWords, type Entry, type Example } from './translate.ts';

const read = (f: string) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const entries: Entry[] = read('dictionary.json');
const examples: Example[] = read('examples.json');
const ix = buildIndex(entries, examples);
const cms = (list: { entry: Entry }[]) => list.map((m) => m.entry.cm);

test('both sources load', () => {
  assert.ok(entries.some((e) => e.src === 'd'));
  assert.ok(entries.some((e) => e.src === 'k'));
  assert.ok(examples.length > 30000);
});

test('the two spellings fold to the same key', () => {
  assert.equal(foldCm('Ntratru'), foldCm('ntatu'));
  assert.equal(foldCm('Waantru'), foldCm('waantʰu'));
  assert.equal(foldCm('Mbiŕi'), foldCm('mbili'));
  assert.equal(foldCm('Nuumbah'), foldCm('nuumba'));
  assert.equal(foldCm('ku-’aðimisha'), 'kuadhimisha');
});

test('English to Chimini finds the word list and the lexicon', () => {
  const three = cms(lookupEn(ix, 'three'));
  assert.ok(three.includes('Ntratru'));
  assert.ok(three.includes('tatu'));
  assert.equal(lookupEn(ix, 'person')[0].entry.cm, 'Muntru');
  assert.ok(cms(lookupEn(ix, 'Thank you')).includes('As-Hanta'));
  assert.ok(cms(lookupEn(ix, 'houses')).includes('nuumba'), 'plural English is stemmed');
});

test('Chimini to English handles plurals, prefixes and endings', () => {
  assert.equal(lookupCm(ix, 'waana')[0].entry.cm, 'mwaana');
  assert.equal(lookupCm(ix, 'waana')[0].how, 'plural');
  assert.ok(lookupCm(ix, 'nuumbaani').some((m) => m.entry.en.toLowerCase().includes('house')), 'locative -ni');
  assert.ok(lookupCm(ix, 'Waantʰu').some((m) => m.entry.en === 'People'), 'Kisseberth spelling finds word-list entry');
});

test('word-by-word keeps set phrases together and skips English helper words', () => {
  const chunks = translateWords(ix, 'thank you, the child is here', 'en-cm');
  assert.equal(chunks[0].text, 'thank you');
  assert.ok(chunks.find((c) => c.text === 'the')?.skipped);
  assert.ok(cms(chunks.find((c) => c.text === 'child')!.matches).includes('mwaana'));
});

test('example search uses Chimini translations of the English words', () => {
  const found = findExamples(ix, 'the big house', 'en-cm', 5);
  assert.ok(found.length > 0);
  assert.ok(found.some(([cm]) => /nuumba|numba/i.test(cm)));
});

test('AI context carries dictionary entries and examples into the prompt', () => {
  const ctx = gatherContext(ix, 'my child is at home', 'en-cm');
  assert.ok(ctx.entries.some((e) => e.cm === 'mwaana'));
  assert.ok(ctx.examples.length > 0);
  const prompt = buildUserPrompt('my child is at home', 'en-cm', ctx.entries, ctx.examples);
  assert.match(prompt, /<dictionary_entries>[\s\S]*mwaana/);
  assert.match(prompt, /<text>\nmy child is at home\n<\/text>/);
});
