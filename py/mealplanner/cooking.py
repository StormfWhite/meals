"""Raw or cooked, and what cooking does to the nutrients of a line (Storm 2026-12-19: "make the meal
planner know when the spinach is cooked vs raw ... for judging the nutrients").

Code decides every state; nothing here asks a model. A line is weighed as bought (raw / dry grams,
as a recipe lists it) and cooking only moves the NUTRIENTS: USDA's Table of Nutrient Retention
Factors, Release 6 (retention.json, built by tools/build_retention.py) is the share of each
vitamin and mineral still in the food after that method -- true retention, so water gained or lost
is already inside it, and the line's grams stay what they were. Calories, protein, fat, carbs and
fibre are not touched (cooking moves them by water, not by loss, and the grams already say how
much food it is).

The state of a line, first that answers wins:
  1. tap      the person tapped the line's raw/cooked icon (`line["cook"]`)
  2. meal     the meal's own heat button, on or off (`ctx["cook_all"]` = "cooked" / "raw")
  3. words    the ingredient's name or note says it: "roasted", "steamed", "raw" ...
  4. recipe   what was worked out when the recipe was saved (`recipe["heat"]`, heat.py)
  5. steps    the recipe's method names it: "Roast ... cauliflower" -> roasted
  6. meal     a smoothie / salad / dip / overnight oats is eaten raw
  7. food     dry beans, lentils, rice, pasta, grains and eggs are cooked; everything else raw
A USDA record that is ALREADY cooked ("Spinach, cooked, boiled, drained", canned beans) is never
adjusted again -- the line reads "cooked" and keeps its numbers.
"""
from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Optional

METHODS = ("raw", "steamed", "boiled", "simmered", "sauteed", "roasted")      # what a tap can pick
# boiled = drained; simmered = the cooking liquid is eaten too (soup, stew, curry, dal): it keeps what leached out
TAP_CYCLE = METHODS + ("",)                                         # "" = go back to working it out

