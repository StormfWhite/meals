/* One meal on the plan: a name line (with a dropdown of past meals at that
 * slot) and under it one small line per ingredient — amount on the left,
 * a note column that stays tiny until you type in it, and that line's
 * stats on the right. A running total sits in the meal's header.
 *
 * There is no Save button and no modal. A block persists itself on
 * `change` (blur / Enter / picking from the dropdown), which is also the
 * only moment it's allowed to mint a new ingredient — committing on every
 * keystroke would create an ingredient called "chick" on the way to
 * "chicken". Live stats are the opposite: they refresh on `input`,
 * debounced, and simply skip any row whose name isn't in the catalog yet,
 * so nothing is written to disk just to show a number.
 *
 * The block never redraws itself after a commit (that would eat the
 * caret mid-edit) — it patches its own header/stats and hands the updated
 * week back to the host, which owns the day and week rollups.
 */
/* The last numbers each meal block had, kept so the day's bars are there in the very first frame of a draw
 * (Storm 2026-11-03: "not load in the progress bars later but instantly on load"). Valid only for the same lines. */
let _mbPvMap = null, _mbPvTimer = null;
const _mbPv = () => {
  if (!_mbPvMap) { try { _mbPvMap = JSON.parse(localStorage.getItem("meals.v1.pv") || "{}"); } catch (e) { _mbPvMap = {}; } }
  return _mbPvMap;
};
const _mbPvSave = (key, sig, preview) => {
  const m = _mbPv();
  delete m[key];
  m[key] = { sig, preview };
  Object.keys(m).slice(0, -140).forEach(k => delete m[k]);
  clearTimeout(_mbPvTimer);
  _mbPvTimer = setTimeout(() => { try { localStorage.setItem("meals.v1.pv", JSON.stringify(m)); } catch (e) {} }, 1500);
};
const _mbInsideOpen = new Set();   // bulk-made ingredients whose insides are unfolded in meal rows
window.App = window.App || {};

const MB_LABELS = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner" };
const MB_ICONS = {
  breakfast: '<path d="M17 8h1a4 4 0 1 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/><path d="M6 1v3M10 1v3M14 1v3"/>',
  lunch: '<path d="M11 2v20"/><path d="M18 2v9a4 4 0 0 1-8 0V2"/><path d="M18 2v20"/><path d="M6 2v6a3 3 0 0 0 3 3"/><path d="M6 2v20"/>',
  dinner: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>',
};
const MB_STAR = '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9Z"/>';
const MB_SWAP = '<path d="M7 7h13"/><path d="M16 3l4 4-4 4"/><path d="M17 17H4"/><path d="M8 13l-4 4 4 4"/>';
const MB_REPEAT = '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>';
// where a recipe came from: an open book (a web page or a cookbook photo)
const MB_BOOK = '<path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2Z"/><path d="M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7Z"/>';
const MB_LINK = '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>';
const MB_OPEN = '<path d="M15 3h6v6M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>';
const MB_CAMERA = '<path d="M3 8a2 2 0 0 1 2-2h2l2-3h6l2 3h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><circle cx="12" cy="13" r="4"/>';
// whose meal: one person / everyone
const MB_PERSON = '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>';
const MB_PEOPLE = '<circle cx="9" cy="8" r="3.5"/><path d="M2 20a7 7 0 0 1 14 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 13.5a7 7 0 0 1 4 6.5"/>';
// making it in bulk: stacked containers
const MB_BULK = '<rect x="4" y="3" width="16" height="6" rx="1.5"/><rect x="4" y="11" width="16" height="4" rx="1.5"/><rect x="4" y="17" width="16" height="4" rx="1.5"/>';
const MB_FLAME = '<path d="M12 22a7 7 0 0 0 7-7c0-4-3-6-4-10-2 2-3 4-3 6-1-1-2-2-2-4-2 2-5 5-5 8a7 7 0 0 0 7 7Z"/>';
const MB_LEAF = '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10Z"/><path d="M2 21c0-3 1.9-5.3 5-6"/>';
// a line's raw/cooked icon: "" (worked out) -> raw -> steamed -> boiled -> sauteed -> roasted -> back (cooking.py TAP_CYCLE)
const MB_COOK_CYCLE = ["", "raw", "steamed", "boiled", "simmered", "sauteed", "roasted"];   // boiled = drained; simmered = in the soup you eat
const MB_ALWAYS_COOKED = ["lentil", "bean", "chickpea", "pasta", "rice", "grain", "egg", "potato", "sweetpotato"];     // cooking.py switchable()
const MB_COOK_WHY = { tap: "you set it", meal: "the meal's heat button", recipe: "worked out from the recipe", words: "its name or note says so",
  steps: "the recipe's steps say so", "meal type": "from the kind of dish it is", food: "the usual for this food" };
const MB_WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

