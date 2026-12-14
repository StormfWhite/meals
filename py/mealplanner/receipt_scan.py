"""A photo taken beside the Pantry search -> a store receipt or a shelf, as rows to tick.

Storm 2026-12-03: "add to meal planner a receipt scanner that auto adds them to the right pantry, fridge,
freezer; also saves the receipts somewhere" and "next to the search bar should be a camera for scanning
the bar codes and receipts and items". His call: rows to tick first.

The split (code vs AI): ONE model call. It says which of the two it is looking at; for a receipt it
copies each line as printed and says what food that abbreviation means, how many, the size, the price,
whether it is food at all and whether it is sold frozen. Code does the rest: drops what isn't food,
builds the amount in the Pantry's words, ties names to the catalog on an exact match, picks the place,
and keeps the same purchase from being counted twice (a receipt scanned again; a line already ticked
off the grocery list, which the stock replay counts by itself).

The photo and what was read are saved in the Receipts app (~/receipts on jorm). Nothing is added to the
Pantry here -- the rows go back to be ticked, and `apply` runs on the ticked ones.
"""
from __future__ import annotations

import base64
import datetime
import hashlib
import json
import os
import re
import time
from pathlib import Path
from typing import Optional

from . import aisles, canon, forms, groceries, ingredients, lessons, nutrition, pantry_scan, stock, store, storefind

RECEIPTS_URL = os.environ.get("RECEIPTS_URL", "https://jorm.tail74ab32.ts.net:10000").rstrip("/")
QUEUE = Path(os.environ.get("MEALPLANNER_RECEIPT_QUEUE", str(Path.home() / ".cache" / "mealplanner-receipts-queue")))
TICK_DAYS = 4                   # a row ticked this close to the receipt's date is that same purchase

PROMPT = """\
Look at this photo. It is EITHER a paper store receipt (or a screenshot of one), OR food in a home kitchen. \
Reply with ONLY one JSON object, no prose and no code fence.

IF IT IS A RECEIPT, reply:
{{"kind": "receipt", "store": "store name" | null, "date": "YYYY-MM-DD" | null, "total": 0.00 | null, \
"items": [{{"printed": "the line exactly as printed", "name": "...", "brand": "..." | null, "count": 1, \
"size": "15 oz" | null, "unit": "can" | "jar" | "bag" | "box" | "bottle" | "carton" | "package" | "tub" | "bunch" | \
"head" | "packet" | "each" | null, "price": 0.00 | null, "food": true, "frozen": false, "where": "fridge" | "pantry" | "freezer"}}]}}
- Write the JSON compactly, without line breaks or indentation.
- Keep it short: ALWAYS give "printed", "name", "price" and "count"; LEAVE OUT every other key whose value is \
null or false, and "food" unless it is false.
- One entry per purchased line, top to bottom. NOT subtotal, tax, total, payment, change, savings, coupons, \
loyalty lines, or deposit/fee lines (CRV, bottle deposit, bag fee) -- those belong to the item above them.
- "name": what that abbreviated line IS, as written on a grocery list, without the brand \
("GOYA BLK BN 15Z" = "black beans", "KRO 2% MLK GAL" = "milk"). Plain grocery names, singular or plural as you like (code matches them).
- "count": how many were bought ("3 @ 0.99" = 3). A weighed line ("2.31 lb @ 0.59/lb") is count 1 with \
"size": "2.31 lb". A multi-pack on the line ("3PK", "12CT") is that many "packet" or "each".
- Costco receipts: the number starting a line is the item number (keep it in "printed"), "KS" is the Kirkland \
Signature brand, "ORG" is organic.
- "size": the amount ONE holds, only if the line says it ("15Z" = "15 oz", "GAL" = "128 fl oz", "DOZ" = count 12, \
unit "each"); else null. Never guess a size.
- "food": false for anything that is not food or drink (paper towels, soap, bags, bag fees, medicine).
- "frozen": true only if it is sold frozen. "where": where it is normally kept at home.

IF IT IS FOOD IN A KITCHEN, add "kind": "shelf" to the object described here:
{shelf}
"""

