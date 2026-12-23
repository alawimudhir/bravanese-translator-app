#!/usr/bin/env python3
"""Make the speaker review sheet: everyday English sentences with the model's Chimini.

  python review/make_sheet.py [--model models/en-cm-onnx]

A speaker marks each translation Yes/No and writes the right Chimini when it's wrong.
The share of Yes answers is the accuracy that counts (target: 80%), and every row
becomes training data via review/import_sheet.py.
"""
import argparse
import sys
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from translate import Translator  # noqa: E402

FONT, BOLD = Font(name="Arial", size=11), Font(name="Arial", size=11, bold=True)
INPUT = PatternFill("solid", start_color="FFF2CC")
HEAD = PatternFill("solid", start_color="D9E1F2")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default=HERE.parent / "models" / "en-cm-onnx", type=Path)
    ap.add_argument("--sentences", default=HERE / "everyday_en.txt", type=Path)
    ap.add_argument("--out", default=HERE / "speaker_review.xlsx", type=Path)
    args = ap.parse_args()

    translate = Translator(args.model, "en-cm")
    sentences = [s.strip() for s in args.sentences.read_text(encoding="utf-8").splitlines() if s.strip()]

    wb = Workbook()
    ws = wb.active
    ws.title = "Review"
    ws["A1"] = "Chimini translation check"
    ws["A1"].font = Font(name="Arial", size=14, bold=True)
    ws["A2"] = ("For each row: in the yellow column D choose Yes if the Chimini is correct and natural, "
                "or No if not. If No, write the correct Chimini in column E. Row 6 is an example.")
    ws["A3"] = "Score (share of Yes so far):"
    ws["D3"] = '=IFERROR(COUNTIF(D7:D1000,"Yes")/(COUNTIF(D7:D1000,"Yes")+COUNTIF(D7:D1000,"No")),"")'
    ws["D3"].number_format = "0%"
    ws["A2"].alignment = Alignment(wrap_text=True)
    ws.merge_cells("A2:F2")
    ws.row_dimensions[2].height = 32
    for c in ("A2", "A3"):
        ws[c].font = FONT
    ws["D3"].font = BOLD

    headers = ["#", "English", "Model's Chimini", "Correct? (Yes/No)", "Correct Chimini (if No)", "Notes"]
    for col, h in enumerate(headers, 1):
        cell = ws.cell(row=5, column=col, value=h)
        cell.font, cell.fill = BOLD, HEAD
    example = ["e.g.", "Give me water.", "Nipa maayi", "No", "Mpha maayi", "example row, leave as is"]
    for col, v in enumerate(example, 1):
        cell = ws.cell(row=6, column=col, value=v)
        cell.font = Font(name="Arial", size=11, italic=True, color="808080")

    yes_no = DataValidation(type="list", formula1='"Yes,No"', allow_blank=True)
    ws.add_data_validation(yes_no)
    for i, en in enumerate(sentences, 1):
        r = 6 + i
        cm, _, _ = translate(en)
        print(f"{i:3d}. {en} -> {cm}", flush=True)
        for col, v in enumerate([i, en, cm, None, None, None], 1):
            cell = ws.cell(row=r, column=col, value=v)
            cell.font = FONT
            if col in (4, 5, 6):
                cell.fill = INPUT
        yes_no.add(f"D{r}")

    for col, width in zip("ABCDEF", (6, 42, 42, 18, 42, 28)):
        ws.column_dimensions[col].width = width
    ws.freeze_panes = "A6"
    wb.save(args.out)
    print(f"wrote {args.out}")


if __name__ == "__main__":
    main()