App.mealBlock = {
  create(host, date, meal, index = 0) {
    // Index 0 keeps the original key form -- see board.py's parse_slot_key.
    const key = index ? `${date}:${meal}~${index}` : `${date}:${meal}`;
    let matchedRecipe = null;
    let ownRecipe = false;   // this block minted the recipe, so edits belong to the recipe itself
    let mintedId = null;     // ...and which one, so a name still being typed renames it instead of leaving a trail of "Cha", "Chana"…
    let dirty = false;
    let previewTimer = null;
    let totals = null;

    const el = App.el(`
      <section class="mb" data-meal="${meal}" data-key="${App.esc(key)}">
        <header class="mb-head" draggable="true" title="Drag onto another meal to swap them">
          ${index ? '<span class="mb-also" title="A second meal at this slot">+</span>' : App.icon(MB_ICONS[meal])}
          <span class="mb-label">${index ? "Also" : MB_LABELS[meal]}</span>
          <button class="mb-who" hidden></button>
          <button class="mb-cookall" hidden></button>
          <span class="mb-total num"></span>
          <button class="mb-info" hidden title="What this day is short of, and what to add here">${App.icon('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.01"/>')}</button>
        </header>
        <div class="mb-name-row">
          <input class="mb-name" autocomplete="off" placeholder="${MB_LABELS[meal]}…" spellcheck="false">
          <input class="mb-serv num" type="number" min="0.5" step="0.5" title="Servings — 1: the lines are the whole pot, shared · 2: the lines are one person's, made twice" value="1">
          <button class="icon-btn mb-source" title="Recipe: a link or a cookbook photo">${App.icon(MB_BOOK)}</button>
          <button class="icon-btn mb-banger" title="Add to Bangers">${App.icon(MB_STAR)}</button>
          <button class="icon-btn mb-swap" title="Swap this meal with another day's">${App.icon(MB_SWAP)}</button>
          <button class="icon-btn mb-repeat" title="Repeat this meal every week">${App.icon(MB_REPEAT)}</button>
          <button class="icon-btn mb-clear" title="${index ? "Remove this meal" : "Clear this meal"}">${App.icon('<path d="M18 6 6 18M6 6l12 12"/>')}</button>
        </div>
        <div class="mb-link"></div>
        <div class="mb-sum" draggable="true" title="Click to edit · drag onto another meal to swap"></div>
        <button class="icon-btn mb-adding" title="Add an ingredient">${App.icon('<path d="M12 5v14M5 12h14"/>')}</button>
        <div class="mb-rows"></div>
        <div class="mb-foot"></div>
      </section>
    `);

    const nameInput = el.querySelector(".mb-name");
    // Meal-name dropdown: learned order; swiping a row away retires that suggestion
    // (the recipe and its history stay; it just stops being offered).
    App.ingSuggest.attach(nameInput, {
      // a meal that's already in (its name is a saved meal) doesn't pop the list back up
      settled: (input) => !!recipeByName(input.value),
      doneOnFocus: (input) => !!input.value.trim(),
      // this meal's usual ones first (learned order), then every other saved meal
      local: () => {
        // what's been made in bulk and is still there comes first: picking one eats from it
        const pots = host.pots().map(p => ({ name: p.name, pot: true,
          reason: Object.entries(p.have).map(([where, h]) => `${where} · ${h.text}`).join(", ") }));
        const made = new Set(pots.map(p => p.name.toLowerCase()));
        const own = host.optionsFor(meal).filter(o => !made.has((o.name || "").toLowerCase()));
        const have = new Set(own.map(o => (o.name || "").toLowerCase()));
        return pots.concat(own, (host.recipes || []).filter(r => r.name && !r.hide_suggest && !have.has((r.name || "").toLowerCase()) && !made.has(r.name.toLowerCase()))
          .map(r => ({ name: r.name, recipe_id: r.id })));
      },
      onDelete: (item) => item.pot ? null : host.hideOption(meal, item),
      onPick: (item) => { if (item.pot) setTimeout(() => eatFromPot().catch(err => App.toast(err.message)), 0); },
    });
    const eatFromPot = async () => {
      markDirty();
      await commit();                     // the meal has to be planned before it can take from the pot
      host.onWeekChanged(await App.api(`/api/board/${host.weekFor(key)}/slots/${key}/take`, { method: "PUT", body: { text: "" } }));
      draw();
      refreshStats();
    };
    // Enter / Tab finish a meal name that's been started ("eggpl" -> "Eggplant parm"), never swap one
    nameInput.addEventListener("keydown", (e) => {
      if ((e.key !== "Enter" && e.key !== "Tab") || e.shiftKey) return;
      const filled = App.ingSuggest.takeActive(nameInput);
      if (e.key === "Enter") {
        e.preventDefault();
        const first = rowsWrap.querySelector(".mb-ing");
        if (first) first.focus();
      } else if (filled) {
        nameInput.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    const servInput = el.querySelector(".mb-serv");
    const rowsWrap = el.querySelector(".mb-rows");
    const linkWrap = el.querySelector(".mb-link");
    const footWrap = el.querySelector(".mb-foot");
    let sources = host.cachedSources ? host.cachedSources(key) : null;   // what the last look said: the icons show at once, not after a round trip
    // this slot's entry from /api/board/{week}/sources (stock.slot_sources)
    const totalEl = el.querySelector(".mb-total");

    // ── reading the DOM ──────────────────────────────────────────────
    const slot = () => host.getWeek().slots[key] || null;

    const recipeByName = (name) => {
      const t = (name || "").trim().toLowerCase();
      if (!t) return null;
      const opt = host.optionsFor(meal).find(o => (o.name || "").toLowerCase() === t);
      const byOption = opt ? host.recipes.find(r => r.id === opt.recipe_id) : null;
      return byOption || host.recipes.find(r => (r.name || "").toLowerCase() === t) || null;
    };

    const ingredientByName = (name) => {
      const t = (name || "").trim().toLowerCase();
      if (!t) return null;
      return host.ingredients.find(i => (i.name || "").toLowerCase() === t) || null;
    };

    const readRows = () => Array.from(rowsWrap.children).map(row => ({
      el: row,
      name: row.querySelector(".mb-ing").value.trim(),
      amount: row.querySelector(".mb-amt").value.trim(),
      note: row.querySelector(".mb-note").value.trim(),
    })).filter(r => r.name || r.amount || r.note);

    // Rows the stats endpoint can actually price: a known ingredient and a
    // real quantity. `applyPreview` walks the DOM with this exact same
    // filter — if the two ever drift, every row's stat shifts by one.
    const priceable = (r) => {
      const ing = ingredientByName(r.name);
      if (!ing) return null;
      const amt = _mbParseAmount(r.amount);
      if (!amt || !amt.qty) return null;
      const cook = (r.el && r.el.dataset.cook) || r.cook || "";
      return cook ? { ingredient_id: ing.id, qty: amt.qty, unit: _mbUnit(amt, ing), cook }
                  : { ingredient_id: ing.id, qty: amt.qty, unit: _mbUnit(amt, ing) };
    };

    // what raw / cooked is judged against: this meal's name, recipe (its steps) and "all cooked" switch
    const cookAllOf = () => (slot() && slot().cook_all) || "";
    const ctx = () => {
      const r = recipeByName(nameInput.value);
      const c = { name: nameInput.value.trim() };
      if (r) c.recipe_id = r.id;
      if (cookAllOf()) c.cook_all = cookAllOf();
      return c;
    };

    const knownRows = () => readRows().map(priceable).filter(Boolean);

    /* Which list this line will be bought on. Everything typed here ends
     * up on one of the two, so the line says which one rather than making
     * you go and look: a coloured edge, no width spent, with the reason in
     * the tooltip. Unknown until the ingredient is in the catalog. */
    const markDestination = (row) => {
      const ing = ingredientByName(row.querySelector(".mb-ing").value);
      if (paintSource(row, ing)) return;
      const dest = ing ? ing.shop_list : null;
      row.classList.toggle("to-market", dest === "market");
      row.classList.toggle("to-grocery", dest === "grocery");
      row.title = dest === "market" ? "goes on the farmer's market list"
        : dest === "grocery" ? "goes on the grocery list" : "";
    };

    /* Where the line comes from (Storm 2026-10-22: lines should "say they are taking from the
     * pantry or fridge or freezer"): an icon before the stats -- fridge, jar, snowflake, or the
     * cart / basket for what still has to be bought (ticked off = bought). Worked out by the
     * server walking the week's meals in order out of what's on hand, so the lines add up to
     * the list. The edge takes the same colour. False = nothing known yet. */
    const paintSource = (row, ing) => {
      const old = row.querySelector(".mb-from");
      if (old) old.remove();
      row.classList.remove("from-fridge", "from-pantry", "from-freezer");
      const line = ing && sources && sources.lines ? sources.lines[ing.id] : null;
      if (!line) return false;
      const icons = [], says = [];
      Object.entries(line.from).sort((a, b) => b[1] - a[1]).forEach(([where, g]) => {
        icons.push(`<span class="where-${where}">${App.icon(GP_PLACES[where][0])}</span>`);
        const amt = line.from_text[where];
        says.push(`${amt ? amt + " " : ""}from the ${where === "pantry" ? "pantry" : where}`);
      });
      if (line.short_g && line.list === "make") {
        // made in bulk (bulk.js): not bought -- there isn't enough of the pot left
        icons.push(`<span class="to-make">${App.icon(GP_POT)}</span>`);
        says.push(`${line.short_text ? line.short_text + " " : ""}more to make in bulk`);
      } else if (line.short_g) {
        const market = line.list === "market";
        icons.push(`<span class="${line.bought ? "bought" : market ? "to-market" : "to-grocery"}">${App.icon(market ? GP_BASKET : GP_CART)}</span>`);
        const amt = line.short_text && line.short_g > 0.01 ? line.short_text + " " : "";
        says.push(line.bought ? `${amt}bought` : `${amt}on the ${market ? "farmer's market" : "grocery"} list`);
      }
      const main = Object.keys(line.from).sort((a, b) => line.from[b] - line.from[a])[0];
      row.classList.remove("to-market", "to-grocery");
      if (main) row.classList.add("from-" + main);
      else if (line.list !== "make") row.classList.add(line.list === "market" ? "to-market" : "to-grocery");
      row.title = says.join(" · ");
      const badge = App.el(`<span class="mb-from" title="${App.esc(row.title)}">${icons.slice(0, 2).join("")}</span>`);
      row.insertBefore(badge, row.querySelector(".mb-stat"));
      return true;
    };

    /* Whose meal (Storm 2026-10-23: "some we could designate to joanna or to me like extra
     * meals"): everyone's by default, split evenly; a tap makes it one person's, then the next
     * person's, then everyone's again. Nutrition counts it for them alone (gaps.py, household.portion). */
    const whoBtn = el.querySelector(".mb-who");
    const eaters = () => (slot() && slot().eaters) || null;
    const drawWho = () => {
      const people = host.members();
      const mine = eaters();
      whoBtn.hidden = people.length < 2 || !slot();
      const names = mine ? people.filter(m => mine.includes(m.id)).map(m => m.name) : [];
      whoBtn.classList.toggle("on", names.length > 0);
      whoBtn.innerHTML = `${App.icon(names.length ? MB_PERSON : MB_PEOPLE)}${names.length ? `<span>${App.esc(names.join(" & "))}</span>` : ""}`;
      whoBtn.title = names.length ? `${names.join(" & ")}'s — tap for the next person` : "Everyone's, split evenly — tap to make it one person's";
    };
    whoBtn.addEventListener("click", async () => {
      const people = host.members(), mine = eaters();
      const at = mine && mine.length === 1 ? people.findIndex(m => m.id === mine[0]) : -1;
      const next = at + 1 < people.length ? [people[at + 1].id] : [];
      try {
        host.onWeekChanged(await App.api(`/api/board/${host.weekFor(key)}/slots/${key}/eaters`,
          { method: "PUT", body: { member_ids: next } }));
        drawWho();
        if (lastPreview) applyPreview(lastPreview);
        host.onStatsChanged();
      } catch (err) { App.toast(err.message); }
    });

    const applySources = (entry) => {
      const wasServed = !!(sources && sources.served);
      sources = entry || null;
      if (wasServed !== !!(sources && sources.served) && lastPreview) { applyPreview(lastPreview); host.onStatsChanged(); }
      drawWho();
      drawCookAll();
      el.classList.toggle("served", !!(sources && sources.served));
      Array.from(rowsWrap.children).forEach(markDestination);
      drawLink();
      drawFoot();
    };

    // ── drawing ──────────────────────────────────────────────────────
    const makeRow = (item) => {
      const ing = item ? host.ingredients.find(i => i.id === item.ingredient_id) : null;
      const row = App.el(`
        <div class="mb-row">
          <input class="mb-ing" placeholder="ingredient" spellcheck="false" autocomplete="off" value="${item ? App.esc(ing ? ing.name : "") : ""}">
          <input class="mb-amt num" placeholder="amt" value="${item ? App.esc(_mbFormatAmount(item.qty, item.unit)) : ""}">
          <input class="mb-note ${item && item.note ? "has-note" : ""}" placeholder="…" title="Note" value="${item ? App.esc(item.note || "") : ""}">
          <button class="mb-cook" hidden tabindex="-1"></button>
          <span class="mb-stat num"></span>
          <button class="icon-btn mb-row-x" title="Remove line" tabindex="-1">${App.icon('<path d="M18 6 6 18M6 6l12 12"/>')}</button>
        </div>
      `);
      row.dataset.group = (item && item.group) || "";
      row.dataset.cook = (item && item.cook) || "";          // only what was tapped; the rest is worked out by the server
      row.querySelector(".mb-cook").addEventListener("click", () => {
        const at = MB_COOK_CYCLE.indexOf(row.dataset.cook);
        row.dataset.cook = MB_COOK_CYCLE[(at + 1) % MB_COOK_CYCLE.length];
        markDirty();
        commit().catch(() => {});
        refreshStats();
      });
      const note = row.querySelector(".mb-note");
      note.addEventListener("input", () => note.classList.toggle("has-note", note.value.trim() !== ""));
      markDestination(row);
      row.querySelector(".mb-ing").addEventListener("change", () => markDestination(row));
      // the kcal number opens the ingredient's full nutrition + absorption pairings
      const statBtn = row.querySelector(".mb-stat");
      statBtn.addEventListener("click", () => {
        const q = priceable({ name: row.querySelector(".mb-ing").value.trim(), amount: row.querySelector(".mb-amt").value.trim(),
          cook: row.dataset.cook || "" });          // the popout judges the line as it is tapped, same as its pairings
        if (!q || !statBtn.textContent) return;
        App.nutPop.open(statBtn, { ...q, ctx: ctx(), eaters: eaters(), servings: portions(), meal_lines: knownRows(),
          amountText: row.querySelector(".mb-amt").value.trim() });
      });
      const removeRow = () => {
        const parent = row.parentNode, next = row.nextSibling;
        const name = row.querySelector(".mb-ing").value.trim();
        row.remove();
        ensureBlankRow();
        App.paintGroups(rowsWrap);
        markDirty();
        commit();
        if (name && parent) App.undoToast(`${name} removed`, async () => {
          row.style.transform = ""; row.style.opacity = "";
          parent.insertBefore(row, next && next.parentNode === parent ? next : null);
          ensureBlankRow(); App.paintGroups(rowsWrap); markDirty();
          await commit();
          host.reloadWeek();      // the screen may have been redrawn since: draw the day again from what was just saved
        });
      };
      row.querySelector(".mb-row-x").addEventListener("click", removeRow);
      // on a phone: swipe the line away (the ✕ is hover-only); the blank line at the end stays put
      App.swipeAway(row, removeRow, { wrap: false, can: () => row.querySelector(".mb-ing").value.trim() !== "" });
      row.addEventListener("keydown", (e) => onRowKey(e, row));

      // The learned dropdown: ranked by what actually gets cooked, told
      // which meal this is and what's already on the block so it can offer
      // the thing that usually comes next (see suggest.py).
      App.ingSuggest.attach(row.querySelector(".mb-ing"), {
        doneOnFocus: (input) => !!ingredientByName(input.value),   // a line that's already an ingredient
        context: () => ({
          meal,
          meal_name: nameInput.value.trim(),
          week: host.listWeek(),
          used: readRows()
            .filter(r => r.el !== row)
            .map(r => { const k = ingredientByName(r.name); return k ? k.id : null; })
            .filter(Boolean),
        }),
        // × on a suggestion: a typo or a one-off goes away (deleted if nothing uses it)
        onDelete: async (item) => {
          const res = await App.api(`/api/ingredients/${item.id}/forget`, { method: "POST" });
          if (res.deleted) host.ingredients.splice(host.ingredients.findIndex(i => i.id === item.id) >>> 0, 1);
          App.toast(res.deleted ? `${item.name} deleted` : `${item.name} won't be suggested`);
        },
        onPick: (item) => {
          // The usual amount is shown, never filled in -- a quantity nobody
          // typed must not reach the plan or the grocery list.
          const amt = row.querySelector(".mb-amt");
          amt.placeholder = item.typical ? item.typical.label : "amt";
        },
      });
      return row;
    };

    // ── keyboard: walking a meal's lines ─────────────────────────────
    /* Tab is how a list gets written: name, amount, and off the end of a
     * line into a fresh one below. Tab on a line that's still empty means
     * "done here" and moves to the next meal, so a whole day can be typed
     * without reaching for the mouse. Enter does the same thing as Tab;
     * Escape (once the suggestion menu is gone) drops out of the block.
     * The note column stays out of the walk on purpose -- it's optional,
     * and Tabbing through it every line would cost more than it saves. */
    const rowIsBlank = (row) => !["mb-ing", "mb-amt", "mb-note"]
      .some(cls => row.querySelector("." + cls).value.trim());

    const focusField = (row, sel) => {
      const el = row.querySelector(sel);
      if (!el) return;
      el.focus();
      if (sel === ".mb-amt") el.select();
    };

    const onRowKey = (e, row) => {
      if (e.key === "Escape") {
        e.stopPropagation();          // ending the line, not closing the grocery list
        e.target.blur();
        return;
      }
      if (e.key !== "Tab" && e.key !== "Enter") return;
      const onName = e.target.classList.contains("mb-ing");

      if (e.shiftKey) {
        if (e.key === "Enter") return;
        e.preventDefault();
        if (!onName) { focusField(row, ".mb-ing"); return; }
        const prev = row.previousElementSibling;
        if (prev) focusField(prev, ".mb-amt"); else nameInput.focus();
        return;
      }

      if (onName) {
        const pick = App.ingSuggest.active();
        if (pick) App.ingSuggest.accept(pick);
        App.ingSuggest.close();
      }
      e.preventDefault();
      if (rowIsBlank(row)) { host.focusNextMeal(key); return; }
      if (onName) { focusField(row, ".mb-amt"); return; }
      let next = row.nextElementSibling;
      if (!next) { next = makeRow(null); rowsWrap.appendChild(next); }
      focusField(next, ".mb-ing");
    };

    /* One empty line per meal, always at the end (Storm 2026-10-23: "auto remove extra
     * ingredients slots that are empty and have no more than one empty slot at a time"). The
     * line being typed in is the exception: emptied on purpose, it stays until focus leaves it,
     * and while it's there it is the one empty line. */
    const ensureBlankRow = () => {
      const rows = Array.from(rowsWrap.children);
      const focused = rows.find(r => r.contains(document.activeElement));
      const last = rows[rows.length - 1];
      const keep = focused && rowIsBlank(focused) ? focused : (last && rowIsBlank(last) ? last : null);
      rows.forEach(r => { if (r !== keep && rowIsBlank(r)) r.remove(); });
      if (!keep) {
        const blank = makeRow(null);
        if (last) blank.dataset.group = last.dataset.group || "";      // typed under a part: stays in that part
        rowsWrap.appendChild(blank);
      }
      App.paintGroups(rowsWrap);
    };
    rowsWrap.addEventListener("focusout", () => setTimeout(ensureBlankRow, 0));

    /* Week view shows a meal collapsed: just its ingredient names as one dim wrapped line, and the
     * editable rows open in place while focus is inside the block (style.css .is-week .mb-sum).
     * Always kept current, so it's right the moment the block collapses. */
    const sumEl = el.querySelector(".mb-sum");
    const paintSummary = () => {
      sumEl.textContent = Array.from(rowsWrap.querySelectorAll(".mb-ing")).map(i => i.value.trim()).filter(Boolean).join(" · ");
    };
    // open the block and land on its blank last line, ready to type
    const addIngredient = () => {
      nameInput.focus();
      const last = rowsWrap.lastElementChild && rowsWrap.lastElementChild.querySelector(".mb-ing");
      if (last) last.focus();
    };
    sumEl.addEventListener("click", addIngredient);
    // on mousedown, not click: focusing the button opens the block, which hides the button before mouseup
    const addBtn = el.querySelector(".mb-adding");
    addBtn.addEventListener("mousedown", (e) => { e.preventDefault(); addIngredient(); });
    addBtn.addEventListener("click", (e) => { if (e.detail === 0) addIngredient(); });
    rowsWrap.addEventListener("input", paintSummary);
    rowsWrap.addEventListener("change", paintSummary);

    // Seasonings (spices, dried herbs, salt, oils, sauces) come after the real ingredients under a hairline.
    // Only when the lines are drawn; a line typed in stays where it is.
    const SEASONING = /\b(salt|pepper|peppercorn|cumin|paprika|cinnamon|turmeric|oregano|thyme|rosemary|sage|cayenne|chili (?:powder|flakes?)|chilli|red pepper flakes?|garlic powder|onion powder|powder|spices?|seasoning|za'?atar|sumac|nutmeg|cloves?|coriander seed|cardamom|bay leaf|bay leaves|extract|baking (?:soda|powder)|yeast|msg|soy sauce|tamari|hot sauce|cholula|sriracha|mustard|ketchup|dried \w+|ground \w+|curry|garam masala|fennel seed|mustard seed|nutritional yeast|liquid smoke|cornstarch)\b/i;
    const nameOf = (item) => { const g = item && (host.ingredients || []).find(i => i.id === item.ingredient_id); return g ? g.name : ""; };
    const isSeasoning = (item) => { const n = nameOf(item); return !!n && SEASONING.test(n) && !/\b(?:bell|sweet|hot|jalape[nñ]o|poblano|serrano|banana|roasted red) peppers?\b|\bpepper(?:s)?$/i.test(n.replace(/black pepper|white pepper/i, "x")); };
    const drawRows = (list) => {
      rowsWrap.innerHTML = "";
      const all = list || [];
      const parts = all.some(i => i.group);       // a recipe in parts keeps its own order: the parts ARE the structure
      const ordered = parts ? all : all.filter(i => !isSeasoning(i)).concat(all.filter(isSeasoning));
      ordered.forEach(item => {
        const row = makeRow(item);
        if (!parts && isSeasoning(item) && !isSeasoning(ordered[ordered.indexOf(item) - 1])) row.classList.add("seasoning-first");
        rowsWrap.appendChild(row);
      });
      ensureBlankRow();
      paintSummary();
      schedulePreview();
    };

    /* "Every Monday" — the meal on screen becomes a rule, and every week
     * that hasn't been touched follows it (routines.py). The badge below
     * the name says when a meal is here because of a rule rather than
     * because someone planned it, since the two look identical otherwise. */
    const drawRepeat = () => {
      const s = slot();
      const btn = el.querySelector(".mb-repeat");
      const on = !!(s && s.from_routine);
      btn.classList.toggle("on", on);
      btn.title = on ? "Repeating — click to change" : "Repeat this meal every week";
      el.classList.toggle("from-routine", on);
    };

    const openRepeatMenu = async () => {
      const s = slot();
      if (!matchedRecipe) { App.toast("Name the meal first"); return; }
      const weekday = MB_WEEKDAYS[new Date(date + "T00:00:00").getDay()];
      const label = weekday.charAt(0).toUpperCase() + weekday.slice(1);
      const menu = App.el(`
        <div class="mb-menu">
          <button data-do="weekly">Every ${App.esc(label)} ${MB_LABELS[meal].toLowerCase()}</button>
          <button data-do="daily">Every day's ${MB_LABELS[meal].toLowerCase()}</button>
          ${s && s.from_routine ? '<button data-do="stop" class="danger">Stop repeating</button>' : ""}
          <button data-do="week">Fill the rest of this week</button>
        </div>
      `);
      document.body.appendChild(menu);
      const rect = el.querySelector(".mb-repeat").getBoundingClientRect();
      menu.style.top = `${Math.min(rect.bottom + 4, window.innerHeight - 150)}px`;
      menu.style.left = `${Math.max(8, Math.min(rect.left - 120, window.innerWidth - 232))}px`;

      const away = (e) => { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener("mousedown", away); } };
      setTimeout(() => document.addEventListener("mousedown", away), 0);

      menu.addEventListener("click", async (e) => {
        const action = e.target.closest("button") && e.target.closest("button").dataset.do;
        if (!action) return;
        menu.remove();
        document.removeEventListener("mousedown", away);
        try {
          if (action === "stop") {
            await App.api(`/api/routines/${s.from_routine}`, { method: "DELETE" });
            App.toast("Stopped repeating");
          } else if (action === "week") {
            await host.fillWeek(key, matchedRecipe.id, meal, Number(servInput.value) || 1);
            App.toast(`${matchedRecipe.name} across the week`);
            return;
          } else {
            await App.api("/api/routines", {
              method: "POST",
              body: {
                meal,
                recipe_id: matchedRecipe.id,
                weekday: action === "weekly" ? weekday : null,
                servings_used: Number(servInput.value) || 1,
                start_date: date,
              },
            });
            App.toast(action === "weekly" ? `Every ${label}` : "Every day");
          }
          await host.reloadWeek();
        } catch (err) { App.toast(err.message); }
      });
    };

    const drawLink = () => {
      linkWrap.innerHTML = "";
      linkWrap.classList.remove("keep");
      const s = slot();
      if (!s) return;
      const served = sources && sources.served;
      if (served || s.fresh) {
        // eaten from a batch put away (batches.py): tap to cook it fresh instead, and back
        const where = served ? served.where : "freezer";
        const btn = App.el(served
          ? `<button class="mb-tag mb-served where-${where}" title="Its ingredients aren't on the list — tap to cook it fresh instead">${App.icon(GP_PLACES[where][0])}from the ${where}${served.from_key ? ` · ${_mbShortDay(served.made)}'s batch` : ""}${served.left ? ` · ${served.left} left` : ""}</button>`
          : `<button class="mb-tag mb-fresh" title="Tap to eat servings put away instead, when there are some">${App.icon(MB_FLAME)}cooking fresh</button>`);
        btn.addEventListener("click", async () => {
          try {
            host.onWeekChanged(await App.api(`/api/board/${host.weekFor(key)}/slots/${key}/fresh`,
              { method: "PUT", body: { fresh: !!served } }));
          } catch (err) { App.toast(err.message); }
        });
        linkWrap.appendChild(btn);
        linkWrap.classList.add("keep");
        return;
      }
      // (the "same batch as …" / "leftovers" linking was removed 2026-10-31: redundant, not wanted)
    };

    /* Making it in bulk (Storm 2026-10-22: "a button at the bottom to click if we are making it
     * in bulk how many servings we are storing in the fridge or freezer"). The lines above are
     * what goes in the pot -- the list buys exactly those; the servings put away then feed later
     * meals of the same name, whose ingredients drop off the list (batches.py). */
    let bulkOpen = false, takeOpen = false;
    const XICON = App.icon('<path d="M18 6 6 18M6 6l12 12"/>');
    const OKICON = App.icon('<path d="M20 6 9 17l-5-5"/>');
    const PLACES3 = ["fridge", "pantry", "freezer"];
    // the share of the pot that is EATEN: what was put away (grams, of the cooked pot) is not
    const eatenFrac = () => {
      const st = (slot() || {}).store;
      return st && st.g && st.pot_g ? Math.max(0, 1 - st.g / st.pot_g) : 1;
    };
    const closeEd = () => { bulkOpen = false; takeOpen = false; };
    const placePick = (where) => `<span class="gp-stock-pick">${PLACES3.map(w =>
      `<button class="icon-btn where-${w}${w === where ? " on" : ""}" data-where="${w}" title="${GP_PLACES[w][1]}">${App.icon(GP_PLACES[w][0])}</button>`).join("")}</span>`;
    const drawFoot = () => {
      footWrap.innerHTML = "";
      const s = slot();
      if (!s) return;
      const st = s.store;
      const stored = sources && sources.stored;
      const put = st && st.g ? (sources && sources.put) || { text: `${Math.round(st.g)} g` } : null;
      if (bulkOpen) {
        // Making extra: how much of the cooked pot goes away, and where (Storm 2026-11-03: "say how many g I
        // put away and have that subtracted from what we ate … whatever button I push of fridge/freezer/pantry")
        let where = st ? st.where : "freezer";
        const pot = (sources && sources.put && sources.put.pot_g) || (st && st.pot_g);
        const ed = App.el(`<div class="mb-bulk-ed">
          ${App.icon(MB_BULK)}
          <input class="mb-bulk-n" type="text" inputmode="text" enterkeyhint="done" autocomplete="off" spellcheck="false"
            placeholder="${pot ? `of ~${Math.round(pot)} g — 600 g, 1 lb, 2 cups` : "how much? 600 g, 1 lb"}" value="${put ? App.esc(put.text) : ""}" title="How much of the pot goes away (not eaten)">
          ${placePick(where)}
          <button class="icon-btn mb-bulk-ok" title="Save">${OKICON}</button>
          ${st ? `<button class="icon-btn mb-bulk-off" title="Not putting any away">${XICON}</button>` : ""}
        </div>`);
        const n = ed.querySelector(".mb-bulk-n");
        ed.querySelectorAll(".gp-stock-pick button").forEach(b => b.addEventListener("click", () => {
          where = b.dataset.where;
          ed.querySelectorAll(".gp-stock-pick button").forEach(x => x.classList.toggle("on", x === b));
          if (n.value.trim()) save(n.value.trim());          // an amount is there: the place button finishes it
          else n.focus();
        }));
        const save = async (text) => {
          closeEd();
          try {
            host.onWeekChanged(await App.api(`/api/board/${host.weekFor(key)}/slots/${key}/store`,
              { method: "PUT", body: { text, where } }));
            applyPreview(lastPreview); host.onStatsChanged();
            App.toast(text ? `${text} into the ${GP_PLACES[where][1].toLowerCase()}` : "Nothing put away");
          } catch (err) { App.toast(err.message); drawFoot(); }
        };
        ed.querySelector(".mb-bulk-ok").addEventListener("click", () => save(n.value.trim()));
        ed.querySelector(".mb-bulk-off")?.addEventListener("click", () => save(""));
        n.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.keyCode === 13) { e.preventDefault(); save(n.value.trim()); }
          else if (e.key === "Escape") { e.stopPropagation(); closeEd(); drawFoot(); }
        });
        footWrap.appendChild(ed);
        requestAnimationFrame(() => { n.focus(); n.select(); });
        return;
      }
      if (takeOpen && sources && sources.bulk) {
        // A meal named like something made in bulk eats it from there: nothing typed = the usual serving
        const bk = sources.bulk;
        const ed = App.el(`<div class="mb-bulk-ed mb-take-ed">
          ${App.icon(GP_PLACES[bk.where][0])}
          <input class="mb-bulk-n mb-take-n" type="text" enterkeyhint="done" autocomplete="off" spellcheck="false"
            placeholder="${App.esc(bk.auto_text)}" title="Leave blank for the usual amount, or say it: 5 cups, 300 g">
          <button class="icon-btn mb-bulk-ok" title="Take it">${OKICON}</button>
          <button class="icon-btn mb-bulk-off" title="Cancel">${XICON}</button>
        </div>`);
        const n = ed.querySelector(".mb-take-n");
        const go = async () => {
          const text = n.value.trim();
          closeEd();
          try {
            host.onWeekChanged(await App.api(`/api/board/${host.weekFor(key)}/slots/${key}/take`, { method: "PUT", body: { text } }));
            draw();
            refreshStats();
          } catch (err) { App.toast(err.message); drawFoot(); }
        };
        ed.querySelector(".mb-bulk-ok").addEventListener("click", go);
        ed.querySelector(".mb-bulk-off").addEventListener("click", () => { closeEd(); drawFoot(); });
        n.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.keyCode === 13) { e.preventDefault(); go(); }
          else if (e.key === "Escape") { e.stopPropagation(); closeEd(); drawFoot(); }
        });
        footWrap.appendChild(ed);
        requestAnimationFrame(() => n.focus());
        return;
      }
      if (sources && sources.taken) {
        const t = App.el(`<button class="mb-tag mb-take-on" title="Eaten from the ${App.esc(sources.taken.name || "pot")} you made — tap to go back to the recipe's own lines">${App.icon(MB_BULK)}from your ${App.esc(sources.taken.name || "pot")} ${XICON}</button>`);
        t.addEventListener("click", async () => {
          try {
            host.onWeekChanged(await App.api(`/api/board/${host.weekFor(key)}/slots/${key}/take`, { method: "PUT", body: { off: true } }));
            draw();
            refreshStats();
          } catch (err) { App.toast(err.message); }
        });
        footWrap.appendChild(t);
      } else if (sources && sources.bulk) {
        const bk = sources.bulk;
        const t = App.el(`<button class="mb-tag mb-take where-${bk.where}" title="You have ${App.esc(bk.have_text)} of this made already in the ${GP_PLACES[bk.where][1].toLowerCase()} — take it from there">${App.icon(GP_PLACES[bk.where][0])}from the ${GP_PLACES[bk.where][1].toLowerCase()} · ${App.esc(bk.have_text)}</button>`);
        t.addEventListener("click", () => { takeOpen = true; drawFoot(); });
        footWrap.appendChild(t);
      }
      const btn = put
        ? App.el(`<button class="mb-tag mb-bulk-on where-${st.where}" title="Part of the pot put away — not eaten. Tap to change">${App.icon(GP_PLACES[st.where][0])}${App.esc(put.text)} away</button>`)
        : st
          ? App.el(`<button class="mb-tag mb-bulk-on where-${st.where}" title="Making it in bulk — tap to change">${App.icon(GP_PLACES[st.where][0])}+${st.n} into the ${st.where}${stored && stored.left !== st.n ? ` · ${stored.left} left` : ""}</button>`)
          : App.el(`<button class="icon-btn mb-bulk" title="Making extra? How much of the pot goes in the fridge, dry shelf or freezer">${App.icon(MB_BULK)}</button>`);
      btn.addEventListener("click", () => { bulkOpen = true; drawFoot(); });
      footWrap.appendChild(btn);
    };

    /* Where the recipe came from (Storm 2026-10-22: "a button for uploading or looking at a real
     * link to a website recipe or a picture from a cookbook recipe … next to the name"). Kept on
     * the recipe, so every week that cooks it has it. Pictures are shrunk here, saved as files
     * beside the plan (they ride Dropbox to the phones). */
    const srcBtn = el.querySelector(".mb-source");
    const syncSource = () => {
      const r = matchedRecipe;
      const has = !!(r && (r.source_url || (r.photos || []).length));
      srcBtn.classList.toggle("on", has);
      srcBtn.title = has ? "The recipe" : "Recipe: a link or a cookbook photo";
    };
    const saveRecipe = async (fields) => {
      const res = await App.api(`/api/recipes/${matchedRecipe.id}`, { method: "PUT", body: fields });
      const at = host.recipes.findIndex(r => r.id === res.recipe.id);
      if (at >= 0) host.recipes[at] = res.recipe;
      matchedRecipe = res.recipe;
      syncSource();
      return res.recipe;
    };
    const openSource = async () => {
      if (!nameInput.value.trim()) { App.toast("Name the meal first"); return; }
      await commit().catch(err => App.toast(err.message));   // makes the recipe if it's new
      if (!matchedRecipe) { App.toast("Name the meal first"); return; }
      document.querySelectorAll(".mb-src-menu").forEach(m => m.remove());
      const menu = App.el(`<div class="mb-menu mb-src-menu">
        <div class="mb-src-link">
          ${App.icon(MB_LINK)}
          <input class="mb-src-url" type="url" placeholder="Paste a recipe link…" spellcheck="false" enterkeyhint="done">
          <a class="icon-btn mb-src-open" target="_blank" rel="noopener" title="Open the recipe">${App.icon(MB_OPEN)}</a>
        </div>
        <div class="mb-src-photos"></div>
      </div>`);
      const url = menu.querySelector(".mb-src-url"), open = menu.querySelector(".mb-src-open");
      const photos = menu.querySelector(".mb-src-photos");
      const showUrl = () => {
        const u = matchedRecipe.source_url || "";
        url.value = u;
        open.hidden = !u;
        if (u) open.href = /^https?:\/\//i.test(u) ? u : "https://" + u;
      };
      const drawPhotos = () => {
        photos.innerHTML = "";
        (matchedRecipe.photos || []).forEach(name => {
          const t = App.el(`<span class="mb-src-thumb"><img alt=""><button class="icon-btn mb-src-x" title="Remove this photo">${App.icon('<path d="M18 6 6 18M6 6l12 12"/>')}</button></span>`);
          App.photoUrl(name).then(u => { t.querySelector("img").src = u; }).catch(() => t.classList.add("missing"));
          t.querySelector("img").addEventListener("click", () => App.showPhoto(name));
          t.querySelector(".mb-src-x").addEventListener("click", async (e) => {
            e.stopPropagation();
            await saveRecipe({ photos: (matchedRecipe.photos || []).filter(p => p !== name) }).catch(err => App.toast(err.message));
            drawPhotos();
          });
          photos.appendChild(t);
        });
        const add = App.el(`<label class="icon-btn mb-src-add" title="Add a photo of the recipe">${App.icon(MB_CAMERA)}<input type="file" accept="image/*" capture="environment" hidden></label>`);
        add.querySelector("input").addEventListener("change", async (e) => {
          const files = Array.from(e.target.files || []);
          for (const f of files) {
            try {
              App.toast("Saving the photo…");
              const data = await App.shrinkPhoto(f);
              const res = await App.api("/api/photos", { method: "POST", body: { data } });
              await saveRecipe({ photos: [...(matchedRecipe.photos || []), res.name] });
            } catch (err) { App.toast(`Couldn't save the photo: ${err.message}`); }
          }
          drawPhotos();
        });
        photos.appendChild(add);
      };
      const saveUrl = async () => {
        const u = url.value.trim();
        if (u === (matchedRecipe.source_url || "")) return;
        try { await saveRecipe({ source_url: u }); showUrl(); App.toast(u ? "Link saved" : "Link removed"); }
        catch (err) { App.toast(err.message); }
      };
      url.addEventListener("change", saveUrl);
      url.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.keyCode === 13) { e.preventDefault(); url.blur(); }
        if (e.key === "Escape") { e.stopPropagation(); close(); }
      });
      showUrl();
      drawPhotos();
      document.body.appendChild(menu);
      const rect = srcBtn.getBoundingClientRect();
      menu.style.top = `${Math.min(rect.bottom + 4, window.innerHeight - 200)}px`;
      menu.style.left = `${Math.max(8, Math.min(rect.left - 200, window.innerWidth - menu.offsetWidth - 8))}px`;
      const close = () => { menu.remove(); document.removeEventListener("mousedown", away); document.removeEventListener("touchstart", away); };
      const away = (e) => { if (!menu.contains(e.target) && !e.target.closest(".mb-photo-view")) { saveUrl(); close(); } };
      setTimeout(() => { document.addEventListener("mousedown", away); document.addEventListener("touchstart", away, { passive: true }); }, 0);
      if (!matchedRecipe.source_url && !(matchedRecipe.photos || []).length) url.focus();
    };
    srcBtn.addEventListener("click", (e) => { e.preventDefault(); openSource(); });

    // The star is lit when this meal is already a banger for this meal type.
    const bangerFor = () => matchedRecipe && App.bangers.find(meal, matchedRecipe.id);
    const syncStar = () => {
      const b = bangerFor();
      starBtn.classList.toggle("on", !!b);
      starBtn.title = b ? "Remove from Bangers" : "Add to Bangers";
    };
    const starBtn = el.querySelector(".mb-banger");
    starBtn.addEventListener("click", async (e) => {
      e.preventDefault();
      if (!nameInput.value.trim()) { App.toast("Name the meal first"); return; }
      await commit().catch(err => App.toast(err.message));   // makes the recipe if it's new
      if (!matchedRecipe) { App.toast("Name the meal first"); return; }
      const b = bangerFor();
      if (b) await App.bangers.remove(b.id); else await App.bangers.addRecipe(meal, matchedRecipe.id);
      syncStar();
    });
    document.addEventListener("bangers-changed", () => { if (el.isConnected) syncStar(); });

    const draw = () => {
      const s = slot();
      matchedRecipe = s ? host.recipes.find(r => r.id === s.recipe_id) || null : null;
      ownRecipe = false;
      nameInput.value = matchedRecipe ? matchedRecipe.name : "";
      nameInput.title = nameInput.value;
      servInput.value = s ? s.servings_used : (host.members().length || 1);
      el.classList.toggle("filled", !!s);
      drawRows(s ? (s.ingredient_overrides || (matchedRecipe ? matchedRecipe.ingredients : [])) : null);
      drawCookAll();                       // needs only the slot, not the sources answer the who button waits for
      closeEd();
      drawLink();
      drawFoot();
      drawRepeat();
      syncStar();
      syncSource();
    };

    // ── live stats ───────────────────────────────────────────────────
    /* The count: how many portions the pot (the lines) splits into, one per person eating it --
     * household.portion on the server. A batch cook (its lines are the whole batch) and a meal eaten
     * from a batch have none: split among whoever eats them. */
    const portions = () => {
      const s = slot();
      if ((s && s.store && s.store.n) || (sources && sources.served)) return null;
      return Number(servInput.value) || host.members().length || 1;
    };
    const scaled = (t, k) => t && k !== 1 ? {
      ...Object.fromEntries(["calories_kcal", "protein_g", "fiber_g"].map(n => [n, (t[n] || 0) * k])),
      vitamins: Object.fromEntries(Object.entries(t.vitamins || {}).map(([n, v]) => [n, v * k])) } : t;
    /* A bulk-made ingredient (a pot of beans, a soup) can be opened to show what's in the share this meal
     * uses: lightly, folded by default, and remembered open per ingredient. */
    const paintInside = (row, pr) => {
      let box = row.querySelector(".mb-inside"), btn = row.querySelector(".mb-inside-btn");
      const parts = pr && pr.inside;
      if (!parts || !parts.length) { if (box) box.remove(); if (btn) btn.remove(); row.classList.remove("has-inside", "inside-open"); return; }
      if (!box) {
        btn = App.el(`<button class="icon-btn mb-inside-btn" tabindex="-1" title="What's in it">${App.icon('<path d="m9 6 6 6-6 6"/>')}</button>`);
        box = App.el(`<div class="mb-inside"></div>`);
        row.insertBefore(btn, row.querySelector(".mb-stat"));
        row.appendChild(box);
        btn.addEventListener("click", () => {
          const open = row.classList.toggle("inside-open");
          if (open) _mbInsideOpen.add(pr.ingredient_id); else _mbInsideOpen.delete(pr.ingredient_id);
        });
      }
      row.dataset.insideId = pr.ingredient_id;
      row.classList.add("has-inside");
      row.classList.toggle("inside-open", _mbInsideOpen.has(pr.ingredient_id));
      box.innerHTML = parts.map(p => `<span>${App.esc(p.name)} <i>${App.esc(p.text)}</i></span>`).join("");
    };
    let lastPreview = null;
    /* Raw or cooked (cooking.py): a leaf or a flame beside the amount, dim while the server is working it out,
     * solid once tapped. Foods cooking is not modelled for (dairy, oil, fruit) show nothing. */
    const paintCook = (row, ck) => {
      const b = row.querySelector(".mb-cook");
      if (!ck || !ck.applies) { b.hidden = true; return; }
      const cooked = ck.method !== "raw";
      b.hidden = false;
      b.disabled = !!ck.locked;
      b.classList.toggle("cooked", cooked);
      b.classList.toggle("tapped", !!row.dataset.cook);
      b.innerHTML = App.icon(cooked ? MB_FLAME : MB_LEAF);
      b.title = ck.locked ? `Already cooked (${ck.method}) — the USDA record is of the cooked food`
        : `${cooked ? "Cooked: " + ck.method : "Raw"} — ${MB_COOK_WHY[ck.source] || ck.source} · tap to change`;
    };
    /* The meal's heat button shows how it really is: a flame when it is cooked, a leaf when raw (worked out
     * from the recipe and the dish -- cooking.py), and a tap flips it. Dry beans, grains, pasta and eggs stay
     * cooked either way; a line's own icon still wins. */
    const cookAllBtn = el.querySelector(".mb-cookall");
    let heatWant = null;                    // just tapped: shown at once, until its numbers are in
    const heatState = () => {
      if (heatWant !== null) return heatWant;
      const all = ((lastPreview && lastPreview.rows) || []).map(r => r && r.cook).filter(c => c && c.applies);
      if (!all.length) return null;
      if (cookAllOf()) return cookAllOf() !== "raw";
      const can = all.filter(c => !c.locked && !MB_ALWAYS_COOKED.includes(c.group));
      return (can.length ? can : all).some(c => c.method !== "raw");
    };
    const drawCookAll = () => {
      const on = heatState();
      cookAllBtn.hidden = !slot() || on === null;
      cookAllBtn.classList.toggle("on", !!on);
      cookAllBtn.innerHTML = App.icon(on ? MB_FLAME : MB_LEAF);
      cookAllBtn.title = (on ? "Cooked — tap to count it raw" : "Raw — tap to count it cooked")
        + (cookAllOf() ? " (you set this)" : " (worked out)");
    };
    let heatTaps = 0, heatQueue = Promise.resolve();
    cookAllBtn.addEventListener("click", () => {
      const lit = heatWant = !heatState(), mine = ++heatTaps;
      drawCookAll();
      heatQueue = heatQueue.then(async () => {      // every tap lands, in the order tapped
        try {
          await commit();                     // the server judges the lines as they are now
          await rowsNow(() => App.api(`/api/board/${host.weekFor(key)}/slots/${key}/cook`,
            { method: "PUT", body: { cook_all: lit } }));
        } catch (err) { App.toast(err.message); }
        if (mine === heatTaps) { heatWant = null; drawCookAll(); }
      });
    });

    /* The info panel (nutpop.openMeal): the day's gaps, one-tap add-ons, raw or cooked, pairings. */
    const infoBtn = el.querySelector(".mb-info");
    const rowsNow = async (act) => {
      host.saving(1);                       // a quiet redraw must not paint the week as it was before this
      try { host.onWeekChanged(await act()); draw(); await refreshStats(); }
      finally { host.saving(-1); }
    };
    infoBtn.addEventListener("click", () => App.nutPop.openMeal(infoBtn, {
      title: nameInput.value.trim() || MB_LABELS[meal],
      live: () => el.isConnected,
      load: async () => {
        await commit();
        return App.api("/api/nutrition/meal-info", { method: "POST", body: { key, meals: host.dayMeals(date, key) } });
      },
      add: async (item) => {
        await commit();
        const week = host.weekFor(key);
        let res;
        await rowsNow(async () => {
          res = await App.api("/api/nutrition/meal-add", { method: "POST", body: { week, key, name: item.name, grams: item.grams } });
          if (!host.ingredients.some(i => i.id === res.ingredient.id)) host.ingredients.push(res.ingredient);
          return res.week;
        });
        App.undoToast(`Added ${item.name}`, () => rowsNow(() =>
          App.api("/api/nutrition/meal-restore", { method: "POST", body: { week, key, before: res.before } })));
      },
    }));
    const forInfo = () => ({ key, lines: knownRows(), servings: portions(), eaters: eaters(), ctx: ctx() });

    const applyPreview = (preview, estimated) => {
      lastPreview = preview;
      drawCookAll();
      infoBtn.hidden = !slot();
      const frac = eatenFrac();
      totals = preview ? (frac < 1 ? scaled(preview.total, frac) : preview.total) : null;          // the pot as eaten (what's put away isn't)
      let i = 0;
      Array.from(rowsWrap.children).forEach(row => {
        const statEl = row.querySelector(".mb-stat");
        const r = {
          name: row.querySelector(".mb-ing").value.trim(),
          amount: row.querySelector(".mb-amt").value.trim(),
        };
        if (!preview || !priceable(r)) { statEl.textContent = ""; statEl.title = ""; paintCook(row, null); return; }
        const pr = preview.rows[i];
        const q = priceable(r);
        row._pv = q && pr ? { idx: i, qty: q.qty, unit: q.unit } : null;       // what this row's numbers are for (quickScale)
        i++;
        paintInside(row, pr);
        paintCook(row, pr && pr.cook);
        statEl.textContent = pr ? _mbStat(pr, host.compact) : "";
        statEl.title = pr ? `${Math.round(pr.calories_kcal)} kcal · ${pr.protein_g.toFixed(1)} g protein · ${pr.fiber_g.toFixed(1)} g fiber` : "";
      });
      // ONE person's portion (Storm 2026-10-25: "auto split the meal nutrition for one person unless
      // the count says 1" / "if it says 2 it should split it also"): the pot over the count
      const n = portions() || eaterCount();
      if (preview && !estimated) _mbPvSave(key, JSON.stringify([knownRows(), cookAllOf()]), preview);
      const each = totals ? scaled(totals, 1 / n) : null;
      const kcal = each ? Math.round(each.calories_kcal) : 0;
      totalEl.textContent = kcal ? `${kcal} kcal · ${each.protein_g.toFixed(0)}g P` : "";
      totalEl.title = each ? `One portion: ${kcal} kcal · ${each.protein_g.toFixed(1)} g protein · ${each.fiber_g.toFixed(1)} g fiber`
        + (n > 1 ? ` — the whole pot (${Math.round(totals.calories_kcal)} kcal) split ${n} ways` : " — the whole pot, not split") : "";
    };
    // how many share this meal: the ones it's set to, else everyone in the household
    const eaterCount = () => {
      const mine = eaters();
      return Math.max(1, mine && mine.length ? mine.length : host.members().length || 1);
    };
    // servings changed: the pot changes with it, at once (the save follows on change)
    servInput.addEventListener("input", () => { applyPreview(lastPreview); host.onStatsChanged(); });

    const refreshStats = async () => {
      const rows = knownRows();
      if (rows.length === 0) { applyPreview(null); host.onStatsChanged(); return; }
      let preview;
      try { preview = await App.api("/api/nutrition/preview", { method: "POST", body: { rows, ctx: ctx() } }); }
      catch (e) { return; }
      applyPreview(preview);
      host.onStatsChanged();
    };

    /* An amount edited in the same unit: that row's numbers, the meal's header and the day's bars follow AT ONCE
     * (the row's stats times new/old), and the real answer a moment later only confirms (Storm 2026-11-03:
     * "update instantly"). Anything this can't be sure of (new unit, new food) waits for the server. */
    const quickScale = (row) => {
      const was = row && row._pv;
      if (!was || !lastPreview || !was.qty) return;
      const q = priceable({ name: row.querySelector(".mb-ing").value.trim(), amount: row.querySelector(".mb-amt").value.trim() });
      if (!q || q.unit !== was.unit || !q.qty) return;
      const k = q.qty / was.qty;
      const old = lastPreview.rows[was.idx];
      if (!old || k === 1) return;
      const grow = (o) => ({ ...Object.fromEntries(Object.entries(o).map(([n, v]) => [n, typeof v === "number" && n !== "ingredient_id" ? v * k : v])),
        vitamins: Object.fromEntries(Object.entries(o.vitamins || {}).map(([n, v]) => [n, v * k])) });
      const now = grow(old);
      const total = { ...lastPreview.total, vitamins: { ...(lastPreview.total.vitamins || {}) } };
      for (const n of ["calories_kcal", "protein_g", "fiber_g"]) total[n] = (total[n] || 0) + (now[n] || 0) - (old[n] || 0);
      for (const n of Object.keys(now.vitamins || {})) total.vitamins[n] = (total.vitamins[n] || 0) + now.vitamins[n] - ((old.vitamins || {})[n] || 0);
      const rows = lastPreview.rows.slice();
      rows[was.idx] = now;
      applyPreview({ ...lastPreview, rows, total }, true);
      host.onStatsChanged();
    };

    const schedulePreview = () => {
      clearTimeout(previewTimer);
      previewTimer = setTimeout(refreshStats, 250);
    };

    // ── persistence ──────────────────────────────────────────────────
    const markDirty = () => { dirty = true; };

    // a save in flight counts for the page's quiet refresh (plan.js _load): it must not paint the week
    // as it was before an edit whose answer has not come back yet
    const commit = async () => {
      if (!dirty) return;
      host.saving(1);
      try { await commitNow(); } finally { host.saving(-1); }
    };
    const commitNow = async () => {
      if (!dirty) return;
      dirty = false;
      const week = host.getWeek();
      const name = nameInput.value.trim();

      if (!name) {
        if (slot()) {
          const updated = await App.api(`/api/board/${host.weekFor(key)}/slots/${key}`, { method: "DELETE" });
          host.onWeekChanged(updated);
        }
        return;
      }

      const rows = [];
      const all = readRows();
      for (const r of all) {
        if (!r.name) continue;
        // half a word left behind ("frozen" beside "frozen dragonfruit pieces", no amount): not a line
        const n = (r.name || "").toLowerCase();
        if (!r.amount.trim() && all.some(o => o !== r && (o.name || "").toLowerCase().startsWith(n + " "))) continue;
        const amt = _mbParseAmount(r.amount);
        const known = ingredientByName(r.name);
        const unit = _mbUnit(amt, known);
        const ingredient_id = await App.resolveIngredientId(r.name, unit, host.ingredients);
        rows.push({ ingredient_id, qty: amt ? amt.qty : 0, unit, note: r.note, group: r.el.dataset.group || "", cook: r.el.dataset.cook || "" });
      }

      let recipe = recipeByName(name);
      const minted = !recipe && mintedId ? host.recipes.find(r => r.id === mintedId) : null;
      if (!recipe && minted && !(minted.ingredients || []).length && !rows.length) {
        // still the same half-typed meal this block made, nothing in it yet: rename, don't mint another
        const updated = await App.api(`/api/recipes/${minted.id}`, { method: "PUT", body: { name } });
        recipe = updated.recipe;
        const at = host.recipes.findIndex(r => r.id === recipe.id);
        if (at >= 0) host.recipes[at] = recipe;
        ownRecipe = true;
      } else if (!recipe) {
        const created = await App.api("/api/recipes", { method: "POST", body: { name, servings: 1, ingredients: rows } });
        host.recipes.push(created.recipe);
        recipe = created.recipe;
        ownRecipe = true;
        mintedId = recipe.id;
      } else if (ownRecipe && recipe.id === (matchedRecipe && matchedRecipe.id)) {
        // A meal this block just invented: keep editing the recipe itself,
        // so reusing it next week autofills the ingredients instead of
        // finding an empty shell with everything hidden in an override.
        const updated = await App.api(`/api/recipes/${recipe.id}`, { method: "PUT", body: { ingredients: rows } });
        recipe = updated.recipe;
        const at = host.recipes.findIndex(r => r.id === recipe.id);
        if (at >= 0) host.recipes[at] = recipe;
      }
      matchedRecipe = recipe;

      let ingredient_overrides = null;
      if (!ownRecipe) {
        const base = (recipe.ingredients || []).map(i => ({ ingredient_id: i.ingredient_id, qty: i.qty, unit: i.unit, note: i.note || "", group: i.group || "", cook: i.cook || "" }));
        if (JSON.stringify(rows) !== JSON.stringify(base)) ingredient_overrides = rows;
      }

      const updated = await App.api(`/api/board/${host.weekFor(key)}/slots/${key}`, {
        method: "PUT",
        body: { recipe_id: recipe.id, servings_used: Number(servInput.value) || 1, ingredient_overrides },
      });
      host.onWeekChanged(updated);
      host.invalidateOptions(meal);
      el.classList.add("filled");
      drawLink();
      drawFoot();
      drawRepeat();
      syncSource();
      // Ingredients minted by this commit now have a shopping list -- show
      // where each line is going without waiting for a redraw.
      Array.from(rowsWrap.children).forEach(markDestination);
    };

    // ── wiring ───────────────────────────────────────────────────────
    el.addEventListener("input", (e) => {
      markDirty();
      if (e.target.classList.contains("mb-ing") || e.target.classList.contains("mb-amt")) {
        ensureBlankRow();
        if (e.target.classList.contains("mb-amt")) quickScale(e.target.closest(".mb-row"));
        schedulePreview();
      }
      if (e.target === nameInput) {
        nameInput.title = nameInput.value;
        queueMicrotask(syncStar);
        const found = recipeByName(nameInput.value);
        if (found && (!matchedRecipe || found.id !== matchedRecipe.id)) {
          matchedRecipe = found;
          ownRecipe = false;
          mintedId = null;
          // picked a past meal — bring along the lines it was last made with, amounts and all
          drawRows(found.last_ingredients || found.ingredients);
        } else if (!found) {
          matchedRecipe = null;
        }
        syncSource();
      }
    });

    el.addEventListener("change", () => { markDirty(); commit().catch(err => App.toast(err.message)); });

    el.querySelector(".mb-swap").addEventListener("click", (e) => {
      e.preventDefault();
      host.swapMenu(key, date, meal, e.currentTarget);
    });

    el.querySelector(".mb-repeat").addEventListener("click", (e) => {
      e.preventDefault();
      openRepeatMenu();
    });

    el.querySelector(".mb-clear").addEventListener("click", async () => {
      nameInput.value = "";
      markDirty();
      await commit().catch(err => App.toast(err.message));
      // an extra ("Also") meal goes away entirely -- breakfast, lunch and dinner each keep one block
      if (index) { el.remove(); host.removeBlock(key); return; }
      matchedRecipe = null;
      ownRecipe = false;
      mintedId = null;
      servInput.value = host.members().length || 1;
      el.classList.remove("filled");
      linkWrap.innerHTML = "";
      footWrap.innerHTML = "";
      sources = null;
      el.classList.remove("served");
      syncSource();
      drawRows(null);
    });

    // An extra ("Also") meal left empty goes away by itself once focus has moved off it.
    if (index) {
      el.addEventListener("focusout", () => setTimeout(() => {
        if (!el.isConnected || el.contains(document.activeElement)) return;
        const bare = !nameInput.value.trim() && !readRows().length;
        if (bare) el.querySelector(".mb-clear").click();
      }, 400));
    }

    draw();
    { // the numbers this meal had last time, if its lines are the same: shown in the first frame, confirmed a moment later
      const c = _mbPv()[key];
      if (c && c.sig === JSON.stringify([knownRows(), cookAllOf()])) applyPreview(c.preview, true);
    }

    return {
      el, date, meal, key,
      knownRows,
      ctx,
      applyPreview,
      refreshStats,
      forInfo,
      redraw: draw,
      applySources,
      get totals() { return totals; },
      eaters,
      portions,
      flush: () => commit().catch(() => {}),
    };
  },
};

