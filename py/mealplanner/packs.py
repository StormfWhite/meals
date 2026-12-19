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
    # a can with no size said or learned: the usual US one. First match wins, so "anything" is last.
    (r"\bcoconut (milk|cream)\b", "can", 400),
    (r"\btomato paste\b", "can", 170),
    (r"\btuna\b", "can", 142),
    (r"\b(soda|seltzer|sparkling|olipop|beer|cola)\b", "can", 355),
    (r"", "can", 425),                       # 15 oz: beans, tomatoes
]
# a dried or ground form is a jar of spice, not the fresh thing the bunch / head weights are for
_DRY = re.compile(r"\b(dried|dry|ground|powder|powdered|flakes?|seeds?|salt|paste)\b", re.I)
_FRESH_UNITS = {"bunch", "head"}


# What one typical (medium) fruit or vegetable weighs, raw, in grams -- USDA portion weights, rounded.
# Matched on the END of the name, so "onion powder" and "tomato sauce" are not an onion or a tomato.
# The longer name comes first ("sweet potato" before "potato").
ONE = [
    ("green onion|scallion|spring onion", 15), ("red onion|yellow onion|white onion|onion", 110), ("shallot", 30),
    ("leek", 90), ("sweet potato|yam", 130), ("potato", 210), ("parsnip", 130), ("carrot", 61), ("turnip", 120),
    ("rutabaga", 385), ("beet|beetroot", 82), ("radish|radishe", 5), ("celery root|celeriac", 500),
    ("celery rib|celery stalk|celery", 40), ("fennel( bulb)?", 235), ("kohlrabi", 200),
    ("cherry tomato|grape tomato|cherry tomatoe|grape tomatoe", 17), ("roma tomato|plum tomato|roma tomatoe|plum tomatoe", 62),
    ("tomatillo", 34), ("tomato|tomatoe", 123), ("bell pepper|red pepper|green pepper|yellow pepper", 119),
    ("jalape[nñ]o( pepper)?", 14), ("serrano( pepper)?", 6), ("poblano( pepper)?", 64), ("(thai )?chil[ei]", 5),
    ("cucumber", 300), ("zucchini|courgette|yellow squash|summer squash", 196), ("butternut squash", 1000),
    ("acorn squash", 430), ("delicata squash", 500), ("spaghetti squash", 1200), ("eggplant|aubergine", 450),
    ("portobello( mushroom)?", 84), ("mushroom", 18), ("artichoke", 128), ("ear of corn|ears of corn|corn on the cob", 100),
    ("broccoli", 450), ("cauliflower", 588), ("cabbage", 908), ("romaine( lettuce)?", 626), ("lettuce", 539),
    ("crisp apple|apple", 182), ("banana", 118), ("orange", 131), ("lemon", 84), ("lime", 67), ("grapefruit", 256),
    ("tangerine|mandarin|clementine", 80), ("pear", 178), ("peach|peache", 150), ("nectarine", 142), ("plum", 66),
    ("apricot", 35), ("kiwi( fruit)?", 75), ("mango|mangoe", 336), ("avocado", 150), ("pomegranate", 282),
    ("persimmon", 168), ("fig", 50), ("date", 8), ("papaya", 500), ("pineapple", 905), ("cantaloupe", 550),
    ("watermelon", 4500), ("strawberry|strawberrie", 12),
]
_NOT_WHOLE = re.compile(r"\b(canned|frozen|dried|dry|ground|powder|juice|pickled|jarred)\b")


def one(name: str) -> Optional[float]:
    """What one of this fruit or vegetable usually weighs, or None."""
    name = re.sub(r"\(.*?\)", " ", (name or "").lower()).split(",")[0].strip()
    if _NOT_WHOLE.search(name):
        return None
    for names, g in ONE:
        if re.search(rf"(?:^|\s)(?:{names})(?:e?s)?$", name):
            return float(g)
    return None


def grams(name: str, unit: str) -> Optional[float]:
    name = (name or "").lower()
    if unit in _FRESH_UNITS and _DRY.search(name):
        return None
    for rx, u, g in TABLE:
        if u == unit and re.search(rx, name):
            return float(g)
    return None
