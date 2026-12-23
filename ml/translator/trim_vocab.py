#!/usr/bin/env python3
"""Shrink a trained NLLB model's vocabulary so it fits on a phone.

  python trim_vocab.py models/nllb models/nllb-small

NLLB has 256,000 tokens for 200 languages, and their embeddings are ~260M of its 600M
parameters (and too big for a single ONNX file). Chimini and English use a small share.
This keeps every token that appears in the training data, every token of ~150,000 English
words (WordNet), all single characters, and the special and language tokens, then copies
their embedding rows into a smaller model.

The tokenizer files are unchanged; vocab_map.json lists, for each new id, the original id.
translate.py maps ids through it (see Translator). Writes the small model to the output folder.
"""
import json
import re
import sys
from pathlib import Path

import torch
from transformers import AutoModelForSeq2SeqLM, AutoTokenizer

HERE = Path(__file__).resolve().parent
LANGS = ["swh_Latn", "eng_Latn"]


def english_words():
    import nltk
    try:
        from nltk.corpus import wordnet as wn
        wn.ensure_loaded()
    except LookupError:
        nltk.download("wordnet", quiet=True)
        from nltk.corpus import wordnet as wn
    return {w.replace("_", " ") for w in wn.all_lemma_names()}


def main():
    src, dst = Path(sys.argv[1]), Path(sys.argv[2])
    tok = AutoTokenizer.from_pretrained(src)
    model = AutoModelForSeq2SeqLM.from_pretrained(src)

    keep = set(tok.all_special_ids) | {tok.convert_tokens_to_ids(c) for c in LANGS}
    vocab = tok.get_vocab()
    keep |= {i for t, i in vocab.items() if len(t.lstrip("▁")) <= 1}  # fallback pieces
    texts = []
    for f in sorted((HERE / "data").glob("*.tsv")):
        for line in open(f, encoding="utf-8"):
            texts += line.rstrip("\n").split("\t")[:2]
    english = sorted(english_words())
    texts += english + [w.capitalize() for w in english]
    for i in range(0, len(texts), 5000):
        for ids in tok(texts[i:i + 5000], add_special_tokens=False)["input_ids"]:
            keep.update(ids)
    old_ids = sorted(keep)
    print(f"keeping {len(old_ids)} of {len(vocab)} tokens")

    idx = torch.tensor(old_ids)
    emb = model.get_input_embeddings()
    new = torch.nn.Embedding(len(old_ids), emb.embedding_dim, padding_idx=tok.pad_token_id)
    new.weight.data = emb.weight.data[idx].clone()
    model.set_input_embeddings(new)
    model.model.encoder.embed_tokens = new
    model.model.decoder.embed_tokens = new
    model.lm_head = torch.nn.Linear(emb.embedding_dim, len(old_ids), bias=False)
    model.lm_head.weight = new.weight
    if hasattr(model, "final_logits_bias"):
        model.final_logits_bias = model.final_logits_bias[:, idx]
    model.config.vocab_size = len(old_ids)
    remap = {o: n for n, o in enumerate(old_ids)}
    for cfg in (model.config, model.generation_config):
        for name in ("pad_token_id", "bos_token_id", "eos_token_id", "decoder_start_token_id", "unk_token_id"):
            if getattr(cfg, name, None) is not None:
                setattr(cfg, name, remap[getattr(cfg, name)])
    model.generation_config.forced_bos_token_id = None

    dst.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(dst)
    tok.save_pretrained(dst)
    (dst / "vocab_map.json").write_text(json.dumps(old_ids))
    print(f"params {sum(p.numel() for p in model.parameters()) / 1e6:.0f}M -> {dst}")


if __name__ == "__main__":
    main()
