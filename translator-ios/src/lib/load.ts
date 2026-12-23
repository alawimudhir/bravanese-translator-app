/// <reference types="expo/types" />
/** Loads the bundled models and the dictionary on the phone. */
import { Asset } from 'expo-asset';
import { InferenceSession, Tensor } from 'onnxruntime-react-native';
import { buildIndex, foldCm, foldEn, stemEn, type Direction, type Entry, type Example, type Index } from '../../../src/lib/translate';
import { Seq2Seq } from './beam';
import { Translator } from './engine';
import { Tokenizer, type ModelData } from './tokenizer';

// A context instead of plain requires, so the app still builds (as a dictionary only)
// before the model files have been added.
const modelFiles = require.context('../../assets/model', false, /\.(onnx|json)$/);

export function hasModel(dir: Direction): boolean {
  const names = modelFiles.keys();
  return ['encoder.onnx', 'decoder.onnx', 'data.json'].every((f) => names.includes(`./${dir}-${f}`));
}

async function session(name: string): Promise<InferenceSession> {
  const asset = await Asset.fromModule(modelFiles(`./${name}`) as number).downloadAsync();
  if (!asset.localUri) throw new Error(`Could not open ${name}`);
  return InferenceSession.create(decodeURI(asset.localUri).replace(/^file:\/\//, ''));
}

const translators: Partial<Record<Direction, Promise<Translator>>> = {};

export function loadTranslator(dir: Direction): Promise<Translator> {
  const loading = (translators[dir] ??= (async () => {
    const [encoder, decoder] = await Promise.all([session(`${dir}-encoder.onnx`), session(`${dir}-decoder.onnx`)]);
    const data = modelFiles(`./${dir}-data.json`) as ModelData;
    return new Translator(dir, data, new Tokenizer(data), new Seq2Seq(encoder, decoder, Tensor));
  })());
  loading.catch(() => delete translators[dir]); // let the next attempt try again
  return loading;
}

let index: Promise<Index> | null = null;

export function loadIndex(): Promise<Index> {
  return (index ??= (async () => {
    const dictionary = await import('../../../src/data/dictionary.json');
    const examples = await import('../../../src/data/examples.json');
    return buildIndex(dictionary.default as Entry[], examples.default as Example[]);
  })());
}

let examplesReady: Promise<void> | null = null;

/** Prepares the 34,000 example sentences for searching, a few at a time so the screen stays responsive. */
export function prepareExamples(ix: Index): Promise<void> {
  return (examplesReady ??= (async () => {
    const tokens: NonNullable<Index['exTokens']> = [];
    for (let i = 0; i < ix.examples.length; i += 400) {
      for (const [cm, en] of ix.examples.slice(i, i + 400)) {
        tokens.push({ cm: new Set(foldCm(cm).split(' ')), en: new Set(foldEn(en).split(' ').map(stemEn)) });
      }
      await new Promise((r) => setTimeout(r, 0));
    }
    ix.exTokens = tokens;
  })());
}
