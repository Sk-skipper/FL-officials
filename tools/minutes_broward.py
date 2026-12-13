"""Read a Broward County Commission accessible action agenda (View.ashx?M=MADA) saved from the browser.

The page is the clerk's PDF turned into HTML: one <div class="stl_01"> per printed line. The reader works one
block at a time, each anchored on a numbered item ("12.", "12A.") or on a heading that carries a VOTE line
(the elections of Mayor and Vice-Mayor). It never guesses:

  * outcomes come from a closed list (approved, adopted, elected, failed, withdrawn, deferred...); anything
    else leaves the item unread, with the clerk's sentence kept, and the whole meeting goes to review;
  * a VOTE line gives the tally and names the exceptions ("Commissioner Davis voted no", "...were not present
    during the vote"). Everyone else at the meeting voted yes. The names worked out this way must add up to
    the printed tally exactly, or the item is unread;
  * items on the consent agenda with no VOTE line passed unanimously (the page says so) and are marked
    unanimous, so the site counts a yes only for members the roll call lists as present.
"""
from __future__ import annotations

import html as htmllib
import re
from datetime import datetime
from urllib.parse import parse_qs, urlparse

TITLES = r"(?:Vice[- ]Mayor|Mayor|Commissioners?)"
ITEM = re.compile(r"^(\d{1,3}[A-Z]?)\.\s+(.*)$")
HEADING = re.compile(r"^[A-Z0-9][A-Z0-9 ,&'’/()\-:.]{2,}$")
MEMBER_LINE = re.compile(rf"^{TITLES}\s+((?:[A-Z][\w'’.\-]*\s?){{1,4}})$")
TALLY = re.compile(r"^VOTE:\s*(\d{1,2})\s*-\s*(\d{1,2})\.?\s*(.*)$")
STARS = re.compile(r"^[*\s]+$")
NOISE = re.compile(r"^(Page \d+( of \d+)?|Printed on .*|\(Refer to minutes for full discussion\.\))$", re.I)

# what happened, read from the start of the ACTION sentence (after the time stamp)
OUTCOMES = [
    (r"(approved|adopted|accepted|ratified|authorized)\b", "Approved"),
    (r".*\bwas (nominated and )?elected\b", "Elected"),
    (r"(motion )?(failed|denied)\b", "Failed"),
    (r"withdrawn\b", "Withdrawn"),
    (r"(deferred|continued|postponed)\b", "Deferred"),
    (r"tabled\b", "Tabled"),
    (r"(no action taken|died for lack of a second)", "No action"),
]

# what a VOTE line says about named members
EXCEPTIONS = [
    (r"voted (no|in the negative)|dissented", "No"),
    (r"voted (yes|in the affirmative)", "Yes"),
    (r"(was|were) not present|(was|were) absent|out of the (room|chambers)", "Absent"),
    (r"abstained|declared a conflict|recused", "Abstain"),
    (r"(was|were) inaudible|did not vote|vote was not recorded", "Not recorded"),
]


class Unread(Exception):
    pass


def page_lines(page: str) -> list[str]:
    page = re.sub(r"(?is)<(script|style)\b.*?</\1>", "", page)
    lines = []
    for m in re.finditer(r'(?is)<div class="stl_01"[^>]*>(.*?)</div>', page):
        text = htmllib.unescape(re.sub(r"<[^>]+>", "", m.group(1))).replace("\xa0", " ")
        text = re.sub(r"\s+", " ", text).strip()
        if text and not STARS.match(text) and not NOISE.match(text):
            lines.append(text)
    return lines


def _is_heading(line: str) -> bool:
    return bool(HEADING.match(line)) and not ITEM.match(line) and not line.startswith(("ACTION:", "VOTE:"))


def _surname(name: str) -> str:
    return name.split()[-1].lower()


def roster(lines: list[str]) -> tuple[dict[str, str], int]:
    """Present: / Absent: lists at the top. Returns {full name: Present|Absent} and the index after the list."""
    attendance, state, i = {}, None, 0
    for i, line in enumerate(lines):
        if line.rstrip(":") in ("Present", "Absent", "Also Present"):
            state = line.rstrip(":")
            continue
        if state:
            m = MEMBER_LINE.match(line)
            if m and state != "Also Present":
                attendance[m.group(1).strip()] = state
                continue
            if attendance:
                return attendance, i
            state = None
    raise Unread("couldn't find the list of members present")


