"""Which foods help or hinder each other's absorption, judged per meal by fixed rules.

Code decides every state (met / missing / blocked / tip) from the meal's real USDA numbers and
the words in its ingredient names; nothing here asks a model. The wording is written once.

kind: met = the helper is already in the meal; missing = the helper is absent (with owned foods
that would supply it, text only -- Storm: "no +, just the hint"); blocked = something in the
meal works against the nutrient; tip = a preparation habit, only shown in the popout.
Amounts are per portion (the pot over the meal's count).
"""
from __future__ import annotations

import datetime
import re
from typing import Optional

from . import foods, ingredients, label, nutrition


def _rx(words: str) -> re.Pattern:
    return re.compile(r"\b(?:" + words + r")\b", re.I)


LEGUME = _rx(r"beans?|lentils?|chickpeas?|garbanzo|peas?|dal|dhal|edamame|soy|tofu|tempeh|hummus")
GRAIN = _rx(r"rice|oats?|oatmeal|quinoa|barley|farro|bulgur|wheat|millet|pasta|bread|couscous|polenta|cornmeal")
PHYTATE = _rx(r"beans?|lentils?|chickpeas?|garbanzo|dal|dhal|oats?|oatmeal|quinoa|barley|farro|bulgur|"
              r"whole wheat|brown rice|millet|almonds?|walnuts?|cashews?|seeds?|nuts?|sesame|tahini|bran")
PREPARED = _rx(r"soaked|sprouted|sourdough|tempeh|miso|fermented|natto")
INHIBITOR = _rx(r"tea|coffee|cocoa|cacao|matcha|chocolate|espresso")
ALLIUM = _rx(r"garlic|onions?|leeks?|shallots?|scallions?|chives")
OXALATE = _rx(r"spinach|chard|beet greens|rhubarb|sorrel")
FAT_SRC = _rx(r"oil|butter|ghee|avocados?|olives?|nuts?|almonds?|walnuts?|cashews?|pecans?|pistachios?|"
              r"seeds?|tahini|cheese|egg|eggs|cream|coconut|peanut|yogurt|hummus|tofu")
PEPPER = _rx(r"black pepper|peppercorns?|pepper, black")
TOMATO = _rx(r"tomato(?:es)?|marinara|passata")
CRUCIFER = _rx(r"broccoli|cauliflower|kale|cabbage|brussels sprouts?|bok choy|collards?|kohlrabi")
PUNGENT = _rx(r"mustard|radish|arugula|wasabi|horseradish|watercress")
FLAX = _rx(r"flax|flaxseeds?|linseeds?")
GROUND = _rx(r"ground|meal|milled")
TURMERIC = _rx(r"turmeric|curcuma")
EGG = _rx(r"eggs?|egg whites?|egg yolks?")
SOY = _rx(r"soy(?!\s*sauce)|soya|tofu|edamame|soybeans?|soy ?milk|textured vegetable protein|tvp")
FERMENTED_SOY = _rx(r"tempeh|miso|natto|fermented")
DAIRY_CA = _rx(r"cheese|yogurt|yoghurt|milk|kefir|paneer|ricotta|feta|cottage|tofu|tahini|almonds?")
C_FOOD_NAMES = _rx(r"lemons?|limes?|oranges?|peppers?|tomato(?:es)?|strawberr\w+|kiwi\w*|broccoli|guava|"
                   r"cabbage|grapefruit|mango|papaya|pineapple")

IRON_MIN = 1.5      # mg per portion before an iron pairing is worth a line
C_ENOUGH = 25       # mg vitamin C in the meal that lifts plant-iron absorption
CA_BLOCKS = 300     # mg calcium in one meal that starts to compete with iron
A_MIN = 150         # mcg vitamin A per portion before fat matters
FAT_ENOUGH = 5      # g fat in the meal for A / E / K / carotenoids
PROTEIN_ZN = 15
C_OFFSETS = 50      # mg vitamin C in the meal that partly cancels what tea / phytate take from iron
OXALATE_CA = 100    # mg calcium from OTHER foods in the meal that binds oxalate in the gut
VITD_MIN = 0.8      # mcg vitamin D in the meal before fat matters
CAROTENE_MIN = 1000  # mcg beta-carotene in the meal before cooking / fat matter


