#!/usr/bin/env python3
"""Translate with an exported model, backed by the dictionary.

  python translate.py cm-en-onnx "Mbwa mnumiiló"
  python translate.py en-cm-onnx "chocolate"

- A single word or short phrase that is in the dictionary is answered from the
  dictionary, because a small model does not reliably memorize rare words.
- For a sentence, the model proposes several translations and the one that uses the
  most dictionary words for the input's words is chosen. Dictionary matches are listed
  under the translation.

The dictionary is read from dictionary.json in the model folder (export.py puts it there).
"""
import argparse
import json
import re
import sys
import unicodedata
from pathlib import Path

STOP = set("a an the to of and or in on at is are was were be i you he she it we they my your his her "
           "its our their this that these those with for from by as not no do does did have has had "
           "me him us them".split())


def fold(text):
    """Lowercase and drop accents/aspiration marks, for loose matching."""
    text = unicodedata.normalize("NFD", text.lower()).replace("ʰ", "h")
    return "".join(c for c in text if not unicodedata.combining(c))


def words(text):
    return re.findall(r"[\w'’]+", fold(text))


def english_keys(gloss):
    """'to spit' -> {'spit'}; 'tough, stubborn' -> {'tough', 'stubborn'}."""
    keys = set()
    for sense in re.split(r"[,;/]| or ", re.sub(r"\([^)]*\)|\[[^]]*\]", "", gloss)):
        sense = " ".join(words(sense))
        sense = re.sub(r"^(to|a|an|the) ", "", sense).strip()
        if sense and len(sense.split()) <= 3:
            keys.add(sense)
    return keys


class Dictionary:
    def __init__(self, path, direction):
        self.direction = direction
        self.index = {}
        for cm, en in json.loads(Path(path).read_text(encoding="utf-8")):
            if direction == "en-cm":
                for k in english_keys(en):
                    self.index.setdefault(k, []).append(cm)
            else:
                k = " ".join(words(re.sub(r"\(([^)]*)\)", r"\1", cm)))
                if k:
                    self.index.setdefault(k, []).append(en)

    def lookup(self, text):
        k = " ".join(words(text))
        if self.direction == "en-cm":
            k = re.sub(r"^(to|a|an|the) ", "", k)
        return list(dict.fromkeys(self.index.get(k, [])))

    def word_hints(self, text):
        """Dictionary entries for the content words of a sentence."""
        hints = {}
        for w in words(text):
            if w not in STOP and len(w) > 2:
                found = self.lookup(w)
                if found:
                    hints[w] = found
        return hints


def uses(hyp, options):
    h = fold(hyp)
    for o in options:
        for part in words(o):
            # Chimini words take prefixes and suffixes, so match on the stem.
            stem = part[:5] if len(part) > 5 else part
            if len(stem) >= 3 and stem in h:
                return True
    return False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("model", help="model folder, e.g. en-cm-onnx")
    ap.add_argument("text", nargs="+")
    ap.add_argument("--direction", choices=["cm-en", "en-cm"],
                    help="defaults to the folder name (cm-en... or en-cm...)")
    ap.add_argument("--dictionary", help="defaults to <model>/dictionary.json")
    ap.add_argument("--candidates", type=int, default=8)
    ap.add_argument("--no-dictionary", action="store_true")
    args = ap.parse_args()

    folder = Path(args.model)
    text = " ".join(args.text)
    direction = args.direction or ("en-cm" if folder.name.startswith("en-cm") else "cm-en")
    dict_path = Path(args.dictionary) if args.dictionary else folder / "dictionary.json"
    dic = None if args.no_dictionary or not dict_path.exists() else Dictionary(dict_path, direction)

    if dic and len(words(text)) <= 3:
        found = dic.lookup(text)
        if found:
            print(" / ".join(found))
            print("(from the dictionary)")
            return

    from optimum.onnxruntime import ORTModelForSeq2SeqLM
    from transformers import AutoTokenizer

    tok = AutoTokenizer.from_pretrained(folder)
    model = ORTModelForSeq2SeqLM.from_pretrained(folder)
    n = max(1, args.candidates)
    out = model.generate(**tok([text], return_tensors="pt"), num_beams=n, num_return_sequences=n,
                         max_new_tokens=128)
    candidates = tok.batch_decode(out, skip_special_tokens=True)  # best model score first

    hints = dic.word_hints(text) if dic else {}
    best = candidates[0]
    if hints:
        coverage = [sum(uses(c, opts) for opts in hints.values()) for c in candidates]
        best = candidates[max(range(n), key=lambda i: (coverage[i], -i))]
    print(best)
    for w, opts in hints.items():
        print(f"  {w}: {' / '.join(opts[:4])}")


if __name__ == "__main__":
    sys.exit(main())
