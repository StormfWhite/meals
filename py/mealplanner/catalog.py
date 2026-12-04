"""Keeping the ingredient catalog clean: where an ingredient is used, merging a copy into
the real one ("makgo" into "mango"), and forgetting one offered by mistake.

Every data file that can hold an ingredient id is walked as plain JSON -- recipes, the
board (meal lines and overrides), the lists, prices, stock, bangers, routines -- so a new
place an id is kept doesn't need a new rule here, only its file in `_files`.
"""
from __future__ import annotations

import re
import json
import datetime
from typing import Any

from . import (bangers, canon, board, groceries, ingredients, learning, prices, recipes, routines,
               stock, store)


def _files() -> list:
    # read at call time: the tests point each module at its own copy
    return [recipes.RECIPES_FILE, board.BOARD_FILE, groceries.GROCERIES_FILE,
            groceries.PRICE_HISTORY_FILE, prices.PRICES_FILE, stock.STOCK_FILE,
            learning.LEARNING_FILE, routines.ROUTINES_FILE, bangers.BANGERS_FILE]


def _mentions(node: Any, ing_id: str) -> bool:
    if isinstance(node, dict):
        return any(k == ing_id or k == "i:" + ing_id or _mentions(v, ing_id) for k, v in node.items())
    if isinstance(node, list):
        return any(_mentions(v, ing_id) for v in node)
    return node == ing_id or node == "i:" + ing_id


def used(ing_id: str) -> bool:
    """Anything at all still points at it -- a meal, a list, a price, the pantry."""
    return any(path.exists() and _mentions(store.load(path, {}), ing_id) for path in _files())


def _swap(node: Any, src: str, dst: str) -> Any:
    if isinstance(node, dict):
        out = {}
        for k, v in node.items():
            key = dst if k == src else "i:" + dst if k == "i:" + src else k
            v = _swap(v, src, dst)
            if key in out and key != k:          # both had an entry: the real one's stays
                continue
            out[key] = v
        return out
    if isinstance(node, list):
        return [_swap(v, src, dst) for v in node]
    if node == src:
        return dst
    if node == "i:" + src:
        return "i:" + dst
    return node


def _one(word: str) -> str:
    if len(word) > 4 and word.endswith("ies"):
        return word[:-3] + "y"
    if len(word) > 4 and word.endswith(("oes", "ches", "shes", "sses", "xes")):
        return word[:-2]
    if len(word) > 3 and word.endswith("s") and not word.endswith(("ss", "us")):
        return word[:-1]
    return word


def same_key(name: str) -> str:
    """The general rule (Storm 2026-12-03, from "cumin seed" / "cumin seeds"): names that differ only in
    singular/plural, capitals, hyphens, spacing or a stray mark are ONE ingredient. Never by variety --
    "sharp cheddar" is not folded into "cheddar" here."""
    words = re.sub(r"[^\w% ]", "", canon.clean(name or "").lower().replace("-", " ")).split()
    return " ".join(words[:-1] + [_one(words[-1])]) if words else ""


def merge_duplicates() -> list[tuple[str, str]]:
    """Fold every pair the rule calls one thing into the entry used most (then the one with a USDA match).
    -> [(gone, kept)] by name. Made-in-bulk products are only merged with each other never."""
    groups: dict[str, list[dict]] = {}
    for ing in ingredients.list_ingredients():
        if not ing.get("made") and same_key(ing["name"]):
            groups.setdefault(same_key(ing["name"]), []).append(ing)
    dups = [g for g in groups.values() if len(g) > 1]
    if not dups:
        return []
    texts = [json.dumps(store.load(p, {})) for p in _files() if p.exists()]
    done = []
    for group in dups:
        group.sort(key=lambda i: (-sum(t.count(f'{i["id"]}') for t in texts), not i.get("fdc_id"), i.get("created") or ""))
        keep = group[0]
        for gone in group[1:]:
            merge(gone["id"], keep["id"])
            done.append((gone["name"], keep["name"]))
    return done


def _add_up(data: Any, src: str, dst: str) -> None:
    """Amounts held for BOTH are added together before the ids are swapped (the swap alone keeps only one)."""
    if not isinstance(data, dict):
        return
    fixes = data.get("corrections")
    if isinstance(fixes, list):
        mine = {(c.get("week"), c.get("frozen")): c for c in fixes if c.get("id") == dst}
        for c in [c for c in fixes if c.get("id") == src]:
            other = mine.get((c.get("week"), c.get("frozen")))
            if other:
                other["g"] = other.get("g", 0) + c.get("g", 0)
                fixes.remove(c)
    weeks = data.get("weeks")
    for week in weeks.values() if isinstance(weeks, dict) else []:
        extras = week.get("extra_items") if isinstance(week, dict) else None
        if extras and src in extras and dst in extras:
            a, b = extras.pop(src), extras[dst]
            b["qty_g"] = (b.get("qty_g") or 0) + (a.get("qty_g") or 0)
            text = " + ".join(t for t in (b.get("qty_text"), a.get("qty_text")) if t)
            if text:
                b["qty_text"] = text
        items = week.get("items") if isinstance(week, dict) else None
        if isinstance(items, dict) and src in items and dst in items:
            a, b = items.pop(src), items[dst]
            got = [x.get("bought_qty_g") for x in (a, b) if x.get("bought_qty_g") is not None]
            items[dst] = {**a, **b, **({"bought_qty_g": sum(got)} if got else {})}


def merge(src: str, dst: str) -> dict:
    """Every use of `src` becomes `dst`, then `src` is gone. What only `src` knew (a measure, a pack size,
    a USDA match) is kept."""
    if src == dst or ingredients.get(src) is None or ingredients.get(dst) is None:
        raise KeyError(src if ingredients.get(src) is None else dst)
    old, new = ingredients.get(src), ingredients.get(dst)
    fill = {k: old[k] for k in ("fdc_id", "fdc_description", "pack", "pack_size", "storage", "manual_nutrients",
                                "store_section", "freezes", "keep_days", "bought_to")
            if old.get(k) is not None and new.get(k) is None}
    units = {**(old.get("unit_conversions") or {}), **(new.get("unit_conversions") or {})}
    if units != (new.get("unit_conversions") or {}):
        fill["unit_conversions"] = units
    if fill:
        ingredients.update(dst, **fill)
    for path in _files():
        if path.exists():
            data = store.load(path, {})
            if _mentions(data, src):
                _add_up(data, src, dst)
                store.save(path, _swap(data, src, dst))
    ingredients.delete(src)
    return ingredients.get(dst)


def forget(ing_id: str) -> dict:
    """The × on a suggestion. Never used anywhere (a typo, a half-typed line): deleted.
    Used before: kept for those meals, just not offered any more -- until it's used again."""
    if not used(ing_id):
        ingredients.delete(ing_id)
        return {"deleted": True}
    ingredients.update(ing_id, hide_suggest=datetime.date.today().isoformat())
    return {"deleted": False}
