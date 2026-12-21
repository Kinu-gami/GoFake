import re

import regex

from ..text import count_characters

# Weighted signals. No single phrase is enough to reject a message; combinations are.
_PHRASES = [
    (re.compile(pattern), weight)
    for pattern, weight in [
        (r"\b(?:buy|order|shop|call|act) now\b", 0.45),
        (r"\b(?:limited time|special|exclusive) (?:offer|deal|discount)\b", 0.45),
        (r"\b\d{1,3} ?% ?(?:off|discount)\b", 0.35),
        (r"\b(?:click|tap) (?:here|(?:the|this|my) link)\b", 0.45),
        (r"\blink in (?:my )?bio\b", 0.5),
        (r"\b(?:promo|coupon|discount|referral|invite) code\b", 0.4),
        (
            r"\b(?:earn|make|win) (?:up to )?[$€£₹]? ?\d[\d,.]{0,15}k? ?"
            r"(?:\$|usd|dollars|rupees|daily|per|a|every)",
            0.6,
        ),
        (r"\bwork from home\b.{0,200}\b(?:earn|income|\$|salary|money)", 0.6),
        (r"\b(?:guaranteed|100%) (?:profit|returns?|income|win)", 0.7),
        (r"\b(?:crypto|bitcoin|forex|trading)\b.{0,200}\b(?:signals?|profits?|invest|double|mentor|returns?)\b", 0.6),
        (r"\b(?:dm|message|contact|text|whatsapp|telegram) (?:me|us)\b.{0,200}\b(?:for|to|on|at)\b", 0.3),
        (r"\b(?:follow|subscribe)\b.{0,200}\b(?:my|our|channel|page|account|back)\b", 0.35),
        (r"\bfree (?:followers|likes|gift ?cards?|robux|v-?bucks|iphone|crypto|money)\b", 0.7),
        (r"\b(?:online casino|betting tips|sports ?betting|sugar daddy|payday loan|instant loan)\b", 0.6),
        (r"\b(?:cheap|buy|order) (?:viagra|cialis|xanax|adderall|followers|essays?)\b", 0.9),
    ]
]
_PHISHING = [
    re.compile(pattern)
    for pattern in [
        r"\b(?:verify|confirm|update|validate) your (?:account|password|identity|wallet|bank|billing|payment)",
        r"\byour (?:account|wallet|card) (?:has been|is|was|will be) "
        r"(?:suspended|locked|limited|blocked|compromised)",
        r"\b(?:seed|recovery) phrase\b",
        r"\b(?:send|share|enter|give) (?:me |us )?your (?:otp|password|pin|cvv|private key|card number)",
        r"\byou(?:'ve| have) (?:won|been selected)\b.{0,200}\b(?:prize|gift|reward|claim|lottery)\b",
    ]
]
_REPEATED_UNIT = re.compile(r"(.{1,4}?)\1{39,}", re.S)


def spam_score(folded: str, original: str, link_count: int) -> float:
    """`folded` must come from fold_for_matching()."""
    score = sum(weight for pattern, weight in _PHRASES if pattern.search(folded))
    if link_count == 2:
        score += 0.3
    elif link_count > 2:
        score += 0.8

    # A long, honest message reuses common words, so only its opening is compared.
    words = regex.findall(r"\p{L}+", folded[:1500])
    if len(words) >= 12:
        unique = len(set(words)) / len(words)
        if unique < 0.2:
            score += 0.8
        elif unique < 0.3:
            score += 0.4
    # One short unit filling the message: "aaaaaaaa…". "hahahaha" is fine when short.
    if _REPEATED_UNIT.search(original):
        score += 0.8

    upper = len(regex.findall(r"\p{Lu}", original))
    cased = upper + len(regex.findall(r"\p{Ll}", original))
    if cased > 40 and upper / cased > 0.8:
        score += 0.15  # shouting is allowed

    emoji = len(regex.findall(r"\p{Extended_Pictographic}", original)) if link_count else 0
    if emoji > 60 and emoji / count_characters(original) < 0.95:
        score += 0.3
    return min(1.0, score)


def phishing_level(folded: str, link_count: int) -> str | None:
    hits = sum(1 for pattern in _PHISHING if pattern.search(folded))
    if hits >= 2 or (hits == 1 and link_count):
        return "clear"
    return "possible" if hits else None
