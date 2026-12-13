"""Set up saving minutes from your browser (macOS). Run once: python3 tools/minutes_setup.py

It:
  1. creates data/inbox/ and a secret token (kept in ~/.fl-officials/, outside the repository);
  2. starts the receiver (127.0.0.1 only) and the inbox watcher, and has them start again at login;
  3. puts an "Open Missing Meetings" app in ~/Applications for your Dock;
  4. copies your token to the clipboard and opens the userscript's install page (it updates itself
     from GitHub; Tampermonkey asks for the token once).

Run it again any time: it replaces what it set up and keeps the token. To remove everything:
python3 tools/minutes_setup.py --remove        New token: python3 tools/minutes_setup.py --new-token
"""
from __future__ import annotations

import os
import plistlib
import secrets
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
from minutes_capture import CONFIG_DIR, INBOX, PORT, TOKEN_FILE  # noqa: E402

AGENTS = Path.home() / "Library" / "LaunchAgents"
LOGS = Path.home() / "Library" / "Logs"
APP = Path.home() / "Applications" / "Open Missing Meetings.app"
INSTALL_URL = "https://raw.githubusercontent.com/Sk-skipper/FL-officials/main/tools/minutes.user.js"
JOBS = {"com.fl-officials.minutes-capture": "minutes_capture.py", "com.fl-officials.minutes-watcher": "minutes_watcher.py"}


def launchctl(*args: str) -> None:
    subprocess.run(["launchctl", *args], capture_output=True)


def remove() -> None:
    uid = os.getuid()
    for label in JOBS:
        launchctl("bootout", f"gui/{uid}/{label}")
        (AGENTS / f"{label}.plist").unlink(missing_ok=True)
    if APP.exists():
        subprocess.run(["rm", "-rf", str(APP)])
    print("Removed the receiver, the watcher and the Open Missing Meetings app. The token and the inbox were kept.")


def install_jobs() -> None:
    AGENTS.mkdir(parents=True, exist_ok=True)
    LOGS.mkdir(parents=True, exist_ok=True)
    uid = os.getuid()
    env = {"HOME": str(Path.home()), "PATH": "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin", "PYTHONUNBUFFERED": "1"}
    for label, script in JOBS.items():
        plist = {
            "Label": label,
            "ProgramArguments": [sys.executable, str(ROOT / "tools" / script)],
            "WorkingDirectory": str(ROOT),
            "EnvironmentVariables": env,
            "RunAtLoad": True,
            "KeepAlive": True,
            "StandardOutPath": str(LOGS / f"{label}.log"),
            "StandardErrorPath": str(LOGS / f"{label}.log"),
        }
        path = AGENTS / f"{label}.plist"
        launchctl("bootout", f"gui/{uid}/{label}")
        path.write_bytes(plistlib.dumps(plist))
        launchctl("bootstrap", f"gui/{uid}", str(path))


def install_app() -> bool:
    APP.parent.mkdir(parents=True, exist_ok=True)
    command = f"cd {ROOT.as_posix()!r} && {sys.executable!r} tools/open_missing.py"
    script = f'do shell script "{command.replace(chr(34), chr(92) + chr(34))}"'
    done = subprocess.run(["osacompile", "-o", str(APP), "-e", script], capture_output=True, text=True)
    return done.returncode == 0


def receiver_up() -> bool:
    for _ in range(10):
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/", timeout=2) as r:
                return r.status == 200
        except OSError:
            time.sleep(0.5)
    return False


def main() -> int:
    if sys.platform != "darwin":
        print("This setup is for macOS.")
        return 1
    if "--remove" in sys.argv:
        remove()
        return 0
    CONFIG_DIR.mkdir(mode=0o700, exist_ok=True)
    if "--new-token" in sys.argv and TOKEN_FILE.exists():
        TOKEN_FILE.unlink()
    if not TOKEN_FILE.exists():
        TOKEN_FILE.write_text(secrets.token_urlsafe(24) + "\n", encoding="utf-8")
        TOKEN_FILE.chmod(0o600)
    token = TOKEN_FILE.read_text(encoding="utf-8").strip()
    INBOX.mkdir(parents=True, exist_ok=True)
    install_jobs()
    app_ok = install_app()
    up = receiver_up()
    subprocess.run(["pbcopy"], input=token.encode(), check=False)
    if up:
        subprocess.run(["open", "-a", "Microsoft Edge", INSTALL_URL], check=False)
    print("\n".join([
        "",
        f"Receiver: {'running on 127.0.0.1:%d' % PORT if up else 'NOT answering - see ~/Library/Logs/com.fl-officials.minutes-capture.log'}",
        f"Watcher:  {'started' if up else 'check ~/Library/Logs/com.fl-officials.minutes-watcher.log'}",
        f"Dock app: {APP if app_ok else 'could not be created (osacompile failed)'}" + ("  <- drag it to your Dock" if app_ok else ""),
        "",
        "Userscript: Edge is opening the install page. Click Install (or Update) in Tampermonkey.",
        f"  If it didn't open: {INSTALL_URL}",
        "  It updates itself from GitHub from now on.",
        "",
        "Your token is on the clipboard. The first time you open a Legistar page, Tampermonkey asks for it:",
        "paste it (Cmd+V) and press OK. To see it again:  cat ~/.fl-officials/minutes-token",
    ]))
    return 0 if up else 1


if __name__ == "__main__":
    sys.exit(main())
