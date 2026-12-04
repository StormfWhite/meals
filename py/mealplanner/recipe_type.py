"""What kind of dish a recipe is, guessed from its name: one of TYPES, kept as a plain tag on the recipe
(so there is no schema change; the recipe list groups by it). Nothing here is clever on purpose --
the name says it ("… Soup", "… Curry", "Smoothie"), and anything else is a main."""
from __future__ import annotations

import re

TYPES = ("breakfast", "soup", "curry", "main", "salad", "side", "sauce", "snack", "sweet", "drink")

_RULES = [(re.compile(p, re.I), t) for p, t in [
    # something you make to put ON food (the Recipes app's components): the name ENDS in it
    (r"\b(dressing|vinaigrette|sauce|sos|pesto|chimichurri|zhoug|aioli|cashew cream|queso)$|^(quick )?pickled (red )?(onions?|cucumbers?)$", "sauce"),
    (r"\bsmoothie bowl\b|\bgranola\b|\bbagel\b|\benglish muffin\b|\boatmeal\b|\bpancake|\bwaffle|\bfrench toast\b|\byogurt\b", "breakfast"),
    (r"\bsmoothie\b|\bolipop\b|\bcoconut water\b|\bjuice\b|\blemonade\b|\bkombucha\b|\btea\b|\bcoffee\b", "drink"),
    (r"\bsoup\b|\bborscht\b|\bbisque\b|\bchowder\b|\bstew\b|\bgombaleves\b", "soup"),
    (r"\bcurry\b|\bcurried\b|\bmasala\b|\bkorma\b|\bdal\b|\bdahl\b", "curry"),
    (r"\bsalad\b|\bslaw\b", "salad"),
    (r"\bbites?\b|\bcrackers\b|\bguacamole\b|\bhummus\b|\bchips\b|\bdip\b|\bsnack|\bspanikopita muffin\b", "snack"),
    (r"\bcookies?\b|\bcake\b|\bbrownies?\b|\bpie\b|\bdessert\b|\bice cream\b|\bpudding\b", "sweet"),
    (r"\bfries\b|\bbreadcrumbs$|\bsprinkle$|\bcrispy chickpeas$|\bgarlicky mushrooms\b|\bcarrots?\b$|\bcarrot fries\b|\broasted\b", "side"),
]]


def guess(name: str) -> str:
    for pat, t in _RULES:
        if pat.search(name or ""):
            return t
    return "main"


def of(recipe: dict) -> str | None:
    """The type already on a recipe (first tag that is one), else None."""
    return next((t for t in recipe.get("tags", []) if t in TYPES), None)
