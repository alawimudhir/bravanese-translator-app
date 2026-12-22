#!/usr/bin/env python3
"""Export the public Swahili models that the Chimini models were trained from.

The trained Chimini models are not in git, so the automatic build check uses these in
their place. They have the same shape and tokenizer, so they exercise the same app code;
they just answer in Swahili. Writes <out>/en-cm-onnx and <out>/cm-en-onnx.
"""
import sys
from pathlib import Path

from huggingface_hub import snapshot_download
from optimum.exporters.onnx import main_export
from optimum.onnxruntime import ORTQuantizer
from optimum.onnxruntime.configuration import AutoQuantizationConfig

root = Path(sys.argv[1])
# The revisions with Hugging Face's own safetensors conversion; the original files are old pickles.
BASES = (
    ("en-cm", "Helsinki-NLP/opus-mt-en-swc", "772506f10f226d9d45cb1ac9143de55d4e5acf5d"),
    ("cm-en", "Helsinki-NLP/opus-mt-swc-en", "74c9ee60eb2fc997ab3cf056a9f22028977dec39"),
)
for name, repo, revision in BASES:
    base = snapshot_download(repo, revision=revision, allow_patterns=["*.json", "*.spm", "*.safetensors"])
    out = root / f"{name}-onnx"
    main_export(base, output=str(out), task="text2text-generation-with-past")
    config = AutoQuantizationConfig.avx2(is_static=False, per_channel=False)
    for part in ("encoder_model", "decoder_model_merged"):
        ORTQuantizer.from_pretrained(out, file_name=f"{part}.onnx").quantize(save_dir=out, quantization_config=config)
        (out / f"{part}_quantized.onnx").replace(out / f"{part}.onnx")
