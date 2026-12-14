/* The shopping list that sits beside the plan: what the week's meals need
 * at the store on top, what they need at the farmer's market underneath.
 * Docked on the right every day, always for the week you're shopping FOR
 * (plan.js decides which that is and passes the label).
 *
 * The two sections are one list split by destination, not two kinds of
 * thing. Every ingredient written into any meal lands in one of them
 * automatically — vegetables at the market, garlic and frozen peas at the
 * store (aisles.py owns that rule) — so the plan and the lists can't
 * drift apart. The ⇄ on a row moves an item to the other list for good.
 *
 * Each section is headed by the real shop it's for, picked by name from
 * what's actually near you (storepicker.js), and totals itself from
 * remembered or live prices. A row with no price shows a dash and is
 * counted separately: a total that quietly skipped items would read as
 * though it were complete.
 *
 * The farmer's-market section also keeps the freeform lines ("3 eggplant")
 * — typed straight in, never parsed, still the fastest way to note
 * something you'll just grab.
 *
 * A name is a whole entry; the amount beside it is optional and kept
 * exactly as typed ("2 lb", "a dozen") — never turned into grams.
 *
 * The usuals: what's been added by hand week after week comes back as a
 * dimmed row under each section (groceries.suggestions). Tap it and it's on
 * the list; ✕ it and it's gone for the week, and counts against coming
 * back. On a phone they wait behind the ▾ at the end of the add bar, so
 * tapping the bar to type is just typing. Rows swipe away on a phone.
 */
window.App = window.App || {};

const GP_CART = '<path d="M6 6h15l-2 9H8L5 3H2"/><circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/>';
const GP_BASKET = '<path d="M3 9h18l-1.5 11H4.5Z"/><path d="M8 9V6a4 4 0 0 1 8 0v3"/>';
const GP_SWAP = '<path d="M7 4 3 8l4 4"/><path d="M3 8h14"/><path d="m17 20 4-4-4-4"/><path d="M21 16H7"/>';
const GP_COPY = '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>';
const GP_X = '<path d="M18 6 6 18M6 6l12 12"/>';
const GP_MEAL = '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>';
const GP_PLUS = '<path d="M12 5v14M5 12h14"/>';
const GP_SIDE = '<path d="M3 12h18a9 9 0 0 1-18 0Z"/><path d="M8 8c0-1.6 1.6-1.6 1.6-3.2M13 8c0-1.6 1.6-1.6 1.6-3.2"/>';
const GP_DOWN = '<path d="m6 9 6 6 6-6"/>';
const GP_AISLE = '<path d="M4 3v18M20 3v18"/><path d="M4 8h5M4 14h5M15 8h5M15 14h5"/>';
const GP_SNOW = '<path d="M12 2v20M4.9 7l14.2 10M4.9 17 19.1 7"/><path d="m9 4 3 2 3-2M9 20l3-2 3 2"/>';
const GP_PANTRY = '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16M9.5 11v2M14.5 11v2"/>';   // the whole pantry: a wide two-door cupboard
const GP_FRIDGE = '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M5 10h14M9 5v2M9 13v3"/>';
// dry goods: a jar with its lid -- nothing like the fridge's tall box
const GP_DRY = '<path d="M8 2h8v3H8z"/><path d="M7 5h10l1 3v12a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8z"/><path d="M6 11h12M6 17h12"/>';
const GP_CAMERA = '<path d="M3 8a2 2 0 0 1 2-2h2l2-3h6l2 3h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><circle cx="12" cy="13" r="4"/>';
const GP_CHECK = '<path d="M20 6 9 17l-5-5"/>';
const GP_POT = '<path d="M4 10h16v7a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3Z"/><path d="M2 10h20"/><path d="M9 6c0-1 1-1 1-2M14 6c0-1 1-1 1-2"/>';   // made in bulk (bulk.js)
const GP_PLACES = { fridge: [GP_FRIDGE, "Fridge"], pantry: [GP_DRY, "Dry"], freezer: [GP_SNOW, "Freezer"] };
const gpPlace = (where, cls = "") => `<span class="gp-place where-${where} ${cls}" title="${GP_PLACES[where][1]}">${App.icon(GP_PLACES[where][0])}</span>`;
const GP_BARCODE = '<path d="M4 5v14M7 5v14M11 5v14M14 5v14M18 5v14M20 5v14"/>';
const GP_SEARCH = '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>';
const GP_PICTURE = '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m4 19 5-5 4 4 3-3 4 4"/>';
const GP_RECEIPT = '<path d="M5 3h14v18l-2.5-1.5L14 21l-2-1.5L10 21l-2.5-1.5L5 21Z"/><path d="M8.5 8h7M8.5 12h7M8.5 16h4"/>';
/* One small camera frame -> is a receipt in front of it, and how crisp is it? Code only (the model reads the
 * picture once it's taken). A receipt = a tall-enough patch of pale paper with many separate lines of print;
 * a barcode, a shelf or a blank wall has no such lines. `sharp` = edge energy against contrast: the higher,
 * the better focused, so frames of the same receipt can be ranked. */
function _gpReceiptLook(rgba, w, h) {
  const g = new Uint8Array(w * h), pale = new Uint8Array(w * h);
  const hist = new Uint32Array(256);
  for (let i = 0, p = 0; i < g.length; i++, p += 4) {
    const r = rgba[p], gr = rgba[p + 1], b = rgba[p + 2];
    g[i] = (r * 3 + gr * 6 + b) / 10; hist[g[i]]++;
  }
  let top = 255, seen = 0;                       // the paper's level: the 90th percentile, whatever the lighting
  while (top > 0 && (seen += hist[top]) < g.length * 0.1) top--;
  const cut = Math.max(90, top * 0.72);
  for (let i = 0, p = 0; i < g.length; i++, p += 4) {
    const r = rgba[p], gr = rgba[p + 1], b = rgba[p + 2];
    pale[i] = g[i] >= cut && Math.max(r, gr, b) - Math.min(r, gr, b) < 70 ? 1 : 0;
  }
  const span = (n, ok) => {                      // the longest unbroken run of i in [0,n) that passes
    let best = [0, 0], from = -1;
    for (let i = 0; i <= n; i++) {
      if (i < n && ok(i)) { if (from < 0) from = i; }
      else if (from >= 0) { if (i - from > best[1] - best[0]) best = [from, i]; from = -1; }
    }
    return best;
  };
  const [x0, x1] = span(w, x => { let n = 0; for (let y = 0; y < h; y++) n += pale[y * w + x]; return n > h * 0.35; });
  const no = { receipt: false, sharp: 0, lines: 0, g };
  if (x1 - x0 < w * 0.25) return no;
  const [y0, y1] = span(h, y => { let n = 0; for (let x = x0; x < x1; x++) n += pale[y * w + x]; return n > (x1 - x0) * 0.4; });
  if (y1 - y0 < h * 0.35) return no;
  const ix0 = x0 + Math.round((x1 - x0) * 0.04), ix1 = x1 - Math.round((x1 - x0) * 0.04);
  let lines = 0, inLine = false, paper = 0, n = 0, sum = 0, sq = 0, lap = 0;
  for (let y = y0; y < y1; y++) {
    let ink = 0;
    for (let x = ix0; x < ix1; x++) { const v = g[y * w + x]; if (v < cut * 0.85) ink++; else paper++; }
    const f = ink / (ix1 - ix0);
    if (!inLine && f > 0.05 && f < 0.7) { inLine = true; lines++; } else if (inLine && f < 0.02) inLine = false;
  }
  for (let y = Math.max(1, y0); y < Math.min(h - 1, y1); y++)
    for (let x = Math.max(1, ix0); x < Math.min(w - 1, ix1); x++) {
      const i = y * w + x, v = g[i], l = 4 * v - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
      n++; sum += v; sq += v * v; lap += l * l;
    }
  const variance = n ? sq / n - (sum / n) ** 2 : 0;
  const sharp = variance > 25 ? lap / n / variance : 0;
  return { receipt: lines >= 7 && paper > (y1 - y0) * (ix1 - ix0) * 0.65, sharp, lines, g };
}
const GP_SHARP_MIN = 0.8;        // below this the print is mush: keep waiting for focus

const GP_WARN = '<path d="M12 3 2 20h20Z"/><path d="M12 10v4M12 17h.01"/>';
const GP_USUAL = '<path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/>';
const gpPhone = () => window.matchMedia("(max-width: 760px)").matches;

