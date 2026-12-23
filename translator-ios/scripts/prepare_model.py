#!/usr/bin/env python3
"""Turn the exported models (ml/translator/export.py) into the files the iPhone app loads.

  pip install onnx sentencepiece numpy
  python scripts/prepare_model.py --en-cm path/to/en-cm-onnx --cm-en path/to/cm-en-onnx

For each direction it writes assets/model/<direction>-{encoder,decoder}.onnx and
<direction>-data.json (tokenizer, dictionary and nouns). The trained weights are unchanged:

- The model's vocabulary covers both languages, but the encoder only ever reads one and
  the decoder only ever writes the other, so each keeps just its own rows. That removes
  about a third of the size.
- Picking the best next words and reordering the beams happen inside the decoder graph,
  so the app never has to copy the large score and cache arrays through JavaScript.
"""
import argparse
import json
from pathlib import Path

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper
from sentencepiece import sentencepiece_model_pb2 as sp_pb

OUT = Path(__file__).resolve().parent.parent / "assets" / "model"
EOS, UNK, PAD = 0, 1, 2  # ids in the trimmed vocabularies


def read_pieces(path):
    proto = sp_pb.ModelProto()
    proto.ParseFromString(Path(path).read_bytes())
    return [(p.piece, p.score) for p in proto.pieces if p.type == p.NORMAL]


def trimmed(pieces, vocab):
    """(old ids to keep, [(piece, score)] in the same order after the three special ids)."""
    kept = [(p, s) for p, s in pieces if p in vocab]
    return [vocab["</s>"], vocab["<unk>"], vocab["<pad>"]] + [vocab[p] for p, _ in kept], kept


def slice_vocabulary(graph, size, rows):
    """Keep only `rows` in every weight with one entry per vocabulary item.

    Depending on the exporter's version the output layer either shares the embedding
    table or has a transposed copy of it, so this goes by shape, not by name.
    """
    names = []
    for init in graph.initializer:
        if size in init.dims:
            data = np.take(numpy_helper.to_array(init), rows, axis=list(init.dims).index(size))
            init.CopyFrom(numpy_helper.from_array(data, init.name))
            names.append(init.name)
    for node in graph.node:
        for attr in node.attribute:
            if attr.type == onnx.AttributeProto.GRAPH:
                names += slice_vocabulary(attr.g, size, rows)
    return names


def forget_shapes(graph):
    """Drop the exporter's recorded shapes, which still mention the full vocabulary."""
    del graph.value_info[:]
    for node in graph.node:
        for attr in node.attribute:
            if attr.type == onnx.AttributeProto.GRAPH:
                forget_shapes(attr.g)
                for out in attr.g.output:
                    if out.name == "logits":
                        out.type.tensor_type.shape.dim[2].dim_param = "vocabulary"


def prepare_encoder(src, dst, size, rows):
    model = onnx.load(src)
    if not slice_vocabulary(model.graph, size, rows):
        raise SystemExit(f"{src}: no embedding table found")
    forget_shapes(model.graph)
    onnx.checker.check_model(model)
    onnx.save(model, dst)


def prepare_decoder(src, dst, size, rows):
    model = onnx.load(src)
    g = model.graph
    names = slice_vocabulary(g, size, rows)
    biases = [i for i in g.initializer if i.name in names and list(i.dims) == [1, len(rows)]]
    if len(biases) != 1:
        raise SystemExit(f"{src}: expected one output bias, found {len(biases)}")
    bias = numpy_helper.to_array(biases[0]).copy()
    bias[0, PAD] = -1e9  # the padding token must never be generated
    biases[0].CopyFrom(numpy_helper.from_array(bias, biases[0].name))
    forget_shapes(g)

    # Reorder the cache to follow the beams chosen in the last step.
    gathers = []
    for i in g.input:
        if i.name.startswith("past_key_values.") and ".decoder." in i.name:
            inner = i.name
            i.name = f"{inner}.in"
            gathers.append(helper.make_node("Gather", [i.name, "beam_idx"], [inner], axis=0))
    g.input.append(helper.make_tensor_value_info("beam_idx", TensorProto.INT64, ["batch_size"]))
    g.input.append(helper.make_tensor_value_info("k", TensorProto.INT64, [1]))

    # logits -> log-probabilities of the last position -> the k best tokens per beam.
    g.initializer.append(numpy_helper.from_array(np.array(-1, dtype=np.int64), "last_position"))
    tail = [
        helper.make_node("Gather", ["logits", "last_position"], ["last_logits"], axis=1),
        helper.make_node("LogSoftmax", ["last_logits"], ["log_probs"], axis=-1),
        helper.make_node("TopK", ["log_probs", "k"], ["top_scores", "top_ids"], axis=-1),
    ]
    nodes = gathers + list(g.node) + tail
    del g.node[:]
    g.node.extend(nodes)
    outputs = [o for o in g.output if o.name != "logits"]
    del g.output[:]
    g.output.extend([
        helper.make_tensor_value_info("top_scores", TensorProto.FLOAT, ["batch_size", "k"]),
        helper.make_tensor_value_info("top_ids", TensorProto.INT64, ["batch_size", "k"]),
        *outputs,
    ])
    onnx.checker.check_model(model)
    onnx.save(model, dst)


def prepare(folder, direction):
    vocab = json.loads((folder / "vocab.json").read_text(encoding="utf-8"))
    src_rows, src = trimmed(read_pieces(folder / "source.spm"), vocab)
    tgt_rows, tgt = trimmed(read_pieces(folder / "target.spm"), vocab)
    # Pieces the tokenizer knows but the model does not still take part in splitting a
    # word, and then become <unk>, exactly as in training.
    unknown = [(p, s) for p, s in read_pieces(folder / "source.spm") if p not in vocab]

    def optional(name, default):
        p = folder / name
        return json.loads(p.read_text(encoding="utf-8")) if p.exists() else default

    data = {
        "source": {"pieces": [p for p, _ in src], "scores": [round(s, 5) for _, s in src],
                   "unknown": [[p, round(s, 5)] for p, s in unknown]},
        "target": [p for p, _ in tgt],
        "dictionary": optional("dictionary.json", []),
        "nouns": optional("nouns.json", {"stand_ins": {}, "nouns": {}}),
    }
    OUT.mkdir(parents=True, exist_ok=True)
    prepare_encoder(folder / "encoder_model.onnx", OUT / f"{direction}-encoder.onnx", len(vocab), src_rows)
    prepare_decoder(folder / "decoder_model_merged.onnx", OUT / f"{direction}-decoder.onnx", len(vocab), tgt_rows)
    (OUT / f"{direction}-data.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")),
                                                encoding="utf-8")
    size = sum(f.stat().st_size for f in OUT.glob(f"{direction}*")) / 1e6
    print(f"{direction}: {size:.0f} MB")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--en-cm", type=Path, required=True)
    ap.add_argument("--cm-en", type=Path, required=True)
    args = ap.parse_args()
    prepare(args.en_cm, "en-cm")
    prepare(args.cm_en, "cm-en")


if __name__ == "__main__":
    main()
