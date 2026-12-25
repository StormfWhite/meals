"""Raw or cooked, worked out when a recipe is saved (Storm 2026-12-25: "have the added recipes auto
do the heat button when needed").

cooking.py decides from the recipe's own words first: a tap, the line's name or note, the method
steps, the kind of dish. Only a line all of that leaves to a guess is put to jorm's local model,
which picks from the same fixed list of methods -- it never writes anything else. Its answer is kept
on the recipe (`heat` = {ingredient_id: method}); a tap or the meal's flame still wins. Off jorm (no
MEALS_HEAT_URL) nothing is asked and the code's answer stands.
"""
from __future__ import annotations

import json
import logging
import os
import threading
import urllib.request

from . import cooking, ingredients, nutrition, recipes

log = logging.getLogger(__name__)
WAIT_S = 20          # a meal being typed saves on every line: ask once, when it has settled
_timers: dict = {}
_lock = threading.Lock()


def undecided(recipe: dict, by_id: dict) -> list[dict]:
    """[{id, name, note}] the rules can only guess at: nothing says, or only the kind of dish does
    while the recipe has steps that might say it in other words."""
    ctx = cooking.context({**recipe, "heat": {}, "cook_all": None})
    out = []
    for line in recipe.get("ingredients") or []:
        ing = by_id.get(line.get("ingredient_id"))
        if not ing:
            continue
        st = cooking.state(line, ing, nutrition.nutrients_per_100g(ing) or {}, ctx)
        if not cooking.switchable(st):
            continue
        if st["source"] == "food" or (st["source"] == "meal type" and ctx["notes"].strip()):
            out.append({"id": ing["id"], "name": ing["name"], "note": line.get("note") or ""})
    return out


def _ask(recipe: dict, lines: list[dict]) -> dict:
    """{ingredient_id: method} from the model; anything outside the list is dropped."""
    methods = ", ".join(cooking.METHODS)
    prompt = (f"Recipe: {recipe.get('name')}\nMethod:\n{(recipe.get('notes') or '(none written)')[:4000]}\n\n"
              "For each ingredient say how it is when eaten in this dish. Choose one of: "
              f"{methods}. boiled = cooked in water that is thrown away; simmered = the liquid is eaten too. "
              "Toppings and garnishes added at the end are raw. Answer with JSON only: "
              '{"<number>": "<method>"}\n' + "\n".join(f"{n}. {x['name']} {x['note']}".rstrip()
                                                     for n, x in enumerate(lines, 1)))
    body = {"model": "quick", "temperature": 0, "response_format": {"type": "json_object"},
            "messages": [{"role": "user", "content": prompt}]}
    req = urllib.request.Request(os.environ["MEALS_HEAT_URL"].rstrip("/") + "/v1/chat/completions",
                                 json.dumps(body).encode(), {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=600) as r:            # the card may be busy: it waits its turn
        text = json.load(r)["choices"][0]["message"]["content"]
    got = json.loads(text[text.index("{"):text.rindex("}") + 1])
    return {x["id"]: got[str(n)] for n, x in enumerate(lines, 1) if got.get(str(n)) in cooking.METHODS}


def assign(recipe_id: str) -> dict:
    """Ask about this recipe's undecided lines that haven't been asked yet, and keep the answers."""
    recipe = recipes.get(recipe_id)
    if not recipe or not os.environ.get("MEALS_HEAT_URL"):
        return {}
    asked = set(recipe.get("heat_asked") or [])
    lines = [x for x in undecided(recipe, ingredients.by_id()) if x["id"] not in asked]
    if not lines:
        return {}
    try:
        got = _ask(recipe, lines)
    except Exception as e:                        # jorm's model busy or down: the rules' answer stands
        log.warning("heat: %s not asked: %s", recipe.get("name"), e)
        return {}
    recipes.set_heat(recipe_id, got, [x["id"] for x in lines])
    return got


def queue(recipe_id: str) -> None:
    """assign(), a little later and off the request's thread."""
    if not os.environ.get("MEALS_HEAT_URL"):
        return
    with _lock:
        old = _timers.pop(recipe_id, None)
        if old:
            old.cancel()
        t = _timers[recipe_id] = threading.Timer(WAIT_S, assign, (recipe_id,))
        t.daemon = True
        t.start()
