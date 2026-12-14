"""A receipt line -> the store's own product, for the size the receipt didn't print.

Only chains that answer: Kroger's official API (Ralphs, Harris Teeter...) and the search target.com's own
page calls. Trader Joe's and Costco refuse scripted requests (403, checked 2026-12-13); their receipts are
decoded from what is printed and what was taught (receipt_scan.py, lessons.py). Every failure is a quiet
None: the scan never depends on this.
"""
from __future__ import annotations

import html
import json
import os
import re
import sys
import time
from pathlib import Path
from typing import Optional

from . import groceries, prices, store

CACHE = Path(os.environ.get("MEALPLANNER_STOREFIND_CACHE",
                            str(Path.home() / ".cache" / "mealplanner-storefind.json")))
KEEP_S = 90 * 24 * 3600
MISS_S = 7 * 24 * 3600
MAX_WAIT_S = 6
PRICE_OFF = 0.25            # shelf price vs. price paid (sales and member prices move it some)
# loose produce is bought by the piece or the bunch; a store search only finds bags and jars of it
PRODUCE = re.compile(r"\b(lemons?|limes?|oranges?|apples?|bananas?|avocados?|garlic|onions?|shallots?|ginger|basil|"
                     r"parsley|cilantro|dill|mint|lettuce|spinach|kale|celery|carrots?|cucumbers?|tomato(es)?|"
                     r"potato(es)?|peppers?|broccoli|cauliflower|cabbage)$", re.I)
# a word this wide fits any product of its kind: no size from it
GENERIC = re.compile(r"^(spices?|seasonings?|produce|snacks?|grocery|item|food|drink|cheese|sauce|bread)$", re.I)
_PACKED = re.compile(r"\b(canned|frozen|dried|jar|ground|powder)\b", re.I)


def loose_produce(name: str) -> bool:
    return bool(PRODUCE.search(name.strip())) and not _PACKED.search(name)
TARGET_URL = ("https://redsky.target.com/redsky_aggregations/v1/web/plp_search_v2"
              "?key=9f36aeafbe60771e321a7cc95a78140772ab3e96&channel=WEB&count=8&pricing_store_id=911"
              "&visitor_id=0000000000000000")        # the key target.com's own page sends; not a secret

CHAINS = [
    ("kroger", r"\b(kroger|ralphs|harris teeter|fred meyer|king soopers|fry'?s|smith'?s|qfc|dillons|food 4 less|"
               r"mariano'?s|pick ?n ?save|metro market|city market|foods co)\b"),
    ("target", r"\btarget\b"),
    ("costco", r"\bcostco\b"),
    ("tj", r"\btrader joe"),
]


def chain_of(receipt_store: str, shop: Optional[dict] = None) -> Optional[str]:
    """The receipt's own store name decides; only an unreadable one falls back to the picked store."""
    text = (receipt_store or "").lower()
    if not text and shop:
        text = f"{shop.get('chain') or ''} {shop.get('name') or ''}".lower()
    return next((c for c, rx in CHAINS if re.search(rx, text)), None)


# ── what a product's size means ──────────────────────────────────────────

_WEIGHT = r"(\d*\.?\d+)\s*-?\s*(fl\.?\s*oz|oz|lbs?|kg|g|ml|l)\b"
_COUNT = r"(\d+)\s*-?\s*(?:ct|count|pk|pack)\b"


def parse_size(text: str) -> Optional[dict]:
    """"3 ct / 0.25 oz" or "0.25oz/3ct" -> {size: "0.25 oz", per: 3}; "4 oz" -> per 1; "12 ct" ->
    {size: None, per: 12}; "1 ct" / "each" say nothing."""
    t = (text or "").lower()
    w, c = re.search(r"(?<![\w.])" + _WEIGHT, t), re.search(r"(?<![\w.])" + _COUNT, t)
    size = f"{float(w.group(1)):g} {re.sub(r'[.]', '', w.group(2))}" if w else None
    per = int(c.group(1)) if c else 1
    if not size and per <= 1:
        return None
    return {"size": size, "per": max(1, per)}


# ── the two searches ─────────────────────────────────────────────────────

def _stems(text: str) -> set:
    return {prices._stem(w) for w in re.split(r"[^a-z0-9]+", text.lower().replace("'", "")) if len(w) > 1}


