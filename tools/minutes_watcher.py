"""Watches data/inbox/ and publishes what you've saved.

When a new action agenda lands (the userscript saves it as you open it), this runs the importer.
If everything was read cleanly it commits the new votes and pushes, and the site redeploys; you hear
nothing. If something needs review, or the push fails, it shows a notification instead.

Run by launchd (see tools/minutes_setup.py); by hand: python3 tools/minutes_watcher.py [--once]
"""
from __future__ import annotations

import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INBOX = ROOT / "data" / "inbox"
PUBLISHED = ["data/agendas", "data/agendas.json", "data/minutes"]
POLL, SETTLE = 15, 5  # seconds


def notify(text: str) -> None:
    safe = text.replace('"', "'")
    try:
        subprocess.run(["osascript", "-e", f'display notification "{safe}" with title "FL-officials"'], check=False)
    except FileNotFoundError:  # not on a Mac: the log line is enough
        print("notice:", text, flush=True)


def fingerprint() -> tuple:
    return tuple(sorted((p.name, p.stat().st_mtime_ns) for p in INBOX.glob("*-MADA-*.html")))


def git(*args: str) -> subprocess.CompletedProcess:
    return subprocess.run(["git", "-C", str(ROOT), *args], capture_output=True, text=True)


def publish() -> None:
    git("add", *[p for p in PUBLISHED if (ROOT / p).exists()])
    if git("diff", "--cached", "--quiet").returncode == 0:
        return
    done = git("commit", "-m", "Add commission minutes saved from the browser")
    pushed = git("pull", "--rebase", "--autostash") if done.returncode == 0 else done
    if pushed.returncode == 0:
        pushed = git("push")
    if pushed.returncode != 0:
        notify("Minutes were imported but couldn't be pushed. Run git push in FL-officials.")
        print(pushed.stderr, file=sys.stderr, flush=True)
    else:
        print("pushed", flush=True)


def run_import(last_waiting: set) -> set:
    result = subprocess.run([sys.executable, str(ROOT / "tools" / "import_minutes.py")], capture_output=True, text=True, cwd=ROOT)
    print(result.stdout.strip(), flush=True)
    if result.returncode == 0:
        publish()
    elif result.returncode == 2:
        publish()  # meetings that read cleanly still go out; the rest wait for review
        notify("Some minutes need review: see data/inbox/review.json.")
    elif result.returncode == 3:
        waiting = {p.name for p in INBOX.glob("*-MADA-*.html")}
        if waiting - last_waiting:
            notify(f"{len(waiting)} meeting(s) saved. They'll be imported once the reader is built.")
        return waiting
    else:
        notify("The minutes importer stopped with an error. Check the watcher log.")
        print(result.stderr, file=sys.stderr, flush=True)
    return last_waiting


def main(argv: list[str] | None = None) -> int:
    once = "--once" in (argv if argv is not None else sys.argv[1:])
    INBOX.mkdir(parents=True, exist_ok=True)
    seen, waiting = None, set()  # pages already waiting are handled on the first pass
    while True:
        now = fingerprint()
        if now != seen and now:
            time.sleep(SETTLE)  # let a batch of tabs finish saving
            now = fingerprint()
            waiting = run_import(waiting)
        seen = now
        if once:
            return 0
        time.sleep(POLL)


if __name__ == "__main__":
    sys.exit(main())
