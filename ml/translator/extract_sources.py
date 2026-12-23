#!/usr/bin/env python3
"""Pull extra Chimiini/English pairs out of two published sources (PDFs you own).

  python extract_sources.py --poems Stringing_Coral_Beads.pdf --phrasing Chimwiini_Phonological_Phrasing.pdf

- "Stringing Coral Beads: The Religious Poetry of Brava" (Vianello, Kapteijns, Kassim,
  Brill 2018) prints each poem in Chimiini on one page and its English translation on the
  facing page, verse by verse. Verses are paired by number.
- Kisseberth's "Chimwiini Phonological Phrasing Revisited" gives examples as
  [chi-m-wiini/ words] 'english gloss'. Hyphens, phrase slashes and "=" are removed and
  the transcription's x is written kh, as in the dictionary.

Writes data/sources.tsv (Chimiini, English, kind). Both works are copyrighted, so the
output is git-ignored: keep it on your own machine and train with --extra data/sources.tsv.
Needs pdftotext (poppler).
"""
import argparse
import re
import subprocess
import unicodedata
from pathlib import Path

from prepare_data import clean

HERE = Path(__file__).resolve().parent
VERSE = re.compile(r"^\s{0,6}(\d{1,3})\.\s+(.*)$")


def pdf_text(path):
    return subprocess.run(["pdftotext", "-layout", str(path), "-"], capture_output=True,
                          text=True, check=True).stdout


def fold_chimiini(text):
    """Write the book's scholarly letters the way the dictionary does: ṯ→t, ḻ→l, ḍ→d, ʾ→'."""
    text = unicodedata.normalize("NFD", text)
    text = re.sub("[\u0323\u0331\u0332\u0304]", "", text)  # dots, lines and macrons under/over letters
    text = text.replace("ʾ", "'").replace("ʿ", "'")
    return unicodedata.normalize("NFC", text)


def strip_note_marks(text):
    # footnote numbers glued to a word or to punctuation: "Sheikh.3", "order12"
    return re.sub(r"(?<=[^\W\d]|[.,;:!?'’”\])])\d{1,3}\b", "", text)


def page_verses(page):
    out, cur = {}, None
    for line in page.split("\n")[1:]:  # first line is the running header
        m = VERSE.match(line)
        if m:
            cur = int(m.group(1))
            out[cur] = [m.group(2).strip()]
        elif cur is not None and line.strip():
            if re.match(r"^\s*\d{1,3}\s{2,}\S", line):
                break  # footnotes
            if len(line) - len(line.lstrip()) >= 2:
                out[cur].append(line.strip())
            else:
                cur = None
    return {k: " ".join(v) for k, v in out.items()}


def poems(path):
    pages = pdf_text(path).split("\f")
    pairs = []
    for left, right in zip(pages, pages[1:]):
        header = left.strip().split("\n")[0].lower()
        if "poem" not in header:  # Chimiini pages carry "<poet>, poem N: <title>"
            continue
        a, b = page_verses(left), page_verses(right)
        common = sorted(set(a) & set(b))
        if common and len(common) >= 0.6 * max(len(a), len(b)):
            for k in common:
                if "Abridged as" in a[k] + b[k]:
                    continue  # list of poem titles, not verses
                cm = fold_chimiini(strip_note_marks(a[k])).replace("= =", "").replace("=", "")
                en = strip_note_marks(b[k])
                pairs.append((cm, en, "poem"))
    return pairs


def phrasing(path):
    text = pdf_text(path)
    pairs = []
    for cm, en in re.findall(r"\[([^\]]{3,120})\]\s*['‘]([^'’]{2,150})['’]", text):
        if re.search(r"[*ᾩ()]", cm):
            continue
        cm = re.sub(r"[-=/]", "", cm).replace("x", "kh").replace("B", "b")
        en = en.replace("/", " ")
        pairs.append((cm, en, "phrase" if len(cm.split()) < 3 else "sentence"))
    return pairs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--poems", type=Path)
    ap.add_argument("--phrasing", type=Path)
    args = ap.parse_args()
    rows = (poems(args.poems) if args.poems else []) + (phrasing(args.phrasing) if args.phrasing else [])
    held = {clean(line.split("\t")[0]).lower()
            for name in ("dev", "test") for line in open(HERE / f"data/{name}.tsv", encoding="utf-8")}
    seen, out = set(), []
    for cm, en, kind in rows:
        cm, en = clean(cm), clean(en)
        if cm and en and cm.lower() not in held and (cm, en) not in seen:
            seen.add((cm, en))
            out.append((cm, en, kind))
    with open(HERE / "data/sources.tsv", "w", encoding="utf-8") as f:
        for cm, en, kind in out:
            f.write(f"{cm}\t{en}\t{kind}\n")
    counts = {k: sum(r[2] == k for r in out) for k in ("poem", "sentence", "phrase")}
    print(f"wrote {len(out)} pairs to data/sources.tsv: {counts}")


if __name__ == "__main__":
    main()
