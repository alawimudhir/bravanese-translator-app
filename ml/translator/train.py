#!/usr/bin/env python3
"""Fine-tune a small pretrained translation model on the Chimini <-> English data.

The default bases are Helsinki-NLP's Swahili MarianMT models (~75M parameters each).
Chimini (Bravanese) is a Swahili dialect, so starting from Swahili gives the model a
head start on shared vocabulary and grammar. They train on a laptop CPU in a few hours
and are small enough (~80 MB after int8 quantization) to ship inside an iOS app.

  python train.py --direction cm-en      # Chimini -> English (base: opus-mt-swc-en)
  python train.py --direction en-cm      # English -> Chimini (base: opus-mt-en-swc)

Any seq2seq checkpoint works with --base, e.g. facebook/nllb-200-distilled-600M on a GPU.
"""
import argparse
import csv
import math
import random
import time
from pathlib import Path

import sacrebleu
import torch
from torch.utils.data import DataLoader
from transformers import AutoModelForSeq2SeqLM, AutoTokenizer, get_linear_schedule_with_warmup

HERE = Path(__file__).resolve().parent
DEFAULT_BASE = {"cm-en": "Helsinki-NLP/opus-mt-swc-en", "en-cm": "Helsinki-NLP/opus-mt-en-swc"}
NLLB_CODES = {"cm": "swh_Latn", "en": "eng_Latn"}  # Chimini borrows the Swahili code in NLLB


def read_tsv(path, direction, kinds=None):
    rows = []
    with open(path, encoding="utf-8") as f:
        for r in csv.reader(f, delimiter="\t", quoting=csv.QUOTE_NONE):
            cm, en, kind = r[0], r[1], r[2]
            if kinds is None or kind in kinds:
                rows.append((cm, en) if direction == "cm-en" else (en, cm))
    return rows


def word_variants(src, tgt):
    """Case variants of a dictionary entry, so "chocolate" and "Chocolate" both map."""
    out = {(src, tgt), (src.lower(), tgt), (src[:1].upper() + src[1:], tgt)}
    return sorted(out)


def translate(model, tok, sources, device, batch_size=32, beams=4, max_len=128, forced_bos=None):
    if hasattr(model, "eval"):
        model.eval()
    out = []
    with torch.no_grad():
        for i in range(0, len(sources), batch_size):
            enc = tok(sources[i : i + batch_size], return_tensors="pt", padding=True,
                      truncation=True, max_length=max_len).to(device)
            kw = {"forced_bos_token_id": forced_bos} if forced_bos is not None else {}
            gen = model.generate(**enc, num_beams=beams, max_new_tokens=max_len, **kw)
            out += tok.batch_decode(gen, skip_special_tokens=True)
    return out


