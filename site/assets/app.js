// Page behaviour. Each page's <body data-page="..."> selects what runs.
import {
  LEVEL_LABELS,
  agendaFor,
  annotateVote,
  districtsIn,
  isSamePerson,
  sortVoteRows,
  voteKind,
  voteStats,
  votesCsv,
  wasPresent,
  LEVELS,
  SOURCE_STATUS_LABELS,
  SORTABLE,
  VERIFICATION_LABELS,
  countyGroups,
  countyRoster,
  countyTotals,
  describe,
  districtKey,
  districtLabel,
  escapeHtml as esc,
  exportPayload,
  featureAt,
  filterOptions,
  filterRecords,
  fold,
  formatDate,
  formatDateTime,
  formatNumber,
  formatPartialDate,
  groupRoster,
  inCounty,
  initials,
  labelPoint,
  paginate,
  photoUrl,
  plural,
  pointInGeometry,
  representativesFor,
  rosterSection,
  safeUrl,
  seatText,
  sortRecords,
  telHref,
  toCsv,
  yearsSince,
} from "./lib.js";

const $ = (selector, root = document) => root.querySelector(selector);
const params = () => new URLSearchParams(window.location.search);
/** Keep what the visitor is looking at in the address, so Back, reload and shared links return to it. */
function setParam(key, value) {
  const next = params();
  if (value) next.set(key, value); else next.delete(key);
  const text = next.toString();
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${text ? `?${text}` : ""}${window.location.hash}`);
}

// -- data -----------------------------------------------------------------------
const cache = new Map();

function load(name) {
  if (!cache.has(name)) {
    const request = fetch(`data/${name}`, { cache: "no-cache" }).then((response) => {
      if (!response.ok) throw new Error(`The directory data could not be loaded (${response.status}).`);
      return response.json();
    });
    request.catch(() => cache.delete(name));
    cache.set(name, request);
  }
  return cache.get(name);
}

const loadOfficials = () => load("officials.json").then((payload) => payload.officials);
const loadMeta = () => load("meta.json");
const loadSources = () => load("sources.json");

// -- shared pieces ----------------------------------------------------------------
const ICON = {
  landmark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 3 7.5l9 4.5 9-4.5L12 3Z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/></svg>',
  phone:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2Z"/></svg>',
  mail: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/></svg>',
  globe:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 0 20 15.3 15.3 0 0 1 0-20Z"/></svg>',
  external:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>',
  target: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
  expand: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  collapse: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>',
  pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>',
  download:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>',
  sort: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 15 5 5 5-5M7 9l5-5 5 5"/></svg>',
  up: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m18 15-6-6-6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
  menu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
  flag: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 22V4m0 0c5-3 7 3 12 0v9c-5 3-7-3-12 0"/></svg>',
  building:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="2" width="16" height="20" rx="1"/><path d="M9 22v-4h6v4M8 6h.01M12 6h.01M16 6h.01M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01"/></svg>',
  city: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 22h18M5 22V8l6-4v18M11 22V10h8v12M15 14h.01M15 18h.01M8 10h.01M8 14h.01M8 18h.01"/></svg>',
};

const NAV = [
  { href: "representatives.html", label: "Map", pages: ["reps", "map"] },
  { href: "officials.html", label: "Officials", pages: ["directory", "official"] },
  { href: "counties.html", label: "Counties", pages: ["counties", "county"] },
  { href: "sources.html", label: "Data sources", pages: ["sources"] },
  { href: "about.html", label: "Methodology", pages: ["about"] },
];

function renderChrome(page) {
  const links = NAV.map(
    (item) =>
      `<a href="${item.href}"${item.pages.includes(page) ? ' aria-current="page"' : ""}>${item.label}</a>`,
  ).join("");
  $("#site-header").innerHTML = `
    <div class="topbar" aria-hidden="true"></div>
    <div class="container header-row">
      <a class="brand" href="index.html">
        <span class="brand-mark">${ICON.landmark}</span>
        <span class="brand-name">Florida Government <span class="nowrap">Officials Directory</span></span>
      </a>
      <nav class="nav-desktop" aria-label="Main">${links}</nav>
      <button class="menu-button" type="button" aria-expanded="false" aria-controls="nav-mobile">
        ${ICON.menu}<span class="sr-only">Menu</span>
      </button>
    </div>
    <nav id="nav-mobile" class="nav-mobile" aria-label="Main" hidden><div class="container">${links}</div></nav>`;
  const button = $(".menu-button");
  button.addEventListener("click", () => {
    const open = button.getAttribute("aria-expanded") === "true";
    button.setAttribute("aria-expanded", String(!open));
    $("#nav-mobile").hidden = open;
  });

  $("#site-footer").innerHTML = `
    <div class="container footer-row">
      <div>
        <p class="footer-title">Florida Government Officials Directory</p>
        <p>An independent directory compiled automatically from official government websites, three statewide associations of county officials and, for a few mayors marked "not confirmed", Wikipedia. Every record links to its source. It is not operated by, or
        affiliated with, any government agency. Always confirm details with the official source linked on each profile.</p>
      </div>
      <nav aria-label="Footer" class="footer-links">
        <a href="about.html">Methodology</a>
        <a href="sources.html">Data sources</a>
        <a href="about.html#corrections">Report an error</a>
        <a href="data/officials.csv" download>Download all (CSV)</a>
      </nav>
    </div>`;
}

function loading(label = "Loading") {
  return `<div class="state" role="status" aria-live="polite"><span class="sr-only">${esc(label)}</span>
    <div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton short"></div></div>`;
}

function empty(title, body = "") {
  return `<div class="state empty"><p class="state-title">${esc(title)}</p>${body ? `<p>${body}</p>` : ""}</div>`;
}

const NOT_COLLECTED_YET =
  "The first collection has not been published yet. The data sources page shows its progress.";

/** Run `render` once data loads; show a retryable error if it fails. */
function withData(container, loaders, render, label) {
  container.innerHTML = loading(label);
  Promise.all(loaders.map((fn) => fn()))
    .then((values) => render(...values))
    .catch((error) => {
      console.error(error);
      container.innerHTML = `<div class="state" role="alert"><p class="state-title">This information could not be loaded</p>
        <p>${esc(error.message || "Check your connection and try again.")}</p>
        <button class="button outline" type="button">Try again</button></div>`;
      $("button", container).addEventListener("click", () => withData(container, loaders, render, label));
    });
}

/** A round portrait. With no photo, or if the photo fails to load, it shows the person's initials. */
function avatar(r, size = "md") {
  const src = photoUrl(r.photo_url);
  const letters = esc(initials(r.full_name));
  if (!src) return `<span class="avatar ${size} blank" aria-hidden="true">${letters}</span>`;
  return `<span class="avatar ${size}" data-initials="${letters}" aria-hidden="true"><img src="${esc(src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></span>`;
}

// <img> errors don't bubble, so listen in the capture phase.
document.addEventListener(
  "error",
  (event) => {
    const box = event.target instanceof HTMLImageElement ? event.target.closest(".avatar") : null;
    if (!box) return;
    box.classList.add("blank");
    box.textContent = box.dataset.initials || "?";
  },
  true,
);

function levelBadge(level) {
  return `<span class="badge">${esc(LEVEL_LABELS[level] || level)}</span>`;
}

function partyText(party) {
  return party ? `<span class="badge outline">${esc(party)}</span>` : '<span class="muted">Not listed</span>';
}

function contactLinks(r) {
  const parts = [];
  if (r.phone) parts.push(`<a href="${telHref(r.phone)}">${ICON.phone}<span class="tabular">${esc(r.phone)}</span></a>`);
  if (r.email) parts.push(`<a class="break" href="mailto:${esc(r.email)}">${ICON.mail}<span>${esc(r.email)}</span></a>`);
  return parts.length ? `<div class="contact">${parts.join("")}</div>` : '<span class="muted">Not published by source</span>';
}

function profileHref(r) {
  return `official.html?id=${encodeURIComponent(r.id)}`;
}

function officialList(records, dateField) {
  return `<ul class="mini-list">${records
    .map(
      (r) => `<li>${avatar(r, "sm")}<div><a href="${profileHref(r)}">${esc(r.full_name)}</a><p class="muted">${esc(describe(r))}</p></div>
      <span class="muted tabular">${esc(formatDate(r[dateField]))}</span></li>`,
    )
    .join("")}</ul>`;
}

/** Desktop table plus phone cards. `sort` is optional. */
function officialsTable(records, sort) {
  const columns = [
    ["name", "Name"],
    ["position", "Position"],
    ["level", "Level"],
    ["jurisdiction", "Jurisdiction"],
    ["district", "District"],
    ["party", "Party"],
  ];
  const head = columns
    .map(([key, label]) => {
      if (!sort) return `<th scope="col">${label}</th>`;
      const active = sort.key === key;
      const ariaSort = active ? (sort.order === "desc" ? "descending" : "ascending") : "none";
      const icon = active ? (sort.order === "desc" ? ICON.down : ICON.up) : ICON.sort;
      return `<th scope="col" aria-sort="${ariaSort}"><button type="button" class="sort${active ? " active" : ""}" data-sort="${key}">${label}${icon}</button></th>`;
    })
    .join("");
  const rows = records
    .map(
      (r) => `<tr>
        <td class="strong"><span class="name-cell">${avatar(r, "sm")}<a href="${profileHref(r)}">${esc(r.full_name)}</a></span></td>
        <td>${esc(r.office_title)}</td>
        <td>${levelBadge(r.government_level)}</td>
        <td>${esc(r.jurisdiction)}</td>
        <td class="tabular">${seatText(r) ? esc(seatText(r)) : '<span class="muted">—</span>'}</td>
        <td>${partyText(r.party)}</td>
        <td>${contactLinks(r)}</td>
        <td class="right"><a class="details" href="${profileHref(r)}" aria-label="View profile of ${esc(r.full_name)}">View profile${ICON.arrow}</a></td>
      </tr>`,
    )
    .join("");
  const cards = records
    .map(
      (r) => `<li>
        <div class="card-top"><div class="name-cell">${avatar(r, "sm")}<div><a class="card-name" href="${profileHref(r)}">${esc(r.full_name)}</a>
        <p class="muted">${esc(describe(r))}</p></div></div>${levelBadge(r.government_level)}</div>
        <div>${partyText(r.party)}</div>
        <div>${contactLinks(r)}</div>
      </li>`,
    )
    .join("");
  return `<div class="table-wrap"><table><thead><tr>${head}<th scope="col">Contact</th><th scope="col"><span class="sr-only">Details</span></th></tr></thead>
    <tbody>${rows}</tbody></table></div><ul class="cards">${cards}</ul>`;
}

function download(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// -- home -------------------------------------------------------------------------
function home() {
  const form = $("#home-search");
  const input = $("#home-q");
  const list = $("#suggestions");
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const q = input.value.trim();
    window.location.href = q ? `officials.html?q=${encodeURIComponent(q)}` : "officials.html";
  });

  loadOfficials()
    .then((records) => {
      input.addEventListener("input", () => {
        const q = input.value.trim();
        const matches = q.length >= 2 ? sortRecords(filterRecords(records, { q })).slice(0, 6) : [];
        list.hidden = matches.length === 0;
        list.innerHTML = matches
          .map((r) => `<li><a href="${profileHref(r)}"><span class="strong">${esc(r.full_name)}</span><span class="muted">${esc(describe(r))}</span></a></li>`)
          .join("");
      });
      input.addEventListener("keydown", (event) => {
        if (event.key === "Escape") list.hidden = true;
      });
    })
    .catch(() => undefined);

  const explorer = $("#explorer");
  if (explorer) {
    withData(explorer, [loadOfficials, loadMeta, loadMap], (records, meta, map) => countyExplorer(explorer, records, meta, map), "Loading the county map");
  }

  const stats = $("#stats");
  withData(stats, [loadOfficials, loadMeta], (records, meta) => {
    const tile = (label, value) => `<div class="tile"><dt>${label}</dt><dd class="tabular">${value}</dd></div>`;
    const percent = meta.coverage.tracked_percent;
    stats.innerHTML = `
      <dl class="tiles tiles-5">
        ${tile("Total officials collected", formatNumber(records.length))}
        ${LEVELS.map((level) => tile(`${LEVEL_LABELS[level]} officials`, formatNumber(meta.by_level[level] || 0))).join("")}
      </dl>
      <div class="grid-2 gap-top">
        <div class="tile"><p class="muted">Last database update</p>
          <p class="strong">${esc(formatDateTime(meta.last_data_update, "No records collected yet"))}</p></div>
        <div class="tile">
          <div class="split"><p class="muted">Data coverage of tracked offices</p><p class="strong tabular">${percent}%</p></div>
          <div class="bar" role="progressbar" aria-label="Data coverage of tracked offices" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><span style="width:${percent}%"></span></div>
          <p class="muted small">Measured only against offices that have a source. Many local offices are not covered yet.
          <a href="about.html#coverage">See what is and is not included</a></p>
        </div>
      </div>`;

    for (const level of LEVELS) {
      const count = $(`[data-count="${level}"]`);
      if (count) count.textContent = plural(meta.by_level[level] || 0, "official");
    }

    const verified = sortRecords(records.filter((r) => r.last_verified), "name")
      .sort((a, b) => String(b.last_verified).localeCompare(String(a.last_verified)))
      .slice(0, 6);
    const updated = [...records]
      .filter((r) => r.updated_on)
      .sort((a, b) => String(b.updated_on).localeCompare(String(a.updated_on)) || a.last_name.localeCompare(b.last_name))
      .slice(0, 6);
    $("#recent-verified").innerHTML = verified.length ? officialList(verified, "last_verified") : empty("No records yet", NOT_COLLECTED_YET);
    $("#recent-updated").innerHTML = updated.length ? officialList(updated, "updated_on") : empty("No records yet");
  }, "Loading directory figures");
}

// -- directory --------------------------------------------------------------------
const FILTERS = [
  ["level", "Government level"],
  ["county", "County"],
  ["municipality", "Municipality"],
  ["party", "Political party"],
  ["office_title", "Office title"],
  ["district", "District"],
];
const PAGE_SIZE = 25;

function directory() {
  const app = $("#app");
  withData(app, [loadOfficials, loadMeta], (records, meta) => {
    const query = params();
    const state = {
      q: query.get("q") || "",
      sort: SORTABLE.includes(query.get("sort")) ? query.get("sort") : "name",
      order: query.get("order") === "desc" ? "desc" : "asc",
      page: Math.max(1, Number.parseInt(query.get("page") || "1", 10) || 1),
    };
    for (const [key] of FILTERS) state[key] = query.get(key) || "";

    const options = filterOptions(records);
    const choices = {
      level: options.levels.map((v) => [v, LEVEL_LABELS[v]]),
      county: meta.counties.map((v) => [v, v]),
      municipality: options.municipalities.map((v) => [v, v]),
      party: options.parties.map((v) => [v, v]),
      office_title: options.office_titles.map((v) => [v, v]),
      district: options.districts.map((v) => [v, districtLabel(v)]),
    };

    app.innerHTML = `
      <section class="panel">
        <form role="search" id="directory-search">
          <label for="q">Search the directory</label>
          <div class="input-icon">${ICON.search}<input id="q" type="search" maxlength="100" autocomplete="off"
            placeholder="Search officials, districts, counties, or cities..." value="${esc(state.q)}"></div>
        </form>
        <fieldset class="filters"><legend class="sr-only">Filters</legend>
          ${FILTERS.map(([key, label]) => `<div class="field"><label for="f-${key}">${label}</label>
            <select id="f-${key}" data-filter="${key}"><option value="">All</option>
            ${choices[key].map(([value, text]) => `<option value="${esc(value)}"${value === state[key] ? " selected" : ""}>${esc(text)}</option>`).join("")}
            </select></div>`).join("")}
        </fieldset>
        <button type="button" class="button ghost small" id="clear" hidden>Clear search and filters</button>
      </section>
      <section class="panel flush">
        <div class="results-bar">
          <p id="count" class="muted" role="status" aria-live="polite"></p>
          <div class="actions">
            <button type="button" class="button outline small" id="dl-csv">${ICON.download}Download CSV</button>
            <button type="button" class="button outline small" id="dl-json">${ICON.download}Download JSON</button>
          </div>
        </div>
        <div id="results"></div>
      </section>`;

    const criteria = () => Object.fromEntries([["q", state.q], ...FILTERS.map(([key]) => [key, state[key]])]);
    let current = [];

    function syncUrl() {
      const next = new URLSearchParams();
      for (const [key, value] of Object.entries(criteria())) if (value) next.set(key, value);
      if (state.sort !== "name") next.set("sort", state.sort);
      if (state.order !== "asc") next.set("order", state.order);
      if (state.page > 1) next.set("page", String(state.page));
      const text = next.toString();
      window.history.replaceState(null, "", text ? `?${text}` : window.location.pathname);
    }

    function draw() {
      const active = criteria();
      const hasCriteria = Object.values(active).some(Boolean);
      current = sortRecords(filterRecords(records, active), state.sort, state.order);
      const page = paginate(current, state.page, PAGE_SIZE);
      state.page = page.page;
      syncUrl();
      $("#clear").hidden = !hasCriteria;
      $("#count").textContent = `${plural(page.total, "official")}${hasCriteria ? (page.total === 1 ? " matches your search" : " match your search") : ""}`;

      const results = $("#results");
      if (records.length === 0) {
        results.innerHTML = empty("No records have been collected yet", NOT_COLLECTED_YET);
        return;
      }
      if (page.total === 0) {
        results.innerHTML = empty(
          "No officials match your search",
          "Try a shorter name, check the spelling, or clear some filters. Many county and city offices are not in the directory yet.",
        );
        return;
      }
      results.innerHTML = `${officialsTable(page.items, { key: state.sort, order: state.order })}
        <nav class="pager" aria-label="Pagination">
          <p class="muted tabular">Showing ${formatNumber(page.start + 1)}–${formatNumber(page.start + page.items.length)} of ${formatNumber(page.total)}</p>
          <div class="actions">
            <button type="button" class="button outline small" data-goto="${page.page - 1}"${page.page <= 1 ? " disabled" : ""}>Previous</button>
            <span class="tabular">Page ${page.page} of ${page.pages}</span>
            <button type="button" class="button outline small" data-goto="${page.page + 1}"${page.page >= page.pages ? " disabled" : ""}>Next</button>
          </div>
        </nav>`;
    }

    let timer;
    $("#q").addEventListener("input", (event) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        state.q = event.target.value.trim();
        state.page = 1;
        draw();
      }, 200);
    });
    $("#directory-search").addEventListener("submit", (event) => event.preventDefault());
    app.addEventListener("change", (event) => {
      const key = event.target.dataset.filter;
      if (!key) return;
      state[key] = event.target.value;
      state.page = 1;
      draw();
    });
    app.addEventListener("click", (event) => {
      const sortButton = event.target.closest("[data-sort]");
      if (sortButton) {
        const key = sortButton.dataset.sort;
        state.order = state.sort === key && state.order === "asc" ? "desc" : "asc";
        state.sort = key;
        state.page = 1;
        draw();
        $(`[data-sort="${key}"]`)?.focus();
        return;
      }
      // Not "[data-page]": <body data-page="directory"> would match every click and set the page to NaN.
      const pageButton = event.target.closest("[data-goto]");
      if (pageButton && !pageButton.disabled) {
        state.page = Number(pageButton.dataset.goto) || 1;
        draw();
        $("#count").scrollIntoView({ block: "start" });
      }
    });
    $("#clear").addEventListener("click", () => {
      state.q = "";
      $("#q").value = "";
      for (const [key] of FILTERS) {
        state[key] = "";
        $(`#f-${key}`).value = "";
      }
      state.page = 1;
      draw();
    });
    const stamp = () => new Date().toISOString().slice(0, 10);
    $("#dl-csv").addEventListener("click", () => download(`florida-officials-${stamp()}.csv`, toCsv(current), "text/csv;charset=utf-8"));
    $("#dl-json").addEventListener("click", () =>
      download(`florida-officials-${stamp()}.json`, JSON.stringify(exportPayload(current, criteria()), null, 2), "application/json"),
    );
    draw();
  }, "Loading officials");
}

