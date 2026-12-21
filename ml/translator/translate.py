#!/usr/bin/env python3
"""Translate one sentence with an exported model.

  python translate.py models/cm-en-onnx "Mbwa mnumiiló"
"""
import sys
from optimum.onnxruntime import ORTModelForSeq2SeqLM
from transformers import AutoTokenizer
folder, text = sys.argv[1], " ".join(sys.argv[2:])
tok = AutoTokenizer.from_pretrained(folder)
model = ORTModelForSeq2SeqLM.from_pretrained(folder)
out = model.generate(**tok([text], return_tensors="pt"), num_beams=4, max_new_tokens=128)
print(tok.decode(out[0], skip_special_tokens=True))