# what a food IS comes from the food table (foods.py); the words above are only for foods it doesn't
# list. A word rule called soy sauce a legume, cauliflower rice a grain and coconut water a fat.
# (classes, grams of one portion below which it is a seasoning and changes nothing)
CLASSES = {
    "legume": ({"legume", "soy", "fsoy"}, 15), "grain": ({"grain", "bread", "flour"}, 10),
    "phytate": ({"legume", "soy", "grain", "bread", "flour", "nut", "seed"}, 7),
    "soy": ({"soy"}, 30), "egg": ({"egg"}, 20), "allium": ({"allium"}, 0), "oxalate": ({"leafyox"}, 15),
    "fat": ({"fat", "nut", "seed", "fatfruit", "egg"}, 0), "tea": ({"tea"}, 1), "pepper": ({"pepper"}, 0),
    "tomato": ({"tomato"}, 15), "crucifer": ({"crucifer"}, 20), "turmeric": ({"turmeric"}, 0),
}


class _Item:
    __slots__ = ("id", "name", "grams", "per100", "cat", "method", "group", "kept", "cls")

    def __init__(self, ing, grams, per100, st=None):
        self.id, self.name, self.grams, self.per100 = ing["id"], ing["name"], grams, per100
        self.cat = (per100.get("food_category") or "")
        known = foods.of(ing)
        self.cls = known["cls"] if known else None
        st = st or {}
        # raw / steamed / boiled / sauteed / roasted (cooking.py); a record already cooked keeps its own
        self.method, self.group, self.kept = st.get("method") or "raw", st.get("group"), st.get("kept") or {}

    def amount(self, key: str, f: float = 1.0) -> Optional[float]:
        a = label.amount_of(self.per100, key)
        return None if a is None else a * self.grams / 100.0 * f


class _Meal:
    def __init__(self, lines: list[dict], servings: Optional[float], n_people: int, ctx: Optional[dict] = None):
        self.f = label.portion_factor(servings, n_people)
        self.items: list[_Item] = []
        for ln in lines or []:
            # "_ing": a food being tried out that the catalog may not hold yet (effect_of_adding)
            ing = ln.get("_ing") or ingredients.get(ln.get("ingredient_id") or "")
            if not ing:
                continue
            # the same cooked numbers the line's own stat shows: vitamin C after the pan, not before
            line = {"qty": ln.get("qty") or 0, "unit": ln.get("unit") or "", "cook": ln.get("cook") or "",
                    "note": ln.get("note") or ""}
            grams, per100, st = nutrition.line_nutrients(ing, line, ctx) if ln.get("qty") else (None, nutrition.nutrients_per_100g(ing), None)
            if per100 and grams:
                self.items.append(_Item(ing, grams, per100, st))
            else:                                  # unweighed lines still count for word rules
                self.items.append(_Item(ing, 0.0, per100 or {}, st))

    def total(self, key: str) -> float:
        return sum((it.amount(key, self.f) or 0.0) for it in self.items)

    def named(self, rx: re.Pattern) -> list[_Item]:
        return [i for i in self.items if rx.search(i.name)]

    def kind(self, what: str, rx: Optional[re.Pattern] = None) -> list[_Item]:
        """The lines that ARE this (by class; by name only for foods the table doesn't list), in
        enough quantity to matter. A line with no amount still counts."""
        classes, least = CLASSES[what]
        return [i for i in self.items
                if (i.cls in classes if i.cls else bool(rx and rx.search(i.name)))
                and (not i.grams or i.grams * self.f >= least)]

    def ids(self, items) -> list[str]:
        return [i.id for i in items]

    def top(self, key: str, n: int = 2) -> list[_Item]:
        got = [(i.amount(key, self.f) or 0.0, i) for i in self.items]
        return [i for a, i in sorted(got, key=lambda t: -t[0])[:n] if a > 0]

    def all_cooked(self, items) -> bool:
        """True when every one of these lines is cooked (not raw): the page's own cook state."""
        return bool(items) and all(i.method != "raw" for i in items)

    def all_raw(self, items) -> bool:
        return bool(items) and all(i.method == "raw" for i in items)

    def has_fat(self) -> bool:
        known = [i.amount("fat_g", self.f) for i in self.items]
        if any(a is not None for a in known):
            return sum(a or 0 for a in known) >= FAT_ENOUGH
        return bool(self.kind("fat", FAT_SRC))    # older USDA rows: judge by what the foods are


