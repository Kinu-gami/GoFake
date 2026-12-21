"""Finds personal details: email addresses, phone, card and ID numbers, street addresses."""

from typing import NamedTuple

import regex

_EMAIL = regex.compile(
    r"(?<![\p{L}0-9._%+-])[\p{L}0-9._%+-]++\s?(?:@|\(at\)|\[at\])\s?[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){0,8}"
    r"\s?(?:\.|\(dot\)|\[dot\])\s?[a-z]{2,}",
    regex.I,
)
_SSN = regex.compile(r"(?<![0-9])(?!000|666|9[0-9]{2})[0-9]{3}-(?!00)[0-9]{2}-(?!0000)[0-9]{4}(?![0-9])")
_NUMBER_RUN = regex.compile(
    r"(?<![A-Za-z0-9_.,/:])\+?\(?[0-9](?:[ \t().-]{0,2}[0-9]){8,18}(?![A-Za-z0-9_/:]|[.,][0-9])"
)
_ADDRESS = regex.compile(
    r"\b[0-9]{1,5}[a-z]? (?:[\p{L}'-]{1,40} ){1,3}"
    r"(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|boulevard|blvd|court|ct|nagar|marg)\b(?! (?:day|night)s?\b)",
    regex.I,
)
# Helpline numbers are exactly what we want people to be able to share.
_TOLL_FREE = regex.compile(r"(?:1?(?:800|888|877|866|855|844|833)[0-9]{7}|1800[0-9]{6,7}|0800[0-9]{6,7})")


class Personal(NamedTuple):
    kind: str
    certain: bool


def _luhn(digits: str) -> bool:
    total = 0
    for i, char in enumerate(reversed(digits)):
        n = int(char)
        if i % 2:
            n = n * 2 - 9 if n > 4 else n * 2
        total += n
    return total % 10 == 0


def _looks_like_dates(run: str) -> bool:
    return bool(
        regex.match(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", run)
        or all(regex.fullmatch(r"(?:19|20)[0-9]{2}", part) for part in regex.split(r"[ \t.-]+", run))
    )


def find_personal_information(text: str) -> Personal | None:
    """The first piece of personal information found, if any."""
    if _EMAIL.search(text):
        return Personal("an email address", True)
    if _SSN.search(text):
        return Personal("an ID number", True)
    for match in _NUMBER_RUN.finditer(text):
        run = match[0]
        digits = regex.sub(r"[^0-9]", "", run)
        if len(set(digits)) == 1 or _looks_like_dates(run) or _TOLL_FREE.fullmatch(digits):
            continue
        if len(digits) >= 13 and _luhn(digits):
            return Personal("a card number", True)
        if digits.endswith("000000"):  # a round figure such as "10000000000 years"
            continue
        if 10 <= len(digits) <= 15:
            return Personal("a phone or ID number", True)
    if _ADDRESS.search(text):
        return Personal("a street address", False)
    return None


def mask_personal_information(text: str) -> str:
    """Rejected copies are kept briefly for appeal review, without the personal details."""
    for pattern in (_EMAIL, _SSN, _NUMBER_RUN):
        text = pattern.sub("[removed]", text)
    return text
