"""One name per thing: "Kosher salt", "fine sea salt" and "sea salt" are all `salt`; "extra-virgin olive oil"
is `olive oil`. Web recipes bring a new spelling of the same pantry item every time, and each spelling became its
own catalog entry (5 kinds of salt on the list). `canon(name)` is applied to names coming from imports;
`category_for(name)` is the category those names belong in when USDA didn't say (or said something silly,
like "vegetable" for olive oil).

Only rules that are safe by themselves: the whole name must be the thing (plus the usual adjectives), so
"salted butter" and "pepper jack" never match. Unknown names come back unchanged.
"""
from __future__ import annotations

import re

_SALT_ADJ = r"(?:(?:fine|coarse|kosher|sea|table|flaky|flake|maldon|diamond crystal|himalayan|pink|iodized)\s*(?:,|/|or)?\s*)+"

# (pattern on the lowercased, cleaned name, canonical name). First match wins.
RULES: list[tuple[re.Pattern, str]] = [(re.compile(p), c) for p, c in [
    (rf"^{_SALT_ADJ}salt$", "salt"),
    (r"^(?:freshly |fresh )?(?:cracked |ground )*black pepper$", "black pepper"),
    (r"^(?:extra[- ]virgin )?olive oil(?: or olive oil)?$|^extra[- ]virgin olive oil or olive oil$", "olive oil"),
    (r"^olive or coconut oil$", "olive oil"),
    (r"^(?:refined |virgin |unrefined )?coconut oil$|^coconut oil or neutral oil$", "coconut oil"),
    (r"^neutral oil$|^canola or vegetable oil$|^grapeseed or other vegetable oil$|^(?:vegetable|canola) oil$", "neutral oil"),
    (r"^(?:low[- ]sodium )?(?:unsalted )?vegetable (?:stock|broth)$|^vegetable or chicken stock$|^unsalted chicken or vegetable stock$", "vegetable broth"),
    (r"^(?:fresh |packed )?(?:cup )?(?:flat[- ]leaf )?parsley(?: leaves)?$|^packed cup flat-leaf parsley$", "parsley"),
    (r"^(?:fresh |packed )?(?:cup )?cilantro(?: leaves(?: and tender stems)?)?$|^packed cup cilantro$", "cilantro"),
    (r"^(?:fresh |packed )?(?:cup )?mint(?: leaves)?$|^packed cup mint leaves$", "mint"),
    (r"^(?:fresh )?thyme(?: sprigs| branches)?$", "thyme"),
    (r"^(?:fresh or dried )?bay leaf$|^bay leaves$", "bay leaf"),
    (r"^(?:red[- ]pepper|red pepper) flakes$", "red pepper flakes"),
    (r"^(?:ground )?cayenne(?: pepper)?$", "cayenne"),
    (r"^(?:sharp |extra[- ]sharp )?cheddar(?: cheese)?$", "cheddar"),
    (r"^feta(?: cheese)?$", "feta"),
    (r"^(?:fresh )?(lemon|lime) juice$", r"\1 juice"),
    (r"^(?:pure )?maple syrup\*?$", "maple syrup"),
    (r"^(?:organic )?(?:raw and unfiltered )?honey$|^organic raw and unfiltered honey$", "honey"),
    (r"^(?:apple[- ]cider|cider) vinegar$|^apple cider vinegar$", "apple cider vinegar"),
    (r"^(?:ground )?cumin$|^ground cumin$", "ground cumin"),
    (r"^(?:ground )?coriander$|^ground coriander$", "ground coriander"),
    (r"^(?:ground )?turmeric$|^ground turmeric$", "ground turmeric"),
]]

