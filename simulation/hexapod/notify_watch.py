"""Watch autopilot-master.log and pop a Windows message box on milestones.

Runs detached; tails the log, and for each new line matching a milestone
pattern spawns a PowerShell MessageBox (stays on screen until dismissed).
"""
import json
import re
import subprocess
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
LOG = ROOT / "runs" / "autopilot-master.log"
STATE = ROOT / "runs" / "autopilot-state.json"
POLL = 15

PATTERNS = [
    re.compile(r"chain r\d+ done"),
    re.compile(r"reach probe climb"),
    re.compile(r"froze .+@"),
    re.compile(r"CHAIN SUCCESS"),
    re.compile(r"tick error"),
    re.compile(r"no result json"),
    re.compile(r"timeout; killing"),
    re.compile(r"ankle r\d+ done"),
    re.compile(r"master autopilot exit"),
]


def notify(title, text):
    # Escape single quotes for the PowerShell single-quoted string.
    safe = text.replace("'", "''")
    ps = ("Add-Type -AssemblyName System.Windows.Forms; "
          f"[System.Windows.Forms.MessageBox]::Show('{safe}','{title}',"
          "'OK','Information') | Out-Null")
    subprocess.Popen(
        ["powershell", "-NoProfile", "-WindowStyle", "Hidden", "-Command", ps],
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def progress_snapshot():
    """Best-effort one-line status from state + latest result files."""
    try:
        st = json.loads(STATE.read_text(encoding="utf-8"))
        ch = st.get("chain", {})
        warm = len(ch.get("warm") or [])
        return f"round r{ch.get('round')} warm={warm} phase={ch.get('phase')}"
    except Exception:
        return ""


def main():
    pos = LOG.stat().st_size if LOG.exists() else 0
    while True:
        try:
            size = LOG.stat().st_size
            if size < pos:  # log rotated/truncated
                pos = 0
            if size > pos:
                with open(LOG, "r", encoding="utf-8", errors="replace") as f:
                    f.seek(pos)
                    chunk = f.read()
                    pos = f.tell()
                for line in chunk.splitlines():
                    line = line.strip()
                    if not line:
                        continue
                    if any(p.search(line) for p in PATTERNS):
                        snap = progress_snapshot()
                        notify("Hexapod 训练", f"{line}\n{snap}" if snap else line)
        except FileNotFoundError:
            pass
        except Exception:
            pass
        time.sleep(POLL)


if __name__ == "__main__":
    main()
