# Offline Chimini ⇄ English translation model

Two small neural translation models, one per direction, trained on the dictionary's
example sentences. They are small enough to ship inside the iOS/Android app and
translate with no internet connection.

| | Chimini → English | English → Chimini |
|---|---|---|
| Starting model | [opus-mt-swc-en](https://huggingface.co/Helsinki-NLP/opus-mt-swc-en) | [opus-mt-en-swc](https://huggingface.co/Helsinki-NLP/opus-mt-en-swc) |
| Parameters | 75M | 75M |
| On-device size (int8 ONNX) | ~110 MB | ~110 MB |

Chimini (Bravanese) is a Swahili dialect, so both start from Helsinki-NLP's Swahili
MarianMT models and are fine-tuned on Chimini.

RESULTS_PLACEHOLDER

## Data

`prepare_data.py` builds `data/{train,dev,test}.tsv` (columns: Chimini, English, kind)
from the translator's `src/data/examples.json` (34,056 example sentences from
Kisseberth's lexicon and Chimini.json) and `src/data/dictionary.json` (9,764 headwords).

- **train**: 42,233 pairs, sentences plus single dictionary words.
- **dev**: 500 held-out sentences, used to pick the best checkpoint.
- **test**: 1,000 held-out sentences, used only for the final score.

Only sentences of three or more words are held out, and a sentence is held out together
with any example sharing its Chimini or English text, so near-copies do not leak into
training. Tone annotations like `[H!H|↑H!H]` and pitch arrows are stripped.

## Reproduce

Works on a laptop CPU (about 2.5 hours per direction on 4 cores); a GPU is much faster.

```bash
cd ml/translator
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
python prepare_data.py            # needs src/data/examples.json and dictionary.json
python train.py --direction cm-en
python train.py --direction en-cm
python evaluate.py --direction cm-en
python evaluate.py --direction en-cm
python export.py --direction cm-en   # -> models/cm-en-onnx/
python export.py --direction en-cm   # -> models/en-cm-onnx/
```

`train.py --base facebook/nllb-200-distilled-600M` trains a larger, likely better model
(600M parameters, ~600 MB at int8) if you have a GPU, for example a free Colab or Kaggle one.

## Running it on iPhone

`export.py` writes an int8-quantized ONNX encoder and decoder plus the SentencePiece
tokenizer files. They run with [ONNX Runtime](https://onnxruntime.ai/docs/tutorials/mobile/)
(`onnxruntime-react-native` in this Expo app, which needs a development build, or
`onnxruntime-objc` in a native app). Decoding is a short loop: run the encoder once,
then the decoder one token at a time, feeding back its past key/values, until `</s>`.

The model files are not committed (they are ~110 MB each). Rebuild them with the steps
above, or download them from the link in the pull request.

## Known limits

- The training sentences come mostly from one linguistic source, so the model handles
  the lexicon's style best and everyday chat less well.
- Spelling differs between sources (Kisseberth's long vowels and tone accents versus
  Chimini.json's spelling). English → Chimini output follows whichever style was more
  common for similar sentences.
- The Swahili tokenizer has no `ŕ`; it appears in ~400 training words and can come out
  as an unknown token.
- A speaker reviewing a few hundred outputs, and adding corrections to the training
  data, would be the biggest single improvement.