def pick(products: list[dict], name: str, brand: str, unit_price: Optional[float]) -> Optional[dict]:
    """products: {description, size, price, where}. A wrong size is worse than none, so it has to have every
    word of the name AND cost about what was paid (no price to compare = no answer). Then the brand, the
    nearest price, the store's ranking."""
    want, by = _stems(name), _stems(brand)
    ranked = []
    for rank, p in enumerate(products):
        words = _stems(p["description"])
        if not want or want - words or not unit_price or not p.get("price"):
            continue
        off = abs(p["price"] - unit_price) / unit_price
        if off <= PRICE_OFF:
            ranked.append(((-len(by & words), round(off, 2), rank), p))
    return min(ranked, key=lambda r: r[0])[1] if ranked else None


def _kroger(term: str, shop: dict) -> Optional[list[dict]]:
    loc = prices.kroger_location_id(shop)
    data = prices._kroger_get("/products", {"filter.term": term[:80], "filter.locationId": loc,
                                            "filter.limit": 12}) if loc else None
    if data is None:
        return None
    out = []
    for p in data.get("data", []):
        cats = {c.lower() for c in p.get("categories") or []}
        items = p.get("items") or []
        if not items or (cats and cats <= prices.NON_FOOD | {"natural & organic"}):
            continue
        price = items[0].get("price") or {}
        out.append({"description": p.get("description", ""), "size": items[0].get("size", ""),
                    "price": price.get("promo") or price.get("regular"), "where": prices.keep_where(p)})
    return out


def _target(term: str, shop: Optional[dict] = None) -> Optional[list[dict]]:
    import urllib.parse
    import urllib.request
    q = urllib.parse.quote_plus(term[:80])
    req = urllib.request.Request(f"{TARGET_URL}&keyword={q}&page=%2Fs%2F{q}",
                                 headers={"Accept": "application/json", "User-Agent": "MealPlanner/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=MAX_WAIT_S) as r:
            data = json.load(r)
        out = []
        for p in data["data"]["search"].get("products", []):
            title = html.unescape(((p.get("item") or {}).get("product_description") or {}).get("title") or "")
            if title:
                size = title.rsplit(" - ", 1)[1].split(":")[0] if " - " in title else ""
                out.append({"description": title, "size": size,
                            "price": (p.get("price") or {}).get("current_retail"), "where": None})
        return out
    except Exception:                      # noqa: BLE001 - unofficial: it may change or refuse any day
        return None


def find(chain: str, name: str, brand: str = "", unit_price: Optional[float] = None,
         shop: Optional[dict] = None) -> tuple[bool, Optional[dict]]:
    """(the store answered, {description, size, per, where} or None)."""
    term = f"{brand} {name}".strip() if brand else name
    if chain == "kroger":
        if not shop or not prices.kroger_configured() or chain_of("", shop) != "kroger":
            return False, None
        products = _kroger(term, shop)
    elif chain == "target":
        products = _target(term)
    else:
        return False, None
    if products is None:
        return False, None
    best = pick(products, name, brand, unit_price)
    got = parse_size(best["size"]) if best else None
    return True, ({"description": best["description"], "where": best["where"], **got} if got else None)


def find_many(chain: Optional[str], wanted: list[dict]) -> dict[str, dict]:
    """wanted: {key, name, brand, unit_price} -> {key: product}. In parallel, and remembered per line."""
    if not wanted or chain not in ("kroger", "target") or sys.platform == "emscripten":
        return {}                                   # the phone's browser build has no threads or sockets
    cache = store.load(CACHE, {})
    now, out, ask = time.time(), {}, []
    for w in wanted:
        hit = cache.get(f"{chain}|{w['key']}")
        if hit and now - hit["at"] < (KEEP_S if hit["got"] else MISS_S):
            if hit["got"]:
                out[w["key"]] = hit["got"]
        else:
            ask.append(w)
    if not ask:
        return out
    shop = groceries.active_shop("grocery")
    from concurrent.futures import ThreadPoolExecutor, wait
    pool = ThreadPoolExecutor(max_workers=6)
    jobs = {pool.submit(find, chain, w["name"], w.get("brand") or "", w.get("unit_price"), shop): w for w in ask}
    done, _ = wait(jobs, timeout=MAX_WAIT_S)
    pool.shutdown(wait=False, cancel_futures=True)
    for job in done:
        try:
            answered, got = job.result()
        except Exception:                  # noqa: BLE001 - one odd product must not stop the scan
            continue
        if not answered:
            continue
        key = jobs[job]["key"]
        cache[f"{chain}|{key}"] = {"at": now, "got": got}
        if got:
            out[key] = got
    try:
        store.save(CACHE, dict(list(cache.items())[-3000:]))
    except OSError:
        pass
    return out