SHELF = """\
{{"kind": "shelf", "where": "fridge" | "pantry" | "freezer", "items": [{{"name": "...", "brand": "..." | null, "count": 1, \
"size": "32 oz" | null, "unit": "can" | "jar" | "bag" | "box" | "bottle" | "carton" | "package" | "tub" | "bunch" | \
"head" | "packet" | "each" | null, "left": 1.0, "read": true}}]}}
- Photo{place}. "name": the food as on a grocery list, no brand. "count": identical containers visible. \
"size": printed on ONE package, else a normal-size estimate with "read": false. "left": 0.5 = half full, 1.0 = \
unopened. Only what you can see; skip non-food. Nothing recognisable: "items": [].
"""

# lines that are never a purchase, whatever the model made of them (checked on the printed text and the name)
NOT_AN_ITEM = re.compile(r"^\W*(sub ?total|total|balance|tax|sales tax|crv|deposit|bottle deposit|bag fee|change|cash|"
                         r"savings?|you saved|coupon|discount|loyalty|points|visa|mastercard|debit|credit)\b", re.I)

FROZEN = re.compile(r"\bfrozen\b|\bice ?cream\b|\bpopsicles?\b|\bsorbet\b|\bgelato\b|\bfroyo\b", re.I)
PLACES = pantry_scan.PLACES


def prompt(where: Optional[str]) -> str:
    place = {"fridge": " (the fridge)", "pantry": " (a dry pantry shelf)", "freezer": " (the freezer)"}.get(where, "")
    return PROMPT.format(shelf=SHELF.format(place=place))


def _money(v) -> Optional[float]:
    try:
        return round(float(str(v).replace("$", "").replace(",", "")), 2)
    except (TypeError, ValueError):
        return None


def _date(v) -> Optional[str]:
    try:
        d = datetime.date.fromisoformat(str(v)[:10])
    except ValueError:
        return None
    today = datetime.date.today()
    return d.isoformat() if today - datetime.timedelta(days=3 * 365) <= d <= today + datetime.timedelta(days=1) else None


def _clean(text) -> str:
    return re.sub(r"\s+", " ", str(text or "")).strip()


def _catalog() -> dict[str, dict]:
    by: dict[str, dict] = {}
    for ing in ingredients.list_ingredients():
        by.setdefault(pantry_scan._key(ing["name"]), ing)
    return by


def match(name: str, catalog: dict[str, dict]) -> Optional[dict]:
    """The catalog's ingredient for a name, on an exact match of it or of its one canonical spelling."""
    for n in (name, canon.canon(name), forms.same_food(name)):
        if n and pantry_scan._key(n) in catalog:
            return catalog[pantry_scan._key(n)]
    return None


def place(name: str, ing: Optional[dict], frozen: bool, model_says: Optional[str]) -> str:
    if frozen or FROZEN.search(name) or (ing or {}).get("bought_to") == "freezer":
        return "freezer"
    if ing:
        return stock.storage(ing)
    new = {"name": name, "category": canon.category_for(name) or "other"}
    known = (new["category"] != "other" or re.search(stock.FRIDGE_NAMES, name.lower())
             or any(re.search(p, name.lower()) for p, _, _ in stock.KEEPS))
    if not known and model_says in ("fridge", "pantry"):     # code has no opinion about this one
        return model_says
    return stock.storage(new)


PRINTED = [(re.compile(p, re.I), f) for p, f in [
    (r"\b(?:HALF|1/2) ?GAL\b", lambda m: "64 fl oz"),
    (r"\bGAL(?:LON)?\b", lambda m: "128 fl oz"),
    (r"\b(\d+(?:\.\d+)?) ?(?:OZ|Z)\b", lambda m: f"{m.group(1)} oz"),
    (r"\b(\d+(?:\.\d+)?) ?LBS?\b", lambda m: f"{m.group(1)} lb"),
    (r"\b(?:QT|QUART)\b", lambda m: "32 fl oz"),
]]


