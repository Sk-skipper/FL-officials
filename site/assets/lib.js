// Pure helpers: search, filtering, sorting, formatting and export.
// No DOM access here, so these can be tested with `node --test`.

export const LEVELS = ["federal", "state", "county", "municipal"];

export const LEVEL_LABELS = {
  federal: "Federal",
  state: "State",
  county: "County",
  municipal: "Municipal",
};

export const VERIFICATION_LABELS = {
  source_verified: "Verified against the source",
  corrected: "Corrected by the editors",
  manual: "Added by hand from an official page",
  unconfirmed: "From Wikipedia, not yet confirmed by the city",
};

export const SOURCE_STATUS_LABELS = {
  success: "Healthy",
  partial: "Partly collected",
  failed: "Failing",
};

export function fold(text) {
  return String(text ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

const haystacks = new WeakMap();

function haystack(record) {
  let text = haystacks.get(record);
  if (text === undefined) {
    text = fold(
      [
        record.full_name,
        record.office_title,
        record.jurisdiction,
        record.district ? `district ${record.district}` : "",
        record.seat_label,
        record.county,
        ...(record.counties || []),
        record.municipality,
        record.party,
      ].join(" | "),
    );
    haystacks.set(record, text);
  }
  return text;
}

/** Every word must appear somewhere in the name, office, place or district. */
export function matchesQuery(record, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = haystack(record);
  return words.every((word) => text.includes(word));
}

export function inCounty(record, county, includeStatewide = false) {
  return (
    record.county === county ||
    (record.counties || []).includes(county) ||
    (includeStatewide && Boolean(record.statewide))
  );
}

export function filterRecords(records, criteria = {}) {
  const { q = "", level, county, municipality, party, office_title, district } = criteria;
  return records.filter(
    (r) =>
      matchesQuery(r, q) &&
      (!level || r.government_level === level) &&
      (!county || inCounty(r, county)) &&
      (!municipality || r.municipality === municipality) &&
      (!party || r.party === party) &&
      (!office_title || r.office_title === office_title) &&
      (!district || r.district === district),
  );
}

const SORT_KEYS = {
  name: (r) => [r.last_name, r.first_name],
  position: (r) => [r.office_title, r.last_name],
  level: (r) => [LEVELS.indexOf(r.government_level), r.last_name],
  jurisdiction: (r) => [r.jurisdiction, r.last_name],
  district: (r) => [r.district_number ?? null, r.district ?? null, r.last_name],
  party: (r) => [r.party ?? null, r.last_name],
};

export const SORTABLE = Object.keys(SORT_KEYS);

function compareValues(a, b) {
  const aMissing = a === null || a === undefined || a === "";
  const bMissing = b === null || b === undefined || b === "";
  if (aMissing || bMissing) return aMissing === bMissing ? 0 : null; // null = "missing sorts last"
  if (typeof a === "number" && typeof b === "number") return a - b;
  return fold(a).localeCompare(fold(b));
}

/** Sort a copy. Empty values always go last, in either direction. */
export function sortRecords(records, key = "name", order = "asc") {
  const get = SORT_KEYS[key] || SORT_KEYS.name;
  const direction = order === "desc" ? -1 : 1;
  return [...records].sort((x, y) => {
    const a = get(x);
    const b = get(y);
    for (let i = 0; i < a.length; i += 1) {
      const result = compareValues(a[i], b[i]);
      if (result === null) return a[i] === null || a[i] === undefined || a[i] === "" ? 1 : -1;
      if (result !== 0) return result * direction;
    }
    return String(x.id).localeCompare(String(y.id));
  });
}

export function paginate(items, page, pageSize) {
  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(Math.max(1, page), pages);
  const start = (current - 1) * pageSize;
  return { items: items.slice(start, start + pageSize), page: current, pages, total, start };
}

function distinct(values) {
  return [...new Set(values.filter((v) => v !== null && v !== undefined && v !== ""))];
}

export function filterOptions(records) {
  const byText = (a, b) => fold(a).localeCompare(fold(b));
  const districts = distinct(records.map((r) => r.district)).sort((a, b) => {
    const na = /^\d+$/.test(a) ? Number(a) : Infinity;
    const nb = /^\d+$/.test(b) ? Number(b) : Infinity;
    return na - nb || byText(a, b);
  });
  return {
    levels: LEVELS.filter((level) => records.some((r) => r.government_level === level)),
    parties: distinct(records.map((r) => r.party)).sort(byText),
    office_titles: distinct(records.map((r) => r.office_title)).sort(byText),
    municipalities: distinct(records.map((r) => r.municipality)).sort(byText),
    districts,
  };
}

export const EXPORT_COLUMNS = [
  "id", "full_name", "first_name", "middle_name", "last_name", "office_title", "government_level",
  "selection_method", "party", "district", "jurisdiction", "county", "municipality", "counties",
  "phone", "email", "official_website", "verification_status", "last_verified", "source_name", "source_url",
];

function csvCell(value) {
  const text = Array.isArray(value) ? value.join("; ") : value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(records, columns = EXPORT_COLUMNS) {
  const lines = [columns.join(",")];
  for (const record of records) lines.push(columns.map((c) => csvCell(record[c])).join(","));
  return `${lines.join("\n")}\n`;
}

export function exportPayload(records, filters, now = new Date()) {
  const statuses = {};
  for (const r of records) statuses[r.verification_status] = (statuses[r.verification_status] || 0) + 1;
  const activeFilters = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
  return {
    metadata: {
      export_timestamp: now.toISOString(),
      data_source: "Florida Government Officials Directory, compiled automatically from official government websites, three statewide associations of county officials and, for a few mayors marked unconfirmed, Wikipedia",
      record_count: records.length,
      verification_status: statuses,
      filters: activeFilters,
      note: "Empty fields mean the source did not publish that information.",
    },
    officials: records.map((r) => Object.fromEntries(EXPORT_COLUMNS.map((c) => [c, r[c] ?? null]))),
  };
}

// -- formatting ---------------------------------------------------------------
const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

/** Only http(s) links are ever rendered. */
export function safeUrl(url) {
  return typeof url === "string" && /^https?:\/\/[^\s]+$/i.test(url) ? url : null;
}

export function telHref(phone) {
  const digits = String(phone).split(/ext/i)[0].replace(/\D/g, "");
  const national = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  return `tel:+1${national}`;
}

export function districtLabel(district) {
  if (!district) return "";
  return /^\d+$/.test(district) ? `District ${district}` : district;
}

/** The seat as people know it: "Group 5" for a judge, "Seat 4" for a city seat, else "District 12". */
export function seatText(record) {
  return record?.seat_label || districtLabel(record?.district);
}

export function describe(record) {
  // "Village of Sea Ranch Lakes", "Town of Davie": the Census says which kind each municipality is.
  const kind = { town: "Town", village: "Village" }[record.municipality_type] || "City";
  const place = record.municipality && record.jurisdiction === record.municipality ? `${kind} of ${record.municipality}` : record.jurisdiction;
  return [record.office_title, place, seatText(record)].filter(Boolean).join(" · ");
}

export function formatDate(value, fallback = "Not recorded") {
  if (!value) return fallback;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  // A bare date is a calendar day, not midnight UTC; build it locally so it never shifts a day.
  const date = match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  return date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

/** Bio dates can be a full date, a year and month, or a year: "2018-11" -> "Nov 2018". */
export function formatPartialDate(value, fallback = "") {
  if (!value) return fallback;
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return formatDate(text, fallback);
  const month = /^(\d{4})-(\d{2})$/.exec(text);
  if (month) {
    return new Date(Number(month[1]), Number(month[2]) - 1, 1).toLocaleDateString("en-US", { year: "numeric", month: "short" });
  }
  return /^\d{4}$/.test(text) ? text : fallback || text;
}

/** Whole years between a YYYY-MM-DD date and `now`. */
export function yearsSince(value, now = new Date()) {
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(String(value || ""));
  if (!match) return null;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3] || 1)];
  let years = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) years -= 1;
  return years >= 0 ? years : null;
}

