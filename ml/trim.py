"""Makes a multilingual tokenizer smaller by keeping only the pieces that Indonesian and English need.

The full model knows 250,000 word pieces in about 100 languages, and those are three quarters of its size.
"""
from __future__ import annotations

import copy
import string

SPECIAL = ["<s>", "<pad>", "</s>", "<unk>"]  # ids 0 to 3, before and after


def pieces_to_keep(full: dict, used: set[int]) -> list[int]:
    """Old ids of the pieces that stay, in order. `used` are the ids that occur in our texts."""
    vocab = full["model"]["vocab"]
    if [piece for piece, _ in vocab[:4]] != SPECIAL:
        raise ValueError("This tokenizer does not start with the expected special pieces.")
    # Single characters let the tokenizer spell any word it does not know.
    letters = set(string.ascii_letters + string.digits + string.punctuation + "\u2581\u201c\u201d\u2019\u2013\u00d7")
    single = {i for i, (piece, _) in enumerate(vocab) if piece in letters or (len(piece) == 2 and piece[0] == "\u2581" and piece[1] in letters)}
    mask = {i for i, (piece, _) in enumerate(vocab) if piece == "<mask>"}
    return sorted((set(range(4)) | used | single) - mask)


def trim(full: dict, keep: list[int]) -> dict:
    """The same tokenizer with only the pieces in `keep`; the new id of a piece is its place in `keep`."""
    small = copy.copy(full)
    small["model"] = {**full["model"], "vocab": [full["model"]["vocab"][i] for i in keep]}
    small["added_tokens"] = [t for t in full["added_tokens"] if t["content"] in SPECIAL]
    small["truncation"] = small["padding"] = None
    return small