def printed_size(line: str) -> Optional[str]:
    """The size a receipt line spells out, for when the model left it off ("KRO 2% MLK GAL")."""
    for rx, size in PRINTED:
        m = rx.search(line or "")
        if m:
            return size(m)
    return None


def printed_count(line: str) -> Optional[int]:
    """"YEAST 3PK" -> 3, "KS EGGS 24CT" -> 24, "EGGS 5DZ" -> 60."""
    m = re.search(r"(?<![\d.])(\d{1,3}) ?(PK|CT|DZ)\b", (line or "").upper())
    if not m:
        return None
    n = int(m.group(1)) * (12 if m.group(2) == "DZ" else 1)
    return n if 1 < n <= 144 else None


def _counted(item: dict, name: str, ing: Optional[dict]) -> dict:
    """A multi-pack the model left as one: only when the pieces are something that can be weighed."""
    probe = ing or {"name": name}
    if not item.get("unit") and not pantry_scan._size(item.get("size")) and not nutrition.count_grams(probe) \
            and nutrition.qty_to_grams(probe, 1, "bunch"):
        item = {**item, "unit": "bunch"}             # "PARSLEY ITLN": herbs and greens are sold by the bunch
    n = printed_count(_clean(item.get("printed")))
    if not n or pantry_scan._num(item.get("count"), 1.0) != 1 or pantry_scan._size(item.get("size")):
        return item
    for unit in ("packet", "each"):
        if nutrition.qty_to_grams(probe, n, unit) or (unit == "each" and re.search(r"\beggs?\b", name, re.I)):
            return {**item, "count": n, "unit": unit}
    return item


def _stored(item: dict, found: dict) -> dict:
    """The store's size on a line that had none. A model that already counted the pieces of a multi-pack
    ("3" for a 3 ct box of yeast) isn't multiplied again."""
    count, per = pantry_scan._num(item.get("count"), 1.0), found["per"]
    total = count if per > 1 and count == per else count * per
    out = {**item, "count": total}
    if found["size"]:
        out["size"] = found["size"]
    else:
        out["unit"] = "each"
    return out


def _qty(item: dict, ing: Optional[dict]) -> str:
    """The amount in the Pantry's words. No size read: the one printed on the line, else the usual pack."""
    if not pantry_scan._size(item.get("size")) and printed_size(_clean(item.get("printed"))):
        item = {**item, "size": printed_size(_clean(item.get("printed")))}
    q = pantry_scan.qty_text(item)
    pack = ((ing or {}).get("pack_size") or {}).get("text")
    if pack and not pantry_scan._size(item.get("size")) and re.fullmatch(r"[\d.]+", q) \
            and str(item.get("unit") or "").lower() != "each":
        return pack if float(q) == 1 else f"{q} x {pack}"
    return q


def _named(item: dict) -> str:
    name, brand = _clean(item.get("name")), _clean(item.get("brand"))
    name = re.sub(r"^(ks|kirkland( signature)?)\s+", "", name, flags=re.I)
    if brand and name.lower().startswith(brand.lower() + " "):
        name = name[len(brand) + 1:]
    return name


def _line_key(printed: str, name: str, chain: Optional[str]) -> str:
    """Costco prints its item number: it names the thing however the abbreviation gets read."""
    m = re.match(r"^\W*(?:[A-Z]\s+)?(\d{4,7})\b", printed.upper()) if chain == "costco" else None
    return f"c:{m.group(1)}" if m else lessons.line_key(printed, name)


def lookup(data: dict, chain: Optional[str], catalog: dict) -> dict[str, dict]:
    """The store's product for each food line that has no size of its own."""
    wanted = []
    for item in data.get("items") or []:
        if not isinstance(item, dict) or item.get("food") is False:
            continue
        printed, name = _clean(item.get("printed"))[:60], _named(item)
        if not name or NOT_AN_ITEM.search(printed) or lessons.WEIGHED.search(printed) \
                or pantry_scan._size(item.get("size")) or printed_size(printed) or storefind.loose_produce(name) \
                or storefind.GENERIC.search(name):
            continue
        price, count = _money(item.get("price")), pantry_scan._num(item.get("count"), 1.0)
        wanted.append({"key": _line_key(printed, name, chain), "name": name, "brand": _clean(item.get("brand")),
                       "unit_price": round(price / count, 2) if price else None})
    return storefind.find_many(chain, wanted)


