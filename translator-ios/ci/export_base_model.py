#!/usr/bin/env python3
"""Export the public Swahili models that the Chimini models were trained from.

The trained Chimini models are not in git, so the automatic build check uses these in
their place. They have the same shape and tokenizer, so they exercise the same app code;
they just answer in Swahili. Writes <out>/en-cm-onnx and <out>/cm-en-onnx.
"""
import sys
from pathlib import Path

from optimum.exporters.onnx import main_export
from optimum.onnxruntime import ORTQuantizer
from optimum.onnxruntime.configuration import AutoQuantizationConfig

root = Path(sys.argv[1])
for name, base in (("en-cm", "Helsinki-NLP/opus-mt-en-swc"), ("cm-en", "Helsinki-NLP/opus-mt-swc-en")):
    out = root / f"{name}-onnx"
    main_export(base, output=str(out), task="text2text-generation-with-past")
    config = AutoQuantizationConfig.avx2(is_static=False, per_channel=False)
    for part in ("encoder_model", "decoder_model_merged"):
        ORTQuantizer.from_pretrained(out, file_name=f"{part}.onnx").quantize(save_dir=out, quantization_config=config)
        (out / f"{part}_quantized.onnx").replace(out / f"{part}.onnx")