def _names_in(text: str, members: dict[str, str]) -> list[str]:
    found = []
    for word in re.findall(r"[A-Z][\w'’\-]+", text):
        for name in members:
            if _surname(name) == word.lower() and name not in found:
                found.append(name)
    return found


def votes_from(line: str, members: dict[str, str]) -> tuple[str, dict[str, str]]:
    """'VOTE: 6-0. Commissioner Bogen and ... were not present ...' -> ("6-0", {name: vote}) that adds up."""
    m = TALLY.match(line)
    if not m:
        raise Unread(f"unreadable vote line: {line[:120]}")
    yes, no, rest = int(m.group(1)), int(m.group(2)), m.group(3)
    votes = {name: ("Absent" if state == "Absent" else "") for name, state in members.items()}
    for sentence in filter(None, (s.strip() for s in re.split(r"(?<=\.)\s+(?=[A-Z])", rest))):
        kind = next((v for pattern, v in EXCEPTIONS if re.search(pattern, sentence, re.I)), None)
        names = _names_in(sentence, members)
        if kind is None or not names:
            raise Unread(f"unreadable note on the vote: {sentence[:120]}")
        for name in names:
            votes[name] = kind
    for name, value in votes.items():
        if not value:
            votes[name] = "Yes"
    counted = (sum(v == "Yes" for v in votes.values()), sum(v == "No" for v in votes.values()))
    if counted != (yes, no):
        raise Unread(f"vote {yes}-{no} doesn't match the members named ({counted[0]}-{counted[1]})")
    return f"{yes}-{no}", votes


def outcome(action: str) -> str:
    text = re.sub(r"^\(T-[^)]*\)\s*", "", action).strip()
    for pattern, result in OUTCOMES:
        if re.match(pattern, text, re.I):
            return result
    raise Unread(f"unknown outcome: {text[:120]}")


def _consent_numbers(text: str) -> set[str]:
    m = re.search(r"Consent Agenda consisting of Items? (.+?)(?:\.|$)", text, re.I)
    if not m:
        return set()
    numbers = set()
    for a, b in re.findall(r"(\d+)\s*(?:through|-|to)\s*(\d+)", m.group(1)):
        numbers.update(str(n) for n in range(int(a), int(b) + 1))
    numbers.update(re.findall(r"\d+", re.sub(r"\d+\s*(?:through|-|to)\s*\d+", "", m.group(1))))
    return numbers


def _kind(title: str) -> str:
    head = title.upper()
    for word, label in (("ORDINANCE", "Ordinance"), ("RESOLUTION", "Resolution"), ("PUBLIC HEARING", "Public hearing"),
                        ("MOTION", "Motion"), ("REPORT", "Report"), ("ELECTION", "Election")):
        if word in head[:120]:
            return label
    return ""


SMALL = {"of", "and", "the", "for", "to", "in", "on", "a", "an", "or", "by"}


def heading_case(text: str) -> str:
    """'COMMISSION ELECTION OF VICE-MAYOR' -> 'Commission Election of Vice-Mayor'."""
    words = text.title().split(" ")
    return " ".join(w.lower() if i and w.lower() in SMALL else w for i, w in enumerate(words)).replace("'S", "'s")


def _clean(text: str, limit: int = 0) -> str:
    text = re.sub(r"\s+", " ", text).strip()
    text = re.sub(r"\s*\(Refer to minutes for full discussion\.\)", "", text)
    if limit and len(text) > limit:
        text = text[: limit - 1].rsplit(" ", 1)[0] + "…"
    return text


def blocks(lines: list[str]) -> list[dict]:
    """Group lines into headed blocks: {"heading", "number", "title", "action", "vote", "other", "actions"}."""
    out, cur, section = [], None, ""
    for line in lines:
        item = ITEM.match(line)
        in_title = cur and cur["number"] and not cur["action"] and not cur["vote"] and not cur["other"]
        if item:
            cur = {"section": section, "number": item.group(1), "title": [item.group(2)], "action": [], "vote": [],
                   "other": [], "actions": 0}
            out.append(cur)
        elif _is_heading(line) and not (in_title and not cur["title"][-1].rstrip().endswith((".", ")"))):
            section = heading_case(line)
            cur = {"section": section, "number": "", "title": [line], "action": [], "vote": [], "other": [], "actions": 0}
            out.append(cur)
        elif cur is None:
            continue
        elif line.startswith("ACTION:"):
            cur["actions"] += 1
            cur["action"].append(line[len("ACTION:"):].strip())
        elif line.startswith("VOTE:"):
            cur["vote"].append(line)
        elif cur["vote"]:
            cur["vote"][-1] += " " + line
        elif cur["action"]:
            cur["action"][-1] += " " + line
        elif cur["number"] and not cur["other"] and not line.startswith("("):
            cur["title"].append(line)
        else:
            cur["other"].append(line)
    return out


