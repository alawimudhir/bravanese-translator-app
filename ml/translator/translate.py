#!/usr/bin/env python3
"""Translate with an exported model, backed by the dictionary.

  python translate.py cm-en-onnx "Mbwa mnumiiló"
  python translate.py en-cm-onnx "chocolate"

- A single word or short phrase that is in the dictionary is answered from the
  dictionary, because a small model does not reliably memorize rare words.
- For a sentence, the model proposes several translations and the one that uses the
  most dictionary words for the input's words is chosen. Dictionary matches are listed
  under the translation.
- If a noun's dictionary translation is still missing, the noun is swapped for a common
  noun of the same Chimini class that the model knows well ("chocolate" -> "food"),
  the sentence is translated again, and the dictionary word is put back in its place
  ("Mi hupeenda chaakuja" -> "Mi hupeenda chakulaata").

The dictionary is read from dictionary.json and nouns.json in the model folder
(export.py puts them there).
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


def same_case(new, like):
    return new[:1].upper() + new[1:] if like[:1].isupper() else new


def swap_word(text, old, new):
    """Replace the first whole-word `old` in text (any case, ignoring accents) with `new`."""
    for m in re.finditer(r"[\w'’ʰ]+", text):
        if fold(m.group(0)) == fold(old):
            return text[: m.start()] + same_case(new, m.group(0)) + text[m.end():]
    return None


def swap_stem(text, stem, new):
    """Replace the first word starting with `stem` (folded) with `new`."""
    for m in re.finditer(r"[\w'’ʰ]+", text):
        if fold(m.group(0)).startswith(stem):
            return text[: m.start()] + same_case(new, m.group(0)) + text[m.end():]
    return None


def with_stand_ins(text, best, direction, nouns, translate_one):
    """Put missing dictionary nouns into the translation via a well-known stand-in noun."""
    stand_ins, forms_of = nouns["stand_ins"], nouns["nouns"]
    english_of = {fold(f): en for en, fs in forms_of.items() for f in fs}
    for w in dict.fromkeys(words(text)):
        if direction == "en-cm":
            forms = forms_of.get(w)
            if not forms or uses(best, forms):
                continue
            form = forms[0]
            stand = stand_ins.get(form.lower()[:2])
            if not stand or stand[0] == w:
                continue
            src = swap_word(text, w, stand[0])
            out = src and translate_one(src)
            stem = fold(stand[1])[: max(3, min(5, len(stand[1]) - 1))]
            fixed = out and swap_stem(out, stem, form.lower())
        else:
            en = english_of.get(w)
            if not en or re.search(rf"\b{en}\b", best, flags=re.I):
                continue
            stand = stand_ins.get(w[:2])
            if not stand or fold(stand[1]) == w:
                continue
            src = swap_word(text, w, stand[1])
            out = src and translate_one(src)
            fixed = out and swap_word(out, stand[0], en)
        if fixed:
            text_note = f"(used the dictionary for '{w}')"
            best = fixed
            print(text_note, file=sys.stderr)
    return best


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
    def generate(src, k):
        out = model.generate(**tok([src], return_tensors="pt"), num_beams=k, num_return_sequences=k,
                             max_new_tokens=128)
        return tok.batch_decode(out, skip_special_tokens=True)  # best model score first

    candidates = generate(text, n)

    hints = dic.word_hints(text) if dic else {}
    best = candidates[0]
    if hints:
        coverage = [sum(uses(c, opts) for opts in hints.values()) for c in candidates]
        best = candidates[max(range(n), key=lambda i: (coverage[i], -i))]
        nouns_path = dict_path.parent / "nouns.json"
        if nouns_path.exists():
            nouns = json.loads(nouns_path.read_text(encoding="utf-8"))
            best = with_stand_ins(text, best, direction, nouns, lambda src: generate(src, 4)[0])
    print(best)
    for w, opts in hints.items():
        print(f"  {w}: {' / '.join(opts[:4])}")


if __name__ == "__main__":
    sys.exit(main())