// -- profile ----------------------------------------------------------------------
function profile() {
  const app = $("#app");
  const id = params().get("id") || "";
  withData(app, [loadOfficials, loadMeta], (records, meta) => {
    const r = records.find((item) => item.id === id);
    if (!r) {
      app.innerHTML = `<section class="panel">${empty(
        "Official not found",
        'This record does not exist, or the official is no longer listed by their source. <a href="officials.html">Back to the directory</a>',
      )}</section>`;
      return;
    }
    document.title = `${r.full_name} | Florida Government Officials Directory`;
    const missing = '<span class="muted">Not published by the source</span>';
    const row = (label, value) => `<div class="row"><dt>${label}</dt><dd>${value || missing}</dd></div>`;
    const counties = r.county ? [r.county] : r.counties || [];
    const countyLinks = r.statewide
      ? "Statewide (all 67 counties)"
      : counties.map((c) => `<a href="county.html?name=${encodeURIComponent(c)}">${esc(c)}</a>`).join(", ");
    const website = safeUrl(r.official_website);
    const sourceUrl = safeUrl(r.source_url);
    const directoryUrl = safeUrl(r.source_directory_url);
    const selection = {
      elected: '<span class="badge navy">Elected office</span>',
      appointed: '<span class="badge amber">Appointed office</span>',
    }[r.selection_method] || '<span class="badge outline">Selection method not listed</span>';

    let report = "";
    const reportUrl = safeUrl(meta.report_url);
    if (reportUrl) {
      const prefill = reportUrl.includes("template=correction.yml")
        ? `&title=${encodeURIComponent(`Correction: ${r.full_name}`)}&record_id=${encodeURIComponent(r.id)}`
        : "";
      report = `<a href="${esc(reportUrl + prefill)}" target="_blank" rel="noopener noreferrer">Report an error</a>`;
    } else if (meta.contact_email) {
      report = `<a href="mailto:${esc(meta.contact_email)}?subject=${encodeURIComponent(`Correction: ${r.full_name} (${r.id})`)}">Report an error</a>`;
    } else {
      report = '<a href="about.html#corrections">How to report an error</a>';
    }

    const back = backLink();
    const phone = r.phone ? `<a class="button" href="${telHref(r.phone)}">${ICON.phone}<span>Call <span class="tabular">${esc(r.phone)}</span></span></a>` : "";
    const email = r.email ? `<a class="button outline" href="mailto:${esc(r.email)}">${ICON.mail}<span>Email</span></a>` : "";
    const site = website ? `<a class="button outline" href="${esc(website)}" target="_blank" rel="noopener noreferrer">${ICON.globe}<span>Official website</span>${ICON.external}</a>` : "";
    const seat = seatText(r);
    const tabs = agendaBodyFor(r) ? `<div class="profile-tabs" role="tablist" aria-label="Profile sections">
        <button type="button" role="tab" id="tab-overview" data-tab="overview" aria-controls="panel-overview" aria-selected="true">Overview</button>
        <button type="button" role="tab" id="tab-votes" data-tab="votes" aria-controls="panel-votes" aria-selected="false" tabindex="-1">Votes</button>
      </div>` : "";
    const facts = [
      ["Office", esc(r.office_title)],
      ["Seat", seat ? esc(seat) : ""],
      ["Represents", r.statewide ? "All of Florida"  // skipped when it only repeats the county or city below
        : [r.municipality, ...counties.map((c) => `${c} County`)].includes(r.jurisdiction) ? "" : esc(r.jurisdiction)],
      [counties.length > 1 ? "Counties" : "County", countyLinks],
      ["City", r.municipality ? esc(`${{ town: "Town", village: "Village" }[r.municipality_type] || "City"} of ${r.municipality}`) : ""],
      ["Party", r.party ? esc(partyLabel(r.party)) : ""],
      ["How chosen", { elected: "Elected", appointed: "Appointed" }[r.selection_method] || ""],
    ];  // term dates and birth date live in the About panel
    const shown = facts.filter(([, v]) => v);
    const notListed = [!r.phone && "phone", !r.email && "email", !website && "website"].filter(Boolean);

    app.innerHTML = `
      <nav class="crumbs" aria-label="Back"><a class="back" href="${esc(back.href)}" ${back.history ? "data-history-back" : ""}>${ICON.back}${esc(back.label)}</a></nav>
      <header class="profile-hero panel">
        ${avatar(r, "xl")}
        <div class="hero-main">
          <h1>${esc(r.full_name)}</h1>
          <p class="lede">${esc(describe(r))}</p>
          <div class="badges">${levelBadge(r.government_level)}${selection}
            <span class="badge ${r.verification_status === "unconfirmed" ? "amber" : "green"}">${esc(VERIFICATION_LABELS[r.verification_status] || r.verification_status)}</span></div>
          <div class="hero-actions">${phone}${email}${site}
            <button type="button" class="button outline" data-copy-profile>Copy link</button></div>
          ${r.email ? `<p class="muted small break">${esc(r.email)}</p>` : ""}
        </div>
      </header>
      ${tabs}
      <div id="panel-overview" ${tabs ? 'role="tabpanel" aria-labelledby="tab-overview"' : ""}>
      <div class="profile-grid">
        <div class="stack">
          <section class="panel">
            <h2>Office</h2>
            <dl class="facts">${shown.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>
            ${notListed.length ? `<p class="muted small fine">Not published by the source: ${notListed.join(", ")}.</p>` : ""}
          </section>
          ${aboutPanel(r)}
          ${colleaguesPanel(r, records)}
        </div>
        <div class="stack">
          <section class="panel" id="where-panel" hidden>
            <h2>Where they serve</h2>
            <div id="profile-map" class="profile-map" role="img" aria-label="Map of the area this official represents"></div>
            <p class="muted small" id="profile-map-caption"></p>
          </section>
          <section class="panel">
            <h2>Source and accuracy</h2>
            <dl class="facts compact">
              <div><dt>Source</dt><dd>${directoryUrl ? `<a href="${esc(directoryUrl)}" target="_blank" rel="noopener noreferrer">${esc(r.source_name)}</a>` : esc(r.source_name)}</dd></div>
              ${sourceUrl ? `<div><dt>Original page</dt><dd><a href="${esc(sourceUrl)}" target="_blank" rel="noopener noreferrer">View on the official site${ICON.external}</a></dd></div>` : ""}
              <div><dt>Last verified</dt><dd>${esc(formatDate(r.last_verified, "Not recorded"))}</dd></div>
              ${r.correction_note ? `<div><dt>Correction</dt><dd>${esc(r.correction_note)}</dd></div>` : ""}
              ${safeUrl(r.wikipedia_url) ? `<div><dt>More</dt><dd><a href="${esc(r.wikipedia_url)}" target="_blank" rel="noopener noreferrer">Wikipedia article${ICON.external}</a></dd></div>` : ""}
            </dl>
            ${photoCredit(r)}
            <p class="small fine">See something wrong? ${report}<br><span class="muted">Record id: <code>${esc(r.id)}</code></span></p>
          </section>
        </div>
      </div>
      <section class="panel agenda-panel" id="agenda-panel" hidden aria-live="polite"></section>
      </div>
      ${tabs ? '<div id="panel-votes" role="tabpanel" aria-labelledby="tab-votes" hidden></div>' : ""}`;
    // Back returns to the exact view the visitor came from (its filters, map layer and scroll position).
    $("[data-history-back]", app)?.addEventListener("click", (event) => { event.preventDefault(); window.history.back(); });
    $("[data-copy-profile]", app)?.addEventListener("click", (event) => {
      navigator.clipboard?.writeText(window.location.href).then(() => { event.target.textContent = "Link copied"; }, () => {});
    });
    profileMap(r).catch(() => {}); // the map is a bonus: the profile works without it
    agendaPanel(r, records).catch(() => {}); // so is the agenda
    if (tabs) {
      let votesLoaded = false;
      const show = (tab) => {
        for (const t of app.querySelectorAll('[role="tab"]')) {
          const on = t.dataset.tab === tab;
          t.setAttribute("aria-selected", String(on));
          t.tabIndex = on ? 0 : -1;
        }
        $("#panel-overview").hidden = tab !== "overview";
        $("#panel-votes").hidden = tab !== "votes";
        setParam("tab", tab === "votes" ? "votes" : "");
        if (tab !== "votes") setParam("year", "");
        if (tab === "votes" && !votesLoaded) {
          votesLoaded = true;
          votesTab(r, records, $("#panel-votes")).catch((error) => {
            console.error(error);
            $("#panel-votes").innerHTML = '<section class="panel"><p class="muted">The voting record could not be loaded. Try reloading the page.</p></section>';
          });
        }
      };
      app.addEventListener("click", (event) => {
        const target = event.target.closest("[data-tab], [data-open-tab]");
        if (!target) return;
        show(target.dataset.tab || target.dataset.openTab);
        if (target.dataset.openTab) $(".profile-tabs", app).scrollIntoView({ behavior: "smooth", block: "start" });
      });
      $(".profile-tabs", app).addEventListener("keydown", (event) => {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
        const next = $('[role="tab"][aria-selected="false"]', app);
        next.focus();
        show(next.dataset.tab);
      });
      show(params().get("tab") === "votes" ? "votes" : "overview");
    }
  }, "Loading profile");
}

// -- commission agendas and votes ---------------------------------------------------
/** Commissions whose agendas are collected (tools/agendas.py). `covers` says whose profile shows them. */
const AGENDA_BODIES = [
  { key: "broward-county", label: "Broward County Commission", calendar_url: "https://broward.legistar.com/Calendar.aspx",
    covers: (r) => r.county === "Broward" && r.government_level === "county" && /^County (Commissioner|Mayor)$/.test(r.office_title || "") },
  { key: "fort-lauderdale", label: "Fort Lauderdale City Commission", calendar_url: "https://fortlauderdale.legistar.com/Calendar.aspx",
    covers: (r) => r.government_level === "municipal" && r.municipality === "Fort Lauderdale" },
];
const VOTE_SHOWN = 8;
const VOTE_PAGE = 40;
const agendaBodyFor = (r) => AGENDA_BODIES.find((b) => b.covers(r)) || null;
const pct = (share) => (share == null ? "—" : `${Math.round(share * 100)}%`);

/** Turns a name as the clerk wrote it into the member's profile (former members have none). */
function memberLookup(records, known) {
  const members = records.filter((x) => known.covers(x));
  const found = new Map();
  return (name) => {
    if (!found.has(name)) found.set(name, members.find((m) => isSamePerson(m, name)) || null);
    return found.get(name);
  };
}

