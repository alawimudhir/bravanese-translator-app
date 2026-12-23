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
(export.py puts them there). Other scripts can use the Translator class.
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


IRREGULAR = {
    "ate": "eat", "eaten": "eat", "went": "go", "gone": "go", "came": "come", "saw": "see",
    "seen": "see", "gave": "give", "given": "give", "took": "take", "taken": "take",
    "made": "make", "said": "say", "told": "tell", "bought": "buy", "brought": "bring",
    "drank": "drink", "slept": "sleep", "sat": "sit", "stood": "stand", "ran": "run",
    "wrote": "write", "written": "write", "knew": "know", "known": "know", "found": "find",
    "got": "get", "had": "have", "has": "have", "did": "do", "does": "do", "was": "be",
    "were": "be", "is": "be", "are": "be", "am": "be", "children": "child", "men": "man",
    "women": "woman", "feet": "foot", "teeth": "tooth", "mice": "mouse", "people": "person",
    "wives": "wife", "knives": "knife", "lives": "life", "leaves": "leaf", "thieves": "thief",
    "fell": "fall", "flew": "fly", "grew": "grow", "held": "hold", "left": "leave", "lost": "lose",
    "met": "meet", "paid": "pay", "sold": "sell", "sent": "send", "spoke": "speak", "thought": "think",
    "understood": "understand", "woke": "wake", "won": "win", "wore": "wear", "built": "build",
    "caught": "catch", "taught": "teach", "fought": "fight", "felt": "feel", "kept": "keep",
    "began": "begin", "broke": "break", "chose": "choose", "drove": "drive", "forgot": "forget",
    "hid": "hide", "hit": "hit", "hurt": "hurt", "lay": "lie", "rode": "ride", "rose": "rise",
    "sang": "sing", "swam": "swim", "threw": "throw",
}


def base_forms(word):
    """Dictionary forms to try for an inflected English word: ate -> eat, dogs -> dog."""
    if " " in word:
        return []
    out = [IRREGULAR[word]] if word in IRREGULAR else []
    for suffix, repl in (("ies", "y"), ("ves", "f"), ("es", ""), ("s", ""), ("ied", "y"),
                         ("ed", ""), ("ed", "e"), ("ing", ""), ("ing", "e"), ("er", ""), ("est", "")):
        if word.endswith(suffix) and len(word) - len(suffix) >= 3:
            stem = word[: -len(suffix)] + repl
            out.append(stem)
            if len(stem) > 3 and stem[-1] == stem[-2]:  # stopped -> stopp -> stop
                out.append(stem[:-1])
    return out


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
        self.matched = k
        if self.direction == "en-cm":
            k = re.sub(r"^(to|a|an|the) ", "", k)
            for form in [k] + base_forms(k):
                if form in self.index:
                    self.matched = form
                    return list(dict.fromkeys(self.index[form]))
            return []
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


class Translator:
    """Dictionary-backed translation with an exported model folder."""

    def __init__(self, folder, direction=None, use_dictionary=True, candidates=8):
        self.folder = Path(folder)
        self.direction = direction or ("en-cm" if self.folder.name.startswith("en-cm") else "cm-en")
        dict_path = self.folder / "dictionary.json"
        self.dic = Dictionary(dict_path, self.direction) if use_dictionary and dict_path.exists() else None
        nouns_path = self.folder / "nouns.json"
        self.nouns = (json.loads(nouns_path.read_text(encoding="utf-8"))
                      if use_dictionary and nouns_path.exists() else None)
        self.n = max(1, candidates)
        self.model = None

    def _load(self):
        from optimum.onnxruntime import ORTModelForSeq2SeqLM
        from transformers import AutoTokenizer

        self.tok = AutoTokenizer.from_pretrained(self.folder)
        self.model = ORTModelForSeq2SeqLM.from_pretrained(self.folder)
        self.extra = {}
        self.old_ids = None  # set for a vocabulary-trimmed model (trim_vocab.py)
        map_path = self.folder / "vocab_map.json"
        if map_path.exists():
            self.old_ids = json.loads(map_path.read_text())
            self.new_id = {o: n for n, o in enumerate(self.old_ids)}
        if self.model.config.model_type == "m2m_100":  # NLLB: language codes pick the direction
            codes = {"cm": "swh_Latn", "en": "eng_Latn"}
            src, tgt = self.direction.split("-")
            self.tok.src_lang = codes[src]
            self.extra["forced_bos_token_id"] = self._to_new(self.tok.convert_tokens_to_ids(codes[tgt]))

    def _to_new(self, old):
        return old if self.old_ids is None else self.new_id[old]

    def _encode(self, text):
        import torch
        ids = self.tok(text)["input_ids"]
        if self.old_ids is not None:
            mapped = []
            for i in ids:
                if i in self.new_id:
                    mapped.append(self.new_id[i])
                    continue
                # A token dropped by trim_vocab.py: spell it out in single characters.
                piece = self.tok.convert_ids_to_tokens(i)
                chars = ([piece[:2]] if piece.startswith("▁") else [piece[0]]) + list(piece[2 if piece.startswith("▁") else 1:])
                for c in chars:
                    cid = self.tok.convert_tokens_to_ids(c)
                    mapped.append(self.new_id.get(cid, self.new_id[self.tok.unk_token_id]))
            ids = mapped
        t = torch.tensor([ids])
        return {"input_ids": t, "attention_mask": torch.ones_like(t)}

    def generate(self, src, k):
        if self.model is None:
            self._load()
        out = self.model.generate(**self._encode(src), num_beams=k,
                                  num_return_sequences=k, max_new_tokens=128, **self.extra)
        if self.old_ids is not None:
            out = [[self.old_ids[i] for i in row] for row in out.tolist()]
        return self.tok.batch_decode(out, skip_special_tokens=True)  # best model score first

    def __call__(self, text):
        """Returns (translation, dictionary hints, whether it came straight from the dictionary)."""
        if self.dic and len(words(text)) <= 3:
            found = self.dic.lookup(text)
            if found:
                note = True
                if self.dic.matched != re.sub(r"^(to|a|an|the) ", "", " ".join(words(text))):
                    note = self.dic.matched  # an inflected word: say which form was looked up
                return " / ".join(found), {}, note
        candidates = self.generate(text, self.n)
        hints = self.dic.word_hints(text) if self.dic else {}
        best = candidates[0]
        if hints:
            coverage = [sum(uses(c, opts) for opts in hints.values()) for c in candidates]
            best = candidates[max(range(len(candidates)), key=lambda i: (coverage[i], -i))]
            if self.nouns:
                best = with_stand_ins(text, best, self.direction, self.nouns,
                                      lambda src: self.generate(src, 4)[0])
        return best, hints, False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("model", help="model folder, e.g. en-cm-onnx")
    ap.add_argument("text", nargs="+")
    ap.add_argument("--direction", choices=["cm-en", "en-cm"],
                    help="defaults to the folder name (cm-en... or en-cm...); required for the "
                         "two-way NLLB model")
    ap.add_argument("--candidates", type=int, default=8)
    ap.add_argument("--no-dictionary", action="store_true")
    args = ap.parse_args()

    translator = Translator(args.model, args.direction, not args.no_dictionary, args.candidates)
    best, hints, from_dictionary = translator(" ".join(args.text))
    print(best)
    if from_dictionary is True:
        print("(from the dictionary)")
    elif from_dictionary:
        print(f"(from the dictionary, as \"{from_dictionary}\"; the form may differ)")
    for w, opts in hints.items():
        print(f"  {w}: {' / '.join(opts[:4])}")


if __name__ == "__main__":
    sys.exit(main())
