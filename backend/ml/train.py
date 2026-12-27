"""Trains the model of LoanSniff. It does two things with a text about a loan:

  message   is the whole message safe, an ad, or a scam?
  clause    which risk does one sentence hold, also when harmless sentences stand around it?

It fine-tunes a large multilingual transformer. Small models were tried first: at 2% false alarms the best of
them found 35% of the risks, the large one 80%. So this model runs on a server, not in the browser.

It learns from real scam messages (Scam Shield, CC BY 4.0), from machine translations of them into Indonesian,
and from synthetic sentences and messages about loans. It is tested on real messages it never saw.

Needs a GPU. Run it on Google Colab with the notebook next to this file.
  python train.py --trial   every step on little data, to see that it works
  python train.py           the real training; if it stops halfway, run it again and it continues
"""
from __future__ import annotations

import argparse
import bz2
import csv
import gc
import hashlib
import inspect
import io
import json
import random
import re
import time
import urllib.request
import zipfile
from pathlib import Path
from typing import NamedTuple

import numpy as np
import torch
from huggingface_hub import hf_hub_download
from tokenizers import Tokenizer
from torch import nn
from transformers import AutoModel

from clean import clean
from make_data import MESSAGE_KINDS, SAFE, Row, build, messages, read_labelled
from trim import pieces_to_keep, trim

HERE = Path(__file__).resolve().parent
BASE = "MoritzLaurer/bge-m3-zeroshot-v2.0"  # MIT; trained before on "does this follow from that", which is all about denials
SHIELD = "rasheq/scam-shield-sms"  # CC BY 4.0
TRANSLATOR = "Helsinki-NLP/opus-mt-en-id"  # Apache 2.0
EVERYDAY = "https://downloads.tatoeba.org/exports/per_language/{0}/{0}_sentences.tsv.bz2"  # CC BY 2.0
# Public Indonesian messages without a licence: only used to test, never to train, and not passed on.
REAL_SMS = "https://raw.githubusercontent.com/nadyatyandra/IndonesianSMSSpamDetector/main/dataset/dataset_sms_spam_v1.csv"
REAL_LOANS = "https://raw.githubusercontent.com/ekaputra07/ina-sms-classifier/master/dataset/sms-labeled-all.csv"

SEED, PAD, MAX_TOKENS = 7, 1, 320
PARTS, EPOCHS, BATCH = 3, 3, 16
RATE_BASE, RATE_HEAD = 1.5e-5, 5e-4
SMOOTHING = 0.05  # keeps the scores away from 0 and 1, so that a threshold also works after compression
TOKENS_AT_ONCE = 2048  # a batch is split into pieces of at most this many tokens, to fit into the memory of the GPU
WORDS_ID, WORDS_EN = 30_000, 20_000
CLAUSE_LIMIT, MESSAGE_LIMIT = 0.02, 0.03  # share of harmless sentences and messages that may be marked, in cross-validation

# How many examples of a bundle take part in one epoch; bundles not named here use FROM_PATTERN.
FROM_PATTERN = 4
QUOTA = {"plain": 500, "wrapped": 2200, "document": 1200, "rough sentence": 700, "rough message": 900, "rough translated": 700, "shield scam": 1200, "shield ad": 600, "shield safe": 1200,
         "translated scam": 700, "translated ad": 250, "translated safe": 550}
SURE_SIGNS = ["payFirst", "privateChannel"]
BAD_SIGNS = ["contacts", "shaming", "guaranteed", "rush"]
COSTLY = ["change", "early", "insurance", "dailyPenalty", "autodebit", "deducted", "rollover"]  # bad terms, but no scam

# How people shorten words in text messages.
SHORT = {
    "id": {"yang": "yg", "dengan": "dgn", "untuk": "utk|u/", "hubungi": "hub", "dan": "&", "tidak": "tdk|gak|g", "bisa": "bs", "sudah": "sdh|udh", "anda": "km|anda", "kami": "kmi|km", "saya": "sy",
           "juta": "jt", "ribu": "rb", "bunga": "bga|bunga", "proses": "prses|pros", "cepat": "cpt", "pinjaman": "pinjman|pnjmn", "dana": "dna|dana", "mobil": "mbl", "motor": "mtr", "tanpa": "tnp|tnpa",
           "jaminan": "jmnan", "rekening": "rek|norek", "transfer": "tf|trnsfr", "telepon": "tlp|telp", "nomor": "no|nmr", "bapak": "bpk", "bulan": "bln", "tahun": "thn", "sampai": "s/d|smp", "atau": "/|atw",
           "lewat": "lwt", "karena": "krn", "sebelum": "sblm", "segera": "sgera|sgr", "langsung": "lgsg", "hari": "hr", "terima": "trm", "kasih": "ksh", "dari": "dr", "minat": "mnat", "syarat": "syrt",
           "kartu": "krtu", "kredit": "krdt|kredit", "biaya": "bya|biaya", "sekarang": "skrg", "banyak": "bnyk", "belum": "blm", "besok": "bsk", "kalau": "klo|kl", "pakai": "pke", "uang": "uang|duit"},
    "en": {"you": "u", "your": "ur", "are": "r", "please": "pls|plz", "for": "4", "to": "2|to", "and": "&|n", "today": "2day", "message": "msg", "text": "txt", "account": "acct|a/c", "number": "no.|nr",
           "with": "w/", "without": "w/o", "because": "cuz", "see": "c", "thanks": "thx", "tomorrow": "tmrw", "money": "\u0024\u0024|money", "interest": "int.", "immediately": "asap"},
}
START = time.time()


