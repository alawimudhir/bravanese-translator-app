/** Loads the model files with the same ONNX Runtime version as the phone and translates one sentence each way. */
import { readFileSync } from 'node:fs';
import ort from 'onnxruntime-node';
import { Seq2Seq } from '../src/lib/beam.ts';
import { Translator } from '../src/lib/engine.ts';
import { Tokenizer, type ModelData } from '../src/lib/tokenizer.ts';

const file = (name: string) => new URL(`../assets/model/${name}`, import.meta.url).pathname;
for (const [dir, text] of [
  ['en-cm', 'The child is reading a book at school.'],
  ['cm-en', 'Mtoto anasoma kitabu shuleni.'],
] as const) {
  const data: ModelData = JSON.parse(readFileSync(file(`${dir}-data.json`), 'utf8'));
  const encoder = await ort.InferenceSession.create(file(`${dir}-encoder.onnx`));
  const decoder = await ort.InferenceSession.create(file(`${dir}-decoder.onnx`));
  const result = await new Translator(dir, data, new Tokenizer(data), new Seq2Seq(encoder, decoder, ort.Tensor)).translate(text);
  console.log(`${dir}: ${text} => ${result.text}`);
  if (!result.text) throw new Error('empty translation');
}
