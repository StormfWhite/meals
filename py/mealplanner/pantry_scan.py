"""A photo of the fridge, the pantry shelf or the freezer -> rows for the Pantry to add.

Storm 2026-10-25: "take a picture and have it auto populate the data for the
freezer/pantry/fridge".

The split (code vs AI): the model only says what it SEES -- each food, how many of it, the size
printed on it (or its best guess), how full an opened one is, and where the picture looks like it
was taken. Everything else is code: the amount is built in the forms the Pantry already reads
("4 x 32 oz", "3", "2 bunch"), a name is tied to the catalog's ingredient only on an exact match
(the model is shown the catalog's names and asked to copy one when it's the same food), the same
food seen twice is one row, and the place picked in the Pantry beats the model's guess. Nothing is
added here: the rows come back to be checked and ticked in the Pantry first.

Where StudyCode is (the laptop) the model runs through its model_manager in a subprocess
(_ai_worker.py); anywhere else (jorm, where the shared server lives) jorm's own Ollama is asked
directly. The off-tailnet phone page asks the laptop through Dropbox (scan_relay.py).
"""
from __future__ import annotations

import base64
import json
import os
import re
from pathlib import Path
from typing import Optional

from . import ingredients

STUDYCODE = Path(os.environ.get("MEALPLANNER_STUDYCODE", str(Path.home() / "Documents" / "apps" / "StudyCode")))
WORKER = Path(__file__).with_name("_ai_worker.py")
TIMEOUT_S = 300
OLLAMA = os.environ.get("OLLAMA_URL", "http://127.0.0.1:11434")
VISION_MODEL = os.environ.get("MEALPLANNER_VISION_MODEL", "qwen3-vl:8b-instruct")
PLACES = ("fridge", "pantry", "freezer")
UNITS = {"can", "jar", "bag", "box", "bottle", "carton", "package", "tub", "tin", "pouch", "container",
         "bunch", "head", "block", "each", "loaf", "dozen", "stick", "bar", "packet"}

PROMPT = """\
This is a photo inside a home kitchen{place}. List every food or drink in it that someone would \
keep track of as groceries on hand.

Reply with ONLY a JSON object, no prose and no code fence:
{{"where": "fridge" | "pantry" | "freezer", "items": [{{"name": "...", "brand": "..." | null, "count": 1, "size": "32 oz" | null, \
"unit": "can" | "jar" | "bag" | "box" | "bottle" | "carton" | "package" | "tub" | "bunch" | "head" | \
"packet" | "each" | null, "left": 1.0, "read": true}}]}}

- "where": where this photo looks like it was taken (a dry shelf or cupboard is "pantry").
- "name": the food as it would be written on a grocery list, WITHOUT the brand -- "black beans" \
(not "Goya black beans"), "penne", "greek yogurt", "frozen peas", "eggs". Only a product that IS its \
brand keeps it (e.g. "Olipop"). If one of these names already kept is the same food, copy it \
exactly: {known}
- "brand": the brand printed on it ("Goya", "Barilla"), else null.
- "count": how many separate identical containers or pieces you can see (4 cans = 4).
- "size": the amount ONE of them holds, as printed on the package ("32 oz", "1 lb", "500 g", \
"64 fl oz"). Not readable: your best estimate of a normal package of it, and "read": false. Loose \
produce with no package: null.
- "unit": what one of them is when there is no size (a bunch of cilantro, a head of lettuce, \
3 lemons = "each"); else the container word. Fruit and vegetables you can count one by one are \
"each" with "count" = how many pieces (a bunch of 6 bananas = count 6, "each"); "bunch" is only \
for herbs and greens sold tied together.
- "left": for an opened container, roughly how full it is (0.5 = half); 1.0 when unopened or unsure.
- Go shelf by shelf, then the door: jars, cheese, eggs, sauces and condiments count too. Name what \
the label or the look says it is ("canned chickpeas", "green olives"); a vague "canned food" only \
when nothing about it can be read.
- Only what you can actually see. Never invent items that might be behind others. Skip non-food \
(ice, ice packs, containers with nothing identifiable in them).
- Nothing recognisable: {{"where": "...", "items": []}}.
"""


def available() -> bool:
    py = STUDYCODE / ".venv" / "bin" / "python"
    return WORKER.exists() and py.exists() and (STUDYCODE / "model_manager.py").exists()