# ── which USDA retention group a food belongs to ─────────────────────────────────────────────
_RX = lambda s: re.compile(s, re.I)                                  # noqa: E731
_GROUP_RULES = [
    # (group, matches, never when)
    ("pasta", _RX(r"\b(pasta|spaghetti|penne|macaroni|fusilli|linguine|lasagn\w*|orzo|rigatoni|noodles?|ramen)\b"),
     _RX(r"\brice noodles?\b|\bsweet potato noodles?\b")),
    ("veg", _RX(r"\bcauliflower rice\b|\bgreen beans?\b|\bstring beans?\b|\bsnap beans?\b|\bwax beans?\b|\bbean sprouts?\b"),
     None),
    ("rice", _RX(r"\brice\b"), _RX(r"\brice (flour|cracker|crackers|vinegar|milk|cake|cakes|noodles?|paper)\b|\bwild rice flour\b")),
    ("grain", _RX(r"\b(oats?|oatmeal|quinoa|couscous|bulgur|barley|farro|millet|polenta|grits|buckwheat|freekeh|amaranth)\b"),
     _RX(r"\b(flour|bread|cracker|crackers|cereal|granola|bar|bars)\b")),
    ("lentil", _RX(r"\b(lentils?|split peas?|dal|dhal|daal)\b"), None),
    ("chickpea", _RX(r"\b(chickpeas?|garbanzos?)\b"), _RX(r"\b(hummus|flour|puffed)\b")),
    ("bean", _RX(r"\b(beans?|black[- ]eyed peas?|cowpeas?)\b"),
     _RX(r"\b(sprouts?|paste|sauce|coffee|vanilla|burger|burgers|chili)\b")),
    ("sweetpotato", _RX(r"\b(sweet ?potato(?:es)?|yams?)\b"), None),
    ("potato", _RX(r"\bpotato(?:es)?\b"), _RX(r"\b(chips?|starch|flour)\b")),
    ("tomato", _RX(r"\btomato(?:es)?\b"), _RX(r"\b(paste|sauce|juice|puree|ketchup|salsa|soup)\b")),
    ("greens", _RX(r"\b(spinach|kale|chard|collards?|greens|bok choy|pak choi|amaranth leaves)\b"), None),
    ("roots", _RX(r"\b(carrots?|beets?|beetroots?|parsnips?|turnips?|rutabagas?|radish(?:es)?|daikon|celeriac|"
                  r"kohlrabi)\b"), None),
    ("veg", _RX(r"\b(broccoli|broccolini|cauliflower|cabbage|zucchini|courgettes?|squash|pumpkin|mushrooms?|"
                r"(?:bell |sweet |red |green |yellow )?peppers?|onions?|scallions?|shallots?|leeks?|asparagus|"
                r"eggplants?|aubergines?|celery|peas|corn|brussels sprouts?|artichokes?|okra|fennel|edamame|"
                r"cucumbers?)\b"),
     _RX(r"\b(black|white|cayenne|chili|chilli|red pepper flakes?|pepper flakes?|peppercorns?|pepper sauce|"
         r"ground pepper|onion (?:powder|salt|flakes?)|pickled|pickles?|split peas?|cornstarch|cornmeal|corn ?flour|"
         r"corn tortillas?|popcorn|corn syrup|creamed)\b|\bpepper$")),
    ("fruit", _RX(r"\b(apples?|pears?|peach(?:es)?|plums?|apricots?|cherries|blueberries|strawberries|raspberries|"
                  r"blackberries|bananas?|mango(?:es|s)?|pineapple|rhubarb)\b"),
     _RX(r"\b(dried|juice|vinegar|sauce|jam|jelly|pepper)\b")),
    ("egg", _RX(r"\beggs?\b|\begg (whites?|yolks?)\b"), _RX(r"\begg ?plants?\b|\begg noodles?\b|\beggnog\b")),
]
_VEG_CATEGORY = _RX(r"^vegetables and vegetable products$")       # USDA's own; branded 'Salad dressings and vegetable oils' is not
# foods cooking is not modelled for however the record is filed: seasonings, herbs and aromatics
# (a clove of garlic), fats, seeds and nuts, dairy, pastes and sauces (already cooked down), avocado
_NEVER = _RX(r"\b(salt|oils?|vinegar|paste|sauce|broth|stock|bouillon|powder|extract|seeds?|nuts?|butter|flour|"
             r"sugar|syrup|honey|milk|cream|cheese|yogurt|yoghurt|tofu|tempeh|coconut|avocados?|olives?|garlic|"
             r"ginger|cilantro|parsley|basil|mint|dill|chives?|thyme|rosemary|oregano|sage|cumin|turmeric|"
             r"chil(?:e|es|i|is|li|lis|ies)|serranos?|jalape\w*|pepper flakes|spices?|seasoning|water|ketchup|"
             r"salsa|mustard|mayo\w*|dressing)\b")

# ── a USDA record that is already cooked ─────────────────────────────────────────────────────
_RECORD_COOKED = _RX(r"\b(cooked|boiled|steamed|roasted|baked|fried|sauteed|stewed|canned|simmered|grilled|"
                     r"microwaved|blanched|prepared|restaurant)\b")
_RECORD_METHOD = [("roasted", _RX(r"\b(roasted|baked|grilled|broiled)\b")),
                  ("sauteed", _RX(r"\b(fried|sauteed|stir[- ]fried)\b")),
                  ("steamed", _RX(r"\bsteamed\b")),
                  ("boiled", _RX(r"\b(boiled|cooked|simmered|stewed|canned|blanched)\b"))]
_DRY_KCAL = 250        # per 100 g: dry beans / rice / pasta / oats run 330-390, cooked 70-190
_DRY_GROUPS = {"lentil", "chickpea", "bean", "pasta", "rice", "grain"}
_EGG_GROUP = "egg"