def rows(data: dict, chain: Optional[str] = None, ask_store: bool = False) -> list[dict]:
    """The model's receipt lines -> rows: food only, one per food, an amount and a place each."""
    catalog = _catalog()
    at_store = lookup(data, chain, catalog) if ask_store else {}
    learned = lessons.all_()
    out: dict[str, dict] = {}
    for item in data.get("items") or []:
        if not isinstance(item, dict) or item.get("food") is False:
            continue
        if NOT_AN_ITEM.search(_clean(item.get("printed"))) or NOT_AN_ITEM.search(_clean(item.get("name"))):
            continue
        name = _named(item)
        if not name or len(name) > 60:
            continue
        printed = _clean(item.get("printed"))[:60]
        key = _line_key(printed, name, chain)
        product = at_store.get(key)
        ing = match(name, catalog)
        if not ing and product:          # "rapid rise yeast" -> the store calls it Instant Yeast: the catalog's
            words = storefind._stems(product["description"])
            ing = next((i for i in catalog.values()
                        if len(storefind._stems(i["name"])) > 1 and storefind._stems(i["name"]) <= words), None)
        name = ing["name"] if ing else canon.canon(name)
        if product:
            item = _stored(item, product)
        item = _counted(item, name, ing)
        at = place(name, ing, item.get("frozen") is True, (product or {}).get("where") or item.get("where"))
        count = pantry_scan._num(item.get("count"), 1.0)
        weighed = bool(lessons.WEIGHED.search(printed))
        row = {"name": name, "ingredient_id": ing["id"] if ing else None, "qty": _qty(item, ing),
               "where": at, "estimated": bool(product), "printed": printed,
               "price": _money(item.get("price")), "key": key,
               "count": count, "weighed": weighed}
        apply_lesson(row, learned, catalog)
        name, at = row["name"], row["where"]
        ing = next((i for i in catalog.values() if i["id"] == row["ingredient_id"]), None)
        k = (ing["id"] if ing else pantry_scan._key(name)) + ("/f" if at == "freezer" else "")
        if k in out:
            prev = out[k]
            both = _sum(prev["qty"], row["qty"])
            if both:
                prev["qty"] = both
                prev["count"] += row["count"]
                if row["price"] is not None:
                    prev["price"] = round((prev["price"] or 0) + row["price"], 2)
                continue
            while k in out:
                k += "+"
        out[k] = row
    return list(out.values())


def _sum(a: str, b: str) -> Optional[str]:
    """The same line twice: "1" + "1" = "2", "15 oz" + "2 x 15 oz" = "3 x 15 oz"; else None."""
    def split(q):
        m = re.fullmatch(r"(?:([\d.]+) x )?([\d.]+ [a-z ]+)", q)
        if m and stock.size_g(m.group(2)):
            return float(m.group(1) or 1), m.group(2)
        return (float(q), "") if re.fullmatch(r"[\d.]+", q) else None
    x, y = split(a), split(b)
    if not x or not y or x[1] != y[1]:
        return None
    n = pantry_scan._fmt(x[0] + y[0])
    return f"{n} x {x[1]}" if x[1] else n


