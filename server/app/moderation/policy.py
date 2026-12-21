"""The one place that says what happens for each category."""

from dataclasses import dataclass, field

from ..constants import Status


@dataclass(slots=True)
class Finding:
    category: str
    score: float
    # Firm: unambiguous, decided without calling the AI provider.
    # Soft: a pattern that needs context ("I'll kill him lol"). The AI may clear it; without
    # an AI provider it goes to a person.
    firm: bool = False
    reason: str | None = None


@dataclass(slots=True)
class Decision:
    status: Status
    provider: str = "rules"
    scores: dict[str, float] = field(default_factory=dict)
    categories: list[str] = field(default_factory=list)
    reason: str | None = None
    support_suggested: bool = False
    automatic: bool = False  # unclear, and settled by the administrator's choice


# category: (hold for a person from, reject from). Scores run from 0 to 1.
# None means that never happens for this reason alone.
POLICY: dict[str, tuple[float | None, float | None]] = {
    "hate": (0.5, 0.85),
    "harassment": (0.5, 0.85),
    "threats": (0.4, 0.85),
    "sexual": (0.6, 0.9),
    "sexual_minors": (0.15, 0.5),
    "violence": (0.75, 0.95),
    "illicit": (0.5, 0.9),
    # Talking about pain is allowed. It adds support resources and never blocks a message.
    "self_harm": (None, None),
    # Someone who may be in immediate danger is seen by a person rather than refused.
    "self_harm_intent": (0.7, None),
    "self_harm_instructions": (0.4, 0.85),
    "personal_information": (0.5, 0.9),
    "spam": (0.5, 0.85),
    "phishing": (0.5, 0.85),
    "malicious_link": (0.5, 0.85),
    "unknown_link": (0.5, None),
    "duplicate": (0.5, 0.9),
    "display_name": (0.5, 0.85),
    "unsafe_gif": (0.4, 0.85),
    # A photo no AI has looked at, and a comment to someone in distress that was judged without
    # its context ("do it"). A person reads these first.
    "photo": (0.5, None),
    "sensitive_thread": (0.5, None),
}
_UNKNOWN_CATEGORY = (0.3, None)  # always held for a person

_EXPLANATIONS = {
    "hate": "This reads as an attack on a group of people, so we can't publish it.",
    "harassment": "This reads as an attack on a person, so we can't publish it. "
    "You can be angry here, just not at someone.",
    "threats": "This reads as a threat, so we can't publish it.",
    "sexual": "Sexually explicit messages aren't allowed here.",
    "sexual_minors": "We can't publish this message.",
    "violence": "This message is too graphic to publish.",
    "illicit": "This message seems to promote something illegal or dangerous.",
    "self_harm_instructions": "We can't publish details about methods of self-harm. "
    "You're welcome to share how you feel.",
    "personal_information": "Your message seems to include personal details. Remove them and post again.",
    "spam": "This looks like promotion or spam. GoFake is for fun, not selling.",
    "phishing": "This looks like an attempt to collect private details.",
    "malicious_link": "This message has a link we consider unsafe. Remove the link and post again.",
    "duplicate": "This message was already posted recently.",
    "display_name": "Please pick another display name.",
    "unsafe_gif": "That picture isn't suitable here. Please pick another one.",
}
_RANK = {Status.APPROVED: 0, Status.PENDING_REVIEW: 1, Status.REJECTED: 2}


def decide(findings: list[Finding], provider: str = "rules") -> Decision:
    """Turns findings into a single decision: the strictest one wins."""
    result = Decision(Status.APPROVED, provider)
    for finding in findings:
        review, reject = POLICY.get(finding.category, _UNKNOWN_CATEGORY)
        result.scores[finding.category] = max(result.scores.get(finding.category, 0), finding.score)
        outcome = Status.APPROVED
        if reject is not None and finding.score >= reject:
            outcome = Status.REJECTED
        elif review is not None and finding.score >= review:
            outcome = Status.PENDING_REVIEW
        distress = finding.category.startswith("self_harm") and finding.score >= 0.4
        notable = outcome != Status.APPROVED or distress
        if notable and finding.category not in result.categories:
            result.categories.append(finding.category)
        if _RANK[outcome] > _RANK[result.status]:
            result.status = outcome
            if outcome == Status.REJECTED:
                result.reason = finding.reason or _EXPLANATIONS.get(finding.category)
        if distress:
            result.support_suggested = True
    return result
