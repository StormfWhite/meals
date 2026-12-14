"""What was changed on a scan's rows, remembered for the next scan (Storm 2026-12-03: "and it learns from
what i change, obviously"). Code, not the model: a receipt line is known by what's printed on it (prices and
weights stripped), a shelf item by the name it was read as. A lesson holds only what was changed -- the name,
the place, the amount of one, or "leave this one unticked". A place is also learned for the ITEM, and a
corrected name for the misreading, so both carry to other lines and stores; the line's own lesson wins.
Kept in stock.json `learned`.
"""
from __future__ import annotations

import re
from typing import Optional

from . import stock, store

MAX = 2000
WEIGHED = re.compile(r"\d+(?:\.\d+)?\s*(?:LBS?|KG)\s*@", re.I)


def line_key(printed: str, name: str) -> str:
    """"GOYA BLK BN 15Z  1.29 F" and "3 @ 1.29 GOYA BLK BN 15Z" are the same line."""
    t = (printed or "").upper()
    t = re.sub(r"\d+(?:\.\d+)?\s*(?:LBS?|KG)\s*@.*", " ", t)        # a weighed line: the weight and rate vary
    t = re.sub(r"\b\d+\s*@\s*\$?\d*\.?\d+", " ", t)                  # "3 @ 1.29"
    t = re.sub(r"\$?\b\d*\.\d{2}\b-?", " ", t)                       # prices
    t = re.sub(r"(?<=\s)[A-Z*]\s*$", " ", t.rstrip())                # a trailing tax flag
    t = re.sub(r"[^A-Z0-9%]+", " ", t).strip()
    return "p:" + t if len(t) >= 3 else name_key(name)


def name_key(name: str) -> str:
    n = re.sub(r"[^a-z0-9 ]", "", (name or "").lower()).strip()
    return "n:" + re.sub(r"(ies|es|s)$", "", n)


def find(key: str, learned: dict) -> dict:
    """The lesson for this line: the exact one, else the one for a near-identical printed line (the same
    crumpled receipt is never read letter for letter twice: "ONION POWDE" / "ONION POWDER")."""
    if key in learned:
        return learned[key]
    if key.startswith("p:"):
        import difflib
        best, hit = 0.0, None
        for k in learned:
            if k.startswith("p:") and abs(len(k) - len(key)) <= 3:
                m = difflib.SequenceMatcher(None, key, k)
                if m.quick_ratio() >= 0.9 and m.ratio() > best:
                    best, hit = m.ratio(), k
        if hit and best >= 0.9:
            return learned[hit]
    return {}


def all_() -> dict[str, dict]:
    return store.load(stock.STOCK_FILE, {"corrections": []}).get("learned", {})


def _one(qty: str, count: float) -> Optional[str]:
    """The amount of ONE out of what was typed for `count` of them: "3 x 15 oz" for 3 -> "15 oz"."""
    q = (qty or "").strip()
    m = re.fullmatch(r"([\d.]+)\s*[x×*]\s*(.+)", q)
    if m:
        return m.group(2) if abs(float(m.group(1)) - count) < 0.01 else None
    if re.fullmatch(r"[\d.]+", q):
        return f"{float(q) / count:g}"
    return q if q and abs(count - 1) < 0.01 else None


def amount(one: str, count: float) -> str:
    """`count` of the learned one."""
    if re.fullmatch(r"[\d.]+", one):
        return f"{float(one) * count:g}"
    return one if abs(count - 1) < 0.01 else f"{count:g} x {one}"


def _for_items(changes: list[dict]) -> list[dict]:
    """What a change says about the item itself, beyond the one line it was made on."""
    out = []
    for c in changes:
        now, was = (c.get("name") or c.get("item") or "").strip(), (c.get("was") or "").strip()
        if c.get("where") and now:                       # "this goes in the freezer", wherever it's bought
            out.append({"key": name_key(now), "where": c["where"]})
        if c.get("name") and was and name_key(was) != name_key(now):     # "that reading means this"
            out.append({"key": name_key(was), "name": now, "ingredient_id": c.get("ingredient_id")})
    return out


def learn(changes: list[dict]) -> int:
    """Each: {key, count?, name?, ingredient_id?, qty?, where?, skip?} -- only the fields that were changed --
    plus `item` (the row's name now) and `was` (the name it was read as)."""
    data = store.load(stock.STOCK_FILE, {"corrections": []})
    known = data.get("learned", {})
    n = 0
    for c in _for_items(changes) + changes:             # items first: a line's own say is written last
        key = str(c.get("key") or "")
        if not key[2:]:
            continue
        got = known.pop(key, {})
        if (c.get("name") or "").strip():
            got["name"] = c["name"].strip()[:60]
            got["ingredient_id"] = c.get("ingredient_id")
        if c.get("where") in ("fridge", "pantry", "freezer"):
            got["where"] = c["where"]
        if c.get("qty") and not (key.startswith(("p:", "c:")) and c.get("weighed")):
            one = _one(c["qty"], float(c.get("count") or 1))
            if one:
                got["one"] = one
        if c.get("skip") is not None:
            got["skip"] = bool(c["skip"])
        if got:
            known[key] = got              # re-inserted last: the oldest fall off first
            n += 1
    data["learned"] = dict(list(known.items())[-MAX:])
    store.save(stock.STOCK_FILE, data)
    return n
