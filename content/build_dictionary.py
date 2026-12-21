#!/usr/bin/env python3
"""Build the translator's data: src/data/dictionary.json and src/data/examples.json.

Usage:
    python3 content/build_dictionary.py --pdf path/to/Kisseberth-Chimiini-Lexicon-2019.pdf

Sources:
  1. content/sources/chimini-dictionary.json: the community word list
     (English -> one or more Chimini words).
  2. Charles Kisseberth, "Contributions to the Description of Chimiini #1:
     Chimiini Lexicon and Chrestomathy" (draft of 12-25-2019, 1,666 pages).
     The PDF is read with pdftotext (poppler-utils), so it isn't stored here.

The lexicon parser is heuristic: it finds headwords at the left margin, takes
the English gloss from the header line, and pairs each example sentence with
the English translation that follows it in curly quotes. Nothing is invented.
"""
import argparse
import json
import os
import re
import subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def read_pdf_lines(pdf):
    text = subprocess.run(["pdftotext", "-layout", pdf, "-"], check=True, capture_output=True, text=True).stdout
    text = text.replace("\uf048", "ʰ")  # the PDF's private-use glyph for aspiration
    lines = []
    for i, page in enumerate(text.split("\f")):
        if i < 4:  # introduction pages
            continue
        for ln in page.split("\n"):
            if re.fullmatch(r"\s*\d{1,4}\s*", ln):  # page numbers
                continue
            lines.append(ln.rstrip())
    return lines


def parse_lexicon(lines):
    POS = r"(?:n|v|adj|adv|interj|conj|prep|pron|num|quant|dem|part|excl|ideo|idiom|phr|expr|loc|cop|aux|particle|interrog)\.?"
    START = re.compile(
        r"^(?P<hw>[^\s‘’\"(].{0,48}?)\s{2,}(?P<rest>(?:" + POS + r"[\s,]|\[|in (?:the )?expression|first|second|third|verbal|associative|possessive|his|her|its|their|my|your|our).*)$"
    )

    LOOSE = re.compile(r"^(?P<hw>[A-Za-z\-=’'ðŕʰ(][^\s/‘’]*(?: [^\s/‘’]+){0,2}?)\s{2,}(?P<rest>\S.*)$")
    ENGLISH = set("to and the of a an go two decided explored thousand years that is in for with he she it they was were be by on as at or but not this from".split())

    entries = []
    cur = None
    for ln in lines:
        m = START.match(ln)
        if m and not ln.startswith(" "):
            hw = m.group("hw").strip()
            # crude guard against wrapped prose that happens to contain double spaces
            if len(hw.split()) <= 5:
                cur = {"hw": hw, "head": m.group("rest").strip(), "body": []}
                entries.append(cur)
                continue
        m = LOOSE.match(ln)
        if m and not m.group("hw").endswith((".", ",", ":")) and not (set(m.group("hw").lower().split()) & ENGLISH) and "/" not in m.group("rest")[:40]:
            cur = {"hw": m.group("hw").strip(), "head": m.group("rest").strip(), "body": []}
            entries.append(cur)
            continue
        if cur is not None:
            cur["body"].append(ln.strip())

    QUOTE = re.compile(r"‘((?:[^’]|’(?=[A-Za-z]))+)’")


    def clean_gloss(head):
        g = re.sub(r"\[[^\]]*\]", "", head)
        g = re.sub(r"\((?:[^()]|\([^()]*\))*\)", "", g)
        g = re.sub(r"^\s*(?:" + POS + r"(?:\s*\d+(?:/\d+)?(?:,\s*\d+)?)?[\s,]*)+", "", g)
        g = re.sub(r"\b(?:n|v|adj|adv)\.\s*\d*(?:/\d+)?", "", g)
        g = re.sub(r"\s+", " ", g).strip(" ;,.")
        g = g.split("/")[0]
        return g.strip(" ;,.")


    def pos_of(head):
        m = re.match(r"\s*(" + POS + r")", head)
        return m.group(1).rstrip(".") if m else ""


    result = []
    for e in entries:
        body = " ".join(e["body"])
        body = re.sub(r"\s+", " ", body)
        # header gloss often wraps onto the next body lines until the first example; take text before "rel." or first quote sentence
        head_full = e["head"]
        first_lines = []
        for b in e["body"]:
            if not b or "‘" in b or "/" in b or b.startswith("rel."):
                break
            first_lines.append(b)
            if len(first_lines) >= 2:
                break
        gloss = clean_gloss(head_full + " " + " ".join(first_lines) if not head_full.endswith(".") or first_lines and first_lines[0][:1].islower() else head_full)
        examples = []
        pos = 0
        full = body
        for m in QUOTE.finditer(full):
            chim = full[pos:m.start()].strip()
            # chimini segment: take the tail after the last sentence-ending ')' or '.' gap
            chim = re.split(r"(?:\)|\]|rel\.|\b(?:n|v)\.\s(?:\d+/\d+\s)?(?:appl|pass|caus|rec|freq|dim|aug|stat|rev)\.?)\s", chim)[-1].strip()
            eng = m.group(1).strip()
            pos = m.end()
            chim = chim.split(";")[-1].replace("/", "").strip(" .,;:")
            chim = re.sub(r"\s+", " ", chim)
            chim = re.sub(r"\[st\.\]", "", chim).strip()
            toks = chim.split()
            hwords = set(re.findall(r"[a-z’']+", (head_full + " " + " ".join(e["body"][:3])).lower()))
            k = 0
            while k < len(toks) - 1 and re.sub(r"[^a-z’']", "", toks[k].lower()) in hwords | {""}:
                k += 1
                if toks[k][:1].isupper():
                    toks = toks[k:]
                    break
            gwords = set(re.findall(r"[a-z’']+", gloss.lower())) - {"a", "i", "na", "ya", "ka", "si"}
            while len(toks) > 1 and re.sub(r"[^a-z’']", "", toks[0].lower()) in gwords:
                toks = toks[1:]
            chim = " ".join(toks)
            if 1 <= len(chim) <= 300 and len(eng) <= 400 and not chim.lower().startswith(("cf", "see", "lit")):
                examples.append({"c": chim, "e": eng})
        result.append({
            "hw": e["hw"],
            "pos": pos_of(head_full),
            "gloss": gloss[:300],
            "ex": examples,
            "raw": (e["hw"] + " " + head_full + " " + body)[:4000],
        })


    return result


