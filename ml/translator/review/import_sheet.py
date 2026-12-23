#!/usr/bin/env python3
"""Read a filled-in speaker review sheet: report accuracy and save the pairs for training.

  python review/import_sheet.py speaker_review.xlsx

Writes data/speaker.tsv (Chimini, English, "speaker"): the model's Chimini where the speaker
said Yes, the speaker's Chimini where they said No. Train with --extra data/speaker.tsv.
"""
import sys
from pathlib import Path

from openpyxl import load_workbook

HERE = Path(__file__).resolve().parent


def main():
    ws = load_workbook(sys.argv[1], data_only=True)["Review"]
    yes = no = 0
    rows = []
    for r in ws.iter_rows(min_row=7, values_only=True):
        _, en, cm, ok, fixed = (list(r) + [None] * 5)[:5]
        ok = (ok or "").strip().lower()
        if not en:
            continue
        if ok == "yes" and cm:
            yes += 1
            rows.append((cm, en))
        elif ok == "no":
            no += 1
            if fixed:
                rows.append((str(fixed).strip(), en))
    out = HERE.parent / "data" / "speaker.tsv"
    with open(out, "w", encoding="utf-8") as f:
        for cm, en in rows:
            f.write(f"{cm}\t{en}\tspeaker\n")
    if yes + no:
        print(f"accuracy: {yes}/{yes + no} = {100 * yes / (yes + no):.0f}% correct")
    print(f"wrote {len(rows)} pairs to {out}")


if __name__ == "__main__":
    main()