# models on jorm that can see; any of these already loaded is used as it is
SEEING = (VISION_MODEL, "gemma4:26b-a4b-it-qat", "gemma4:12b-it-qat")


def _model() -> tuple[str, int]:
    """(model, context). jorm has one card and its night jobs keep a big model on it: asking for a different
    one waits on a swap past the time limit. A loaded one that can see is asked at its own context size
    (another size would reload it)."""
    import urllib.request
    try:
        with urllib.request.urlopen(OLLAMA + "/api/ps", timeout=5) as r:
            for m in json.load(r).get("models") or []:
                if m.get("name") in SEEING:
                    return m["name"], int(m.get("context_length") or 16384)
    except (OSError, ValueError, AttributeError):
        pass
    return VISION_MODEL, 16384


SCAN_LOG = Path(os.environ.get("MEALPLANNER_SCAN_LOG", str(Path.home() / ".cache" / "mealplanner-scans.log")))


def log_scan(**kw) -> None:
    """One JSON line per photo read (timings, sizes, errors): the thing to read first when a scan misbehaves."""
    try:
        import time
        SCAN_LOG.parent.mkdir(parents=True, exist_ok=True)
        with SCAN_LOG.open("a") as f:
            f.write(json.dumps({"t": time.strftime("%Y-%m-%d %H:%M:%S"), **kw}) + "\n")
    except OSError:
        pass


