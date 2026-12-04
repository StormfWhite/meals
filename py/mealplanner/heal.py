"""Mends what a Dropbox conflict leaves behind in the meal data folder.

When two writers saved recipes.json / ingredients.json at once, Dropbox kept one and set the other aside
as "<name> (… conflicted copy …).json". The kept file could be missing ingredient records that a recipe
still points at -- the recipe then shows empty rows. This:

  1. puts back, from the conflicted copies, every ingredient a data file still references but
     ingredients.json lost (same id, whole record, newest copy first; only ever ADDS records), then
  2. moves the conflicted copies out of Dropbox into ~/.cache/mealplanner-conflicts/ (nothing is erased).

Run by meal-planner-heal.path the moment such a file appears; also `python3 -m mealplanner.heal [--dry]`.
"""
from __future__ import annotations

import glob
import json
import os
import shutil
import sys
import time
from pathlib import Path

from .paths import DATA_DIR

REFERRERS = ("recipes.json", "board.json", "bangers.json", "routines.json")
ARCHIVE = Path.home() / ".cache" / "mealplanner-conflicts"


def _ids_in(node, out: set) -> None:
    if isinstance(node, dict):
        v = node.get("ingredient_id")
        if isinstance(v, str):
            out.add(v)
        for x in node.values():
            _ids_in(x, out)
    elif isinstance(node, list):
        for x in node:
            _ids_in(x, out)


def conflicts(data: Path = DATA_DIR) -> list[str]:
    return sorted(glob.glob(str(data / "*conflicted copy*")), key=os.path.getmtime, reverse=True)


def missing_ingredients(data: Path = DATA_DIR) -> list[str]:
    ing = data / "ingredients.json"
    if not ing.exists():
        return []
    have = {i["id"] for i in json.loads(ing.read_text(encoding="utf-8")).get("ingredients", [])}
    used: set = set()
    for name in REFERRERS:
        p = data / name
        if p.exists():
            try:
                _ids_in(json.loads(p.read_text(encoding="utf-8")), used)
            except json.JSONDecodeError:
                pass
    return sorted(used - have)


def heal(data: Path = DATA_DIR, apply: bool = True, say=print) -> dict:
    """Returns {"restored": [...], "not_found": [...], "archived": [...]}."""
    out = {"restored": [], "not_found": [], "archived": []}
    gone = missing_ingredients(data)
    found = {}
    for f in conflicts(data):
        if "ingredients" not in Path(f).name:
            continue
        try:
            recs = {i["id"]: i for i in json.loads(Path(f).read_text(encoding="utf-8")).get("ingredients", [])}
        except (OSError, json.JSONDecodeError):
            continue
        for mid in gone:
            if mid in recs and mid not in found:
                found[mid] = recs[mid]
    for mid in gone:
        (out["restored"] if mid in found else out["not_found"]).append(mid)
        say(f"{'restore' if mid in found else 'NOT FOUND'} {mid} {found.get(mid, {}).get('name', '')!r}")
    if not apply:
        return out
    if found:
        ing = data / "ingredients.json"
        bak = ARCHIVE / time.strftime("%Y-%m-%d-%H%M%S")
        bak.mkdir(parents=True, exist_ok=True)
        shutil.copy2(ing, bak / "ingredients.json")
        doc = json.loads(ing.read_text(encoding="utf-8"))
        doc["ingredients"].extend(found.values())
        tmp = ing.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(doc, indent=2), encoding="utf-8")
        os.replace(tmp, ing)
    ARCHIVE.mkdir(parents=True, exist_ok=True)             # an id nobody has stays reported; the copies are kept either way
    for f in conflicts(data):
        dest = ARCHIVE / (time.strftime("%Y-%m-%d-%H%M%S-") + Path(f).name)
        shutil.move(f, dest)
        out["archived"].append(dest.name)
        say(f"archived {Path(f).name}")
    return out


if __name__ == "__main__":
    dry = "--dry" in sys.argv
    r = heal(apply=not dry)
    print(f"{len(r['restored'])} restored, {len(r['not_found'])} not found, {len(r['archived'])} archived" + (" (dry run)" if dry else ""))
