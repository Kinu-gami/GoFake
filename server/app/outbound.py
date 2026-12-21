import ssl

import certifi
import httpx


def _tls_context() -> ssl.SSLContext:
    """Trusts the bundled authorities and the computer's own. Antivirus programs and company
    networks add theirs there, and without it every outside call fails on such a computer."""
    context = ssl.create_default_context(cafile=certifi.where())
    context.load_default_certs()
    return context


# Shared by every outside call: loading the certificates is slow.
tls_context = _tls_context()
http_client = httpx.AsyncClient(timeout=6, verify=tls_context)