# ── words that name a method ─────────────────────────────────────────────────────────────────
_METHOD_WORDS = [                          # earliest match in the text wins
    ("raw", _RX(r"\braw\b|\buncooked\b")),
    ("roasted", _RX(r"\b(roast(?:ed|ing)?|bak(?:e|ed|ing)(?! sheet)|broil(?:ed)?|grill(?:ed)?|toasted)\b")),
    ("sauteed", _RX(r"\b(sa[uû]t[eé](?:ed|ing|s)?|stir[- ]?fr(?:y|ied|ying)|fr(?:y|ied|ying)|pan[- ]fr(?:y|ied)|"
                    r"sear(?:ed|ing)?|browned|browning|wilt(?:ed|ing)?|caramelize[ds]?|caramelise[ds]?|"
                    r"scrambled)\b")),
    ("steamed", _RX(r"\b(steam(?:ed|ing)?|microwav(?:e|ed|ing))\b")),
    ("simmered", _RX(r"\b(simmer(?:ed|ing)?|stew(?:ed)?|braise[ds]?|braising)\b")),
    ("boiled", _RX(r"(?<!a )\b(boil(?:ed|ing)?|blanch(?:ed)?|poach(?:ed)?|pressure[- ]cook(?:ed)?)\b")),
    ("cooked", _RX(r"\bcook(?:ed|ing)?\b")),                 # cooked, no way named: the food's usual way
]
_RAW_CUES = _RX(r"\b(for serving|to serve|garnish|top with|sprinkle|on top|fresh)\b")
_RAW_MEALS = _RX(r"\b(smoothie|salad|slaw|juice|drink|shake|dip|dressing|overnight oats|parfait|gazpacho|"
                 r"ceviche|tartare|sandwich|wrap|yogurt|guacamole)\b")   # not "snack": a snack can be baked

# a dish named for how it is made: its lines were cooked that way unless a line says otherwise
_COOKED_MEALS = [
    ("simmered", _RX(r"\b(soup|stew|curry|chili|chilli|dal|dhal|daal|borscht|chowder|bisque|gumbo|ragu|tagine|"
                     r"stewed|braise[ds]?|casserole|goulash|pho|ramen|risotto|congee|porridge|bourguignon|geyma|gheymeh|sauce)\b")),
    ("roasted", _RX(r"\b(roast(?:ed)?|bak(?:e|ed)|pie|lasagn\w*|shawarma|fries|enchilada\w*|gratin|crisp|granola|"
                    r"muffins?|spanikopita|spanakopita|quiche|pizza|bread|cookies?|nachos)\b")),
    ("sauteed", _RX(r"\b(stir[- ]?fr(?:y|ied)|saut[eé]\w*|skillet|fried|scramble\w*|omelet\w*|omelette|frittata|"
                    r"hash|pan[- ]fried|fajitas?|tacos?|burgers?|patt(?:y|ies)|fritters?|kofta|kefta|meatballs?)\b")),
    ("boiled", _RX(r"\bboiled\b")),
    ("pasta", _RX(r"\b(pasta|noodles?|spaghetti)\b")),     # boils the pasta; what goes with it is cooked in the pan
]

# what plain "cooked" means for each food: the way it is usually done
_USUAL = {"greens": "sauteed", "veg": "sauteed", "roots": "roasted", "potato": "roasted",
          "sweetpotato": "roasted", "tomato": "sauteed", "lentil": "boiled", "bean": "boiled",
          "chickpea": "boiled", "pasta": "boiled", "rice": "boiled", "grain": "boiled", "egg": "sauteed",
          "fruit": "roasted"}


# never eaten raw, whatever the flame or the dish says
_ALWAYS_COOKED = {"lentil", "bean", "chickpea", "pasta", "rice", "grain", "egg", "potato", "sweetpotato"}


@lru_cache(maxsize=1)
def _table() -> dict:
    try:
        return json.loads((Path(__file__).with_name("retention.json")).read_text())
    except (OSError, ValueError):
        return {"groups": {}}


def source() -> str:
    return _table().get("source", "")


def group_of(ing: dict, per100: Optional[dict] = None) -> Optional[str]:
    """The USDA retention group of a food, or None when cooking is not modelled for it (dairy,
    nuts, fruit, oils, spices ... they are not adjusted)."""
    if ing.get("made"):
        return None                                  # a pot made in bulk: its lines were adjusted one by one
    name = ing.get("name") or ""
    if _NEVER.search(name):
        return None
    for group, yes, no in _GROUP_RULES:
        if yes.search(name) and not (no and no.search(name)):
            return group
    cat = (per100 or {}).get("food_category") or ""
    if _VEG_CATEGORY.search(cat):
        return "veg"
    return None


