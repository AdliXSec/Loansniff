"""Turns the sentence patterns into training sentences and adds the short handwritten ones.

  python ml/make_data.py    writes data/all_sentences.csv to look at, and prints a summary
train.py calls build() itself, so the CSV is only for reading.
"""
from __future__ import annotations

import csv
import random
import re
from collections import Counter
from pathlib import Path
from typing import NamedTuple

DATA = Path(__file__).resolve().parent / "data"
SAFE = "safe"
SEED = 7
PER_RISK, PER_SAFE = 10, 14  # sentences made from one pattern
PER_MESSAGE = 16
MESSAGE_KINDS = ["safe", "ad", "scam"]
FRAMED = 0.5  # share of statements that get an opening or an ending; the same for risky and harmless ones
INNER = re.compile(r"\{([^{}]*)\}")
TOGETHER = {"your": "you"}  # lists that must pick the same position: "you" goes with "your"


class Row(NamedTuple):
    text: str
    label: str
    lang: str
    group: str  # sentences of one group say nearly the same, so they are never split between training and checking
    source: str  # "hand", "more" or "pattern"; for a whole message: the risk it holds, "safe", or "message" if that is not known


def lines(path: Path) -> list[str]:
    return [x.strip() for x in path.read_text(encoding="utf-8").splitlines() if x.strip() and not x.startswith("#")]


def handwritten(lang: str, source: str) -> list[Row]:
    rows, section, number = [], "", 0
    for line in lines(DATA / f"{'train' if source == 'hand' else 'more'}_{lang}.txt"):
        if line.startswith("["):
            section, number = line.strip("[]"), 0
        else:
            rows.append(Row(line, SAFE if section.startswith(SAFE) else section, lang, f"{source} {section}#{number}", source))
            number += 1
    return rows


def read_labelled(name: str) -> list[tuple[str, str]]:
    """(label, sentence) from check.csv or test.csv; a sentence may contain commas."""
    path = DATA / name
    rows = [x.split(",", 1) for x in lines(path) if "," in x] if path.exists() else []
    return [(label.strip(), text.strip().strip('"')) for label, text in rows if label.strip() != "label"]


def read_patterns(lang: str) -> tuple[dict[str, list[str]], dict[str, list[tuple[bool, str]]]]:
    lists, sections, name = {}, {}, ""
    for line in lines(DATA / f"patterns_{lang}.txt"):
        if line[0] == "@":
            key, values = line[1:].split(" = ", 1)
            lists[key] = [v.strip() for v in values.split(" | ")]
        elif line[0] == "[":
            name = line.strip("[]")
            sections[name] = []
        elif line[:2] in ("+ ", "- "):
            sections[name].append((line[0] == "+", line[2:]))
        else:
            raise ValueError(f"patterns_{lang}.txt: a pattern must start with + or -: {line}")
    return lists, sections


def expand(pattern: str, lists: dict[str, list[str]], rng: random.Random) -> str:
    """One sentence. A list picks once per sentence, so the same name always gives the same value."""
    picked: dict[str, int] = {}

    def choose(match: re.Match) -> str:
        inside = match[1]
        if "|" in inside:
            return rng.choice(inside.split("|")).strip()
        key = TOGETHER.get(inside, inside)
        return lists[inside][picked.setdefault(key, rng.randrange(len(lists[inside])))]

    while INNER.search(pattern):
        pattern = INNER.sub(choose, pattern)
    return pattern


