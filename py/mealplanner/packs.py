"""What one everyday package word weighs, when the ingredient itself doesn't say (2026-12-13: a Ralphs
receipt stuck on "1 bunch" of parsley and "3 packets" of yeast).

A fixed table, not a model: typical US retail / USDA FoodData Central portion weights. Only used after the
ingredient's own unit_conversions, so anything said or learned about that food wins. No entry = no answer.
"""
from __future__ import annotations

import re
from typing import Optional

# (the food's name, unit, grams of one)
TABLE = [
    (r"\byeast\b", "packet", 7),            # USDA: 1 packet dry yeast = 7 g (1/4 oz)
    (r"\byeast\b", "package", 7),           # recipes' "1 package yeast" is the same packet
    (r"\bgelatin\b", "packet", 7),          # USDA: 1 envelope unflavored gelatin = 7 g
    (r"\boat(meal|s)\b", "packet", 28),     # USDA: 1 packet instant oatmeal, plain = 28 g
    (r"\b(seasoning|gravy|dressing|sauce) mix\b|\b(taco|ranch|chili) seasoning\b", "packet", 28),
    (r"\b(butter|margarine)\b", "stick", 113),
    (r"\b(parsley|cilantro|coriander leaves|dill|mint|basil|chives?)\b", "bunch", 60),
    (r"\b(green onions?|scallions?|spring onions?)\b", "bunch", 100),
    (r"\b(kale|chard|collards?|collard greens|mustard greens)\b", "bunch", 200),
    (r"\bspinach\b", "bunch", 340),         # USDA: 1 bunch = 340 g
    (r"\basparagus\b", "bunch", 450),
    (r"\bbroccoli\b", "bunch", 608),        # USDA: 1 bunch = 608 g
    (r"\bbroccoli\b", "head", 450),
    (r"\bcelery\b", "bunch", 450),
    (r"\bcelery\b", "head", 450),
    (r"\bcarrots?\b", "bunch", 450),
    (r"\bradish(es)?\b", "bunch", 225),
    (r"\bromaine\b", "head", 626),          # USDA: 1 head = 626 g
    (r"\blettuce\b", "head", 539),          # USDA iceberg medium = 539 g
    (r"\bcabbage\b", "head", 908),          # USDA medium = 908 g
    (r"\bcauliflower\b", "head", 588),      # USDA medium = 588 g
    (r"\bgarlic\b", "head", 40),
    (r"\bbread\b", "loaf", 570),
]
# a dried or ground form is a jar of spice, not the fresh thing the bunch / head weights are for
_DRY = re.compile(r"\b(dried|dry|ground|powder|powdered|flakes?|seeds?|salt|paste)\b", re.I)
_FRESH_UNITS = {"bunch", "head"}


def grams(name: str, unit: str) -> Optional[float]:
    name = (name or "").lower()
    if unit in _FRESH_UNITS and _DRY.search(name):
        return None
    for rx, u, g in TABLE:
        if u == unit and re.search(rx, name):
            return float(g)
    return None
