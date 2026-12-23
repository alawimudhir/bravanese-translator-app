/**
 * Runs the encoder once and then the decoder one word piece at a time, keeping the few
 * best partial translations (beam search). Scoring and stopping follow Hugging Face's
 * generate(), which the models were evaluated with.
 */
import type { InferenceSession, Tensor, TypedTensor } from 'onnxruntime-common';
import { EOS, PAD } from './tokenizer.ts';

export type Session = Pick<InferenceSession, 'run' | 'outputNames'>;
export type TensorClass = typeof Tensor;

const LAYERS = 6;
const HEADS = 8;
const HEAD_SIZE = 64;
const MAX_NEW_TOKENS = 128;

type Beam = { ids: number[]; score: number };

export class Seq2Seq {
  private encoder: Session;
  private decoder: Session;
  private T: TensorClass;

  constructor(encoder: Session, decoder: Session, T: TensorClass) {
    this.encoder = encoder;
    this.decoder = decoder;
    this.T = T;
  }

  private int64(values: number[], dims: number[]) {
    return new this.T('int64', BigInt64Array.from(values, BigInt), dims);
  }

  /** The `beams` best translations of the token ids, best first. */
  async generate(input: number[], beams: number, cancelled?: () => boolean): Promise<number[][]> {
    const T = this.T;
    const ones = input.map(() => 1);
    const { last_hidden_state: hidden } = await this.encoder.run({
      input_ids: this.int64(input, [1, input.length]),
      attention_mask: this.int64(ones, [1, input.length]),
    });

    // One copy of the encoded sentence per beam.
    const one = hidden.data as Float32Array;
    const copies = new Float32Array(one.length * beams);
    for (let b = 0; b < beams; b++) copies.set(one, b * one.length);
    const fixed: Record<string, Tensor> = {
      encoder_hidden_states: new T('float32', copies, [beams, ...hidden.dims.slice(1)]),
      encoder_attention_mask: this.int64(Array(beams).fill(ones).flat(), [beams, input.length]),
      k: this.int64([2 * beams], [1]),
    };
    let cache: Record<string, Tensor> = {};
    const empty = () => new T('float32', new Float32Array(beams * HEADS * HEAD_SIZE), [beams, HEADS, 1, HEAD_SIZE]);
    for (let l = 0; l < LAYERS; l++) {
      for (const kind of ['key', 'value']) {
        cache[`past_key_values.${l}.decoder.${kind}.in`] = empty();
        cache[`past_key_values.${l}.encoder.${kind}`] = empty();
      }
    }

    // All beams start identical, so only the first one may be extended in the first step.
    let running: Beam[] = Array.from({ length: beams }, (_, i) => ({ ids: [], score: i === 0 ? 0 : -1e9 }));
    let order = running.map((_, i) => i);
    let finished: Beam[] = [];

    for (let step = 1; step <= MAX_NEW_TOKENS; step++) {
      if (cancelled?.()) return [];
      const out = await this.decoder.run({
        ...fixed,
        ...cache,
        input_ids: this.int64(running.map((b) => b.ids.at(-1) ?? PAD), [beams, 1]),
        beam_idx: this.int64(order, [beams]),
        use_cache_branch: new T('bool', Uint8Array.of(step > 1 ? 1 : 0), [1]),
      });
      const next: Record<string, Tensor> = {};
      for (let l = 0; l < LAYERS; l++) {
        for (const kind of ['key', 'value']) {
          next[`past_key_values.${l}.decoder.${kind}.in`] = out[`present.${l}.decoder.${kind}`];
          const enc = `past_key_values.${l}.encoder.${kind}`;
          next[enc] = step === 1 ? out[`present.${l}.encoder.${kind}`] : cache[enc];
        }
      }
      cache = next;

      const scores = (out.top_scores as TypedTensor<'float32'>).data;
      const ids = (out.top_ids as TypedTensor<'int64'>).data;
      const width = scores.length / beams;
      const options: { beam: number; id: number; score: number }[] = [];
      for (let b = 0; b < beams; b++) {
        for (let c = 0; c < width; c++) {
          const i = b * width + c;
          options.push({ beam: b, id: Number(ids[i]), score: running[b].score + scores[i] });
        }
      }
      options.sort((a, b) => b.score - a.score);
      options.length = Math.min(options.length, 2 * beams);

      const kept: typeof options = [];
      options.forEach((o, rank) => {
        if (o.id !== EOS) {
          if (kept.length < beams) kept.push(o);
        } else if (rank < beams && o.score > -1e8) {
          finished.push({ ids: running[o.beam].ids, score: o.score / step });
        }
      });
      finished = finished.sort((a, b) => b.score - a.score).slice(0, beams);
      running = kept.map((o) => ({ ids: [...running[o.beam].ids, o.id], score: o.score }));
      order = kept.map((o) => o.beam);
      if (finished.length === beams && running[0].score / step <= finished[beams - 1].score) break;
    }
    if (!finished.length) finished = running;
    return finished.map((b) => b.ids);
  }
}
