#!/usr/bin/env python3
"""Make synthetic training sentences that put dictionary nouns into real contexts.

The model learns words from sentences, and ~1,200 dictionary words never appear in
one, so it cannot place them (e.g. "I like chocolate" without "chakulaata"). This takes
training sentences where an English noun and its Chimini translation both appear, e.g.

    Mi hupenda chakula  ->  I like food

and swaps in another dictionary noun whose Chimini form starts the same way (a rough
stand-in for the same noun class, so agreement stays plausible):

    Mi hupenda chakulaata  ->  I like chocolate

Only training sentences are used, never dev/test. Output: data/synthetic.tsv.

  python augment.py [--per-word 2]
"""
import argparse
import json
import random
import re
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
STOP = set("i me you he she him her it we us they them this that these those there here what who "
           "one two thing things way time day man person people".split())


def is_noun(word, pos=None):
    from nltk.corpus import wordnet as wn
    if pos is not None:
        return pos == "n"
    syn = wn.synsets(word)
    return bool(syn) and syn[0].pos() == "n"


def class_key(cm):
    return cm.lower()[:2]


def swap_case(new, like):
    return new[:1].upper() + new[1:] if like[:1].isupper() else new[:1].lower() + new[1:]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dictionary", default=REPO / "src/data/dictionary.json", type=Path)
    ap.add_argument("--per-word", type=int, default=2, help="synthetic sentences per dictionary noun")
    ap.add_argument("--max-words", type=int, default=10, help="longest template, in Chimini words")
    ap.add_argument("--seed", type=int, default=13)
    args = ap.parse_args()
    rng = random.Random(args.seed)

    # Single-word noun pairs from the dictionary.
    nouns = defaultdict(list)  # english -> [chimini forms]
    for e in json.loads(args.dictionary.read_text(encoding="utf-8")):
        cm = re.sub(r"\(([^)]*)\)", r"\1", e["cm"]).strip()
        en = re.sub(r"^(to|a|an|the) ", "", e["en"].strip().lower())
        if (len(cm.split()) == 1 and re.fullmatch(r"[a-z]{3,}", en) and en not in STOP
                and re.fullmatch(r"[\w'ʰ]+", cm) and is_noun(en, e.get("pos"))):
            if cm not in nouns[en]:
                nouns[en].append(cm)

    # Training sentences with an aligned noun slot.
    templates = defaultdict(list)  # class key -> [(cm, en, cm_slot, en_slot)]
    for line in open(HERE / "data/train.tsv", encoding="utf-8"):
        cm, en, kind = line.rstrip("\n").split("\t")
        if kind == "word" or len(cm.split()) > args.max_words or not re.match(r"[A-Z]", en):
            continue  # whole sentences only, not definitions
        cm_tokens = {t.lower(): t for t in re.findall(r"[\w'ʰ]+", cm)}
        for w in sorted(set(re.findall(r"[A-Za-z]+", en.lower()))):
            hit = next((f for f in nouns.get(w, []) if f.lower() in cm_tokens), None)
            if hit and len(re.findall(rf"\b{w}\b", en, flags=re.I)) == 1:
                templates[class_key(hit)].append((cm, en, cm_tokens[hit.lower()], w))
                break

    out, covered = [], 0
    for en_word, forms in sorted(nouns.items()):
        form = forms[0]
        pool = [t for t in templates.get(class_key(form), []) if t[3] != en_word]
        if not pool:
            continue
        covered += 1
        for cm, en, cm_slot, en_slot in rng.sample(pool, min(args.per_word, len(pool))):
            new_cm = re.sub(rf"(?<![\w']){re.escape(cm_slot)}(?![\w'])", swap_case(form, cm_slot), cm, count=1)

            def repl(m):
                return swap_case(en_word, m.group(0))
            new_en = re.sub(rf"\b{en_slot}\b", repl, en, count=1, flags=re.I)
            # Fix "a"/"an" in front of the new word.
            article = "an" if en_word[0] in "aeiou" else "a"
            new_en = re.sub(rf"\b([Aa])n? ({en_word})\b",
                            lambda m: (article if m.group(1) == "a" else article.capitalize()) + " " + m.group(2),
                            new_en, flags=re.I)
            if new_cm != cm and new_en != en:
                out.append((new_cm, new_en))

    # For translate.py: the most common noun of each Chimini class, used as a stand-in
    # when a sentence holds a noun the model has not learned (see translate.py).
    stand_ins = {}
    for key, ts in templates.items():
        counts = defaultdict(int)
        for _, _, cm_slot, en_slot in ts:
            counts[(en_slot, cm_slot.lower())] += 1
        (en_w, cm_w), n = max(counts.items(), key=lambda kv: kv[1])
        if n >= 5:
            stand_ins[key] = [en_w, cm_w]
    (HERE / "data/nouns.json").write_text(json.dumps(
        {"nouns": {en: forms for en, forms in sorted(nouns.items())}, "stand_ins": stand_ins},
        ensure_ascii=False, indent=0), encoding="utf-8")

    out = list(dict.fromkeys(out))
    rng.shuffle(out)
    with open(HERE / "data/synthetic.tsv", "w", encoding="utf-8") as f:
        for cm, en in out:
            f.write(f"{cm}\t{en}\tsynthetic\n")
    print(f"{len(nouns)} dictionary nouns, {covered} placed in context, {len(out)} synthetic pairs")


if __name__ == "__main__":
    main()
