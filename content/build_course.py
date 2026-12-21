#!/usr/bin/env python3
"""Build src/data/course.json from content/seed.json and real dictionary examples.

Usage:
    pdftotext -layout Kisseberth-Chimiini-Lexicon-2019.pdf lexicon-2019.txt
    python3 content/build_course.py --book lexicon-2019.txt

seed.json says which words go in which lesson, with a short learner gloss, the
community spelling where the word list has one, and a unit tip. This script:
  1. checks that every lesson word appears in the 2019 dictionary text and
     records the PDF page it first appears on as a headword,
  2. picks example sentences from src/data/examples.json (the 2019
     dictionary's own example sentences) that use only words the learner has
     been taught by that lesson, and whose English fits the lesson word,
  3. applies content/review.csv, where a person can mark a sentence "drop"
     or correct its English in english_fix,
  4. writes src/data/course.json and refreshes review.csv.

No Chimini is composed here: every word and sentence comes from the sources.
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
BAD_EN = re.compile(r"[=\[\]()*]|\blit\.|\bOr:|\bcf\.|\bCf\.|\?\?|^\W")
BAD_CM = re.compile(r"[\d=\[\]()*…]|\.\.")


def fold(s):
    s = s.replace("ʰ", "").replace("’", "'").replace("ð", "dh").replace("Ð", "dh")
    s = unicodedata.normalize("NFKD", s)
    return "".join(c for c in s if not unicodedata.combining(c)).lower()


def tokens(s):
    return re.findall(r"[a-z]+(?:'[a-z]+)*", fold(s))


def clean(s):
    return re.sub(r"\s+", " ", s).strip().strip("’‘\"").strip()


def forms(word):
    out = set(tokens(word["cm"]))
    if word.get("pl"):
        out |= set(tokens(word["pl"]))
    return out


def own_forms(word):
    """Forms that count as using this lesson word in a sentence (whole word or phrase)."""
    f = {" ".join(tokens(word["cm"]))}
    if word.get("pl"):
        f.add(" ".join(tokens(word["pl"])))
    return f


def english_fits(word, en):
    low = " " + re.sub(r"[^a-z' ]", " ", en.lower()) + " "
    return any(re.search(r"\b" + re.escape(k.lower()), low) for k in word.get("kw") or [word["en"]])


def usable(cm, en):
    if BAD_EN.search(en) or BAD_CM.search(cm):
        return False
    n = len(tokens(cm))
    m = len(en.split())
    return 2 <= n <= 7 and 1 <= m <= 2 * n + 3 and m <= 14


def load_book(path):
    with open(path, encoding="utf-8") as f:
        pages = f.read().replace("\uf048", "ʰ").split("\f")
    return pages


def find_page(word, pages):
    """PDF page where the word is a headword (at the left margin, followed by a gap
    or its plural in brackets). Words that are only inflected forms have no page."""
    target = re.escape(fold(word["cm"])).replace(r"\ ", r"\s+")
    head = re.compile(r"^" + target + r"(?:\s*\([^)]*\))?(?:\s{2,}|\s+(?:n|v|adj|adv|interj|conj|prep|pron)\b)", re.M)
    meaning = [k.lower() for k in (word.get("kw") or re.findall(r"[a-z]+", word["en"].lower()))]
    for i, p in enumerate(pages):
        if i < 24:  # introduction
            continue
        lines = fold(p).replace("-", "").split("\n")
        for j, ln in enumerate(lines):
            if head.search(ln):
                gloss = " ".join(lines[j:j + 2])
                if any(re.search(r"\b" + re.escape(k), gloss) for k in meaning):
                    return i + 1
    return None


def in_book(form, book):
    return re.search(r"\b" + re.escape(fold(form)).replace(r"\ ", r"\s+") + r"\b", book) is not None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--book", required=True, help="pdftotext -layout output of the 2019 Kisseberth lexicon")
    ap.add_argument("--examples", default=os.path.join(ROOT, "src", "data", "examples.json"))
    args = ap.parse_args()

    with open(os.path.join(HERE, "seed.json"), encoding="utf-8") as f:
        seed = json.load(f)
    with open(args.examples, encoding="utf-8") as f:
        examples = [(clean(cm), clean(en)) for cm, en in json.load(f)]
    pages = load_book(args.book)
    book = fold(" ".join(pages).replace("/", " "))

    review_path = os.path.join(HERE, "review.csv")
    decisions = {}
    if os.path.exists(review_path):
        with open(review_path, encoding="utf-8", newline="") as f:
            for row in csv.DictReader(f):
                decisions[(row["lesson"], row["chimini"])] = row

    problems, review_rows = [], []
    taught = set()
    used = set()
    for unit in seed["units"]:
        for lesson in unit["lessons"]:
            for w in lesson["words"]:
                w["page"] = w.get("page") or find_page(w, pages)  # seed may fix a page by hand
                if not in_book(w["cm"], book):
                    problems.append(f"{lesson['id']}: not found in the 2019 dictionary: {w['cm']}")
                w["ascii"] = " ".join(tokens(w["cm"]))
                if w.get("pl"):
                    w["plAscii"] = " ".join(tokens(w["pl"]))
                    if not in_book(w["pl"], book):
                        problems.append(f"{lesson['id']}: plural not found in the 2019 dictionary: {w['pl']}")
                taught |= forms(w)

            picked = []
            for cm, en in examples:
                key = " ".join(tokens(cm))
                if key in used or not usable(cm, en):
                    continue
                toks = tokens(cm)
                if not all(t in taught for t in toks):
                    continue
                if key in {w["ascii"] for w in lesson["words"]}:
                    continue  # the bare word, already taught as vocabulary
                padded = " " + key + " "
                if not any(any(" " + f + " " in padded for f in own_forms(w)) and english_fits(w, en) for w in lesson["words"]):
                    continue
                used.add(key)
                picked.append((cm, en))
            picked.sort(key=lambda p: (len(tokens(p[0])), len(p[1])))

            out, english_seen = [], set()
            for cm, en in picked[:MAX_SENTENCES]:
                d = decisions.get((lesson["id"], cm), {})
                status = (d.get("status") or "keep").strip().lower()
                fix = (d.get("english_fix") or "").strip()
                review_rows.append({"lesson": lesson["id"], "chimini": cm, "english": en, "status": status, "english_fix": fix})
                # Two sentences with the same English would make "build the sentence" ambiguous.
                english_key = re.sub(r"[^a-z ]", "", (fix or en).lower()).strip()
                if status != "drop" and english_key not in english_seen:
                    english_seen.add(english_key)
                    out.append({"cm": cm, "en": fix or en, "ascii": " ".join(tokens(cm))})
            lesson["sentences"] = out

    if problems:
        print("\n".join(problems), file=sys.stderr)
        sys.exit(1)

    with open(os.path.join(ROOT, "src", "data", "course.json"), "w", encoding="utf-8") as f:
        json.dump(seed, f, ensure_ascii=False, indent=1)
    with open(review_path, "w", encoding="utf-8", newline="") as f:
        wr = csv.DictWriter(f, fieldnames=["lesson", "chimini", "english", "status", "english_fix"])
        wr.writeheader()
        wr.writerows(review_rows)
    lessons = [l for u in seed["units"] for l in u["lessons"]]
    print(f"Wrote course.json: {len(seed['units'])} units, {len(lessons)} lessons, "
          f"{sum(len(l['words']) for l in lessons)} words, {sum(len(l['sentences']) for l in lessons)} sentences")


if __name__ == "__main__":
    main()
