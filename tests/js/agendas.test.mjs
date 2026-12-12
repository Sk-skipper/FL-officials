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
