#!/usr/bin/env python3
"""Export a trained model to int8 ONNX for on-device use (iOS / Android).

  python export.py --direction cm-en

Produces models/<direction>-onnx/ with encoder_model.onnx, decoder_model_merged.onnx
(int8-quantized), the SentencePiece files and config. These run with ONNX Runtime
(onnxruntime-react-native in the Expo app, or onnxruntime-objc in a native iOS app).
"""
import argparse
import json
import shutil
from pathlib import Path

from optimum.exporters.onnx import main_export
from optimum.onnxruntime import ORTQuantizer
from optimum.onnxruntime.configuration import AutoQuantizationConfig

HERE = Path(__file__).resolve().parent


def write_dictionary(path):
    """Ship the dictionary's word pairs next to the model, for translate.py's lookups."""
    pairs = []
    # data/lexicon2004.tsv (extract_lexicon.py) is optional and adds the 2004 lexicon's words.
    for name in ("train.tsv", "lexicon2004.tsv"):
        if not (HERE / "data" / name).exists():
            continue
        with open(HERE / "data" / name, encoding="utf-8") as f:
            for line in f:
                cm, en, kind = line.rstrip("\n").split("\t")
                if kind == "word" and [cm, en] not in pairs:
                    pairs.append([cm, en])
    path.write_text(json.dumps(sorted(pairs), ensure_ascii=False), encoding="utf-8")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--direction", choices=["cm-en", "en-cm"], required=True)
    args = ap.parse_args()
    src = HERE / "models" / args.direction
    fp32 = HERE / "models" / f"{args.direction}-onnx-fp32"
    out = HERE / "models" / f"{args.direction}-onnx"

    main_export(str(src), output=str(fp32), task="text2text-generation-with-past")
    qconfig = AutoQuantizationConfig.avx2(is_static=False, per_channel=False)
    out.mkdir(parents=True, exist_ok=True)
    for f in fp32.iterdir():
        if f.suffix != ".onnx":
            shutil.copy(f, out / f.name)
    for name in ("encoder_model", "decoder_model_merged"):
        q = ORTQuantizer.from_pretrained(fp32, file_name=f"{name}.onnx")
        q.quantize(save_dir=out, quantization_config=qconfig)
        (out / f"{name}_quantized.onnx").rename(out / f"{name}.onnx")
    # optimum's loader also looks for the non-merged decoders; point it at the merged one.
    shutil.rmtree(fp32)
    write_dictionary(out / "dictionary.json")
    if (HERE / "data" / "nouns.json").exists():
        shutil.copy(HERE / "data" / "nouns.json", out / "nouns.json")
    total = sum(f.stat().st_size for f in out.iterdir()) / 1e6
    print(f"wrote {out} ({total:.0f} MB)")


if __name__ == "__main__":
    main()