def read(page: str, sidecar: dict) -> dict:
    query = parse_qs(urlparse(sidecar.get("url", "")).query)
    ident = (query.get("ID") or query.get("id") or [""])[0]
    if not ident.isdigit():
        raise Unread("the saved page has no meeting ID in its address")
    lines = page_lines(page)
    if len(lines) < 10 or not any("Action Agenda" in l for l in lines[:6]):
        raise Unread("this doesn't look like an action agenda")
    when = next((l for l in lines[:8] if re.match(r"^\w+day, \w+ \d{1,2}, \d{4}$", l)), "")
    if not when:
        raise Unread("couldn't find the meeting date")
    date = datetime.strptime(when.split(", ", 1)[1], "%B %d, %Y").strftime("%Y-%m-%d")
    time = next((l for l in lines[:8] if re.match(r"^\d{1,2}:\d\d [AP]M$", l)), "")
    body = next((l for l in lines[:10] if l == "County Commission"), "County Commission")
    attendance, start = roster(lines)
    notes = [l for l in lines[start:start + 4] if re.match(rf"^{TITLES}\s+\w+ (participated|attended|arrived|left)", l)]
    found = blocks(lines[start:])

    consent: set[str] = set()
    mover = seconder = ""
    for b in found:
        if b["section"].upper().startswith("CONSENT AGENDA") and not b["number"]:
            text = " ".join(b["title"][1:] + b["other"])
            consent |= _consent_numbers(text)
            m = re.search(rf"motion was made by {TITLES} (\w+), seconded by {TITLES} (\w+)", text, re.I)
            if m:
                mover, seconder = (next((n for n in attendance if _surname(n) == g.lower()), "") for g in m.groups())

    items, skipped_actions = [], 0
    for b in found:
        if not b["number"] and not b["vote"]:
            skipped_actions += b["actions"]          # ceremonies, messages, memoranda: no vote taken
            continue
        title = _clean(" ".join(b["title"]), 700)
        record = {"number": b["number"], "title": title if b["number"] else heading_case(title),
                  "type": "Election" if not b["number"] else _kind(title), "section": b["section"]}
        sponsor = next((o for o in b["other"] if re.match(rf"^\({TITLES} \w+\)$", o)), "")
        if sponsor:
            record["sponsor"] = sponsor.strip("()")
        try:
            if b["actions"] > 1 or len(b["vote"]) > 1:
                raise Unread("more than one action or vote on this item")
            if b["action"]:
                action = _clean(b["action"][0], 600)
                record["action_text"] = action
                record["result"] = outcome(action)
            elif b["vote"]:
                raise Unread("a vote with no recorded action")
            else:
                record["note"] = _clean(" ".join(o for o in b["other"] if o != sponsor), 300)
            if b["vote"]:
                record["tally"], record["votes"] = votes_from(b["vote"][0], attendance)
                record["votes_from"] = "tally"
            base = re.match(r"\d+", b["number"] or "x")
            if base and base.group(0) in consent:
                record["consent"] = True
                if mover and record.get("result"):
                    record["mover"], record["seconder"] = mover, seconder
                if record.get("result") == "Approved" and not b["vote"]:
                    record["unanimous"] = True
        except Unread as exc:
            record.update({"unread": True, "problem": str(exc), "raw": _clean(" ".join(b["action"] + b["vote"]), 600)})
        items.append({k: v for k, v in record.items() if v not in ("", None, {})})

    total_actions = sum(l.startswith("ACTION:") for l in lines)
    return {
        "id": int(ident), "date": date, "time": time, "body": body,
        "location": " ".join(l for l in lines[3:6] if "Center" in l or "Room" in l),
        "page_url": sidecar.get("url", ""), "minutes_url": sidecar.get("url", ""),
        "attendance": attendance, "notes": notes, "items": items, "source": "action agenda",
        "_outcome_lines": total_actions - skipped_actions,
    }
