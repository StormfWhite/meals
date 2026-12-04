"""Recipes handed over by the Recipes app, taken in the moment they land.

The Recipes app drops files in DATA_DIR/inbox: `*.txt` = a recipe to add (read like a note), `*.json`
= a star / delete made over there. They used to be picked up only by an open Meal Planner window,
every 20 seconds, one slow lookup at a time. Now meal-planner-inbox.path runs this the instant the
folder isn't empty (nothing stays running), and a running app calls the same `run_once()` -- one
implementation, and a file is CLAIMED by renaming it first so two takers never both import it.

The recipe is saved at once with its ingredients as plain names; the USDA matching (nutrition, portions,
which list they go on) follows afterwards, so the recipe is usable straight away.
"""
from __future__ import annotations

import json
import logging
import os
import re
import time
from pathlib import Path
from typing import Optional

from . import bangers, board, canon, ingredients, recipe_import, recipe_type, recipes
from .paths import DATA_DIR

INBOX = DATA_DIR / "inbox"
log = logging.getLogger("meal-planner-inbox")


def norm_url(u: str) -> str:
    return re.sub(r"[?#].*$", "", (u or "").strip().lower()).rstrip("/")


def find_recipe(url: str, name: str) -> Optional[dict]:
    """The Recipes app's recipe in ours: by its page address, else by name."""
    all_ = recipes.list_recipes()
    if url:
        hit = next((r for r in all_ if norm_url(r.get("source_url", "")) == norm_url(url)), None)
        if hit:
            return hit
    return next((r for r in all_ if name and r["name"].strip().lower() == name.strip().lower()), None)


def apply_ops(d: Path) -> int:
    """Stars and deletes made in the Recipes app (inbox/*.json). An op whose recipe hasn't arrived
    yet (its .txt comes separately) waits for a later pass, and is dropped after a day."""
    n = 0
    for f in sorted(d.glob("*.json")):
        try:
            op = json.loads(f.read_text(encoding="utf-8"))
        except Exception:
            f.unlink(missing_ok=True)
            continue
        if op.get("op") == "restore":            # Undo of a delete made in the Recipes app
            got = recipes.restore(url=op.get("url", ""), name=op.get("name", ""))
            if got:
                bangers.restore(got["bangers"])
            f.unlink(missing_ok=True)
            n += 1
            continue
        rec = find_recipe(op.get("url", ""), op.get("name", ""))
        if rec is None:
            if time.time() - f.stat().st_mtime > 86400 or op.get("op") == "delete":
                f.unlink(missing_ok=True)        # nothing to delete / too old to wait for
            continue
        kind = op.get("op")
        if kind == "delete":
            gone = [b for b in bangers.list_bangers() if b["recipe_id"] == rec["id"]]
            for b in gone:
                bangers.delete(b["id"])
            recipes.delete(rec["id"], gone)
        elif kind == "stars":                    # the full set of meals this recipe is a banger for
            want = {m for m in op.get("meals", []) if m in board.MEALS}
            have = {b["meal"]: b for b in bangers.list_bangers() if b["recipe_id"] == rec["id"]}
            for m in want - set(have):
                bangers.add(m, rec["id"])
            for m in set(have) - want:
                bangers.delete(have[m]["id"])
        f.unlink(missing_ok=True)
        n += 1
    return n


def import_text(text: str, resolve_later: bool = False) -> Optional[str]:
    """One shared recipe into the list. Returns its name (also when it was already here), None when
    there was nothing to read. Never overwrites or duplicates: the same name, or the same source page
    even after a rename, keeps whatever was edited -- the Recipes app only ever adds."""
    parsed = recipe_import.parse_note(text)
    name = (parsed.get("name") or "").strip()
    if not name:
        return None
    link = (re.findall(r"https?://\S+", text) or [""])[-1]
    if find_recipe(link, name):
        return name
    by_name = {(i.get("name") or "").lower(): i for i in ingredients.list_ingredients()}
    rows, fresh = [], []
    for it in parsed.get("ingredients", []):
        if re.match(r"\s*https?://", it.get("name") or ""):
            continue                              # the source link, not an ingredient
        unit = it.get("unit") or "each"
        nm = canon.canon(it["name"])                  # "Kosher salt" / "fine sea salt" -> salt: one entry per thing
        ing = by_name.get(nm.lower())
        if ing is None:
            ing = ingredients.add(nm, canon.category_for(nm) or "other", unit, {}, None, None)
            by_name[nm.lower()] = ing
            fresh.append(ing["id"])
        rows.append({"ingredient_id": ing["id"], "qty": it.get("qty") or 0, "unit": unit, "note": it.get("note") or "",
                     "group": it.get("group") or ""})
    recipe = recipes.add(name, 4, rows, ["shared", recipe_type.guess(name)], parsed.get("notes") or "")
    if link:
        recipes.update(recipe["id"], source_url=link)
    def _resolve():
        for ing_id in fresh:                      # the USDA match, now that the recipe is already usable
            try:
                ingredients.resolve_usda(ing_id)
            except Exception as e:                # no confident match / offline: it still plans and shops fine
                log.info("no USDA match for %s: %s", ing_id, e)
    if resolve_later and fresh:                   # answer at once; the lookups (~a minute) finish in the background
        try:
            import threading
            threading.Thread(target=_resolve, daemon=True, name="inbox-usda").start()
        except Exception:                         # no threads (the phone's in-browser Python): do them now
            _resolve()
    else:
        _resolve()
    return name


def run_once() -> int:
    """Everything in the inbox, now. Returns how many recipes were added / ops applied."""
    if not INBOX.exists():
        return 0
    done = apply_ops(INBOX)
    for f in sorted(INBOX.glob("*.txt")):
        claim = f.with_suffix(".txt.taking")
        try:
            os.rename(f, claim)                   # whoever renames it first owns it
        except OSError:
            continue
        try:
            if import_text(claim.read_text(encoding="utf-8", errors="replace")) is not None:
                done += 1
        except Exception:
            log.exception("could not import %s", f.name)
            os.rename(claim, f)                   # leave it for the next pass
            continue
        claim.unlink(missing_ok=True)
    return done


def run_cli() -> int:
    """What meal-planner-inbox.service runs on the laptop.

    While jorm's server is up it is the ONLY writer of the shared data: importing here too made two
    writers save recipes.json + ingredients.json at once and Dropbox set one side's records aside as a
    "conflicted copy" (11 ingredients vanished from a recipe, 2026-11-21). So with jorm up this only
    nudges jorm's own /api/inbox to take in the files (Dropbox delivers them to it), retrying while
    they sit unsynced. Only when jorm is unreachable does it import here, as before."""
    from . import shared
    if not shared.up():
        return run_once()
    for _ in range(18):                                    # ~3 min for Dropbox to hand the files over
        if not INBOX.exists() or not (list(INBOX.glob("*.txt")) + list(INBOX.glob("*.json"))):
            break
        try:
            shared.get("/api/inbox")
        except Exception as e:                             # noqa: BLE001 - jorm busy/restarting: try again
            log.info("jorm didn't answer: %s", e)
        time.sleep(10)
    return 0


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    print(run_cli())