def say(text: str) -> None:
    print(f"[{(time.time() - START) / 60:5.1f} min] {text}", flush=True)


class Example(NamedTuple):
    text: str
    clause: str | None  # None: not known, this example teaches nothing about it
    message: str | None
    bundle: str
    group: str = ""


# ---------------------------------------------------------------- data


def fetch(url: str, path: Path) -> Path:
    if not path.exists():
        part = path.with_suffix(".part")
        urllib.request.urlretrieve(url, part)
        part.rename(path)
    return path


def everyday(folder: Path) -> list[Example]:
    """Everyday sentences from Tatoeba without a word about money or contact, so surely harmless."""
    out = []
    near = re.compile(r"uang|bayar|pinjam|utang|bank|telepon|nomor|kontak|foto|keluarga|teman|kantor|denda|harga|gaji|kirim|money|pay|paid|loan|debt|owe"
                      r"|phone|call|number|contact|photo|famil|friend|boss|office|fine|fee|price|salary|account|send|hurry|free|offer|contract|guarante", re.IGNORECASE)
    for lang in ("ind", "eng"):
        try:
            path = fetch(EVERYDAY.format(lang), folder / f"{lang}.tsv.bz2")
            texts = sorted({line.split("\t")[2].strip() for line in bz2.open(path, "rt", encoding="utf-8") if line.count("\t") >= 2})
        except (OSError, EOFError) as problem:
            say(f"No everyday sentences for {lang} ({problem}). Continuing without them.")
            continue
        texts = [t for t in texts if 4 <= len(t.split()) <= 25 and not near.search(t)]
        random.Random(SEED).shuffle(texts)
        out += [Example(t, SAFE, "safe", "plain") for t in texts[:2500]]
    return out


def shield(split: str) -> list[dict]:
    path = hf_hub_download(SHIELD, f"{split}.csv", repo_type="dataset")
    with open(path, encoding="utf-8", newline="") as file:
        rows = list(csv.DictReader(file))
    for row in rows:
        row["text"] = clean(row["text"])
        row["label"] = {"spam": "ad"}.get(row["label"], row["label"])
    return [r for r in rows if r["label"] in MESSAGE_KINDS and 10 <= len(r["text"]) <= 2500]


def translate(texts: list[str], device: str) -> list[str]:
    from transformers import AutoModelForSeq2SeqLM, AutoTokenizer

    stand_in = {"[link]": "www.abc.com", "[phone]": "0812 555 01234", "[email]": "info@abc.com", "[number]": "5512"}
    for mask, value in stand_in.items():
        texts = [t.replace(mask, value) for t in texts]
    tokenizer = AutoTokenizer.from_pretrained(TRANSLATOR)
    model = AutoModelForSeq2SeqLM.from_pretrained(TRANSLATOR).to(device).eval()
    order, out = sorted(range(len(texts)), key=lambda i: len(texts[i])), [""] * len(texts)
    for start in range(0, len(order), 48):
        chosen = order[start:start + 48]
        batch = tokenizer([texts[i] for i in chosen], return_tensors="pt", padding=True, truncation=True, max_length=200).to(device)
        with torch.no_grad():
            made = model.generate(**batch, max_new_tokens=220, num_beams=1, do_sample=False)
        for i, text in zip(chosen, tokenizer.batch_decode(made, skip_special_tokens=True)):
            out[i] = clean(text)
    del model
    free()
    return out


def translated(rows: list[dict], amount: dict[str, int], folder: Path, device: str) -> list[Example]:
    """Real messages from Scam Shield in Indonesian, with those about loans and banks first."""
    path = folder / f"translated-{sum(amount.values())}.json"
    if not path.exists():
        rng, chosen = random.Random(SEED), []
        for label, n in amount.items():
            some = [r for r in rows if r["label"] == label and r["origin"] != "written" and r["channel"] != "email" and 25 <= len(r["text"]) <= 450]
            rng.shuffle(some)
            some.sort(key=lambda r: not re.search(r"loan|credit|lend|borrow|debt", r["text"], re.IGNORECASE))
            chosen += some[:n]
        try:
            texts = translate([r["text"] for r in chosen], device)
        except Exception as problem:  # helpful, but the training can do without
            say(f"No translations ({type(problem).__name__}: {problem}). Continuing without them.")
            return []
        path.write_text(json.dumps([[t, r["label"]] for t, r in zip(texts, chosen)], ensure_ascii=False), encoding="utf-8")
    return [Example(t, None, label, f"translated {label}") for t, label in json.loads(path.read_text(encoding="utf-8")) if len(t) >= 10]