def apply_lesson(row: dict, learned: dict, catalog: dict, picked: Optional[str] = None) -> None:
    """What was changed on this line last time, done again. A place picked for this photo still wins."""
    line = lessons.find(row["key"], learned)
    read_as = learned.get(lessons.name_key(row["name"])) or {}       # the misreading, corrected anywhere
    name = line.get("name") or read_as.get("name") or row["name"]
    item = learned.get(lessons.name_key(name)) or {}                 # where this item goes, wherever bought
    got = {**{k: v for k, v in read_as.items() if k in ("name", "ingredient_id", "skip")},
           **{k: v for k, v in item.items() if k == "where"}, **line}
    if not got:
        return
    if got.get("name"):
        ing = next((i for i in catalog.values() if i["id"] == got.get("ingredient_id")), None) or match(got["name"], catalog)
        row["name"], row["ingredient_id"] = (ing["name"], ing["id"]) if ing else (got["name"], None)
    if got.get("where") and not picked:
        row["where"] = got["where"]
    if got.get("one") and not row.get("weighed"):
        row["qty"] = lessons.amount(got["one"], row.get("count") or 1)
        row["estimated"] = False
    if got.get("skip"):
        row["skipped"] = True
    row["learned"] = True


# ── the grocery list ─────────────────────────────────────────────────────

def _near(ms, date: Optional[str]) -> bool:
    day = datetime.date.fromisoformat(date) if date else datetime.date.today()
    if not ms:
        return False
    return abs((datetime.date.fromtimestamp(ms / 1000) - day).days) <= TICK_DAYS


def mark_list(found: list[dict], week: str, date: Optional[str]) -> None:
    """`ticked`: already ticked off as bought around then -- the stock replay counts it, so it comes
    unticked here. `on_list`: still to buy -- adding it covers the row."""
    weeks = groceries._load()["weeks"]
    prev = (datetime.date.fromisoformat(week) - datetime.timedelta(days=7)).isoformat()
    ticked = {i for w in (prev, week) for i, s in weeks.get(w, {}).get("items", {}).items()
              if s.get("checked") and _near(s.get("checked_at"), date)}
    listed = {i["ingredient_id"] for i in groceries.get_week_groceries(week, with_prices=False)
              if not i["checked"] and not i["covered"]}
    for r in found:
        r["ticked"] = r["ingredient_id"] in ticked
        r["on_list"] = not r["ticked"] and r["ingredient_id"] in listed
        r["on"] = not r["ticked"] and not r.get("skipped")


# ── a receipt seen before ────────────────────────────────────────────────

def receipt_key(shop: str, date: Optional[str], total: Optional[float], image_sha: str) -> str:
    if shop and date and total is not None:
        return hashlib.sha1(f"{pantry_scan._key(shop)}|{date}|{total:.2f}".encode()).hexdigest()
    return image_sha                      # not enough read off it: only the very same photo counts


def added_on(key: str) -> Optional[str]:
    for r in store.load(stock.STOCK_FILE, {"corrections": []}).get("receipts", []):
        if r["key"] == key:
            return datetime.date.fromtimestamp(r["at"]).isoformat()
    return None


def remember(key: str) -> None:
    data = store.load(stock.STOCK_FILE, {"corrections": []})
    seen = [r for r in data.get("receipts", []) if r["key"] != key]
    data["receipts"] = (seen + [{"key": key, "at": time.time()}])[-500:]
    store.save(stock.STOCK_FILE, data)


# ── saving it ────────────────────────────────────────────────────────────

