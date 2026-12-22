#!/usr/bin/env python3
"""Fine-tune NLLB-200 (600M) as ONE model for both directions. Needs a GPU (free Colab T4 works).

  python train_nllb.py                       # all data in data/, 2 epochs, both directions
  python train_nllb.py --extra data/sources.tsv --extra data/speaker.tsv

NLLB-200 was pretrained on 200 languages including Swahili and Somali, so it starts
closer to Chimini than the small Swahili models, and one model serves both directions.
Chimini borrows NLLB's Swahili code (swh_Latn).

Writes models/nllb/ (best dev checkpoint) and results/nllb.json (test scores).
"""
import argparse
import json
import random
import time
from pathlib import Path

import torch
from torch.utils.data import DataLoader
from transformers import AutoModelForSeq2SeqLM, AutoTokenizer, get_linear_schedule_with_warmup

from train import HERE, NLLB_CODES, read_tsv, score, word_variants


def load(tok, pairs, src, tgt, max_len):
    tok.src_lang, tok.tgt_lang = NLLB_CODES[src], NLLB_CODES[tgt]
    enc = tok([s for s, _ in pairs], text_target=[t for _, t in pairs], truncation=True, max_length=max_len)
    return list(zip(enc["input_ids"], enc["labels"]))


def translate(model, tok, sources, src, tgt, device, beams=4, batch_size=32, max_len=128):
    model.eval()
    tok.src_lang = NLLB_CODES[src]
    bos = tok.convert_tokens_to_ids(NLLB_CODES[tgt])
    out = []
    with torch.no_grad():
        for i in range(0, len(sources), batch_size):
            enc = tok(sources[i:i + batch_size], return_tensors="pt", padding=True,
                      truncation=True, max_length=max_len).to(device)
            gen = model.generate(**enc, forced_bos_token_id=bos, num_beams=beams, max_new_tokens=max_len)
            out += tok.batch_decode(gen, skip_special_tokens=True)
    model.train()
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="facebook/nllb-200-distilled-600M")
    ap.add_argument("--out", default=HERE / "models" / "nllb", type=Path)
    ap.add_argument("--epochs", type=float, default=2)
    ap.add_argument("--batch-size", type=int, default=16)
    ap.add_argument("--lr", type=float, default=1e-4)
    ap.add_argument("--max-len", type=int, default=128)
    ap.add_argument("--eval-every", type=int, default=2000)
    ap.add_argument("--word-repeat", type=int, default=2)
    ap.add_argument("--extra", type=Path, action="append", default=[])
    ap.add_argument("--dev-size", type=int, default=200)
    ap.add_argument("--test-size", type=int, default=0, help="0 = whole test set")
    ap.add_argument("--seed", type=int, default=13)
    args = ap.parse_args()

    random.seed(args.seed)
    torch.manual_seed(args.seed)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    tok = AutoTokenizer.from_pretrained(args.base)
    model = AutoModelForSeq2SeqLM.from_pretrained(args.base).to(device)
    print(f"base={args.base} device={device}")

    data = HERE / "data"
    extras = [data / "synthetic.tsv"] if (data / "synthetic.tsv").exists() else []
    extras += [p for p in args.extra if p.exists()]
    items = []
    for direction in ("cm-en", "en-cm"):
        src, tgt = direction.split("-")
        pairs = read_tsv(data / "train.tsv", direction, kinds={"sentence", "phrase"})
        words = read_tsv(data / "train.tsv", direction, kinds={"word"})
        pairs += [v for w in words for v in word_variants(*w)] * args.word_repeat
        for path in extras:
            pairs += read_tsv(path, direction)
        items += load(tok, pairs, src, tgt, args.max_len)
        print(f"{direction}: {len(pairs)} training pairs")
    dev = {d: read_tsv(data / "dev.tsv", d)[: args.dev_size] for d in ("cm-en", "en-cm")}

    def collate(batch):
        pad = tok.pad_token_id
        ls, lt = max(len(s) for s, _ in batch), max(len(t) for _, t in batch)
        ids = torch.tensor([s + [pad] * (ls - len(s)) for s, _ in batch])
        labels = torch.tensor([t + [-100] * (lt - len(t)) for _, t in batch])
        return {"input_ids": ids, "attention_mask": (ids != pad).long(), "labels": labels}

    loader = DataLoader(items, batch_size=args.batch_size, shuffle=True, collate_fn=collate)
    total = int(len(loader) * args.epochs)
    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=0.01)
    sched = get_linear_schedule_with_warmup(opt, int(0.05 * total), total)
    scaler = torch.amp.GradScaler(enabled=device == "cuda")

    def evaluate(tag):
        res = {}
        for d, rows in dev.items():
            src, tgt = d.split("-")
            hyps = translate(model, tok, [s for s, _ in rows], src, tgt, device, beams=1)
            res[d] = score(hyps, [t for _, t in rows])
        print(f"[{tag}] dev {res}", flush=True)
        return sum(r["chrF++"] for r in res.values()) / 2

    best, step, t0 = -1.0, 0, time.time()
    model.train()
    while step < total:
        for batch in loader:
            with torch.autocast(device_type="cuda", dtype=torch.float16, enabled=device == "cuda"):
                loss = model(**{k: v.to(device) for k, v in batch.items()}).loss
            scaler.scale(loss).backward()
            scaler.unscale_(opt)
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            scaler.step(opt); scaler.update(); sched.step(); opt.zero_grad()
            step += 1
            if step % 100 == 0:
                rate = (time.time() - t0) / step
                print(f"step {step}/{total} loss {loss.item():.3f} (~{rate*(total-step)/60:.0f} min left)", flush=True)
            if step % args.eval_every == 0 or step == total:
                chrf = evaluate(f"step {step}")
                if chrf > best:
                    best = chrf
                    model.save_pretrained(args.out)
                    tok.save_pretrained(args.out)
                    print(f"  saved best (mean chrF++ {best:.2f})", flush=True)
            if step >= total:
                break

    model = AutoModelForSeq2SeqLM.from_pretrained(args.out).to(device)
    results = {}
    for d in ("cm-en", "en-cm"):
        src, tgt = d.split("-")
        test = read_tsv(data / "test.tsv", d)
        test = test[: args.test_size] if args.test_size else test
        hyps = translate(model, tok, [s for s, _ in test], src, tgt, device)
        results[d] = score(hyps, [t for _, t in test])
        lines = [f"# NLLB {d} test samples\n"] + [
            f"- **Source:** {s}\n  - **Reference:** {r}\n  - **Model:** {h}\n"
            for (s, r), h in list(zip(test, hyps))[:40]]
        (HERE / "results" / f"nllb-{d}-samples.md").write_text("\n".join(lines), encoding="utf-8")
    (HERE / "results" / "nllb.json").write_text(json.dumps(results, indent=2) + "\n")
    print("test", results)


if __name__ == "__main__":
    main()