def wrap(rows: list[Row], amount: int, rng: random.Random) -> list[Example]:
    """One sentence with one to three harmless ones around it. It keeps its label."""
    calm = {lang: [r for r in rows if r.label == SAFE and r.lang == lang] for lang in ("id", "en")}
    out = []
    for _ in range(amount):
        row = rng.choice(rows)
        others = [r.text for r in rng.sample(calm[row.lang], rng.randint(1, 3))]
        others.insert(rng.randint(0, len(others)), row.text)
        out.append(Example(rng.choice([" ", " ", "\n"]).join(others), row.label, None, "wrapped", row.group))
    return out


def rough(text: str, lang: str, rng: random.Random) -> str:
    """The same text as a hurried text message: short words, missing vowels, few capitals. The masks stay whole."""
    out = []
    for word in re.split(r"(\s+)", text):
        bare = word.strip(".,!?:;()").lower()
        if "[" in word or not bare.isalpha():
            out.append(word)
        elif bare in SHORT[lang] and rng.random() < 0.65:
            out.append(rng.choice(SHORT[lang][bare].split("|")) + (word[-1] if word[-1] in ".,!?:" else ""))
        elif len(bare) > 5 and rng.random() < 0.12:
            out.append(word[:2] + re.sub("[aeiou]", "", word[2:-2]) + word[-2:])
        else:
            out.append(word)
    text = "".join(out)
    if rng.random() < 0.35:
        text = re.sub(r"\s+", " ", re.sub(r"[.,] ", lambda m: rng.choice([m[0], " ", ",", "."]), text))
    case = rng.random()
    if case < 0.65:
        return text.lower()
    return re.sub(r"\[\w+\]", lambda m: m[0].lower(), text.upper()) if case < 0.75 else text


def documents(rows: list[Row], amount: int, rng: random.Random) -> list[Example]:
    """Long texts put together from sentences: loan terms that are only expensive, and offers with signs of a scam."""
    by: dict[tuple[str, str], list[str]] = {}
    for r in rows:
        by.setdefault((r.lang, r.label), []).append(r.text)
    out = []
    for number in range(amount):
        lang, scam = rng.choice(["id", "en"]), number % 2 == 0
        if scam and rng.random() < 0.7:
            kinds = [rng.choice(SURE_SIGNS)] + rng.sample(BAD_SIGNS, rng.randint(1, 3))
        elif scam:
            kinds = ["contacts", "shaming"] + rng.sample(["guaranteed", "rush", "dailyPenalty"], rng.randint(1, 2))
        else:
            kinds = rng.sample(COSTLY, rng.randint(0, 3))
        kinds += [SAFE] * rng.randint(1, 4) if scam else [SAFE] * rng.randint(3, 8)
        rng.shuffle(kinds)
        text = rng.choice([" ", " ", "\n"]).join(rng.choice(by[lang, kind]) for kind in kinds)
        out.append(Example(text, None, "scam" if scam else "safe", "document"))
    return out


# ---------------------------------------------------------------- model


def small_vocabulary(texts: list[str]) -> tuple[Tokenizer, dict, list[int]]:
    """The tokenizer with only the word pieces that Indonesian and English need, and the old ids of those pieces."""
    from wordfreq import top_n_list

    path = hf_hub_download(BASE, "tokenizer.json")
    tokenizer, full = Tokenizer.from_file(path), json.loads(Path(path).read_text(encoding="utf-8"))
    tokenizer.no_padding()
    tokenizer.no_truncation()
    words = {w for lang, n in (("id", WORDS_ID), ("en", WORDS_EN)) for w in top_n_list(lang, n) if re.fullmatch(r"[a-z'-]+", w)}
    more = sorted(words) + sorted(w.capitalize() for w in words) + sorted(w.upper() for w in words)
    keep = pieces_to_keep(full, {i for e in tokenizer.encode_batch(texts + more) for i in e.ids})
    small = trim(full, keep)
    smaller, some = Tokenizer.from_str(json.dumps(small)), texts[::7]
    if [[keep[i] for i in e.ids] for e in smaller.encode_batch(some)] != [e.ids for e in tokenizer.encode_batch(some)]:
        raise ValueError("The smaller vocabulary splits sentences differently.")
    say(f"Vocabulary: {len(full['model']['vocab']):,} -> {len(keep):,} word pieces")
    return smaller, small, keep


def load_base(keep: list[int]) -> nn.Module:
    encoder = AutoModel.from_pretrained(BASE, add_pooling_layer=False).float()
    table = encoder.get_input_embeddings().weight.detach()[torch.tensor(keep)].clone()
    encoder.set_input_embeddings(nn.Embedding.from_pretrained(table, freeze=True))
    encoder.config.vocab_size, encoder.config.pad_token_id = len(keep), PAD
    return encoder


