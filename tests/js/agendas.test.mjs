// Run with: node --test tests/js
import assert from "node:assert/strict";
import { test } from "node:test";

import { agendaBody, agendaFor, isSamePerson, memberVotes, voteKind } from "../../site/assets/lib.js";

const agendas = {
  bodies: [
    { key: "broward-county", level: "county", county: "Broward", meetings: [
      { id: 2, date: "2027-01-13", items: [{ title: "Upcoming item" }] },
      { id: 1, date: "2026-12-01", items: [
        { file: "26-1", title: "Lease", result: "Pass", votes: [{ name: "Nan H. Rich", vote: "Yes" }, { name: "Mark D. Bogen", vote: "No" }] },
        { file: "26-2", title: "Consent", result: "Pass", mover: "Steve Geller", seconder: "Nan H. Rich" },
        { file: "26-3", title: "Other", result: "Pass", votes: { "Mark D. Bogen": "Yes" } },
        { file: "26-4", title: "Consent item", result: "Pass", unanimous: true },
      ] },
    ] },
    { key: "fort-lauderdale", level: "municipal", municipality: "Fort Lauderdale", meetings: [] },
  ],
};
const rich = { full_name: "Nan H. Rich", last_name: "Rich", county: "Broward", government_level: "county", office_title: "County Commissioner" };

test("finds the commission that covers an official", () => {
  assert.equal(agendaBody(agendas, rich).key, "broward-county");
  assert.equal(agendaBody(agendas, { government_level: "municipal", municipality: "Fort Lauderdale" }).key, "fort-lauderdale");
  assert.equal(agendaBody(agendas, { ...rich, office_title: "Sheriff" }), null);
  assert.equal(agendaBody(agendas, { ...rich, county: "Palm Beach" }), null);
});

test("matches Legistar names by surname", () => {
  assert.ok(isSamePerson(rich, "Nan H. Rich"));
  assert.ok(isSamePerson(rich, "Commissioner Rich"));
  assert.ok(!isSamePerson(rich, "Mark D. Bogen"));
  assert.ok(!isSamePerson(rich, "Richardson"));
});

test("collects an official's votes and motions, and upcoming meetings", () => {
  const mine = agendaFor(agendas, rich, "2026-12-12");
  assert.deepEqual(mine.upcoming.map((m) => m.id), [2]);
  assert.deepEqual(mine.votes.map((v) => [v.item.file, v.vote, v.role]), [["26-1", "Yes", ""], ["26-2", "", "Seconded"]]);
});

test("groups vote values", () => {
  assert.equal(voteKind("Aye"), "yes");
  assert.equal(voteKind("Nay"), "no");
  assert.equal(voteKind("No"), "no");
  assert.equal(voteKind("Absent"), "absent");
  assert.equal(voteKind("Abstained"), "abstain");
});

test("counts unanimous items from the roll call", () => {
  const meeting = (attendance) => ({ date: "2026-12-01", attendance, items: [{ file: "1", result: "Pass", unanimous: true }] });
  const vote = (m, opts) => memberVotes([m], rich, opts).map((v) => v.vote);
  assert.deepEqual(vote(meeting({ "Nan H. Rich": "Present" })), ["Yes"]);
  assert.deepEqual(vote(meeting({ "Nan H. Rich": "Absent", "Mark D. Bogen": "Present" })), ["Absent"]);
  assert.deepEqual(vote(meeting({ "Mark D. Bogen": "Present" })), ["Absent"]);
  assert.deepEqual(vote(meeting(undefined)), ["Unanimous"]);
  assert.deepEqual(vote(meeting({ "Nan H. Rich": "Present" }), { unanimous: false }), []);
});

import { annotateVote, districtsIn, itemPassed, rollCall, sortVoteRows, tallyRoll, voteStats, votesCsv } from "../../site/assets/lib.js";

const history = [
  { id: 1, date: "2026-11-10", attendance: { "Nan H. Rich": "Present", "Mark D. Bogen": "Present", "Steve Geller": "Absent" }, items: [
    { number: "1", file: "26-1", title: "Lease (Commission District 1)", type: "Consent Item", result: "Pass", unanimous: true },
    { number: "2", file: "26-2", title: "Zoning", type: "Ordinance", result: "Pass", votes: { "Nan H. Rich": "No", "Mark D. Bogen": "Yes", "Steve Geller": "Yes" } },
    { number: "3", file: "26-3", title: "Bond", type: "Ordinance", result: "Failed", votes: { "Nan H. Rich": "Yes", "Mark D. Bogen": "No", "Steve Geller": "No" }, mover: "Nan H. Rich" },
  ] },
  { id: 2, date: "2026-12-01", attendance: { "Nan H. Rich": "Absent", "Mark D. Bogen": "Present" }, items: [
    { number: "1", file: "26-9", title: "Grant", type: "Regular", result: "Pass", unanimous: true },
  ] },
];

test("builds a roll call, from names or from attendance for unanimous items", () => {
  assert.deepEqual(rollCall(history[0], history[0].items[0]).map((v) => [v.name, v.vote, v.derived]),
    [["Nan H. Rich", "Yes", true], ["Mark D. Bogen", "Yes", true], ["Steve Geller", "Absent", true]]);
  const t = tallyRoll(rollCall(history[0], history[0].items[1]));
  assert.equal(t.yes, 2); assert.equal(t.no, 1); assert.ok(t.contested); assert.equal(t.majority, "yes");
});

test("reads results and districts", () => {
  assert.equal(itemPassed({ result: "Pass" }), true);
  assert.equal(itemPassed({ result: "Failed" }), false);
  assert.equal(itemPassed({ result: "" }), null);
  assert.deepEqual(districtsIn("Something (Commission District 8)"), ["8"]);
  assert.deepEqual(districtsIn("Commission Districts 1, 2, 3 and 4"), ["1", "2", "3", "4"]);
  assert.deepEqual(districtsIn("No district here"), []);
});

test("summarises a voting record", () => {
  const s = voteStats(history, rich);
  assert.equal(s.total, 4); // unanimous yes, no, yes, absent
  assert.equal(s.kinds.unanimous, 1);
  assert.equal(s.kinds.no, 1);
  assert.equal(s.kinds.absent, 1);
  assert.equal(s.attendance.present, 1); assert.equal(s.attendance.absent, 1);
  assert.equal(s.dissents.length, 2); // lost both contested votes
  assert.equal(s.lone, 2);
  assert.equal(s.motions.moved, 1);
  assert.equal(s.failedTheyBacked, 1);
  assert.deepEqual(s.alignment.map((p) => [p.name, p.agree, p.total]), [["Mark D. Bogen", 0, 2], ["Steve Geller", 0, 2]]);
  assert.equal(s.types[0][0], "Ordinance");
});

test("sorts votes and exports CSV", () => {
  const rows = voteStats(history, rich).rows;
  assert.equal(sortVoteRows(rows, "newest")[0].meeting.id, 2);
  assert.equal(sortVoteRows(rows, "oldest")[0].item.file, "26-1");
  assert.ok(sortVoteRows(rows, "closest")[0].tally.contested);
  const csv = votesCsv(rows);
  assert.match(csv.split("\n")[0], /^date,agenda_number/);
  assert.equal(csv.trim().split("\n").length, rows.length + 1);
  assert.equal(annotateVote(rows[0]), rows[0]);
});
