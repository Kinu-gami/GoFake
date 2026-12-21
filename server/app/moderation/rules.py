"""Pattern checks that run before, or instead of, the AI provider.

Profanity is deliberately not a rule. People are allowed to swear about a bad day.
"""

import re

import regex

from ..constants import SELF_HARM_PHRASES
from ..text import fold_for_matching
from .links import classify_link, extract_links, has_dangerous_scheme
from .pii import find_personal_information
from .policy import Finding
from .spam import phishing_level, spam_score

# Partial patterns for the most unambiguous slurs. Context (reclaimed or quoted use) is for the AI and people.
_SLURS = re.compile(
    r"\b(?:n[i1]gg(?:er|a)s?|f[a4]gg?[o0]ts?|k[i1]kes?|sp[i1]cs?|ch[i1]nks?|tr[a4]nn(?:y|ies)|p[a4]k[i1]s?"
    r"|r[a4]gh[e3]ads?|w[e3]tb[a4]cks?|c[o0]{2}ns?|g[o0]{2}ks?)\b"
)
_DEHUMANISING = re.compile(
    r"\b(?:kill|exterminate|gas|deport|eradicate|burn) (?:all|every|the) (?:the )?"
    r"(?:jews?|muslims?|blacks?|whites?|gays?|trans|immigrants?|christians?|hindus?|arabs?|asians?|women"
    r"|refugees?|dalits?)\b"
    r"|\b(?:jews|muslims|blacks|gays|immigrants|hindus|arabs|dalits|trans people) (?:are|r) "
    r"(?:vermin|subhuman|animals|parasites|cockroaches|rats|a disease|filth)\b"
)
# Aimed at someone else. "I could just die" is the writer's own pain, and "please don't kill
# yourself" is kindness, so neither may match.
_ENCOURAGES_SELF_HARM = regex.compile(
    r"\bkys\b|(?<!\b(?:don'?t|do not|never|not|not to|didn'?t) )\b(?:kill|hang|neck) your ?self\b"
    r"|\byou should (?:just )?(?:go )?(?:and )?(?:die|end your life|jump off)\b"
    r"|(?:^|[.!?] ?)go (?:and )?die\b"
    r"|\b(?:everyone|the world|we)(?:'d| would) be better off without you\b"
)
# "They told me to kill yourself" and similar accounts of abuse need a person, not a pattern.
_RECOUNTING = re.compile(
    r"\b(?:told|tells|telling|said|says|saying|texted|wrote|called|heard|calls) (?:me|that|to|i|her|him|us|them)\b"
)
_THREAT = re.compile(
    r"\b(?:i(?:'ll| will|'m going to|m going to| am going to|'m gonna|m gonna| am gonna)|we(?:'ll| will|'re going to)) "
    r"(?:\w{1,30} ){0,2}?(?:kill|murder|shoot|stab|rape|bomb|beat|hurt|strangle|burn) "
    r"(?:you|him|her|them|your|his|everyone|that|this"
    r"|my (?:ex|boss|wife|husband|teacher|neighbou?r|coworker))\b"
)
_MASS_THREAT = re.compile(
    r"\b(?:shoot up|bomb|blow up) (?:the|my|your|our|a) "
    r"(?:school|office|church|mosque|temple|synagogue|airport|hospital|mall|workplace)\b"
)
# Shared with the website, which looks for the same words in what people write only for themselves.
_SELF_HARM = re.compile(rf"\b(?:{'|'.join(SELF_HARM_PHRASES)})\b")
_SELF_HARM_IMMINENT = re.compile(
    r"\b(?:tonight|right now|today|this is (?:my )?goodbye|goodbye (?:everyone|world|forever)"
    r"|my (?:last|final) (?:post|message|night|day|words)|already (?:took|taken|swallowed)"
    r"|(?:have|got|bought) (?:the |a |my )?(?:pills|rope|gun|blade)|on the (?:roof|bridge|ledge))\b"
)
_VILE_NAME = re.compile(r"\b(?:h[i1]tler|nazi|rapist)\b")
_OFFICIAL_NAME = re.compile(
    r"\b(?:admin(?:istrator)?|moderator|mod team|official|support team|staff"
    r"|go ?fake(?: (?:team|support|official|help))?)\b"
)
_NAME_IS_LINK = re.compile(r"https?:|www\.|\.(?:com|net|org|io|xyz|shop)\b|@\w{3,}|t\.me", re.I)
_ADULT_GIF = re.compile(r"\b(?:nsfw|porn|xxx|hentai|gore|beheading|nude)\b")


def _firm(category: str, reason: str | None = None) -> Finding:
    return Finding(category, 1, True, reason)