def from_patterns(lang: str) -> list[Row]:
    lists, sections = read_patterns(lang)
    rows = []
    for section, patterns in sections.items():
        safe = section.startswith(SAFE)
        for number, (statement, pattern) in enumerate(patterns):
            rng = random.Random(f"{SEED} {lang} {section} {number}")
            made: dict[str, None] = {}
            for _ in range(400):
                if len(made) == (PER_SAFE if safe else PER_RISK):
                    break
                text = pattern
                if statement and rng.random() < FRAMED:
                    if rng.random() < 0.6:
                        text = "{open} " + text
                    else:
                        end = rng.choice(lists["end"])
                        text += end if end[0] == "," else " " + end
                text = expand(text, lists, rng)
                text = re.sub(r"(?<=\? )[a-z]", lambda m: m[0].upper(), text)
                made[text[0].upper() + text[1:] + ("" if text.endswith("?") else ".")] = None
            rows += [Row(text, SAFE if safe else section, lang, f"{section}#{number}", "pattern") for text in made]
    return rows


def messages() -> list[Row]:
    """Whole messages about loans, labelled safe, ad or scam."""
    rows = []
    for lang in ("id", "en"):
        lists, sections, name = {}, {}, ""
        for line in lines(DATA / f"messages_{lang}.txt"):
            if line[0] == "@":
                key, values = line[1:].split(" = ", 1)
                lists[key] = [v.strip() for v in values.split(" | ")]
            elif line[0] == "[":
                name = line.strip("[]")
                sections[name] = []
            else:
                sections[name].append(line)
        for section, patterns in sections.items():
            label, _, risk = section.partition(" ")
            for number, pattern in enumerate(patterns):
                rng = random.Random(f"{SEED} message {lang} {section} {number}")
                made: dict[str, None] = {}
                for _ in range(400):
                    if len(made) == PER_MESSAGE:
                        break
                    text = expand(pattern, lists, rng).replace("\\n", rng.choice(["\n", "\n", " "]))
                    made[text[0].upper() + text[1:]] = None
                rows += [Row(text, label, lang, f"message {lang} {section}#{number}", risk or "message") for text in made]
    return rows


def build() -> list[Row]:
    shapes = [{k: len(v) for k, v in read_patterns(lang)[1].items()} for lang in ("id", "en")]
    if shapes[0] != shapes[1]:
        raise ValueError("patterns_id.txt and patterns_en.txt must have the same sections with the same number of lines.")
    more = [[r.group for r in handwritten(lang, "more")] for lang in ("id", "en")]
    if more[0] != more[1]:
        raise ValueError("more_id.txt and more_en.txt must have the same sections with the same number of lines.")
    rows = [r for lang in ("id", "en") for r in handwritten(lang, "hand") + handwritten(lang, "more") + from_patterns(lang)]
    known = {r.text.lower() for r in rows}
    leaked = [text for name in ("check.csv", "test.csv") for _, text in read_labelled(name) if text.lower() in known]
    if leaked:
        raise ValueError(f"These check sentences are also in the training data: {leaked[:3]}")
    twice = [t for t, n in Counter(r.text.lower() for r in rows).items() if n > 1]
    if twice:
        raise ValueError(f"These sentences occur more than once: {twice[:3]}")
    return rows


def main() -> None:
    rows = build()
    with open(DATA / "all_sentences.csv", "w", encoding="utf-8-sig", newline="") as file:
        writer = csv.writer(file)
        writer.writerow(["label", "language", "source", "pattern", "text"])
        writer.writerows([r.label, r.lang, r.source, r.group, r.text] for r in rows)
    print(f"{len(rows)} sentences, {len({r.group for r in rows if r.source == 'pattern'})} patterns in each language")
    for source in ("hand", "more", "pattern"):
        for name, some in (("risky", [r for r in rows if r.label != SAFE and r.source == source]), ("harmless", [r for r in rows if r.label == SAFE and r.source == source])):
            print(f"  {source:8} {name:9} {len(some):5} sentences, {sum(len(r.text.split()) for r in some) / len(some):.1f} words on average")
    whole = messages()
    print(f"  {len(whole)} whole messages:", dict(Counter(r.label for r in whole)), f"{sum(len(r.text.split()) for r in whole) / len(whole):.0f} words on average")
    print("  per risk:", dict(Counter(r.label for r in rows if r.label != SAFE)))


if __name__ == "__main__":
    main()
