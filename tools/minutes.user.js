// ==UserScript==
// @name         FL-officials: save Legistar minutes I open
// @namespace    https://github.com/Sk-skipper/FL-officials
// @version      2.1
// @description  When you open a Broward or Fort Lauderdale accessible agenda, action agenda or calendar, save that page into the FL-officials repo on GitHub (data/saved-pages/). On a calendar it adds a button to open the minutes that aren't saved yet. It never fetches Legistar pages itself.
// @match        https://broward.legistar.com/View.ashx*
// @match        https://broward.legistar.com/Calendar.aspx*
// @match        https://fortlauderdale.legistar.com/View.ashx*
// @match        https://fortlauderdale.legistar.com/Calendar.aspx*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_openInTab
// @grant        window.close
// @connect      api.github.com
// @connect      127.0.0.1
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/Sk-skipper/FL-officials/main/tools/minutes.user.js
// @downloadURL  https://raw.githubusercontent.com/Sk-skipper/FL-officials/main/tools/minutes.user.js
// ==/UserScript==

(function () {
  "use strict";
  // Your GitHub token is kept in Tampermonkey in this browser only and is sent only to api.github.com.
  const REPO = "Sk-skipper/FL-officials";
  const BRANCH = "main";
  const FOLDER = "data/saved-pages";
  const LOCAL = "http://127.0.0.1:8737/save"; // the older Mac receiver, used only if you set its token instead
  const CLIENTS = { "broward.legistar.com": "broward", "fortlauderdale.legistar.com": "fortlauderdale" };
  const BODY = { broward: /^County Commission$/, fortlauderdale: /^City Commission\b/ };
  const KEEP = ["MADA", "AADA"]; // accessible action agenda (minutes), accessible agenda
  const BATCH = 20;
  const TAG = "#fl-officials";

  const client = CLIENTS[location.hostname];
  const isCalendar = /\/calendar\.aspx$/i.test(location.pathname);
  const kind = (new URLSearchParams(location.search).get("M") || "").toUpperCase();
  if (!client || (!isCalendar && !KEEP.includes(kind))) return;

  // ---- settings -------------------------------------------------------------------------------------------
  let asked = false;
  function askGithub() {
    asked = true;
    const value = (prompt("FL-officials: paste your GitHub token (starts with github_pat_).\n"
      + "It only needs Contents: Read and write on Sk-skipper/FL-officials. See the README, 'Saving minutes from the browser'.") || "").trim();
    if (value) { GM_setValue("github", value); GM_setValue("mode", "github"); }
    return value;
  }
  GM_registerMenuCommand("Set GitHub token", askGithub);
  GM_registerMenuCommand("Use the Mac receiver instead (older setup)", () => {
    const value = (prompt("Paste the token from:  cat ~/.fl-officials/minutes-token") || "").trim();
    if (value) { GM_setValue("token", value); GM_setValue("github", ""); GM_setValue("mode", "mac"); }
  });

  function toast(text, ok, stay) {
    const box = document.createElement("div");
    box.textContent = text;
    box.setAttribute("role", "status");
    box.dataset.flOfficials = "";
    box.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483647;padding:10px 14px;border-radius:8px;max-width:420px;"
      + "font:600 13px system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.25);color:#fff;background:" + (ok ? "#1c6a45" : "#b3262e");
    document.body.appendChild(box);
    if (!stay) setTimeout(() => box.remove(), ok ? 2500 : 9000);
    return box;
  }

  // ---- naming (matches tools/minutes_capture.py) ----------------------------------------------------------
  function calendarYear() { return ((document.getElementById("ctl00_ContentPlaceHolder1_lstYears_Input") || {}).value || "").trim(); }
  function calendarPage() { return ((document.querySelector(".rgCurrentPage") || {}).textContent || "").trim(); }
  function pageName() {
    if (isCalendar) {
      const label = (calendarYear() || "current").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "current";
      const page = calendarPage();
      return `${client}-calendar-${label}${/^\d+$/.test(page) && Number(page) > 1 ? "-p" + page : ""}`;
    }
    const id = new URLSearchParams(location.search).get("ID") || new URLSearchParams(location.search).get("id") || "";
    return /^\d+$/.test(id) ? `${client}-${kind}-${id}` : "";
  }

  // The parts the readers don't need (page styles, embedded images, ASP.NET state) are left out to keep the repo small.
  function slimPage() {
    const copy = document.documentElement.cloneNode(true);
    copy.querySelectorAll("[data-fl-officials]").forEach((el) => el.remove()); // this script's own button and notes
    return copy.outerHTML
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "<script></script>")
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, (s) => (s.length > 4000 ? "<style></style>" : s))
      .replace(/(src|href)="data:[^"]*"/gi, '$1=""')
      .replace(/url\(data:[^)]*\)/gi, "url()")
      .replace(/(id="__(VIEWSTATE|EVENTVALIDATION)"[^>]*value=")[^"]*"/g, '$1"');
  }

  function blocked() {
    return /access denied|attention required|just a moment/i.test(document.title) || document.body.innerText.trim().length < 200;
  }

  function base64(text) {
    const bytes = new TextEncoder().encode(text);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  // ---- GitHub ---------------------------------------------------------------------------------------------
  function gh(method, path, body) {
    const token = GM_getValue("github", "");
    return new Promise((resolve, reject) => GM_xmlhttpRequest({
      method,
      url: `https://api.github.com/repos/${REPO}${path}`,
      headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json" },
      data: body ? JSON.stringify(body) : undefined,
      timeout: 60000,
      onload: (r) => {
        let json = {};
        try { json = JSON.parse(r.responseText); } catch (e) { /* not JSON */ }
        if (r.status >= 200 && r.status < 300) resolve(json);
        else reject({ status: r.status, message: json.message || String(r.status) });
      },
      onerror: () => reject({ status: 0, message: "no connection to GitHub" }),
      ontimeout: () => reject({ status: 0, message: "GitHub didn't answer" }),
    }));
  }

  const pause = (ms) => new Promise((r) => setTimeout(r, ms));

  // One commit with the page and its sidecar. Several tabs saving at once just retry until each lands.
  async function commitFiles(files, message) {
    const blobs = [];
    for (const f of files) {
      const blob = await gh("POST", "/git/blobs", { content: base64(f.content), encoding: "base64" });
      blobs.push({ path: `${FOLDER}/${f.name}`, mode: "100644", type: "blob", sha: blob.sha });
    }
    for (let attempt = 0; attempt < 8; attempt++) {
      const ref = await gh("GET", `/git/ref/heads/${BRANCH}`);
      const head = await gh("GET", `/git/commits/${ref.object.sha}`);
      const tree = await gh("POST", "/git/trees", { base_tree: head.tree.sha, tree: blobs });
      if (tree.sha === head.tree.sha) return "unchanged";
      const commit = await gh("POST", "/git/commits", { message, tree: tree.sha, parents: [ref.object.sha] });
      try {
        await gh("PATCH", `/git/refs/heads/${BRANCH}`, { sha: commit.sha, force: false });
        return "saved";
      } catch (e) {
        if (e.status !== 422 && e.status !== 409) throw e;
        await pause(1000 + Math.random() * 3000); // someone else (another tab) committed first
      }
    }
    throw { status: 0, message: "GitHub was busy; reload the page to try again" };
  }

  function explain(e) {
    if (e.status === 401) { GM_setValue("github", ""); return "GitHub didn't accept the token (expired or mistyped). Reload to enter it again."; }
    if (e.status === 403 || e.status === 404) return "the GitHub token can't write to FL-officials. It needs Contents: Read and write on that repo.";
    return e.message || "unknown error";
  }

  async function saveToGithub() {
    const name = pageName();
    if (!name) return;
    if (blocked()) { toast("FL-officials: this looks like an error or block page, so it wasn't saved.", false); return; }
    const sidecar = { url: location.href.split("#")[0], saved_at: new Date().toISOString().replace(/\.\d+Z$/, "Z"), title: document.title,
      saved_by: "browser" };
    if (isCalendar) sidecar.year = calendarYear();
    try {
      const result = await commitFiles([
        { name: name + ".html", content: slimPage() },
        { name: name + ".json", content: JSON.stringify(sidecar, null, 1) + "\n" },
      ], `Save ${name} from the browser`);
      toast(result === "unchanged" ? "Already saved in FL-officials" : "Saved to FL-officials on GitHub", true);
      if (location.hash === TAG) setTimeout(() => window.close(), 1200);
    } catch (e) {
      toast("FL-officials didn't save this page: " + explain(e), false);
    }
  }

  // ---- the older Mac receiver -----------------------------------------------------------------------------
  function saveToMac() {
    GM_xmlhttpRequest({
      method: "POST", url: LOCAL, headers: { "Content-Type": "application/json" }, timeout: 15000,
      data: JSON.stringify({ token: GM_getValue("token", ""), url: location.href, title: document.title, year: isCalendar ? calendarYear() : "",
        page: isCalendar ? calendarPage() : "", html: document.documentElement.outerHTML }),
      onload: (r) => {
        if (r.status === 200) { toast("Saved to FL-officials", true); if (location.hash === TAG) setTimeout(() => window.close(), 1200); }
        else if (r.status === 403) { GM_setValue("token", ""); toast("FL-officials: wrong token. Reload the page to enter it again.", false); }
        else toast("FL-officials didn't save this page: " + r.status, false);
      },
      onerror: () => toast("FL-officials isn't running on this Mac. Use the Tampermonkey menu > Set GitHub token instead.", false),
    });
  }

  function save() {
    // GitHub first. The Mac receiver is used only if you chose it from the menu (a token left over from the
    // older setup doesn't count), or if you dismiss the GitHub question and the Mac token is there.
    if (GM_getValue("github", "")) return saveToGithub();
    if (GM_getValue("mode", "") === "mac" && GM_getValue("token", "")) return saveToMac();
    if (!asked && askGithub()) return saveToGithub();
    if (GM_getValue("token", "")) return saveToMac();
    toast("FL-officials: no GitHub token set (Tampermonkey menu > Set GitHub token)", false);
  }

  // ---- calendar: open the minutes that aren't saved yet ---------------------------------------------------
  function minutesRows() {
    const out = [];
    for (const row of document.querySelectorAll("tr.rgRow, tr.rgAltRow")) {
      const body = ((row.querySelector("td") || {}).textContent || "").trim();
      const link = row.querySelector("a[id$='_hypAccessibleMinutesHTML']");
      if (!link || !BODY[client].test(body)) continue;
      const id = new URL(link.href, location.href).searchParams.get("ID");
      if (id) out.push({ id, url: link.href, date: ((row.cells[1] || {}).textContent || "").trim() });
    }
    return out;
  }

  async function savedIds() {
    const ids = new Set();
    for (const folder of [FOLDER, `data/minutes/${client}`]) {
      try {
        for (const f of await gh("GET", `/contents/${folder}?ref=${BRANCH}`)) {
          const m = f.name.match(new RegExp(`^(?:${client}-MADA-)?(\\d+)\\.html$`));
          if (m) ids.add(m[1]);
        }
      } catch (e) {
        if (e.status !== 404) throw e; // the folder doesn't exist yet
      }
    }
    return ids;
  }

  function addOpenButton() {
    if (!GM_getValue("github", "") || document.getElementById("fl-officials-open")) return;
    const button = document.createElement("button");
    button.id = "fl-officials-open";
    button.type = "button";
    button.dataset.flOfficials = "";
    button.textContent = "FL-officials: open missing minutes";
    button.style.cssText = "position:fixed;left:16px;bottom:16px;z-index:2147483647;padding:10px 14px;border-radius:8px;border:0;"
      + "font:600 13px system-ui,sans-serif;color:#fff;background:#1c2a48;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.25)";
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        const have = await savedIds();
        const todo = minutesRows().filter((r) => !have.has(r.id));
        if (!todo.length) { toast("Every meeting with minutes on this list is already saved.", true); return; }
        const batch = todo.slice(0, BATCH);
        batch.forEach((r, i) => setTimeout(() => GM_openInTab(r.url + TAG, { active: false, insert: true }), i * 700));
        const left = todo.length - batch.length;
        toast(`Opening ${batch.length} meetings; each tab saves and closes itself.`
          + (left ? ` ${left} more after these: click again once they're done.` : " That's all on this list."), true, false);
      } catch (e) {
        toast("FL-officials couldn't check what's saved: " + explain(e), false);
      } finally {
        button.disabled = false;
      }
    });
    document.body.appendChild(button);
  }

  save();
  if (isCalendar) {
    addOpenButton();
    // Searching another year redraws the list without reloading the page: save the new list too.
    const grid = document.getElementById("ctl00_ContentPlaceHolder1_divGrid");
    if (grid) {
      let timer = null;
      new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(save, 1500); })
        .observe(grid, { childList: true, subtree: true });
    }
  }
})();