const extLink = (url, text) => (safeUrl(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${text}</a>` : "");
const meetingLinks = (m) => [extLink(m.agenda_url, "Agenda"), extLink(m.minutes_url, "Minutes"), extLink(m.video_url, "Video"), extLink(m.page_url, "Meeting page")].filter(Boolean).join(" · ");
const itemLine = (it) => `<span class="agenda-num">${esc([it.number && `#${it.number}`, it.file].filter(Boolean).join(" · "))}</span> ${esc(it.title || "Untitled item")}`;

function voteBadge(v) {
  const kind = voteKind(v.vote);
  const label = v.derived && kind === "yes" ? "Yes" : v.vote;
  return (v.vote ? `<span class="vote ${kind}"${v.derived ? ' title="The item passed unanimously; the minutes do not list votes by name. Counted from the roll call."' : ""}>${esc(label)}${v.derived && kind === "yes" ? '<span class="vote-tag">unanimous</span>' : ""}</span>` : "")
    + (v.role ? `<span class="vote role">${esc(v.role)}</span>` : "");
}

function resultChip(row) {
  const passed = row.passed;
  const t = row.tally;
  const count = t.yes + t.no ? `${t.yes}–${t.no}` : "";
  const word = passed === true ? "Passed" : passed === false ? "Failed" : (row.item.result || "No outcome recorded");
  return `<span class="result ${passed === true ? "pass" : passed === false ? "fail" : ""}">${esc(word)}${count ? ` <span class="tabular">${count}</span>` : ""}</span>`
    + (t.contested && Math.abs(t.margin) <= 1 ? '<span class="result close">Close vote</span>' : "")
    + (row.lone ? '<span class="result lone">Lone dissent</span>' : row.dissent ? '<span class="result lost">On the losing side</span>' : "");
}

/** One item an official voted on; the full roll call unfolds underneath (rendered on first open). */
function voteRowHtml(row, index) {
  annotateVote(row);
  const t = row.tally;
  const counts = [t.yes && `${t.yes} yes`, t.no && `${t.no} no`, t.absent && `${t.absent} absent`, t.abstain && `${t.abstain} abstained`].filter(Boolean).join(" · ");
  return `<li class="vote-row" data-index="${index}">
    <div class="vote-main">
      <div class="vote-meta small">${formatDate(row.meeting.date)}${row.item.type ? ` · ${esc(row.item.type)}` : ""} ${resultChip(row)}</div>
      <div class="vote-title">${itemLine(row.item)}</div>
      <details class="roll"><summary>${row.roll.length ? `Who voted <span class="muted">(${counts})</span>` : "Details"}</summary><div class="roll-body"></div></details>
    </div>
    <div class="vote-how">${voteBadge(row)}</div>
  </li>`;
}

function rollHtml(row, who, order = "vote") {
  const rank = { yes: 0, no: 1, abstain: 2, absent: 3, other: 4, "": 5 };
  const list = row.roll.slice().sort(order === "name"
    ? (a, b) => a.name.split(/\s+/).pop().localeCompare(b.name.split(/\s+/).pop(), "en")
    : (a, b) => (rank[voteKind(a.vote)] ?? 4) - (rank[voteKind(b.vote)] ?? 4) || a.name.localeCompare(b.name, "en"));
  const person = (name) => {
    const rec = who(name);
    return rec ? `<a class="roll-person" href="${profileHref(rec)}">${avatar(rec, "xs")}<span>${esc(rec.full_name)}</span></a>`
      : `<span class="roll-person former"><span class="avatar xs blank" aria-hidden="true">${esc(initials(name))}</span><span>${esc(name)} <span class="muted small">former member</span></span></span>`;
  };
  const it = row.item;
  const motion = [it.mover && `Moved by ${esc(it.mover)}`, it.seconder && `seconded by ${esc(it.seconder)}`].filter(Boolean).join(", ");
  return `${row.roll.length ? `<div class="roll-tools" role="group" aria-label="Sort the roll call">
        <span class="muted small">Sort:</span>
        <button type="button" class="chip mini" data-roll-sort="vote" aria-pressed="${order === "vote"}">By vote</button>
        <button type="button" class="chip mini" data-roll-sort="name" aria-pressed="${order === "name"}">By name</button>
        ${row.derived || row.roll[0]?.derived ? '<span class="muted small">Unanimous: counted from the meeting\'s roll call</span>' : ""}
      </div>
      <ul class="roll-list">${list.map((v) => `<li>${person(v.name)}<span class="vote ${voteKind(v.vote)}">${esc(v.vote)}</span></li>`).join("")}</ul>` : '<p class="muted small">The minutes do not list a vote for this item.</p>'}
    ${motion ? `<p class="small">${motion}.</p>` : ""}
    ${it.action_text || it.note ? `<p class="small clerk-note">${esc(it.action_text || it.note)}</p>` : ""}
    <p class="small roll-links">${[extLink(it.url, "Item on Legistar"), meetingLinks(row.meeting)].filter(Boolean).join(" · ")}</p>`;
}

/** Roll calls unfold on demand and sort in place. */
function wireRolls(container, getRow, who) {
  container.addEventListener("toggle", (event) => {
    const details = event.target;
    if (!details.matches?.("details.roll") || !details.open) return;
    const body = $(".roll-body", details);
    if (body.dataset.ready) return;
    body.innerHTML = rollHtml(getRow(Number(details.closest("[data-index]").dataset.index)), who);
    body.dataset.ready = "1";
  }, true);
  container.addEventListener("click", (event) => {
    const button = event.target.closest("[data-roll-sort]");
    if (!button) return;
    const body = button.closest(".roll-body");
    body.innerHTML = rollHtml(getRow(Number(button.closest("[data-index]").dataset.index)), who, button.dataset.rollSort);
  });
}

/** On the Overview tab: what's coming up and the latest votes, with a way into the full record. */
async function agendaPanel(r, records) {
  const known = agendaBodyFor(r);
  const box = $("#agenda-panel");
  if (!known || !box) return;
  let agendas = null;
  try { agendas = await load("agendas.json"); } catch { /* not collected yet */ }
  const mine = agendas ? agendaFor(agendas, r) : null;
  box.hidden = false;
  if (!mine) {
    box.innerHTML = `<h2>Agendas and votes</h2>
      <p class="muted">The ${esc(known.label)}'s agendas and votes haven't been collected yet.
      <a href="${esc(known.calendar_url)}" target="_blank" rel="noopener noreferrer">See its meeting calendar${ICON.external}</a></p>`;
    return;
  }
  const { body, upcoming, past } = mine;
  const who = memberLookup(records, known);
  const rows = voteStats(past, r).rows.filter((v) => !v.derived || v.role);
  const shown = sortVoteRows(rows, "newest").slice(0, VOTE_SHOWN);
  const day = (m) => `${formatDate(m.date)}${m.time ? ` · ${esc(m.time)}` : ""}`;

  const coming = upcoming.length ? `<ul class="meeting-list">${upcoming.map((m) => `<li>
      <div class="meeting-head"><span class="strong">${day(m)}</span> <span class="muted small">${esc(m.body || body.label)}</span></div>
      <div class="small">${meetingLinks(m)}</div>
      ${m.items?.length ? `<details class="agenda-items"><summary>${plural(m.items.length, "agenda item")}</summary>
        <ol>${m.items.map((it) => `<li>${itemLine(it)}${it.url ? ` ${extLink(it.url, "details")}` : ""}</li>`).join("")}</ol></details>` : '<p class="muted small">Agenda not posted yet.</p>'}
    </li>`).join("")}</ul>` : '<p class="muted small">No meetings scheduled in the next few weeks.</p>';
  const recentMeetings = past.length ? `<details class="agenda-items"><summary>Recent meetings (${past.length})</summary><ul class="meeting-list">${past.map((m) => `<li>
      <div class="meeting-head"><span class="strong">${day(m)}</span> <span class="muted small">${plural((m.items || []).length, "item")}${wasPresent(m, r) === false ? " · absent" : ""}</span></div>
      <div class="small">${meetingLinks(m)}</div></li>`).join("")}</ul></details>` : "";

  box.innerHTML = `<div class="section-head"><h2>Agendas and votes</h2>
      <button type="button" class="button outline small" data-open-tab="votes">Full voting record →</button></div>
    <p class="muted small">${esc(body.label)} · from <a href="${esc(body.calendar_url)}" target="_blank" rel="noopener noreferrer">Legistar${ICON.external}</a>${agendas.generated ? `, checked ${esc(formatDate(agendas.generated))}` : ""}</p>
    <div class="agenda-grid">
      <div><h3>Coming up</h3>${coming}${recentMeetings}</div>
      <div><h3>Latest votes</h3>${shown.length ? `<ul class="vote-list">${shown.map(voteRowHtml).join("")}</ul>`
        : `<p class="muted small">No name-by-name votes or motions by ${esc(r.full_name)} in the latest ${plural(past.length, "meeting")}.</p>`}
        <p class="small"><button type="button" class="link-button" data-open-tab="votes">See every vote, with totals and who they vote with</button></p></div>
    </div>`;
  wireRolls(box, (i) => shown[i], who);
}

/** The Votes tab: an official's whole record, summarised, then every item, searchable and sortable. */
async function votesTab(r, records, panel) {
  const known = agendaBodyFor(r);
  panel.innerHTML = `<section class="panel">${loading("Loading voting record")}</section>`;
  let agendas = null;
  try { agendas = await load("agendas.json"); } catch { /* not collected yet */ }
  const body = agendas?.bodies?.find((b) => b.key === known.key) || (agendas && agendaFor(agendas, r)?.body);
  const years = (body?.history || []).map((y) => y.year);
  if (!body || !years.length) {
    panel.innerHTML = `<section class="panel"><h2>Voting record</h2><p class="muted">The ${esc(known.label)}'s votes haven't been collected yet.
      Once the daily update has run, every item ${esc(r.full_name)} voted on appears here.
      <a href="${esc(known.calendar_url)}" target="_blank" rel="noopener noreferrer">Meeting calendar${ICON.external}</a></p></section>`;
    return;
  }
  const loaded = await Promise.all(years.map((y) => load(`agendas/${body.key}/${y}.json`).then((p) => p.meetings || []).catch(() => [])));
  const all = loaded.flat().sort((a, b) => b.date.localeCompare(a.date));
  const who = memberLookup(records, known);
  const state = { year: params().get("year") || "", q: "", show: "", type: "", sort: "newest", shown: VOTE_PAGE };
  if (state.year && !years.includes(state.year)) state.year = "";
  let stats = null;
  let list = [];

  const missing = body.history_missing ? `<p class="notice small">Still collecting older meetings: ${formatNumber(body.history_missing)} to go. More of the record appears after each daily update.</p>` : "";
  panel.innerHTML = `<section class="panel votes-panel">
      <div class="section-head"><div><h2>Voting record</h2>
        <p class="muted small">${esc(body.label)} · ${formatNumber(all.length)} ${all.length === 1 ? "meeting" : "meetings"} from ${esc(formatDate(all[all.length - 1]?.date))} to ${esc(formatDate(all[0]?.date))}</p></div>
        <label class="year-pick"><span class="muted small">Period</span>
          <select data-v="year"><option value="">All years</option>${years.map((y) => `<option value="${esc(y)}">${esc(y)}</option>`).join("")}</select></label></div>
      ${missing}
      <div id="vote-summary"></div>
    </section>
    <section class="panel votes-panel">
      <div class="section-head"><h2>Every vote</h2><button type="button" class="button outline small" data-csv>Download CSV</button></div>
      <div class="history-tools">
        <div class="input-icon">${ICON.search}<input type="search" data-v="q" aria-label="Search items" placeholder="Search items: transit, budget, 26-591, a street name…"></div>
        <select data-v="show" aria-label="Show">
          <option value="">All their votes</option>
          <option value="yes">Voted yes</option><option value="no">Voted no</option><option value="absent">Absent or abstained</option>
          <option value="dissent">On the losing side</option><option value="contested">Split votes only</option>
          <option value="close">Close votes (decided by one)</option><option value="motion">Their motions</option>
          <option value="failed">Items that failed</option><option value="recorded">Name-by-name votes only</option>
          ${r.district ? `<option value="district">Items naming District ${esc(r.district)}</option>` : ""}
        </select>
        <select data-v="type" aria-label="Item type"><option value="">All item types</option></select>
        <select data-v="sort" aria-label="Sort">
          <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
          <option value="closest">Closest votes first</option><option value="opposition">Most no votes first</option><option value="title">By title (A–Z)</option>
        </select>
      </div>
      <p class="small history-count" aria-live="polite"></p>
      <ul class="vote-list history-list"></ul>
      <button type="button" class="button outline history-more" hidden>Show more</button>
      <p class="muted small fine method">Votes come from each meeting's minutes in Legistar. Where the minutes give a tally and name only the exceptions
        (who voted no, who was out of the room), everyone else present is counted as a yes, and the names must add up to the tally.
        Where an item passed unanimously and the minutes don't list votes by name, it counts as a yes for each member the meeting's roll call lists as present. Names are matched to profiles by surname;
        members who have left office are shown without a link. "On the losing side" means they voted against the majority on a split vote.</p>
    </section>`;
  const $v = (k) => $(`[data-v="${k}"]`, panel);
  $v("year").value = state.year;

  const summary = () => {
    const meetings = state.year ? all.filter((m) => m.date.startsWith(state.year)) : all;
    stats = voteStats(meetings, r);
    const k = stats.kinds;
    const tile = (label, value, note = "") => `<div class="tile"><dt>${label}</dt><dd class="tabular">${value}</dd>${note ? `<p class="muted small tile-note">${note}</p>` : ""}</div>`;
    const typeMax = stats.types[0]?.[1] || 1;
    const districtItems = r.district ? stats.rows.filter((row) => districtsIn(row.item.title).includes(String(r.district))).length : 0;
    const lost = sortVoteRows(stats.dissents, "newest").slice(0, 6);
    const person = (name) => {
      const rec = who(name);
      return rec ? `<a class="roll-person" href="${profileHref(rec)}">${avatar(rec, "xs")}<span>${esc(rec.full_name)}</span></a>`
        : `<span class="roll-person former"><span class="avatar xs blank" aria-hidden="true">${esc(initials(name))}</span><span>${esc(name)} <span class="muted small">former</span></span></span>`;
    };
    $("#vote-summary", panel).innerHTML = stats.total || stats.motions.moved ? `
      <dl class="tiles tiles-6 vote-tiles">
        ${tile("Votes cast", formatNumber(stats.total), `${formatNumber(stats.recorded)} recorded by name`)}
        ${tile("Voted yes", pct(stats.yesShare), `${formatNumber(k.yes + k.unanimous)} yes · ${formatNumber(k.no)} no`)}
        ${tile("Voted no", formatNumber(k.no), stats.lone ? `${formatNumber(stats.lone)} as the only no` : "")}
        ${tile("Attendance", pct(stats.attendance.share), stats.attendance.present + stats.attendance.absent ? `${formatNumber(stats.attendance.present)} of ${formatNumber(stats.attendance.present + stats.attendance.absent)} roll calls` : "No roll calls recorded")}
        ${tile("With the majority", pct(stats.majority.share), `${formatNumber(stats.dissents.length)} on the losing side`)}
        ${tile("Motions", formatNumber(stats.motions.moved), `${formatNumber(stats.motions.seconded)} seconded`)}
      </dl>
      <div class="vote-insights">
        <div><h3>Votes most like theirs</h3>
          ${stats.alignment.length ? `<p class="muted small">How often each colleague voted the same way on split votes.</p>
            <ul class="align-list">${stats.alignment.map((p) => `<li>${person(p.name)}
              <span class="bar" aria-hidden="true"><span style="width:${Math.round(p.share * 100)}%"></span></span>
              <span class="tabular align-num">${pct(p.share)}</span><span class="muted small">${formatNumber(p.agree)} of ${formatNumber(p.total)}</span></li>`).join("")}</ul>`
            : '<p class="muted small">No split votes recorded by name in this period, so there is nothing to compare.</p>'}</div>
        <div><h3>Where they were outvoted</h3>
          ${lost.length ? `<ul class="mini-list">${lost.map((row) => `<li><span class="small muted">${formatDate(row.meeting.date)} · voted ${esc(row.vote.toLowerCase())}, ${row.passed === false ? "failed" : "passed"} ${row.tally.yes}–${row.tally.no}</span>
              <span class="mini-title">${itemLine(row.item)}</span></li>`).join("")}</ul>
              ${stats.dissents.length > lost.length ? `<button type="button" class="link-button small" data-jump="dissent">See all ${formatNumber(stats.dissents.length)}</button>` : ""}`
            : '<p class="muted small">They were never on the losing side of a split vote in this period.</p>'}
          ${stats.failedTheyBacked ? `<p class="small">${formatNumber(stats.failedTheyBacked)} ${stats.failedTheyBacked === 1 ? "item" : "items"} they voted for failed. <button type="button" class="link-button" data-jump="failed">Show items that failed</button></p>` : ""}</div>
        <div><h3>What they voted on</h3>
          ${stats.types.length ? `<ul class="type-bars">${stats.types.slice(0, 8).map(([type, n]) => `<li><button type="button" class="type-bar" data-type-jump="${esc(type)}">
              <span class="type-name">${esc(type)}</span><span class="bar" aria-hidden="true"><span style="width:${Math.max(4, Math.round((n / typeMax) * 100))}%"></span></span><span class="tabular">${formatNumber(n)}</span></button></li>`).join("")}</ul>` : '<p class="muted small">Item types are not recorded.</p>'}
          ${districtItems ? `<p class="small">${formatNumber(districtItems)} ${districtItems === 1 ? "item names" : "items name"} District ${esc(r.district)}. <button type="button" class="link-button" data-jump="district">Show them</button></p>` : ""}
          <p class="small muted">${formatNumber(stats.contested)} split ${stats.contested === 1 ? "vote" : "votes"} · ${formatNumber(k.absent)} absent · ${formatNumber(k.abstain)} abstained</p></div>
      </div>` : `<p class="muted">No votes by ${esc(r.full_name)} are recorded${state.year ? ` in ${esc(state.year)}` : ""}.
        ${state.year ? "" : "They may have joined recently, or older meetings are still being collected."}</p>`;
    const typeSelect = $v("type");
    typeSelect.innerHTML = `<option value="">All item types</option>${stats.types.map(([t, n]) => `<option value="${esc(t)}">${esc(t)} (${formatNumber(n)})</option>`).join("")}`;
    if (!stats.types.some(([t]) => t === state.type)) state.type = "";
    typeSelect.value = state.type;
  };

  const filtered = () => {
    const q = fold(state.q.trim());
    const rows = stats.rows.filter((row) => {
      const kind = row.kind;
      switch (state.show) {
        case "yes": if (kind !== "yes") return false; break;
        case "no": if (kind !== "no") return false; break;
        case "absent": if (kind !== "absent" && kind !== "abstain") return false; break;
        case "dissent": if (!row.dissent) return false; break;
        case "contested": if (!row.tally.contested) return false; break;
        case "close": if (!row.tally.contested || Math.abs(row.tally.margin) > 1) return false; break;
        case "motion": if (!row.role) return false; break;
        case "failed": if (row.passed !== false) return false; break;
        case "recorded": if (!row.vote || row.derived) return false; break;
        case "district": if (!districtsIn(row.item.title).includes(String(r.district))) return false; break;
        default: if (!row.vote && !row.role) return false;
      }
      if (state.type && row.item.type !== state.type) return false;
      return !q || fold(`${row.item.title} ${row.item.file} ${row.item.number} ${row.item.type} ${row.item.action_text || ""}`).includes(q);
    });
    return sortVoteRows(rows, state.sort);
  };

  const listEl = $(".history-list", panel);
  const countEl = $(".history-count", panel);
  const more = $(".history-more", panel);
  const render = (reset = true) => {
    if (reset) { list = filtered(); state.shown = VOTE_PAGE; listEl.innerHTML = ""; }
    const start = listEl.children.length;
    listEl.insertAdjacentHTML("beforeend", list.slice(start, state.shown).map((row, i) => voteRowHtml(row, start + i)).join(""));
    const t = { yes: 0, no: 0, absent: 0 };
    for (const row of list) { if (row.kind === "yes") t.yes += 1; else if (row.kind === "no") t.no += 1; else if (row.kind === "absent" || row.kind === "abstain") t.absent += 1; }
    countEl.innerHTML = list.length
      ? `<strong>${formatNumber(list.length)}</strong> ${list.length === 1 ? "item" : "items"} <span class="vote yes">Yes ${formatNumber(t.yes)}</span> <span class="vote no">No ${formatNumber(t.no)}</span> <span class="vote absent">Absent ${formatNumber(t.absent)}</span>`
      : '<span class="muted">No votes match. Try another filter or period.</span>';
    more.hidden = state.shown >= list.length;
    more.textContent = `Show ${formatNumber(Math.min(VOTE_PAGE, list.length - state.shown))} more of ${formatNumber(list.length - state.shown)}`;
  };
  wireRolls(listEl, (i) => list[i], who);

  const setShow = (value) => {
    state.show = value;
    $v("show").value = value;
    render();
    $(".history-tools", panel).scrollIntoView({ behavior: "smooth", block: "start" });
  };
  panel.addEventListener("input", (event) => { if (event.target.dataset.v === "q") { state.q = event.target.value; render(); } });
  panel.addEventListener("change", (event) => {
    const key = event.target.dataset.v;
    if (!key || key === "q") return;
    state[key] = event.target.value;
    if (key === "year") { setParam("year", state.year); summary(); }
    render();
  });
  panel.addEventListener("click", (event) => {
    const jump = event.target.closest("[data-jump]");
    if (jump) setShow(jump.dataset.jump);
    const typeJump = event.target.closest("[data-type-jump]");
    if (typeJump) { state.type = typeJump.dataset.typeJump; $v("type").value = state.type; setShow(""); }
    if (event.target.closest(".history-more")) { state.shown += VOTE_PAGE; render(false); }
    if (event.target.closest("[data-csv]")) {
      const blob = new Blob([votesCsv(filtered())], { type: "text/csv" });
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob),
        download: `${r.last_name || "votes"}-votes${state.year ? `-${state.year}` : ""}.csv`.toLowerCase().replace(/[^a-z0-9.-]+/g, "-") });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
  });
  summary();
  render();
}

/** Others on the same body, so the visitor can move across a council or board without going back to a list. */
function colleaguesPanel(r, records) {
  const t = r.office_title || "";
  let peers = [];
  let heading = "Serves with";
  if (r.special_district) peers = records.filter((x) => x.special_district === r.special_district);
  else if (r.government_level === "municipal" && r.municipality) {
    peers = records.filter((x) => x.government_level === "municipal" && x.municipality === r.municipality);
    heading = `${r.municipality} council`;
  } else if (/school board|superintendent/i.test(t) && r.county) {
    peers = records.filter((x) => x.county === r.county && /^(School Board Member|Superintendent of Schools)$/.test(x.office_title));
    heading = `${r.county} County School Board`;
  } else if (/^County (Commissioner|Mayor|Council Member)$/.test(t) && r.county) {
    peers = records.filter((x) => x.county === r.county && /^County (Commissioner|Mayor|Council Member)$/.test(x.office_title));
    heading = `${r.county} County Commission`;
  } else if (r.government_level === "county" && r.county && !/judge/i.test(t)) {
    peers = records.filter((x) => x.county === r.county && x.government_level === "county" && !x.special_district
      && /^(Sheriff|Clerk of the Circuit Court|Property Appraiser|Tax Collector|Supervisor of Elections)$/.test(x.office_title));
    heading = `${r.county} County officers`;
  }
  peers = peers.filter((x) => x.id !== r.id)
    .sort((a, b) => (RANK_ORDER[a.office_title] ?? 9) - (RANK_ORDER[b.office_title] ?? 9) || a.last_name.localeCompare(b.last_name));
  if (!peers.length) return "";
  return `<section class="panel"><h2>${esc(heading)}</h2>
    <ul class="peer-list">${peers.slice(0, 12).map((x) => `<li><a href="${profileHref(x)}">${avatar(x, "sm")}<span><span class="strong">${esc(x.full_name)}</span>
      <span class="muted small">${esc(x.office_title)}${seatText(x) ? ` · ${esc(seatText(x))}` : ""}</span></span></a></li>`).join("")}</ul>
    ${peers.length > 12 ? `<p class="small"><a href="county.html?name=${encodeURIComponent(r.county || "")}&section=${encodeURIComponent(rosterSection(r))}">See all ${peers.length + 1}</a></p>` : ""}</section>`;
}
const RANK_ORDER = { Mayor: 0, "County Mayor": 0, Chair: 1, "Vice Mayor": 1, "Deputy Mayor": 1, "Vice Chair": 2, "Superintendent of Schools": 3 };

/** Which boundary shows the area an official represents, and how to pick its feature(s). */
function serviceArea(r) {
  const t = r.office_title || "";
  const circuit = (r.jurisdiction || "").match(/^(\d+)\w\w Judicial Circuit/);
  const countyShape = (names) => ({ key: "counties", pick: (p) => names.includes(p.name), label: names.length > 1 ? `${names.length} counties` : `${names[0]} County` });
  if (r.statewide || t === "U.S. Senator") return { key: "statewide", pick: () => true, label: "All of Florida" };
  if (t === "U.S. Representative") return { key: "congress", pick: (p) => isSeat(r, p.district), label: `Congressional District ${r.district}` };
  if (/^state senator/i.test(t)) return { key: "senate", pick: (p) => isSeat(r, p.district), label: `Florida Senate District ${r.district}` };
  if (/^state representative/i.test(t)) return { key: "house", pick: (p) => isSeat(r, p.district), label: `Florida House District ${r.district}` };
  if (r.special_district) return { key: "special", pick: (p) => p.key === r.special_district, label: SPECIAL.get(r.special_district)?.name || "Special district", fallback: r.county && countyShape([r.county]) };
  if (circuit) return { key: "circuits", pick: (p) => p.circuit === circuit[1], label: `${circuit[0]}` };
  if (r.government_level === "municipal" && r.municipality) {
    const city = { key: "cities", pick: (p) => p.name === r.municipality, label: describe(r).split(" · ").pop() };
    return r.district ? { key: "cityDistricts", pick: (p) => p.municipality === r.municipality && isSeat(r, p.district),
      label: `${r.municipality} District ${r.district}`, fallback: city } : city;
  }
  const counties = r.county ? [r.county] : r.counties || [];
  if (!counties.length) return null;
  if (r.district && t === "County Commissioner") return { key: "commission", pick: (p) => p.county === counties[0] && isSeat(r, p.district), label: `${counties[0]} Commission District ${r.district}`, fallback: countyShape(counties) };
  if (r.district && /school board/i.test(t)) return { key: "school", pick: (p) => p.county === counties[0] && isSeat(r, p.district), label: `${counties[0]} School Board District ${r.district}`, fallback: countyShape(counties) };
  return countyShape(counties);
}

/** The full-map layer that shows an official's area: their district, city, county office, circuit or the state. */
function layerForArea(r, area) {
  if (area.key !== "counties") return area.key;
  const byTitle = { Sheriff: "sheriff", "Clerk of the Circuit Court": "clerk", "Property Appraiser": "appraiser", "Tax Collector": "taxCollector",
    "Supervisor of Elections": "elections", "Superintendent of Schools": "superintendent", "School Board Member": "school" };
  if (byTitle[r.office_title]) return byTitle[r.office_title];
  if (/judge/i.test(r.office_title)) return "circuits";
  return "commission";
}

/** A small map on the profile showing the area the official represents. */
async function profileMap(r) {
  if (typeof L === "undefined") return;
  if (r.special_district && !SPECIAL.size) {  // district names for the caption
    const meta = await loadMeta();
    SPECIAL = new Map((meta.special_districts || []).map((d) => [d.key, d]));
  }
  let area = serviceArea(r);
  let features = [];
  while (area) {
    features = (await loadBoundary(area.key)).features.filter((f) => area.pick(f.properties));
    if (features.length) break;
    area = area.fallback || null;
  }
  if (!features.length) return;
  $("#where-panel").hidden = false;
  const map = L.map("profile-map", { zoomControl: true, scrollWheelZoom: false, zoomSnap: 0.25 });
  // Streets give a small area (a village, a city district) its surroundings; county lines on top for orientation.
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 17,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  const counties = await loadBoundary("counties");
  L.geoJSON(counties, { interactive: false, style: { color: "#8a94a6", weight: 1, fill: false } }).addTo(map);
  const shape = L.geoJSON({ type: "FeatureCollection", features }, { interactive: false,
    style: { color: "#13294b", weight: 3, fillColor: "#2a78d6", fillOpacity: 0.25 } }).addTo(map);
  map.fitBounds(shape.getBounds(), { padding: [16, 16], maxZoom: 15 });
  const link = ` · <a href="representatives.html?layer=${encodeURIComponent(layerForArea(r, area))}&focus=${encodeURIComponent(r.id)}">Open on the full map</a>`;
  $("#profile-map-caption").innerHTML = `${esc(area.label)}${link}`;
}

/** Credit line for a portrait that did not come from the official source (e.g. Wikimedia Commons). */
function photoCredit(r) {
  const c = r.photo_credit;
  if (!c && r.photo_url && safeUrl(r.photo_source_url)) {
    // Found on an official page other than the roster: say where, so a wrong portrait can be spotted and reported.
    const host = new URL(r.photo_source_url).hostname.replace(/^www\./, "");
    return `<p class="muted small fine">Photo: <a href="${esc(r.photo_source_url)}" target="_blank" rel="noopener noreferrer">${esc(host)}</a></p>`;
  }
  if (!c || !r.photo_url) return "";
  const file = safeUrl(c.file_url) ? `<a href="${esc(c.file_url)}" target="_blank" rel="noopener noreferrer">${esc(c.source || "Photo")}</a>` : esc(c.source || "");
  const licence = safeUrl(c.license_url) ? `<a href="${esc(c.license_url)}" target="_blank" rel="noopener noreferrer">${esc(c.license)}</a>` : esc(c.license || "");
  return `<p class="muted small fine">Photo: ${esc(c.author || "Unknown author")}, ${licence}, via ${file}.</p>`;
}

/** Basic facts about the person: born, time in office, term, earlier offices. */
function aboutPanel(r) {
  const bio = r.bio || {};
  const facts = [];
  if (bio.born) {
    const age = yearsSince(bio.born);
    facts.push(["Born", `${esc(formatPartialDate(bio.born))}${age !== null ? ` <span class="muted">(age ${age})</span>` : ""}`]);
  }
  if (bio.serving_since) {
    const years = yearsSince(bio.serving_since);
    const atLeast = r.tenure?.serving_since?.at_least && String(bio.serving_since).length === 4;
    const span = years === null ? "" : years < 1 ? " <span class=\"muted\">(newly in office)</span>"
      : ` <span class="muted">(${atLeast ? "at least " : ""}${plural(years, "year")})</span>`;
    const wins = (r.tenure?.wins_in_office || []).filter((y) => y >= Number(String(bio.serving_since).slice(0, 4)));
    const since = r.tenure?.serving_since || {};
    const elected = since.link === "wikipedia" || since.link === "official page"
      ? `<br><span class="muted small">${esc(since.basis.replace(/^Wikipedia: /, "").replace(/^the official's page: /, "Their page: ").replace(/^./, (c) => c.toUpperCase()))}</span>`
      : wins.length > 1 ? `<br><span class="muted small">Elected ${wins[0]}; re-elected ${wins.slice(1).join(", ")}</span>` : "";
    facts.push(["In this office since", `${atLeast ? "At least " : ""}${esc(formatPartialDate(bio.serving_since))}${span}${elected}`]);
  }
  if (bio.term_ends) facts.push(["Current term ends", esc(formatPartialDate(bio.term_ends))]);
  if (bio.next_election) facts.push(["Next election", esc(bio.next_election)]);
  if (bio.previously?.length) facts.push(["Previously", `<ul class="plain">${bio.previously.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>`]);
  if (!facts.length && !bio.summary && !bio.note) return "";
  const sources = (r.bio_sources || [])
    .map((s) => (safeUrl(s.url) ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.name)}</a>` : esc(s.name)))
    .join(", ");
  return `<section class="panel about">
    <h2>About ${esc(r.first_name || r.full_name)}</h2>
    ${bio.summary ? `<p class="bio-summary">${esc(bio.summary)}</p>` : ""}
    ${facts.length ? `<dl class="rows">${facts.map(([label, value]) => `<div class="row"><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl>` : ""}
    ${bio.note ? `<p class="notice small">${esc(bio.note)}</p>` : ""}
    <p class="muted small fine">${sources ? `Bio facts from ${sources}, and the source below.` : "Bio facts from the source below."}</p>
  </section>`;
}

// -- counties ---------------------------------------------------------------------
let mapRequest;
function loadMap() {
  if (!mapRequest) {
    mapRequest = fetch("assets/florida-counties.json").then((response) => {
      if (!response.ok) throw new Error(`The county map could not be loaded (${response.status}).`);
      return response.json();
    });
    mapRequest.catch(() => (mapRequest = undefined));
  }
  return mapRequest;
}

function personCard(r, { contact = false } = {}) {
  if (r.vacant) {
    return `<li class="person vacant"><div><span class="avatar lg blank" aria-hidden="true">—</span><span>
      <span class="person-name">Vacant seat</span>
      <span class="muted small">${esc(r.office_title)}${seatText(r) ? ` · ${esc(seatText(r))}` : ""}</span>
      ${r.note ? `<span class="muted small">${esc(r.note)}</span>` : ""}
    </span></div></li>`;
  }
  const seat = seatText(r);
  const actions = contact ? [
    r.phone ? `<a href="${telHref(r.phone)}" aria-label="Call ${esc(r.full_name)}" title="${esc(r.phone)}">${ICON.phone}</a>` : "",
    r.email ? `<a href="mailto:${esc(r.email)}" aria-label="Email ${esc(r.full_name)}" title="${esc(r.email)}">${ICON.mail}</a>` : "",
    safeUrl(r.official_website) ? `<a href="${esc(r.official_website)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(r.full_name)}'s official website" title="Official website">${ICON.globe}</a>` : "",
  ].filter(Boolean).join("") : "";
  return `<li class="person${actions ? " with-actions" : ""}"><a href="${profileHref(r)}">${avatar(r, "lg")}<span>
    <span class="person-name">${esc(r.full_name)}</span>
    <span class="muted small">${esc(r.office_title)}${seat ? ` · ${esc(seat)}` : ""}</span>
    ${r.party ? `<span class="badge outline">${esc(r.party)}</span>` : ""}
    ${r.verification_status === "unconfirmed" ? `<span class="badge amber">Wikipedia · not confirmed</span>` : ""}
  </span></a>${actions ? `<span class="person-actions">${actions}</span>` : ""}</li>`;
}

const LONG_SECTION = 12;

/**
 * The county explorer: a clickable map of all 67 counties beside a full roster for the
 * selected county, grouped by level and body. Used on the homepage and the Counties page.
 */
/** Core county offices the directory doesn't list for a county yet, with the office's official site where known. */
function missingOffices(records, meta, county) {
  const here = records.filter((r) => r.county === county && r.government_level === "county" && !r.special_district);
  const has = (test) => here.some((r) => test(r.office_title));
  const links = (meta.county_links || {})[county] || {};
  const soe = here.find((r) => r.office_title === "Supervisor of Elections")?.official_website;
  return [
    !has((t) => /^County (Commissioner|Council Member|Mayor)$/.test(t)) && { label: "County commission", url: soe, via: "elections office" },
    !has((t) => t === "School Board Member") && { label: "School board", url: links.school_board, via: "school board" },
    !has((t) => t === "Property Appraiser") && { label: "Property appraiser", url: soe, via: "elections office" },
    !has((t) => t === "Tax Collector") && { label: "Tax collector", url: links.tax_collector, via: "tax collector" },
  ].filter(Boolean);
}
function missingBox(records, meta, county) {
  const gaps = missingOffices(records, meta, county);
  if (!gaps.length) return "";
  return `<div class="gap-box"><p class="strong small">Not in the directory yet for ${esc(county)} County</p>
    <ul class="plain small">${gaps.map((g) => `<li>${esc(g.label)}${safeUrl(g.url)
      ? ` · <a href="${esc(g.url)}" target="_blank" rel="noopener noreferrer">${g.via === "elections office"
        ? "Listed by the county elections office" : `Official ${esc(g.via)} site`}</a>` : ""}</li>`).join("")}</ul>
    </div>`;
}

/** The people who run a county: its governing board, its constitutional officers and its school board. */
const OFFICER_ORDER = ["Sheriff", "Clerk of the Circuit Court", "Property Appraiser", "Tax Collector", "Supervisor of Elections", "Superintendent of Schools"];
function countyLeadership(records, county) {
  const here = records.filter((r) => r.county === county && r.government_level === "county" && !r.special_district);
  const byDistrict = (a, b) => (Number(a.district) || 99) - (Number(b.district) || 99) || a.last_name.localeCompare(b.last_name);
  const mayor = here.find((r) => r.office_title === "County Mayor") || null;
  const board = here.filter((r) => /^County (Commissioner|Council Member)$/.test(r.office_title)).sort(byDistrict);
  const chair = mayor || board.find((r) => /\b(chair|mayor)\b/i.test(r.seat_label || "") && !/vice/i.test(r.seat_label || "")) || null;
  const officers = OFFICER_ORDER.map((t) => here.find((r) => r.office_title === t)).filter(Boolean);
  const school = here.filter((r) => r.office_title === "School Board Member").sort(byDistrict);
  return { mayor, chair, board, officers, school };
}

/** A board drawn as a dais: members seated in an arc, the chair or mayor in the middle seat. */
function dais(members, { chair = null, label, size = "md" } = {}) {
  if (!members.length) return "";
  const seats = chair ? [...members.filter((m) => m !== chair)] : [...members];
  if (chair) seats.splice(Math.floor(seats.length / 2), 0, chair);
  const n = seats.length;
  const parties = {};
  for (const m of members) parties[m.party || "Party not listed"] = (parties[m.party || "Party not listed"] || 0) + 1;
  const ring = (m) => (m.party === "Republican" || m.party === "Democratic" ? partyColor(m.party) : "#c3cad6");
  const html = seats.map((m, i) => {
    const angle = Math.PI - ((i + 0.5) * Math.PI) / n;
    const x = 50 + 44 * Math.cos(angle);
    const y = 92 - 80 * Math.sin(angle);
    const lead = m === chair;
    return `<a class="seat${lead ? " lead" : ""}" href="${profileHref(m)}" style="left:${x.toFixed(1)}%;top:${y.toFixed(1)}%;--ring:${ring(m)}"
      aria-label="${esc(m.full_name)}, ${esc(m.office_title)}${seatText(m) ? `, ${esc(seatText(m))}` : ""}${m.party ? `, ${esc(m.party)}` : ""}">
      ${avatar(m, size)}<span class="seat-tip" aria-hidden="true"><strong>${esc(m.full_name)}</strong>${esc(lead && chair.office_title === "County Mayor" ? "County Mayor" : seatText(m) || m.office_title)}</span></a>`;
  }).join("");
  const mix = Object.entries(parties).sort((a, b) => b[1] - a[1]).map(([p, k]) => `<span><i style="background:${p === "Republican" || p === "Democratic" ? partyColor(p) : "#c3cad6"}"></i>${k} ${esc(p === "Party not listed" ? "party not listed" : p)}</span>`).join("");
  return `<figure class="dais-wrap"><div class="dais ${size}" role="group" aria-label="${esc(label)}">${html}
      <div class="dais-centre" aria-hidden="true"><strong class="tabular">${n}</strong><span>${n === 1 ? "member" : "members"}</span></div></div>
    <figcaption class="dais-mix small muted">${mix}</figcaption></figure>`;
}

/** Rotating spotlight of a county's leaders. Pauses on hover and focus; never moves for reduced-motion users. */
let spotlightTimer = null;
function spotlight(people) {
  if (!people.length) return "";
  const slide = (r, i) => `<li class="spot${i === 0 ? " on" : ""}" data-spot="${i}" aria-hidden="${i !== 0}">
      ${avatar(r, "xl")}<div><p class="spot-role">${esc(r.office_title === "County Commissioner" && r.district ? `County Commissioner · District ${r.district}` : r.office_title)}</p>
      <p class="spot-name">${esc(r.full_name)}</p>${r.party ? `<span class="badge outline">${esc(r.party)}</span>` : ""}
      <p class="spot-links small">${[r.phone ? `<a href="${telHref(r.phone)}">${ICON.phone}${esc(r.phone)}</a>` : "",
        r.email ? `<a href="mailto:${esc(r.email)}">${ICON.mail}Email</a>` : "",
        `<a href="${profileHref(r)}">Profile${ICON.arrow}</a>`].filter(Boolean).join("")}</p></div></li>`;
  return `<div class="spotlight" aria-roledescription="carousel" aria-label="County leaders">
      <ul class="spots">${people.map(slide).join("")}</ul>
      ${people.length > 1 ? `<div class="spot-dots" role="group" aria-label="Choose a leader">${people.map((r, i) => `<button type="button" data-goto="${i}" aria-label="${esc(r.full_name)}" aria-pressed="${i === 0}"></button>`).join("")}</div>` : ""}
    </div>`;
}
function startSpotlight(root) {
  clearInterval(spotlightTimer);
  const box = $(".spotlight", root);
  if (!box) return;
  const slides = [...box.querySelectorAll(".spot")];
  let at = 0;
  const show = (i) => {
    at = (i + slides.length) % slides.length;
    slides.forEach((el, k) => { el.classList.toggle("on", k === at); el.setAttribute("aria-hidden", String(k !== at)); });
    box.querySelectorAll("[data-goto]").forEach((b, k) => b.setAttribute("aria-pressed", String(k === at)));
  };
  let paused = false;
  box.addEventListener("mouseenter", () => { paused = true; });
  box.addEventListener("mouseleave", () => { paused = false; });
  box.addEventListener("focusin", () => { paused = true; });
  box.addEventListener("focusout", () => { paused = false; });
  box.addEventListener("click", (event) => { const b = event.target.closest("[data-goto]"); if (b) { show(Number(b.dataset.goto)); paused = true; } });
  if (slides.length > 1 && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    spotlightTimer = setInterval(() => { if (!paused && document.visibilityState === "visible") show(at + 1); }, 5000);
  }
}

function specialBlock(meta, county) {
  const list = (meta.special_districts || []).filter((d) => d.county === county).sort((a, b) => a.name.localeCompare(b.name));
  if (!list.length) return "";
  const types = {};
  for (const d of list) types[d.type] = (types[d.type] || 0) + 1;
  const elected = list.filter((d) => /elected/i.test(d.board || "") && !/appointed/i.test(d.board || "")).length;
  return `<div class="leader-block"><h4>Special districts <span class="count">${formatNumber(list.length)}</span></h4>
    <p class="muted small">Independent governments for one job, such as drainage, a hospital or a new neighbourhood's roads.
      ${elected ? `${plural(elected, "district")} ${elected === 1 ? "has" : "have"} an elected board.` : ""}
      <a href="representatives.html">See them on the map</a></p>
    <ul class="type-chips">${Object.entries(types).sort((a, b) => b[1] - a[1]).map(([t, n]) => `<li>${esc(t)} <span class="count">${n}</span></li>`).join("")}</ul>
    <details class="special-more"><summary>List all ${formatNumber(list.length)}</summary><ul class="plain special-list">
      ${list.map((d) => `<li><span class="strong">${safeUrl(d.website) ? `<a href="${esc(d.website)}" target="_blank" rel="noopener noreferrer">${esc(d.name)}</a>` : esc(d.name)}</span>
        <span class="muted small">${esc(d.type)}${d.board && !d.board.startsWith("Board chosen") ? ` · ${esc(d.board)}` : ""}</span></li>`).join("")}</ul></details></div>`;
}

function leadershipPanel(records, county, meta) {
  const { mayor, chair, board, officers, school } = countyLeadership(records, county);
  if (!board.length && !officers.length && !mayor) return specialBlock(meta, county);
  const lead = [chair, ...board.filter((m) => m !== chair), ...officers].filter(Boolean);
  const bodyName = board.some((m) => m.office_title === "County Council Member") ? "County Council" : "Board of County Commissioners";
  return `<section class="leadership" aria-label="Who runs ${esc(county)} County">
    <h3 class="group">Who runs ${esc(county)} County</h3>
    ${spotlight(lead)}
    ${board.length || mayor ? `<div class="leader-block"><h4>${esc(bodyName)}${mayor ? " and County Mayor" : ""}</h4>
      <p class="muted small">Sets the county's budget, taxes and laws.${chair ? ` ${chair === mayor ? "The mayor" : "The chair"} sits in the centre seat.` : ""}</p>
      ${(() => { const m = (meta.commission_mismatches || []).find((x) => x.county === county);
        return m ? `<p class="notice small">The board has ${m.seats} seats but ${m.listed} people are listed; the list may include a former commissioner. Check the county's own site.</p>` : ""; })()}
      ${dais(mayor && !board.includes(mayor) ? [...board, mayor] : board, { chair, label: `${bodyName} of ${county} County` })}</div>` : ""}
    ${officers.length ? `<div class="leader-block"><h4>Constitutional officers</h4>
      <p class="muted small">Elected countywide to run the county's courts records, law enforcement, property values, taxes and elections.</p>
      <ul class="officer-tiles">${officers.map((r) => `<li><a href="${profileHref(r)}">${avatar(r, "md")}<span><span class="officer-role">${esc(r.office_title.replace("Clerk of the Circuit Court", "Clerk of Court"))}</span>
        <span class="strong">${esc(r.full_name)}</span></span></a></li>`).join("")}</ul></div>` : ""}
    ${school.length ? `<div class="leader-block"><h4>School Board</h4><p class="muted small">Runs the county's public schools.</p>
      ${dais(school, { label: `${county} County School Board`, size: "sm" })}</div>` : ""}
    ${specialBlock(meta, county)}
  </section>`;
}

function countyExplorer(root, records, meta, map, { initial = "Broward", syncParam = "county" } = {}) {
  const totals = countyTotals(records, meta.counties);
  const vacancies = meta.vacancies || [];
  const requested = params().get(syncParam);
  let selected = meta.counties.find((c) => fold(c) === fold(requested || "")) || initial;
  let level = "";
  let filter = "";

  const tier = (n) => (n >= 50 ? " t4" : n >= 11 ? " t3" : n >= 5 ? " t2" : n > 0 ? " t1" : "");
  const shapes = map.counties
    .map(
      (c) => `<path class="county-shape${tier(totals[c.name])}" data-county="${esc(c.name)}" d="${c.d}"
        tabindex="0" role="button" aria-pressed="false"
        aria-label="${esc(c.name)} County, ${plural(totals[c.name], "official")} tied to the county"><title>${esc(c.name)} County · ${plural(totals[c.name], "official")}</title></path>`,
    )
    .join("");
  const centres = Object.fromEntries(map.counties.map((c) => [c.name, c]));

  root.innerHTML = `
    <div class="map-layout">
      <section class="panel map-card" aria-label="Map of Florida counties">
        <div class="field map-picker"><label for="${syncParam}-pick">County</label>
          <select id="${syncParam}-pick">${meta.counties.map((c) => `<option value="${esc(c)}">${esc(c)} County</option>`).join("")}</select></div>
        <div class="map-wrap">
          <svg viewBox="0 0 ${map.width} ${map.height}" role="group" aria-label="Florida's 67 counties. Select a county to see everyone who represents it.">${shapes}</svg>
          <div class="pins"></div>
        </div>
        <ul class="legend small muted" aria-label="Map shading">
          <li><span class="swatch t1"></span>1–4 officials</li><li><span class="swatch t2"></span>5–10</li><li><span class="swatch t3"></span>11–49</li><li><span class="swatch t4"></span>50 or more</li><li><span class="swatch selected"></span>Selected</li>
        </ul>
        <p class="small map-note"><a href="representatives.html">${ICON.pin} See which representative covers which part of each county on the district map</a></p>
        <p class="muted small map-note">Shading counts officials tied to each county: local offices plus the U.S. House, Florida Senate and Florida House
        members whose districts reach into it. Statewide officials represent every county and are listed in each.</p>
      </section>
      <section class="panel map-panel" aria-live="polite"></section>
    </div>`;

  const panel = $(".map-panel", root);
  const pins = $(".pins", root);
  const picker = $(`#${syncParam}-pick`, root);

  function syncUrl() {
    const next = params();
    if (selected === initial) next.delete(syncParam);
    else next.set(syncParam, selected);
    const text = next.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${text ? `?${text}` : ""}${window.location.hash}`);
  }

  function drawPin() {
    pins.innerHTML = ""; // the selected county is highlighted; its leaders are shown beside the map
  }

  function matches(item) {
    if (!filter) return true;
    if (item.vacant) return fold([item.office_title, item.seat_label, item.district, "vacant"].join(" ")).includes(fold(filter));
    return fold([item.full_name, item.office_title, item.municipality, item.jurisdiction, seatText(item), item.party].join(" ")).includes(fold(filter));
  }

  function drawPanel() {
    const groups = countyGroups(records, selected, vacancies);
    const total = groups.reduce((n, g) => n + g.count, 0);
    const open = vacancies.filter((v) => (v.counties || []).includes(selected)).length;
    const towns = groups.find((g) => g.level === "municipal")?.sections.length || 0;
    const shown = groups
      .filter((g) => !level || g.level === level)
      .map((g) => ({ ...g, sections: g.sections.map((s) => ({ ...s, items: s.items.filter(matches) })).filter((s) => s.items.length) }))
      .filter((g) => g.sections.length);

    const body = shown
      .map((g) => {
        const sections = g.sections
          .map((s) => {
            const list = `<ul class="people">${s.items.map(personCard).join("")}</ul>`;
            const head = `${esc(s.name)} <span class="count">${formatNumber(s.items.filter((i) => !i.vacant).length)}</span>`;
            const collapse = g.level === "municipal" || s.items.length > LONG_SECTION;
            return collapse
              ? `<details class="roster-section"${filter ? " open" : ""}><summary><h4>${head}</h4></summary>${list}</details>`
              : `<div class="roster-section"><h4>${head}</h4>${list}</div>`;
          })
          .join("");
        return `<section class="roster-level"><h3 class="group">${esc(LEVEL_LABELS[g.level])} <span class="count">${formatNumber(g.count)}</span></h3>${sections}</section>`;
      })
      .join("");

    const coverage = "";

    panel.innerHTML = `
      <div class="panel-top">
        <div><h2>${esc(selected)} County</h2>
          <p class="muted small tabular">${plural(total, "elected official")}${open ? ` · ${plural(open, "vacant seat")}` : ""}${towns ? ` · ${plural(towns, "city", "cities")} listed` : ""}</p></div>
        <span class="panel-actions"><a class="details" href="representatives.html">District map${ICON.arrow}</a>
        <a class="details" href="county.html?name=${encodeURIComponent(selected)}">Full county page${ICON.arrow}</a></span>
      </div>
      ${coverage}
      ${leadershipPanel(records, selected, meta)}
      ${missingBox(records, meta, selected)}
      <details class="everyone"${filter || level ? " open" : ""}><summary><h3 class="group">Everyone who represents ${esc(selected)} County
        <span class="count">${formatNumber(total)}</span></h3><span class="muted small">Congress, the Legislature, statewide offices, judges, cities and districts</span></summary>
      <div class="roster-tools">
        <div class="input-icon">${ICON.search}<input type="search" class="roster-filter" aria-label="Filter ${esc(selected)} County officials"
          placeholder="Filter by name, office or city" value="${esc(filter)}"></div>
        <div class="chips" role="group" aria-label="Filter by government level">
          ${["", ...LEVELS].map((value) => {
            const count = value ? groups.find((g) => g.level === value)?.count || 0 : total;
            return `<button type="button" class="chip" data-level="${value}" aria-pressed="${value === level}"${value && !count ? " disabled" : ""}>${value ? LEVEL_LABELS[value] : "All"} <span class="tabular">${formatNumber(count)}</span></button>`;
          }).join("")}
        </div>
      </div>
      <div class="roster">${body || empty("No officials match", "Try a different name or office, or clear the filter.")}</div></details>`;
    startSpotlight(panel);
  }

  function select(name, { focusPanel = false } = {}) {
    selected = name;
    level = "";
    filter = "";
    for (const shape of root.querySelectorAll(".county-shape")) {
      const on = shape.dataset.county === selected;
      shape.classList.toggle("selected", on);
      shape.setAttribute("aria-pressed", String(on));
    }
    picker.value = selected;
    syncUrl();
    drawPin();
    drawPanel();
    if (focusPanel && window.matchMedia("(max-width: 900px)").matches) panel.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const mapCard = $(".map-card", root);
  mapCard.addEventListener("click", (event) => {
    const shape = event.target.closest(".county-shape");
    if (shape) select(shape.dataset.county, { focusPanel: true });
  });
  mapCard.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const shape = event.target.closest(".county-shape");
    if (!shape) return;
    event.preventDefault();
    select(shape.dataset.county, { focusPanel: true });
  });
  picker.addEventListener("change", () => select(picker.value));
  panel.addEventListener("click", (event) => {
    const chip = event.target.closest("[data-level]");
    if (!chip || chip.disabled) return;
    level = chip.dataset.level;
    drawPanel();
    $(`[data-level="${level}"]`, panel)?.focus();
  });
  let timer;
  panel.addEventListener("input", (event) => {
    if (!event.target.matches(".roster-filter")) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      filter = event.target.value.trim();
      const caret = event.target.selectionStart;
      drawPanel();
      const box = $(".roster-filter", panel);
      box.focus();
      box.setSelectionRange(caret, caret);
    }, 150);
  });

  select(selected);
}

function counties() {
  const app = $("#app");
  withData(app, [loadOfficials, loadMeta, loadMap], (records, meta, map) => {
    app.innerHTML = `
      <div id="explorer"></div>
      <h2 class="section-title">All counties</h2>
      <div class="field narrow"><label for="county-filter">Find a county</label>
        <div class="input-icon">${ICON.search}<input id="county-filter" type="search" placeholder="Type a county name"></div></div>
      <div id="county-list"></div>`;
    countyExplorer($("#explorer"), records, meta, map);

    const totals = countyTotals(records, meta.counties);
    const summary = meta.counties.map((name) => {
      const here = records.filter((r) => !r.statewide && inCounty(r, name));
      return { name, officials: totals[name], towns: new Set(here.map((r) => r.municipality).filter(Boolean)).size };
    });
    const draw = (text) => {
      const visible = summary.filter((c) => fold(c.name).includes(fold(text.trim())));
      $("#county-list").innerHTML = visible.length
        ? `<ul class="county-grid">${visible
            .map(
              (c) => `<li><a href="county.html?name=${encodeURIComponent(c.name)}">${ICON.pin}<span>
                <span class="county-name">${esc(c.name)} County</span>
                <span class="muted small tabular">${plural(c.officials, "official")}${c.towns ? ` · ${plural(c.towns, "municipality", "municipalities")}` : ""}</span>
              </span></a></li>`,
            )
            .join("")}</ul>`
        : `<section class="panel">${empty("No county matches that name", "Check the spelling, or clear the box to see all 67.")}</section>`;
    };
    $("#county-filter").addEventListener("input", (event) => draw(event.target.value));
    draw("");
  }, "Loading counties");
}

function county() {
  const app = $("#app");
  const requested = (params().get("name") || "").replace(/\s+county$/i, "");
  withData(app, [loadOfficials, loadMeta], (records, meta) => {
    const name = meta.counties.find((c) => fold(c) === fold(requested));
    if (!name) {
      app.innerHTML = `<section class="panel">${empty("County not found", '<a href="counties.html">See all 67 Florida counties</a>')}</section>`;
      return;
    }
    document.title = `${name} County | Florida Government Officials Directory`;
    const all = sortRecords(records.filter((r) => inCounty(r, name, true)), "level");
    const towns = [...new Set(all.map((r) => r.municipality).filter(Boolean))].sort();
    let level = params().get("level") || "";
    let section = params().get("section") || "";  // e.g. "Circuit Court judges", from a "See all" link

    app.innerHTML = `
      <a class="back" href="counties.html">${ICON.back}All counties</a>
      <h1>${esc(name)} County</h1>
      <section class="panel flush gap-top">
          <div class="panel-head">
            <h2>Officials representing ${esc(name)} County</h2>
            <p class="muted small">Officials whose source names this county, plus statewide officials. U.S. House and
            Florida House members appear only where a source lists the counties in their district.</p>
            <div class="chips" role="group" aria-label="Filter by government level">
              ${["", ...LEVELS].map((value) => `<button type="button" class="chip" data-level="${value}" aria-pressed="${value === ""}">${value ? LEVEL_LABELS[value] : "All levels"}</button>`).join("")}
            </div>
          </div>
          <div id="county-filter"></div>
          <div id="county-officials"></div>
      </section>
        <div class="grid-2 gap-top">
          <section class="panel">
            <h2>Municipalities</h2>
            ${towns.length
              ? `<ul class="link-list">${towns.map((t) => `<li><a href="officials.html?county=${encodeURIComponent(name)}&municipality=${encodeURIComponent(t)}">${esc(t)}</a></li>`).join("")}</ul>`
              : `<p class="muted small">No municipalities in ${esc(name)} County have been added yet.</p>`}
          </section>
          <section class="panel">
            <h2>Districts and jurisdictions</h2>
            <div id="county-districts"></div>
          </section>
        </div>
      </div>`;

    const draw = () => {
      setParam("level", level);
      setParam("section", section);
      const inSection = section ? all.filter((r) => rosterSection(r) === section) : all;
      const shown = level ? inSection.filter((r) => r.government_level === level) : inSection;
      $("#county-filter").innerHTML = section ? `<p class="filter-pill">Showing only <strong>${esc(section)}</strong>
        <span class="muted">(${formatNumber(inSection.length)})</span>
        <button type="button" class="link-button" data-clear-section>Show everyone in ${esc(name)} County</button></p>` : "";
      $("#county-officials").innerHTML = shown.length
        ? officialsTable(shown)
        : empty("No officials found for this view", level ? "There are no records at this level for this county yet." : "No source currently lists officials for this county.");
      const districts = [...new Set(shown.filter((r) => r.district).map((r) => `${r.office_title}: ${districtLabel(r.district)}`))].sort(
        (a, b) => a.localeCompare(b, "en", { numeric: true }),
      );
      $("#county-districts").innerHTML = districts.length
        ? `<ul class="plain tabular">${districts.map((d) => `<li>${esc(d)}</li>`).join("")}</ul>`
        : '<p class="muted small">No district information for this view.</p>';
      for (const chip of app.querySelectorAll("[data-level]")) chip.setAttribute("aria-pressed", String(chip.dataset.level === level));
    };
    app.addEventListener("click", (event) => {
      if (event.target.closest("[data-clear-section]")) {
        section = "";
        draw();
        return;
      }
      const chip = event.target.closest("[data-level]");
      if (!chip) return;
      level = chip.dataset.level;
      draw();
    });
    draw();
    if (section) $("#county-filter")?.scrollIntoView({ block: "start" });
  }, "Loading county");
}

// -- your representatives (map) ----------------------------------------------------
const BOUNDARIES = {
  counties: "fl-counties", cities: "fl-cities", congress: "fl-congress", senate: "fl-senate", house: "fl-house",
  commission: "county-commission", school: "school-board", cityDistricts: "city-districts", special: "special-districts",
  circuits: "fl-circuits", statewide: "fl-state",
  sheriff: "fl-counties", clerk: "fl-counties", appraiser: "fl-counties", taxCollector: "fl-counties",
  elections: "fl-counties", superintendent: "fl-counties",
};
/** The "Show" dropdown, grouped by level of government. */
/** The county's map names this seat's commissioner: match a record that has no district number by surname. */
function sameSurname(r, name) {
  if (!name || !r.last_name) return false;
  const fold = (t) => t.normalize("NFKD").replace(/[^\p{L} ]/gu, "").toLowerCase();
  return fold(name).split(/\s+/).includes(fold(r.last_name).split(/\s+/).pop());
}

/** Which level of officials each map layer shows, and the layer that best shows each level (chips <-> dropdown). */
const LAYER_LEVEL = { commission: "county", school: "county", cities: "municipal", cityDistricts: "municipal",
  special: "special", house: "state", senate: "state", congress: "federal", statewide: "state", circuits: "courts",
  sheriff: "county", clerk: "county", appraiser: "county", taxCollector: "county", elections: "county", superintendent: "county" };
const LEVEL_LAYER = { federal: "congress", state: "house", county: "commission", municipal: "cities", special: "special", courts: "circuits" };

/** One layer per countywide office: every county shaded, with its office holder's portrait. */
const countyOffice = (key, label, title) => ({ key, label, area: "state", countyShapes: true,
  holder: (r, p) => r.office_title === title && r.county === p.county, name: (p) => `${p.county} County` });

const LAYER_GROUPS = [
  ["Counties (all of Florida)", ["commission", "school", "sheriff", "clerk", "appraiser", "taxCollector", "elections", "superintendent"]],
  ["Cities", ["cities", "cityDistricts"]],
  ["Special districts (South Florida)", ["special"]],
  ["Courts", ["circuits"]],
  ["State", ["statewide", "house", "senate"]],
  ["Federal", ["congress"]],
];
/** Counties mapped down to county, school board, city and special districts. */
const LOCAL_COUNTIES = ["Broward", "Miami-Dade"];
const boundaryRequests = new Map();
function loadBoundary(key) {
  if (!boundaryRequests.has(key)) {
    const request = fetch(`assets/boundaries/${BOUNDARIES[key]}.json`).then((response) => {
      if (!response.ok) throw new Error(`The district map could not be loaded (${response.status}).`);
      return response.json();
    });
    request.catch(() => boundaryRequests.delete(key));
    boundaryRequests.set(key, request);
  }
  return boundaryRequests.get(key);
}

const isSeat = (r, district) => r.district != null && districtKey(r.district) === districtKey(district);
/** The layers a visitor can show on the map, and who holds each district in them. */
const MAP_LAYERS = [
  { key: "commission", label: "County Commission", area: "state", partisan: true, wholeCounty: true,
    holder: (r, p) => r.office_title === "County Commissioner" && r.county === p.county
      && (isSeat(r, p.district) || (!r.district && sameSurname(r, p.member))),
    member: (r, p) => r.county === p.county && /^County (Commissioner|Council Member|Mayor)$/.test(r.office_title),
    name: (p) => (p.whole ? `${p.county} County Commission` : `${p.county} Commission District ${p.district}`) },
  { key: "school", label: "School Board", area: "state", wholeCounty: true,
    holder: (r, p) => /school board/i.test(r.office_title) && r.county === p.county && isSeat(r, p.district),
    member: (r, p) => r.county === p.county && r.office_title === "School Board Member",
    name: (p) => (p.whole ? `${p.county} County School Board` : `${p.county} School Board District ${p.district}`) },
  { key: "cityDistricts", label: "City commission districts", area: "local", holder: (r, p) => r.government_level === "municipal" && r.municipality === p.municipality && isSeat(r, p.district), name: (p) => `${p.municipality} District ${p.district}` },
  { key: "cities", label: "Cities (mayors)", area: "state", holder: (r, p) => r.government_level === "municipal" && r.municipality === p.name && /^mayor$/i.test(r.office_title),
    member: (r, p) => r.government_level === "municipal" && r.municipality === p.name, name: (p) => p.name },
  { key: "house", partisan: true, label: "Florida House", holder: (r, p) => /^state representative/i.test(r.office_title) && isSeat(r, p.district), name: (p) => `Florida House District ${p.district}` },
  { key: "senate", partisan: true, label: "Florida Senate", holder: (r, p) => /^state senator/i.test(r.office_title) && isSeat(r, p.district), name: (p) => `Florida Senate District ${p.district}` },
  { key: "special", label: "Special districts", area: "region", holder: () => false, name: (p) => SPECIAL.get(p.key)?.name || p.key,
    info: (p) => SPECIAL.get(p.key) || { name: p.key, type: "Special district", status: p.status } },
  { key: "congress", partisan: true, label: "U.S. House", holder: (r, p) => r.office_title === "U.S. Representative" && isSeat(r, p.district), name: (p) => `Congressional District ${p.district}` },
  { key: "statewide", label: "Statewide officials", area: "state", wholeArea: true, noun: "official", faces: true,
    member: (r) => r.office_title === "U.S. Senator" || (r.government_level === "state" && r.statewide && !/justice|judge/i.test(r.office_title)),
    holder: () => false, name: () => "Florida" },
  { key: "circuits", label: "Circuit courts (judges)", area: "state", wholeArea: true, noun: "judge",
    member: (r, p) => /^circuit judge$/i.test(r.office_title) && (r.county ? p.counties.includes(r.county) : (r.counties || []).some((c) => p.counties.includes(c))),
    holder: () => false, name: (p) => p.name },
  countyOffice("sheriff", "Sheriffs", "Sheriff"),
  countyOffice("clerk", "Clerks of Court", "Clerk of the Circuit Court"),
  countyOffice("appraiser", "Property appraisers", "Property Appraiser"),
  countyOffice("taxCollector", "Tax collectors", "Tax Collector"),
  countyOffice("elections", "Supervisors of Elections", "Supervisor of Elections"),
  countyOffice("superintendent", "School superintendents", "Superintendent of Schools"),
];
const BROWARD_VIEW = [[26.33, -80.47], [25.95, -80.07]];
const MIAMI_DADE_VIEW = [[25.98, -80.88], [25.23, -80.12]];
const LOCAL_VIEW = [[26.33, -80.88], [25.23, -80.07]];
const VIEWS = { broward: BROWARD_VIEW, "miami-dade": MIAMI_DADE_VIEW, local: LOCAL_VIEW, florida: [[31.0, -87.6], [24.4, -80.0]] };
let SPECIAL = new Map(); // special district key -> details from meta.json
const FLORIDA_VIEW = [[31.0, -87.6], [24.4, -80.0]];
// Validated with the dataviz palette checker (CVD and contrast) on the light surface.
const PARTY_COLORS = { Republican: "#e34948", Democratic: "#2a78d6", other: "#6250d6", none: "#b9c0cc" };
const DISTRICT_COLORS = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"];
const partyLabel = (party) => party || "Party not listed";
// Outline-only overlays: each layer gets its own ink and dash so it reads without relying on colour alone.
const BORDER_STYLE = {
  commission: { color: "#13294b", dashArray: null, short: (p) => `CC ${p.district}` },
  school: { color: "#1c6a45", dashArray: "8 5", short: (p) => `SB ${p.district}` },
  cityDistricts: { color: "#875800", dashArray: "2 5", short: (p) => `${p.municipality} ${p.district}` },
  cities: { color: "#4a4a4a", dashArray: "10 4 2 4", short: (p) => p.name },
  house: { color: "#6b2a7a", dashArray: "6 4", short: (p) => `House ${p.district}` },
  senate: { color: "#0b6e79", dashArray: "12 6", short: (p) => `Senate ${p.district}` },
  congress: { color: "#b3262e", dashArray: null, short: (p) => `CD ${p.district}` },
  circuits: { color: "#3d3d8f", dashArray: "14 4 2 4", short: (p) => p.name.replace(" Judicial Circuit", "") },
  special: { color: "#2457a6", dashArray: "3 4", short: (p) => SPECIAL.get(p.key)?.name.replace(/ (Water Control|Improvement|Drainage|Community Development|Water Management|Irrigation and Soil Conservation) District$/, "") || p.key },
};
function partyColor(party, vacant = false) {
  if (vacant || !party || party === "Party not listed" || party === "Nonpartisan") return PARTY_COLORS.none;
  return PARTY_COLORS[party] || PARTY_COLORS.other;
}

/** Census Bureau geocoder, called with JSONP because it does not send CORS headers. Nothing is stored. */
// Esri's World Geocoder answers browser requests directly (CORS) and needs no key for searches that are
// not stored. It suggests addresses as the visitor types; the Census Bureau's geocoder is the fallback.
const ARCGIS = "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer";
const FLORIDA_EXTENT = "-87.7,24.3,-79.8,31.1";
async function suggestAddresses(text, signal) {
  const url = `${ARCGIS}/suggest?f=json&text=${encodeURIComponent(text)}&searchExtent=${FLORIDA_EXTENT}&countryCode=USA&category=Address,Postal,Populated%20Place&maxSuggestions=6`;
  const response = await fetch(url, { signal });
  if (!response.ok) return [];
  const data = await response.json();
  return (data.suggestions || []).filter((s) => /\bFL\b|Florida/.test(s.text));
}
/** Coordinates for an address: Esri first (using the suggestion's key when there is one), then the Census Bureau. */
async function findAddress(text, magicKey) {
  try {
    const url = `${ARCGIS}/findAddressCandidates?f=json&maxLocations=1&countryCode=USA&searchExtent=${FLORIDA_EXTENT}&outSR=4326`
      + `&SingleLine=${encodeURIComponent(text)}${magicKey ? `&magicKey=${encodeURIComponent(magicKey)}` : ""}`;
    const response = await fetch(url);
    const best = response.ok ? (await response.json()).candidates?.[0] : null;
    if (best && best.score >= 80) return { x: best.location.x, y: best.location.y, label: best.address };
  } catch { /* fall through to the Census Bureau */ }
  const census = await geocode(text);
  return census.length ? { x: census[0].coordinates.x, y: census[0].coordinates.y, label: census[0].matchedAddress } : null;
}

function geocode(address) {
  return new Promise((resolve, reject) => {
    const callback = `geocode${Date.now()}`;
    const script = document.createElement("script");
    const done = () => { clearTimeout(timer); delete window[callback]; script.remove(); };
    const timer = setTimeout(() => { done(); reject(new Error("The address service did not answer. Try again, or click your home on the map.")); }, 15000);
    window[callback] = (data) => { done(); resolve(data?.result?.addressMatches || []); };
    script.onerror = () => { done(); reject(new Error("The address service could not be reached. Try again, or click your home on the map.")); };
    const text = /\b(fl|florida)\b/i.test(address) ? address : `${address}, FL`;
    script.src = `https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=${encodeURIComponent(text)}&benchmark=Public_AR_Current&format=jsonp&callback=${callback}`;
    document.head.append(script);
  });
}

function reps({ explore = false } = {}) {
  const app = $("#app");
  if (!window.L) {
    app.innerHTML = `<section class="panel">${empty("The map could not be loaded", "Check your connection and reload the page.")}</section>`;
    return;
  }
  withData(app, [loadOfficials, loadMeta, () => loadBoundary("counties")], async (records, meta, counties) => {
    SPECIAL = new Map((meta.special_districts || []).map((d) => [d.key, d]));
    const countyNames = counties.features.map((f) => f.properties.name).sort((a, b) => a.localeCompare(b));
    const countyBar = `<div class="panel map-county-bar">
        <label for="map-county" class="strong">County</label>
        <select id="map-county"><option value="">All of Florida</option>${countyNames.map((n) => `<option>${esc(n)}</option>`).join("")}</select>
        <span class="muted small">Pick a county to zoom in, or click anywhere on the map to see who represents that spot.</span>
      </div>`;
    app.innerHTML = `
      <form class="rep-search panel" id="rep-form" role="search" autocomplete="off">
        <label for="rep-address" class="strong">Your address</label>
        <div class="rep-search-row">
          <div class="input-icon combo">${ICON.search}<input id="rep-address" type="text" maxlength="160" role="combobox"
            aria-autocomplete="list" aria-expanded="false" aria-controls="rep-suggest" spellcheck="false"
            placeholder="Start typing, e.g. 111 NW 1st St, Miami">
            <ul id="rep-suggest" class="suggest" role="listbox" aria-label="Suggested addresses" hidden></ul></div>
          <button class="button" type="submit">Find</button>
          <button class="button outline" type="button" id="rep-locate">${ICON.pin}Use my location</button>
        </div>
        <p class="muted small">Nothing you type is stored. <a href="about.html#origin">How addresses are looked up</a></p>
      </form>
      <div class="map-stage" id="map-stage">${explore ? countyBar : ""}
      <div class="rep-layout">
        <section class="panel flush rep-map-card" aria-label="Map of districts">
          <div class="map-toolbar">
            <label class="map-field"><span>Show</span>
              <select id="rep-layer" aria-label="Districts to colour on the map">
                <option value="">No districts (borders only)</option>
                ${LAYER_GROUPS.map(([group, keys]) => `<optgroup label="${esc(group)}">${keys.map((k) => `<option value="${k}">${esc(MAP_LAYERS.find((l) => l.key === k).label)}</option>`).join("")}</optgroup>`).join("")}
              </select></label>
            <details class="borders-menu" id="rep-borders">
              <summary><span>Borders</span> <span class="count" id="rep-border-count" hidden></span></summary>
              <fieldset class="borders-list"><legend class="sr-only">Show district borders</legend>
                ${MAP_LAYERS.filter((l) => BORDER_STYLE[l.key]).map((l) => `<label class="border-option"><input type="checkbox" data-border="${l.key}">
                  <svg class="line-swatch" viewBox="0 0 24 6" aria-hidden="true"><line x1="1" y1="3" x2="23" y2="3" stroke="${BORDER_STYLE[l.key].color}" stroke-width="2.5" ${BORDER_STYLE[l.key].dashArray ? `stroke-dasharray="${BORDER_STYLE[l.key].dashArray}"` : ""}/></svg>
                  <span>${esc(l.label.replace(" (mayors)", ""))}</span></label>`).join("")}
                <p class="muted small borders-note">The coloured layer already shows its own borders.</p>
              </fieldset>
            </details>
            <label class="switch"><input type="checkbox" role="switch" data-streets><span class="switch-track" aria-hidden="true"></span><span>Street map</span></label>
            <button type="button" class="button outline small map-reset" data-reset title="Back to all of Florida">Reset map</button>
          </div>
          <div id="rep-map" class="rep-map"></div>
          <p class="muted small rep-map-note">Boundaries: U.S. Census Bureau and county GIS. <a href="about.html#origin">Sources</a></p>
        </section>
        <section class="panel rep-panel" aria-live="polite" id="rep-panel"></section>
      </div>${explore ? '<section class="panel map-county-panel" id="map-county-panel" aria-live="polite"></section>' : ""}
      </div>`;
    if (explore) app.classList.add("explore");

    const map = L.map("rep-map", { scrollWheelZoom: false, zoomSnap: 0.5 });
    // A plain background (land, county lines, water) keeps the districts readable; streets are optional.
    const streets = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    });
    map.createPane("base").style.zIndex = 250;
    const base = L.geoJSON(counties, {
      pane: "base", interactive: false, attribution: "Boundaries: U.S. Census Bureau, Broward County GIS, Miami-Dade County GIS",
      style: { color: "#c3cad6", weight: 1, fillColor: "#ffffff", fillOpacity: 1 },
    }).addTo(map);
    function setStreets(on) {
      if (on) { streets.addTo(map); base.setStyle({ fillOpacity: 0, opacity: 0.5 }); }
      else { streets.remove(); base.setStyle({ fillOpacity: 1, opacity: 1 }); }
      $("[data-streets]", app).checked = on;
    }
    map.fitBounds(BROWARD_VIEW);

    // Two buttons under the zoom: bring all of Florida back into view, and expand the map to fill the screen with
    // the county picker, layer menu and "Who represents where" kept around it.
    const stage = $("#map-stage", app);
    const fitFlorida = () => map.fitBounds(base.getBounds(), { padding: [10, 10] });
    function setExpanded(on) {
      stage.classList.toggle("expanded", on);
      document.body.classList.toggle("map-expanded", on);
      const button = $(".map-expand", app);
      if (button) {
        button.innerHTML = on ? ICON.collapse : ICON.expand;
        button.title = on ? "Exit full screen (Esc)" : "Expand the map";
        button.setAttribute("aria-label", button.title);
        button.setAttribute("aria-pressed", String(on));
      }
      if (on && stage.requestFullscreen && !document.fullscreenElement) stage.requestFullscreen().catch(() => {});
      if (!on && document.fullscreenElement === stage) document.exitFullscreen().catch(() => {});
      setTimeout(() => map.invalidateSize(), 60);
    }
    document.addEventListener("fullscreenchange", () => {
      if (!document.fullscreenElement && stage.classList.contains("expanded")) setExpanded(false);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && stage.classList.contains("expanded")) setExpanded(false);
    });
    const ViewButtons = L.Control.extend({
      options: { position: "topleft" },
      onAdd() {
        const box = L.DomUtil.create("div", "leaflet-bar map-view-buttons");
        box.innerHTML = `<a href="#" role="button" class="map-florida" title="Focus on Florida" aria-label="Focus on Florida">${ICON.target}</a>
          <a href="#" role="button" class="map-expand" title="Expand the map" aria-label="Expand the map" aria-pressed="false">${ICON.expand}</a>`;
        L.DomEvent.disableClickPropagation(box);
        L.DomEvent.on(box.querySelector(".map-florida"), "click", (event) => { L.DomEvent.preventDefault(event); fitFlorida(); });
        L.DomEvent.on(box.querySelector(".map-expand"), "click", (event) => {
          L.DomEvent.preventDefault(event);
          setExpanded(!stage.classList.contains("expanded"));
        });
        return box;
      },
    });
    new ViewButtons().addTo(map);
    // Once a spot is chosen, zooming (buttons, wheel, double-click, pinch) keeps that spot in the centre.
    const plainZoom = { in: map.zoomIn, out: map.zoomOut };
    map.zoomIn = function (delta = 1, options) {
      return pin ? this.setView(pin.getLatLng(), this.getZoom() + delta * (this.options.zoomDelta || 1), options) : plainZoom.in.call(this, delta, options);
    };
    map.zoomOut = function (delta = 1, options) {
      return pin ? this.setView(pin.getLatLng(), this.getZoom() - delta * (this.options.zoomDelta || 1), options) : plainZoom.out.call(this, delta, options);
    };
    function focusOnPin(on) {
      for (const handler of ["scrollWheelZoom", "doubleClickZoom", "touchZoom"]) map.options[handler] = on ? "center" : handler !== "scrollWheelZoom";
    }
    map.on("focus", () => map.scrollWheelZoom.enable());
    map.on("blur", () => map.scrollWheelZoom.disable());

    const panel = $("#rep-panel");
    const shown = L.layerGroup().addTo(map);
    const yours = L.layerGroup().addTo(map);
    let pin = null;
    let lookupHits = null;
    function showHit(index) {
      yours.clearLayers();
      const hit = lookupHits?.found[index];
      if (hit) L.geoJSON(hit.feature, { style: { color: "#13294b", weight: 3, fill: false }, interactive: false }).addTo(yours);
    }
    let activeLayer = "";
    let restoreLevel = null; // the level chip to re-press after a reload or Back (from ?level=)

    const portrait = (r) =>
      L.divIcon({ className: "rep-marker", html: avatar(r, "sm"), iconSize: [40, 40], iconAnchor: [20, 20] });

    /** A layer's features; city limits are limited to the counties with city officials. */
    /** A layer's features. County layers add a whole-county area for every county without a district map,
     *  so the whole state is covered; the cities layer shows every city the directory lists. */
    async function layerData(spec) {
      const data = await loadBoundary(spec.key);
      const countyShapes = (await loadBoundary("counties")).features;
      if (spec.wholeCounty) {
        // A county's seat map is used only if at least one seat can be matched to someone in the directory;
        // otherwise the whole county is shown with its board.
        const mapped = new Set(data.features.filter((f) => records.some((r) => spec.holder(r, f.properties))).map((f) => f.properties.county));
        const whole = countyShapes.filter((c) => !mapped.has(c.properties.name))
          .map((c) => ({ type: "Feature", geometry: c.geometry, properties: { county: c.properties.name, whole: true, district: null } }));
        return { ...data, features: [...data.features.filter((f) => mapped.has(f.properties.county)), ...whole] };
      }
      if (spec.countyShapes) return { ...data, features: data.features.map((f) => ({ ...f, properties: { ...f.properties, county: f.properties.name } })) };
      if (spec.wholeArea) {
        return { ...data, features: data.features.map((f) => ({ ...f, properties: { ...f.properties, whole: true,
          county: f.properties.counties?.length === 1 ? f.properties.counties[0] : undefined } })) };
      }
      if (spec.key !== "cities") return data;
      const listed = new Set(records.filter((r) => r.municipality).map((r) => r.municipality));
      const countyOf = (f) => { const p = labelPoint(f.geometry); return p && countyShapes.find((c) => pointInGeometry(p[0], p[1], c.geometry))?.properties.name; };
      return { ...data, features: data.features.filter((f) => listed.has(f.properties.name))
        .map((f) => ({ ...f, properties: { ...f.properties, county: countyOf(f), whole: true } })) };
    }

    /** One stand-in "holder" for an area governed by a whole board (no single seat to show). */
    function boardHolder(members, spec, p) {
      if (!members.length) return null;
      const lead = members.find((m) => /^(County )?Mayor$/i.test(m.office_title)) || null;
      if (spec.key === "cities" && lead) return lead;
      const tally = {};
      for (const m of members) if (m.party && m.party !== "Nonpartisan") tally[m.party] = (tally[m.party] || 0) + 1;
      const top = Object.entries(tally).sort((a, b) => b[1] - a[1])[0];
      return { board: true, members, county: p.county, full_name: plural(members.length, spec.noun || "member"),
        party: top && top[1] > members.length / 2 ? top[0] : null,
        names: members.slice(0, 6).map((m) => m.full_name).join(", ") + (members.length > 6 ? ` and ${members.length - 6} more` : "") };
    }

    // Border overlays, independent of the coloured layer.
    const borders = new Map();
    function drawBorderLabels() {
      for (const entry of borders.values()) {
        const visible = entry.count <= 40 || map.getZoom() >= 9; // 120 House labels would bury the statewide view
        if (visible && !map.hasLayer(entry.labels)) entry.labels.addTo(map);
        if (!visible && map.hasLayer(entry.labels)) entry.labels.remove();
      }
    }
    function updateBorderCount() {
      const badge = $("#rep-border-count");
      badge.textContent = String(borders.size);
      badge.hidden = borders.size === 0;
    }
    async function toggleBorder(key) {
      const button = $(`input[data-border="${key}"]`, app);
      if (borders.has(key)) {
        const entry = borders.get(key);
        entry.lines.remove();
        entry.labels.remove();
        borders.delete(key);
        button.checked = false;
        updateBorderCount();
        return;
      }
      const spec = MAP_LAYERS.find((l) => l.key === key);
      const style = BORDER_STYLE[key];
      const data = await layerData(spec);
      const lines = L.geoJSON(data, { style: { color: style.color, weight: 2.5, opacity: 0.9, fill: false, dashArray: style.dashArray }, interactive: false }).addTo(map);
      const labels = L.layerGroup(data.features.map((f) => {
        const at = labelPoint(f.geometry);
        return at ? L.tooltip({ permanent: true, direction: "center", className: "border-label", interactive: false })
          .setLatLng([at[1], at[0]]).setContent(`<span style="color:${style.color}">${esc(style.short(f.properties))}</span>`) : null;
      }).filter(Boolean));
      borders.set(key, { lines, labels, count: data.features.length });
      button.checked = true;
      updateBorderCount();
      drawBorderLabels();
    }
    map.on("zoomend", drawBorderLabels);

    let colorMode = "party";
    let markers = L.layerGroup();
    let current = null; // { spec, group, rows }

    /** Pick a fill per district: party colours, or (nonpartisan offices) map colouring so neighbours differ. */
    const oneParty = (holders) => new Set(holders.map((h) => h?.party || "")).size <= 1;
    function districtColors(features, holders, partisan) {
      if (partisan && colorMode === "party" && !oneParty(holders)) return features.map((f, i) => partyColor(holders[i]?.party, !holders[i]));
      const boxes = features.map((f) => L.geoJSON(f).getBounds());
      const chosen = [];
      features.forEach((f, i) => {
        const taken = new Set(chosen.filter((c, j) => boxes[j].intersects(boxes[i])).map((c) => c));
        // Least-used colour that no overlapping neighbour has, so small layers get a different colour per district.
        const uses = (c) => chosen.filter((x) => x === c).length;
        const free = DISTRICT_COLORS.filter((c) => !taken.has(c));
        chosen[i] = (free.length ? free : DISTRICT_COLORS).reduce((best, c) => (uses(c) < uses(best) ? c : best));
      });
      return chosen;
    }

    // Portraits never overlap: at each zoom, show those that fit (in list order) and hide the rest; zooming in reveals more.
    let openBoard = null; // the board whose members are fanned out (see boardIcon)
    function drawMarkers() {
      if (!current) return;
      if (!map.hasLayer(markers)) markers.addTo(map);
      const placed = [];
      const size = 44;
      // An unfolded board always stays visible; the rest give way to it.
      const layers = markers.getLayers().sort((a, b) => (b === openBoard?.marker) - (a === openBoard?.marker));
      for (const marker of layers) {
        const at = map.latLngToContainerPoint(marker.getLatLng()).add([marker.options.shiftX || 0, 0]);
        const inView = at.x > -size && at.y > -size && at.x < map.getSize().x + size && at.y < map.getSize().y + size;
        at.w = marker.options.hitSize || size; // an unfolded board needs its whole ring clear
        const clear = inView && placed.every((p) => Math.abs(p.x - at.x) >= (p.w + at.w) / 2 || Math.abs(p.y - at.y) >= (p.w + at.w) / 2);
        if (clear) placed.push(at);
        const el = marker.getElement();
        if (el) el.style.display = clear ? "" : "none";
      }
    }
    map.on("moveend", drawMarkers);

    function legendPanel() {
      const { spec, rows } = current;
      setParam("view", "list");
      const single = oneParty(rows.map((r) => r.holder));
      const partisan = spec.partisan && colorMode === "party" && !single;
      const counts = {};
      for (const row of rows) {
        const key = row.holder ? partyLabel(row.holder.party) : "Vacant or not listed";
        counts[key] = (counts[key] || 0) + 1;
      }
      const legend = partisan
        ? `<ul class="legend-row" aria-label="Party colours">${Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([label, n]) =>
            `<li><span class="swatch-dot" style="background:${partyColor(label === "Vacant or not listed" ? null : label, label === "Vacant or not listed")}"></span>${esc(label)} <span class="muted tabular">${n}</span></li>`).join("")}</ul>`
        : spec.key === "special" ? `<p class="muted small">Drainage, water control, improvement and community development districts.</p>`
        : spec.partisan && single && rows[0]?.holder?.party
          ? `<p class="muted small">Every seat is held by ${esc({ Democratic: "a Democrat", Republican: "a Republican" }[rows[0].holder.party] || "the same party")}.</p>` : "";
      panel.innerHTML = `
        ${lastLookup ? `<button type="button" class="back-link" data-back-to-results>${ICON.back}Back to your representatives at ${esc(lastLookup.label || "the chosen spot")}</button>` : ""}
        <div class="panel-top"><div><h2>Who represents where</h2>
          <p class="muted small">${esc(spec.label)} · ${plural(rows.length, "district")}</p></div></div>
        <div class="layer-tools">
          ${spec.partisan ? `<div class="chips" role="group" aria-label="Colour districts by">
            <button type="button" class="chip" data-color="party" aria-pressed="${colorMode === "party"}">By party</button>
            <button type="button" class="chip" data-color="district" aria-pressed="${colorMode === "district"}">By district</button></div>` : ""}
          <div class="chips" role="group" aria-label="Zoom the map">
            <button type="button" class="chip" data-zoom="broward">Broward</button>
            <button type="button" class="chip" data-zoom="miami-dade">Miami-Dade</button>
            <button type="button" class="chip" data-zoom="florida">All of Florida</button></div>
        </div>
        ${legend}
        ${rows.length > 12 ? `<div class="input-icon gap-top">${ICON.search}<input type="search" class="district-filter" aria-label="Filter districts" placeholder="Filter by name, district or party"></div>` : ""}
        <ul class="district-list">${rows.map((row, i) => `<li data-row="${i}">
          <button type="button" class="district-row" data-focus="${i}">
            <span class="swatch-bar" style="background:${row.color}"></span>
            ${row.info ? "" : row.holder?.board ? `<span class="avatar-stack" aria-hidden="true">${row.holder.members.slice(0, 3).map((m) => avatar(m, "xs")).join("")}</span>`
              : row.holder ? avatar(row.holder, "sm") : '<span class="avatar sm blank" aria-hidden="true">—</span>'}
            <span><span class="strong">${esc(row.info ? row.info.name : row.holder?.board ? row.title : row.holder ? row.holder.full_name : "Not in the directory yet")}</span>
              <span class="muted small">${row.info ? `${esc(row.info.type)} · ${esc(row.info.status)}${row.info.note ? " · name not confirmed" : ""}`
                : row.holder?.board ? `${esc(row.holder.full_name)}${row.holder.party ? ` · majority ${esc(partyLabel(row.holder.party))}` : ""}`
                : `${esc(row.title)}${row.holder?.party ? ` · ${esc(partyLabel(row.holder.party))}` : ""}`}</span></span>
          </button>
          ${row.holder?.board ? (row.holder.county ? `<a class="small" href="county.html?name=${encodeURIComponent(row.holder.county)}">County</a>` : "")
            : row.holder ? `<a class="small" href="${profileHref(row.holder)}">Profile</a>` : safeUrl(row.info?.website) ? `<a class="small" href="${esc(row.info.website)}" target="_blank" rel="noopener noreferrer">Website</a>` : ""}</li>`).join("")}</ul>
`;
    }

    /** Open the map on one official: their area outlined and framed, their row selected in the list. */
    const focusOutline = L.layerGroup().addTo(map);
    function focusOn(id) {
      const r = records.find((x) => x.id === id);
      if (!r || !current) return;
      const area = serviceArea(r);
      const { rows } = current;
      const has = (row) => row.holder && (row.holder.id === id || (row.holder.members || []).some((m) => m.id === id));
      let i = rows.findIndex(has);
      if (i < 0 && area) i = rows.findIndex((row) => { try { return area.pick(row.feature.properties); } catch { return false; } });
      if (i < 0 && area?.fallback) i = rows.findIndex((row) => { try { return area.fallback.pick(row.feature.properties); } catch { return false; } });
      if (i < 0 && (r.county || r.municipality)) i = rows.findIndex((row) => row.feature.properties.county === r.county || row.feature.properties.name === r.municipality);
      if (i < 0) return;
      const row = rows[i];
      focusOutline.clearLayers();
      L.geoJSON(row.feature, { interactive: false, style: { color: "#b3262e", weight: 4, fill: false } }).addTo(focusOutline);
      highlight(i, true);
      map.invalidateSize();
      map.stop();  // the layer's own "fit everything" zoom may still be animating; ours must win
      map.fitBounds(row.layer.getBounds(), { padding: [30, 30], maxZoom: 15, animate: false });
      const item = panel.querySelector(`[data-row="${i}"]`);
      if (item) {
        item.classList.add("is-focus");
        // Scroll only the list to their row; keep the page itself on the map.
        const list = item.closest(".district-list");
        if (list && list.scrollHeight > list.clientHeight) list.scrollTop = item.offsetTop - list.offsetTop - list.clientHeight / 2;
      }
      $(".rep-layout")?.scrollIntoView({ block: "start" });
      const at = labelPoint(row.feature.geometry);
      if (at) {
        L.popup({ maxHeight: 260 }).setLatLng([at[1], at[0]])
          .setContent(`<strong>${esc(r.full_name)}</strong><br>${esc(r.office_title)}<br><span class="muted">${esc(row.title)}</span><br><a href="${profileHref(r)}">Back to their profile</a>`)
          .openOn(map);
      }
    }

    function highlight(index, on) {
      const row = current?.rows[index];
      if (!row) return;
      row.layer.setStyle(on ? { weight: 3, color: "#13294b", fillOpacity: 0.55 } : { weight: 1.5, color: "#ffffff", fillOpacity: 0.38 });
      if (on) row.layer.bringToFront();
    }

    /* A board (a whole-county commission, a city council...) sits on the map as one small count.
       Clicking it fans the members' portraits out in a ring around it and outlines the area it covers;
       clicking it again, another board, or the map folds it back. */
    const boardOutline = L.layerGroup().addTo(map);
    const FAN_MAX = 12;
    function boardIcon(row, open) {
      const { members } = row.holder;
      const count = `<span class="board-marker${open ? " is-open" : ""}" title="${open ? "Close" : `Show the ${members.length} members`}">${members.length}</span>`;
      if (!open) return L.divIcon({ className: "rep-marker", html: count, iconSize: [34, 34], iconAnchor: [17, 17] });
      const faces = members.slice(0, members.length > FAN_MAX ? FAN_MAX - 1 : FAN_MAX);
      const extra = members.length - faces.length;
      const n = faces.length + (extra ? 1 : 0);
      const radius = Math.max(46, Math.ceil((n * 44) / (2 * Math.PI)));
      const box = radius * 2 + 44;
      const spot = (k) => {
        const angle = -Math.PI / 2 + (k * 2 * Math.PI) / n;
        return `left:${Math.round(box / 2 + radius * Math.cos(angle) - 20)}px;top:${Math.round(box / 2 + radius * Math.sin(angle) - 20)}px`;
      };
      const ring = faces.map((m, k) => `<a class="fan-face" style="${spot(k)};--d:${k * 25}ms" href="${profileHref(m)}" title="${esc(`${m.full_name}, ${m.office_title}`)}">${avatar(m, "sm")}<span class="fan-name">${esc(m.last_name || m.full_name)}</span></a>`).join("")
        + (extra ? `<a class="fan-face" style="${spot(faces.length)};--d:${faces.length * 25}ms" href="county.html?name=${encodeURIComponent(row.holder.county || "")}" title="See all ${members.length}"><span class="avatar sm more">+${extra}</span></a>` : "");
      return L.divIcon({ className: "rep-marker board-open", html: `<span class="board-fan" style="width:${box}px;height:${box}px">${ring}${count}</span>`,
        iconSize: [box, box], iconAnchor: [box / 2, box / 2] });
    }
    function closeBoard() {
      if (!openBoard) return;
      const { marker, row } = openBoard;
      openBoard = null;
      boardOutline.clearLayers();
      delete marker.options.hitSize;
      marker.setIcon(boardIcon(row, false)).setZIndexOffset(0);
      drawMarkers();
    }
    function toggleBoard(marker, row) {
      const wasOpen = openBoard?.marker === marker;
      closeBoard();
      if (wasOpen) return;
      openBoard = { marker, row };
      L.geoJSON(row.feature, { interactive: false, style: { color: "#13294b", weight: 3, fill: false } }).addTo(boardOutline);
      const icon = boardIcon(row, true);
      marker.options.hitSize = icon.options.iconSize[0] - 20;
      marker.setIcon(icon).setZIndexOffset(1000);
      drawMarkers();
    }
    map.on("click", closeBoard);

    async function showLayer(key, { keepView = false, select = false } = {}) {
      activeLayer = select || keepView ? key : key === activeLayer ? "" : key;
      $("#rep-layer").value = activeLayer;
      setParam("layer", activeLayer);
      focusOutline.clearLayers();
      // The coloured layer already draws its own borders; don't stack a second copy on it.
      if (borders.has(activeLayer)) await toggleBorder(activeLayer);
      for (const box of app.querySelectorAll("input[data-border]")) box.disabled = box.dataset.border === activeLayer;
      shown.clearLayers();
      openBoard = null;
      boardOutline.clearLayers();
      markers.clearLayers();
      current = null;
      if (!activeLayer) { intro(); return; }
      const spec = MAP_LAYERS.find((l) => l.key === activeLayer);
      const data = await layerData(spec);
      // The looked-up county's districts come first in the list, then everything else alphabetically.
      const home = (f) => (lastLookup?.county && f.properties.county === lastLookup.county ? 0 : 1);
      const features = [...data.features].sort((a, b) => home(a) - home(b)
        || spec.name(a.properties).localeCompare(spec.name(b.properties), "en", { numeric: true }));
      const holders = features.map((f) => (f.properties.whole && spec.member
        ? boardHolder(records.filter((r) => spec.member(r, f.properties)), spec, f.properties)
        : records.find((r) => spec.holder(r, f.properties)) || null));
      const colors = districtColors(features, holders, spec.partisan);
      const rows = features.map((f, i) => ({ feature: f, holder: holders[i], color: colors[i], title: spec.name(f.properties), info: spec.info?.(f.properties) }));
      rows.forEach((row, i) => {
        row.layer = L.geoJSON(row.feature, {
          style: { color: "#ffffff", weight: 1.5, fillColor: row.color, fillOpacity: 0.38, dashArray: row.holder ? null : "4 4" },
        }).addTo(shown);
        const who = row.info ? `${esc(row.info.type)} · ${esc(row.info.status)}`
          : row.holder?.board ? `${esc(row.holder.names)}${row.holder.party ? `<br><span class="muted">Majority ${esc(partyLabel(row.holder.party))}</span>` : ""}`
          : row.holder ? `<strong>${esc(row.holder.full_name)}</strong>${row.holder.party ? ` (${esc(partyLabel(row.holder.party))})` : ""}${row.holder.verification_status === "unconfirmed" ? `<br><span class="muted">From Wikipedia, not confirmed</span>` : ""}` : "Not in the directory yet";
        row.layer.bindTooltip(`${esc(row.title)}<br>${who}`, { sticky: true });
        row.layer.on("mouseover", () => highlight(i, true));
        row.layer.on("mouseout", () => highlight(i, false));
        const at = labelPoint(row.feature.geometry);
        if (row.holder?.board && at && spec.faces && row.holder.members.length <= 8) {
          // A small group: each person's portrait in a row at the area's centre.
          const n = row.holder.members.length;
          row.holder.members.forEach((m, k) => {
            const icon = portrait(m);
            const shift = (k - (n - 1) / 2) * 46;
            const anchor = icon.options.iconAnchor || [20, 20];
            L.marker([at[1], at[0]], { icon: L.divIcon({ ...icon.options, iconAnchor: [anchor[0] - shift, anchor[1]] }),
              title: `${m.full_name}, ${m.office_title}`, keyboard: true, shiftX: shift })
              .bindPopup(`<strong>${esc(m.full_name)}</strong><br>${esc(m.office_title)}<br><a href="${profileHref(m)}">View profile</a>`)
              .addTo(markers);
          });
        } else if (row.holder?.board && at) {
          const marker = L.marker([at[1], at[0]], { icon: boardIcon(row, false), title: `${row.title}: ${row.holder.names}`, keyboard: true });
          marker.on("click", (event) => {
            // A portrait is a link to that person's profile: let it navigate instead of folding the ring.
            if (event.originalEvent?.target?.closest?.(".fan-face")) return;
            toggleBoard(marker, row);
          });
          marker.addTo(markers);
        } else if (row.holder && at) {
          L.marker([at[1], at[0]], { icon: portrait(row.holder), title: `${row.holder.full_name}, ${row.title}`, keyboard: true })
            .bindPopup(`<strong>${esc(row.holder.full_name)}</strong><br>${esc(row.holder.office_title)}<br><span class="muted">${esc(row.title)}</span><br><a href="${profileHref(row.holder)}">View profile</a>`)
            .addTo(markers);
        }
      });
      current = { spec, rows };
      // Choosing a layer puts it in focus: the panel lists its districts and the map frames them,
      // even after an address lookup (the panel offers a way back to those results).
      if (!pin || select) {
        legendPanel();
        if (!keepView) {
          // After an address lookup, frame the layer's districts in that county; otherwise the whole layer.
          const mine = lastLookup?.county ? rows.filter((r) => r.feature.properties.county === lastLookup.county) : [];
          const frame = mine.length ? mine : rows;
          map.invalidateSize();
          map.fitBounds(L.featureGroup(frame.map((r) => r.layer)).getBounds(), { padding: [10, 10] });
        }
      }
      drawMarkers();
    }

    panel.addEventListener("click", (event) => {
      const color = event.target.closest("[data-color]");
      if (color && current) { colorMode = color.dataset.color; showLayer(current.spec.key, { keepView: true }); return; }
      const zoom = event.target.closest("[data-zoom]");
      if (zoom) { map.fitBounds(VIEWS[zoom.dataset.zoom] || FLORIDA_VIEW); return; }
      const focus = event.target.closest("[data-focus]");
      if (focus && current) {
        const row = current.rows[Number(focus.dataset.focus)];
        map.fitBounds(row.layer.getBounds(), { padding: [20, 20], maxZoom: 14 });
        row.layer.openTooltip(row.layer.getBounds().getCenter());
      }
    });
    panel.addEventListener("mouseover", (event) => { const r = event.target.closest("[data-focus]"); if (r) highlight(Number(r.dataset.focus), true); });
    const hitTag = (event) => event.target.closest?.("[data-hit]");
    panel.addEventListener("mouseover", (event) => { const t = hitTag(event); if (t) showHit(Number(t.dataset.hit)); });
    panel.addEventListener("focusin", (event) => { const t = hitTag(event); if (t) showHit(Number(t.dataset.hit)); });
    panel.addEventListener("mouseout", (event) => { if (hitTag(event) && lookupHits) showHit(lookupHits.current); });
    panel.addEventListener("click", (event) => {
      const t = hitTag(event);
      if (!t || !lookupHits) return;
      lookupHits.current = Number(t.dataset.hit);
      for (const tag of panel.querySelectorAll("[data-hit]")) tag.setAttribute("aria-pressed", String(tag === t));
      showHit(lookupHits.current);
      map.fitBounds(L.geoJSON(lookupHits.found[lookupHits.current].feature).getBounds().pad(0.15), { maxZoom: 15 });
    });
    panel.addEventListener("mouseout", (event) => { const r = event.target.closest("[data-focus]"); if (r) highlight(Number(r.dataset.focus), false); });
    panel.addEventListener("input", (event) => {
      if (!event.target.matches(".district-filter") || !current) return;
      const q = fold(event.target.value.trim());
      current.rows.forEach((row, i) => {
        const text = fold([row.title, row.holder?.full_name, row.holder?.names, row.holder && partyLabel(row.holder.party)].join(" "));
        $(`[data-row="${i}"]`, panel).hidden = Boolean(q) && !text.includes(q);
      });
    });

    function specialSummary(place) {
      const here = SPECIAL.get(place.special);
      const others = [...SPECIAL.values()].filter((d) => d.area !== "mapped" && (!d.county || d.county === place.county));
      const item = (d, lead) => `<li><span class="strong">${esc(d.name)}</span> <span class="muted small">${esc(d.type)}${d.area_note ? ` · ${esc(d.area_note)}` : ""}</span>
        ${lead ? `<br><span class="small">${esc(d.board || "")}</span>` : ""}
        ${d.note ? `<br><span class="muted small">${esc(d.note)}</span>` : ""}
        <span class="small">${[d.phone ? `<a href="${telHref(d.phone)}">${esc(d.phone)}</a>` : "", safeUrl(d.website) ? `<a href="${esc(d.website)}" target="_blank" rel="noopener noreferrer">Website</a>` : "",
          ...(d.sources || []).slice(0, 1).map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">Source</a>`)].filter(Boolean).join(" · ")}</span></li>`;
      return `<section class="special-box fine"><h3 class="group">Special districts</h3>
        <p class="muted small">${here ? "The special district mapped at this spot:" : "This spot isn't inside a mapped special district."}</p>
        ${here ? `<ul class="plain special-list">${item(here, true)}</ul>` : ""}
        <p class="muted small gap-top">Countywide and regional districts:</p>
        <ul class="plain special-list">${others.map((d) => item(d, false)).join("")}</ul></section>`;
    }

    function intro() {
      panel.innerHTML = `
        <h2>Find who represents you</h2>
        <p class="muted">Search an address, use your location, or click anywhere on the map.</p>`;
    }

    let lastLookup = null;
    async function lookup(lat, lon, label) {
      setParam("focus", null);
      lastLookup = { lat, lon, label, county: null };
      if (pin) pin.remove();
      pin = L.marker([lat, lon], { title: label || "Selected location" }).addTo(map);
      focusOnPin(true);
      panel.innerHTML = loading("Finding your districts");
      const county = featureAt(counties, lon, lat)?.properties.name;
      lastLookup.county = county || null;
      if (!county) {
        panel.innerHTML = empty("That spot is outside Florida", "Choose a place inside Florida, or check the address.");
        return;
      }
      const [cities, congress, senate, house] = await Promise.all(["cities", "congress", "senate", "house"].map(loadBoundary));
      const place = {
        county,
        municipality: featureAt(cities, lon, lat)?.properties.name || null,
        congress: featureAt(congress, lon, lat)?.properties.district,
        senate: featureAt(senate, lon, lat)?.properties.district,
        house: featureAt(house, lon, lat)?.properties.district,
      };
      const hits = [
        { label: "U.S. House", feature: featureAt(congress, lon, lat) },
        { label: "Florida Senate", feature: featureAt(senate, lon, lat) },
        { label: "Florida House", feature: featureAt(house, lon, lat) },
      ];
      const local = LOCAL_COUNTIES.includes(county);
      // County seat maps exist for some counties beyond South Florida; a seat counts only if the directory knows its holder.
      const seatKnown = (key, feature) => feature && records.some((r) => MAP_LAYERS.find((l) => l.key === key).holder(r, feature.properties));
      const countyLayers = (await Promise.all(["commission", "school"].map(loadBoundary))).map((l) => l.features.filter((f) => f.properties.county === county));
      if (local || countyLayers.some((fs) => fs.length)) {
        const mine = (layer) => ({ ...layer, features: layer.features.filter((f) => f.properties.county === county) });
        const [commission, school, cityDistricts] = (await Promise.all(["commission", "school", "cityDistricts"].map(loadBoundary))).map(mine);
        const own = cityDistricts.features.filter((f) => f.properties.municipality === place.municipality);
        const cityDistrict = own.find((f) => pointInGeometry(lon, lat, f.geometry));
        const commissionHere = featureAt(commission, lon, lat);
        Object.assign(place, {
          commission: seatKnown("commission", commissionHere) ? commissionHere.properties.district : null,
          school: featureAt(school, lon, lat)?.properties.district,
          schoolDistricts: school.features.map((f) => f.properties.district),
          cityDistricts: own.map((f) => f.properties.district),
          cityDistrict: cityDistrict?.properties.district,
        });
        hits.push({ label: "County Commission", feature: featureAt(commission, lon, lat) }, { label: "School Board", feature: featureAt(school, lon, lat) });
        if (cityDistrict) hits.push({ label: `${place.municipality} Commission`, feature: cityDistrict });
      }

      // Special districts: mapped ones anywhere in South Florida, plus the county's countywide and regional ones.
      const specialHere = featureAt(await loadBoundary("special"), lon, lat);
      place.special = specialHere?.properties.key || null;
      place.countywideSpecial = [...SPECIAL.values()].filter((d) => d.area !== "mapped" && (!d.county || d.county === county)).map((d) => d.key);
      const hasSpecial = Boolean(place.special) || place.countywideSpecial.length > 0;
      if (specialHere) hits.splice(hits.length >= 5 ? 5 : 3, 0, { label: SPECIAL.get(place.special)?.name || place.special, feature: { ...specialHere, properties: { ...specialHere.properties, district: "" } } });

      // One outline at a time: the most local district, or whichever label the visitor points at.
      const found = hits.filter((h) => h.feature);
      lookupHits = { found, current: found.length - 1 };
      showHit(lookupHits.current);
      const { groups, judges } = representativesFor(records, place, meta.vacancies || []);
      // Results are grouped the way ballots and civic tools group them: by level of government, most local last.
      const tabs = [
        ...groups.map((g) => ({ key: g.level, label: LEVEL_LABELS[g.level], count: g.count })),
        ...(hasSpecial ? [{ key: "special", label: "Special districts", count: null }] : []),
        ...(judges.length ? [{ key: "courts", label: "Courts", count: judges.length }] : []),
      ];
      const total = groups.reduce((n, g) => n + g.count, 0);
      const tags = [
        `<li><span class="badge">${esc(county)} County</span></li>`,
        place.municipality ? `<li><span class="badge">${esc(place.municipality)}</span></li>` : `<li><span class="badge outline">Unincorporated</span></li>`,
        ...found.map((h, i) => `<li><button type="button" class="badge outline hit-tag" data-hit="${i}" aria-pressed="${i === lookupHits.current}"
          title="Show this district on the map">${esc(h.label)} ${esc(districtLabel(h.feature.properties.district))}</button></li>`),
      ].join("");
      const body = groups
        .map((g) => `<section class="roster-level" data-level="${g.level}"><h3 class="group">${esc(LEVEL_LABELS[g.level])} <span class="count">${formatNumber(g.count)}</span></h3>
          ${g.sections.map((s) => `<div class="roster-section"><h4>${esc(s.name)}</h4><ul class="people">${s.items.map((r) => personCard(r, { contact: true })).join("")}</ul></div>`).join("")}</section>`)
        .join("");
      const covered = !place.municipality || records.some((r) => r.municipality === place.municipality);
      const partial = local && !covered
        ? `<p class="notice small">${esc(place.municipality)}'s council isn't in the directory yet.</p>` : "";
      panel.innerHTML = `
        <div class="panel-top rep-results-top">${activeLayer ? `<button type="button" class="close-x" data-close-results
            aria-label="Close and go back to the ${esc(MAP_LAYERS.find((l) => l.key === activeLayer)?.label || "layer")} list" title="Back to the layer list">×</button>` : ""}<div><h2>Your representatives</h2>
          <p class="muted small">${esc(label || `${lat.toFixed(5)}, ${lon.toFixed(5)}`)} · ${plural(total, "official")}</p></div>
          <div class="rep-actions">
            <button type="button" class="button outline small-button" data-copy-link>Copy link</button>
            <a class="details" href="county.html?name=${encodeURIComponent(county)}">${esc(county)} County page${ICON.arrow}</a></div></div>
        <ul class="tag-list">${tags}</ul>
        <div class="chips rep-filter" role="group" aria-label="Show officials by level">
          <button type="button" class="chip" data-level-filter="" aria-pressed="true">All</button>
          ${tabs.map((t) => `<button type="button" class="chip" data-level-filter="${t.key}" aria-pressed="false">${esc(t.label)}${t.count != null ? ` <span class="count">${formatNumber(t.count)}</span>` : ""}</button>`).join("")}
        </div>
        ${partial}
        ${missingBox(records, meta, county)}
        <div class="roster">${body || empty("No officials found for this spot")}</div>
        ${hasSpecial ? `<div data-level="special">${specialSummary(place)}</div>` : ""}
        ${judges.length ? `<details class="roster-section fine" data-level="courts"><summary><h4>Courts <span class="count">${formatNumber(judges.length)}</span></h4></summary>
          ${groupRoster(judges).map((g) => g.sections.map((s) => `<h4 class="gap-top">${esc(s.name)} <span class="count">${formatNumber(s.items.length)}</span></h4>
            ${s.items.length > LONG_SECTION ? `<p class="small"><a href="county.html?name=${encodeURIComponent(county)}&section=${encodeURIComponent(s.name)}">See all ${formatNumber(s.items.length)} on the ${esc(county)} County page</a></p>`
              : `<ul class="people">${s.items.map((r) => personCard(r, { contact: true })).join("")}</ul>`}`).join("")).join("")}
        </details>` : ""}`;
      setParam("view", null);
      applyLevel(restoreLevel ?? LAYER_LEVEL[activeLayer] ?? "");
      restoreLevel = null;
      if (!activeLayer) {
        const local = found.at(-1);
        // Zoom to fit the most local district, centred on the chosen spot.
        const bounds = (local ? L.geoJSON(local.feature).getBounds() : L.latLngBounds([[lat, lon], [lat, lon]])).pad(0.2);
        map.setView([lat, lon], Math.min(map.getBoundsZoom(bounds), 15));
      }
      const next = params();
      next.set("lat", lat.toFixed(5));
      next.set("lon", lon.toFixed(5));
      window.history.replaceState(null, "", `${window.location.pathname}?${next}`);
    }

    // Address box: a combobox (WAI-ARIA pattern) with suggestions as you type.
    const input = $("#rep-address");
    const list = $("#rep-suggest");
    let suggestions = [];
    let active = -1;
    let pending = null;
    let timer = null;
    const closeList = () => { list.hidden = true; input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); active = -1; };
    const renderList = () => {
      if (!suggestions.length) { closeList(); return; }
      list.innerHTML = suggestions.map((s, i) => `<li role="option" id="rep-suggest-${i}" data-suggest="${i}" aria-selected="${i === active}">${ICON.pin}<span>${esc(s.text.replace(/, USA$/, ""))}</span></li>`).join("");
      list.hidden = false;
      input.setAttribute("aria-expanded", "true");
      if (active >= 0) input.setAttribute("aria-activedescendant", `rep-suggest-${active}`);
      else input.removeAttribute("aria-activedescendant");
    };
    async function go(text, magicKey) {
      closeList();
      if (!text) return;
      panel.innerHTML = loading("Looking up the address");
      try {
        const place = await findAddress(text, magicKey);
        if (!place) {
          panel.innerHTML = empty("That address wasn't found", "Check the spelling and include the city, or click your home on the map.");
          return;
        }
        input.value = place.label.replace(/, USA$/, "");
        lookup(place.y, place.x, input.value);
      } catch (error) {
        panel.innerHTML = empty("The address could not be looked up", esc(error.message));
      }
    }
    input.addEventListener("input", () => {
      clearTimeout(timer);
      const text = input.value.trim();
      if (text.length < 3) { suggestions = []; closeList(); return; }
      timer = setTimeout(async () => {
        pending?.abort();
        pending = new AbortController();
        try {
          suggestions = await suggestAddresses(text, pending.signal);
          active = -1;
          renderList();
        } catch { /* typing again aborts the previous request */ }
      }, 200);
    });
    input.addEventListener("keydown", (event) => {
      if (list.hidden) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        // Down from the last option (or up from the first) returns to what was typed, as native comboboxes do.
        if (event.key === "ArrowDown") active = active + 1 >= suggestions.length ? -1 : active + 1;
        else active = active - 1 < -1 ? suggestions.length - 1 : active - 1;
        renderList();
      } else if (event.key === "Escape") {
        closeList();
      } else if (event.key === "Enter" && active >= 0) {
        event.preventDefault();
        go(suggestions[active].text, suggestions[active].magicKey);
      }
    });
    input.addEventListener("blur", () => setTimeout(closeList, 150));
    list.addEventListener("mousedown", (event) => {
      const option = event.target.closest("[data-suggest]");
      if (!option) return;
      event.preventDefault();
      const s = suggestions[Number(option.dataset.suggest)];
      go(s.text, s.magicKey);
    });
    $("#rep-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const first = suggestions[0];
      const text = input.value.trim();
      go(text, first && first.text.toLowerCase().startsWith(text.toLowerCase().slice(0, 6)) ? first.magicKey : undefined);
    });
    $("#rep-locate").addEventListener("click", () => {
      if (!navigator.geolocation) {
        panel.innerHTML = empty("Your browser can't share its location", "Search an address or click the map instead.");
        return;
      }
      panel.innerHTML = loading("Finding your location");
      navigator.geolocation.getCurrentPosition(
        (position) => lookup(position.coords.latitude, position.coords.longitude, "Your current location"),
        () => { panel.innerHTML = empty("Your location wasn't shared", "Search an address or click the map instead."); },
        { enableHighAccuracy: false, timeout: 15000 },
      );
    });
    /** Press one level chip and show only that level's officials ("" = all). Falls back to All if absent. */
    function applyLevel(level) {
      const chips = [...panel.querySelectorAll("[data-level-filter]")];
      if (!chips.length) return;
      const pick = chips.find((c) => c.dataset.levelFilter === level) || chips[0];
      level = pick.dataset.levelFilter;
      setParam("level", level);
      for (const chip of chips) chip.setAttribute("aria-pressed", String(chip === pick));
      for (const block of panel.querySelectorAll("[data-level]")) block.hidden = Boolean(level) && block.dataset.level !== level;
      const courts = panel.querySelector('details[data-level="courts"]');
      if (courts && level === "courts") courts.open = true;
    }

    /** With a layer chosen, a map click keeps that layer's list in the panel: the spot's holder for the layer opens
     *  on the map, the spot becomes the "Back to your representatives at…" target, and the URL points at it. */
    function pickSpot(lat, lon) {
      const label = "Point chosen on the map";
      setParam("focus", null);
      if (pin) pin.remove();
      pin = L.marker([lat, lon], { title: label }).addTo(map);
      focusOnPin(true);
      lastLookup = { lat, lon, label, county: featureAt(counties, lon, lat)?.properties.name || null };
      const next = params();
      next.set("lat", lat.toFixed(5));
      next.set("lon", lon.toFixed(5));
      window.history.replaceState(null, "", `${window.location.pathname}?${next}`);
      const hits = current.rows.map((row, i) => ({ row, i })).filter(({ row }) => pointInGeometry(lon, lat, row.feature.geometry));
      legendPanel(); // refreshes the back link to this spot
      current.rows.forEach((_, i) => highlight(i, false));
      const people = (row) => row.info ? `${esc(row.info.type)} · ${esc(row.info.status)}`
        : row.holder?.board ? `${row.holder.members.slice(0, 12).map((m) => `<a href="${profileHref(m)}">${esc(m.full_name)}</a>${
          new Set(row.holder.members.map((x) => x.office_title)).size > 1 ? ` <span class="muted">· ${esc(m.office_title)}</span>` : ""}`).join("<br>")}${
          row.holder.members.length > 12 ? `<br><span class="muted">and ${row.holder.members.length - 12} more</span>` : ""}`
        : row.holder ? `<a href="${profileHref(row.holder)}">${esc(row.holder.full_name)}</a><br><span class="muted">${esc(row.holder.office_title)}</span>`
        : `<span class="muted">Not in the directory yet</span>`;
      const body = hits.length ? hits.map(({ row }) => `<strong>${esc(row.title)}</strong><br>${people(row)}`).join("<hr>")
        : `<span class="muted">No ${esc(current.spec.label)} area here.</span>`;
      L.popup({ maxHeight: 280 }).setLatLng([lat, lon])
        .setContent(`${body}<br><button type="button" class="link-button" data-back-to-results>Everyone who represents this spot</button>`)
        .openOn(map);
      for (const { i } of hits) {
        highlight(i, true);
        panel.querySelector(`[data-row="${i}"]`)?.scrollIntoView({ block: "nearest" });
      }
    }

    map.on("popupopen", (event) => {
      event.popup.getElement()?.querySelector("[data-back-to-results]")?.addEventListener("click", () => {
        map.closePopup();
        if (lastLookup) lookup(lastLookup.lat, lastLookup.lon, lastLookup.label);
      });
    });
    map.on("click", (event) => {
      if (activeLayer && current) pickSpot(event.latlng.lat, event.latlng.lng);
      else lookup(event.latlng.lat, event.latlng.lng, "Point chosen on the map");
    });
    // Esc closes a spot's details and returns to the chosen layer's list.
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && current && panel.querySelector("[data-close-results]")) legendPanel();
    });
    $("#rep-layer").addEventListener("change", (event) => {
      setParam("focus", null);  // the visitor has moved on from the official they arrived with
      showLayer(event.target.value, { select: true }).catch((error) => { panel.innerHTML = empty("That layer could not be loaded", esc(error.message)); });
    });
    app.addEventListener("change", (event) => {
      if (event.target.matches("[data-streets]")) setStreets(event.target.checked);
      if (event.target.matches("input[data-border]")) {
        toggleBorder(event.target.dataset.border).catch((error) => { panel.innerHTML = empty("Those borders could not be loaded", esc(error.message)); });
      }
    });
    // Close the borders menu when clicking elsewhere, as native menus do.
    document.addEventListener("click", (event) => {
      const menu = $("#rep-borders");
      if (menu?.open && !menu.contains(event.target)) menu.open = false;
    });
    app.addEventListener("click", (event) => {
      const filter = event.target.closest("[data-level-filter]");
      if (filter) {
        const level = filter.dataset.levelFilter;
        applyLevel(level);
        // The map follows the chip: County shows the commission districts, State the Florida House, and so on.
        const layer = LEVEL_LAYER[level];
        if (layer !== undefined && LAYER_LEVEL[activeLayer] !== level) {
          showLayer(layer, { keepView: true }).catch(() => {});
        }
      }
      if (event.target.closest("[data-close-results]") && current) {
        legendPanel();
        return;
      }
      if (event.target.closest("[data-back-to-results]") && lastLookup) {
        lookup(lastLookup.lat, lastLookup.lon, lastLookup.label);
        return;
      }
      const copy = event.target.closest("[data-copy-link]");
      if (copy) {
        navigator.clipboard?.writeText(window.location.href).then(() => { copy.textContent = "Link copied"; setTimeout(() => { copy.textContent = "Copy link"; }, 2000); },
          () => { copy.textContent = "Copy the address bar"; });
      }
    });

    // Map page: frame a county and list who runs it, with what's known about their votes and their districts.
    function showCounty(name, { fit = true } = {}) {
      const box = $("#map-county-panel");
      $("#map-county").value = name || "";
      setParam("county", name || null);
      if (!name) {
        if (fit) map.fitBounds(base.getBounds());
        box.innerHTML = `<h2 class="group">Florida's 67 counties</h2><p class="muted">Choose a county above to see its commission, constitutional officers and school board.
          Party colours and district lines are shown where the county publishes them; the <a href="sources.html">data sources</a> page lists what each county provides.</p>`;
        return;
      }
      const feature = counties.features.find((f) => f.properties.name === name);
      if (feature && fit) map.fitBounds(L.geoJSON(feature).getBounds(), { padding: [20, 20] });
      const people = records.filter((r) => r.county === name && r.government_level === "county");
      const votes = AGENDA_BODIES.filter((b) => people.some((r) => b.covers(r)));
      const partyKnown = people.filter((r) => /Commission|Council/.test(r.office_title || "") && r.party && r.party !== "Nonpartisan").length;
      box.innerHTML = `${leadershipPanel(records, name, meta) || `<h3 class="group">${esc(name)} County</h3>${empty("No officials listed yet", "This county isn't covered by the sources collected so far.")}`}
        <div class="leader-block"><h4>Voting history</h4>
          ${votes.length ? `<p>${votes.map((b) => esc(b.label)).join(", ")}: open a commissioner's profile and choose the <strong>Votes</strong> tab.</p>`
            : '<p class="muted small">Voting records aren\'t collected for this county yet.</p>'}
          ${partyKnown ? "" : '<p class="muted small">This county\'s directory doesn\'t list party affiliation yet.</p>'}
          <p><a href="county.html?name=${encodeURIComponent(name)}">Everything in ${esc(name)} County</a></p></div>`;
      startSpotlight(box);
    }
    if (explore) {
      $("#map-county").addEventListener("change", (event) => showCounty(event.target.value));
      map.on("click", (event) => {
        // Clicking a spot also selects the county it's in.
        const hit = counties.features.find((f) => pointInGeometry(event.latlng.lng, event.latlng.lat, f.geometry));
        if (hit && hit.properties.name !== $("#map-county").value) showCounty(hit.properties.name, { fit: false });
      });
    }

    async function resetMap() {
      if (pin) { pin.remove(); pin = null; }
      lastLookup = null;
      restoreLevel = null;
      map.closePopup();
      closeBoard();
      $("#rep-address").value = "";
      window.history.replaceState(null, "", window.location.pathname);
      await showLayer("commission");
      if (explore) showCounty("", { fit: true });
      else fitFlorida();
    }
    $("[data-reset]", app).addEventListener("click", resetMap);

    // Restore what was on screen: the spot, the layer, the level chip, and whether the layer's list was open.
    const saved = params();
    const lat = Number(saved.get("lat"));
    const lon = Number(saved.get("lon"));
    const layer = MAP_LAYERS.some((l) => l.key === saved.get("layer")) ? saved.get("layer") : "";
    const view = saved.get("view");
    restoreLevel = saved.get("level");
    const focus = saved.get("focus");
    if (focus && layer) {
      await showLayer(layer, { select: true });
      // Let the layer's own "show everything" zoom finish, then frame the official's area.
      await new Promise((done) => { map.once("moveend", () => setTimeout(done, 50)); setTimeout(done, 1200); });
      focusOn(focus);
    } else if (lat && lon) {
      if (layer) await showLayer(layer, { keepView: true });
      await lookup(lat, lon, view === "list" ? "Point chosen on the map" : undefined);
      if (layer && view === "list" && current) legendPanel();
    } else {
      await showLayer(layer || "commission", { select: Boolean(layer) });
    }
    if (explore) {
      const wanted = countyNames.find((n) => fold(n) === fold(saved.get("county") || ""));
      showCounty(wanted || "", { fit: !(lat && lon) });
    }
  }, "Loading the map");
}

// -- sources ----------------------------------------------------------------------
function sources() {
  const app = $("#app");
  withData(app, [loadSources], (list) => {
    const healthy = list.filter((s) => s.status === "success" || s.status === "partial").length;
    const failing = list.filter((s) => s.status === "failed").length;
    const successes = list.map((s) => s.last_successful_collection).filter(Boolean).sort();
    const tile = (label, value) => `<div class="tile"><dt>${label}</dt><dd class="tabular">${value}</dd></div>`;
    const badgeClass = { success: "green", partial: "amber", failed: "red" };
    app.innerHTML = `
      <dl class="tiles tiles-4">
        ${tile("Sources", formatNumber(list.length))}
        ${tile("Healthy", formatNumber(healthy))}
        ${tile("Failing", formatNumber(failing))}
        ${tile("Last successful collection", esc(formatDateTime(successes.at(-1))))}
      </dl>
      <section class="panel flush gap-top">
        ${list.length === 0
          ? empty("Nothing has been collected yet", "The first collection runs in GitHub Actions. Its results appear here once they are published.")
          : `<div class="table-wrap always"><table><thead><tr><th scope="col">Source</th><th scope="col">Level</th><th scope="col">Status</th>
            <th scope="col">Last successful collection</th><th scope="col" class="right">Records</th><th scope="col">Last error</th></tr></thead><tbody>
            ${list.map((s) => `<tr>
              <td><p class="strong">${esc(s.name)}</p>${safeUrl(s.url) ? `<a class="small break" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.url.replace(/^https?:\/\//, ""))}${ICON.external}</a>` : ""}</td>
              <td>${levelBadge(s.level)}</td>
              <td><span class="badge ${badgeClass[s.status] || "outline"}">${esc(SOURCE_STATUS_LABELS[s.status] || "Not collected yet")}</span></td>
              <td class="tabular nowrap">${esc(formatDateTime(s.last_successful_collection))}</td>
              <td class="tabular right">${formatNumber(s.records_collected)}</td>
              <td class="small">${s.last_error ? `<span class="error-text">${esc(s.last_error)}</span>` : '<span class="muted">None</span>'}</td>
            </tr>`).join("")}</tbody></table></div>`}
      </section>`;
  }, "Loading sources");
}

// -- about ------------------------------------------------------------------------
function about() {
  const list = $("#source-list");
  if (list) {
    withData(list, [loadSources], (sources) => {
      const order = ["federal", "state", "county", "municipal"];
      const byLevel = order.map((level) => [level, sources.filter((s) => s.level === level)]).filter(([, items]) => items.length);
      list.innerHTML = byLevel.map(([level, items]) => `<details class="fine source-group"${level === "municipal" ? "" : " open"}>
        <summary><strong>${esc(LEVEL_LABELS[level])}</strong> <span class="muted small">${plural(items.length, "source")} ·
          ${formatNumber(items.reduce((n, s) => n + (s.records_collected || 0), 0))} records</span></summary>
        <ul>${items.map((s) => `<li>${safeUrl(s.url) ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.name)}</a>` : esc(s.name)}
          <span class="muted small">· ${plural(s.records_collected || 0, "record")}${s.status === "failed" ? " · last attempt failed" : ""}</span></li>`).join("")}</ul>
      </details>`).join("");
    }, "Loading sources");
  }
  const table = $("#county-coverage-table");
  if (table) {
    withData(table, [loadMeta], (meta) => {
      const cols = meta.county_coverage_columns || [];
      const rows = meta.county_coverage || [];
      const cell = (v) => (v ? `<td class="right tabular ok-cell">${v === 1 ? "✓" : v}</td>` : `<td class="right gap-cell" aria-label="Not covered">–</td>`);
      const complete = rows.filter((r) => r.complete).length;
      table.innerHTML = `<p class="strong">${complete} of ${rows.length} counties have every core office listed.</p>
        <div class="panel flush"><div class="table-wrap always"><table class="coverage-table">
        <thead><tr><th scope="col">County</th>${cols.map((c) => `<th scope="col" class="right">${esc(c.label)}</th>`).join("")}<th scope="col" class="right">Cities</th></tr></thead>
        <tbody>${rows.map((r) => `<tr><th scope="row"><a href="county.html?name=${encodeURIComponent(r.county)}">${esc(r.county)}</a></th>
          ${cols.map((c) => cell(r[c.key])).join("")}<td class="right tabular">${r.cities || "–"}</td></tr>`).join("")}</tbody></table></div></div>`;
    }, "Loading coverage");
  }
  const box = $("#coverage");
  withData(box, [loadMeta], (meta) => {
    const c = meta.coverage;
    box.innerHTML = `
      <div class="panel flush"><div class="table-wrap always"><table>
        <thead><tr><th scope="col">Office</th><th scope="col">Level</th><th scope="col" class="right">Collected</th><th scope="col" class="right">Seats</th><th scope="col" class="right">Coverage</th></tr></thead>
        <tbody>${c.rows.map((r) => `<tr><td class="strong">${esc(r.office_title)}</td><td>${esc(LEVEL_LABELS[r.government_level])}</td>
          <td class="right tabular">${r.collected}</td><td class="right tabular">${r.expected}</td><td class="right tabular">${r.percent}%</td></tr>`).join("")}</tbody>
      </table></div></div>
      <p>${esc(c.explanation)}</p>
      <p class="strong">Not yet covered:</p>
      <ul>${c.not_yet_covered.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>`;

    const report = $("#report");
    const url = safeUrl(meta.report_url);
    if (url) {
      report.innerHTML = `To report an error, <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">open a correction request</a>
        with a link to the profile and, if you can, to an official page showing the correct information.`;
    } else if (meta.contact_email) {
      report.innerHTML = `To report an error, email <a href="mailto:${esc(meta.contact_email)}">${esc(meta.contact_email)}</a>
        with a link to the profile and, if you can, to an official page showing the correct information.`;
    }
  }, "Loading coverage");
}