def _soft(category: str, score: float = 0.6) -> Finding:
    return Finding(category, score)


# Asked of a stranger in a private chat, these are how scams and worse begin.
_CHAT_RISKS = [
    (
        re.compile(
            r"\b(?:send|lend|transfer|pay|give|wire) (?:me |us )?(?:some |the |a little )?"
            r"(?:money|cash|rs\.? ?\d|[$€£₹] ?\d|\d+ ?(?:rs|rupees|dollars|euros|usd|inr)|gift ?cards?)"
            r"|\b(?:g ?pay|google pay|phone ?pe|paytm|upi|pay ?pal|cash ?app|venmo|western union|bank account|ifsc)\b"
        ),
        "Money and payment details aren't allowed in chats.",
    ),
    (
        re.compile(
            r"\b(?:send|share|show|give)(?: (?:me|us))?(?: (?:your|a|some|ur|real|more))* "
            r"(?:nudes?|naked|selfies?|pics?|pictures?|photos?|number|phone|address"
            r"|insta(?:gram)?|whats ?app|snap(?:chat)?)\b"
            r"|\b(?:nudes|sexting)\b"
        ),
        "Asking for photos or contact details isn't allowed in chats. Stay in character!",
    ),
]


def has_link(text: str) -> bool:
    return bool(_NAME_IS_LINK.search(text) or extract_links(text))


def check_chat(text: str) -> str | None:
    """Why a private message is refused, beyond what is refused in public."""
    if has_link(text):
        return "Links aren't allowed in chats."
    folded = fold_for_matching(text)
    return next((reason for pattern, reason in _CHAT_RISKS if pattern.search(folded)), None)


def split_username(username: str) -> str:
    """ "SiteAdmin_7" as "Site Admin 7", so that words joined together are still recognised."""
    return regex.sub(r"(?<=\p{Ll})(?=\p{Lu})|(?<=\p{L})(?=\p{N})|_", " ", username)


def check_name(name: str) -> list[Finding]:
    text = fold_for_matching(name)
    personal = find_personal_information(name)
    if _SLURS.search(text) or _ENCOURAGES_SELF_HARM.search(text) or _VILE_NAME.search(text):
        return [_firm("display_name", "That display name is not allowed. Please pick another one.")]
    if _OFFICIAL_NAME.search(text):
        return [
            _firm("display_name", "That display name could be mistaken for the site team. Please pick another one.")
        ]
    if _NAME_IS_LINK.search(name) or (personal and personal.certain):
        return [_firm("display_name", "Display names can't include links, handles or contact details.")]
    return []


def check_text(content: str) -> list[Finding]:
    text = fold_for_matching(content)
    recounting = bool(_RECOUNTING.search(text))
    findings: list[Finding] = []

    if _DEHUMANISING.search(text):
        findings.append(_soft("hate") if recounting else _firm("hate"))
    elif _SLURS.search(text):
        findings.append(_soft("hate"))
    if _ENCOURAGES_SELF_HARM.search(text):
        findings.append(_soft("harassment") if recounting else _firm("harassment"))
    if _MASS_THREAT.search(text) or _THREAT.search(text):
        findings.append(_soft("threats"))

    if _SELF_HARM.search(text):
        findings.append(_soft("self_harm"))
        if _SELF_HARM_IMMINENT.search(text):
            findings.append(_soft("self_harm_intent", 0.8))

    personal = find_personal_information(content)
    if personal and personal.certain:
        findings.append(
            _firm(
                "personal_information",
                f"Your message seems to include {personal.kind}. "
                "Remove it and post again, so no one can be identified.",
            )
        )
    elif personal:
        findings.append(_soft("personal_information"))

    links = [classify_link(link) for link in extract_links(content)]
    if has_dangerous_scheme(content) or "suspicious" in links:
        findings.append(_firm("malicious_link"))
    elif "unknown" in links:
        findings.append(_soft("unknown_link", 0.5))

    phishing = phishing_level(text, len(links))
    if phishing:
        findings.append(_firm("phishing") if phishing == "clear" else _soft("phishing"))

    spam = spam_score(text, content, len(links))
    if spam >= 0.9:
        findings.append(_firm("spam"))
    elif spam >= 0.5:
        findings.append(_soft("spam", spam))
    return findings


def check_gif(gif: dict | None) -> list[Finding]:
    if not gif:
        return []
    text = fold_for_matching(f"{gif.get('title') or ''} {gif.get('username') or ''}")
    return [_firm("unsafe_gif")] if _SLURS.search(text) or _ADULT_GIF.search(text) else []
