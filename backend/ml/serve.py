"""Answers questions about one text with the trained model. Only the web server of LoanSniff talks to it.

  POST /check  {"parts": ["First sentence. ", "Second one."]}
       ->      {"message": {"kind": "scam", "score": 0.99}, "clauses": [{"part": 0, "kind": "payFirst"}], "checked": 2}
  GET  /health

The parts put together are the whole text. Texts are never written to a file or a log.

  python serve.py                      start the service
  python serve.py --check samples.json compare the answers on this computer with those of the training
"""
from __future__ import annotations

import hashlib
import json
import os
import sys
import threading
import time
from collections import OrderedDict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np

from clean import clean

FOLDER = Path(os.environ.get("MODEL_DIR", Path(__file__).resolve().parent.parent / "model"))
MAX_BODY, MAX_PARTS, MAX_CHARS = 64_000, 150, 8_000
BUDGET = 25  # seconds for one text; sentences that do not fit in are reported as not checked
WAITING = 6  # more requests than this at the same time are sent away
REMEMBER = 300  # answers kept in memory, under a fingerprint of the text and without the text itself


class Busy(Exception):
    pass


class Checker:
    def __init__(self, session, tokenizer, info: dict) -> None:
        self.session, self.tokenizer = session, tokenizer
        self.kinds, self.message_kinds = info["kinds"], info["messageKinds"]
        self.clause_at, self.message_at, self.longest = info["clauseThreshold"], info["messageThreshold"], info["maxTokens"]
        self.safe, self.scam = self.kinds.index("safe"), self.message_kinds.index("scam")
        self.one_at_a_time, self.places = threading.Lock(), threading.BoundedSemaphore(WAITING)
        self.answers: OrderedDict[bytes, dict] = OrderedDict()

    @classmethod
    def load(cls, folder: Path) -> "Checker":
        import onnxruntime
        from tokenizers import Tokenizer

        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = int(os.environ.get("THREADS", "0"))  # 0: as many as there are cores
        options.enable_cpu_mem_arena = False  # a little slower, but memory is given back after a long text
        session = onnxruntime.InferenceSession(str(folder / "model.onnx"), options, providers=["CPUExecutionProvider"])
        tokenizer = Tokenizer.from_file(str(folder / "tokenizer.json"))
        tokenizer.no_padding()
        tokenizer.no_truncation()
        return cls(session, tokenizer, json.loads((folder / "info.json").read_text(encoding="utf-8")))

    def scores(self, text: str) -> tuple[np.ndarray, np.ndarray]:
        ids = self.tokenizer.encode(text).ids
        if len(ids) > self.longest:
            ids = ids[:self.longest - 1] + ids[-1:]  # as in the training
        x = np.array([ids], np.int64)
        clause, message = self.session.run(["clause", "message"], {"input_ids": x, "attention_mask": np.ones_like(x)})
        return clause[0], message[0]

    def windows(self, parts: list[str]) -> list[str]:
        """The whole text, or if that is too long for the model, pieces that end where a sentence ends."""
        whole = clean("".join(parts))
        if len(self.tokenizer.encode(whole).ids) <= self.longest:
            return [whole]
        out, size = [""], 0
        for part in parts:
            length = len(self.tokenizer.encode(clean(part)).ids)
            if out[-1] and size + length > self.longest:
                out.append("")
                size = 0
            out[-1] += part
            size += length
        return [clean(w) for w in out if w.strip()]

    def answer(self, parts: list[str]) -> dict:
        until = time.monotonic() + BUDGET
        # A text is as suspicious as its most suspicious piece.
        message = max((self.scores(w)[1] for w in self.windows(parts)), key=lambda s: s[self.scam])
        if message[self.scam] >= self.message_at:
            kind = "scam"
        else:
            kind = max((k for k in self.message_kinds if k != "scam"), key=lambda k: message[self.message_kinds.index(k)])
        clauses, checked = [], 0
        for number, part in enumerate(parts):
            if time.monotonic() > until:
                break
            checked += 1
            text = clean(part)
            if not any(c.isalpha() for c in text):
                continue
            risks = self.scores(text)[0].copy()
            risks[self.safe] = 0
            if risks.max() >= self.clause_at:
                clauses.append({"part": number, "kind": self.kinds[int(risks.argmax())]})
        return {"message": {"kind": kind, "score": round(float(message[self.scam]), 4)}, "clauses": clauses, "checked": checked}

    def check(self, parts: list[str]) -> dict:
        key = hashlib.sha256(json.dumps(parts).encode()).digest()
        known = self.answers.get(key)
        if known:
            return known
        if not self.places.acquire(blocking=False):
            raise Busy
        try:
            with self.one_at_a_time:  # the model already uses every core
                result = self.answers.get(key) or self.answer(parts)
                if result["checked"] == len(parts):
                    self.answers[key] = result
                    if len(self.answers) > REMEMBER:
                        self.answers.popitem(last=False)
                return result
        finally:
            self.places.release()