App.groceriesPanel = {
  _container: null,
  _weekStart: null,    // the grocery list's week
  _marketWeek: null,   // the farmer's market list's week: it resets on its own (groceries.list_week)
  _onCount: null,
  _timer: null,
  _title: "",
  _range: "",
  _shops: { grocery: null, market: null },
  _sugOpen: { grocery: false, market: false },   // phone only: the ▾ in the add bar
  _stockOpen: true,    // the Pantry opens already unfolded (Storm 2026-10-31)
  _addQueue: Promise.resolve(),
  _pending: [],        // typed but still being looked up (USDA, ~3 s each): shown at once, faintly

  mount(container, weekStart, onCount, title, range, marketWeek) {
    this._container = container;
    this._weekStart = weekStart;
    this._marketWeek = marketWeek || weekStart;
    this._onCount = onCount || null;
    this._title = title || "This week";
    this._range = range || "";
    container.innerHTML = "";   // a new mount draws its own frame (title, week)
    this.refresh();
  },

  // Called on every plan edit (a new meal changes what's needed), so it's
  // debounced and it restores whatever field was focused -- a redraw
  // triggered by a commit two columns away must not eat what's being typed
  // into the list.
  // `quick`: a change in the plan only moves the grocery rows and the stock -- the catalog, the market lines and the
  // usuals haven't changed, so they aren't fetched again (on a phone each fetch is seconds of Python)
  refresh(quick = false) {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this._reload(quick).catch(() => {}), quick ? 60 : 300);
  },

  /* When you last left a shop of this kind (ms): the server's trip files, or the phone's own record. */
  _tripOf(kind) {
    const a = window.MealsAndroid;
    const own = a && a.lastTripOf ? Number(a.lastTripOf(kind)) || 0 : (a && a.lastTrip ? Number(a.lastTrip()) || 0 : 0);
    return Math.max((this._tripKinds || {})[kind] || 0, own);
  },

  async _reload(quick = false) {
    if (!this._container || !this._container.isConnected) return;
    const gw = this._weekStart, mw = this._marketWeek, two = mw !== gw;
    const q = quick && this._cache && this._cache.gw === gw && this._cache.mw === mw ? this._cache : null;
    const [gRes, ingredientsRes, freeRes, gSug, mRes, mSug, stockRes] = await Promise.all([
      App.api(`/api/groceries/${gw}`),
      q ? { ingredients: (App.plan && App.plan._ingredients) || q.ing.ingredients } : App.api("/api/ingredients"),
      q ? q.free : App.api(`/api/groceries/${mw}/free-list`),
      q ? q.gSug : App.api(`/api/groceries/${gw}/suggestions`).catch(() => ({ items: [] })),
      two ? App.api(`/api/groceries/${mw}`) : null,
      two ? (q ? q.mSug : App.api(`/api/groceries/${mw}/suggestions`).catch(() => ({ items: [] }))) : null,
      App.api(`/api/stock/${gw}`).catch(() => ({ items: [] })),
    ]);
    this._cache = { gw, mw, ing: ingredientsRes, free: freeRes, gSug, mSug };
    this._tripKinds = { ...(gRes.trip_at || {}), ...((mRes && mRes.trip_at) || {}) };
    this._tripAt = Math.max(...Object.values(gRes.trip_at || {}), 0);
    this._stock = stockRes.items;
    this._meals = stockRes.meals || [];
    // The list is only what the planned meals need; what's running out waits in the Pantry's Running low.
    const low = this._stock.filter(i => i.low && !i.on_list).length;
    const pb = document.getElementById("pantry-count");
    if (pb) { pb.textContent = low ? String(low) : ""; pb.classList.toggle("on", low > 0); }
    // each section from its own week: groceries from the grocery week, the market from the market's
    const mItems = (mRes || gRes).items, mSugs = (mSug || gSug).items;
    const itemsRes = {
      items: gRes.items.filter(i => i.shop_list !== "market").concat(mItems.filter(i => i.shop_list === "market")),
      totals: { grocery: gRes.totals.grocery, market: (mRes || gRes).totals.market },
      store: gRes.store, market: gRes.market,
    };
    const sugRes = { items: gSug.items.filter(x => x.shop_list !== "market").concat(mSugs.filter(x => x.shop_list === "market")) };
    this._shops = { grocery: itemsRes.store, market: itemsRes.market };
    const focus = _gpCaptureFocus(this._container);
    this._draw(itemsRes.items, ingredientsRes.ingredients, freeRes.items, itemsRes.totals, sugRes.items);
    this._priceMissing(itemsRes.items);
    _gpRestoreFocus(this._container, focus);
    if (this._onCount) {
      this._onCount(itemsRes.items.filter(i => !i.checked).length + freeRes.items.filter(i => !i.checked).length);
    }
  },

  _draw(items, ingredients, freeItems, totals, sugs) {
    const container = this._container;
    const grocery = items.filter(i => i.shop_list !== "market");
    const market = items.filter(i => i.shop_list === "market");
    sugs = sugs || [];
    const sugFor = (kind) => sugs.filter(s => (s.shop_list === "market" ? "market" : "grocery") === kind);
    this._ingredients = ingredients;
    // The frame (and its add bars) is built once per mount and only the parts inside it refresh:
    // replacing the field being typed in drops a phone's keyboard after every Enter, so the next
    // item couldn't just be typed.
    if (!container.querySelector(".gp-head")) this._frame();
    const n = container.querySelector(".gp-stock-n"), low = this._stock.filter(i => i.low && !i.on_list).length;
    if (n) n.innerHTML = this._stock.length ? `${this._stock.length}${low ? ` · <span class="warn">${low} low</span>` : ""}` : "";

    container.querySelector('[data-list="grocery"] .gp-head-slot').innerHTML =
      this._sectionHead("grocery", GP_CART, "Groceries", grocery, totals);
    container.querySelector('[data-list="market"] .gp-head-slot').innerHTML =
      this._sectionHead("market", GP_BASKET, "Farmer's market", market, totals);
    container.querySelectorAll(".gp-stock-badges").forEach(b => b.addEventListener("click", () => this._toggleStock()));
    // the meal lines say where each comes from (fridge / dry / freezer / list): ask again
    if (App.plan && App.plan.refreshSources) App.plan.refreshSources();
    this._drawUseFirst();
    if (this._stockOpen) this._drawStock();

    const rowsOf = (id) => { const el = container.querySelector(id); el.innerHTML = ""; return el; };
    const groceryRows = rowsOf("#gp-grocery-rows");
    this._fill(groceryRows, grocery, this._pending.length ? "" : "Nothing needed yet — plan some meals.");
    const pendRow = (p) => App.el(`<div class="gp-row gp-pending">
      <span class="gp-row-name">${App.esc(p.name)}</span><span class="gp-row-need dim num">${App.esc(p.qty)}</span></div>`);
    this._pending.filter(p => p.kind !== "market").forEach(p => groceryRows.appendChild(pendRow(p)));
    const marketRows = rowsOf("#gp-market-rows");
    this._fill(marketRows, market, this._pending.some(p => p.kind === "market") ? "" : "Nothing fresh needed yet.");
    this._pending.filter(p => p.kind === "market").forEach(p => marketRows.appendChild(pendRow(p)));
    const freeRows = rowsOf("#gp-free-rows");
    const marketTrip = this._tripOf("market");
    freeItems = freeItems.filter(i => !(i.checked && marketTrip && Date.now() - marketTrip < 18 * 3600_000));
    freeItems.forEach(item => freeRows.appendChild(App.swipeAway(this._freeRow(item), async () => {
      const wk = this._marketWeek;
      await App.api(`/api/groceries/${wk}/free-list/${item.id}`, { method: "DELETE" });
      App.undoToast(`${item.text || "Item"} removed`, async () => {
        await App.api(`/api/groceries/${wk}/free-list/${item.id}/restore`, { method: "POST" }); this._reload();
      });
      this._reload();
    })));
    ["grocery", "market"].forEach(kind => {
      const wrap = rowsOf(`#gp-${kind}-sugs`);
      const mine = sugFor(kind);
      mine.forEach(s => wrap.appendChild(this._sugRow(s)));
      const btn = container.querySelector(`.gp-sug-toggle[data-list="${kind}"]`);
      btn.hidden = !mine.length;
      btn.title = `${mine.length} usual${mine.length > 1 ? "s" : ""}`;
      btn.querySelector(".gp-sug-n").textContent = mine.length;
    });

    this._wireStoreHeads();
    this._wireCopy();
  },

  _frame() {
    const container = this._container;
    // a phone's datalist pops the whole catalog the moment the bar is tapped
    const sugToggle = (kind) => `<button class="icon-btn gp-sug-toggle" data-list="${kind}" hidden>${App.icon(GP_DOWN)}<span class="gp-sug-n num"></span></button>`;
    const open = (kind) => this._sugOpen[kind] ? " sug-open" : "";
    // enterkeyhint "enter", not "done": done asks the keyboard to go away; Enter here means "next item"
    container.innerHTML = `
      <div class="gp-head">
        <span class="gp-head-title">${App.esc(this._title)}</span>
        <span class="gp-head-range dim num">${App.esc(this._range)}</span>
      </div>
      <div class="gp-usefirst" hidden></div>
      <div class="gp-section${open("grocery")}" data-list="grocery">
        <div class="gp-head-slot"></div>
        <div class="gp-rows" id="gp-grocery-rows"></div>
        <div class="gp-add-row" data-kind="grocery">
          <input class="gp-add-name" placeholder="Add an item…" autocomplete="off" spellcheck="false" enterkeyhint="enter">
          <input class="gp-add-qty" placeholder="qty" spellcheck="false" enterkeyhint="enter">
          ${sugToggle("grocery")}
        </div>
        <div class="gp-rows gp-sugs" id="gp-grocery-sugs"></div>
      </div>
      <div class="gp-section gp-market${open("market")}" data-list="market">
        <div class="gp-head-slot"></div>
        <div class="gp-rows" id="gp-market-rows"></div>
        <div class="gp-rows gp-free" id="gp-free-rows"></div>
        <div class="gp-add-row" data-kind="market">
          <input class="gp-add-name" placeholder="Add an item…" autocomplete="off" spellcheck="false" enterkeyhint="enter">
          <input class="gp-add-qty" placeholder="qty" spellcheck="false" enterkeyhint="enter">
          ${sugToggle("market")}
        </div>
        <div class="gp-rows gp-sugs" id="gp-market-sugs"></div>
      </div>
      <div class="gp-section gp-stock${this._stockOpen ? " open" : ""}">
        <div class="gp-stock-headrow">
        <button class="gp-section-head gp-stock-head" title="What's in the kitchen">
          <span class="field-label">${App.icon(GP_PANTRY)} Pantry</span>
          <span class="gp-count dim num gp-stock-n"></span>
          <span class="gp-stock-chev">${App.icon(GP_DOWN)}</span>
        </button>
        </div>
        <div class="gp-stock-body"${this._stockOpen ? "" : " hidden"}>
        <div class="gp-rows" id="gp-stock-rows"></div>
        <div class="gp-add-row gp-stock-addrow">
          <input class="gp-stock-name" placeholder="Add to pantry…" autocomplete="off" spellcheck="false" enterkeyhint="enter">
          <input class="gp-stock-qty" placeholder="qty" spellcheck="false" enterkeyhint="enter">
          <span class="gp-stock-pick">
            <button class="icon-btn where-fridge" data-where="fridge" title="Fridge">${App.icon(GP_FRIDGE)}</button>
            <button class="icon-btn where-pantry" data-where="pantry" title="Dry">${App.icon(GP_DRY)}</button>
            <button class="icon-btn where-freezer" data-where="freezer" title="Freezer">${App.icon(GP_SNOW)}</button>
          </span>
        </div>
        <div class="gp-scan" hidden></div>
        <!-- at the foot, and stuck there: find something, or point the one camera at it (Storm 2026-12-03) -->
        <div class="gp-stock-search">
          <label class="gp-stock-qbox">${App.icon(GP_SEARCH)}<input class="gp-stock-q" type="search" placeholder="Search pantry…" value="${App.esc(this._stockQ || "")}" autocomplete="off" spellcheck="false" enterkeyhint="search"></label>
          <button class="icon-btn gp-stock-qadd" title="Not here — add it">${App.icon(GP_PLUS)}</button>
          <button class="icon-btn gp-stock-camera" title="Camera: barcodes, receipts, or a photo of the shelves">${App.icon(GP_CAMERA)}</button>
        </div>
        </div>
      </div>
    `;
    container.querySelector(".gp-stock-head").addEventListener("click", () => this._toggleStock());
    this._wireStockAdd();
    container.querySelectorAll(".gp-sug-toggle").forEach(btn => {
      btn.addEventListener("click", () => {
        const kind = btn.dataset.list;
        this._sugOpen[kind] = !this._sugOpen[kind];
        btn.closest(".gp-section").classList.toggle("sug-open", this._sugOpen[kind]);
      });
    });
    this._wireAdd();
  },

  _wk(kind) { return kind === "market" ? this._marketWeek : this._weekStart; },

  /* Unpriced rows at a store with live prices (Ralphs and the other Kroger banners) are looked
   * up by themselves, in the background -- each at most once a day, so an item the store doesn't
   * carry isn't asked about on every redraw. The list redraws when any price came back. */
  _priceMissing(items) {
    if (this._pricing) return;
    let tried = {};
    try { tried = JSON.parse(localStorage.getItem("meals.priced") || "{}"); } catch (e) {}
    const day = new Date().toDateString();
    const todo = items.filter(i => (i.price == null || i.aisle_known === false) && (this._shops[i.shop_list] || {}).chain === "kroger"
                                   && tried[i.ingredient_id] !== day);
    if (!todo.length) return;
    const batch = todo.slice(0, 6);
    batch.forEach(i => { tried[i.ingredient_id] = day; });
    try { localStorage.setItem("meals.priced", JSON.stringify(tried)); } catch (e) {}
    this._pricing = true;
    const byWeek = {};
    batch.forEach(i => (byWeek[this._wk(i.shop_list)] = byWeek[this._wk(i.shop_list)] || []).push(i.ingredient_id));
    Promise.all(Object.entries(byWeek).map(([w, ids]) =>
      App.api(`/api/groceries/${w}/prices/lookup`, { method: "POST", body: { ids } }).catch(() => ({ found: 0 }))))
      .then(rs => { this._pricing = false; if (rs.some(r => r.found)) this.refresh(); })
      .catch(() => { this._pricing = false; });
  },

  _sectionHead(kind, icon, label, rows, totals) {
    const shop = this._shops[kind];
    const total = (totals && totals[kind]) || {};
    const money = total.estimated !== null && total.estimated !== undefined
      ? `$${total.estimated.toFixed(2)}` : "";
    // just the price (Storm 2026-10-18); what it leaves out is said on hover, not hidden
    const tip = total.unpriced ? `Not counted: ${total.unpriced} item${total.unpriced > 1 ? "s" : ""} with no price yet` : "Estimated, at this store";
    return `
      <div class="gp-section-head">
        <span class="field-label">${App.icon(icon)} ${label}</span>
        ${kind === "market" && this._marketWeek !== this._weekStart ? `<span class="gp-head-range dim num" title="The market list moved on by itself after the market trip">${App.esc(_gpRange(this._marketWeek))}</span>` : ""}
        ${total.to_freezer || total.wasted ? `<button class="gp-stock-badges num" title="${[total.to_freezer ? `${total.to_freezer} with extra for the freezer` : "", total.wasted ? `${total.wasted} likely to go bad before it's used` : ""].filter(Boolean).join(" · ")} — tap for what's on hand">${total.to_freezer ? `${App.icon(GP_SNOW)}${total.to_freezer}` : ""}${total.wasted ? `<span class="warn">${App.icon(GP_WARN)}${total.wasted}</span>` : ""}</button>` : ""}
        <span class="gp-total num" title="${tip}">${money}</span>
        <button class="icon-btn gp-copy" data-list="${kind}" title="Copy list">${App.icon(GP_COPY)}</button>
      </div>
      <button class="gp-store" data-kind="${kind}" title="Pick the shop this list is for">
        ${shop ? App.esc(shop.name) : "Pick a store"}
        ${shop && shop.chain === "kroger" ? '<span class="sp-live">live</span>' : ""}
      </button>
    `;
  },

  _fill(wrap, rows, emptyText) {
    if (!rows.length) {
      if (!emptyText) return;
      wrap.appendChild(App.el(`<div class="gp-empty">${App.esc(emptyText)}</div>`));
      return;
    }
    // At a store that says where things are (Ralphs does), grouped by aisle in walking order --
    // departments like Produce first, then Aisle 1, 2…; what it doesn't carry last.
    // Otherwise grouped by the meal that needs it, in the order next week cooks them; an item more
    // than one meal needs sits under the first (its tooltip names the rest). What was added by hand
    // follows under "Added" -- headed only when there are meal groups above it.
    const onHand = rows.filter(r => r.covered);
    // Ticked, and you've since left the shop = bought: it's in the Pantry now (fridge / dry / freezer, where Kroger
    // keeps it), so it leaves the list. Ticked while you're still shopping stays, struck through.
    const kind = rows.length && rows[0].shop_list === "market" ? "market" : "grocery";
    const tripAt = this._tripOf(kind);
    // No trip seen but it was ticked and the day is over (9 pm, or 6 am after a later tick): you went, so it counts as bought
    // (the Pantry already counted it the moment it was ticked) and it leaves the list.
    const dayOver = (t) => { const d = new Date(t), e = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 21);
                             if (t > e.getTime()) { e.setDate(e.getDate() + 1); e.setHours(6); } return Date.now() > e.getTime(); };
    const gone = (r) => r.checked && ((tripAt && (r.checked_at ? tripAt > r.checked_at : Date.now() - tripAt < 18 * 3600_000))
                                     || (r.checked_at && dayOver(r.checked_at)));
    const boughtN = rows.filter(r => !r.covered && gone(r)).length;
    rows = rows.filter(r => !r.covered && !gone(r));
    const groups = new Map();
    const byAisle = rows.some(r => r.aisle);
    // departments (Produce, Fruit, Deli -- Kroger numbers them 0 or 105) before the numbered aisles
    const aisleKey = r => !r.aisle ? [1e9, 0] : /^aisle\b/i.test(r.aisle) ? [r.aisle_num ?? 999, r.aisle_bay ?? 0] : [-1, 0];
    [...rows].sort(byAisle
        ? (a, b) => { const x = aisleKey(a), y = aisleKey(b);
                      return x[0] - y[0] || (x[0] === -1 ? a.aisle.localeCompare(b.aisle) : 0) || x[1] - y[1]; }
        : (a, b) => (a.meal_order ?? 1e9) - (b.meal_order ?? 1e9))
      .forEach(item => {
        const key = byAisle ? (item.aisle || "Other") : (item.meals && item.meals.length ? item.meals[0] : "");
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(item);
      });
    const headed = [...groups.keys()].some(k => k);
    groups.forEach((items, meal) => {
      if (headed) wrap.appendChild(App.el(`<div class="gp-group">${App.icon(byAisle ? GP_AISLE : meal ? GP_MEAL : GP_PLUS)}<span>${App.esc(meal || "Added")}</span></div>`));
      items.forEach(item => {
        const row = this._structuredRow(item);
        if (item.meals && (item.meals.length > 1 || byAisle && item.meals.length)) row.querySelector(".gp-row-name").title = "For " + item.meals.join(", ");
        // ONE secondary line: which meal(s) it's for, the store's product, and a warning if it may go bad.
        // The need / on-hand / lasts-till math stays on the row, folded away: tap the line to open it.
        const forMeals = byAisle ? (item.meals || []) : (item.meals || []).slice(1);
        const bits = [];
        if (forMeals.length) bits.push(`<span class="gp-sub-meals">${App.icon(GP_MEAL)}<span>${byAisle ? "" : "also "}${App.esc(forMeals.join(" · "))}</span></span>`);
        if (item.product) bits.push(`<span class="gp-sub-prod">${App.esc(item.product)}</span>`);
        if (item.wasted_g > 0.5) bits.push(`<span class="warn" title="Won't keep till it's next used — plan a meal with it, or buy less">${App.icon(GP_WARN)} ${_gpUs(item.wasted_g)} may go bad</span>`);
        const hasMath = !!row.querySelector(".gp-math");
        if (bits.length || hasMath) {
          const sub = App.el(`<div class="gp-sub${hasMath ? " more" : ""}" title="${App.esc((item.meals || []).join(", "))}">${bits.join("")}</div>`);
          if (hasMath) sub.addEventListener("click", (e) => { if (!e.target.closest("a,button,input")) row.classList.toggle("open"); });
          const math = row.querySelector(".gp-math");
          row.insertBefore(sub, math || null);
        }
        wrap.appendChild(App.swipeAway(row, async () => {
          const wk = this._wk(item.shop_list);
          await App.api(`/api/groceries/${wk}/items/${item.ingredient_id}`, { method: "DELETE" });
          App.undoToast(`${item.name} off the list`, async () => {
            await App.api(`/api/groceries/${wk}/items/${item.ingredient_id}/restore`, { method: "POST" }); this._reload();
          });
          this._reload();
        }));
      });
    });
    if (boughtN) {
      const note = App.el(`<button class="gp-group gp-bought-note">${App.icon(GP_CHECK)}<span>${boughtN} bought — in your Pantry</span></button>`);
      note.addEventListener("click", () => this.openPantry({ focus: false }));
      wrap.appendChild(note);
    }
    // what the meals take from the pantry or freezer: nothing to buy, said where it comes from
    if (onHand.length) {
      wrap.appendChild(App.el(`<div class="gp-group">${App.icon(GP_PANTRY)}<span>On hand</span></div>`));
      onHand.forEach(item => {
        const till = item.runs_out ? ` · lasts till ~${_gpDay(item.runs_out)}` : "";
        const row = App.el(`<div class="gp-row gp-onhand" title="Tap for what's on hand">
          <span class="gp-onhand-icon">${App.icon(item.freezes && item.keep_days < 14 ? GP_SNOW : GP_PANTRY)}</span>
          <span class="gp-row-name">${App.esc(item.name)}</span>
          <span class="gp-row-need dim num">${App.esc(item.need_text || "")}${till}</span>
        </div>`);
        row.addEventListener("click", () => this._toggleStock(true, true));
        wrap.appendChild(row);
      });
    }
  },

  // ── Pantry: what's on hand -- running low, fridge, pantry, freezer (stock.py) ──
  // the Pantry button: open it and bring it into view
  /* The Pantry button: unfold the Pantry and scroll to its head, where the camera is. The list may still be drawing
   * when this is called (it was just opened), so it tries again for a few seconds. */
  /* What goes bad soonest, at the very top (Storm 2026-12-13): fresh things and cooked meals to use within
   * USE_FIRST_DAYS. They stay in their own section below; a tap goes to that row. */
  _drawUseFirst() {
    const box = this._container && this._container.querySelector(".gp-usefirst");
    if (!box) return;
    const today = _planToday(), until = _gpAddDays(today, 5), tomorrow = _gpAddDays(today, 1);
    const due = (this._stock || []).filter(i => i.use_by && i.use_by <= until && i.fridge_g > 0.5)
      .map(i => ({ key: i.ingredient_id, name: i.name, where: i.where, by: i.use_by }))
      .concat((this._meals || []).filter(m => m.where !== "freezer" && m.use_by && m.use_by <= until)
        .map(m => ({ key: `meal:${m.recipe_id}:${m.where}`, name: m.name, where: m.where, by: m.use_by })))
      .sort((a, b) => a.by.localeCompare(b.by) || a.name.localeCompare(b.name));
    const html = due.length ? `<span class="gp-usefirst-label">${App.icon(GP_WARN)} Use first</span>` + due.map(d =>
      `<button class="gp-usefirst-chip${d.by <= tomorrow ? " warn" : ""}" data-key="${App.esc(d.key)}">` +
      `<span class="where-${d.where}">${App.icon((GP_PLACES[d.where] || GP_PLACES.fridge)[0])}</span>${App.esc(d.name)}` +
      `<span class="gp-usefirst-by">${d.by <= today ? "today" : d.by === tomorrow ? "tomorrow" : _gpDay(d.by)}</span></button>`).join("") : "";
    if (box._html === html) return;           // only a real change redraws it
    box._html = html;
    box.innerHTML = html;
    box.hidden = !due.length;
    box.querySelectorAll(".gp-usefirst-chip").forEach(b => b.addEventListener("click", () => this._showRow(b.dataset.key)));
  },

  _showRow(key) {
    if (this._stockQ) {                        // a search in the box could be hiding the row
      this._stockQ = "";
      const q = this._container.querySelector(".gp-stock-q");
      if (q) q.value = "";
    }
    this._flash = { key, until: Date.now() + 2200 };
    if (!this._stockOpen) this._toggleStock(true); else this._drawStock();
    setTimeout(() => {
      const row = this._container && this._container.querySelector(`#gp-stock-rows [data-key="${CSS.escape(key)}"]`);
      if (row) row.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 80);
  },

  openPantry(opts = {}) {
    this._stockOpen = true;
    let tries = 0;
    const go = () => {
      const head = this._container && this._container.isConnected && this._container.querySelector(".gp-stock-headrow");
      if (!head) { if (tries++ < 20) setTimeout(go, 150); return; }
      if (!this._container.querySelector(".gp-stock").classList.contains("open")) this._toggleStock(true);
      head.scrollIntoView({ block: "start", behavior: "smooth" });
      // the Pantry button means "add a pantry item": the cursor goes in the pantry's add box, not a grocery one
      const box = this._container.querySelector(".gp-stock-name");
      if (box && opts.focus !== false) box.focus({ preventScroll: true });
    };
    go();
  },

  // a section of the list like the other two, under the market: one click on its heading opens it
  _toggleStock(open, scroll = false) {
    this._stockOpen = open === undefined ? !this._stockOpen : open;
    const sec = this._container.querySelector(".gp-stock");
    sec.classList.toggle("open", this._stockOpen);
    sec.querySelector(".gp-stock-body").hidden = !this._stockOpen;
    if (this._stockOpen) {
      this._drawStock();
      this._loadStock();
      if (scroll) requestAnimationFrame(() => sec.scrollIntoView({ block: "start", behavior: "smooth" }));
    }
  },

  async _loadStock() {
    const res = await App.api(`/api/stock/${this._weekStart}`).catch(() => null);
    if (res) { this._stock = res.items; this._meals = res.meals || []; this._drawStock(); }
  },

  // "garlic · 2 heads · dry": on top of what's there; no section picked = where it usually lives
  _wireStockAdd() {
    const c = this._container;
    const nameIn = c.querySelector(".gp-stock-name"), qtyIn = c.querySelector(".gp-stock-qty");
    let where = null;
    const paint = () => c.querySelectorAll(".gp-stock-pick button").forEach(x => x.classList.toggle("on", x.dataset.where === where));
    const add = async () => {
      let name = nameIn.value.trim(), qty = qtyIn.value.trim();
      if (!name) return false;
      if (!qty) [name, qty] = _gpSplitAmount(name);
      if (!qty) {                                     // no amount typed: the usual pack (its saved size, else the store's), then ask
        const have = (this._ingredients || []).find(i => (i.name || "").toLowerCase() === name.toLowerCase());
        qty = have && have.pack_size && have.pack_size.text || "";
        if (!qty) { try { qty = ((await App.api("/api/usual-pack", { method: "POST", body: { name } })) || {}).text || ""; } catch (e) { qty = ""; } }
        if (!qty) { qtyIn.focus(); return false; }   // still nothing: ask for it, keeping the place picked
      }
      nameIn.value = ""; qtyIn.value = ""; nameIn.focus();
      await this._addStock(name, qty, where);
      where = null; paint();
      this._reload();
      return true;
    };
    // the fridge / dry / freezer icon sends it: with something typed, tapping a place adds it there at once
    c.querySelectorAll(".gp-stock-pick button").forEach(b => {
      b.addEventListener("mousedown", (e) => e.preventDefault());   // keep the keyboard / caret where it is
      b.addEventListener("click", () => {
        where = (!nameIn.value.trim() && where === b.dataset.where) ? null : b.dataset.where;   // nothing typed: it just picks (or un-picks) the place
        paint();
        if (nameIn.value.trim()) add();
      });
    });
    [nameIn, qtyIn].forEach(i => i.addEventListener("keydown", e => {
      if (e.key !== "Enter" && e.keyCode !== 13) return;
      e.preventDefault();
      if (i === nameIn) App.ingSuggest.takeActive(nameIn);
      add();
    }));
    // what's in the catalog, and saved meals (a meal's name + a count puts meal blocks away)
    _gpSuggest(nameIn, qtyIn, { week: () => this._weekStart,
      extra: () => ((App.plan && App.plan._recipes) || []).map(r => ({ name: r.name, reason: "meal" })) });
    const q = c.querySelector(".gp-stock-q");
    q.addEventListener("input", () => { this._stockQ = q.value; this._filterStock(); });
    q.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.keyCode === 13) { e.preventDefault(); q.blur(); } });
    c.querySelector(".gp-stock-qadd").addEventListener("click", () => {
      nameIn.value = q.value.trim(); q.value = ""; this._stockQ = ""; this._filterStock();
      qtyIn.focus();
    });
    c.querySelector(".gp-stock-camera").addEventListener("click", () => this._barcode());
    this._drawScan();
  },

  /* The search box: rows that don't have every word typed are hidden, and a section with none left goes with
   * them. Only hides -- nothing is redrawn, so typing never moves the caret or reorders anything. */
  _filterStock() {
    const c = this._container, wrap = c && c.querySelector("#gp-stock-rows");
    if (!wrap) return;
    const words = (this._stockQ || "").toLowerCase().split(/\s+/).filter(Boolean);
    let head = null, shown = 0, any = 0;
    const close = () => { if (head) head.hidden = words.length > 0 && !shown; };
    for (const el of wrap.children) {
      if (el.classList.contains("gp-stock-sub")) { close(); head = el; shown = 0; continue; }
      const name = el.querySelector(".gp-row-name"), edit = el.querySelector(".gp-se-name");
      if (!name && !edit) continue;                       // the empty note
      const text = (name ? name.textContent : edit.value).toLowerCase();
      const hit = words.every(w => text.includes(w));
      el.hidden = !hit;
      if (hit) { shown++; any++; }
    }
    close();
    const add = c.querySelector(".gp-stock-qadd");
    if (add) add.classList.toggle("show", words.length > 0 && !any);
  },

  /* A photo from the one camera: a receipt or the shelves (receipt_scan.py tells which). Either way it comes
   * back as rows to tick, never straight in. */
  async _readPhoto(image) {
    if (!this._stockOpen) this._toggleStock(true);
    const where = this._scanWhere || null;
    this._scan = { reading: true };
    this._drawScan();
    this._showScan();
    try {
      const reading = this._scan;
      const res = await this._scanStream({ image, where, week: this._weekStart }, (rows) => {
        if (this._scan !== reading) return;
        const first = !reading.preview;
        reading.preview = rows;
        this._drawScan();
        if (first) this._showScan();
      });
      if (res.kind === "receipt") {
        this._scan = { receipt: res.receipt, rows: res.items.map(r => ({ ...r, was: { name: r.name, qty: r.qty, where: r.where } })) };
        if (!res.items.length) App.toast(res.receipt.id ? "Receipt saved — no food on it" : "No food on that receipt");
      } else {
        this._scan = { where: res.where, rows: res.items.map(r => ({ ...r, on: r.on !== false, was: { name: r.name, qty: r.qty, where: r.where } })) };
      }
      if (!res.items.length) { this._scan = null; if (res.kind !== "receipt") App.toast("Nothing in that photo to add"); }
    } catch (err) {
      this._scan = null;
      App.toast(`Couldn't read the photo — ${err.message}`);
    }
    this._drawScan();
    this._showScan();
  },

  /* The scan, with a receipt's lines handed to `onRows` as the model writes them. The answer is the same as
   * /scan's; a phone away from home answers in one piece (its relay), which works here too. */
  async _scanStream(body, onRows) {
    const res = await fetch(`/api/stock/${this._weekStart}/scan-stream`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const whole = !(res.headers.get("content-type") || "").includes("ndjson");
    if (!res.ok || whole || !res.body) {
      if (res.ok && whole) return res.json();
      let msg = res.statusText;
      try { msg = (await res.json()).detail || msg; } catch (e) {}
      throw new Error(msg);
    }
    const reader = res.body.getReader(), decode = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      buf += done ? "\n" : decode.decode(value, { stream: true });
      let at;
      while ((at = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, at).trim();
        buf = buf.slice(at + 1);
        if (!line) continue;
        const got = JSON.parse(line);
        if (got.done) return got.done;
        if (got.error) throw new Error(got.error);
        if (got.rows) onRows(got.rows);
      }
      if (done) throw new Error("the connection dropped");
    }
  },

  /* Straight to the rows to approve: the list opened if it was put away meanwhile (a read takes a minute), the
   * Pantry unfolded, and the top of the rows brought into view. */
  _showScan() {
    if (!this._scan || !this._container || !this._container.isConnected) return;
    if (App.plan && App.plan.toggleList) {
      App.plan.toggleList(true);
      const f = document.activeElement;                // opening the list puts the caret in a box: no keyboard over the rows
      if (f && f.tagName === "INPUT" && this._container.contains(f)) f.blur();
    }
    if (!this._stockOpen) this._toggleStock(true);
    requestAnimationFrame(() => {
      const box = this._container.querySelector(".gp-scan");
      if (box && !box.hidden) box.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  },

  /* Approved, nothing left over: the list is put away and the main page shows today. (A row that couldn't be
   * added keeps you on the rows.) */
  _backToDay() {
    const plan = App.plan;
    if (!plan || !plan.toggleList) return;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    plan.toggleList(false);
    plan._forceMode = "day"; plan._date = _planToday(); plan._band = null;
    plan.render(document.getElementById("body"));
  },

  /* Whatever was changed on these rows -- a name, an amount, a place, a tick put on or taken off -- is kept, and
   * the same line comes back that way next time (lessons.py). Only changes are sent; nothing waits on it. */
  async _teach(rows) {
    const changes = this._changes(rows);
    if (changes.length) await App.api("/api/scan-lessons", { method: "POST", body: { changes } }).catch(() => {});
  },

  _changes(rows) {
    const changes = [];
    for (const r of rows) {
      if (!r.key || !r.was) continue;
      const c = {};
      if (r.name.trim() && r.name.trim() !== r.was.name) { c.name = r.name.trim(); c.ingredient_id = r.ingredient_id || null; }
      if (r.qty.trim() && r.qty.trim() !== r.was.qty) c.qty = r.qty.trim();
      if (r.where && r.where !== r.was.where) c.where = r.where;
      if (r.chose) c.skip = !r.on;
      if (!Object.keys(c).length) continue;
      changes.push({ ...c, key: r.key, count: r.count || 1, weighed: !!r.weighed, item: r.name.trim(), was: r.was.name });
      r.was = { name: r.name.trim(), qty: r.qty.trim(), where: r.where }; r.chose = false;
    }
    return changes;
  },

  /* The ticked rows of a receipt go in together (receipt-apply): each to its place, a list row typed by hand
   * for it done with, and what was edited learned in the same request. A row whose amount can't be weighed
   * stays and says why; Enter in its amount sends just that one (`only`). */
  async _applyReceipt(sc, only = null) {
    if (sc.sending) return;
    const send = sc.rows.filter(x => x.on && x.name.trim() && (!only || x === only));
    if (!send.length) return;
    sc.sending = true;
    const unsent = sc.rows.map(r => [r, r.was, r.chose]);
    try {
      const res = await App.api(`/api/stock/${this._weekStart}/receipt-apply`, { method: "POST", body: { key: sc.receipt.key,
        changes: this._changes(sc.rows),
        rows: send.map(r => ({ name: r.name.trim(), qty: r.qty.trim() || "1", where: r.where, ingredient_id: r.ingredient_id })) } });
      const done = new Set(res.added.map(n => send[n]));
      res.failed.forEach(n => { send[n].failed = (res.why || {})[n] || "needs an amount"; });
      sc.rows = sc.rows.filter(r => !done.has(r) && r.on);
      if (!sc.rows.length) this._scan = null;
      this._stock = res.items;
      this._meals = res.meals || this._meals;
      res.new.forEach(id => App.resolveLater(id, () => this.refresh()));
      if (!sc.rows.length) setTimeout(() => this._backToDay(), 0);
      const n = sc.rows.length;
      App.toast(`${done.size} added${n ? ` · ${n} need${n === 1 ? "s" : ""} an amount` : ""}`);
      if (App.plan && App.plan.refreshSources) App.plan.refreshSources();
    } catch (e) {
      unsent.forEach(([r, was, chose]) => { r.was = was; r.chose = chose; });   // the edits weren't learned
      App.toast(`Couldn't add the receipt — ${e.message}`);
    }
    sc.sending = false;
    this._drawScan();
    const stuck = this._container && this._container.querySelector(".gp-scan-row.failed .gp-se-qty");
    if (stuck) { stuck.scrollIntoView({ block: "center" }); stuck.focus(); stuck.select(); }
    this._reload();
  },

  /* Barcodes -> the Pantry, as fast as you can point. The camera stays open: each code it reads is looked
   * up and ADDED on the spot (a beep, a flash, a line on the tape), and it is already reading the next one.
   * Decoding: the browser's own BarcodeDetector where there is one, else zxing-wasm (3 ms a frame once loaded)
   * -- so the phone shell's WebView, iPhone Safari and the laptop webcam all work. Products come from Open Food
   * Facts; a code seen once is remembered here, so the second time is instant and works offline. A code nobody
   * knows waits on the tape for a name typed once; the camera does not stop for it. */
  _decoder() {
    if (this._dec) return this._dec;
    const FORMATS = ["EAN-13", "EAN-8", "UPC-A", "UPC-E"];
    this._dec = (async () => {
      if (window.BarcodeDetector) {
        try {
          const want = ["ean_13", "ean_8", "upc_a", "upc_e"];
          const have = await BarcodeDetector.getSupportedFormats();
          if (want.every(f => have.includes(f))) {
            const det = new BarcodeDetector({ formats: want });
            return async (video) => { const hits = await det.detect(video); return hits.length ? hits[0].rawValue : null; };
          }
        } catch (e) { /* fall through to the wasm one */ }
      }
      const Z = await import("https://cdn.jsdelivr.net/npm/zxing-wasm@3.1.5/dist/es/reader/index.js");
      const cv = document.createElement("canvas"), cx = cv.getContext("2d", { willReadFrequently: true });
      return async (video) => {
        const w = 640, h = Math.round(w * video.videoHeight / video.videoWidth) || 480;
        if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
        cx.drawImage(video, 0, 0, w, h);
        const hits = await Z.readBarcodes(cx.getImageData(0, 0, w, h), { formats: FORMATS, maxNumberOfSymbols: 1 });
        return hits.length ? hits[0].text : null;
      };
    })();
    this._dec.catch(() => { this._dec = null; });     // offline the first time: try again next open
    return this._dec;
  },

  _upc: {
    all() { try { return JSON.parse(localStorage.getItem("meals.v1.upc") || "{}"); } catch (e) { return {}; } },
    get(code) { return this.all()[code] || null; },
    put(code, v) {
      const all = this.all(); all[code] = v;
      const keys = Object.keys(all); if (keys.length > 400) delete all[keys[0]];
      try { localStorage.setItem("meals.v1.upc", JSON.stringify(all)); } catch (e) {}
    },
  },

  /* name + amount for a code: remembered, else Open Food Facts (6 s at most). null = nobody knows it. */
  async _product(code) {
    const known = this._upc.get(code);
    if (known) return known;
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 6000);
    try {
      const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,brands,quantity,product_quantity`, { signal: ctl.signal });
      const p = (await r.json()).product;
      if (!p || !p.product_name) return await this._usdaUpc(code);
      const brand = (p.brands || "").split(",")[0].trim();
      const full = brand && !p.product_name.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${p.product_name}` : p.product_name;
      const grams = Number(p.product_quantity) || 0;
      const out = { name: full, qty: grams ? `${Math.round(grams)} g` : ((p.quantity || "").trim() || "") };
      this._upc.put(code, out);
      return out;
    } catch (e) { return await this._usdaUpc(code); } finally { clearTimeout(t); }
  },

  /* Open Food Facts didn't have it (store brands: Whole Foods' 365, Trader Joe's…): USDA's Branded Foods by the
   * exact UPC (barcodes.py; on the phone the page fetches the URL for the Python). null = not there either. */
  async _usdaUpc(code) {
    try {
      const r = await App.api(`/api/barcode/${code}`, { method: "POST" });
      if (r && r.name) { const out = { name: r.name, qty: r.qty || "" }; this._upc.put(code, out); return out; }
    } catch (e) { /* 404: nobody has it */ }
    return null;
  },

  /* "Goya Black Beans 15.5 oz" is the catalog's "Black beans": the longest catalog name whose every word
   * is in the product's name wins; otherwise the product's own name makes a new ingredient. */
  _catalogName(product) {
    const words = new Set(product.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean));
    let best = null;
    for (const i of this._ingredients || []) {
      const ws = (i.name || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
      if (ws.length && (i.name || "").length >= 4 && ws.every(w => words.has(w)) && (!best || i.name.length > best.length)) best = i.name;
    }
    return best || product;
  },

  async _barcode() {
    // One scanner at a time: pressing the button while it's open closes it. (A second press used to start another
    // camera while the first still held it -- "Could not start video source" -- and the box sat off-screen.)
    if (this._scanner) { this._scanner.close(); return; }
    if (!this._stockOpen) this._toggleStock(true);
    const box = this._container.querySelector(".gp-scan");
    box.hidden = false;
    setTimeout(() => box.scrollIntoView({ block: "nearest", behavior: "smooth" }), 50);
    const placeBtns = Object.keys(GP_PLACES).map(w => `<button class="icon-btn where-${w}" data-where="${w}" title="${GP_PLACES[w][1]}">${App.icon(GP_PLACES[w][0])}</button>`).join("");
    box.innerHTML = `<div class="gp-scan-head"><span class="field-label">${App.icon(GP_BARCODE)} Scanning</span>
        <span class="gp-bar-n num"></span><span class="gp-stock-pick gp-bar-where">${placeBtns}</span>
        <button class="icon-btn gp-scan-x" title="Done">${App.icon(GP_X)}</button></div>
      <div class="gp-bar-view"><video class="gp-bar-video" playsinline muted></video><div class="gp-bar-frame"></div><div class="gp-bar-msg dim">Starting the camera…</div></div>
      <div class="gp-bar-shoot">
        <label class="icon-btn gp-bar-pick" title="A photo you already have">${App.icon(GP_PICTURE)}<input type="file" accept="image/*" hidden></label>
        <button class="gp-bar-shutter" title="Take the picture: a receipt, or the shelves">${App.icon(GP_RECEIPT)}<span></span>${App.icon(GP_PANTRY)}</button>
        <span></span>
      </div>
      <div class="gp-bar-tape"></div>
      <input class="gp-bar-code num" inputmode="numeric" placeholder="or type the digits · Enter" spellcheck="false" autocomplete="off">`;
    const view = box.querySelector(".gp-bar-view"), video = box.querySelector("video"), msg = box.querySelector(".gp-bar-msg");
    const tape = box.querySelector(".gp-bar-tape"), input = box.querySelector(".gp-bar-code"), counter = box.querySelector(".gp-bar-n");
    let stream = null, live = true, where = this._scanWhere || null, added = 0;
    const paintWhere = () => box.querySelectorAll(".gp-bar-where button").forEach(b => b.classList.toggle("on", b.dataset.where === where));
    paintWhere();
    box.querySelectorAll(".gp-bar-where button").forEach(b => b.addEventListener("click", () => {
      where = where === b.dataset.where ? null : b.dataset.where; this._scanWhere = where; paintWhere();
    }));
    const close = () => { live = false; if (stream) stream.getTracks().forEach(t => t.stop()); box.hidden = true; box.innerHTML = ""; this._scanner = null; this.refresh(); };
    box.querySelector(".gp-scan-x").addEventListener("click", close);
    this._scanner = { close, box };

    const pick = box.querySelector(".gp-bar-pick input");
    pick.addEventListener("change", async () => {
      const file = (pick.files || [])[0];
      if (!file) return;
      close();                                          // the reading and the rows draw in this same box
      try { await this._readPhoto(await App.shrinkPhoto(file, 2200)); }
      catch (e) { App.toast(`Couldn't read the photo — ${e.message}`); }
    });
    const shoot = async () => {
      if (!stream || !video.videoWidth) { pick.click(); return; }    // no live camera: take or choose one
      let image;
      try {                                             // the camera's full still where the browser can ask for it
        const blob = await new ImageCapture(stream.getVideoTracks()[0]).takePhoto();
        image = await App.shrinkPhoto(blob, 2200);
      } catch (e) {
        const cv = document.createElement("canvas");
        cv.width = video.videoWidth; cv.height = video.videoHeight;
        cv.getContext("2d").drawImage(video, 0, 0);
        image = cv.toDataURL("image/jpeg", 0.9);
      }
      close();
      this._readPhoto(image);
    };
    box.querySelector(".gp-bar-shutter").addEventListener("click", shoot);

    /* A receipt takes itself, as a barcode does: once one is in view and held still, the frames of the next
     * second are ranked by focus and the crispest is kept; the camera's full still is used instead when it is
     * just as crisp. Never while a barcode was just read, or a tape line still wants an answer. */
    const small = document.createElement("canvas"), sx = small.getContext("2d", { willReadFrequently: true });
    const grab = (source, sw, sh) => {                       // -> what _gpReceiptLook sees in it
      const k = 400 / Math.max(sw, sh);
      small.width = Math.round(sw * k); small.height = Math.round(sh * k);
      sx.drawImage(source, 0, 0, small.width, small.height);
      return _gpReceiptLook(sx.getImageData(0, 0, small.width, small.height).data, small.width, small.height);
    };
    let before = null, since = 0, best = null, taking = false;
    const drop = () => { since = 0; best = null; view.classList.remove("held"); if (stream) msg.hidden = true; };
    const take_ = async () => {
      taking = true; beep();
      let image = best.frame.toDataURL("image/jpeg", 0.92);
      try {
        const blob = await new ImageCapture(stream.getVideoTracks()[0]).takePhoto();
        const bmp = await createImageBitmap(blob);
        const still = grab(bmp, bmp.width, bmp.height);
        if (still.receipt && still.sharp >= best.sharp * 0.9) image = await App.shrinkPhoto(blob, 2200);
      } catch (e) { /* no full still here: the best frame is it */ }
      if (!live) return;                                     // closed meanwhile
      close();
      this._readPhoto(image);
    };
    const watch = setInterval(() => {
      if (!live) { clearInterval(watch); return; }
      if (taking || !scanning || !stream || !video.videoWidth || document.hidden) return;
      if (Date.now() - lastDetectAt < 2500 || tape.querySelector(".pending, .nope")) { drop(); return; }
      const look = grab(video, video.videoWidth, video.videoHeight);
      let moved = 255;
      if (before && before.length === look.g.length) {
        let d = 0, n = 0;
        for (let i = 0; i < look.g.length; i += 7) { d += Math.abs(look.g[i] - before[i]); n++; }
        moved = d / n;
      }
      before = look.g;
      if (!look.receipt || moved > 14) { drop(); return; }
      const now = Date.now();
      if (!since) since = now;
      view.classList.add("held"); msg.hidden = false; msg.textContent = "Receipt — hold still…";
      if (look.sharp >= GP_SHARP_MIN && (!best || look.sharp > best.sharp)) {
        const frame = document.createElement("canvas");
        frame.width = video.videoWidth; frame.height = video.videoHeight;
        frame.getContext("2d").drawImage(video, 0, 0);
        best = { sharp: look.sharp, frame };
      }
      // a second of it, taken while it's still at (nearly) its crispest; focus that keeps hunting: after 3 s
      if (best && now - since >= 1100 && (look.sharp >= best.sharp * 0.92 || now - since >= 3000)) take_();
    }, 170);

    let ctx = null;                        // one shared audio context: a beep must not wait on creating one
    const beep = () => {
      try {
        ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
        const o = ctx.createOscillator(), gn = ctx.createGain();
        o.frequency.setValueAtTime(880, ctx.currentTime); o.frequency.setValueAtTime(1320, ctx.currentTime + 0.09);   // up-chirp: got it
        o.connect(gn); gn.connect(ctx.destination);
        gn.gain.setValueAtTime(0.18, ctx.currentTime); gn.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.24);
        o.start(); o.stop(ctx.currentTime + 0.26);
      } catch (e) {}
      if (navigator.vibrate) navigator.vibrate(25);
      view.classList.remove("hit"); void view.offsetWidth; view.classList.add("hit");
    };
    const where_ = () => where;
    const addLine = (code) => {
      const row = App.el(`<div class="gp-bar-row pending"><span class="gp-bar-code-n num">${code}</span><span class="gp-bar-what">looking it up…</span></div>`);
      tape.prepend(row);
      while (tape.children.length > 12) tape.lastChild.remove();
      return row;
    };
    const done = (row, name, qty, at) => {
      row.className = "gp-bar-row ok";
      row.innerHTML = `<span class="gp-bar-tick">${App.icon(GP_CHECK)}</span><span class="gp-bar-what"><b>${App.esc(name)}</b> <span class="dim num">${App.esc(qty)}</span></span>${at ? `<span class="gp-bar-at where-${at}">${App.icon(GP_PLACES[at][0])}</span>` : ""}`;
      counter.textContent = ++added;
    };
    // nobody knows this code: name it right here on the tape (remembered for next time), or read the label from a photo.
    // The camera keeps going either way.
    const unknown = (row, code) => {
      row.className = "gp-bar-row nope";
      row.innerHTML = `<input class="gp-bar-name" placeholder="not found — what is it?" spellcheck="false" autocomplete="off">
        <button class="icon-btn gp-bar-photo" title="Read the label from a photo">${App.icon(GP_CAMERA)}</button>`;
      const ni = row.querySelector(".gp-bar-name");
      ni.addEventListener("keydown", (e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        const v = ni.value.trim(); if (!v) return;
        const p = { name: v, qty: "" }; this._upc.put(code, p); take(row, code, p);
      });
      row.querySelector(".gp-bar-photo").addEventListener("click", shoot);   // photograph the label instead
      ni.focus({ preventScroll: true });
    };
    // the amount: what the label says, else this ingredient's usual pack (said once, remembered), else it asks -- on the tape,
    // without stopping the camera. A bare "1" can't be weighed for beans or pasta, which is what "couldn't add" was.
    const usualPack = (name) => {
      const i = (this._ingredients || []).find(x => (x.name || "").toLowerCase() === name.toLowerCase());
      return i && i.pack_size && i.pack_size.text ? i.pack_size.text : "";
    };
    const ask = (row, code, name, why) => {
      row.className = "gp-bar-row nope";
      row.innerHTML = `<span class="gp-bar-what">${App.esc(why)} <b>${App.esc(name)}</b>:</span><input class="gp-bar-qty num" placeholder="15 oz" spellcheck="false" autocomplete="off">`;
      const qi = row.querySelector("input");
      qi.addEventListener("keydown", async (e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        const v = qi.value.trim(); if (!v) return;
        const at = where_();
        if (await this._addStock(name, v, at, true)) { this._upc.put(code, { name, qty: v }); done(row, name, v, at); this.refresh(); }
        else { qi.value = ""; qi.placeholder = 'try "8 oz" or "1 lb"'; }
      });
      qi.focus({ preventScroll: true });
    };
    const take = async (row, code, p) => {
      const name = this._catalogName(p.name), at = where_();
      let qty = (p.qty || "").trim() || usualPack(name);
      if (!qty) {                                   // the label gave no size: how big is one usually? (Ralphs' product for it)
        try { qty = ((await App.api("/api/usual-pack", { method: "POST", body: { name } })) || {}).text || ""; } catch (e) { qty = ""; }
      }
      if (!qty) { ask(row, code, name, "how much"); return; }
      if (await this._addStock(name, qty, at, true)) { done(row, name, qty, at); this.refresh(); return; }
      ask(row, code, name, "couldn't read the amount for");
    };
    const recent = new Map();
    const onCode = (raw) => {
      const code = String(raw).replace(/\D/g, "");
      if (code.length < 8) return;
      const now = Date.now(), last = recent.get(code);
      recent.set(code, now);
      if (last && now - last < 1500) return;       // still in view: one scan, however long it is held there
      beep();
      const row = addLine(code);
      this._product(code).then(p => { if (!live) return; p ? take(row, code, p) : unknown(row, code); });
    };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") {
      e.preventDefault();
      const v = input.value.trim(); input.value = "";
      if (!v) return;
      if (/^\d{8,14}$/.test(v)) { onCode(v); return; }
      // text = the name for the oldest code that wasn't found
      const row = tape.querySelector(".gp-bar-row.nope[data-code]");
      if (row) { const code = row.dataset.code; const p = { name: v, qty: "" }; this._upc.put(code, p); delete row.dataset.code; take(row, code, p); }
    } });
    input.addEventListener("input", () => { if (/^\d{12,14}$/.test(input.value.trim())) { const v = input.value.trim(); input.value = ""; onCode(v); } });   // a USB scanner types the digits

    // Keeps looking, but takes each code ONCE: the one just taken is ignored while it's still in front of the camera
    // (the old version re-read it on every flicker and the same item went in several times). A different barcode is
    // taken at once; the same one again only after it has been out of sight for 3 s (a second can of the same thing).
    let decode, scanning = false, busy = false, lockedCode = null, lastDetectAt = 0;
    const open = async () => {
      try { return await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } } }); }
      catch (e) { if (e && e.name === "NotAllowedError") throw e; return await navigator.mediaDevices.getUserMedia({ video: true }); }   // any camera beats none
    };
    const stopCamera = () => { if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; video.srcObject = null; };
    const loop = async () => {
      if (!live || !scanning) return;
      if (!busy && video.readyState >= 2 && video.videoWidth) {
        busy = true;
        let code = null;
        try { code = decode && await decode(video); } catch (e) {}
        busy = false;
        const digits = code ? String(code).replace(/\D/g, "") : "";
        if (digits.length >= 8 && scanning) {
          const now = Date.now(), gap = now - lastDetectAt;
          lastDetectAt = now;
          if (digits !== lockedCode || gap > 3000) { lockedCode = digits; onCode(digits); }
        }
      }
      if (live && scanning) { if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(loop); else requestAnimationFrame(loop); }
    };
    const start = async () => {
      if (scanning) return;
      view.hidden = false; msg.hidden = false; msg.textContent = "Point it at the barcode…";
      try {
        stream = await open();
        if (!live) { stopCamera(); return; }
        try { await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ focusMode: "continuous" }] }); } catch (e) {}
        video.srcObject = stream; await video.play(); msg.hidden = true;
      } catch (e) {
        msg.textContent = e && e.name === "NotAllowedError" ? "Camera not allowed — allow it in the app's settings, or type the digits"
          : e && e.name === "NotReadableError" ? "The camera is busy in another app — close it, or type the digits"
          : `Camera didn't start (${(e && e.name) || "error"}) — type the digits`;
        return;
      }
      scanning = true; busy = false; loop();
    };
    try { decode = await this._decoder(); } catch (e) { App.toast("Barcode reader didn't load — photos still work"); }
    if (!live) return;
    if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) { msg.textContent = "No camera here — type the digits (or use a USB scanner)"; return; }
    start();
  },

  /* One item into the Pantry -- typed in the add row or ticked from a photo. True = it's in. */
  async _addStock(name, qty, where, quiet = false) {
      try {
        const ings = this._ingredients || [];
        let match = ings.find(i => (i.name || "").toLowerCase() === name.toLowerCase());
        // a meal's name and a count ("chili 4", "4 blocks"): whole meal blocks put away (batches.py)
        const meal = (App.plan && App.plan._recipes || []).find(r => (r.name || "").toLowerCase() === name.toLowerCase());
        const count = qty.match(/^\s*(\d+(?:\.\d+)?)\s*(?:blocks?|servings?|srv)?\s*$/i);
        if (meal && count && (!match || /block|serv|srv/i.test(qty))) {
          const at = where === "fridge" ? "fridge" : "freezer";
          await App.api(`/api/stock/${this._weekStart}/meals`, { method: "POST", body: { recipe_id: meal.id, n: Number(count[1]), where: at } });
          App.toast(`${meal.name}: ${count[1]} in the ${at}`);
          if (App.plan && App.plan.refreshSources) App.plan.refreshSources();
          this._reload();
          return;
        }
        if (!match) {
          match = (await App.api("/api/ingredients", { method: "POST", body: { name, default_unit: "g", resolve: false } })).ingredient;
          ings.push(match);
          App.resolveLater(match.id, () => this.refresh());
        }
        await App.api(`/api/stock/${this._weekStart}`, { method: "POST", body: { ingredient_id: match.id, text: qty, where } });
        if (!quiet) App.toast(`${name}: ${qty} in the ${where === "freezer" ? "freezer" : where === "fridge" ? "fridge" : where === "pantry" ? "pantry" : "kitchen"}`);
        return true;
      } catch (e) {
        if (!quiet) App.toast(`Couldn't add ${name} — try "8 oz", "1 lb" or "3 blocks of 1 lb"`);
        return false;
      }
  },

  /* What a photo found, to check before it goes in: tick, fix a name or an amount, tap the place
   * icon to move it, then ✓ adds the ticked ones. A row that can't be added stays, marked. */
  _drawScan() {
    const box = this._container && this._container.querySelector(".gp-scan");
    if (!box) return;
    const sc = this._scan;
    box.hidden = !sc;
    if (!sc) { box.innerHTML = ""; return; }
    if (sc.reading) {
      box.innerHTML = `<div class="gp-scan-wait"><div class="spin"></div>Reading the ${sc.preview ? "receipt" : "photo"}…</div>`
        + (sc.preview || []).map(r => `<div class="gp-row gp-scan-early"><span class="gp-row-name">${App.esc(r.name)}</span>`
          + `<span class="num">${App.esc(r.qty)}</span></div>`).join("");
      return;
    }
    const n = sc.rows.filter(r => r.on).length;
    const rc = sc.receipt;
    const label = rc ? [rc.store || "Receipt", rc.date ? _gpDay(rc.date) : "", rc.total != null ? `$${rc.total.toFixed(2)}` : ""].filter(Boolean).join(" · ")
      : "From the photo";
    box.innerHTML = `<div class="gp-scan-head">
        <span class="field-label">${App.icon(rc ? GP_RECEIPT : GP_CAMERA)} ${App.esc(label)}</span>
        ${rc && rc.added_on ? `<span class="gp-scan-seen" title="Tick rows only to add them again">added ${_gpDay(rc.added_on)}</span>` : ""}
        ${rc && rc.id ? `<a class="icon-btn gp-scan-saved" href="${App.esc(rc.url)}/#id=${rc.id}" target="_blank" title="Saved in Receipts — open it">${App.icon(GP_RECEIPT)}</a>`
          : rc ? `<span class="gp-scan-seen" title="Receipts didn't answer — it's kept and sent with the next scan">not saved yet</span>` : ""}
        <button class="icon-btn gp-scan-x" title="Discard">${App.icon(GP_X)}</button>
        <button class="btn-primary gp-scan-go" title="Add the ticked ones" ${n ? "" : "disabled"}>${App.icon(GP_CHECK)} ${n}</button>
      </div>`;
    sc.rows.forEach((r) => {
      const at = r.where || sc.where;
      const mark = r.ticked ? `<span class="gp-scan-mark" title="Already ticked off the list — it's counted">${App.icon(GP_CHECK)}</span>`
        : r.on_list ? `<span class="gp-scan-mark on-list" title="On the grocery list — adding it covers the row">${App.icon(GP_CART)}</span>` : "";
      const from = [r.printed, r.price != null ? `$${r.price.toFixed(2)}` : ""].filter(Boolean).join(" · ");
      const el = App.el(`<div class="gp-row gp-scan-row${r.on ? "" : " off"}${r.failed ? " failed" : ""}">
        <label class="check"><input type="checkbox" class="gp-scan-chk" ${r.on ? "checked" : ""}><span class="box">${App.icon(GP_CHECK)}</span></label>
        <input class="gp-se-name" value="${App.esc(r.name)}" spellcheck="false" title="${r.ingredient_id ? "Already in the catalog" : "New ingredient"}">
        <input class="gp-se-qty num" value="${App.esc(r.qty)}" spellcheck="false" title="${r.estimated ? "Size guessed — it wasn't printed" : "Amount"}">
        <div class="gp-scan-sub">
          <span class="gp-scan-from dim num" title="As printed on the receipt">${App.esc(from)}</span>
          ${r.learned ? `<span class="gp-scan-mark" title="Filled in from what you changed before">${App.icon(GP_USUAL)}</span>` : ""}
          ${mark}
          ${r.failed ? `<span class="gp-scan-why">${App.esc(r.failed === true ? "needs an amount" : r.failed)}</span>` : ""}
          <span class="gp-stock-pick gp-scan-pick">${Object.keys(GP_PLACES).map(w =>
            `<button class="icon-btn where-${w}${w === at ? " on" : ""}" data-where="${w}" title="${GP_PLACES[w][1]}">${App.icon(GP_PLACES[w][0])}</button>`).join("")}</span>
        </div>
      </div>`);
      if (r.estimated) el.querySelector(".gp-se-qty").classList.add("guess");
      el.querySelector(".gp-scan-chk").addEventListener("change", (e) => { r.on = e.target.checked; r.chose = true; this._drawScan(); });
      const nm = el.querySelector(".gp-se-name");
      nm.addEventListener("input", (e) => { r.name = e.target.value; r.ingredient_id = null; });
      // the catalog's own name, picked from the dropdown, ties it to that ingredient
      _gpSuggest(nm, null, { week: () => this._weekStart, onPick: (item) => { r.name = item.name; r.ingredient_id = item.id || null; } });
      nm.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.keyCode === 13) { e.preventDefault(); App.ingSuggest.takeActive(nm); nm.blur(); } });
      el.querySelector(".gp-se-qty").addEventListener("input", (e) => { r.qty = e.target.value; r.estimated = false; });
      el.querySelector(".gp-se-qty").addEventListener("keydown", (e) => {
        if ((e.key === "Enter" || e.keyCode === 13) && rc && r.failed) { e.preventDefault(); this._applyReceipt(sc, r); }
      });
      // where it goes: picked here, sent with everything else by the button at the bottom
      el.querySelectorAll(".gp-scan-pick button").forEach(btn => btn.addEventListener("click", () => {
        r.where = btn.dataset.where;
        el.querySelectorAll(".gp-scan-pick button").forEach(x => x.classList.toggle("on", x === btn));
      }));
      box.appendChild(el);
    });
    box.querySelector(".gp-scan-x").addEventListener("click", () => { this._scan = null; this._drawScan(); });
    // and again under the last row: read down the list, send it from where you end up
    box.appendChild(App.el(`<button class="btn-primary gp-scan-go gp-scan-send" ${n ? "" : "disabled"}>${App.icon(GP_CHECK)} Add ${n} to the kitchen</button>`));
    box.querySelectorAll(".gp-scan-go").forEach(go => go.addEventListener("click", async () => {
      box.querySelectorAll(".gp-scan-go").forEach(b => { b.disabled = true; });
      if (rc) { await this._applyReceipt(sc); return; }
      await this._teach(sc.rows);
      let added = 0;
      for (const r of sc.rows.filter(x => x.on && x.name.trim())) {
        if (await this._addStock(r.name.trim(), r.qty.trim() || "1", r.where || sc.where, true)) { r.added = true; added++; }
        else r.failed = true;
      }
      sc.rows = sc.rows.filter(r => !r.added && r.on);
      if (!sc.rows.length) { this._scan = null; setTimeout(() => this._backToDay(), 0); }
      App.toast(`${added} added${sc.rows.length ? ` · ${sc.rows.length} need an amount it can weigh` : ""}`);
      this._drawScan();
      this._reload();
    }));
  },

  _drawStock() {
    this._drawUseFirst();
    this._paintStock();
    const f = this._flash;
    if (f && Date.now() < f.until) {
      const row = this._container.querySelector(`#gp-stock-rows [data-key="${CSS.escape(f.key)}"]`);
      if (row) { row.classList.add("flash"); setTimeout(() => row.classList.remove("flash"), f.until - Date.now()); }
    }
    this._filterStock();
  },

  _paintStock() {
    const wrap = this._container.querySelector("#gp-stock-rows");
    if (!wrap) return;                    // the plan was left while the stock was loading
    const items = this._stock || [], meals = this._meals || [];
    wrap.innerHTML = "";
    if (!items.length && !meals.length) {
      wrap.appendChild(App.el(`<div class="gp-empty">Nothing yet — add what's in the kitchen below; what's bought beyond the week's meals shows up here too.</div>`));
      return;
    }
    const put = async (item, body) => {
      await App.api(`/api/stock/${this._weekStart}/${item.ingredient_id}`, { method: "PUT", body });
      this._reload();
    };
    const head = (icon, label, cls = "") => wrap.appendChild(App.el(`<div class="gp-stock-sub ${cls}">${App.icon(icon)}<span>${label}</span></div>`));
    const wk = this._weekStart, soon = _gpAddDays(wk, 10);
    const day = (iso) => iso <= wk ? "this week" : "~" + _gpDay(iso);
    const when = (item) => {
      // goes off before it's used up -- months away (rice, oil) isn't worth saying
      if (item.use_by && item.use_by <= _gpAddDays(wk, 90) && (!item.runs_out || item.use_by < item.runs_out))
        return `<span class="gp-stock-when${item.use_by <= soon ? " warn" : ""}" title="Won't keep past this">use by ${day(item.use_by)}</span>`;
      return item.runs_out ? `<span class="gp-stock-when" title="When it has to be bought again">out ${day(item.runs_out)}</span>` : "";
    };
    // this week's meals take some: what's left after them
    const left = (item) => item.uses_g > 0.5 && item.left_text      // "→ 0" says nothing "out this week" doesn't
      ? `<span class="gp-stock-left dim num" title="Left after this week's meals">→ ${App.esc(item.left_text || "0")}</span>` : "";
    // and from which meals: "− 1 c · Dal, Tacos" under the row
    const usedBy = (item, frozen) => item.uses_g > 0.5 && item.used_by && item.used_by.length && (!frozen || !(item.fridge_g > 0.5))
      ? `<div class="gp-stock-uses dim" title="This week's meals take this out of what's on hand">−${App.esc(item.uses_text)} · ${item.used_by.map(App.esc).join(", ")}</div>` : "";
    const rmBtn = `<button class="icon-btn gp-stock-rm" title="Remove (used up)">${App.icon(GP_X)}</button>`;
    const keyOf = (item, frozen) => item.ingredient_id + (frozen ? ":f" : "");

    // one click on a row: name, amount and place, all editable in the row itself
    const editor = (item, frozen) => {
      const at = frozen ? "freezer" : item.where;
      const text = frozen ? item.freezer_text : item.fridge_text;
      let to = at;
      const el = App.el(`<div class="gp-row gp-stock-row gp-stock-edit">
        <input class="gp-se-name" value="${App.esc(item.name)}" spellcheck="false" enterkeyhint="done" title="Name">
        <input class="gp-se-qty num" value="${App.esc(text)}" placeholder="qty" spellcheck="false" enterkeyhint="done" title="How much there is">
        <span class="gp-stock-pick">${Object.keys(GP_PLACES).map(w =>
          `<button class="icon-btn where-${w}${w === at ? " on" : ""}" data-where="${w}" title="${GP_PLACES[w][1]}">${App.icon(GP_PLACES[w][0])}</button>`).join("")}</span>
        <button class="icon-btn gp-se-ok" title="Save">${App.icon('<path d="M20 6 9 17l-5-5"/>')}</button>
      </div>`);
      const nameIn = el.querySelector(".gp-se-name"), qtyIn = el.querySelector(".gp-se-qty");
      el.querySelectorAll(".gp-stock-pick button").forEach(b => b.addEventListener("click", () => {
        to = b.dataset.where;
        el.querySelectorAll(".gp-stock-pick button").forEach(x => x.classList.toggle("on", x === b));
      }));
      const save = async () => {
        this._stockEdit = null;
        const name = nameIn.value.trim(), qty = qtyIn.value.trim();
        try {
          if (qty !== text) await App.api(`/api/stock/${wk}/${item.ingredient_id}`, { method: "PUT", body: { text: qty || "0", frozen } });
          if (to !== at) await App.api(`/api/stock/${wk}/${item.ingredient_id}/where`, { method: "PUT", body: { to, frozen } });
          if (name && name !== item.name) {
            const res = await App.api(`/api/ingredients/${item.ingredient_id}`, { method: "PUT", body: { name } });
            if (res.merged) App.toast(`Merged into ${res.ingredient.name}`);
          }
        } catch (e) { App.toast(`Couldn't save ${item.name}`); }
        this._reload();
      };
      const cancel = () => { this._stockEdit = null; this._drawStock(); };
      el.querySelector(".gp-se-ok").addEventListener("click", save);
      [nameIn, qtyIn].forEach(i => i.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.keyCode === 13) {
          e.preventDefault();
          if (i === nameIn) App.ingSuggest.takeActive(nameIn);   // a typo fixed into the real name merges them
          save();
        } else if (e.key === "Escape" && !App.ingSuggest.isOpen()) cancel();
      }));
      _gpSuggest(nameIn, null, { week: () => wk });
      requestAnimationFrame(() => { qtyIn.focus(); qtyIn.select(); });
      return el;
    };

    const row = (item, frozen, extra = "") => {
      if (this._stockEdit === keyOf(item, frozen)) return editor(item, frozen);
      const text = frozen ? item.freezer_text : item.fridge_text;
      const uses = usedBy(item, frozen);
      const el = App.el(`<div class="gp-row gp-stock-row${uses ? " has-uses" : ""}" data-key="${keyOf(item, frozen)}" title="Click to change the name, amount or place">
        ${gpPlace(frozen ? "freezer" : item.where)}
        <span class="gp-row-name">${App.esc(item.name)}</span>
        <span class="gp-stock-amt num">${App.esc(text || "—")}</span>
        ${frozen ? "" : left(item)}
        ${when(item)}
        ${extra}
        ${rmBtn}
        ${uses}
      </div>`);
      el.addEventListener("click", (e) => {
        if (e.target.closest("button")) return;
        this._stockEdit = keyOf(item, frozen);
        this._drawStock();
      });
      el.querySelector(".gp-stock-rm").addEventListener("click", async () => {
        const was = frozen ? item.freezer_g : item.fridge_g;
        App.undoToast(`${item.name}: removed`, () => put(item, { grams: was, frozen })); await put(item, { grams: 0, frozen });
      });
      return App.swipeAway(el, async () => {
        const was = frozen ? item.freezer_g : item.fridge_g;
        App.undoToast(`${item.name}: used up`, () => put(item, { grams: was, frozen })); await put(item, { grams: 0, frozen });
      });
    };

    // running low first: each one a tap from the list
    const low = items.filter(i => i.low);
    if (low.length) {
      head(GP_WARN, "Running low", "low");
      low.forEach(item => {
        const frozen = !(item.fridge_g > 0.5);
        if (item.made) {
          // made at home in bulk: never bought -- the pot icon opens Bulk to make it again
          const el = row(item, frozen, `<button class="gp-stock-add" title="Make more">${App.icon(GP_POT)}</button>`);
          el.querySelector(".gp-stock-add").addEventListener("click", (e) => { e.stopPropagation(); App.setView("bulk"); });
          wrap.appendChild(el);
          return;
        }
        const el = row(item, frozen, `<button class="gp-stock-add${item.on_list ? " done" : ""}" ${item.on_list ? "disabled" : ""}>${item.on_list ? "on list" : "+ list"}</button>`);
        el.querySelector(".gp-stock-add")?.addEventListener("click", async () => {
          await App.api(`/api/groceries/${wk}/extra`, { method: "POST", body: { ingredient_id: item.ingredient_id, qty: null } });
          App.toast(`${item.name} on the list`);
          this._reload();
        });
        wrap.appendChild(el);
      });
    }
    // cooked meals put away from a batch (batches.py): servings, not grams
    const mealRow = (m) => {
      const setN = async (n) => {
        const res = await App.api(`/api/stock/${wk}/meals/${m.recipe_id}`, { method: "PUT", body: { where: m.where, n } });
        this._stock = res.items; this._meals = res.meals; this._drawStock();
        if (App.plan && App.plan.refreshSources) App.plan.refreshSources();
        this.refresh();
      };
      const el = App.el(`<div class="gp-row gp-stock-row gp-stock-meal" data-key="meal:${m.recipe_id}:${m.where}" title="Cooked ${_gpDay(m.made)} — − when one's eaten">
        <span class="gp-place where-${m.where}">${App.icon(GP_MEAL)}</span>
        <span class="gp-row-name">${App.esc(m.name)}</span>
        <button class="icon-btn gp-meal-dn" title="One eaten">−</button>
        <span class="gp-stock-amt num" title="${m.where === "freezer" ? "frozen meal blocks" : "servings"}">${m.n} ${m.where === "freezer" ? (m.n === 1 ? "block" : "blocks") : "srv"}</span>
        ${m.where === "fridge" || m.use_by <= soon ? `<span class="gp-stock-when${m.use_by <= soon ? " warn" : ""}" title="Won't keep past this">use by ${day(m.use_by)}</span>` : ""}
        ${rmBtn}
      </div>`);
      el.querySelector(".gp-meal-dn").addEventListener("click", () => setN(Math.max(0, m.n - 1)));
      const gone = () => { App.undoToast(`${m.name}: gone`, () => setN(m.n)); return setN(0); };
      el.querySelector(".gp-stock-rm").addEventListener("click", gone);
      return App.swipeAway(el, gone);
    };
    const rest = items.filter(i => !i.low);
    ["fridge", "pantry"].forEach(where => {
      const mine = rest.filter(i => i.where === where && i.fridge_g > 0.5);
      const cooked = meals.filter(m => m.where === where);
      if (!mine.length && !cooked.length) return;
      head(GP_PLACES[where][0], GP_PLACES[where][1], "where-" + where);
      cooked.forEach(m => wrap.appendChild(mealRow(m)));
      mine.forEach(i => wrap.appendChild(row(i, false)));
    });
    const frozen = rest.filter(i => i.freezer_g > 0.5);
    const frozenMeals = meals.filter(m => m.where === "freezer");
    if (frozen.length || frozenMeals.length) {
      head(GP_SNOW, "Freezer", "where-freezer");
      frozenMeals.forEach(m => wrap.appendChild(mealRow(m)));
      frozen.forEach(i => wrap.appendChild(row(i, true)));
    }
  },

  // The leftover math under a row (stock.py): need · on hand · packages · where the extra goes.
  _mathLine(item) {
    const parts = [];
    // which product that is at the store -- the brand, said once (Storm: "show the brand somewhere")
    const product = item.product ? `<div class="gp-product" title="${App.esc(item.price_label || "")}">${App.esc(item.product)}</div>` : "";
    const pkgs = item.packages && item.package_g ? `${item.packages} × ${_gpUs(item.package_g)}` : "";
    if (item.on_hand_g > 0.5) parts.push(`need ${item.need_text} · ${_gpUs(item.on_hand_g)} on hand`);
    else if (pkgs && item.need_text) parts.push(`need ${item.need_text}`);
    if (pkgs) parts.push(pkgs);
    // meat left after the week is frozen and THEN eaten next week: one fact, said once
    const nxt = item.next_week_g > 0.5 ? item.next_week_g : 0;
    const frozenForNext = item.frozen_g > 0.5 ? Math.min(nxt, item.frozen_g) : 0;
    if (nxt) parts.push(frozenForNext ? `${App.icon(GP_SNOW)} ${_gpUs(nxt)} for next week` : `${_gpUs(nxt)} next week`);
    if (item.frozen_g - frozenForNext > 0.5) parts.push(`${App.icon(GP_SNOW)} ${_gpUs(item.frozen_g - frozenForNext)}`);
    if (item.wasted_g > 0.5) parts.push(`<span class="warn" title="Won't keep till it's next used — plan a meal with it, or buy less">${App.icon(GP_WARN)} ${_gpUs(item.wasted_g)} may go bad</span>`);
    else if (item.left_g - nxt - (item.frozen_g - frozenForNext || 0) > 0.5 && item.need_g) {
      const rest = item.left_g - nxt - Math.max(0, item.frozen_g - frozenForNext);
      parts.push(item.runs_out ? `lasts till ~${_gpDay(item.runs_out)}` : `${_gpUs(rest)} → pantry`);
    }
    const wk = this._wk(item.shop_list);
    let bulk = "";
    if (item.package) {
      bulk = `<button class="gp-bulk on" title="Back to the usual size">${App.esc(_gpUs(item.package.package_g))} pack ${App.icon(GP_X)}</button>`;
    } else if (item.bulk) {
      const b = item.bulk;
      bulk = `<button class="gp-bulk" title="${App.esc(b.label || "")}">${App.esc(_gpUs(b.package_g))} pack saves $${b.saves.toFixed(2)}${b.frozen_g > 0.5 ? ` · ${App.icon(GP_SNOW)} ${_gpUs(b.frozen_g)}` : ""}</button>`;
    }
    if (!parts.length && !bulk && !product) return null;
    const el = App.el(`<div class="gp-math num">${product}${parts.length ? `<span>${parts.join(" · ")}</span>` : ""}${bulk}</div>`);
    const btn = el.querySelector(".gp-bulk");
    if (btn) btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      await App.api(`/api/groceries/${wk}/items/${item.ingredient_id}/package`, { method: "PUT", body: { package: item.package ? null : item.bulk } });
      this._reload();
    });
    return el;
  },

  // A usual: tap it to put it on the list, ✕ (or swipe) for not this week.
  _sugRow(sug) {
    const url = `/api/groceries/${this._wk(sug.shop_list)}/suggestions/${encodeURIComponent(sug.key)}`;
    const row = App.el(`<div class="gp-row gp-sug" title="On the list ${sug.weeks} of the last ${sug.of} weeks — tap to add">
      <span class="gp-sug-icon">${App.icon(GP_USUAL)}</span>
      <span class="gp-row-name">${App.esc(sug.name)}</span>
      <span class="gp-row-need dim num">${sug.weeks}/${sug.of}</span>
      <button class="icon-btn gp-sug-x" title="Not this week">${App.icon(GP_X)}</button>
    </div>`);
    const dismiss = async () => {
      await App.api(`${url}/dismiss`, { method: "POST" });
      this._reload();
    };
    row.addEventListener("click", async (e) => {
      if (e.target.closest(".gp-sug-x")) return;
      row.classList.add("taken");
      await App.api(`${url}/accept`, { method: "POST" });
      this._reload();
    });
    row.querySelector(".gp-sug-x").addEventListener("click", (e) => {
      e.stopPropagation();
      row.classList.add("taken");
      dismiss();
    });
    return App.swipeAway(row, dismiss);
  },

  _wireStoreHeads() {
    this._container.querySelectorAll(".gp-store").forEach(btn => {
      btn.addEventListener("click", () => {
        const kind = btn.dataset.kind;
        App.storePicker.open(btn, {
          kind,
          current: this._shops[kind],
          onPick: async (shop) => {
            const placesRes = await App.api("/api/places");
            const active = placesRes.active;
            if (!active) { App.toast("Set where you live first"); return; }
            await App.api(`/api/places/${active.id}`, {
              method: "PUT",
              body: kind === "market" ? { market: shop } : { store: shop },
            });
            App.toast(`${kind === "market" ? "Market" : "Store"}: ${shop.name}`);
            this._reload();
          },
        });
      });
    });
  },

  _structuredRow(item) {
    const other = item.shop_list === "market" ? "grocery" : "market";
    const price = item.price !== null && item.price !== undefined ? `$${item.price.toFixed(2)}` : "";
    const stale = item.price_age_days > 60 ? " stale" : "";
    const row = App.el(`<div class="gp-row ${item.checked ? "done" : ""}" data-ing="${App.esc(item.ingredient_id)}">
      <label class="check"><input type="checkbox" class="gp-chk" ${item.checked ? "checked" : ""}><span class="box">${App.icon('<path d="M20 6 9 17l-5-5"/>')}</span></label>
      <input class="gp-row-name" value="${App.esc(item.name)}" title="${App.esc(item.price_label || item.name)}" spellcheck="false" enterkeyhint="done">
      <input class="gp-row-qty num" placeholder="qty" value="${App.esc(item.unit_label)}" spellcheck="false" enterkeyhint="done" title="Amount — type it however you like">
      <input class="gp-row-price num${stale}" placeholder="$—" value="${price}"
             title="${item.price ? `${App.esc(item.price_label || "")}${item.price_age_days ? ` · ${item.price_age_days}d ago` : ""}${item.packages > 1 ? ` · ×${item.packages}` : ""}` : "What does one cost? Type it once."}">
      ${item.low_stock ? `<button class="icon-btn gp-low" title="Low or out here — where else nearby has it?">${App.icon(GP_WARN)}</button>` : ""}
      <button class="icon-btn gp-move" title="Move to the ${other === "market" ? "farmer's market" : "grocery"} list">${App.icon(GP_SWAP)}</button>
      <button class="icon-btn gp-del" title="Take it off the list">${App.icon(GP_X)}</button>
      ${item.source === "extra" ? `<button class="icon-btn gp-row-remove-extra" title="Remove the amount added by hand">${App.icon(GP_X)}</button>` : ""}
    </div>`);

    const math = this._mathLine(item);
    if (math) row.appendChild(math);
    const lowBtn = row.querySelector(".gp-low");
    if (lowBtn) lowBtn.addEventListener("click", async () => {
      let box = row.querySelector(".gp-else");
      if (box) { box.remove(); return; }
      box = App.el(`<div class="gp-else"><span class="gp-else-note">Checking nearby stores…</span></div>`);
      row.appendChild(box);
      let res;
      try { res = await App.api(`/api/groceries/${this._wk(item.shop_list)}/items/${item.ingredient_id}/elsewhere`); }
      catch (e) { box.innerHTML = `<span class="gp-else-note">Couldn't check: ${App.esc(e.message)}</span>`; return; }
      box.innerHTML = res.stores.length ? res.stores.map(s => `
        <div class="gp-else-row">
          <a href="${App.esc(s.store_url)}" target="_blank" rel="noopener" class="gp-else-store" title="Open the store">${App.esc(s.name)}</a>
          <span class="num">${s.distance_km} km</span>
          <a href="${App.esc(s.product_url || s.store_url)}" target="_blank" rel="noopener" class="gp-else-item" title="${App.esc(s.label)}">$${s.price.toFixed(2)} ${App.esc(s.label)}</a>
        </div>`).join("")
        : `<span class="gp-else-note">${res.checked ? `None of ${res.checked} nearby stores has it either.` : "No other Kroger-family store to check nearby."}</span>`;
    });
    if (item.sizes && item.sizes.length) _gpSizeList(row.querySelector(".gp-row-qty"), item.sizes);

    row.querySelector(".gp-chk").addEventListener("change", async (e) => {
      row.classList.toggle("done", e.target.checked);
      if (e.target.checked) window.MealsAndroid?.shopping?.();   // the phone starts watching for leaving the shop
      await App.api(`/api/groceries/${this._wk(item.shop_list)}/items/${item.ingredient_id}`, { method: "PUT", body: { checked: e.target.checked } });
      // the row already changed under your finger; the totals catch up once you pause (a redraw per tick is the lag)
      clearTimeout(this._tickTimer);
      this._tickTimer = setTimeout(() => this._reload().catch(() => {}), 2500);
    });

    // Tap the name to change it. A hand-added row becomes the new item (amount, tick, list kept);
    // a row the meals put there renames that ingredient everywhere -- the way to fix "chiken".
    const nameBox = row.querySelector(".gp-row-name");
    nameBox.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.keyCode === 13) nameBox.blur();
      if (e.key === "Escape") { nameBox.value = item.name; nameBox.blur(); }
    });
    nameBox.addEventListener("change", async () => {
      const name = nameBox.value.trim();
      if (!name || name === item.name) { nameBox.value = item.name; return; }
      const taken = this._ingredients.find(i => (i.name || "").toLowerCase() === name.toLowerCase() && i.id !== item.ingredient_id);
      try {
        if (item.source === "extra") {
          const to = await App.resolveIngredientId(name, "g", this._ingredients, true);
          await App.api(`/api/groceries/${this._wk(item.shop_list)}/items/${item.ingredient_id}/swap`, { method: "POST", body: { to } });
        } else if (taken) {
          App.toast(`${taken.name} is another item — change it in the meal`);
          nameBox.value = item.name;
          return;
        } else {
          await App.api(`/api/ingredients/${item.ingredient_id}`, { method: "PUT", body: { name } });
        }
      } catch (e) { App.toast(`Couldn't rename: ${e.message}`); }
      this._reload();
    });

    // The amount is typed straight onto the row, kept as typed.
    const qtyBox = row.querySelector(".gp-row-qty");
    qtyBox.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.keyCode === 13) qtyBox.blur(); });
    qtyBox.addEventListener("change", async () => {
      await App.api(`/api/groceries/${this._wk(item.shop_list)}/items/${item.ingredient_id}/amount`, {
        method: "PUT", body: { qty: qtyBox.value },
      });
      this._reload();
    });

    // A price is typed once and remembered for that shop from then on.
    row.querySelector(".gp-row-price").addEventListener("change", async (e) => {
      const raw = e.target.value.replace(/[^0-9.]/g, "");
      if (!raw) {
        await App.api(`/api/groceries/prices/${item.ingredient_id}`, { method: "DELETE" });
      } else {
        await App.api(`/api/groceries/prices/${item.ingredient_id}`, {
          method: "POST", body: { price: Number(raw) },
        });
      }
      this._reload();
    });

    row.querySelector(".gp-move").addEventListener("click", async () => {
      await App.api(`/api/ingredients/${item.ingredient_id}/shop-list`, {
        method: "POST", body: { shop_list: other },
      });
      App.toast(`${item.name} → ${other === "market" ? "farmer's market" : "groceries"}`);
      this._reload();
    });

    row.querySelector(".gp-del").addEventListener("click", async (e) => {
      e.stopPropagation();
      // gone from the screen at once; the list math (slow on a phone) catches up behind it
      const box = row.closest(".gp-swipe") || row;
      box.style.display = "none";
      const wk = this._wk(item.shop_list);
      await App.api(`/api/groceries/${wk}/items/${item.ingredient_id}`, { method: "DELETE" });
      App.undoToast(`${item.name} off the list`, async () => {
        await App.api(`/api/groceries/${wk}/items/${item.ingredient_id}/restore`, { method: "POST" }); this._reload();
      });
      this._reload();
    });

    const removeBtn = row.querySelector(".gp-row-remove-extra");
    if (removeBtn) {
      removeBtn.addEventListener("click", async () => {
        await App.api(`/api/groceries/${this._wk(item.shop_list)}/extra/${item.ingredient_id}`, { method: "DELETE" });
        this._reload();
      });
    }
    return row;
  },

  _wireAdd() {
    this._container.querySelectorAll(".gp-add-row[data-kind]").forEach(r => this._wireAddRow(r, r.dataset.kind));
  },

  /* One add row per list, the same on both: a name, an amount, Enter. The market's makes real ingredients
   * too (so "carrots" lands on the Carrot row the meals use, with buy sizes), not loose text lines. */
  _wireAddRow(row, kind) {
    const container = this._container;
    const week = () => kind === "market" ? this._marketWeek : this._weekStart;
    const nameInput = row.querySelector(".gp-add-name");
    const qtyInput = row.querySelector(".gp-add-qty");
    // Fast on purpose: the bar clears the moment Enter is hit so the next
    // item can be typed while this one saves; adds run one after another.
    const addItem = () => {
      let name = nameInput.value.trim();
      if (!name) return;
      let qty = qtyInput.value.trim();
      if (!qty) [name, qty] = _gpSplitAmount(name);   // "grapes 2 lb" / "2 lb grapes" typed in one go
      nameInput.value = ""; qtyInput.value = "";
      nameInput.focus();
      const pend = { name, qty, kind };
      this._pending.push(pend);
      const rows = container.querySelector(`#gp-${kind}-rows`);
      rows.querySelector(".gp-empty")?.remove();
      rows.appendChild(App.el(`<div class="gp-row gp-pending"><span class="gp-row-name">${App.esc(name)}</span><span class="gp-row-need dim num">${App.esc(qty)}</span></div>`));
      this._addQueue = this._addQueue.then(async () => {
        const ingredients = this._ingredients;
        let match = ingredients.find(i => (i.name || "").toLowerCase() === name.toLowerCase());
        // Something not in the catalog yet is created (and matched to USDA)
        // rather than refused -- the list is allowed to teach the catalog.
        // Made at once, matched to USDA afterwards: the item is on the list the moment Enter is hit.
        if (!match) {
          const created = await App.api("/api/ingredients", { method: "POST", body: { name, default_unit: "g", resolve: false } });
          match = created.ingredient;
          ingredients.push(match);
          App.resolveLater(match.id, () => this.refresh());
        }
        await App.api(`/api/groceries/${week()}/extra`, { method: "POST", body: { ingredient_id: match.id, qty: qty || null, shop_list: kind } });
      }).catch(() => App.toast(`Couldn't add ${name}`))
        .then(() => { this._pending = this._pending.filter(p => p !== pend); return this._reload(); })
        .catch(() => {});   // a failed redraw must never stall the adds queued behind it
    };
    const onEnter = (e) => {
      if (e.key !== "Enter" && e.keyCode !== 13) return;
      e.preventDefault();
      if (e.target === nameInput) App.ingSuggest.takeActive(nameInput);   // "ban" + Enter = banana
      addItem(); sizesFor = "";
    };
    nameInput.addEventListener("keydown", onEnter);
    qtyInput.addEventListener("keydown", onEnter);
    _gpSuggest(nameInput, qtyInput, { week, onPick: () => offerSizes() });
    // something the store has been asked about before: its sizes are offered in the amount box
    let sizesFor = "";
    const offerSizes = async () => {
      const name = nameInput.value.trim().toLowerCase();
      const match = name && (this._ingredients || []).find(i => (i.name || "").toLowerCase() === name);
      if (!match || sizesFor === match.id) return;
      sizesFor = match.id;
      const res = await App.api(`/api/groceries/${week()}/sizes/${match.id}`).catch(() => ({ sizes: [] }));
      if (qtyInput.nextElementSibling && qtyInput.nextElementSibling.tagName === "DATALIST") qtyInput.nextElementSibling.remove();
      qtyInput.removeAttribute("list");
      if (res.sizes.length && sizesFor === match.id) _gpSizeList(qtyInput, res.sizes);
    };
    qtyInput.addEventListener("focus", offerSizes);
    nameInput.addEventListener("change", offerSizes);
  },

  _wireCopy() {
    const container = this._container;
    container.querySelectorAll(".gp-copy").forEach(btn => {
      btn.addEventListener("click", async () => {
        const kind = btn.dataset.list;
        const rows = Array.from(container.querySelectorAll(`.gp-section[data-list="${kind}"] .gp-row:not(.gp-sug)`));
        const text = rows.map(r => {
          const n = r.querySelector(".gp-row-name");
          const name = n.value !== undefined ? n.value : n.textContent;
          const need = r.querySelector(".gp-row-qty");
          return `- ${need && need.value ? need.value + " " : ""}${name}`;
        }).join("\n") || "(nothing needed)";
        if (window.Native && Native.export) Native.export("groceries", "Groceries", "text/plain", "txt", text);
        else navigator.clipboard.writeText(text).then(() => App.toast("Copied"));
      });
    });
  },

  _freeRow(item) {
    const row = App.el(`<div class="gp-row ${item.checked ? "done" : ""}">
      <label class="check"><input type="checkbox" class="gp-free-chk" ${item.checked ? "checked" : ""}><span class="box">${App.icon('<path d="M20 6 9 17l-5-5"/>')}</span></label>
      <input class="gp-row-name" value="${App.esc(item.text)}" spellcheck="false" enterkeyhint="done">
      <input class="gp-row-qty num" placeholder="qty" value="${App.esc(item.qty || "")}" spellcheck="false" enterkeyhint="done">
      <button class="icon-btn gp-free-remove" title="Remove">${App.icon(GP_X)}</button>
    </div>`);
    row.dataset.free = item.id;
    const textBox = row.querySelector(".gp-row-name");
    textBox.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.keyCode === 13) textBox.blur();
      if (e.key === "Escape") { textBox.value = item.text; textBox.blur(); }
    });
    textBox.addEventListener("change", async () => {
      const text = textBox.value.trim();
      if (!text) { textBox.value = item.text; return; }   // emptying isn't deleting: swipe or ✕ does that
      await App.api(`/api/groceries/${this._marketWeek}/free-list/${item.id}`, { method: "PUT", body: { text } });
      this._reload();
    });
    const qtyBox = row.querySelector(".gp-row-qty");
    qtyBox.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.keyCode === 13) qtyBox.blur(); });
    qtyBox.addEventListener("change", async () => {
      await App.api(`/api/groceries/${this._marketWeek}/free-list/${item.id}`, { method: "PUT", body: { qty: qtyBox.value } });
      this._reload();
    });
    row.querySelector(".gp-free-chk").addEventListener("change", async (e) => {
      row.classList.toggle("done", e.target.checked);
      if (e.target.checked) window.MealsAndroid?.shopping?.();   // the phone starts watching for leaving the shop
      await App.api(`/api/groceries/${this._marketWeek}/free-list/${item.id}`, { method: "PUT", body: { checked: e.target.checked } });
      this._reload();
    });
    row.querySelector(".gp-free-remove").addEventListener("click", async () => {
      (row.closest(".gp-swipe") || row).style.display = "none";    // at once; the redraw catches up
      const wk = this._marketWeek;
      await App.api(`/api/groceries/${wk}/free-list/${item.id}`, { method: "DELETE" });
      App.undoToast(`${item.text || "Item"} removed`, async () => {
        await App.api(`/api/groceries/${wk}/free-list/${item.id}/restore`, { method: "POST" }); this._reload();
      });
      this._reload();
    });
    return row;
  },
};

