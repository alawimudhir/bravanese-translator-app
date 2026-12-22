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

## Results

Scored on the 1,000 held-out test sentences, which the models never saw in training.
chrF++ (0–100) counts matching character sequences and suits a language with long,
inflected words; BLEU counts matching words.

| | Chimini → English | English → Chimini |
|---|---|---|
| Swahili model, before training | chrF++ 10.6, BLEU 0.3 | chrF++ 17.2, BLEU 0.2 |
| Fine-tuned (v1) | chrF++ 46.1, BLEU 27.2 | chrF++ 46.8, BLEU 16.6 |
| + dictionary top-up (v2) | chrF++ 46.0, BLEU 27.5 | chrF++ 47.0, BLEU 16.5 |
| **+ nouns in context, 2 more epochs (v3, shipped)** | **chrF++ 47.2, BLEU 28.5** | **chrF++ 47.5, BLEU 16.8** |

Dictionary words the model alone translates exactly as the dictionary does (500 sampled
headwords), v1 → v2 → v3: Chimini → English 26.8% → 31.0% → 39.8% (glosses must match
word for word, e.g. "kindness, generosity, pity"); English → Chimini 30.0% → 43.8% → 52.2%.
v2 continues v1 for one epoch with every dictionary word repeated twice in two letter
cases (`--word-repeat 2`), so the model sees each word far more often without losing
sentence quality. v3 continues v2 for two epochs on all sentences plus
`data/synthetic.tsv` from `augment.py`: 3,834 copies of real training sentences with one
noun swapped for another dictionary noun of the same Chimini class (e.g. "Mi hupenda
chaakuja / I like food" → "Mi hupenda chakulaata / I like chocolate"), so ~2,000 nouns
that never appeared in a sentence get a context. `translate.py` covers the rest with a
dictionary lookup (below).

Speed with int8 ONNX on one desktop CPU core, beam search of 4: about 0.3–0.5 s per sentence.

Example outputs are in [`results/cm-en-samples.md`](results/cm-en-samples.md) and
[`results/en-cm-samples.md`](results/en-cm-samples.md). For example:

| Chimini | Reference | Model |
|---|---|---|
| Sultaani shfurahika ntʰo ka ushujaa'a wa Hasani | The sultan became very happy with the courage of Hasani. | The sultan was very pleased with the courage of Hasani. |
| nkʰuta za nuumba | walls of a house | the walls of the house |
| Mukhtaa we takumalizo khfanya yaa mi khufaramiilo ruda kaaka | *(dev set)* | When you finish doing whatever I need, come back to my place. |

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
# dictionary top-up (v2) and nouns in context (v3), continuing from v1
python augment.py                    # -> data/synthetic.tsv, data/nouns.json
python train.py --direction en-cm --base models/en-cm --out models/en-cm-v2 \
    --epochs 1 --lr 1e-4 --word-repeat 2 --save-last
python train.py --direction en-cm --base models/en-cm-v2 --out models/en-cm-v3 \
    --epochs 2 --lr 1e-4 --extra data/synthetic.tsv
```

`train.py --base facebook/nllb-200-distilled-600M` trains a larger, likely better model
(600M parameters, ~600 MB at int8) if you have a GPU, for example a free Colab or Kaggle one.

## Trying it on a computer

```bash
python translate.py models/en-cm-onnx "chocolate"        # Chakulaata / Zakulaata (from the dictionary)
python translate.py models/cm-en-onnx "Mbwa mnumiiló"    # The dog bit him.
```

`translate.py` answers single words and short phrases (up to three words) from the
dictionary when it has them, because a 75M-parameter model does not reliably memorize
10,000 rare words. For sentences it asks the model for 8 candidates, picks the one that
uses the most dictionary words for the input's words, and lists those dictionary words
under the translation. If a noun's dictionary word is still missing, it swaps the noun for a
common noun of the same class ("chocolate" → "food"), translates again and puts the
dictionary word back ("Mi hupenda chaakuja" → "Mi hupenda chakulaata").
`--no-dictionary` shows the model alone. The app should do the
same: dictionary first, model for sentences.

## Toward 80%: speaker review and a bigger model

The book-sentence scores above can't tell whether a translation is *right*. The plan:

1. **Speaker review.** `review/make_sheet.py` writes `review/speaker_review.xlsx`: 193
   everyday English sentences (`review/everyday_en.txt`) with the model's Chimini. A
   speaker marks each Yes/No and corrects the wrong ones. The share of Yes is the accuracy
   that counts. `review/import_sheet.py speaker_review.xlsx` prints it and saves the rows
   as `data/speaker.tsv` for training.
2. **Bigger model.** `train_nllb_colab.ipynb` (free Google Colab GPU) trains NLLB-200
   600M (`train_nllb.py`) as one model for both directions, with `--extra` files such as
   `data/speaker.tsv` and `data/sources.tsv`. `trim_vocab.py` then cuts its 256k-token
   vocabulary to the ~45k tokens Chimini and English need (600M → 400M parameters), so
   the int8 ONNX export is ~550 MB. `translate.py <folder> --direction en-cm|cm-en` runs it.

Extra sources: `extract_sources.py` reads the Brava religious-poetry book (2,403 verse
pairs) and Kisseberth's phrasing paper (348 examples). On their own they did not raise the
small models' scores on the book-sentence test set (one more epoch with them: en-cm 42.9 → 42.9,
cm-en 44.7 → 44.1 on dev), so the shipped small models don't include them. Their output is
git-ignored because both works are copyrighted.

## Running it on iPhone

`export.py` writes an int8-quantized ONNX encoder and decoder plus the SentencePiece
tokenizer files and the dictionary (`dictionary.json`, `nouns.json`). They run with [ONNX Runtime](https://onnxruntime.ai/docs/tutorials/mobile/)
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
- The Swahili tokenizer has no `ŕ` (in ~400 training words), and it normalizes `ʰ` to `h`,
  so English → Chimini writes `ntho` for `ntʰo` and `nkhuta` for `nkʰuta`.
- A speaker reviewing a few hundred outputs, and adding corrections to the training
  data, would be the biggest single improvement.
