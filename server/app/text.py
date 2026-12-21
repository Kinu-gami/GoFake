"""Text cleaning and matching.

Messages have no length limit, so every pattern here and in moderation/ must take time in
proportion to the text: no unbounded repeats that can be retried from each position.
"""

import hashlib
import unicodedata

import regex

# Control characters, bidi overrides and invisible characters that can disguise text.
# Joiners (200C, 200D) and variation selectors are absent on purpose: Persian, Hindi and emoji need them.
_UNSAFE = regex.compile("[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\xad؜​‎‏‪-‮⁠-⁩﻿\ud800-\udfff]")
_STACKED_MARKS = regex.compile(r"(\p{M})\p{M}{3,}")
_LEET = {"0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "i"}
_LEET_IN_WORD = regex.compile(r"(?<=\p{L}[013457@$!]{0,8})[013457@$!](?=[013457@$!]{0,8}\p{L})")


def count_characters(text: str) -> int:
    """Counts what a person sees as characters, so a family emoji is one."""
    if text.isascii() and "\r" not in text:
        return len(text)
    return sum(1 for _ in regex.finditer(r"\X", text))


def clean_text(text: str) -> str:
    """Cleans text for storage. HTML is not touched: it is stored as typed and escaped on output."""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = _UNSAFE.sub("", text)
    text = _STACKED_MARKS.sub(r"\1", text)  # "zalgo" stacks of combining marks
    text = "\n".join(line.rstrip(" \t") for line in text.split("\n"))
    text = regex.sub(r"\n{4,}", "\n\n\n", text)
    return unicodedata.normalize("NFC", text).strip()


def clean_name(text: str) -> str:
    return regex.sub(r"\s+", " ", clean_text(text))


def fold_for_matching(text: str) -> str:
    """A lower-case, look-alike-folded form used only for matching rules. Never shown or stored."""
    text = unicodedata.normalize("NFKD", text)
    text = regex.sub(r"[\p{M}\p{Cf}]", "", text).lower()
    text = regex.sub("[‘’`]", "'", text)
    text = _LEET_IN_WORD.sub(lambda m: _LEET[m[0]], text)
    text = regex.sub(r"(.)\1{2,}", r"\1\1", text)
    return regex.sub(r"\s+", " ", text)


def content_fingerprint(text: str, gif_id: str | None = None) -> str | None:
    """Same for "Buy now!! 1" and "buy NOW 2", so trivially edited copies still match."""
    letters = regex.sub(r"[^\p{L}]+", "", unicodedata.normalize("NFKD", text).lower())
    # Emoji-only or number-only text has no letters; compare it exactly instead of as "empty".
    basis = letters or text.strip()
    if not basis and not gif_id:
        return None
    return hashlib.sha256(f"{basis}|{gif_id or ''}".encode()).hexdigest()