def _record_state(ing: dict, per100: dict, group: str) -> Optional[str]:
    """The method of the USDA record the food is bound to when that record is already cooked."""
    if ing.get("from"):
        return None                                   # re-weighed from a raw base (forms.py): nutrients are raw
    desc = per100.get("description") or ""
    for method, rx in _RECORD_METHOD:
        if rx.search(desc):
            return method
    if _RECORD_COOKED.search(desc):
        return "boiled"
    if group in _DRY_GROUPS and (per100.get("calories_kcal") or 0) and per100["calories_kcal"] < _DRY_KCAL:
        return "boiled"                               # "Black beans, NFS" at 181 kcal is a cooked bean
    return None


def _first_method(text: str) -> Optional[str]:
    best = None
    for method, rx in _METHOD_WORDS:
        m = rx.search(text or "")
        if m and (best is None or m.start() < best[0]):
            best = (m.start(), method)
    return best[1] if best else None


def _usual(group: str, method: str) -> str:
    return _USUAL.get(group, "boiled") if method == "cooked" else method


def _head(name: str) -> str:
    """The word a recipe step would call the food: 'baby spinach' -> 'spinach', 'lentils' -> 'lentil'."""
    words = re.findall(r"[a-z]+", (name or "").lower())
    words = [w for w in words if w not in {"fresh", "frozen", "dried", "dry", "raw", "cooked", "organic", "whole",
                                           "chopped", "diced", "sliced", "minced", "canned", "or", "and", "of", "the"}]
    if not words:
        return ""
    w = words[-1]
    if w.endswith("ies") and len(w) > 4:
        return w[:-3] + "y"
    if w.endswith("oes"):
        return w[:-2]
    return w[:-1] if w.endswith("s") and not w.endswith("ss") and len(w) > 3 else w


