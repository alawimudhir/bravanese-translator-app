#!/usr/bin/env python3
"""Build src/data/course.json from content/seed.json and the bravanese-translator data.

Usage:
    python3 content/build_course.py --data ../bravanese-translator

seed.json says which dictionary words go in which lesson, with a short
English gloss written for learners. This script:
  1. checks every word against lexicon.json (and records its page),
  2. picks short, clean example sentences from parallel_sentences.jsonl
     that use the lesson's words (plus any pinned sentences),
  3. applies content/review.csv, where a person can mark sentences "drop",
  4. writes src/data/course.json for the app and refreshes review.csv.

All Chimini text comes from the dictionary; nothing is invented here.
"""
import argparse
import csv
import json
import os
import re
import sys
import unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
MAX_SENTENCES = 6
MAX_WORDS = 6
MAX_EN_WORDS = 10
BAD = re.compile(r"[\ue000-\uf8ff\[\]()=]|\bOr:|\bCf\.|\bcf\.|\blit\.|’$|^‘")


def ascii_fold(s):
    s = s.replace("’", "'").replace("ð", "dh").replace("Ð", "Dh").replace("β", "b")
    s = unicodedata.normalize("NFKD", s)
    return "".join(c for c in s if not unicodedata.combining(c))


def tokens(s):
    return re.findall(r"[a-z']+", ascii_fold(s).lower())


def clean_english(s):
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"’\s*\.{3}$", "", s).rstrip("’;,").strip()
    return s