/* An amount typed into the name box, at either end: "grapes 2 lb" → ["grapes", "2 lb"],
 * "2 lb grapes" → same, "3 lemons" → ["lemons", "3"]. Kept as typed, never converted; a name
 * with no number at either end comes back whole. */
const GP_UNITS = "blocks?|servings?|cups?|c|tbsps?|tablespoons?|tsps?|teaspoons?|g|grams?|kg|oz|ounces?|lbs?|pounds?|ml|l|liters?|cans?|jars?|bags?|boxe?s?|packs?|packages?|bunch(?:es)?|heads?|dozen|doz|cartons?|bottles?|loaf|loaves|gal(?:lons?)?|qt|quarts?|pints?";
function _gpRange(week) {   // "Oct 25 – Oct 31", via plan.js's own formatter
  return typeof _planRange === "function" ? _planRange(week, _planShift(week, 6)) : week;
}

/* The ranked ingredient dropdown (ingsuggest.js) on an add box. Only the name part of "grapes 2 lb"
 * is looked up; picking a row keeps the amount -- into the qty box when there is one, else back
 * on the line ("6 peac" -> "Peaches 6"). Opens once typing starts, never on a bare tap. */
function _gpSuggest(input, qtyInput, opts = {}) {
  App.ingSuggest.attach(input, {
    minChars: 1,
    query: (text) => { const [name, qty] = _gpSplitAmount(text); return qty ? name : text; },
    context: () => ({ week: opts.week ? opts.week() : "" }),
    extra: opts.extra,
    onPick: (item, el, before) => {
      const [, qty] = _gpSplitAmount(before || "");
      if (qty && qtyInput && !qtyInput.value.trim()) qtyInput.value = qty;
      else if (qty && !qtyInput) el.value = `${item.name} ${qty}`;
      if (opts.onPick) opts.onPick(item);
    },
  });
}

