"""The one shared server on jorm, and whether to defer to it.

Every device uses jorm's server and jorm's server is the ONLY writer of the Dropbox data. A second
writer on the laptop (the inbox importer, a local server) rewrote recipes.json + ingredients.json at
the same moment and Dropbox answered with "conflicted copy" files that dropped ingredient records
(2026-10-26 .. 2026-11-21). Anything on this machine that would write that data checks `up()` first.
MEALS_LOCAL=1 forces "this machine's own copy" (same switch as app_shell).
"""
from __future__ import annotations

import os
import urllib.request

# jorm points its own inbox service at the local port (MEALS_SERVER_URL) so the server process does the import
SHARED_URL = os.environ.get("MEALS_SERVER_URL") or "https://jorm.tail74ab32.ts.net:8443"


def up(timeout: float = 3) -> bool:
    if os.environ.get("MEALS_LOCAL"):
        return False
    try:
        with urllib.request.urlopen(SHARED_URL + "/api/meta", timeout=timeout) as r:
            return r.status == 200
    except Exception:
        return False


def get(path: str, timeout: float = 240) -> bytes:
    with urllib.request.urlopen(SHARED_URL + path, timeout=timeout) as r:
        return r.read()
