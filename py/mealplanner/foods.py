"""The hand-checked food table (foods.json, built by tools/build_foods.py from tools/foods_table.txt).

One entry per kitchen food: the names it goes by, its exact USDA record (raw, and cooked where USDA
measured it), its class (what the pairing rules reason about), what one person eats of it, and
whether it may be suggested. A name found here is bound without searching, so it can never land on a
dish that only contains its word.
"""
from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Optional

# class -> the catalog's own category
CATEGORY = {"legume": "protein", "soy": "protein", "fsoy": "protein", "nut": "protein", "seed": "protein",
            "egg": "dairy", "dairy": "dairy", "grain": "grain", "bread": "grain", "flour": "grain",
            "leafy": "vegetable", "leafyox": "vegetable", "crucifer": "vegetable", "orange": "vegetable",
            "starchy": "vegetable", "veg": "vegetable", "csource": "vegetable", "tomato": "vegetable",
            "allium": "vegetable", "chile": "vegetable", "fungi": "vegetable",
            "fruit": "fruit", "citrus": "fruit", "dried": "fruit", "fatfruit": "fruit"}
_FRUIT_CSOURCE = {"Kiwi", "Oranges", "Strawberries", "Guava", "Mango", "Pineapple", "Papaya", "Cantaloupe"}


@lru_cache(maxsize=1)
def all_foods() -> list:
    try:
        return json.loads(Path(__file__).with_name("foods.json").read_text())["foods"]
    except (OSError, ValueError, KeyError):
        return []


def _key(name: str) -> str:
    from .catalog import same_key
    from .ingredients import _SPELLINGS
    n = (name or "").strip().lower().rstrip("*")
    for typed, usda in _SPELLINGS.items():
        n = re.sub(rf"\b{typed}\b", usda, n)
    return same_key(n)


@lru_cache(maxsize=1)
def _by_name() -> dict:
    out: dict = {}
    for f in all_foods():
        for n in [f["name"], *f["aliases"]]:
            out.setdefault(_key(n), f)
    return out


@lru_cache(maxsize=1)
def _by_fdc() -> dict:
    """{fdc_id: (food, per100)} for the raw record and every cooked one."""
    out: dict = {}
    for f in all_foods():
        out.setdefault(f["fdc_id"], (f, f["per100"]))
        for c in f["cooked"].values():
            out.setdefault(c["fdc_id"], (f, c["per100"]))
    return out


def match(name: str) -> Optional[dict]:
    """The table's entry for a typed name, or None. Exact names only -- never a guess."""
    k = _key(name)
    return _by_name().get(k) if k else None


def of(ing: dict) -> Optional[dict]:
    """The entry an ingredient IS: by the record it is bound to, else by its name."""
    got = _by_fdc().get(ing.get("fdc_id"))
    named = match(ing.get("name") or "")
    if got and (named is None or named["fdc_id"] != got[0]["fdc_id"]):
        return got[0]
    return named or (got[0] if got else None)


def record(fdc_id) -> Optional[dict]:
    """The full per-100 g record for an fdc_id the table holds (a copy), else None."""
    got = _by_fdc().get(fdc_id)
    if not got:
        return None
    rec = got[1]                               # flat: copying the two dicts a caller changes is enough
    return {**rec, "vitamins": dict(rec["vitamins"]), "portions": dict(rec.get("portions") or {})}


def category(f: dict) -> str:
    if f["cls"] == "csource" and f["name"] in _FRUIT_CSOURCE:
        return "fruit"
    return CATEGORY.get(f["cls"], "other")


def suggestable() -> list[dict]:
    return [f for f in all_foods() if "s" in f["flags"]]
