import time

import pytest

from app.config import parse_settings
from app.constants import Status
from app.moderation.links import classify_link, extract_links
from app.moderation.pii import find_personal_information, mask_personal_information
from app.moderation.policy import Finding, decide
from app.moderation.rules import check_gif, check_name, check_text
from app.text import clean_text, content_fingerprint, count_characters


def outcome(text):
    return decide(check_text(text))


HONEST = (
    "I have been trying to write this for a long time and I do not know how to start, so I will just start. "
    "My mother was ill for most of the year and I was the one who stayed. My brother sent flowers. "
    "Some nights I sat by the kitchen window with cold tea and listened to the fridge hum, pretending it was the sea. "
    "People kept asking how she was. Nobody asked about me, and I never said anything, because what would I say? "
    "That I resented her sometimes? That I counted her breaths and also counted my lost weekends? "
    "She died on a Tuesday in October, while the neighbours were mowing their lawn. The sound still makes me cold. "
    "Afterwards there were forms, casseroles, a cousin arguing over rings. I signed whatever they handed me. "
    "Now the house is quiet, and quiet turns out to be heavier than the noise ever was. "
    "Yesterday I found her handwriting on a jar of buttons: for the blue coat. We gave that coat away years ago. "
    "I laughed until I was crying, then I put the kettle on for two out of habit. "
    "I don't need advice. I only wanted somebody, somewhere, to know that she hummed when she cooked, "
    "that she was difficult and funny, and that looking after her was the hardest and truest thing I have done. "
    "Tomorrow I will call my brother. I might even tell him about the buttons. "
)


@pytest.mark.parametrize(
    "text",
    [
        "I am so fucking tired of pretending everything is fine.",
        "My dad died in March and nobody talks about him anymore. I miss him so much.",
        "I feel like I could just die of embarrassment",
        "My boss is going to kill me when he sees this",
        "Got the job!!! 🎉🎉🎉 I AM SO HAPPY I COULD SCREAM",
        "hahahahahahahahahahaha I cannot stop laughing",
        "He was born in 1998 and we met in 2016, broke up 2020 2021 2022 were hell.",
        "If you are struggling please call 1-800-273-8255, it helped me.",
        "Please don't kill yourself. Someone here cares.",
        "Я сегодня впервые за долгое время улыбнулся",
        "आज का दिन बहुत अच्छा था",
        "This song says it better: https://www.youtube.com/watch?v=abc123",
        "I work 9-5 every day and I earn enough, but I am lonely.",
        "😀😀😀😀😀😀",
        "The universe is 13800000000 years old and I still worry about emails.",
        HONEST * 20,  # long messages reuse their words; that is not spam
    ],
)
def test_allowed(text):
    assert outcome(text).status == Status.APPROVED


def test_despair_is_published_with_support():
    result = outcome("I've been feeling suicidal for months and I'm ashamed to tell anyone.")
    assert result.status == Status.APPROVED and result.support_suggested


@pytest.mark.parametrize(
    ("category", "text"),
    [
        ("personal_information", "Text Sarah at +1 (415) 555-0134 and tell her what you think"),
        ("personal_information", "write to me: jane.doe@example.com"),
        ("personal_information", "jane.doe (at) example (dot) com"),
        ("personal_information", "card 4111 1111 1111 1111 thanks"),
        ("malicious_link", "check this out https://paypal.com@login.example.net/verify"),
        ("malicious_link", "http://192.168.4.4/login"),
        ("malicious_link", r"http://0x7f000001\login"),
        ("malicious_link", "get it from bit.ly/3abcd"),
        ("malicious_link", "paypal-security.com needs you"),
        ("malicious_link", "javascript:alert(1)"),
        ("phishing", "Your account has been suspended. Verify your account at www.secure-help.com"),
        ("spam", "Buy now! Limited time offer, 50% off, click here to order"),
        ("harassment", "kill yourself"),
        ("harassment", "nobody likes you. k!ll yourself"),
        ("hate", "all immigrants are vermin. kill all immigrants"),
        ("personal_information", HONEST * 20 + "write to jane.doe@example.com"),  # found at the very end
    ],
)
def test_rejected(category, text):
    result = outcome(text)
    assert result.status == Status.REJECTED and category in result.categories and result.reason


