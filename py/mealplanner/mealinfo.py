"""The info panel on one meal (Storm 2026-12-25: "an info tab where I can tap it ... tell me you can
add this to help meet your goal that's lacking for the day, for every meal").

All counting and fixed rules; no model. For one meal of a day:
  lacking  what the day is short of, against one person's goals (gaps.me), counting a normal share
           for the main meals not planned yet
  add      one-person portions of real foods that close this meal's share of it, judged against
           what is already in the meal (pairings.effect_of_adding)
  cook     for each food in the meal that can be cooked: which way suits what is lacking, and what
           every way keeps (cooking.py)
  pairings what is working, missing or blocked in this meal
"""
from __future__ import annotations

import datetime
from typing import Optional

from . import board, cooking, foods, gaps, household, ingredients, label, nutrition, pairings, recipes

ADD_N = 6
_LABEL = {key: (lab, unit) for key, lab, unit, _ in gaps.NUTRIENTS}
# which of a food's flags suits which meal
_SUITS = {"breakfast": "b", "lunch": "m", "dinner": "m", "snack": "n"}
_EATEN_COOKED = cooking._ALWAYS_COOKED
_METHOD_SAY = {"raw": "keep it raw", "steamed": "steam it", "boiled": "boil and drain it",
               "simmered": "simmer it in the dish", "sauteed": "sauté it", "roasted": "roast it"}
_EATEN_RAW = {"fruit", "citrus", "csource", "herb", "leafy", "leafyox", "tomato"}
_CAROTENE_FREED = 1.5   # cooked carrots and greens give more absorbed carotene than raw (pairings.py)


def _round(v: float) -> float:
    return round(v, 1) if abs(v) < 10 else round(v)


def _totals(lines: list[dict], by: dict, ctx: dict) -> dict:
    return nutrition.preview_totals([x for x in lines if x.get("qty")], by, ctx)["total"]


def _amount(totals: dict, key: str) -> float:
    return gaps._amount(totals, key)


def _cups(known: dict, keys: list[str]) -> list[str]:
    """"1 cup cooked: iron 6.6 mg, raw 0.8 mg" where USDA weighed both."""
    cooked = next((c for m, c in known["cooked"].items() if m in ("boiled", "roasted", "sauteed")), None)
    if not cooked:
        return []
    raw_cup = known["weights"].get("cup") or (known["per100"].get("portions") or {}).get("cup")
    done = cooked["per100"].get("portions") or {}
    done_cup = next((g for u, g in done.items() if u.startswith("cup")), None)
    if not raw_cup or not done_cup:
        return []
    out = []
    for key in keys[:3]:
        a, b = label.amount_of(known["per100"], key), label.amount_of(cooked["per100"], key)
        if a is None or b is None or max(b * done_cup, a * raw_cup) / 100 < 0.03 * gaps._defaults().get(key, 1e9):
            continue
        name, unit = _LABEL.get(key, (key, ""))
        out.append(f"{name}: {_round(b * done_cup / 100)} {unit} a cup cooked, "
                   f"{_round(a * raw_cup / 100)} {unit} a cup raw")
    return out


def cook_advice(ing: dict, per100: dict, line: dict, ctx: dict, low: list[dict], people: float = 1) -> Optional[dict]:
    """Which way of cooking this food keeps the most of what is lacking, and every way's numbers."""
    st = cooking.state(line, ing, per100, ctx)
    if not st["applies"]:
        return None
    group = st["group"]
    known = foods.of(ing)
    keys = [l["key"] for l in low]
    out = {"ingredient_id": ing["id"], "name": ing["name"], "now": st["method"], "locked": st["locked"],
           "cups": _cups(known, keys or ["iron_mg", "folate_mcg", "vitamin_c_mg"]) if known else []}
    if st["locked"]:
        out.update(line=f"{ing['name']}: already cooked", best=st["method"], table=[])
        return out
    methods = [m for m in cooking.METHODS if not (m == "raw" and group in _EATEN_COOKED)]
    vit = per100.get("vitamins") or {}
    carotene = (vit.get("beta_carotene_mcg") or 0) >= 1000

    def worth(method: str) -> float:
        kept = cooking.retention(group, method)
        score = 0.0
        for l in low:
            share = kept.get(l["key"], 1.0)
            if l["key"] == "vitamin_a_mcg" and carotene and method != "raw":
                share *= _CAROTENE_FREED
            score += (vit.get(l["key"]) or 0) * share / l["target"]
        return score

    scores = {m: worth(m) for m in methods}
    # nobody takes the cauliflower out of the curry to eat it raw: "keep it raw" only for what is eaten so
    picks = methods
    if st["method"] != "raw" and (not known or known["cls"] not in _EATEN_RAW):
        picks = [m for m in methods if m != "raw"] or methods
    best = max(picks, key=lambda m: scores[m])
    grams = nutrition.qty_to_grams(ing, line.get("qty") or 0, line.get("unit") or "") or 0
    # what one person's share of this line gains, as a fraction of their daily goals
    spread = (max(scores[m] for m in picks) - min(scores[m] for m in picks)) * grams / 100.0 / max(people, 1)
    if spread < 0.02:
        out.update(best=None, line=f"{ing['name']}: cooked or raw makes no real difference today")
    else:
        lost = {m: sum((vit.get(l["key"]) or 0) * (1 - cooking.retention(group, m).get(l["key"], 1.0)) / l["target"]
                       for l in low) for m in methods}
        worst = max(picks, key=lambda m: lost[m])
        helps = [l for l in low if (vit.get(l["key"]) or 0) * (cooking.retention(group, best).get(l["key"], 1.0)
                 - cooking.retention(group, worst).get(l["key"], 1.0)) > 0
                 or (l["key"] == "vitamin_a_mcg" and carotene and best != "raw")]
        why = ", ".join(l["label"] for l in helps[:2]) or low[0]["label"]
        out.update(best=best, line=f"{ing['name']}: {_METHOD_SAY[best]} (you're low in {why})")
    show = [k for k, _, _, _ in gaps.NUTRIENTS if k in vit and vit[k] and
            any(cooking.retention(group, m).get(k, 1.0) < 0.95 for m in methods)]
    show.sort(key=lambda k: k not in keys)
    out["table"] = [{"method": m, "kept": {_LABEL[k][0]: round(100 * cooking.retention(group, m).get(k, 1.0))
                                           for k in show[:5]}} for m in methods]
    return out