def _post(body: dict) -> int:
    import urllib.request
    req = urllib.request.Request(RECEIPTS_URL + "/api/receipt-parsed", json.dumps(body).encode(),
                                 {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return int(json.load(r)["id"])


def save(image: bytes, data: dict) -> Optional[int]:
    """Into the Receipts app (every line, food or not). Unreachable: queued here and sent with the next one."""
    body = {"jpeg_b64": base64.b64encode(image).decode(), "company": _clean(data.get("store")) or None,
            "date": _date(data.get("date")), "total": _money(data.get("total")),
            "items": [{"name": _clean(i.get("name") or i.get("printed")), "qty": i.get("count"),
                       "price": _money(i.get("price"))}
                      for i in data.get("items") or [] if isinstance(i, dict) and (i.get("name") or i.get("printed"))]}
    _flush()
    try:
        return _post(body)
    except Exception:                      # noqa: BLE001 - the Pantry rows must not depend on it
        QUEUE.mkdir(parents=True, exist_ok=True)
        (QUEUE / f"{hashlib.sha1(image).hexdigest()}.json").write_text(json.dumps(body))
        return None


def _flush() -> None:
    for f in sorted(QUEUE.glob("*.json")) if QUEUE.exists() else []:
        try:
            _post(json.loads(f.read_text()))
        except Exception:                  # noqa: BLE001 - still down: next time
            return
        f.unlink(missing_ok=True)


# ── the scan ─────────────────────────────────────────────────────────────

def preview(text: str) -> list[dict]:
    """Rows out of a receipt that is still being read: name and amount, to show; not yet to tick."""
    if not re.search(r'"kind"\s*:\s*"receipt"', text):
        return []
    items = pantry_scan.items_so_far(text)
    if not items:
        return []
    m = re.search(r'"store"\s*:\s*"([^"]*)"', text)
    found = rows({"items": items}, storefind.chain_of(m.group(1) if m else ""))
    return [{k: r[k] for k in ("name", "qty", "where", "printed", "price")} for r in found]


def scan(image: bytes, where: Optional[str] = None, mime: str = "image/jpeg", week: Optional[str] = None,
         on_rows=None) -> dict:
    """{kind: "shelf", where, items} or {kind: "receipt", where: None, items, receipt: {...}}."""
    where = where if where in PLACES else None
    small = pantry_scan.shrink(image, 1_600_000, paper=True)
    pantry_scan.log_scan(step="prep", bytes_in=len(image), bytes_out=len(small), where=where)
    started, sent = time.time(), []

    def grew(partial: str) -> None:
        found = preview(partial)
        if len(found) > len(sent):
            if not sent:
                pantry_scan.log_scan(step="first_row", secs=round(time.time() - started, 1))
            sent[:] = found
            on_rows(found)

    text = pantry_scan._ask(small, prompt(where), mime if small is image else "image/jpeg",
                            **({"on_text": grew} if on_rows else {}))
    data = pantry_scan._json(text)
    if data is None:
        pantry_scan.log_scan(ok=False, error="unreadable answer", head=text[:200])
        raise RuntimeError("the model's answer wasn't readable")
    if data.get("kind") != "receipt":
        seen = data.get("where") if data.get("where") in PLACES else None
        items, learned, catalog = pantry_scan.rows(data, where), lessons.all_(), _catalog()
        for r in items:
            r["key"], r["count"] = lessons.name_key(r["name"]), 1
            apply_lesson(r, learned, catalog, where)
            r["on"] = not r.get("skipped")
        return {"kind": "shelf", "where": where or seen, "items": items}
    shop, date, total = _clean(data.get("store"))[:60], _date(data.get("date")), _money(data.get("total"))
    chain = storefind.chain_of(shop, groceries.active_shop("grocery"))
    t0 = time.time()
    found = rows(data, chain, ask_store=True)
    pantry_scan.log_scan(step="read", kind="receipt", store=shop, chain=chain, lines=len(data.get("items") or []),
                         rows=len(found), store_secs=round(time.time() - t0, 1),
                         secs=round(time.time() - started, 1))
    week = week or groceries.list_week()
    mark_list(found, week, date)
    key = receipt_key(shop, date, total, hashlib.sha1(image).hexdigest())
    before = added_on(key)
    if before:
        for r in found:
            r["on"] = False
    return {"kind": "receipt", "where": None, "items": found,
            "receipt": {"store": shop or None, "date": date, "total": total, "key": key, "added_on": before,
                        "id": save(image, data), "url": RECEIPTS_URL}}


def bought(week: str, ingredient_id: str) -> None:
    """A row from a receipt went into the Pantry: a hand-added list row for it is done with. (A row the
    meals put there is covered by what's now on hand, and still asks for any shortfall.)"""
    data = groceries._load()
    extras = data["weeks"].get(week, {}).get("extra_items", {})
    if ingredient_id in extras and not data["weeks"][week].get("items", {}).get(ingredient_id, {}).get("checked"):
        extras.pop(ingredient_id)
        groceries._save(data)