// -- start ------------------------------------------------------------------------
// Coming back to a page returns to the same scroll position, even though its content is drawn after loading.
const scrollKey = () => `scroll:${window.location.pathname}${window.location.search}`;
window.addEventListener("pagehide", () => {
  try { sessionStorage.setItem(scrollKey(), String(Math.round(window.scrollY))); } catch { /* private mode */ }
});
(function restoreScroll() {
  let y = 0;
  try { y = Number(sessionStorage.getItem(scrollKey())) || 0; } catch { return; }
  if (!y) return;
  if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual";
  const started = Date.now();
  let userMoved = false;
  const stop = () => { userMoved = true; };
  ["wheel", "touchstart", "keydown"].forEach((e) => window.addEventListener(e, stop, { once: true, passive: true }));
  const tick = () => {  // content arrives in steps: keep nudging until we are there (or the visitor scrolls)
    if (userMoved) return;
    window.scrollTo(0, y);
    if (Math.abs(window.scrollY - y) > 4 && Date.now() - started < 6000) setTimeout(tick, 120);
  };
  tick();
})();

/** Where the visitor came from on this site, as a "Back to …" link that returns to exactly that view. */
function backLink() {
  let from = null;
  try { from = document.referrer ? new URL(document.referrer) : null; } catch { from = null; }
  if (!from || from.origin !== window.location.origin || from.href === window.location.href) {
    return { href: "officials.html", label: "Back to the directory", history: false };
  }
  const q = from.searchParams;
  const file = from.pathname.split("/").pop() || "index.html";
  const label = {
    "representatives.html": q.get("lat") ? "Back to your representatives" : "Back to the map",
    "officials.html": [...q.keys()].length ? "Back to your search results" : "Back to the directory",
    "county.html": `Back to ${q.get("name") || "the county"} County`,
    "counties.html": "Back to counties",
    "index.html": "Back to home",
    "official.html": "Back to the previous official",
  }[file] || "Back";
  return { href: from.href, label, history: window.history.length > 1 };
}

const PAGES = { home, directory, profile, counties, county, reps: () => reps({ explore: true }), map: () => reps({ explore: true }), sources, about };
const page = document.body.dataset.page;
renderChrome(page === "profile" ? "official" : page);
PAGES[page]?.();