def clean(name: str) -> str:
    """Spelling-level tidy: trailing `*`, a measure that leaked into the name ("cup/120 milliliters coconut oil",
    "quart vegetable stock", "teaspoons sweet paprika", "Pinch of ground cayenne"), stray brackets."""
    n = (name or "").strip().strip("*").strip()
    n = re.sub(r"^\([^)]*\)\s*", "", n)                                                       # "(or half of a large) head cauliflower"
    n = re.sub(r"^(?:a |an )?(?:pinch|dash|splash|handful|couple|bouquet garni)\s+(?:of |made with \d+ )?", "", n, flags=re.I)
    n = re.sub(r"^(?:packed )?(?:cups?|quarts?|teaspoons?|tablespoons?|pounds?|ounces?|grams?|liters?)(?:/\d+\s*(?:grams?|milliliters?|ml|g))?\s+(?:of\s+)?", "", n, flags=re.I)
    n = re.sub(r"^(?:\d+\s*)?(?:cup|cups)/\d+\s*(?:grams?|milliliters?)\s+(?:packed\s+)?", "", n, flags=re.I)
    n = re.sub(r"^(?:head|heads|bunch|bunches)\s+(?=\w)", "", n, flags=re.I)                   # "head cauliflower, trimmed…"
    n = re.split(r"\s*,\s+(?=(?:trimmed|cut|peeled|chopped|diced|minced|sliced|finely|rinsed|drained|stems?|plus)\b)", n)[0]
    return re.sub(r"\s+", " ", n).strip(" ,;")


def canon(name: str) -> str:
    n = clean(name)
    low = n.lower()
    for pat, to in RULES:
        if pat.match(low):
            return pat.sub(to, low) if "\\1" in to else to
    return n


def split_pair(name: str) -> list[str]:
    """"Kosher salt and freshly ground black pepper" is two things to buy."""
    m = re.match(r"^(?P<s>(?:[a-z-]+ )*salt)\s+and\s+(?P<p>(?:freshly |fresh |ground |cracked )*(?:black |white )?pepper)$", (name or "").strip(), re.I)
    return ["salt", "black pepper"] if m else [name]


# ── categories ───────────────────────────────────────────────────────────────
# (pattern, category). Only for the "other" bucket and for the few names USDA files under the wrong group.
_CAT = [(re.compile(p, re.I), c) for p, c in [
    (r"\bbay leaf\b|\bbay leaves\b", "other"),                                                                   # sold dried
    (r"\bdried (?:dill|thyme|oregano|basil|parsley|mint|sage|rosemary|chiles?)\b", "other"),                        # a dried herb is a spice
    (r"\bmilk\b|\bgranola\b|\bcoconut water\b|\bolipop\b|\bbutter\b|\byogurt\b", ""),                    # "" = leave whatever it is now
    (r"\b(?:salt|pepper flakes|peppercorns?|black pepper|cayenne|paprika|turmeric|cumin|coriander|cardamom|cinnamon|nutmeg|garam masala|curry powder|chile powder|chili powder|caraway|seeds? \(spice\))\b", "other"),
    (r"\boils?\b|\bvinegar\b|\bsyrup\b|\bhoney\b|\bsugar\b|\bvanilla extract\b|\bsoy sauce\b|\btamari\b|\bcoconut aminos\b|\bfish sauce\b|\bworcestershire\b|\bcholula\b|\bchile crisp\b|\bbroth\b|\bstock\b|\bbouillon\b|\bwine\b|\bwater\b|\bcornstarch\b|\byeast\b|\bflax\b", "other"),
    (r"\b(?:parsley|cilantro|mint|dill|thyme|rosemary|sage|basil|chives|tarragon|jalape[nñ]o|serrano|chiles?)\b", "vegetable"),
    (r"\b(?:walnuts?|almonds?|cashews?|pistachios?|pecans?|sunflower seeds|pumpkin seeds|sesame seeds|hemp seeds|chia seeds)\b", "protein"),
    (r"\b(?:banana|dried cranberries|cranberries|cherries)\b", "fruit"),
    (r"\b(?:butternut squash|squash|eggplant)\b", "vegetable"),
]]


def category_for(name: str) -> str | None:
    n = (name or "").lower()
    for pat, cat in _CAT:
        if pat.search(n):
            return cat or None
    return None
