"""Hides links, e-mail addresses and phone numbers, in training and in use alike.

The model should judge what a message asks for, not remember a number, and personal numbers need not reach it.
"""
from __future__ import annotations

import re

LINK = re.compile(r"https?://\S+|www\.\S+|\b[a-z0-9][a-z0-9.-]*\.(?:com|net|org|id|co|ly|me|xyz|site|info|link|app|top|example|uk|us|ru|cc|online|shop|vip|ga|tk|gl|io)\b(?:/\S*)?", re.IGNORECASE)
EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
PHONE = re.compile(r"(?<![\d.,])(?:\+|\(|0|62)[\d\s().-]{7,}\d")
MASKS = {"<URL>": "[link]", "<PHONE_NUMBER>": "[phone]", "<EMAIL_ADDRESS>": "[email]", "<NUMBER>": "[number]"}


def clean(text: str) -> str:
    for old, new in MASKS.items():
        text = text.replace(old, new)
    text = EMAIL.sub("[email]", text)
    text = LINK.sub("[link]", text)
    text = PHONE.sub(lambda m: "[phone]" if sum(c.isdigit() for c in m[0]) >= 9 else m[0], text)
    return re.sub(r"[ \t]+", " ", text).strip()