def _sentences(notes: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n+", notes or "") if s.strip()]


def method_from_steps(name: str, sentences: list[str], dry: bool = False) -> Optional[str]:
    """What the recipe's own method does to this food, from the first step that names both. The
    method word has to sit close to the food (a step that roasts the cauliflower and then tosses it
    with spinach does not roast the spinach). `dry`: dry beans, rice and pasta -- "serve with rice" does
    not make the rice raw."""
    head = _head(name)
    if len(head) < 3:
        return None
    food = re.compile(r"\b" + re.escape(head) + r"(?:s|es)?\b", re.I)
    for s in sentences:
        for clause in re.split(r";|\bthen\b|\bwhile\b|\bmeanwhile\b", s, flags=re.I):
            fm = food.search(clause)
            if not fm:
                continue
            best = None
            for method, rx in _METHOD_WORDS:
                for m in rx.finditer(clause):
                    d = min(abs(m.start() - fm.start()), abs(m.end() - fm.end()))
                    if d <= 34 and (best is None or d < best[0]):
                        best = (d, method)
            if best:
                return best[1]
            if not dry and _RAW_CUES.search(clause):
                return "raw"
    return None


# ── the meal around the line ─────────────────────────────────────────────────────────────────
def context(recipe: Optional[dict] = None, name: str = "", tags=None, cook_all: Optional[str] = None,
            notes: str = "") -> dict:
    """What the state of a meal's lines is judged against: the meal's name, tags and method text,
    and its own "all cooked" switch."""
    r = recipe or {}
    ctx = {"name": name or r.get("name") or "", "tags": list(tags if tags is not None else r.get("tags") or []),
           "notes": notes or r.get("notes") or "", "cook_all": cook_all or r.get("cook_all") or None,
           "heat": r.get("heat") or {}}          # worked out when the recipe was saved (heat.py)
    ctx["_sent"] = _sentences(ctx["notes"])
    return ctx


def context_from_request(req: Optional[dict]) -> dict:
    """The page's {recipe_id, name, cook_all}: the recipe's method and tags are looked up here, so
    the page never sends a whole recipe on every keystroke."""
    req = req or {}
    recipe = None
    if req.get("recipe_id"):
        from . import recipes
        recipe = recipes.get(req["recipe_id"])
    return context(recipe, name=req.get("name") or "", cook_all=req.get("cook_all") or None)


def state(line: dict, ing: dict, per100: dict, ctx: Optional[dict] = None) -> dict:
    """{method, source, group, applies, locked}: how this line is cooked and why.
    applies = cooking is modelled for the food (the page shows the icon); locked = the USDA record
    is already cooked, so a tap would change nothing."""
    ctx = ctx or {}
    group = group_of(ing, per100)
    if group is None:
        return {"method": "raw", "source": "food", "group": None, "applies": False, "locked": False}
    rec = _record_state(ing, per100, group)
    if rec:
        return {"method": rec, "source": "record", "group": group, "applies": True, "locked": True}
    text = " ".join([ing.get("name") or "", (line or {}).get("note") or ""])
    tap = (line or {}).get("cook") or ""
    if tap in METHODS:
        return {"method": tap, "source": "tap", "group": group, "applies": True, "locked": False}
    switch = ctx.get("cook_all")                 # the meal's flame: on ("cooked") or off ("raw")
    if switch:
        # off cannot un-cook what nobody eats raw: dry beans, grains, pasta, eggs
        if switch == "raw" and group not in _ALWAYS_COOKED:
            method = "raw"
        else:
            method = _usual(group, "cooked") if switch in ("cooked", "raw") else switch
        return {"method": method, "source": "meal", "group": group, "applies": True, "locked": False}
    m = _first_method(text)
    if m:
        return {"method": _usual(group, m), "source": "words", "group": group, "applies": True, "locked": False}
    stored = (ctx.get("heat") or {}).get(ing.get("id"))
    if stored in METHODS:
        return {"method": stored, "source": "recipe", "group": group, "applies": True, "locked": False}
    s = method_from_steps(ing.get("name") or "", ctx.get("_sent") or _sentences(ctx.get("notes") or ""),
                          dry=group in _DRY_GROUPS or group == _EGG_GROUP)
    if s:
        return {"method": _usual(group, s), "source": "steps", "group": group, "applies": True, "locked": False}
    meal_text = " ".join([ctx.get("name") or ""] + list(ctx.get("tags") or []))
    if _RAW_MEALS.search(meal_text):
        return {"method": "raw", "source": "meal type", "group": group, "applies": True, "locked": False}
    for how, rx in _COOKED_MEALS:
        if rx.search(meal_text) and not (group == _EGG_GROUP and how == "roasted"):
            if how == "pasta":
                how = "boiled" if group == "pasta" else "sauteed"
            return {"method": how, "source": "meal type", "group": group, "applies": True, "locked": False}
    if group in _ALWAYS_COOKED:
        return {"method": _usual(group, "cooked"), "source": "food", "group": group, "applies": True,
                "locked": False}
    return {"method": "raw", "source": "food", "group": group, "applies": True, "locked": False}


def retention(group: Optional[str], method: str) -> dict:
    """{nutrient key: share kept} for the food cooked this way ({} = no change)."""
    if not group or method == "raw":
        return {}
    return (_table().get("groups", {}).get(group, {}).get(method) or {}).get("r") or {}


def apply(ing: dict, per100: dict, line: Optional[dict], ctx: Optional[dict]) -> tuple[dict, dict]:
    """(per100 after cooking, the state). The same per-100 g record when nothing is lost."""
    st = state(line or {}, ing, per100, ctx)
    kept = retention(st["group"], st["method"]) if st["source"] != "record" else {}
    if not kept:
        return per100, st
    vit = dict(per100.get("vitamins") or {})
    changed = {}
    for key, share in kept.items():
        if key in vit and vit[key] is not None:
            changed[key] = share
            vit[key] = vit[key] * share
    if not changed:
        return per100, st
    st = {**st, "kept": changed}
    return {**per100, "vitamins": vit}, st


def switchable(st: dict) -> bool:
    """A line the meal's flame can turn off: not something only ever eaten cooked."""
    return bool(st.get("applies")) and not st.get("locked") and st.get("group") not in _ALWAYS_COOKED


def flame(states: list, switch: Optional[str] = None) -> Optional[bool]:
    """Whether a meal's heat button is lit; None when no line in it can be cooked or not."""
    live = [s for s in states if s and s.get("applies")]
    if not live:
        return None
    if switch:
        return switch != "raw"
    can = [s for s in live if switchable(s)] or live
    return any(s["method"] != "raw" for s in can)


def label(st: dict) -> str:
    """'sauteed' / 'raw' / 'cooked (boiled)' for the page."""
    return "cooked (" + st["method"] + ")" if st.get("locked") else st["method"]