def headword_forms(hw):
    """'m-tuumbi (mi-)' -> ('mtuumbi', 'mituumbi'); 'ku-darisa' -> ('kudarisa',)."""
    hw = hw.replace("‑", "-")
    m = re.match(r"^(.*?)\s*\(([^)]*)\)\s*$", hw)
    base, plural = (m.group(1), m.group(2)) if m else (hw, "")
    base = base.split(",")[0].strip()
    forms = [base.replace("-", "").replace("=", "").strip()]
    pm = re.match(r"^([a-zʰ’']*)-$", plural.strip())
    if pm and "-" in base:
        stem = base.split("-", 1)[1]
        forms.append(pm.group(1) + stem)
    return tuple(f for f in forms if f)


def build(pdf):
    word_list = json.load(open(os.path.join(HERE, "sources", "chimini-dictionary.json"), encoding="utf-8"))
    lexicon = parse_lexicon(read_pdf_lines(pdf))

    entries = []
    for item in word_list:
        en = item["english"].strip()
        for cm in item["chimini"]:
            cm = cm.strip()
            if cm and en and cm.lower() != en.lower():
                entries.append({"cm": cm, "en": en, "src": "d"})
    for e in lexicon:
        forms = headword_forms(e["hw"])
        if not forms or not e["gloss"] or len(forms[0]) > 40:
            continue
        gloss = e["gloss"]
        if "(" in gloss and ")" not in gloss.split("(")[-1]:
            gloss = gloss.split("(")[0]
        gloss = re.sub(r"\s+([,;])", r"\1", gloss).strip(" ;,.")
        if not gloss:
            continue
        entry = {"cm": forms[0], "en": gloss, "src": "k"}
        if e["pos"]:
            entry["pos"] = e["pos"]
        if len(forms) > 1:
            entry["pl"] = forms[1]
        entries.append(entry)

    seen = set()
    examples = []
    for e in lexicon:
        for x in e["ex"]:
            key = x["c"].lower()
            english_words = len(re.findall(r"\b(?:the|and|but|this|that|is|considered|phrasing|example|speaker)\b", x["c"]))
            if key in seen or len(x["c"].split()) > 40 or "Or:" in x["c"] or english_words >= 2:
                continue
            seen.add(key)
            examples.append([x["c"], x["e"]])

    out = os.path.join(ROOT, "src", "data")
    with open(os.path.join(out, "dictionary.json"), "w", encoding="utf-8") as f:
        json.dump(entries, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(out, "examples.json"), "w", encoding="utf-8") as f:
        json.dump(examples, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(entries)} dictionary entries, {len(examples)} example sentences")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--pdf", required=True, help="path to the 2019 Kisseberth lexicon PDF")
    build(ap.parse_args().pdf)