function _gpSplitAmount(text) {
  const num = "\\d+(?:[./]\\d+)?(?:\\s+\\d+/\\d+)?";
  // several of one size: "4 32 oz cans tomatoes", "tomatoes 4 x 32 oz", "4 (15 oz) cans of beans"
  const size = `\\(?\\s*\\d+(?:\\.\\d+)?\\s*-?\\s*(?:fl\\.?\\s*oz|oz|ounces?|lbs?|pounds?|kg|g|grams?|ml|l)\\.?\\s*\\)?`;
  const pack = "blocks?|cans?|jars?|bags?|boxe?s?|bottles?|cartons?|packages?|pkgs?|packs?|tubs?|tins?|pouch(?:es)?|containers?";
  // a space or x / × / * after the count: "32 oz" is one size, never 3 × "2 oz"
  const multi = `\\d+(?:\\.\\d+)?(?:\\s*(?:x|×|\\*)\\s*|\\s+)${size}(?:\\s*(?:${pack})\\b)?|\\d+(?:\\.\\d+)?\\s*(?:${pack})\\s*(?:of\\s*)?${size}`;
  let m = text.match(new RegExp(`^(${multi})\\s+(?:of\\s+)?(.+)$`, "i"));
  if (m) return [m[2], m[1]];
  m = text.match(new RegExp(`^(.+?)\\s+(${multi})$`, "i"));
  if (m) return [m[1], m[2]];
  m = text.match(new RegExp(`^(.+?)\\s+(${num}(?:\\s*(?:${GP_UNITS})\\b\\.?)?|${num}\\s*x)$`, "i"));
  if (m) return [m[1], m[2]];
  m = text.match(new RegExp(`^(${num}(?:\\s*(?:${GP_UNITS})\\b\\.?)?)\\s+(?:of\\s+)?(.+)$`, "i"));
  if (m) return [m[2], m[1]];
  return [text, ""];
}


