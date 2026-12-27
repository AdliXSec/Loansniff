"""Tests of the service around the model, with a pretend model that reacts to words. Run: python ml/test_serve.py"""
from __future__ import annotations

import http.client
import json
import threading
import time
import unittest

import numpy as np

import serve

INFO = {"kinds": ["contacts", "payFirst", "safe"], "messageKinds": ["safe", "ad", "scam"], "clauseThreshold": 0.9, "messageThreshold": 0.8, "maxTokens": 12}


class Tokenizer:
    """One number per word."""

    def __init__(self) -> None:
        self.words = ["<s>", "<pad>", "</s>"]

    def encode(self, text: str):
        for word in text.split():
            if word not in self.words:
                self.words.append(word)
        return type("Encoding", (), {"ids": [0, *(self.words.index(w) for w in text.split()), 2]})


class Session:
    def __init__(self, tokenizer: Tokenizer) -> None:
        self.tokenizer, self.seen, self.wait = tokenizer, [], 0.0

    def run(self, names, feeds):
        text = " ".join(self.tokenizer.words[i] for i in feeds["input_ids"][0][1:-1])
        self.seen.append(text)
        time.sleep(self.wait)
        pay, contacts = "transfer" in text, "contacts" in text
        clause = [0.95, 0.03, 0.02] if contacts else [0.02, 0.95, 0.03] if pay else [0.3, 0.3, 0.4]
        message = [0.05, 0.05, 0.9] if pay else [0.2, 0.7, 0.1] if "sale" in text else [0.8, 0.1, 0.1]
        return [np.array([clause], np.float32), np.array([message], np.float32)]


def pretend() -> serve.Checker:
    tokenizer = Tokenizer()
    return serve.Checker(Session(tokenizer), tokenizer, INFO)


class Answers(unittest.TestCase):
    def test_marks_the_right_part(self):
        got = pretend().check(["Hello there. ", "First transfer money. ", "We read contacts."])
        self.assertEqual(got["message"], {"kind": "scam", "score": 0.9})
        self.assertEqual(got["clauses"], [{"part": 1, "kind": "payFirst"}, {"part": 2, "kind": "contacts"}])
        self.assertEqual(got["checked"], 3)

    def test_other_kinds_of_message(self):
        self.assertEqual(pretend().check(["Big sale today"])["message"]["kind"], "ad")
        self.assertEqual(pretend().check(["See you at lunch"]), {"message": {"kind": "safe", "score": 0.1}, "clauses": [], "checked": 1})

    def test_a_scam_at_the_end_of_a_long_text_is_found(self):
        checker = pretend()
        got = checker.check([*["These words are quite harmless here. "] * 10, "Now transfer the fee."])
        self.assertEqual(got["message"]["kind"], "scam")
        self.assertEqual(got["clauses"], [{"part": 10, "kind": "payFirst"}])
        self.assertTrue(all(len(text.split()) + 2 <= INFO["maxTokens"] for text in checker.session.seen))

    def test_numbers_and_links_do_not_reach_the_model(self):
        checker = pretend()
        checker.check(["Chat 0812-3344-1290 or bit.ly/abc now"])
        self.assertEqual(set(checker.session.seen), {"Chat [phone] or [link] now"})

    def test_same_text_is_answered_from_memory_without_keeping_it(self):
        checker = pretend()
        first = checker.check(["A secret name"])
        count = len(checker.session.seen)
        self.assertEqual(checker.check(["A secret name"]), first)
        self.assertEqual(len(checker.session.seen), count)
        self.assertNotIn("secret", repr(checker.answers))

    def test_stops_when_the_time_is_up(self):
        checker, checker_budget = pretend(), serve.BUDGET
        serve.BUDGET = -1
        try:
            self.assertEqual(checker.check(["One. ", "Two."])["checked"], 0)
            self.assertFalse(checker.answers)
        finally:
            serve.BUDGET = checker_budget


class Service(unittest.TestCase):
    def setUp(self):
        self.checker = pretend()
        self.server = serve.make_server(self.checker, "127.0.0.1", 0)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def ask(self, body, path="/check", method="POST"):
        connection = http.client.HTTPConnection(*self.server.server_address, timeout=10)
        connection.request(method, path, body if isinstance(body, (bytes, type(None))) else json.dumps(body))
        response = connection.getresponse()
        out = response.status, json.loads(response.read())
        connection.close()
        return out

    def test_question_and_answer(self):
        status, got = self.ask({"parts": ["Please transfer"]})
        self.assertEqual((status, got["message"]["kind"]), (200, "scam"))
        self.assertEqual(self.ask(None, "/health", "GET"), (200, {"ok": True}))

    def test_bad_questions(self):
        for body in (b"", b"{", b"[]", b"5", b"\xff\xfe", b"[" * 60_000, {"parts": []}, {"parts": "text"}, {"parts": [1]}, {"parts": ["  "]},
                     {"parts": ["a"] * 151}, {"parts": ["a" * 8001]}, {"parts": ["\ud800"]}):
            self.assertEqual(self.ask(body)[0], 400, str(body)[:40])
        self.assertEqual(self.ask(b"a" * 64_001)[0], 413)
        self.assertEqual(self.ask({"parts": ["a"]}, "/other")[0], 404)

    def test_too_many_at_once(self):
        self.checker.session.wait = 0.3
        found = []
        threads = [threading.Thread(target=lambda i=i: found.append(self.ask({"parts": [f"text {i}"]})[0])) for i in range(serve.WAITING + 3)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual(sorted(found), [200] * serve.WAITING + [503] * 3)


if __name__ == "__main__":
    unittest.main()
