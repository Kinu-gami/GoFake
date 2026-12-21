"""Creates server/.env for local development with a fresh random secret. Never overwrites."""

import re
import secrets
from pathlib import Path

folder = Path(__file__).resolve().parents[1]
target = folder / ".env"
if target.exists():
    print("server/.env already exists; leaving it alone.")
else:
    text = (folder / ".env.example").read_text(encoding="utf-8")
    text = re.sub(r"(?m)^SESSION_SECRET=.*$", f"SESSION_SECRET={secrets.token_urlsafe(48)}", text)
    text = re.sub(r"(?m)^MODERATION_RULES_ONLY_ACTION=.*$", "MODERATION_RULES_ONLY_ACTION=approve", text)
    target.touch(mode=0o600)
    target.write_text(text, encoding="utf-8")
    print("Created server/.env with a random SESSION_SECRET.")
    print("Next: npm run admin:create, then npm run dev")
