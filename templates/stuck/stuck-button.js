/* play-bots "I'm stuck" button — for people testing the app, never for normal players.
   Loaded only when the page is opened with ?stuck (or localStorage playbots.stuck = 1). It keeps the
   last 40 taps (the label of what was pressed) and, when the tester presses "I'm stuck", asks what
   they were trying to do and saves a capture file: the taps, the screen's words and controls, the
   viewport, the URL and the saved data (localStorage). Replay it with
     npx play-bots ux stuck <file.json>            automatic checks of that screen
     npx play-bots ux drive new --from <file.json>  the AI stranger carries on from there
   Nothing is sent anywhere: the file is downloaded to the tester's device. */
(() => {
  if (window.__pbStuck) return; window.__pbStuck = true;
  try { if (/[?&]stuck\b/.test(location.search)) localStorage.setItem("playbots.stuck", "1"); } catch (_) {}
  const actions = [];
  const lab = (e) => (e.getAttribute("aria-label") || e.innerText || e.value || "").replace(/\s+/g, " ").trim().slice(0, 60);
  addEventListener("click", (ev) => { const t = ev.target.closest && ev.target.closest("button, a, [role=button], summary, input, select"); if (t && !t.closest("#pb-stuck")) { actions.push({ t: Date.now(), label: lab(t), hash: location.hash }); if (actions.length > 40) actions.shift(); } }, true);
  const css = "#pb-stuck{position:fixed;right:10px;bottom:calc(90px + env(safe-area-inset-bottom,0px));z-index:2147483647;font:600 13px system-ui,sans-serif;background:#c0392b;color:#fff;border:0;border-radius:20px;padding:8px 12px;box-shadow:0 2px 8px rgba(0,0,0,.35);opacity:.85}#pb-stuck-box{position:fixed;inset:auto 10px calc(140px + env(safe-area-inset-bottom,0px)) 10px;z-index:2147483647;background:#fff;color:#111;border-radius:10px;padding:12px;box-shadow:0 4px 20px rgba(0,0,0,.4);font:14px system-ui,sans-serif}#pb-stuck-box textarea{width:100%;min-height:70px;box-sizing:border-box}#pb-stuck-box button{margin:8px 8px 0 0;padding:8px 12px}";
  const add = () => {
    if (document.getElementById("pb-stuck")) return;
    const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
    const b = document.createElement("button"); b.id = "pb-stuck"; b.type = "button"; b.textContent = "I'm stuck"; document.body.appendChild(b);
    b.onclick = () => {
      if (document.getElementById("pb-stuck-box")) return;
      const box = document.createElement("div"); box.id = "pb-stuck-box";
      box.innerHTML = "<b>What were you trying to do?</b><textarea placeholder='e.g. I rolled, and now I don’t know how to get back to the story'></textarea><button type='button' data-k='save'>Save capture</button><button type='button' data-k='x'>Cancel</button>";
      document.body.appendChild(box);
      box.querySelector("[data-k=x]").onclick = () => box.remove();
      box.querySelector("[data-k=save]").onclick = () => {
        const note = box.querySelector("textarea").value.trim(); box.remove();
        const vis = (e) => e.getClientRects().length && !e.closest("#pb-stuck, #pb-stuck-box");
        const dialogs = [...document.querySelectorAll("[role=dialog], dialog[open], .modal-card")].filter(vis);
        const scope = dialogs[dialogs.length - 1] || document.body;
        const storage = {}; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); storage[k] = localStorage.getItem(k); } } catch (_) {}
        const cap = { at: new Date().toISOString(), note, url: location.href, hash: location.hash, viewport: { width: innerWidth, height: innerHeight }, userAgent: navigator.userAgent, actions: actions.slice(), dialogOpen: dialogs.length > 0, words: (scope.innerText || "").slice(0, 3000), controls: [...scope.querySelectorAll("button, a, [role=button], input, select")].filter(vis).map(lab).filter(Boolean).slice(0, 60), storage };
        const blob = new Blob([JSON.stringify(cap, null, 1)], { type: "application/json" });
        const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `stuck-${cap.at.replace(/[:.]/g, "-")}.json`; document.body.appendChild(a); a.click(); a.remove();
        const t = document.createElement("div"); t.textContent = "Saved. Send the file to whoever fixes the app."; t.style.cssText = "position:fixed;left:10px;right:10px;bottom:150px;z-index:2147483647;background:#222;color:#fff;padding:10px;border-radius:8px;font:14px system-ui"; document.body.appendChild(t); setTimeout(() => t.remove(), 3500);
      };
    };
  };
  if (document.body) add(); else document.addEventListener("DOMContentLoaded", add);
})();
