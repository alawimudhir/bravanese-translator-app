import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { Seq2Seq } from './beam.ts';
import { fold, sentences, Translator } from './engine.ts';
import { EOS, Tokenizer, UNK, type ModelData } from './tokenizer.ts';

const data: ModelData = {
  source: {
    pieces: ['▁', '▁I', '▁like', '▁li', 'ke', '▁chocolate', '▁food', "'", 's', 'a', 'n'],
    scores: [-3, -4, -5, -6, -6, -7, -7, -4, -4, -5, -5],
    unknown: [['z', -5]],
  },
  target: ['▁Mi', '▁hupeenda', '▁chaaku', 'ja'],
  dictionary: [
    ['Chakulaata', 'Chocolate'],
    ['Zakulaata', 'Chocolate'],
    ['ku-tafuna', 'to chew, gnaw (food)'],
    ['mwaana', 'child'],
  ],
  nouns: { stand_ins: { ch: ['food', 'chaakuja'] }, nouns: { chocolate: ['chakulaata'], food: ['chaakuja'] } },
};

/** Stands in for the neural model: answers by looking the sentence up. */
function fakeTranslator(dir: 'en-cm' | 'cm-en', answers: Record<string, string[]>) {
  const t = new Translator(dir, data, new Tokenizer(data), null as unknown as Seq2Seq);
  const asked: string[] = [];
  t.generate = async (text) => {
    asked.push(text);
    return answers[text] ?? ['?'];
  };
  return { t, asked };
}

test('tokenizer picks the best split, merges unseen characters and ends with </s>', () => {
  const tok = new Tokenizer(data);
  assert.deepEqual(tok.encode('I  like'), [4, 5, EOS]);
  assert.deepEqual(tok.encode('I 日本'), [4, 3, UNK, EOS]);
  assert.deepEqual(tok.encode('I z'), [4, 3, UNK, EOS], 'pieces the model has no row for become unknown');
  assert.deepEqual(tok.encode('I’s'), tok.encode("I's"), 'iPhone curly apostrophe');
  assert.equal(tok.decode([3, 4, 5, 6, EOS]), 'Mi hupeenda chaakuja');
});

test('single words come from the dictionary, not the model', async () => {
  const { t, asked } = fakeTranslator('en-cm', {});
  assert.deepEqual(await t.translate('the chocolate'), { text: 'Chakulaata', alternatives: ['Zakulaata'], source: 'dictionary' });
  assert.equal((await t.translate('gnaw')).text, 'ku-tafuna');
  assert.equal(asked.length, 0);
});

test('a candidate that uses the dictionary word wins', async () => {
  const { t } = fakeTranslator('en-cm', { 'My child is at home.': ['Uko numbaani', 'Mwaanawa uko numbaani'] });
  assert.equal((await t.translate('My child is at home.')).text, 'Mwaanawa uko numbaani');
});

test('a noun the model misses goes in through a stand-in noun', async () => {
  const { t, asked } = fakeTranslator('en-cm', {
    'I do like chocolate': ['Mi hupeenda ranji'],
    'I do like food': ['Mi hupeenda chaakuja'],
  });
  assert.equal((await t.translate('I do like chocolate')).text, 'Mi hupeenda chakulaata');
  assert.deepEqual(asked, ['I do like chocolate', 'I do like food']);
  const back = fakeTranslator('cm-en', {
    'Mi hupeenda sana chakulaata': ['I like oranges a lot'],
    'Mi hupeenda sana chaakuja': ['I like food a lot'],
  });
  assert.equal((await back.t.translate('Mi hupeenda sana chakulaata')).text, 'I like chocolate a lot');
});

test('text is split into sentences', () => {
  assert.deepEqual(sentences('Where are you going? I am tired.\nBye'), ['Where are you going?', 'I am tired.', 'Bye']);
  assert.equal(fold('Muuntʰú'), 'muunthu');
});

const model = (f: string) => new URL(`../../assets/model/${f}`, import.meta.url);
const missing = !existsSync(model('en-cm-data.json')) && 'model files not added';

test('the bundled models translate', { skip: missing }, async () => {
  const { default: ort } = await import('onnxruntime-node');
  const load = async (dir: 'en-cm' | 'cm-en') => {
    const d: ModelData = JSON.parse(readFileSync(model(`${dir}-data.json`), 'utf8'));
    const [enc, dec] = await Promise.all(
      ['encoder', 'decoder'].map((p) => ort.InferenceSession.create(readFileSync(model(`${dir}-${p}.onnx`)))),
    );
    return new Translator(dir, d, new Tokenizer(d), new Seq2Seq(enc, dec, ort.Tensor));
  };
  assert.equal((await (await load('en-cm')).translate('I like chocolate')).text, 'Mi hupeenda chakulaata');
  assert.equal((await (await load('cm-en')).translate('Mbwa mnumiiló')).text, 'The dog bit him.');
});