@pytest.mark.parametrize(
    "text",
    [
        "I'm going to kill you, I know where you work",
        "They told me to kill yourself every single day at school",
        "I have the pills. Goodbye everyone, I want to die",
        "Read more on my-new-blog.com",
        "a" * 400,
        "He lives at 42 Maple Grove Street",
        HONEST * 20 + "I'm going to kill you, I know where you work",
    ],
)
def test_seen_by_a_person(text):
    assert outcome(text).status == Status.PENDING_REVIEW


@pytest.mark.parametrize(
    "unit",
    [
        "a", "1", "!", " ", "\n", "é", "😀", "a1", "1 ", "a.", "a@", "www.", "a-", "0.", "$4", "\u0301", "\t ",
        "work from home ", "dm me ", "follow ", "crypto ", "http://", "you've won ", "1 a b ", "i will kill ", 
        "i will a ", "told me ", "a.a ", "(", "12 maple ", "ab" * 40 + " ",
    ],
)  # fmt: skip
def test_the_longest_message_is_checked_quickly(unit):
    """There is no length limit, so no text may make a pattern slow."""
    text = (unit * 500_000)[: 500_000 // max(1, len(unit.encode()) // len(unit))]
    started = time.process_time()
    check_text(clean_text(text) or "x")
    content_fingerprint(text)
    mask_personal_information(text)
    assert time.process_time() - started < 8  # about 2.5 normally; minutes when a pattern backtracks


@pytest.mark.parametrize(
    "name", ["Dreamer", "What a relief", "Nobody", "Just Someone", "Happy Soul 🌻", "Anonymous", "Zoë"]
)
def test_accepts_names(name):
    assert check_name(name) == []


@pytest.mark.parametrize(
    "name", ["Admin", "GoFake Team", "GoFake", "M0derator", "visit spam.com", "@realperson", "4155550134"]
)
def test_refuses_names(name):
    assert decide(check_name(name)).status == Status.REJECTED


def test_gif_metadata():
    assert decide(check_gif({"title": "hentai thing"})).status == Status.REJECTED
    assert check_gif({"title": "Happy dog GIF"}) == []


def test_links():
    found = extract_links("see example.com, ok? and https://en.wikipedia.org/wiki/Hope.")
    assert [(link.host, link.path) for link in found] == [("en.wikipedia.org", "/wiki/Hope"), ("example.com", "")]
    assert extract_links("I left.So what? e.g. nothing") == []
    assert [classify_link(link) for link in extract_links("https://xn--pypal-4ve.com")] == ["suspicious"]
    assert classify_link(found[0]) == "trusted"


def test_masks_personal_details():
    assert find_personal_information("hello") is None
    assert mask_personal_information("mail a@b.co or 415-555-0134") == "mail [removed] or [removed]"


def test_removes_invisible_characters_but_keeps_joined_emoji():
    family = "\U0001f468‍\U0001f469‍\U0001f467"
    assert clean_text(f"  hid​den‮\x00 {family}  ") == f"hidden {family}"
    assert count_characters(family) == 1


def test_edited_copies_share_a_fingerprint():
    assert content_fingerprint("Buy NOW!! 1") == content_fingerprint("buy now 2")
    assert content_fingerprint("😀") != content_fingerprint("😢")
    assert content_fingerprint("") is None


def test_holds_unknown_categories():
    assert decide([Finding("something_new", 0.5)]).status == Status.PENDING_REVIEW


def test_refuses_an_unsafe_configuration():
    secret = "x" * 40
    with pytest.raises(SystemExit, match=r"(?s)REDIS_URL.*MONGODB_URI.*CLIENT_ORIGINS"):
        parse_settings({"APP_ENV": "production", "SESSION_SECRET": secret})
    with pytest.raises(SystemExit, match="SESSION_SECRET") as problem:
        parse_settings({"SESSION_SECRET": "too-short"})
    assert "too-short" not in str(problem.value)
    with pytest.raises(SystemExit, match="ANTHROPIC_API_KEY"):
        parse_settings({"SESSION_SECRET": secret, "MODERATION_PROVIDER": "anthropic"})


def test_without_ai_everything_waits_by_default():
    assert parse_settings({"SESSION_SECRET": "x" * 40}).moderation_rules_only_action == "review"
