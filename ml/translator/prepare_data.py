#!/usr/bin/env python3
"""Build the Chimini <-> English parallel dataset for training a translation model.

Sources (from the translator branch):
  src/data/examples.json    [[chimini, english], ...]  example sentences (Kisseberth + Chimini.json)
  src/data/dictionary.json  [{cm, en, src, pos?}, ...] headwords and their glosses

Output (TSV, columns: chimini<TAB>english<TAB>kind):
  data/train.tsv  example sentences + dictionary entries
  data/dev.tsv    held-out example sentences (for picking checkpoints)
  data/test.tsv   held-out example sentences (only for the final score)

Only full sentences go into dev/test. A sentence is held out together with every
other example that has the same Chimini or English text, so no near-copy leaks into
training.
"""
import argparse
import json
import random
import re
import unicodedata
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]

TONE_MARKS = re.compile(r"\[[HL!|‖↑↓ ]+\]")          # e.g. [H!H|↑H!H]
NOISE = re.compile(r"[↑↓ʘ\ue000-\uf8ff]|Ø-?")          # pitch arrows, stray font symbols, null-morpheme glosses
SPACES = re.compile(r"\s+")


def clean(text: str) -> str:
    text = unicodedata.normalize("NFC", text)
    text = TONE_MARKS.sub(" ", text)
    text = NOISE.sub("", text)
    text = text.replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    return SPACES.sub(" ", text).strip()


def clean_headword(cm: str) -> str:
    # "nah(a)risi" marks an optional letter; keep the full form.
    return clean(re.sub(r"\(([^)]*)\)", r"\1", cm))


def key(text: str) -> str:
    return re.sub(r"[^\w]+", " ", text.lower()).strip()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--examples", default=REPO / "src/data/examples.json", type=Path)
    ap.add_argument("--dictionary", default=REPO / "src/data/dictionary.json", type=Path)
    ap.add_argument("--out", default=HERE / "data", type=Path)
    ap.add_argument("--dev", type=int, default=500)
    ap.add_argument("--test", type=int, default=1000)
    ap.add_argument("--seed", type=int, default=13)
    args = ap.parse_args()

    examples = []
    for cm, en in json.loads(args.examples.read_text(encoding="utf-8")):
        cm, en = clean(cm), clean(en)
        if cm and en and len(cm) < 400 and len(en) < 400:
            examples.append((cm, en, "sentence" if len(cm.split()) >= 3 else "phrase"))

    words = []
    for e in json.loads(args.dictionary.read_text(encoding="utf-8")):
        cm, en = clean_headword(e["cm"]), clean(e["en"])
        if cm and en:
            words.append((cm, en, "word"))

    # Group examples that share Chimini or English text (union-find), then hold out whole groups.
    parent = list(range(len(examples)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    seen = {}
    for i, (cm, en, _) in enumerate(examples):
        for k in ("c:" + key(cm), "e:" + key(en)):
            if k in seen:
                parent[find(i)] = find(seen[k])
            else:
                seen[k] = i
    groups = {}
    for i in range(len(examples)):
        groups.setdefault(find(i), []).append(i)

    rng = random.Random(args.seed)
    # Only real sentences (3+ Chimini words) in singleton groups are eligible for dev/test.
    eligible = [g[0] for g in groups.values() if len(g) == 1 and examples[g[0]][2] == "sentence"]
    rng.shuffle(eligible)
    test_ids = set(eligible[: args.test])
    dev_ids = set(eligible[args.test : args.test + args.dev])
    held_cm = {key(examples[i][0]) for i in test_ids | dev_ids}

    train = [ex for i, ex in enumerate(examples) if i not in test_ids and i not in dev_ids]
    train += [w for w in words if key(w[0]) not in held_cm]
    # Deduplicate exact pairs, then shuffle.
    train = list(dict.fromkeys(train))
    rng.shuffle(train)

    args.out.mkdir(parents=True, exist_ok=True)
    for name, rows in (
        ("train", train),
        ("dev", [examples[i] for i in sorted(dev_ids)]),
        ("test", [examples[i] for i in sorted(test_ids)]),
    ):
        with open(args.out / f"{name}.tsv", "w", encoding="utf-8") as f:
            for cm, en, kind in rows:
                f.write(f"{cm}\t{en}\t{kind}\n")
        print(f"{name}: {len(rows)} pairs")


if __name__ == "__main__":
    main()