/* An amount as it gets written -> {qty, unit}: "2", "1/2", "2 1/2 cups", "½ cup", "1½ tbsp",
 * "half a cup", "a dozen", "2 dozen eggs", "2 cups of spinach", "2-3", "1 banana". One field
 * instead of a qty box plus a unit box, because a day column is only so wide and "1 1/2 cups" is
 * how a list actually gets written. The same reading as nutrition.parse_amount on the server, which
 * also knows "banana" / "medium" / "cloves" are counts of the food. null = no amount in it. */
const _MB_FRAC = { "½": .5, "⅓": 1 / 3, "⅔": 2 / 3, "¼": .25, "¾": .75, "⅛": .125, "⅜": .375, "⅝": .625, "⅞": .875 };
const _MB_WORDS = { "half a dozen": 6, "half dozen": 6, "a couple": 2, "a few": 3, "half an": .5, "half a": .5,
  "a half": .5, "a quarter": .25, "a dozen": 12, "couple": 2, "few": 3, "half": .5, "quarter": .25, "dozen": 12,
  "a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10 };
const _MB_SIZE = String.raw`(\d+(?:\.\d+)?)\s*-?\s*(oz|ounces?|ml|g)\b\.?`;
const _MB_SIZED_CAN = new RegExp(String.raw`^(?:\(?\s*${_MB_SIZE}\s*\)?\s*-?\s*(?:cans?|tins?)\b|(?:cans?|tins?)\s*\(\s*${_MB_SIZE}\s*\))`);
function _mbParseAmount(text) {
  let t = String(text || "").trim().toLowerCase();
  for (const [ch, v] of Object.entries(_MB_FRAC)) t = t.split(ch).join(` ${v} `);
  t = t.replace(/\s+/g, " ").trim();
  if (!t) return null;
  const bigT = /(?<![A-Za-z])T(?![A-Za-z])/.test(String(text));
  let qty = null, rest = "", m;
  if ((m = t.match(/^(\d+(?:\.\d+)?|\.\d+)\s*(?:-|to)\s*(\d+(?:\.\d+)?)\b\s*(.*)$/))) {
    qty = (parseFloat(m[1]) + parseFloat(m[2])) / 2; rest = m[3];
  } else if ((m = t.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)\b/))) {
    if (!Number(m[3])) return null;
    qty = Number(m[1]) + Number(m[2]) / Number(m[3]); rest = t.slice(m[0].length);
  } else if ((m = t.match(/^(\d+)\s*\/\s*(\d+)\b/))) {
    if (!Number(m[2])) return null;
    qty = Number(m[1]) / Number(m[2]); rest = t.slice(m[0].length);
  } else if ((m = t.match(/^(\d+(?:\.\d+)?)\s+(0?\.\d+)(?!\d)/))) {
    qty = parseFloat(m[1]) + parseFloat(m[2]); rest = t.slice(m[0].length);
  } else if ((m = t.match(/^(\d+(?:\.\d+)?|\.\d+)/))) {
    qty = parseFloat(m[1]); rest = t.slice(m[0].length);
  } else {
    const w = Object.keys(_MB_WORDS).find(k => t === k || t.startsWith(k + " "));
    if (!w) return null;
    qty = _MB_WORDS[w]; rest = t.slice(w.length);
  }
  rest = rest.trim();
  if ((m = rest.match(/^(?:and )?(?:a half|half)\b\s*(.*)$/))) { qty += .5; rest = m[1]; }
  if ((m = rest.match(/^dozen\b\s*(.*)$/))) { qty *= 12; rest = m[1]; }
  rest = rest.replace(/^(?:x|×|\*)\s*/, "").replace(/^(?:a|an)\s+/, "");
  if ((m = rest.match(_MB_SIZED_CAN))) {
    const n = m[1] || m[3], u = m[2] || m[4];
    return qty > 0 ? { qty: Math.round(qty * 1000) / 1000, unit: `${n}${/^(oz|ounce)/.test(u) ? "oz" : u} can` } : null;
  }
  let unit = rest.split(/\s+of\b|,|\(/)[0].trim().replace(/^\.+|\.+$/g, "");
  if (/^(fl|fluid)\b/.test(unit)) unit = "fl oz";
  else if (unit) {
    const two = unit.split(/\s+/).slice(0, 2).join(" ");
    unit = ["extra large", "fl oz"].includes(two) ? two : unit.split(/\s+/)[0];
  }
  if (unit === "t" && bigT) unit = "tbsp";
  return qty > 0 ? { qty: Math.round(qty * 1000) / 1000, unit } : null;
}