export function formatDateTime(value, fallback = "Never") {
  if (!value) return fallback;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  return date.toLocaleString("en-US", { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function formatNumber(value) {
  return typeof value === "number" ? value.toLocaleString("en-US") : "—";
}

export function plural(count, singular, pluralForm = `${singular}s`) {
  return `${formatNumber(count)} ${count === 1 ? singular : pluralForm}`;
}

/** Portraits are only shown from https addresses, so a page never mixes secure and insecure content. */
export function photoUrl(url) {
  return typeof url === "string" && /^https:\/\/[^\s]+$/i.test(url) ? url : null;
}

/** "Maria G. Castillo" -> "MC", used when a photo is missing or fails to load. */
export function initials(name) {
  const words = String(name || "")
    .replace(/\b(?:jr|sr|ii|iii|iv)\b\.?/gi, "")
    .split(/[\s,]+/)
    .filter((word) => /^[A-Za-zÀ-ɏ]/.test(word));
  if (!words.length) return "?";
  const first = words[0][0];
  const last = words.length > 1 ? words[words.length - 1][0] : "";
  return (first + last).toUpperCase();
}

/**
 * Who to show for a county on the map: officials tied to that county (`local`) and
 * officials who represent the whole state (`statewide`). Each group is sorted by level, then name.
 */
export function countyRoster(records, county) {
  const byLevel = (a, b) =>
    LEVELS.indexOf(a.government_level) - LEVELS.indexOf(b.government_level) ||
    String(a.last_name).localeCompare(String(b.last_name), "en");
  return {
    local: records.filter((r) => !r.statewide && inCounty(r, county)).sort(byLevel),
    statewide: records.filter((r) => r.statewide).sort(byLevel),
  };
}

/** How many officials are tied to each county (statewide officials are not counted). */
export function countyCounts(records, counties) {
  return Object.fromEntries(counties.map((name) => [name, records.filter((r) => !r.statewide && inCounty(r, name)).length]));
}

// -- county roster grouping ------------------------------------------------------------

const TITLE_RANK = [
  "chief justice", "chief judge", "governor", "lieutenant governor", "attorney general", "chief financial officer", "commissioner of agriculture",
  "county mayor", "mayor", "vice mayor", "deputy mayor", "assistant deputy mayor", "council president", "commissioner", "councilmember",
  "county commissioner", "sheriff", "state attorney", "public defender", "clerk", "property appraiser", "tax collector",
  "supervisor of elections", "chair", "vice chair", "secretary", "treasurer",
];

function titleRank(title) {
  const t = fold(title);
  const exact = TITLE_RANK.indexOf(t);
  if (exact !== -1) return exact;
  const partial = TITLE_RANK.findIndex((rank) => t.startsWith(rank));
  return partial === -1 ? TITLE_RANK.length : partial;
}

function seatNumber(record) {
  if (typeof record.district_number === "number") return record.district_number;
  const match = /\d+/.exec(record.seat_label || record.district || "");
  return match ? Number(match[0]) : 0;
}

export function rosterOrder(a, b) {
  return (
    titleRank(a.office_title) - titleRank(b.office_title) ||
    seatNumber(a) - seatNumber(b) ||
    String(a.last_name).localeCompare(String(b.last_name), "en")
  );
}

const CONSTITUTIONAL = /^(sheriff|clerk|property appraiser|tax collector|supervisor of elections|state attorney|public defender)/i;

/** Which part of a county's roster a record belongs in. */
export function rosterSection(record) {
  const title = record.office_title || "";
  switch (record.government_level) {
    case "federal":
      return /senator/i.test(title) ? "U.S. Senate" : "U.S. House of Representatives";
    case "state":
      if (/^state senator/i.test(title)) return "Florida Senate";
      if (/^state representative/i.test(title)) return "Florida House of Representatives";
      if (/supreme court/i.test(title)) return "Florida Supreme Court";
      if (/district court of appeal/i.test(title)) return "District Court of Appeal";
      return "Governor and Cabinet";
    case "county":
      if (record.special_district) return record.jurisdiction || "Special districts";
      if (/county commissioner|county mayor|county council/i.test(title)) return "County Commission";
      if (/community council/i.test(title)) return "Community Councils";
      if (CONSTITUTIONAL.test(title)) return "Constitutional officers";
      if (/school board/i.test(title)) return "School Board";
      if (/circuit judge/i.test(title)) return "Circuit Court judges";
      if (/county court judge/i.test(title)) return "County Court judges";
      return "Other county offices";
    case "municipal":
      return record.municipality || "Municipal";
    default:
      return "Other";
  }
}

const SECTION_ORDER = [
  "U.S. Senate", "U.S. House of Representatives", "Governor and Cabinet", "Florida Senate", "Florida House of Representatives",
  "Florida Supreme Court", "District Court of Appeal",
  "County Commission", "Constitutional officers", "School Board", "Circuit Court judges", "County Court judges", "Other county offices",
  "Community Councils",
];

/**
 * Everyone who represents a county, grouped by level and then by body:
 * [{ level, sections: [{ name, items: [...records and vacancies] }] }]. Vacancies carry `vacant: true`.
 */
export function countyGroups(records, county, vacancies = []) {
  const members = records.filter((r) => r.statewide || inCounty(r, county));
  const empty = vacancies.filter((v) => (v.counties || []).includes(county));
  return groupRoster([...members, ...empty.map(asVacancy)]);
}

function asVacancy(v) {
  return { ...v, vacant: true, full_name: "Vacant seat", last_name: "", id: `vacant-${v.office_title}-${v.district}` };
}

/** Group records (and vacancies) by level, then by body, in roster order. */
export function groupRoster(items) {
  return LEVELS.map((level) => {
    const bySection = new Map();
    for (const item of items.filter((r) => r.government_level === level)) {
      const name = rosterSection(item);
      if (!bySection.has(name)) bySection.set(name, []);
      bySection.get(name).push(item);
    }
    const sections = [...bySection.entries()]
      .map(([name, list]) => ({ name, items: list.sort(rosterOrder) }))
      .sort((a, b) => {
        const ia = SECTION_ORDER.indexOf(a.name);
        const ib = SECTION_ORDER.indexOf(b.name);
        if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        return a.name.localeCompare(b.name, "en");
      });
    return { level, count: sections.reduce((n, s) => n + s.items.filter((i) => !i.vacant).length, 0), sections };
  }).filter((group) => group.sections.length);
}

/** Officials tied to each county, including district-based members whose district reaches into it. */
export function countyTotals(records, counties) {
  return Object.fromEntries(counties.map((name) => [name, records.filter((r) => !r.statewide && inCounty(r, name)).length]));
}

// -- "Find your representatives" ---------------------------------------------------

/** Ray casting on one ring of [lon, lat] points. */
function inRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** True when the point lies inside a GeoJSON Polygon or MultiPolygon (holes excluded). */
export function pointInGeometry(lon, lat, geometry) {
  if (!geometry) return false;
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
  return polygons.some((rings) => rings.length && inRing(lon, lat, rings[0]) && !rings.slice(1).some((hole) => inRing(lon, lat, hole)));
}

/** The first feature of a FeatureCollection that contains the point, or null. */
export function featureAt(collection, lon, lat) {
  return (collection?.features || []).find((f) => pointInGeometry(lon, lat, f.geometry)) || null;
}

/** "District 4", "Dist. 4", "04" and "4" all mean the same seat; "District A" is "A". */
export function districtKey(value) {
  const text = String(value ?? "").trim().replace(/^(district|dist\.?|seat|group)\s*/i, "");
  return /^\d+$/.test(text) ? String(Number(text)) : text.toUpperCase();
}

const JUDGES = /judge|justice/i;

/**
 * Everyone who represents one place. `place` holds what the boundary files say about the point:
 * { county, congress, senate, house, commission, school, municipality, cityDistrict,
 *   cityDistricts: [every district key of that city], schoolDistricts: [district keys that are drawn],
 *   special: key of the mapped special district at the point, countywideSpecial: [keys covering the whole county] }.
 * Returns { groups, judges }: groups as in countyGroups, and every judge and justice separately, since
 * courts are better shown collapsed than mixed in with the officials people contact.
 */
export function representativesFor(records, place, vacancies = []) {
  const same = (a, b) => a != null && b != null && districtKey(a) === districtKey(b);
  const county = place.county;
  const keep = (r) => {
    const title = r.office_title || "";
    switch (r.government_level) {
      case "federal":
        return /senator/i.test(title) || same(r.district, place.congress);
      case "state":
        if (/^state senator/i.test(title)) return same(r.district, place.senate);
        if (/^state representative/i.test(title)) return same(r.district, place.house);
        return r.statewide || (county && (r.counties || []).includes(county));
      case "county":
        // Multi-county offices (a judicial circuit) list their counties instead of one county.
        if (r.county !== county && !(r.county == null && (r.counties || []).includes(county))) return false;
        if (r.special_district) return r.special_district === place.special || (place.countywideSpecial || []).includes(r.special_district);
        // Counties without a district map (outside Broward and Miami-Dade) show their whole commission.
        if (/county commissioner/i.test(title)) return place.commission == null || same(r.district, place.commission);
        if (/community council/i.test(title)) return false; // no published boundaries to match an address to
        if (/school board/i.test(title)) {
          const drawn = (place.schoolDistricts || []).map(districtKey);
          return same(r.district, place.school) || !drawn.includes(districtKey(r.district));
        }
        return true;
      case "municipal": {
        if (!place.municipality || r.municipality !== place.municipality) return false;
        const seats = (place.cityDistricts || []).map(districtKey);
        return !seats.includes(districtKey(r.district)) || same(r.district, place.cityDistrict);
      }
      default:
        return false;
    }
  };
  const chosen = records.filter(keep);
  const judges = chosen.filter((r) => JUDGES.test(r.office_title));
  const listed = chosen.filter((r) => !judges.includes(r));
  const open = vacancies
    .filter((v) => !JUDGES.test(v.office_title) && keep({ ...v, county: (v.counties || []).includes(county) ? county : null }))
    .map(asVacancy);
  return { groups: groupRoster([...listed, ...open]), judges };
}

/** A point inside a (Multi)Polygon to pin a label or portrait on: the centre of its largest part, or the nearest point inside it. */
export function labelPoint(geometry) {
  const polygons = geometry?.type === "Polygon" ? [geometry.coordinates] : geometry?.type === "MultiPolygon" ? geometry.coordinates : [];
  if (!polygons.length) return null;
  const box = (ring) => ring.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
  const size = (b) => (b[2] - b[0]) * (b[3] - b[1]);
  const largest = polygons.reduce((best, p) => (size(box(p[0])) > size(box(best[0])) ? p : best));
  const b = box(largest[0]);
  const centre = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  const part = { type: "Polygon", coordinates: largest };
  if (pointInGeometry(centre[0], centre[1], part)) return centre;
  let best = null;
  const steps = 24;
  for (let i = 1; i < steps; i++) {
    for (let j = 1; j < steps; j++) {
      const x = b[0] + ((b[2] - b[0]) * i) / steps;
      const y = b[1] + ((b[3] - b[1]) * j) / steps;
      if (!pointInGeometry(x, y, part)) continue;
      const d = (x - centre[0]) ** 2 + (y - centre[1]) ** 2;
      if (!best || d < best[2]) best = [x, y, d];
    }
  }
  return best ? [best[0], best[1]] : largest[0][0];
}

// -- commission agendas and votes (data/agendas.json, from tools/agendas.py) -------------------------

/** The commission whose agendas cover this official, if any. */
export function agendaBody(agendas, record) {
  const bodies = agendas?.bodies || [];
  return bodies.find((b) => (b.level === "municipal"
    ? record.government_level === "municipal" && record.municipality === b.municipality
    : record.government_level === "county" && record.county === b.county && /^County (Commissioner|Mayor|Council Member)$/.test(record.office_title || ""))) || null;
}

/** Does a name as Legistar writes it ("Nan H. Rich", "Commissioner Rich") belong to this official? */
export function isSamePerson(record, name) {
  const last = fold(record.last_name || String(record.full_name || "").split(/\s+/).pop()).replace(/[^\p{L} -]/gu, "").trim();
  if (!last || !name) return false;
  const words = fold(name).replace(/[^\p{L} -]/gu, " ").split(/\s+/);
  const tail = last.split(/\s+/).pop();
  return words.includes(tail) || ` ${words.join(" ")} `.includes(` ${last} `);
}

/** An item's votes as [name, vote] pairs (stored as an object; older files used a list). */
export function itemVotes(item) {
  const votes = item?.votes;
  if (!votes) return [];
  return Array.isArray(votes) ? votes.map((v) => [v.name, v.vote]) : Object.entries(votes);
}

/** Was this official at the meeting? true / false from its roll call, or null when none was recorded. */
export function wasPresent(meeting, record) {
  const entry = Object.entries(meeting.attendance || {}).find(([name]) => isSamePerson(record, name));
  if (!entry) return Object.keys(meeting.attendance || {}).length ? false : null;
  return /^(present|here|yes|attend)/i.test(entry[1]);
}

/**
 * Every item in these meetings where this official's vote is known: their recorded vote, a motion they made
 * or seconded, and (with `unanimous`) items that passed unanimously, which count as a yes when the roll call
 * lists them as present ("Absent" when it lists them absent, "Unanimous" when no roll call was taken).
 */
export function memberVotes(meetings, record, { unanimous = true } = {}) {
  const out = [];
  for (const meeting of meetings) {
    let present;
    for (const item of meeting.items || []) {
      const mine = itemVotes(item).find(([name]) => isSamePerson(record, name));
      const moved = item.mover && isSamePerson(record, item.mover);
      const seconded = item.seconder && isSamePerson(record, item.seconder);
      const role = moved ? "Moved" : seconded ? "Seconded" : "";
      let vote = mine?.[1] || "";
      let derived = false;
      if (!vote && unanimous && item.unanimous) {
        if (present === undefined) present = wasPresent(meeting, record);
        vote = present === true ? "Yes" : present === false ? "Absent" : moved || seconded ? "Yes" : "Unanimous";
        derived = true;
      }
      if (!vote && !role) continue;
      out.push({ meeting, item, vote, role, derived });
    }
  }
  return out;
}

/** One official's part in their commission's meetings: what is coming up, and how they voted. */
export function agendaFor(agendas, record, today = new Date().toISOString().slice(0, 10)) {
  const body = agendaBody(agendas, record);
  if (!body) return null;
  const meetings = body.meetings || [];
  const upcoming = meetings.filter((m) => m.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  const past = meetings.filter((m) => m.date < today);
  return { body, upcoming, past, votes: memberVotes(past, record, { unanimous: false }), unanimous: memberVotes(past, record).filter((v) => v.derived).length };
}

/** "Yes", "Aye", "Nay", "Absent"... grouped so the page can colour them. */
export function voteKind(value) {
  const v = fold(value);
  if (/^(yes|yea|aye|for|affirmative|approve)/.test(v)) return "yes";
  if (/^(no|nay|against|opposed|negative)\b/.test(v)) return "no";
  if (/absent|excused|not present/.test(v)) return "absent";
  if (/abstain|recus|conflict/.test(v)) return "abstain";
  if (/unanimous/.test(v)) return "unanimous";
  return v ? "other" : "";
}

const PRESENT_VALUE = /^(present|here|yes|attend)/i;

/** Did the item pass? true / false, or null when the minutes record no outcome. */
export function itemPassed(item) {
  const r = fold(item?.result || item?.action || "");
  if (/fail|denied|deny|defeat|lost|reject|not (adopt|approv|pass)/.test(r)) return false;
  if (/pass|adopt|approv|carried|accept|enact|confirm|\belected\b/.test(r)) return true;
  return null;
}

/**
 * Everyone's vote on an item. Name-by-name votes as recorded; for an item that passed unanimously with no such
 * list, a yes for each member the meeting's roll call lists as present (and "Absent" for the others), marked derived.
 */
export function rollCall(meeting, item) {
  const recorded = itemVotes(item);
  if (recorded.length) return recorded.map(([name, vote]) => ({ name, vote, derived: false }));
  if (!item?.unanimous) return [];
  return Object.entries(meeting?.attendance || {}).map(([name, value]) => ({ name, vote: PRESENT_VALUE.test(value) ? "Yes" : "Absent", derived: true }));
}

/** Count a roll call: yes/no/absent..., whether it was contested and how close. */
export function tallyRoll(roll) {
  const t = { yes: 0, no: 0, absent: 0, abstain: 0, other: 0 };
  for (const v of roll) {
    const k = voteKind(v.vote);
    if (k === "unanimous" || k === "yes") t.yes += 1;
    else if (t[k] !== undefined) t[k] += 1;
    else t.other += 1;
  }
  return { ...t, total: roll.length, contested: t.yes > 0 && t.no > 0, margin: t.yes - t.no,
    majority: t.yes > t.no ? "yes" : t.no > t.yes ? "no" : roll.length ? "tie" : "" };
}

/** Commission districts an item names: "(Commission District 8)", "Commission Districts 1, 2, 3 and 4". */
export function districtsIn(title) {
  const out = new Set();
  for (const m of String(title || "").matchAll(/\bDistricts?\s+((?:\d+\s*(?:,|and|&|\s)\s*)*\d+)/gi)) {
    for (const n of m[1].match(/\d+/g)) out.add(String(Number(n)));
  }
  return [...out];
}

/** Attach the roll call, its tally and how this official's vote relates to the outcome. */
export function annotateVote(row) {
  if (row.tally) return row;
  row.roll = rollCall(row.meeting, row.item);
  row.tally = tallyRoll(row.roll);
  row.passed = itemPassed(row.item);
  const k = voteKind(row.vote);
  row.kind = k === "unanimous" ? "yes" : k;
  const side = row.kind === "yes" || row.kind === "no" ? row.kind : "";
  row.dissent = Boolean(side && row.tally.contested && row.tally.majority !== "tie" && side !== row.tally.majority);
  row.lone = row.dissent && Math.min(row.tally.yes, row.tally.no) === 1;
  row.withMajority = Boolean(side && (row.tally.majority === side || (!row.tally.contested && row.passed !== false && side === "yes")));
  return row;
}

/** Sort an official's votes. */
export function sortVoteRows(rows, key = "newest") {
  const num = (r) => String(r.item.number || "").replace(/\d+/g, (d) => d.padStart(6, "0"));
  const byDate = (a, b) => b.meeting.date.localeCompare(a.meeting.date) || num(a).localeCompare(num(b), "en");
  const list = rows.map(annotateVote).slice();
  const sorters = {
    newest: byDate,
    oldest: (a, b) => a.meeting.date.localeCompare(b.meeting.date) || num(a).localeCompare(num(b), "en"),
    closest: (a, b) => (b.tally.contested - a.tally.contested) || Math.abs(a.tally.margin) - Math.abs(b.tally.margin) || byDate(a, b),
    opposition: (a, b) => b.tally.no - a.tally.no || byDate(a, b),
    title: (a, b) => String(a.item.title || "").localeCompare(String(b.item.title || ""), "en") || byDate(a, b),
  };
  return list.sort(sorters[key] || byDate);
}

/**
 * The numbers behind an official's voting record over these meetings: votes by kind, attendance, motions,
 * how often they voted with the majority, their dissents, who they vote with most, and what kinds of items.
 */
export function voteStats(meetings, record) {
  const rows = memberVotes(meetings, record).map(annotateVote);
  const kinds = { yes: 0, no: 0, absent: 0, abstain: 0, unanimous: 0, other: 0 };
  let moved = 0, seconded = 0, withMajority = 0, sided = 0, recorded = 0;
  const pairs = new Map();
  const types = new Map();
  for (const r of rows) {
    if (r.vote) {
      if (r.derived && voteKind(r.vote) !== "absent") kinds.unanimous += 1;
      else kinds[voteKind(r.vote) || "other"] = (kinds[voteKind(r.vote) || "other"] || 0) + 1;
      if (!r.derived) recorded += 1;
    }
    if (r.role === "Moved") moved += 1;
    if (r.role === "Seconded") seconded += 1;
    if (r.kind === "yes" || r.kind === "no") { sided += 1; if (r.withMajority) withMajority += 1; }
    if (r.item.type) types.set(r.item.type, (types.get(r.item.type) || 0) + 1);
    if (r.tally.contested && !r.derived && (r.kind === "yes" || r.kind === "no")) {
      for (const v of r.roll) {
        const k = voteKind(v.vote);
        if ((k !== "yes" && k !== "no") || isSamePerson(record, v.name)) continue;
        const p = pairs.get(v.name) || { name: v.name, agree: 0, total: 0 };
        p.total += 1;
        if (k === r.kind) p.agree += 1;
        pairs.set(v.name, p);
      }
    }
  }
  let present = 0, absent = 0;
  for (const m of meetings) {
    const here = wasPresent(m, record);
    if (here === true) present += 1; else if (here === false) absent += 1;
  }
  const yesAll = kinds.yes + kinds.unanimous;
  return {
    rows,
    total: rows.filter((r) => r.vote).length,
    recorded,
    kinds,
    yesShare: yesAll + kinds.no ? yesAll / (yesAll + kinds.no) : null,
    motions: { moved, seconded },
    attendance: { present, absent, meetings: meetings.length, share: present + absent ? present / (present + absent) : null },
    majority: { with: withMajority, of: sided, share: sided ? withMajority / sided : null },
    dissents: rows.filter((r) => r.dissent),
    lone: rows.filter((r) => r.lone).length,
    contested: rows.filter((r) => r.tally.contested).length,
    failedTheyBacked: rows.filter((r) => r.passed === false && r.kind === "yes").length,
    alignment: [...pairs.values()].map((p) => ({ ...p, share: p.agree / p.total })).sort((a, b) => b.share - a.share || b.total - a.total),
    types: [...types.entries()].sort((a, b) => b[1] - a[1]),
  };
}

/** An official's votes as CSV rows, for download. */
export function votesCsv(rows) {
  const cell = (v) => (/[",\n]/.test(String(v ?? "")) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ""));
  const head = ["date", "agenda_number", "file", "title", "type", "their_vote", "unanimous", "their_motion", "result", "yes", "no", "absent", "link"];
  const lines = rows.map(annotateVote).map((r) => [r.meeting.date, r.item.number, r.item.file, r.item.title, r.item.type, r.vote,
    r.derived ? "yes" : "", r.role, r.item.result, r.tally.yes, r.tally.no, r.tally.absent, r.item.url || r.meeting.page_url].map(cell).join(","));
  return [head.join(","), ...lines].join("\n") + "\n";
}
