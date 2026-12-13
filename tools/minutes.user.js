// ==UserScript==
// @name         FL-officials: save Legistar minutes I open
// @namespace    https://github.com/Sk-skipper/FL-officials
// @version      1.3
// @description  When you open a Broward or Fort Lauderdale accessible agenda, action agenda or calendar, send that page to FL-officials on this Mac. It never opens or fetches anything itself.
// @match        https://broward.legistar.com/View.ashx*
// @match        https://broward.legistar.com/Calendar.aspx*
// @match        https://fortlauderdale.legistar.com/View.ashx*
// @match        https://fortlauderdale.legistar.com/Calendar.aspx*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        window.close
// @connect      127.0.0.1
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/Sk-skipper/FL-officials/main/tools/minutes.user.js
// @downloadURL  https://raw.githubusercontent.com/Sk-skipper/FL-officials/main/tools/minutes.user.js
// ==/UserScript==

(function () {
  "use strict";
  // Installed from GitHub so it updates itself; your secret token is kept in Tampermonkey on this Mac only.
  const ENDPOINT = "http://127.0.0.1:8737/save";
  let asked = false;
  function askToken() {
    asked = true;
    const value = (prompt("Paste your FL-officials token.\nIn Terminal run:  cat ~/.fl-officials/minutes-token") || "").trim();
    if (value) GM_setValue("token", value);
    return value;
  }
  GM_registerMenuCommand("Set FL-officials token", askToken);
  const KEEP = ["MADA", "AADA"]; // accessible action agenda (minutes), accessible agenda

  const isCalendar = /\/calendar\.aspx$/i.test(location.pathname);
  if (!isCalendar) {
    const kind = (new URLSearchParams(location.search).get("M") || "").toUpperCase();
    if (!KEEP.includes(kind)) return;
  }

  function toast(text, ok) {
    const box = document.createElement("div");
    box.textContent = text;
    box.setAttribute("role", "status");
    box.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483647;padding:10px 14px;border-radius:8px;"
      + "font:600 13px system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.25);color:#fff;background:" + (ok ? "#1c6a45" : "#b3262e");
    document.body.appendChild(box);
    setTimeout(() => box.remove(), ok ? 2500 : 8000);
  }

  function send() {
    const TOKEN = GM_getValue("token", "") || (asked ? "" : askToken());
    if (!TOKEN) { toast("FL-officials: no token set (Tampermonkey menu > Set FL-officials token)", false); return; }
    const year = isCalendar ? (document.getElementById("ctl00_ContentPlaceHolder1_lstYears_Input") || {}).value || "" : "";
    // Long lists come in pages of 100: keep each page as its own file.
    const page = isCalendar ? ((document.querySelector(".rgCurrentPage") || {}).textContent || "").trim() : "";
    GM_xmlhttpRequest({
      method: "POST",
      url: ENDPOINT,
      headers: { "Content-Type": "application/json" },
      data: JSON.stringify({ token: TOKEN, url: location.href, title: document.title, year, page, html: document.documentElement.outerHTML }),
      timeout: 15000,
      onload: (r) => {
        let body = {};
        try { body = JSON.parse(r.responseText); } catch (e) { /* not JSON */ }
        if (r.status === 200) {
          toast("Saved to FL-officials", true);
          // Tabs opened by "Open Missing Meetings" carry #fl-officials: close them once saved.
          if (location.hash === "#fl-officials") setTimeout(() => window.close(), 1200);
        }
        else if (r.status === 403) { GM_setValue("token", ""); toast("FL-officials: wrong token. Reload the page to enter it again.", false); }
        else toast("FL-officials didn't save this page: " + (body.error || r.status), false);
      },
      onerror: () => toast("FL-officials isn't running on this Mac (run tools/minutes_setup.py)", false),
      ontimeout: () => toast("FL-officials didn't answer", false),
    });
  }

  send();
  if (isCalendar) {
    // Searching another year redraws the list without reloading the page: save the new list too.
    const grid = document.getElementById("ctl00_ContentPlaceHolder1_divGrid");
    if (grid) {
      let timer = null;
      new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(send, 1500); })
        .observe(grid, { childList: true, subtree: true });
    }
  }
})();