def score(hyps, refs):
    return {
        "chrF++": round(sacrebleu.corpus_chrf(hyps, [refs], word_order=2).score, 2),
        "BLEU": round(sacrebleu.corpus_bleu(hyps, [refs]).score, 2),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--direction", choices=["cm-en", "en-cm"], required=True)
    ap.add_argument("--base")
    ap.add_argument("--data", default=HERE / "data", type=Path)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--epochs", type=float, default=4)
    ap.add_argument("--batch-tokens", type=int, default=2048, help="approx. source tokens per batch")
    ap.add_argument("--lr", type=float, default=3e-4)
    ap.add_argument("--max-len", type=int, default=128)
    ap.add_argument("--eval-every", type=int, default=1000, help="steps between dev evaluations")
    ap.add_argument("--dev-size", type=int, default=200, help="dev sentences scored during training")
    ap.add_argument("--threads", type=int, default=0)
    ap.add_argument("--seed", type=int, default=13)
    ap.add_argument("--word-repeat", type=int, default=1,
                    help="repeat each dictionary word N times (with case variants) so the model memorizes them")
    ap.add_argument("--sentence-fraction", type=float, default=1.0,
                    help="use only this share of the training sentences (for a short dictionary top-up)")
    ap.add_argument("--extra", type=Path, action="append", default=[],
                    help="extra training TSV, e.g. data/synthetic.tsv from augment.py (repeatable)")
    ap.add_argument("--save-last", action="store_true",
                    help="keep the final weights instead of the best dev checkpoint")
    args = ap.parse_args()

    base = args.base or DEFAULT_BASE[args.direction]
    out = args.out or HERE / "models" / args.direction
    out.mkdir(parents=True, exist_ok=True)
    random.seed(args.seed)
    torch.manual_seed(args.seed)
    if args.threads:
        torch.set_num_threads(args.threads)
    device = "cuda" if torch.cuda.is_available() else ("mps" if torch.backends.mps.is_available() else "cpu")

    tok = AutoTokenizer.from_pretrained(base)
    model = AutoModelForSeq2SeqLM.from_pretrained(base).to(device)
    forced_bos = None
    if "nllb" in base.lower():
        src, tgt = args.direction.split("-")
        tok.src_lang, tok.tgt_lang = NLLB_CODES[src], NLLB_CODES[tgt]
        forced_bos = tok.convert_tokens_to_ids(NLLB_CODES[tgt])
    print(f"base={base} params={sum(p.numel() for p in model.parameters())/1e6:.0f}M device={device}")

    sentences = read_tsv(args.data / "train.tsv", args.direction, kinds={"sentence", "phrase"})
    random.shuffle(sentences)
    sentences = sentences[: int(len(sentences) * args.sentence_fraction)]
    words = read_tsv(args.data / "train.tsv", args.direction, kinds={"word"})
    if args.word_repeat > 1:
        words = [v for w in words for v in word_variants(*w)] * args.word_repeat
    extra = [pair for path in args.extra for pair in read_tsv(path, args.direction)]
    train = sentences + words + extra
    print(f"training pairs: {len(sentences)} sentences + {len(words)} dictionary words + {len(extra)} extra")
    dev = read_tsv(args.data / "dev.tsv", args.direction)[: args.dev_size]

    # Tokenize once; bucket by length so batches have little padding.
    enc = tok([s for s, _ in train], text_target=[t for _, t in train],
              truncation=True, max_length=args.max_len)
    items = list(zip(enc["input_ids"], enc["labels"]))

    def batches():
        order = sorted(range(len(items)), key=lambda i: (len(items[i][0]), random.random()))
        chunks, cur, longest = [], [], 0
        for i in order:
            longest = max(longest, len(items[i][0]), len(items[i][1]))
            if cur and longest * (len(cur) + 1) > args.batch_tokens:
                chunks.append(cur)
                cur, longest = [], max(len(items[i][0]), len(items[i][1]))
            cur.append(i)
        if cur:
            chunks.append(cur)
        random.shuffle(chunks)
        return chunks

    def collate(ids):
        pad = tok.pad_token_id
        src = [items[i][0] for i in ids]
        tgt = [items[i][1] for i in ids]
        ls, lt = max(map(len, src)), max(map(len, tgt))
        input_ids = torch.tensor([s + [pad] * (ls - len(s)) for s in src])
        labels = torch.tensor([t + [-100] * (lt - len(t)) for t in tgt])
        return {"input_ids": input_ids, "attention_mask": (input_ids != pad).long(), "labels": labels}

    steps_per_epoch = len(batches())
    total = math.ceil(steps_per_epoch * args.epochs)
    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=0.01)
    sched = get_linear_schedule_with_warmup(opt, int(0.05 * total), total)

    def evaluate(tag):
        hyps = translate(model, tok, [s for s, _ in dev], device, beams=1, forced_bos=forced_bos)
        s = score(hyps, [t for _, t in dev])
        print(f"[{tag}] dev {s}  e.g. {dev[0][0]!r} -> {hyps[0]!r}", flush=True)
        model.train()
        return s["chrF++"]

    best = evaluate("base model, before training")
    model.save_pretrained(out)
    tok.save_pretrained(out)
    step, t0 = 0, time.time()
    model.train()
    while step < total:
        for ids in batches():
            loss = model(**{k: v.to(device) for k, v in collate(ids).items()}).loss
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step(); sched.step(); opt.zero_grad()
            step += 1
            if step % 50 == 0:
                rate = (time.time() - t0) / step
                print(f"step {step}/{total} loss {loss.item():.3f} "
                      f"({rate:.2f}s/step, ~{rate*(total-step)/60:.0f} min left)", flush=True)
            if step % args.eval_every == 0 or step == total:
                chrf = evaluate(f"step {step}")
                if chrf > best or (args.save_last and step == total):
                    best = chrf
                    model.save_pretrained(out)
                    tok.save_pretrained(out)
                    print(f"  saved best (chrF++ {best})", flush=True)
            if step >= total:
                break
    print(f"done. best dev chrF++ {best}. model in {out}")


if __name__ == "__main__":
    main()
