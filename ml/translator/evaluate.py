#!/usr/bin/env python3
"""Score a trained model on the held-out test set and write sample translations.

  python evaluate.py --direction cm-en [--model models/cm-en] [--onnx models/cm-en-onnx]

Writes results/<direction>.json (scores) and results/<direction>-samples.md.
"""
import argparse
import json
import random
import time
from pathlib import Path

import torch
from transformers import AutoModelForSeq2SeqLM, AutoTokenizer

from train import HERE, NLLB_CODES, read_tsv, score, translate


def word_accuracy(model, tok, device, args, forced_bos):
    """Share of dictionary words the model translates to one of the dictionary's forms."""
    from translate import fold
    answers = {}
    for src, tgt in read_tsv(HERE / "data" / "train.tsv", args.direction, kinds={"word"}):
        answers.setdefault(src, set()).add(fold(tgt).strip(" .!?"))
    keys = sorted(answers)
    random.Random(7).shuffle(keys)
    keys = keys[: args.words]
    hyps = translate(model, tok, keys, device, beams=args.beams, forced_bos=forced_bos)
    return round(100 * sum(fold(h).strip(" .!?") in answers[k] for k, h in zip(keys, hyps)) / len(keys), 1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--direction", choices=["cm-en", "en-cm"], required=True)
    ap.add_argument("--model", type=Path)
    ap.add_argument("--onnx", type=Path, help="score the exported int8 ONNX model instead")
    ap.add_argument("--label", default="fine-tuned")
    ap.add_argument("--beams", type=int, default=4)
    ap.add_argument("--samples", type=int, default=40)
    ap.add_argument("--words", type=int, default=500,
                    help="also check this many dictionary words (model alone, no lookup)")
    args = ap.parse_args()

    path = args.model or HERE / "models" / args.direction
    test = read_tsv(HERE / "data" / "test.tsv", args.direction)
    srcs, refs = [s for s, _ in test], [t for _, t in test]

    if args.onnx:
        from optimum.onnxruntime import ORTModelForSeq2SeqLM
        tok = AutoTokenizer.from_pretrained(args.onnx)
        model = ORTModelForSeq2SeqLM.from_pretrained(args.onnx)
        device = "cpu"
    else:
        tok = AutoTokenizer.from_pretrained(path)
        model = AutoModelForSeq2SeqLM.from_pretrained(path)
        device = "cuda" if torch.cuda.is_available() else "cpu"
        model.to(device)
    forced_bos = None
    if "nllb" in type(tok).__name__.lower():
        src, tgt = args.direction.split("-")
        tok.src_lang = NLLB_CODES[src]
        forced_bos = tok.convert_tokens_to_ids(NLLB_CODES[tgt])

    t0 = time.time()
    hyps = translate(model, tok, srcs, device, beams=args.beams, forced_bos=forced_bos)
    secs = time.time() - t0
    s = score(hyps, refs)
    s.update(label=args.label, sentences=len(test), beams=args.beams,
             ms_per_sentence=round(1000 * secs / len(test)))
    if args.words:
        s["dictionary_word_accuracy"] = word_accuracy(model, tok, device, args, forced_bos)
    print(json.dumps(s))

    res = HERE / "results"
    res.mkdir(exist_ok=True)
    scores_file = res / f"{args.direction}.json"
    allscores = json.loads(scores_file.read_text()) if scores_file.exists() else {}
    allscores[args.label] = s
    scores_file.write_text(json.dumps(allscores, indent=2) + "\n")
    if not args.samples:
        return
    lines = [f"# {args.direction} test samples ({args.label})\n",
             f"chrF++ {s['chrF++']}, BLEU {s['BLEU']} on {len(test)} held-out sentences.\n"]
    for src, ref, hyp in list(zip(srcs, refs, hyps))[: args.samples]:
        lines.append(f"- **Source:** {src}\n  - **Reference:** {ref}\n  - **Model:** {hyp}\n")
    (res / f"{args.direction}-samples{'' if args.label == 'fine-tuned' else '-' + args.label}.md"
     ).write_text("\n".join(lines), encoding="utf-8")


if __name__ == "__main__":
    main()