def load(args):
    with open(os.path.join(args.data, "lexicon.json"), encoding="utf-8") as f:
        lexicon = json.load(f)
    sentences = []
    with open(os.path.join(args.data, "parallel_sentences.jsonl"), encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                sentences.append(json.loads(line))
    return lexicon, sentences


def load_review(path):
    decisions = {}
    if os.path.exists(path):
        with open(path, encoding="utf-8", newline="") as f:
            for row in csv.DictReader(f):
                decisions[(row["lesson"], row["chimini"])] = row
    return decisions


def respell(text, rules):
    """Put back the w that the 2016 extraction dropped (maana -> mwaana)."""
    def fix(m):
        word = m.group(0)
        folded = ascii_fold(word).lower()
        for old, new in rules.items():
            if folded.startswith(old):
                return word[:1] + "w" + word[1:]
        return word
    return re.sub(r"[^\W\d_]+", fix, text) if rules else text


def usable(s):
    if s.get("register"):
        return False
    cm, en = s["bravanese_original"], s["english"]
    if BAD.search(cm) or BAD.search(en):
        return False
    if not re.match(r"[A-Za-z‘'\"]", en.strip()) or re.search(r"[:*]\s*$|\*", en):
        return False
    if not (2 <= len(cm.split()) <= MAX_WORDS) or len(en.split()) > MAX_EN_WORDS:
        return False
    if "  " in cm.strip() or re.search(r"\b\w \w\b", cm) and len(re.findall(r"\b\w\b", cm)) > 1:
        return False  # split-word extraction artifacts like "C i’ufunzile"
    return True


STOP = {"a", "an", "the", "to", "of", "my", "and", "or", "is", "be", "on", "you", "reply"}


def keywords(word):
    if word.get("kw"):
        return [k.lower() for k in word["kw"]]
    en = re.sub(r"\(.*?\)", " ", word["en"].lower())
    return [t for t in re.findall(r"[a-z]+", en) if t not in STOP]


def english_fits(word, en):
    low = " " + re.sub(r"[^a-z ]", " ", en.lower()) + " "
    return any(re.search(r"\b" + re.escape(k), low) for k in keywords(word))


def token_known(tok, words):
    for w in words:
        for f in (w["ascii"], w.get("plAscii")):
            if f and " " not in f and tok == f:
                return True
        if " " in w["ascii"] and tok in w["ascii"].split():
            return True
    return False


def word_matches(word, toks):
    forms = {ascii_fold(word["cm"]).lower()}
    if word.get("pl"):
        forms.add(ascii_fold(word["pl"]).lower())
    for t in toks:
        for f in forms:
            if " " in f:
                continue
            if t == f or (len(f) >= 5 and t.startswith(f)):
                return True
    joined = " ".join(toks)
    return any(" " in f and f in joined for f in forms)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True, help="path to the bravanese-translator folder")
    ap.add_argument("--check", help="text of the 2019 dictionary (pdftotext -layout); every word and sentence must appear in it")
    args = ap.parse_args()

    lexicon, sentences = load(args)
    by_hw = {}
    for e in lexicon:
        by_hw.setdefault(e["headword_original"], e)

    with open(os.path.join(HERE, "seed.json"), encoding="utf-8") as f:
        seed = json.load(f)
    rules = {k: v for k, v in seed.pop("respell", {}).items() if not k.startswith("_")}
    for s in sentences:
        s["bravanese_original"] = respell(s["bravanese_original"], rules)
    review_path = os.path.join(HERE, "review.csv")
    decisions = load_review(review_path)
    review_rows = []
    problems = []

    taught = []  # words from this and earlier lessons
    used_sentences = set()  # a sentence appears in one lesson only
    for unit in seed["units"]:
        for lesson in unit["lessons"]:
            for w in lesson["words"]:
                e = by_hw.get(w["hw"])
                if not e:
                    problems.append(f"{lesson['id']}: headword not in lexicon: {w['hw']}")
                    continue
                w["page"] = w.pop("page2019", None) or e.get("page")
                w["ascii"] = ascii_fold(w["cm"]).lower()
                if w.get("pl"):
                    w["plAscii"] = ascii_fold(w["pl"]).lower()
                del w["hw"]

            taught.extend(lesson["words"])
            pinned = lesson.pop("pin", [])
            chosen, seen = [], set(used_sentences)
            for text in pinned:
                hit = next((s for s in sentences if s["bravanese_original"].strip() == text), None)
                if not hit:
                    problems.append(f"{lesson['id']}: pinned sentence not found: {text}")
                    continue
                unknown = [t for t in tokens(text) if not token_known(t, taught)]
                if unknown:
                    problems.append(f"{lesson['id']}: pinned sentence uses untaught words {unknown}: {text}")
                    continue
                chosen.append((hit, "pinned"))
                seen.add(text)
            candidates = []
            for s in sentences:
                text = s["bravanese_original"].strip()
                if text in seen or not usable(s):
                    continue
                if " ".join(tokens(text)) in {w["ascii"] for w in lesson["words"]}:
                    continue  # the bare word itself, already taught as vocabulary
                toks = tokens(text)
                if "-" in text or not all(token_known(t, taught) for t in toks):
                    continue  # only sentences made entirely of words the learner has met
                if any(word_matches(w, toks) and english_fits(w, s["english"]) for w in lesson["words"]):
                    candidates.append(s)
                    seen.add(text)
            candidates.sort(key=lambda s: (len(s["bravanese_original"].split()), len(s["english"])))
            for s in candidates:
                if len([c for c in chosen if c[1] == "auto"]) >= MAX_SENTENCES:
                    break
                chosen.append((s, "auto"))

            out = []
            for s, how in chosen:
                cm = re.sub(r"\s+", " ", s["bravanese_original"]).strip()
                en = clean_english(s["english"])
                d = decisions.get((lesson["id"], cm))
                status = (d or {}).get("status", "keep").strip().lower() or "keep"
                if d and d.get("english_fix", "").strip():
                    en = d["english_fix"].strip()
                review_rows.append({"lesson": lesson["id"], "chimini": cm, "english": clean_english(s["english"]),
                                    "page": s.get("page", ""), "picked": how, "status": status,
                                    "english_fix": (d or {}).get("english_fix", "")})
                if status == "drop":
                    continue
                used_sentences.add(s["bravanese_original"].strip())
                out.append({"cm": cm, "en": en, "ascii": " ".join(tokens(cm)), "page": s.get("page")})
            lesson["sentences"] = out

    if args.check:
        def squash(s):
            return re.sub(r"\s+", " ", ascii_fold(s.replace("/", "").replace("ʰ", "")).lower())
        with open(args.check, encoding="utf-8") as f:
            book = squash(f.read())
        for unit in seed["units"]:
            for lesson in unit["lessons"]:
                for w in lesson["words"]:
                    for form in filter(None, (w["cm"], w.get("pl"))):
                        if not re.search(r"\b" + re.escape(squash(form)) + r"\b", book):
                            problems.append(f"{lesson['id']}: word not in the 2019 dictionary: {form}")
                for s in lesson["sentences"]:
                    if squash(s["cm"]).rstrip(".!?") not in book:
                        problems.append(f"{lesson['id']}: sentence not in the 2019 dictionary: {s['cm']}")

    if problems:
        print("\n".join(problems), file=sys.stderr)
        sys.exit(1)

    os.makedirs(os.path.join(ROOT, "src", "data"), exist_ok=True)
    with open(os.path.join(ROOT, "src", "data", "course.json"), "w", encoding="utf-8") as f:
        json.dump(seed, f, ensure_ascii=False, indent=1)
    with open(review_path, "w", encoding="utf-8", newline="") as f:
        wr = csv.DictWriter(f, fieldnames=["lesson", "chimini", "english", "page", "picked", "status", "english_fix"])
        wr.writeheader()
        wr.writerows(review_rows)
    n_words = sum(len(l["words"]) for u in seed["units"] for l in u["lessons"])
    n_sent = sum(len(l["sentences"]) for u in seed["units"] for l in u["lessons"])
    print(f"Wrote course.json: {len(seed['units'])} units, {n_words} words, {n_sent} sentences")


if __name__ == "__main__":
    main()