def shrink(image: bytes, max_px: int, paper: bool = False) -> bytes:
    """Fewer pixels, same sharpness where it matters. `paper`: crop to a tall pale slip (a receipt) so the
    table behind it isn't paid for in tokens. Without Pillow (the phone's browser build) the photo is as it came."""
    try:
        import io
        from PIL import Image, ImageOps
    except ImportError:
        return image
    try:
        im = ImageOps.exif_transpose(Image.open(io.BytesIO(image))).convert("RGB")
    except (OSError, ValueError):
        return image
    w, h = im.size
    if paper:
        g = im.convert("L").resize((max(1, w // 8), max(1, h // 8)))
        px = g.load()
        gw, gh = g.size
        hist, seen, thr = g.histogram(), 0, 255
        for v, n in enumerate(hist):                                 # the pale 40% of the picture
            seen += n
            if seen >= gw * gh * 0.6:
                thr = v
                break
        thr = max(150, thr)
        xs = [x for x in range(gw) for y in range(0, gh, 2) if px[x, y] >= thr]
        ys = [y for y in range(gh) for x in range(0, gw, 2) if px[x, y] >= thr]
        if xs and ys:
            # ignore stray bright specks: the 2nd..98th percentile of the pale pixels is the slip
            xs.sort(); ys.sort()
            x0, x1 = xs[int(len(xs) * .02)], xs[int(len(xs) * .98)]
            y0, y1 = ys[int(len(ys) * .02)], ys[int(len(ys) * .98)]
            bw, bh = (x1 - x0 + 1) * 8, (y1 - y0 + 1) * 8
            if bh >= bw * 1.2 and bw * bh <= w * h * 0.8:            # tall like a slip, and a real saving
                m = 24
                im = im.crop((max(0, x0 * 8 - m), max(0, y0 * 8 - m), min(w, (x1 + 1) * 8 + m), min(h, (y1 + 1) * 8 + m)))
    if im.width * im.height > max_px:
        k = (max_px / (im.width * im.height)) ** 0.5
        im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    out = io.BytesIO()
    im.save(out, "JPEG", quality=88)
    return out.getvalue()


def image_tokens(image: bytes) -> int:
    """About what the vision model spends on this picture (one token per 32x32 px, never under 1024)."""
    try:
        import io
        from PIL import Image
        w, h = Image.open(io.BytesIO(image)).size
        return max(1024, (w * h) // 1024)
    except Exception:
        return 4000


def _ollama(image: bytes, prompt: str, num_predict: int = 2500, on_text=None) -> str:
    import time
    import urllib.error
    import urllib.request
    model, ctx = _model()
    need = image_tokens(image) + int(len(prompt) / 3.2) + num_predict + 200
    if ctx < need:                                       # a loaded-small model can't take this: ask at a size that can
        ctx = 1 << (need - 1).bit_length()
    t0 = time.time()
    info = {"model": model, "ctx": ctx, "need": need, "img_tokens": image_tokens(image), "prompt_chars": len(prompt)}
    for attempt in (1, 2):
        body = {"model": model, "stream": bool(on_text), "format": "json", "think": False,
                "messages": [{"role": "user", "content": prompt, "images": [base64.b64encode(image).decode()]}],
                "options": {"temperature": 0, "num_ctx": ctx, "num_predict": num_predict}}
        req = urllib.request.Request(OLLAMA + "/api/chat", json.dumps(body).encode(), {"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:
                if on_text is None:
                    ans = json.load(r)
                else:                                    # one JSON object a line, the last with the timings
                    text, ans = "", {}
                    for chunk in r:
                        ans = json.loads(chunk)
                        if ans.get("error"):
                            raise ValueError(ans["error"])
                        piece = (ans.get("message") or {}).get("content") or ""
                        text += piece
                        if "}" in piece:
                            on_text(text)
                    ans["message"] = {"content": text}
            info.update(secs=round(time.time() - t0, 1), attempt=attempt,
                        load_s=round(ans.get("load_duration", 0) / 1e9, 1),
                        prompt_tokens=ans.get("prompt_eval_count"), out_tokens=ans.get("eval_count"))
            log_scan(ok=True, **info)
            return ans["message"]["content"]
        except urllib.error.HTTPError as e:
            detail = ""
            try:
                detail = e.read().decode("utf-8", "replace")[:200]
            except OSError:
                pass
            if attempt == 1 and e.code == 400 and "context" in detail:
                ctx *= 2                                 # it still didn't fit: once more, bigger
                continue
            log_scan(ok=False, error=f"HTTP {e.code} {detail}", secs=round(time.time() - t0, 1), **info)
            raise RuntimeError("jorm's photo reader is busy — try again in a minute")
        except (OSError, ValueError, KeyError) as e:
            log_scan(ok=False, error=str(e)[:200], secs=round(time.time() - t0, 1), **info)
            raise RuntimeError("jorm's photo reader didn't answer — try again in a minute")
    raise RuntimeError("the photo reader didn't answer")


def _known_names() -> list[str]:
    names = sorted({i["name"] for i in ingredients.list_ingredients() if not i.get("made")}, key=str.lower)
    return names[:400]


def _ask(image: bytes, prompt: str, mime: str, num_predict: int = 2500, on_text=None) -> str:
    import subprocess           # here, not at the top: the phone runs this package in the browser
    if not available():
        return _ollama(image, prompt, num_predict, on_text)
    req = json.dumps({"prompt": prompt, "image_b64": base64.b64encode(image).decode(), "mime": mime})
    try:
        out = subprocess.run([str(STUDYCODE / ".venv" / "bin" / "python"), str(WORKER)], input=req,
                             capture_output=True, text=True, timeout=TIMEOUT_S, cwd=str(STUDYCODE))
    except subprocess.TimeoutExpired:
        raise RuntimeError("the photo took too long to read")
    for line in reversed(out.stdout.strip().splitlines()):
        if line.strip().startswith("{"):
            try:
                ans = json.loads(line)
            except json.JSONDecodeError:
                continue
            if ans.get("ok"):
                return ans["text"]
            raise RuntimeError(ans.get("error") or "the model didn't answer")
    raise RuntimeError("the photo reader didn't answer" + (f" ({out.stderr.strip().splitlines()[-1][:160]})"
                                                           if out.stderr.strip() else ""))


def _json(text: str) -> Optional[dict]:
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end < start:
        return None
    try:
        data = json.loads(text[start:end + 1])
    except json.JSONDecodeError:
        return None
    return data if isinstance(data, dict) else None


def items_so_far(text: str) -> list[dict]:
    """The finished objects of the "items" list in an answer that is still being written."""
    m = re.search(r'"items"\s*:\s*\[', text)
    if not m:
        return []
    out, depth, start, quoted, escaped = [], 0, None, False, False
    for i in range(m.end(), len(text)):
        c = text[i]
        if quoted:
            escaped, quoted = (c == "\\" and not escaped), not (c == '"' and not escaped)
        elif c == '"':
            quoted = True
        elif c == "{":
            if not depth:
                start = i
            depth += 1
        elif c == "}":
            depth -= 1
            if not depth:
                try:
                    out.append(json.loads(text[start:i + 1]))
                except json.JSONDecodeError:
                    pass
        elif c == "]" and not depth:
            break
    return out


def _num(v, default: float) -> float:
    try:
        n = float(v)
    except (TypeError, ValueError):
        return default
    return n if n > 0 else default


def _fmt(n: float) -> str:
    return f"{round(n * 4) / 4:g}"


def _size(text) -> Optional[str]:
    """ "32 oz" / "32oz" / "1 lb." -> "32 oz"; anything the Pantry couldn't weigh -> None."""
    from . import stock
    t = str(text or "").strip().lower().replace("ounces", "oz").replace("ounce", "oz")
    if not t or not stock.size_g(t):
        return None
    return stock.size_text(t)


def qty_text(item: dict) -> str:
    """The amount in the words the Pantry's qty box takes (stock.text_to_g)."""
    count = _num(item.get("count"), 1.0)
    left = min(1.0, _num(item.get("left"), 1.0))
    size = _size(item.get("size"))
    unit = str(item.get("unit") or "").strip().lower()
    if unit == "bunch" and count > 3:
        unit = "each"        # "6 bunch" of bananas is 6 bananas: nobody keeps 6 bunches of cilantro
    if size:
        n = count * left
        return size if abs(n - 1) < 0.01 else f"{_fmt(n)} x {size}"
    n = count * left
    if unit in UNITS and unit not in ("each", "can", "jar", "bottle", "box", "carton", "package", "tub",
                                      "tin", "pouch", "container", "bag"):
        return f"{_fmt(n)} {unit}"
    if unit == "each" and n >= 20:
        return f"{_fmt(n)} each"            # a bare "24" in the Pantry's box would be 24 grams
    return _fmt(n)


def _key(name: str) -> str:
    n = re.sub(r"[^a-z0-9 ]", "", name.lower()).strip()
    return re.sub(r"(ies|es|s)$", "", n)


def rows(data: dict, where: Optional[str]) -> list[dict]:
    """The model's items -> Pantry rows: catalog match by name, one row per food, a place each."""
    seen_where = data.get("where") if data.get("where") in PLACES else None
    by_key = {}
    for ing in ingredients.list_ingredients():
        by_key.setdefault(_key(ing["name"]), ing)
    out: dict[str, dict] = {}
    for item in data.get("items") or []:
        if not isinstance(item, dict):
            continue
        name = re.sub(r"\s+", " ", str(item.get("name") or "")).strip()
        brand = re.sub(r"\s+", " ", str(item.get("brand") or "")).strip()
        if brand and name.lower().startswith(brand.lower() + " "):
            name = name[len(brand) + 1:]                    # "Goya black beans" -> "black beans"
        if not name or len(name) > 60:
            continue
        match = by_key.get(_key(name))
        k = match["id"] if match else _key(name)
        row = {"name": match["name"] if match else name, "ingredient_id": match["id"] if match else None,
               "qty": qty_text(item), "where": where or seen_where,
               "estimated": bool(_size(item.get("size"))) and item.get("read") is False}
        if k in out and re.fullmatch(r"[\d.]+", out[k]["qty"]) and re.fullmatch(r"[\d.]+", row["qty"]):
            out[k]["qty"] = _fmt(float(out[k]["qty"]) + float(row["qty"]))    # the same food seen twice
            continue
        while k in out:                                     # two sizes of it: a row each
            k += "+"
        out[k] = row
    return list(out.values())


def scan(image: bytes, where: Optional[str] = None, mime: str = "image/jpeg") -> dict:
    where = where if where in PLACES else None
    place = {"fridge": " (the fridge)", "pantry": " (a dry pantry shelf)", "freezer": " (the freezer)"}.get(where, "")
    known = ", ".join(f'"{n}"' for n in _known_names()) or "(none yet)"
    text = _ask(shrink(image, 1_200_000), PROMPT.format(place=place, known=known), mime, 4000)
    data = _json(text)
    if data is None:
        raise RuntimeError("the model's answer wasn't readable")
    return {"where": where or (data.get("where") if data.get("where") in PLACES else None),
            "items": rows(data, where)}


def decode_image(data_url: str) -> tuple[bytes, str]:
    head, _, b64 = (data_url or "").partition(",")
    if not b64:
        head, b64 = "", data_url or ""
    mime = re.search(r"data:([\w/+.-]+)", head)
    return base64.b64decode(b64), (mime.group(1) if mime else "image/jpeg")
