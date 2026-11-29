/* bots/core/screen.js — the only way a bot touches the app: tap, type, choose and read
   things named in the adapter's screen map. A map entry is a test tag (data-bot="…") or,
   for an app without tags, { css } / { text } — so the core never knows an app's markup.
   Reads come from what is on screen (visible elements and their tag attributes). */

const cssStr = (v) => String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"');

class Screen {
  constructor(page, map = {}, opts = {}) {
    this.page = page; this.map = map; this.timeout = opts.timeout ?? 1500;
  }
  // Selector for a named thing, optionally narrowed by tag attributes: where { name: "Sneaking" }.
  sel(name, where) {
    const m = this.map[name];
    let s = m && m.css ? m.css : `[data-bot="${cssStr((m && m.tag) || m || name)}"]`;
    if (where) for (const [k, v] of Object.entries(where)) s += v === true ? `[data-bot-${k}]` : `[data-bot-${k}="${cssStr(v)}"]`;
    return s;
  }
  // Every visible match: its tag attributes (data-bot-x → x), text, value and state. `value` is a
  // field's live value (input/select/textarea); on other elements a data-bot-value reading wins.
  async all(name, where) {
    return this.page.$$eval(this.sel(name, where), (els) => els.filter((e) => e.getClientRects().length && !e.closest("[hidden]")).map((e, i) => {
      const d = {};
      for (const [k, v] of Object.entries(e.dataset)) if (k.startsWith("bot") && k !== "bot") d[k[3].toLowerCase() + k.slice(4)] = v;
      return { ...d, _i: i, text: (e.textContent || "").replace(/\s+/g, " ").trim(), value: (/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) || d.value === undefined) ? e.value : d.value, checked: e.checked, disabled: !!e.disabled || e.getAttribute("aria-disabled") === "true",
        options: e.tagName === "SELECT" ? [...e.options].map((o) => ({ value: o.value, text: o.textContent.trim(), disabled: o.disabled, ...Object.fromEntries(Object.entries(o.dataset).filter(([k]) => k.startsWith("bot")).map(([k, v]) => [k[3].toLowerCase() + k.slice(4), v])) })) : undefined };
    })).catch(() => []);
  }
  async has(name, where) { return (await this.all(name, where)).length > 0; }
  async count(name, where) { return (await this.all(name, where)).length; }
  async read(name, where) { const a = await this.all(name, where); return a.length ? a[a.length - 1] : null; }
  // Wait until something is on screen (true) or the timeout passes (false).
  async waitFor(name, where, timeout = this.timeout) {
    const end = Date.now() + timeout;
    do { if (await this.has(name, where)) return true; await this.page.waitForTimeout(60); } while (Date.now() < end);
    return false;
  }
  // Run fn on the chosen visible element (the newest match, i.e. the top dialog, unless index is given).
  async _on(name, opts, fn, arg) {
    const { where, index, timeout = this.timeout, enabled = true } = opts || {};
    const end = Date.now() + timeout;
    do {
      const r = await this.page.$$eval(this.sel(name, where), (els, [idx, needEnabled, body, a]) => {
        const vis = els.filter((e) => e.getClientRects().length && !e.closest("[hidden]"));
        if (!vis.length) return "missing";
        const e = idx == null ? vis[vis.length - 1] : vis[idx];
        if (!e) return "missing";
        if (needEnabled && (e.disabled || e.getAttribute("aria-disabled") === "true")) return "disabled";
        e.scrollIntoView({ block: "center" });
        // eslint-disable-next-line no-new-func
        return new Function("e", "a", body)(e, a) ?? "ok";
      }, [index ?? null, enabled, fn, arg]).catch((err) => "error:" + err.message);
      if (r === "ok" || (typeof r === "string" && r.startsWith("error:"))) { await this.page.waitForTimeout(40); return r === "ok" ? { ok: true } : { ok: false, why: r }; }
      if (Date.now() >= end) return { ok: false, why: r };
      await this.page.waitForTimeout(60);
    } while (true);
  }
  tap(name, opts) { return this._on(name, opts, "e.click(); return 'ok';"); }
  type(name, text, opts) { return this._on(name, opts, "e.value = a; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return 'ok';", String(text)); }
  check(name, on = true, opts) { return this._on(name, opts, "if (e.checked !== a) e.click(); return 'ok';", !!on); }
  choose(name, value, opts) { return this._on(name, opts, "if (![...e.options].some((o) => o.value === a)) return 'no-option'; e.value = a; e.dispatchEvent(new Event('change', { bubbles: true })); return 'ok';", String(value)); }
  // Close every open dialog (the ✕ of each, newest first). Returns how many were open.
  async closeDialogs(max = 6) {
    let n = 0;
    while (n < max && (await this.has("dialog-close"))) { await this.tap("dialog-close", { timeout: 300 }); n++; await this.page.waitForTimeout(60); }
    return n;
  }
  async toasts() { return (await this.all("toast")).map((t) => ({ type: t.type, text: t.text })); }
  async shot(file) { try { await this.page.screenshot({ path: file }); return file; } catch (_) { return null; } }
}

module.exports = { Screen };
