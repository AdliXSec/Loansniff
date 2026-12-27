"""Puts the scripts and the data into one Colab notebook. Run again after changing one of them: python ml/build_notebook.py"""
from __future__ import annotations

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def text_cell(text: str) -> dict:
    return {"cell_type": "markdown", "metadata": {}, "source": text.splitlines(keepends=True)}


def code_cell(text: str) -> dict:
    return {"cell_type": "code", "execution_count": None, "metadata": {}, "outputs": [], "source": text.splitlines(keepends=True)}


def file_cell(name: str) -> dict:
    return code_cell(f"%%writefile {name}\n{(HERE / name).read_text(encoding='utf-8')}")


cells = [
    text_cell("# Train the model of LoanSniff\n\n"
              "One large model with two tasks: judge the whole message (safe, ad or scam) and find the risk in each sentence.\n\n"
              "1. Choose **Runtime > Change runtime type > T4 GPU**. A faster GPU works too.\n"
              "2. Choose **Runtime > Run all**. It takes about an hour and a half.\n"
              "3. Keep this tab open until `loansniff_model.zip` is downloaded."),
    text_cell("## 1. Install the libraries"),
    code_cell("!nvidia-smi -L\n!pip install -q transformers tokenizers wordfreq onnx onnxscript onnxruntime sentencepiece sacremoses"),
    text_cell("## 2. Training data and scripts\n\nThis part only writes files. Real scam messages are downloaded later from Scam Shield (CC BY 4.0). "
              "`check.csv` and `test.csv` are never used for training."),
    code_cell("!mkdir -p data"),
    *[file_cell(f"data/{name}") for name in ("train_id.txt", "train_en.txt", "more_id.txt", "more_en.txt", "patterns_id.txt", "patterns_en.txt", "messages_id.txt", "messages_en.txt", "check.csv", "test.csv")],
    file_cell("make_data.py"),
    file_cell("trim.py"),
    file_cell("clean.py"),
    file_cell("train.py"),
    code_cell("!python make_data.py"),
    text_cell("## 3. Short trial\n\nRuns every step on little data and downloads all models. If something is wrong, the notebook stops here."),
    code_cell("import subprocess, sys\n\n\ndef run(*args):\n"
              "    process = subprocess.Popen([sys.executable, '-u', 'train.py', *args], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)\n"
              "    for line in process.stdout:\n        print(line, end='')\n"
              "    if process.wait():\n        raise RuntimeError('The training stopped. See the message above.')\n\n\nrun('--trial')"),
    text_cell("## 4. The real training\n\nThree rounds of checks on patterns the model has not seen, then the final model on all data, then tests on real messages. "
              "If it was interrupted, run this cell again and it continues."),
    code_cell("run()"),
    text_cell("## 5. Download"),
    code_cell("from google.colab import files\nfiles.download('out/loansniff_model.zip')"),
]
notebook = {"cells": cells, "metadata": {"accelerator": "GPU", "colab": {"gpuType": "T4", "provenance": []}, "kernelspec": {"display_name": "Python 3", "name": "python3"}, "language_info": {"name": "python"}}, "nbformat": 4, "nbformat_minor": 0}
target = HERE / "train.ipynb"
target.write_text(json.dumps(notebook, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print(f"Wrote {target}")