class LoanModel(nn.Module):
    def __init__(self, encoder: nn.Module, clauses: int) -> None:
        super().__init__()
        self.encoder = encoder
        self.drop = nn.Dropout(0.1)
        self.clause = nn.Linear(encoder.config.hidden_size, clauses)
        self.message = nn.Linear(encoder.config.hidden_size, len(MESSAGE_KINDS))

    def forward(self, input_ids: torch.Tensor, attention_mask: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        first = self.drop(self.encoder(input_ids=input_ids, attention_mask=attention_mask).last_hidden_state[:, 0])
        return self.clause(first), self.message(first)


class WithShares(nn.Module):
    """What is exported: the same model, but the scores of each task add up to 1."""

    def __init__(self, model: LoanModel) -> None:
        super().__init__()
        self.model = model

    def forward(self, input_ids: torch.Tensor, attention_mask: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        clause, message = self.model(input_ids, attention_mask)
        return torch.softmax(clause, dim=-1), torch.softmax(message, dim=-1)


def free() -> None:
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()


def batch_of(ids: list[list[int]]) -> tuple[torch.Tensor, torch.Tensor]:
    longest = max(map(len, ids))
    padded = torch.tensor([row + [PAD] * (longest - len(row)) for row in ids])
    mask = torch.tensor([[1] * len(row) + [0] * (longest - len(row)) for row in ids])
    return padded, mask


def pieces(rows: list[int], ids: list[list[int]], budget: int) -> list[list[int]]:
    """Splits rows into groups of similar length that hold at most `budget` tokens each."""
    out: list[list[int]] = []
    for i in sorted(rows, key=lambda i: len(ids[i])):
        if out and (len(out[-1]) + 1) * len(ids[i]) <= budget:
            out[-1].append(i)
        else:
            out.append([i])
    return out


def epoch_order(bundles: list[str], rng: random.Random, small: bool) -> list[int]:
    members: dict[str, list[int]] = {}
    for i, bundle in enumerate(bundles):
        members.setdefault(bundle, []).append(i)
    chosen = [i for bundle, rows in members.items() for i in rng.sample(rows, min(len(rows), 2 if small else QUOTA.get(bundle, FROM_PATTERN)))]
    rng.shuffle(chosen)
    return chosen


def fit(keep: list[int], ids: list[list[int]], clause: np.ndarray, message: np.ndarray, bundles: list[str], clauses: int, epochs: int, rate: float, device: str) -> LoanModel:
    rng = random.Random(SEED)
    torch.manual_seed(SEED)
    model = LoanModel(load_base(keep), clauses).to(device).train()
    heads = [*model.clause.parameters(), *model.message.parameters()]
    body = [p for p in model.encoder.parameters() if p.requires_grad]
    optimizer = torch.optim.AdamW([{"params": body, "lr": rate}, {"params": heads, "lr": RATE_HEAD}], weight_decay=0.01)
    orders = [epoch_order(bundles, rng, epochs == 1) for _ in range(epochs)]
    steps = sum(-(-len(order) // BATCH) for order in orders)
    warmup = max(1, steps // 10)
    schedule = torch.optim.lr_scheduler.LambdaLR(optimizer, lambda s: min((s + 1) / warmup, max(0.0, (steps - s) / max(1, steps - warmup))))
    scaler = torch.amp.GradScaler("cuda", enabled=device == "cuda")
    for number, order in enumerate(orders):
        total = 0.0
        for start in range(0, len(order), BATCH):
            chosen = order[start:start + BATCH]
            optimizer.zero_grad(set_to_none=True)
            for part in pieces(chosen, ids, TOKENS_AT_ONCE):
                x, mask = batch_of([ids[i] for i in part])
                with torch.autocast(device, dtype=torch.float16, enabled=device == "cuda"):
                    guess = model(x.to(device), mask.to(device))
                loss = 0.0
                for scores, truth in zip(guess, (clause, message)):
                    target = torch.tensor(truth[part], dtype=torch.long, device=device)
                    loss = loss + nn.functional.cross_entropy(scores.float(), target, ignore_index=-1, reduction="sum", label_smoothing=SMOOTHING) / len(chosen)
                scaler.scale(loss).backward()
                total += float(loss.detach())
            scaler.unscale_(optimizer)
            nn.utils.clip_grad_norm_([*body, *heads], 1.0)
            scaler.step(optimizer)
            scaler.update()
            schedule.step()
        say(f"  round {number + 1} of {epochs}: {len(order)} examples, average mistake {total / max(1, len(order) // BATCH):.3f}")
    return model.eval()


@torch.no_grad()
def scores_of(model: LoanModel, ids: list[list[int]], device: str) -> tuple[np.ndarray, np.ndarray]:
    out = [np.zeros((len(ids), head.out_features), np.float32) for head in (model.clause, model.message)]
    for part in pieces(list(range(len(ids))), ids, 4 * TOKENS_AT_ONCE):
        x, mask = batch_of([ids[i] for i in part])
        with torch.autocast(device, dtype=torch.float16, enabled=device == "cuda"):
            guess = model(x.to(device), mask.to(device))
        for table, scores in zip(out, guess):
            table[part] = torch.softmax(scores.float(), -1).cpu().numpy()
    return out[0], out[1]


# ---------------------------------------------------------------- export


def export(model: LoanModel, folder: Path) -> Path:
    from onnxruntime.quantization import QuantType, quantize_dynamic

    folder.mkdir(parents=True, exist_ok=True)
    large, small = folder / "large.onnx", folder / "model.onnx"
    if hasattr(model.encoder, "set_attn_implementation"):
        model.encoder.set_attn_implementation("eager")
    else:
        model.encoder.config._attn_implementation = "eager"
    wrapped = WithShares(model.cpu()).eval()
    example = (torch.tensor([[0, 10, 11, 12, 2], [0, 10, 2, PAD, PAD]]), torch.tensor([[1, 1, 1, 1, 1], [1, 1, 1, 0, 0]]))
    axes = {"input_ids": {0: "batch", 1: "length"}, "attention_mask": {0: "batch", 1: "length"}, "clause": {0: "batch"}, "message": {0: "batch"}}
    old_way = {"dynamo": False} if "dynamo" in inspect.signature(torch.onnx.export).parameters else {}
    with torch.no_grad():
        torch.onnx.export(wrapped, example, str(large), dynamic_axes=axes, do_constant_folding=True, opset_version=17,
                          input_names=["input_ids", "attention_mask"], output_names=["clause", "message"], **old_way)
    quantize_dynamic(str(large), str(small), weight_type=QuantType.QInt8, per_channel=True, reduce_range=True)
    say(f"Exported: {large.stat().st_size / 1e6:.0f} MB, compressed to {small.stat().st_size / 1e6:.0f} MB")
    large.unlink()
    return small


def run_exported(path: Path, ids: list[list[int]]) -> tuple[np.ndarray, np.ndarray]:
    """One text at a time on the processor, as the server does it."""
    import onnxruntime

    session = onnxruntime.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    out = []
    for row in ids:
        x = np.array([row], np.int64)
        out.append([part[0] for part in session.run(None, {"input_ids": x, "attention_mask": np.ones_like(x)})])
    return np.array([a for a, _ in out]), np.array([b for _, b in out])


# ---------------------------------------------------------------- measuring


def folds(groups: list[str], k: int) -> np.ndarray:
    """Splits by group, so that no sentence is checked by a model that saw its pattern or its translation."""
    rng, part = np.random.default_rng(SEED), {}
    for section in sorted({g.split("#")[0] for g in groups}):
        names = rng.permutation(sorted({g for g in groups if g.split("#")[0] == section}))
        start = rng.integers(k)
        part.update({str(name): (start + i) % k for i, name in enumerate(names)})
    return np.array([part[g] for g in groups])


def per_group(groups: list[str]) -> np.ndarray:
    size: dict[str, int] = {}
    for g in groups:
        size[g] = size.get(g, 0) + 1
    return np.array([1 / size[g] for g in groups])


def marks(scores: np.ndarray, calm: list[int], threshold: float) -> np.ndarray:
    """The strongest kind that is not in `calm`, or -1 if it stays below the threshold."""
    risks = scores.copy()
    risks[:, calm] = 0
    return np.where(risks.max(axis=1) >= threshold, risks.argmax(axis=1), -1)


def measure(scores: np.ndarray, labels: np.ndarray, weight: np.ndarray, calm: list[int], threshold: float) -> tuple[float, float]:
    """Share of risky texts marked with the right kind, and share of harmless texts marked at all."""
    marked, harmless = marks(scores, calm, threshold), np.isin(labels, calm)

    def share(hit: np.ndarray, where: np.ndarray) -> float:
        return float((hit * weight)[where].sum() / max(weight[where].sum(), 1e-9))

    return share(marked == labels, ~harmless), share(marked >= 0, harmless)


def pick_threshold(scores: np.ndarray, labels: np.ndarray, weight: np.ndarray, calm: list[int], limit: float) -> float:
    """The lowest threshold, but at least one half, that keeps the share of false alarms within the limit."""
    options = np.append(np.unique(np.delete(scores, calm, axis=1).max(axis=1)[np.isin(labels, calm)]), np.float32(1))
    low, high = 0, len(options) - 1
    while low < high:
        middle = (low + high) // 2
        if measure(scores, labels, weight, calm, np.nextafter(options[middle], np.float32(2)))[1] <= limit:
            high = middle
        else:
            low = middle + 1
    return max(0.5, float(np.nextafter(options[low], np.float32(2))))


def real_messages(folder: Path) -> dict[str, list[tuple[str, str]]]:
    """Real Indonesian messages for the test, as (label, text)."""
    out: dict[str, list[tuple[str, str]]] = {}
    try:
        file = io.StringIO(fetch(REAL_SMS, folder / "real_sms.csv").read_text(encoding="utf-8", errors="replace"))
        out["Real Indonesian SMS"] = [({"0": "safe", "1": "scam", "2": "ad"}[r["label"]], clean(r["Teks"])) for r in csv.DictReader(file) if r["label"] in "012"]
        file = io.StringIO(fetch(REAL_LOANS, folder / "real_loans.csv").read_text(encoding="utf-8", errors="replace"))
        loans = sorted({clean(r["message"]) for r in csv.DictReader(file) if r["type"] == "KTA"})
        out["Real SMS from loan brokers"] = [("scam", t) for t in random.Random(SEED).sample(loans, min(600, len(loans)))]
        file.seek(0)
        reported = sorted({clean(r["message"]) for r in csv.DictReader(file) if r["type"] == "Penipuan" and len(clean(r["message"])) >= 20})
        out["Real SMS that Indonesians reported as a scam"] = [("scam", t) for t in random.Random(SEED).sample(reported, min(1000, len(reported)))]
    except (OSError, KeyError) as problem:
        say(f"Some real messages for the test are missing ({type(problem).__name__}: {problem}).")
    return out


# ---------------------------------------------------------------- all together


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--trial", action="store_true", help="run every step on little data")
    parser.add_argument("--out", type=Path, default=HERE / "out")
    args = parser.parse_args()
    device = "cuda" if torch.cuda.is_available() else "cpu"
    if device == "cpu":
        raise SystemExit("No GPU found. In Colab: Runtime > Change runtime type > T4 GPU, then Run all again.")
    work = args.out / ("work-trial" if args.trial else "work")
    work.mkdir(parents=True, exist_ok=True)

    rows = [r._replace(text=clean(r.text)) for r in build()]
    whole = [r._replace(text=clean(r.text)) for r in messages()]
    plain, train_shield, check_shield = everyday(args.out), shield("train"), shield("val")
    amount = {"scam": 2200, "ad": 600, "safe": 1700}
    if args.trial:
        rows = list({(r.group, r.lang): r for r in rows if r.group.endswith(("#0", "#1", "#2", "#3"))}.values())
        whole = list({(r.group, i % 2): r for i, r in enumerate(whole)}.values())
        plain, amount, check_shield = plain[:20], {"scam": 8, "ad": 4, "safe": 8}, check_shield[:60]
    parts, epochs = (2, 1) if args.trial else (PARTS, EPOCHS)
    extra = [Example(r["text"], None, r["label"], f"shield {r['label']}") for r in train_shield[:: 200 if args.trial else 1]]
    extra += translated(train_shield, amount, work, device) + plain
    say(f"{len(rows)} sentences, {len(whole)} messages about loans, {len(extra)} other texts, of which {sum(e.bundle.startswith('translated') for e in extra)} translated")

    kinds = sorted({r.label for r in rows} - {SAFE}) + [SAFE]
    safe, scam = kinds.index(SAFE), MESSAGE_KINDS.index("scam")
    calm = [i for i in range(len(MESSAGE_KINDS)) if i != scam]
    tokenizer, tokenizer_json, keep = small_vocabulary([r.text for r in rows] + [r.text for r in whole] + [e.text for e in extra])

    def encode(texts: list[str]) -> list[list[int]]:
        return [e.ids[:MAX_TOKENS - 1] + e.ids[-1:] if len(e.ids) > MAX_TOKENS else e.ids for e in tokenizer.encode_batch(texts)]

    def learn(some: list[Row], some_whole: list[Row]) -> LoanModel:
        rng = random.Random(SEED)
        examples = [Example(r.text, r.label, None, f"{r.group} {r.lang}", r.group) for r in some]
        examples += [Example(r.text, r.source if r.source in kinds else None, r.label, f"{r.group} a" if i % 2 else f"{r.group} b", r.group) for i, r in enumerate(some_whole)]
        examples += [Example(rough(r.text, r.lang, rng), r.label, None, "rough sentence", r.group) for r in some]
        examples += [Example(rough(r.text, r.lang, rng), r.source if r.source in kinds else None, r.label, "rough message", r.group) for r in some_whole for _ in range(2)]
        examples += [Example(rough(e.text, "id", rng), None, e.message, "rough translated") for e in extra if e.bundle.startswith("translated")]
        examples += wrap(some, 40 if args.trial else 5000, rng) + documents(some, 40 if args.trial else 5000, rng) + extra
        ids = encode([e.text for e in examples])
        clause = np.array([-1 if e.clause is None else kinds.index(e.clause) for e in examples])
        message = np.array([-1 if e.message is None else MESSAGE_KINDS.index(e.message) for e in examples])
        for rate in (RATE_BASE, RATE_BASE / 2):  # large models sometimes fail to start learning; then try more gently
            model = fit(keep, ids, clause, message, [e.bundle for e in examples], len(kinds), epochs, rate, device)
            known = np.flatnonzero(clause >= 0)[::9]
            right = (scores_of(model, [ids[i] for i in known], device)[0].argmax(1) == clause[known]).mean()
            if args.trial or right > 0.7:
                return model
            say(f"The model did not learn (right for {right:.0%}). Trying again with smaller steps.")
            del model
            free()
        raise SystemExit("The model did not learn. Please send this output.")

    stamp = hashlib.sha1("".join(json.dumps([list(r) for r in rows + whole]) + (HERE / f).read_text(encoding="utf-8") for f in ("train.py", "clean.py")).encode()).hexdigest()[:10]

    # Cross-validation: every sentence and message is checked by a model that never saw its pattern.
    fold = folds([r.group for r in rows], parts)
    fold_whole = folds([r.group for r in whole], parts)
    results: dict[str, list[np.ndarray]] = {}
    tests: dict[str, list[Example]] = {"sentence": [], "wrapped": [], "message": [], "document": [], "shield": []}
    for k in range(parts):
        held = [r for r, f in zip(rows, fold) if f == k]
        held_whole = [r for r, f in zip(whole, fold_whole) if f == k]
        rng = random.Random(SEED + 1 + k)
        sets = {"sentence": [Example(r.text, r.label, None, r.source, f"{r.group}") for r in held],
                "wrapped": wrap(held, 30 if args.trial else 600, rng),
                "message": [Example(r.text, None, r.label, "message", r.group) for r in held_whole],
                "document": documents(held, 30 if args.trial else 400, rng),
                "shield": [Example(r["text"], None, r["label"], "shield") for r in check_shield[k::parts]]}
        path = work / f"fold-{k}-{stamp}.npz"
        if not path.exists():
            model = learn([r for r, f in zip(rows, fold) if f != k], [r for r, f in zip(whole, fold_whole) if f != k])
            scores = {}
            for name, examples in sets.items():
                scores[f"{name} clause"], scores[f"{name} message"] = scores_of(model, encode([e.text for e in examples]), device)
            del model
            free()
            np.savez(work / "part.npz", **scores)
            (work / "part.npz").replace(path)
        saved = np.load(path)
        for name, examples in sets.items():
            tests[name] += examples
            results.setdefault(name, []).append(saved[f"{name} {'clause' if name in ('sentence', 'wrapped') else 'message'}"])
        say(f"Check {k + 1} of {parts}: right kind for {(results['sentence'][-1].argmax(1) == [kinds.index(e.clause) for e in sets['sentence']]).mean():.0%} of unseen sentences, "
            f"{(results['message'][-1].argmax(1) == [MESSAGE_KINDS.index(e.message) for e in sets['message']]).mean():.0%} of unseen loan messages")
    table = {name: np.concatenate(found) for name, found in results.items()}
    truth = {name: np.array([kinds.index(e.clause) if e.clause else MESSAGE_KINDS.index(e.message) for e in tests[name]]) for name in tests}
    weight = {name: per_group([e.group or str(i) for i, e in enumerate(tests[name])]) for name in tests}
    weight = {name: w / w.sum() for name, w in weight.items()}  # every test set counts the same

    def together(names: tuple[str, ...]) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        return tuple(np.concatenate([d[name] for name in names]) for d in (table, truth, weight))

    of_clauses, of_messages = together(("sentence", "wrapped")), together(("message", "document", "shield"))
    clause_at = pick_threshold(*of_clauses, [safe], CLAUSE_LIMIT)
    message_at = pick_threshold(*of_messages, calm, MESSAGE_LIMIT)
    say(f"Thresholds: {clause_at:.4f} for sentences, {message_at:.4f} for messages")

    # The final model learns from everything.
    say("Training the final model on everything")
    weights = work / f"final-{stamp}.pt"
    if weights.exists():
        model = LoanModel(load_base(keep), len(kinds))
        model.load_state_dict(torch.load(weights, map_location="cpu"))
        model.to(device).eval()
    else:
        model = learn(rows, whole)
        torch.save(model.state_dict(), weights)

    report = ["# Training report", "",
              f"- Base model: `{BASE}` (MIT), vocabulary cut to {len(keep):,} word pieces",
              f"- Synthetic data, written with the help of Claude: {len(rows)} sentences with {len(kinds) - 1} risks and harmless ones, {len(whole)} messages about loans",
              f"- Real and other data: {sum(e.bundle.startswith('shield') for e in extra):,} messages from Scam Shield (CC BY 4.0), {sum(e.bundle.startswith('translated') for e in extra):,} of them also "
              f"translated into Indonesian with `{TRANSLATOR}`, {len(plain):,} everyday sentences from Tatoeba (CC BY 2.0)", "",
              "## Risky sentences, cross-validation", "",
              "Every sentence was checked by a model that never saw its pattern or the translation of that pattern. All sentences have the same author, so expect less on the terms of real lenders.", "",
              "| Sentences | Risks found | Harmless marked by mistake |", "| --- | --- | --- |"]
    source = np.array([e.bundle for e in tests["sentence"]])
    lines = [("Alone, " + word, table["sentence"][source == key], truth["sentence"][source == key], weight["sentence"][source == key])
             for key, word in (("hand", "short"), ("more", "short, many denials"), ("pattern", "long"))] + [("Between harmless sentences", table["wrapped"], truth["wrapped"], weight["wrapped"])]
    for name, *data in lines:
        found, alarms = measure(*data, [safe], clause_at)
        report.append(f"| {name} | {found:.0%} | {alarms:.1%} |")
    marked = marks(table["sentence"], [safe], clause_at)
    report += ["", "| Risk | Found |", "| --- | --- |"]
    report += [f"| {name} | {np.average(marked[truth['sentence'] == i] == i, weights=weight['sentence'][truth['sentence'] == i]):.0%} |" for i, name in enumerate(kinds[:-1])]

    report += ["", "## Scam messages", "", "| Messages | Number | Scams found | Others marked by mistake |", "| --- | --- | --- | --- |"]
    for name, title in (("message", "Synthetic loan messages, cross-validation"), ("document", "Synthetic long texts, cross-validation")):
        found, alarms = measure(table[name], truth[name], weight[name], calm, message_at)
        report.append(f"| {title} | {len(truth[name])} | {found:.0%} | {alarms:.1%} |")
    real = {"Real English messages (Scam Shield test)": [(r["label"], r["text"]) for r in shield("test")], **real_messages(args.out)}
    examples_shown, brokers = [], ""
    for name, pairs in real.items():
        if args.trial:
            pairs = pairs[:40]
        risky, scores = scores_of(model, encode([t for _, t in pairs]), device)
        if "brokers" in name:  # not a scam as such: right is any warning, such as "through a private number"
            told = (marks(risky, [safe], clause_at) >= 0) | (marks(scores, calm, message_at) >= 0)
            brokers = f"Real SMS from loan brokers, never used for training: {told.mean():.0%} of {len(pairs)} get a warning, {(marks(risky, [safe], clause_at) == kinds.index('privateChannel')).mean():.0%} the one about a private channel. They are ads, not proven scams."
            continue
        y = np.array([MESSAGE_KINDS.index(label) for label, _ in pairs])
        found, alarms = measure(scores, y, np.ones(len(y)), calm, message_at)
        others = f"{alarms:.1%}" if (y != scam).any() else "no others in this set"
        report.append(f"| {name}, never used for training | {len(y)} | {found:.0%} | {others} |")
        said = marks(scores, calm, message_at) >= 0
        wrong = [i for i in range(len(y)) if said[i] != (y[i] == scam)]
        examples_shown += [f"{name}: {pairs[i][0]} -> {'scam' if said[i] else 'no scam'}: {pairs[i][1][:160]}" for i in random.Random(SEED).sample(wrong, min(8, len(wrong)))]

    report += ["", brokers, "", "The training data of this version was written after reading mistakes of the version before it on other messages from the same source as the last row. Of the messages in these tests, only the few mistakes printed in the training log were read."]

    # Compress, and see whether the answers stay the same.
    some = [r.text for r in rows[:: max(1, len(rows) // 250)]] + [r.text for r in whole[:: max(1, len(whole) // 150)]]
    before = scores_of(model, encode(some), device)
    path = export(model, args.out / "model")
    begin = time.time()
    after = run_exported(path, encode(some))
    speed = (time.time() - begin) / len(some)
    same = [float((marks(a, c, t) == marks(b, c, t)).mean()) for a, b, c, t in zip(before, after, ([safe], calm), (clause_at, message_at))]
    report += ["", "## Compressed model", "", f"- File: {path.stat().st_size / 1e6:.0f} MB", f"- Same answer as before compression: {same[0]:.1%} for sentences, {same[1]:.1%} for messages",
               f"- Speed on the processor of Colab: {speed * 1000:.0f} ms per text"]

    for file, name in (("check.csv", "Check sentences, never used for training"), ("test.csv", "Real sentences, never used for training")):
        checks = read_labelled(file)
        if not checks:
            continue
        shares = run_exported(path, encode([clean(text) for _, text in checks]))[0]
        said = [kinds[i] if i >= 0 else SAFE for i in marks(shares, [safe], clause_at)]
        risky = [got in label.split("+") for (label, _), got in zip(checks, said) if label != SAFE]
        quiet = [got != SAFE for (label, _), got in zip(checks, said) if label == SAFE]
        report += ["", f"## {name}", "", f"- Risks found: {sum(risky)} of {len(risky)}", f"- Harmless marked by mistake: {sum(quiet)} of {len(quiet)}", ""]
        report += [f"- {label} -> {got}: {text}" for (label, text), got in zip(checks, said) if got not in label.split("+")]
    if args.trial:
        say("Trial finished: every step works. The numbers mean nothing yet.")
        return
    print("\n" + "\n".join(report) + "\n\nMistakes on real messages (not part of the report):\n" + "\n".join(f"- {x}" for x in examples_shown))

    sample = some[::12] + ["Don\u2019t worry, caf\u00e9 opens at 08.00 with 10% off! \u5b57", "zzz qqq xxx vvv"]
    shares = run_exported(path, encode(sample))
    samples = [{"text": t, "ids": i, "clause": [round(float(v), 5) for v in a], "message": [round(float(v), 5) for v in b]} for t, i, a, b in zip(sample, encode(sample), *shares)]
    info = {"kinds": kinds, "messageKinds": MESSAGE_KINDS, "clauseThreshold": round(clause_at, 5), "messageThreshold": round(message_at, 5),
            "clauseThresholds": {str(x): round(pick_threshold(*of_clauses, [safe], x), 5) for x in (0.01, 0.02, 0.05, 0.1)},
            "messageThresholds": {str(x): round(pick_threshold(*of_messages, calm, x), 5) for x in (0.01, 0.03, 0.05, 0.1)},
            "maxTokens": MAX_TOKENS, "base": BASE}
    target = args.out / "loansniff_model.zip"
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.write(path, "model/model.onnx")
        archive.writestr("model/tokenizer.json", json.dumps(tokenizer_json, ensure_ascii=False, separators=(",", ":")))
        archive.writestr("model/info.json", json.dumps(info, indent=1) + "\n")
        archive.writestr("tests/model-samples.json", json.dumps(samples, ensure_ascii=False, indent=1) + "\n")
        archive.writestr("ml/REPORT.md", "\n".join(report) + "\n")
    say(f"Saved {target} ({target.stat().st_size / 1e6:.0f} MB)")


if __name__ == "__main__":
    main()