/* The unit a line is saved with. Written: as written ("cups", "banana", "medium" -- the server
 * weighs those). A bare number: a count of the food when one of it has a weight and it's a
 * count-sized number ("2" bananas), else the food's own unit -- "200" has always meant grams. */
const _MB_COUNT_UNITS = ["each", "medium", "whole", "fruit", "piece", "egg", "large", "small", "clove"];
function _mbUnit(amt, ing) {
  if (amt && amt.unit) return amt.unit;
  const conv = (ing && ing.unit_conversions) || {};
  const counts = (ing && ing.count_g) || _MB_COUNT_UNITS.some(u => conv[u]) || (conv.slice && /\b(bread|toast|loaf|sourdough|rye|cheese)\b/i.test(ing.name || ""));
  // nobody means 3 grams by a bare "3": with nothing else to go on it's three of them
  if (amt && amt.qty < 20 && (counts || !ing || (ing.default_unit || "g") === "g")) return "each";
  return (ing && ing.default_unit) || "g";
}

function _mbFormatAmount(qty, unit) {
  const n = Number(qty);
  const shown = Number.isFinite(n) ? String(Math.round(n * 100) / 100) : "";
  if (unit === "each") return shown;
  return unit && unit !== "g" ? `${shown} ${unit}` : (unit === "g" ? `${shown} g` : shown);
}

function _mbStat(row, compact) {
  const kcal = Math.round(row.calories_kcal);
  if (!kcal && !row.protein_g) return "";
  return compact ? String(kcal) : `${kcal} · ${row.protein_g.toFixed(0)}g`;
}

function _mbShortDay(iso) {
  return new Date(iso + "T00:00:00").toLocaleDateString(undefined, { weekday: "short" });
}