def _candidates(today: datetime.date, on_hand: set, skip: set) -> list[dict]:
    """Every suggestable food once, at one person's portion: the bought ones first as the catalog has them."""
    owned = [o for o in gaps._owned(today) if o.get("fdc_id") not in skip and o["ingredient_id"] not in skip]
    out, seen = [], set()
    for o in owned:
        known = foods.of(ingredients.get(o["ingredient_id"]) or {})
        if not known:                 # made here, or not a food the table vouches for
            continue
        key = known["name"]
        if key in seen:
            continue
        seen.add(key)
        out.append({**o, "owned": True, "in_stock": o["ingredient_id"] in on_hand,
                    "flags": known["flags"]})
    for f in gaps.whole_foods():
        if f["name"] not in seen and f["fdc_id"] not in skip:
            out.append({"name": f["name"], "fdc_id": f["fdc_id"], "per100": f["per100"], "grams": f["grams"],
                        "portion": f["portion"], "owned": False, "in_stock": False, "flags": f["flags"]})
    return out


def _as_extra(c: dict, people: float) -> dict:
    """One portion each of a candidate, as a line of the meal."""
    iid = c.get("ingredient_id") or f"new:{c['name']}"
    ing = ingredients.get(iid) or {"id": iid, "name": c["name"], "fdc_id": c["fdc_id"], "unit_conversions": {}}
    return {"_ing": ing, "ingredient_id": iid, "qty": c["grams"] * people, "unit": "g"}