/* Every row now carries the same field classes, so a class selector alone
 * would put the caret back in the FIRST row's price box no matter which
 * one was being typed into. The row's ingredient id is what makes the
 * restore land on the right line. */
function _gpCaptureFocus(container) {
  const el = document.activeElement;
  if (!el || !container.contains(el) || el.tagName !== "INPUT") return null;
  const row = el.closest(".gp-row");
  return { cls: el.className, value: el.value, start: el.selectionStart,
           ing: row ? row.dataset.ing : null, free: row ? row.dataset.free : null };
}
function _gpRestoreFocus(container, focus) {
  if (!focus) return;
  const selector = "." + focus.cls.trim().split(/\s+/).join(".");
  const scope = focus.ing ? container.querySelector(`.gp-row[data-ing="${focus.ing}"]`)
    : focus.free ? container.querySelector(`.gp-row[data-free="${focus.free}"]`) : container;
  const el = (scope || container).querySelector(selector);
  if (!el) return;
  if (focus.value) el.value = focus.value;
  el.focus();
  try { el.setSelectionRange(focus.start, focus.start); } catch (e) {}
}

// grams -> what a package says: ounces under a pound, then pounds (stock.us_amount)
function _gpUs(g) {
  if (!g || g <= 0) return "";
  const oz = g / 28.3495;
  if (oz < 15.95) return oz < 10 ? `${(Math.round(oz * 10) / 10).toString()} oz` : `${Math.round(oz)} oz`;
  return `${(Math.round(g / 453.592 * 10) / 10).toString()} lb`;
}

function _gpDay(iso) {
  return new Date(iso + "T00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

// The store's sizes as the choices an amount box offers while typing ("16 oz", "2 lb").
function _gpSizeList(input, sizes) {
  if (!input) return;
  const id = "gp-sizes-" + Math.random().toString(36).slice(2, 9);
  const dl = document.createElement("datalist");
  dl.id = id;
  sizes.forEach(z => {
    const o = document.createElement("option");
    o.value = z.text;
    o.label = `$${z.price.toFixed(2)} · ${z.product || z.label || ""}`;
    dl.appendChild(o);
  });
  input.after(dl);
  input.setAttribute("list", id);
}

function _gpAddDays(iso, n) {
  const d = new Date(iso + "T00:00");
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
