#!/usr/bin/env python3
"""Read the scanned "Chimwiini Lexicon Exemplified" (Kisseberth & Abasheikh 2004) with OCR.

  python extract_lexicon.py Bravanese_Dictionary_Part1.pdf [--skip-pages 30]

The scan has no text layer, so each page is rendered and read with Tesseract (needs
pdftoppm and tesseract). From the text it takes:
- headwords with a real English gloss ("abaari n. [...] a while, a short period of time"),
  skipping derived forms that only carry grammar labels (appl., rec., p/s ...);
- bracketed example sentences with their English ("[majiwe ayo ni malisi] those stones are black").

OCR misreads some accented letters (ó as 6, á as 4, tʰ as t"); the common ones are fixed.
Writes data/lexicon2004.tsv (git-ignored: the book is copyrighted). export.py adds its
words to the shipped dictionary, and train.py / train_nllb.py can use it with --extra.
"""
import argparse
import re
import subprocess
import tempfile
from pathlib import Path

from prepare_data import clean

HERE = Path(__file__).resolve().parent
POS = r"(?:n\.|v\.|adj\.|adv\.|prep\.|conj\.|interj\.|pron\.|n,|v,)"
HEAD = re.compile(rf"^([a-zA-Z'()-]+(?:\s\([^)]*\))?)\s{POS}\s?(.*)$")
LABELS = re.compile(r"^(appl|rec|caus|p/s|pass|stat|freq|dim|aug|loc|neg|rel)\b\.?", re.I)


def ocr(pdf, skip):
    pages = int(re.search(r"Pages:\s+(\d+)", subprocess.run(
        ["pdfinfo", str(pdf)], capture_output=True, text=True).stdout).group(1))
    texts = []
    with tempfile.TemporaryDirectory() as tmp:
        for i in range(skip + 1, pages + 1):
            subprocess.run(["pdftoppm", "-r", "300", "-gray", "-f", str(i), "-l", str(i),
                            str(pdf), f"{tmp}/p"], check=True)
            img = next(Path(tmp).glob("p-*.pgm"))
            texts.append(subprocess.run(["tesseract", str(img), "-", "--psm", "4"],
                                        capture_output=True, text=True).stdout)
            img.unlink()
            print(f"OCR page {i}/{pages}", end="\r", flush=True)
    print()
    return texts


def fix_chimiini(s):
    s = re.sub(r"(?<=[a-zA-Z])6(?=[a-zA-Z ]|$)", "ó", s)
    s = re.sub(r"(?<=[a-zA-Z])4(?=[a-zA-Z ]|$)", "á", s)
    s = re.sub(r"(?<=[tkpc])[\"”°®*]", "ʰ", s)
    return re.sub(r"\s+", " ", s.replace("/", " ")).strip()


def headwords(lines):
    out = []
    for line in lines:
        m = HEAD.match(line.strip())
        if not m:
            continue
        word = re.sub(r"\s\(.*\)", "", m.group(1)).replace("-", "")
        rest = re.sub(r"^(\d+(/\d+)?,?\s*)+", "", m.group(2))
        rest = re.sub(r"\([^)]*\)|\[[^\]]*\]", "", rest).strip()
        gloss = re.split(r"[;\[]", rest)[0].strip(" .,:")
        if (gloss and len(gloss) < 80 and not LABELS.match(gloss) and "/" not in gloss
                and not re.search(r"proper name|^cf\b|^also\b", gloss)):
            out.append((fix_chimiini(word), gloss, "word"))
    return out


ENGLISH_STOP = set("the a an of and to is in that for with you he she it was his her they we i be are "
                   "this not by on at as from my me him them our your their has had have will".split())


def english_word(w):
    from nltk.corpus import wordnet as wn
    w = w.lower().strip(".,!?'’")
    return w in ENGLISH_STOP or bool(wn.synsets(w)) or (w.endswith("s") and bool(wn.synsets(w[:-1])))


def trim_english(en):
    """Drop OCR leftovers glued to the end of a gloss: page numbers and the next headword."""
    words = en.split()
    while len(words) > 2 and (re.search(r"\d|^['’]|-", words[-1]) or not english_word(words[-1])):
        words.pop()
    return " ".join(words)


def looks_english(cm):
    words = re.findall(r"[a-zA-Z]+", cm.lower())
    return sum(w in ENGLISH_STOP for w in words) > 0.25 * max(1, len(words))


def examples(text):
    text = re.sub(r"-\n(?=[a-z])", "", text)
    text = re.sub(r"\s*\n\s*", " ", text).replace("|", "]").replace("}", "]").replace("{", "[")
    out = []
    for m in re.finditer(r"\[([^\[\]]{6,300})\]\s*(?:\[(?:prov|lit|i\.e)[^\]]*\]\s*)?([^\[;]{3,300})", text):
        cm, en = m.group(1), m.group(2)
        if re.match(r"(Sw|Ar|Som|cl|lit|prov|i\.e|cf|contracted|also|used)\b", cm) or "‘" in en:
            continue
        en = re.split(rf"\s(?:phrases:|rel\.|{POS})\s", en)[0]
        en = re.sub(r"\[[^\]]*\]|\([^)]*$", "", en)
        en = re.sub(r"\s\S*-\S*\s*$", "", en.replace("/", " "))  # a derived headword glued on
        en = trim_english(re.sub(r"\s+", " ", en).strip(" .,"))
        if len(cm.split()) >= 2 and len(en.split()) >= 2 and not looks_english(cm):
            out.append((fix_chimiini(cm), en, "sentence"))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("pdf", type=Path)
    ap.add_argument("--skip-pages", type=int, default=30, help="front matter before the entries")
    ap.add_argument("--ocr-dir", type=Path, help="reuse page texts (*.txt, one per page) from an earlier OCR run")
    args = ap.parse_args()
    if args.ocr_dir:
        texts = [p.read_text(encoding="utf-8") for p in sorted(args.ocr_dir.glob("*.txt"))][args.skip_pages:]
    else:
        texts = ocr(args.pdf, args.skip_pages)
    rows = headwords("\n".join(texts).split("\n")) + examples("\n".join(texts))
    held = {clean(line.split("\t")[0]).lower()
            for name in ("dev", "test") for line in open(HERE / f"data/{name}.tsv", encoding="utf-8")}
    seen, out = set(), []
    for cm, en, kind in rows:
        cm, en = clean(cm), clean(en)
        if cm and en and cm.lower() not in held and (cm, en) not in seen:
            seen.add((cm, en))
            out.append((cm, en, kind))
    with open(HERE / "data/lexicon2004.tsv", "w", encoding="utf-8") as f:
        for row in out:
            f.write("\t".join(row) + "\n")
    print(f"wrote {len(out)} rows: {sum(r[2] == 'word' for r in out)} words, "
          f"{sum(r[2] == 'sentence' for r in out)} example sentences")


if __name__ == "__main__":
    main()