def info(meals: list[dict], at: int, on_hand: Optional[set] = None, today: Optional[datetime.date] = None) -> dict:
    """`meals` = the day's meals [{key, lines, servings, eaters, ctx}], `at` = the tapped one."""
    today = today or datetime.date.today()
    on_hand = on_hand or set()
    by = ingredients.by_id()
    people = gaps.people()
    me = gaps.me(people)
    ctxs = [cooking.context_from_request(m.get("ctx")) for m in meals]
    rows = []
    for m, ctx in zip(meals, ctxs):
        kind = m["key"].split(":")[1].split("~")[0]
        rows.append({"label": kind, "totals": _totals(m["lines"], by, ctx), "eaters": m.get("eaters"),
                     "servings": m.get("servings")})
    here, ctx, kind = meals[at], ctxs[at], rows[at]["label"]
    lines = [x for x in here["lines"] if x["ingredient_id"] in by]
    part = lambda r: household.portion(me["member"], r["eaters"], r["servings"]) if me["member"] else 1.0   # noqa: E731
    mine = part(rows[at]) > 0

    have = {k: 0.0 for k, *_ in gaps.NUTRIENTS}
    have["calories_kcal"] = 0.0
    for r in rows:
        for k in have:
            have[k] += _amount(r["totals"], k) * part(r)
    planned = gaps.planned_share(rows) or gaps.SHARE["dinner"]
    mains = max(1, len([r for r in rows if part(r) > 0]))
    low = []
    for k, lab, unit, _ in gaps.NUTRIENTS:
        tg = me["targets"][k]
        short = tg * planned - have[k]
        if short <= tg * 0.03 or (k in gaps.UNMEASURED_OK and not have[k]) or have[k] >= tg * planned * gaps.LOW_BELOW:
            continue
        low.append({"key": k, "label": lab, "unit": unit, "have": _round(have[k]), "target": tg,
                    "pct": round(100 * have[k] / tg), "short": short, "share": short / mains})
    low.sort(key=lambda l: l["have"] / (l["target"] * planned))
    if not mine:
        low = []

    n = here.get("servings") or len(people)
    before = pairings.for_meal(lines, here.get("servings"), len(people), ctx=ctx, owned=[])
    in_meal = {by[x["ingredient_id"]].get("fdc_id") for x in lines} | {x["ingredient_id"] for x in lines}
    for x in lines:                                    # the same food under another name counts as in it
        known = foods.of(by[x["ingredient_id"]])
        if known:
            in_meal.add(known["fdc_id"])
    room = me["targets"]["calories_kcal"] * planned - have["calories_kcal"]
    add = []
    if low:
        cands = _candidates(today, on_hand, in_meal)
        for c in cands:
            extra = _as_extra(c, 1)
            _, per100, _ = nutrition.line_nutrients(extra["_ing"], extra, ctx)
            gain = {l["key"]: _amount(per100 or c["per100"], l["key"]) * c["grams"] / 100.0 for l in low}
            close = sum(min(gain[l["key"]], l["share"]) / l["target"] for l in low)
            if close < 0.03:
                continue
            score = close
            if _SUITS.get(kind, "m") not in c["flags"]:
                score *= 0.35
            if c["in_stock"]:
                score *= 1.25
            elif c["owned"]:
                score *= 1.1
            kcal = _amount(c["per100"], "calories_kcal") * c["grams"] / 100.0
            if kcal > max(room, 150):
                score *= 0.7
            add.append({**c, "gain": gain, "score": score, "kcal": round(kcal)})
        add.sort(key=lambda c: -c["score"])
        # the pairing rules are run on the best few only; what a food unlocks here can move it up
        add = add[:14]
        for c in add:
            eff = pairings.effect_of_adding(lines, _as_extra(c, n), here.get("servings"), len(people), ctx, before)
            c["fixes"] = [p["line"] for p in eff["fixes"]]
            c["helps"] = [p["line"] for p in eff["helps"]]
            c["blocks"] = [p["line"] for p in eff["blocks"]]
            c["score"] += 0.12 * len(c["fixes"]) + 0.03 * len(c["helps"]) - 0.15 * len(c["blocks"])
        add.sort(key=lambda c: -c["score"])
        add = add[:ADD_N]

    out_add = []
    for c in add:
        closes = [{"label": l["label"], "from": l["pct"],
                   "to": round(100 * (l["have"] + c["gain"][l["key"]]) / l["target"])}
                  for l in low if c["gain"][l["key"]] / l["target"] >= 0.04]
        closes.sort(key=lambda x: x["from"] - x["to"])
        out_add.append({"name": c["name"], "portion": c["portion"], "grams": c["grams"], "kcal": c["kcal"],
                        "owned": c["owned"], "in_stock": c["in_stock"], "closes": closes[:4],
                        "fixes": c["fixes"], "helps": c["helps"], "blocks": c["blocks"]})

    # advice for cooking is about what the whole day lacks, whether or not this meal is mine
    cook = []
    for x in lines:
        ing = by[x["ingredient_id"]]
        got = cook_advice(ing, nutrition.nutrients_per_100g(ing) or {}, x, ctx, low, n)
        if got:
            cook.append(got)
    return {"who": me["name"], "mine": mine, "planned": round(planned * 100), "empty": not lines,
            "lacking": [{k: l[k] for k in ("key", "label", "unit", "have", "target", "pct")} for l in low],
            "add": out_add, "cook": cook, "pairings": before}


def add_food(week: str, key: str, name: str, grams: float) -> dict:
    """The + : the food goes into THIS meal (never the saved recipe), enough that each person eating
    it gets one portion. The grocery list builds itself from the plan, so it lands there too.
    Returns the week, with `before` = the lines as they were (Undo puts them back)."""
    slot = (board.get_week(week).get("slots") or {}).get(key)
    if not slot:
        raise KeyError(key)
    recipe = recipes.get(slot["recipe_id"]) or {}
    old = slot.get("ingredient_overrides")
    ing = next((i for i in ingredients.list_ingredients() if i["name"].strip().lower() == name.strip().lower()), None)
    if ing is None:
        ing = gaps.ensure_ingredient(name)
    n = slot.get("servings_used") or household.default_servings()
    line = {"ingredient_id": ing["id"], "qty": round(float(grams) * n), "unit": "g", "note": "", "group": "", "cook": ""}
    rows = [dict(x) for x in (old if old is not None else recipe.get("ingredients") or [])]
    rows.append(line)
    got = board.set_slot(week, key, slot["recipe_id"], slot["servings_used"], rows)
    return {"week": got, "ingredient": ing, "before": old, "line": line}


def restore(week: str, key: str, before: Optional[list]) -> dict:
    """Undo of add_food: the meal's own lines as they were (None = the recipe's)."""
    slot = (board.get_week(week).get("slots") or {}).get(key)
    if not slot:
        raise KeyError(key)
    return board.set_slot(week, key, slot["recipe_id"], slot["servings_used"], before)