def _helpers(owned: list[dict], exclude: set, key: Optional[str] = None, rx: Optional[re.Pattern] = None,
             min_amount: float = 0.0, n: int = 3) -> list[str]:
    """Names of foods already bought that would supply the missing piece, best first."""
    out = []
    for o in owned:
        if o["ingredient_id"] in exclude:
            continue
        if rx is not None:
            if not rx.search(o["name"]):
                continue
            score = 1.0
        else:
            a = label.amount_of(o["per100"], key)
            score = (a or 0) * o["grams"] / 100.0
            if score < min_amount:
                continue
        out.append((score, o["name"]))
    out.sort(key=lambda t: -t[0])
    seen, names = set(), []
    for _, name in out:
        if name.lower() not in seen:
            seen.add(name.lower())
            names.append(name)
    return names[:n]


def _p(id_, kind, line, detail, about, helpers=None) -> dict:
    return {"id": id_, "kind": kind, "line": line, "detail": detail, "about": about, "helpers": helpers or []}


def for_meal(lines: list[dict], servings: Optional[float] = None, n_people: int = 1,
             owned: Optional[list[dict]] = None, today: Optional[datetime.date] = None,
             ctx: Optional[dict] = None) -> list[dict]:
    """The pairings for one meal's lines, [{id, kind, line, detail, about, helpers}]. `ctx` is the
    meal around them (cooking.context): whether the spinach is raw or boiled changes what applies."""
    m = _Meal(lines, servings, n_people, ctx)
    if not m.items:
        return []
    if owned is None:
        from . import gaps
        owned = gaps._owned(today or datetime.date.today())
    here = {i.id for i in m.items}
    out: list[dict] = []

    iron, zinc, calcium = m.total("iron_mg"), m.total("zinc_mg"), m.total("calcium_mg")
    vitc, protein = m.total("vitamin_c_mg"), m.total("protein_g")
    iron_items = m.top("iron_mg")

    # 1. plant iron x vitamin C
    if iron >= IRON_MIN and iron_items:
        about = m.ids(iron_items)
        if vitc >= C_ENOUGH:
            out.append(_p("iron_c", "met", f"Iron + vitamin C: {round(vitc)} mg C in this meal",
                          "Vitamin C turns plant (non-heme) iron into a form the gut takes up and keeps it "
                          "soluble. Around 25-100 mg of C eaten in the same meal roughly doubles to triples "
                          "how much plant iron is absorbed.", about))
        else:
            out.append(_p("iron_c", "missing", f"Iron {iron:.1f} mg but little vitamin C ({round(vitc)} mg)",
                          "Plant iron is absorbed poorly alone (about 2-10%). Vitamin C in the same meal turns "
                          "it into a more absorbable form and roughly doubles to triples uptake. A squeeze of "
                          "lemon, raw bell pepper, tomato or a few strawberries is enough; it has to be in the "
                          "same meal, not later in the day.", about,
                          _helpers(owned, here, "vitamin_c_mg", min_amount=15)))

    # 2. iron vs calcium
    if iron >= IRON_MIN and calcium >= CA_BLOCKS:
        ca_items = m.top("calcium_mg")
        out.append(_p("iron_ca", "blocked", f"Calcium {round(calcium)} mg competes with iron",
                      "Calcium and iron share an absorption route, and a meal with 300 mg or more of calcium "
                      "lowers iron uptake noticeably. Moving the dairy or calcium-set tofu to another meal, "
                      "or the iron-rich food to one without it, keeps both. That is measured meal by meal; over weeks of "
                      "mixed eating the effect is much smaller (Lonnerdal 2010), so don't give up calcium for it.", m.ids(iron_items) + m.ids(ca_items)))

    # 2b. the new ones that depend on what else is in the meal
    # eggs hold back the iron of the plants beside them: Cook & Monsen 1976 (egg lowered non-heme iron
    # absorption from a meal by roughly a quarter); Hallberg & Hulthen 2000 count it as an inhibitor
    eggs = m.kind("egg", EGG)
    plant_iron = sum((i.amount("iron_mg", m.f) or 0.0) for i in m.items if i not in eggs)
    if eggs and plant_iron >= 1.0:
        out.append(_p("egg_iron", "blocked" if vitc < C_ENOUGH else "met",
                      "Egg lowers iron absorption from the plants in the meal" if vitc < C_ENOUGH
                      else "Egg with enough vitamin C to keep the iron coming",
                      "Egg (yolk and white proteins) binds iron in the gut; in meal studies an egg cut the iron "
                      "taken up from the rest of the meal by roughly a quarter. Vitamin C in the same meal "
                      "wins most of it back, or move the egg to a meal without the beans, lentils and greens.",
                      m.ids(eggs) + m.ids(iron_items)))
    # soy protein inhibits non-heme iron beyond its phytate (Hurrell 1992); fermenting (tempeh, miso) breaks it down
    soy = [i for i in m.kind("soy", SOY) if not FERMENTED_SOY.search(i.name)]
    if soy and (iron >= IRON_MIN):
        out.append(_p("soy_iron", "blocked" if vitc < C_ENOUGH else "met",
                      "Soy protein holds back its own iron" if vitc < C_ENOUGH
                      else "Soy iron with vitamin C alongside",
                      "Soy protein lowers non-heme iron absorption on top of its phytate, so the iron in tofu, "
                      "soy milk and edamame is taken up poorly. Vitamin C in the same meal raises it again; "
                      "tempeh, miso and natto are fermented and block less.", m.ids(soy)))
    # calcium eaten with oxalate binds it in the gut, so less oxalate is absorbed (Liebman & Chai 1997)
    ox_items = m.kind("oxalate", OXALATE)
    ca_other = sum((i.amount("calcium_mg", m.f) or 0.0) for i in m.items if i not in ox_items)
    if ox_items and ca_other >= OXALATE_CA:
        out.append(_p("ca_oxalate", "met", "Calcium in the same meal binds the oxalate",
                      "Calcium from dairy, tofu or tahini eaten with spinach, chard or beet greens binds oxalate "
                      "in the gut so less of it is absorbed. It is the dairy or tofu in the SAME meal that "
                      "counts, not later in the day.", m.ids(ox_items)))
    # vitamin D is fat soluble: absorption ~a third higher with a fat-containing meal (Dawson-Hughes 2015)
    if m.total("vitamin_d_mcg") >= VITD_MIN:
        vd = m.top("vitamin_d_mcg")
        if m.has_fat():
            out.append(_p("vitd_fat", "met", "Vitamin D with fat in the meal",
                          "Vitamin D dissolves in fat: in a trial, a fat-containing meal raised vitamin D3 absorption "
                          "by about a third compared with a fat-free one.", m.ids(vd)))
        else:
            out.append(_p("vitd_fat", "missing", "Vitamin D with almost no fat in the meal",
                          "Vitamin D dissolves in fat: in a trial, a fat-containing meal raised vitamin D3 absorption "
                          "by about a third compared with a fat-free one. A little oil, nuts, seeds, avocado or "
                          "cheese in the same meal is enough.", m.ids(vd), _helpers(owned, here, rx=FAT_SRC)))
    # beta-carotene / vitamin A raised plant-iron absorption from cereal meals (Garcia-Casal 1998): a modest tip
    if iron >= IRON_MIN and m.total("beta_carotene_mcg") >= CAROTENE_MIN:
        out.append(_p("carotene_iron", "tip", "Carrots or sweet potato beside the iron may help it",
                      "Beta-carotene and vitamin A raised iron absorption from rice, wheat and corn meals in one "
                      "group's studies (Garcia-Casal 1998); later trials found no effect (Walczyk 2003). Treat it "
                      "as a possible bonus, not a fix.", m.ids(m.top("beta_carotene_mcg")) + m.ids(iron_items)))

    # 3. tea / coffee / cocoa against iron and zinc
    inhib = m.kind("tea", INHIBITOR)
    if inhib and (iron >= 0.8 or zinc >= 1.0 or m.kind("phytate", PHYTATE)):
        out.append(_p("polyphenols", "blocked", "Tea, coffee or cocoa binds iron and zinc",
                      "Polyphenols and tannins bind iron and zinc in the gut; a cup of tea or coffee with a "
                      "meal can cut plant-iron absorption by well over a third. About an hour apart from "
                      "the meal avoids most of it.", m.ids(inhib) + m.ids(iron_items)))
    # ascorbic acid prevents the dose-dependent block of polyphenols and phytates (Siegenberg 1991;
    # Hallberg 1989): about 50 mg and up in the same meal
    if (inhib or m.kind("phytate", PHYTATE)) and iron >= IRON_MIN and vitc >= C_OFFSETS:
        out.append(_p("c_rescue", "met", f"{round(vitc)} mg vitamin C offsets some of what blocks the iron",
                      "Vitamin C overcomes much of the block that tea, coffee, cocoa and the phytate in beans, "
                      "grains and nuts put on iron absorption, in proportion to how much C is in the meal "
                      "(around 50 mg and up).", m.ids(inhib + m.kind("phytate", PHYTATE))))

    # 4. phytate in legumes, whole grains, nuts and seeds
    phy = m.kind("phytate", PHYTATE)
    if phy:
        done = [i for i in phy if PREPARED.search(i.name)]
        if len(done) == len(phy):
            out.append(_p("phytate", "met", "Soaked, sprouted or fermented: less phytate",
                          "Phytate in legumes, whole grains, nuts and seeds binds iron and zinc. Soaking, "
                          "sprouting and fermenting (sourdough, tempeh, miso) break part of it down.", m.ids(phy)))
        else:
            out.append(_p("phytate", "tip", "Phytate holds back iron and zinc in beans, grains, nuts",
                          "Soaking beans and grains overnight (and discarding the water), sprouting, or choosing "
                          "sourdough, tempeh and miso breaks down part of the phytate that binds iron and zinc. "
                          "Cooking from dry with a long simmer, and vitamin C in the same meal, also help.",
                          m.ids([i for i in phy if i not in done])))

    # 5. onion family with iron / zinc foods
    allium = m.kind("allium", ALLIUM)
    if allium and (iron >= IRON_MIN or zinc >= 1.5):
        out.append(_p("allium", "met", "Garlic or onion alongside iron and zinc",
                      "Garlic and onion freed more iron and zinc from grains and legumes in lab digestion "
                      "tests (Gautam 2010), not yet shown in people. A possible small bonus, and a free one.", m.ids(allium) + m.ids(iron_items)))

    # 6. oxalate
    ox = ox_items
    if ox and all(i.method in ("boiled",) for i in ox):
        # boiling and draining took out part of the soluble oxalate (Chai & Liebman 2005, J Agric Food Chem)
        out.append(_p("oxalate", "met", "Boiled and drained: part of the oxalate is gone",
                      "Spinach, chard and beet greens hold calcium and iron bound to oxalate. Boiling and "
                      "draining the water removed roughly a third to most of the soluble oxalate in a study "
                      "of cooking methods (steaming and baking removed little).", m.ids(ox)))
    elif ox:
        out.append(_p("oxalate", "tip", "Oxalate in this green locks up its own calcium and iron",
                      "Spinach, chard, beet greens and rhubarb hold most of their calcium and iron bound to "
                      "oxalate, so far less is absorbed than the label says. Kale, bok choy, collards and "
                      "broccoli carry calcium that is absorbed far better. Boiling spinach and discarding the "
                      "water removes part of the oxalate.", m.ids(ox)))

    # 7. fat-soluble vitamins and carotenoids
    a_items = [i for i in m.items if (i.amount("vitamin_a_mcg", m.f) or 0) >= A_MIN * 0.5
               or (i.amount("vitamin_k_mcg", m.f) or 0) >= 40 or (i.amount("vitamin_e_mg", m.f) or 0) >= 3
               or (i.amount("beta_carotene_mcg", m.f) or 0) >= 1000]
    if m.total("vitamin_a_mcg") >= A_MIN or any((i.amount("vitamin_k_mcg", m.f) or 0) >= 40 for i in m.items):
        if m.has_fat():
            out.append(_p("fat_soluble", "met", "Vitamins A, E, K and carotenoids have fat to ride on",
                          "Vitamins A, E, K and carotenoids (carrots, sweet potato, greens, tomatoes) dissolve "
                          "in fat, not water. A few grams of fat in the same meal can raise their absorption "
                          "several-fold.", m.ids(a_items or m.top("vitamin_a_mcg"))))
        else:
            out.append(_p("fat_soluble", "missing", "Fat-soluble vitamins with almost no fat in the meal",
                          "Vitamins A, E, K and carotenoids (carrots, sweet potato, greens, tomatoes) dissolve "
                          "in fat, not water. Without about 3-5 g of fat in the same meal much of them passes "
                          "through; a spoon of oil, some avocado, nuts, seeds or cheese is enough.",
                          m.ids(a_items or m.top("vitamin_a_mcg")), _helpers(owned, here, rx=FAT_SRC)))

    # 7b. carotenoids come out of the plant wall when it is chopped and cooked (van het Hof 2000; Gartner 1997)
    car = [i for i in m.items if (i.amount("beta_carotene_mcg", m.f) or 0) >= CAROTENE_MIN * 0.5]
    if car and sum((i.amount("beta_carotene_mcg", m.f) or 0) for i in m.items) >= CAROTENE_MIN:
        if m.all_raw(car):
            out.append(_p("carotene_cook", "tip", "Raw carrots and greens give up less beta-carotene",
                          "Beta-carotene sits inside tough plant cells. Chopping, mashing and cooking free more of "
                          "it, so cooked carrots, sweet potato and greens gave more absorbed carotenoid than raw "
                          "in feeding studies, and a little fat in the same meal adds to it.", m.ids(car)))
        elif m.all_cooked(car):
            out.append(_p("carotene_cook", "met", "Cooked: the beta-carotene is released",
                          "Heat and chopping free beta-carotene from the plant cells, so cooked carrots, sweet "
                          "potato and greens give more absorbed carotenoid than raw.", m.ids(car)))

    # 8. calcium needs vitamin D over time
    ca_lines = [i for i in m.items if (i.amount("calcium_mg", m.f) or 0) >= 100]
    if ca_lines:
        out.append(_p("calcium_d", "tip", "Calcium absorption leans on vitamin D",
                      "Vitamin D raises calcium absorption in the gut. It works over the days, not the meal: "
                      "sun, fortified milks or mushrooms exposed to UV, and a supplement in winter are what "
                      "count. Magnesium and vitamin K help calcium end up in bone.", m.ids(ca_lines)))

    # 9. zinc with protein
    if zinc >= 1.5 and protein >= PROTEIN_ZN:
        out.append(_p("zinc_protein", "met", f"Zinc with {round(protein)} g protein",
                      "Amino acids (especially cysteine and histidine) keep zinc soluble and help it cross "
                      "the gut wall, so zinc from beans, seeds and grains is absorbed better in a meal with "
                      "real protein.", m.ids(m.top("zinc_mg"))))

    # 10. legumes + grains
    leg, gr = m.kind("legume", LEGUME), m.kind("grain", GRAIN)
    if leg and gr:
        out.append(_p("complement", "met", "Legumes with grains complete each other",
                      "Legumes are short in methionine and rich in lysine; grains are the reverse. Together "
                      "they supply every essential amino acid. Eating both within the same day is enough, "
                      "they do not need to share a plate.", m.ids(leg) + m.ids(gr)))
    elif leg or gr:
        which, other = ("legumes", "a grain") if leg else ("grains", "a legume")
        out.append(_p("complement", "tip", f"Pair {which} with {other} sometime today",
                      "Grains are short in lysine and legumes in methionine. Having both over the day, not "
                      "necessarily in one meal, covers all the essential amino acids.", m.ids(leg or gr)))

    # 11. turmeric + black pepper (+ fat)
    tur = m.kind("turmeric", TURMERIC)
    if tur:
        peppered = m.kind("pepper", PEPPER)
        if peppered and m.has_fat():
            out.append(_p("turmeric", "met", "Turmeric with black pepper and fat",
                          "Curcumin is poorly absorbed by itself. Piperine in black pepper slows its breakdown "
                          "in the liver (reported increases are as large as 20-fold in one study), and fat "
                          "carries it across the gut.", m.ids(tur)))
        else:
            need = []
            if not peppered:
                need.append("black pepper")
            if not m.has_fat():
                need.append("a little fat")
            out.append(_p("turmeric", "missing", f"Turmeric wants {' and '.join(need)}",
                          "Curcumin is poorly absorbed by itself. Piperine in black pepper slows its breakdown "
                          "in the liver (reported increases are as large as 20-fold in one study), and fat "
                          "carries it across the gut. A few grinds of pepper and a little oil is the usual fix.",
                          m.ids(tur), _helpers(owned, here, rx=FAT_SRC, n=2) if not m.has_fat() else []))

    # 12. tomato + fat (lycopene), better cooked
    tom = m.kind("tomato", TOMATO)
    if tom:
        if m.has_fat():
            raw_tom = m.all_raw(tom)
            out.append(_p("lycopene", "met", "Tomato with fat: lycopene absorbs" if not raw_tom
                          else "Raw tomato with fat: lycopene absorbs, cooked gives more",
                          "Lycopene is fat-soluble and sits locked in the cell walls. Cooking releases it, "
                          "and fat in the same meal can multiply absorption several times over."
                          + (" Raw tomato gave much less than paste in a feeding study (Gartner 1997: about "
                             "2.5 times more from paste)." if raw_tom else ""), m.ids(tom)))
        else:
            out.append(_p("lycopene", "missing", "Tomato with no fat in the meal",
                          "Lycopene is fat-soluble and sits locked in the cell walls. Cooking releases it, "
                          "and fat in the same meal (olive oil, avocado, cheese) can multiply absorption "
                          "several times over.", m.ids(tom), _helpers(owned, here, rx=FAT_SRC)))

    # 13. garlic rest
    gar = m.named(_rx(r"garlic"))
    if gar:
        out.append(_p("garlic_rest", "tip", "Chop or crush garlic, then wait about 10 minutes",
                      "Crushing lets the enzyme alliinase make allicin, the compound behind garlic's "
                      "effects. Heat destroys the enzyme, so letting it sit for about 10 minutes before it "
                      "meets the pan keeps more of it.", m.ids(gar)))

    # 14. cruciferous sulforaphane
    cru = m.kind("crucifer", CRUCIFER)
    if cru and m.all_raw(cru):
        out.append(_p("sulforaphane", "met", "Raw crucifer: myrosinase is intact",
                      "Heat inactivates myrosinase, the enzyme that makes sulforaphane from cabbage-family "
                      "vegetables. Eaten raw, or chopped and rested before a short steam, it is all there.",
                      m.ids(cru)))
    elif cru:
        if m.named(PUNGENT):
            out.append(_p("sulforaphane", "met", "Crucifer with a source of active myrosinase",
                          "Heat inactivates myrosinase, the enzyme that makes sulforaphane from cabbage-family "
                          "vegetables. Mustard, radish or arugula in the meal supplies a working one.",
                          m.ids(cru)))
        else:
            out.append(_p("sulforaphane", "tip", "Crucifers: chop and rest, or add mustard seed",
                          "Chopping and waiting about 40 minutes before cooking lets myrosinase make "
                          "sulforaphane, and a pinch of ground mustard seed or some raw radish or arugula "
                          "restores it when the vegetable is fully cooked. Light steaming (3-4 minutes) "
                          "keeps more than boiling.", m.ids(cru)))

    # 15. flax
    fl = [i for i in m.named(FLAX) if not GROUND.search(i.name)]
    if fl:
        out.append(_p("flax", "tip", "Whole flaxseed passes through; grind it",
                      "The hull of whole flaxseed resists digestion, so most of its omega-3 and lignans leave "
                      "unabsorbed. Ground flax (or flax meal) is absorbed; store it in the fridge since "
                      "the oil goes rancid.", m.ids(fl)))

    order = {"blocked": 0, "missing": 1, "met": 2, "tip": 3}
    out.sort(key=lambda p: order[p["kind"]])
    return out


ORDER_BAD = ("blocked", "missing")


def effect_of_adding(lines: list[dict], extra: dict, servings: Optional[float] = None, n_people: int = 1,
                     ctx: Optional[dict] = None, before: Optional[list] = None) -> dict:
    """What one more line does to a meal: {"fixes": [rules it solves], "blocks": [rules it trips],
    "helps": [rules that become met]} -- any food against any meal, by the same rules."""
    if before is None:
        before = for_meal(lines, servings, n_people, owned=[], ctx=ctx)
    after = for_meal(list(lines) + [extra], servings, n_people, owned=[], ctx=ctx)
    was, now = {p["id"]: p for p in before}, {p["id"]: p for p in after}
    bad = lambda p: bool(p) and p["kind"] in ORDER_BAD                      # noqa: E731
    return {"fixes": [was[i] for i in was if bad(was[i]) and not bad(now.get(i))],
            "blocks": [now[i] for i in now if bad(now[i]) and not bad(was.get(i))],
            "helps": [now[i] for i in now if now[i]["kind"] == "met" and (was.get(i) or {}).get("kind") != "met"
                      and i not in ("zinc_protein",)]}