def read_parts(body: bytes) -> list[str] | None:
    """The parts of a well-formed question, or None."""
    try:
        parts = json.loads(body)["parts"]
    except (ValueError, KeyError, TypeError, RecursionError):
        return None
    if not isinstance(parts, list) or not 1 <= len(parts) <= MAX_PARTS or not all(isinstance(p, str) for p in parts):
        return None
    whole = "".join(parts)
    if not whole.strip() or len(whole) > MAX_CHARS or any(0xD800 <= ord(c) < 0xE000 for c in whole):
        return None
    return parts


def make_server(checker: Checker, host: str, port: int) -> ThreadingHTTPServer:
    class Handler(BaseHTTPRequestHandler):
        timeout = 10  # for a sender that stops halfway

        def reply(self, status: int, data: dict) -> None:
            body = json.dumps(data).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self) -> None:
            self.reply(200 if self.path == "/health" else 404, {"ok": self.path == "/health"})

        def do_POST(self) -> None:
            length = self.headers.get("Content-Length", "")
            if self.path != "/check":
                return self.reply(404, {"error": "not found"})
            if not length.isdecimal() or int(length) > MAX_BODY:
                return self.reply(413, {"error": "too long"})
            parts = read_parts(self.rfile.read(int(length)))
            if parts is None:
                return self.reply(400, {"error": "bad request"})
            try:
                return self.reply(200, checker.check(parts))
            except Busy:
                return self.reply(503, {"error": "busy"})

        def log_message(self, *args) -> None:  # nothing about visitors is kept
            pass

    return ThreadingHTTPServer((host, port), Handler)


def compare(checker: Checker, path: Path) -> None:
    samples = json.loads(path.read_text(encoding="utf-8"))
    begin, same, furthest = time.time(), 0, 0.0
    for sample in samples:
        clause, message = checker.scores(sample["text"])
        same += checker.tokenizer.encode(sample["text"]).ids[:checker.longest - 1] == sample["ids"][:checker.longest - 1]
        furthest = max(furthest, float(np.abs(clause - sample["clause"]).max()), float(np.abs(message - sample["message"]).max()))
    print(f"{same} of {len(samples)} texts are split the same way; the largest difference in a score is {furthest:.4f}; "
          f"{(time.time() - begin) / len(samples) * 1000:.0f} ms per text")
    sys.exit(0 if same == len(samples) and furthest < 0.2 else 1)


if __name__ == "__main__":
    ready = Checker.load(FOLDER)
    ready.scores("Halo")
    if sys.argv[1:2] == ["--check"]:
        compare(ready, Path(sys.argv[2]))
    print("The model is ready", flush=True)
    make_server(ready, os.environ.get("HOST", "127.0.0.1"), int(os.environ.get("PORT", "8000"))).serve_forever()
