"""Watch autopilot-master.log and pop a topmost Windows dialog on milestones.

Runs detached; tails the log. Only significant events pop a dialog:
round completion, chain success, and errors. All user-facing text is
Chinese. The dialog is a topmost WinForms form (MessageBox can't be
topmost); the PowerShell payload is passed via -EncodedCommand so
Chinese text survives without temp files or quoting issues.
"""
import base64
import json
import re
import subprocess
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
LOG = ROOT / "runs" / "autopilot-master.log"
STATE = ROOT / "runs" / "autopilot-state.json"
POLL = 15

RULES = [
    (re.compile(r"chain r(\d+) done: score=([-\d.]+) reach=([\d.]+)"),
     lambda m: f"第 {m.group(1)} 轮训练完成\nscore={m.group(2)}  reach={m.group(3)} m"),
    (re.compile(r"CHAIN SUCCESS"),
     lambda m: "训练完成！\n机器人已爬完全梯，10 分钟后自动关机"),
    (re.compile(r"(chain|ankle) tick error: (.*)"),
     lambda m: f"{m.group(1)} 轨编排出错\n{m.group(2)}"),
    (re.compile(r"r(\d+): no result json; retrying same round"),
     lambda m: f"第 {m.group(1)} 轮没有产出结果，将重试"),
    (re.compile(r"ankle r(\d+): no result json; retrying"),
     lambda m: f"踝足第 {m.group(1)} 轮没有产出结果，将重试"),
    (re.compile(r"(r\d+|ankle r\d+) train timeout; killing"),
     lambda m: f"{m.group(1)} 训练超时，已终止并将重试"),
    (re.compile(r"(r\d+): probe timeout; killing"),
     lambda m: f"{m.group(1)} 探针超时，已终止"),
    (re.compile(r"master autopilot exit"),
     lambda m: "编排器已退出"),
]

TITLE = "六足爬楼训练"

# Topmost WinForms dialog. $Msg / $Title are substituted by notify().
PS_TEMPLATE = r"""
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$lbl = New-Object System.Windows.Forms.Label
$lbl.Text = $Msg
$lbl.AutoSize = $true
$lbl.MaximumSize = New-Object System.Drawing.Size(520, 0)
$lbl.Font = New-Object System.Drawing.Font('Microsoft YaHei', 10)
$f = New-Object System.Windows.Forms.Form
$f.Text = $Title
$f.TopMost = $true
$f.FormBorderStyle = 'FixedDialog'
$f.StartPosition = 'CenterScreen'
$f.MaximizeBox = $false
$f.MinimizeBox = $false
$f.AutoSize = $true
$f.AutoSizeMode = 'GrowAndShrink'
$f.Padding = New-Object System.Windows.Forms.Padding(18, 14, 18, 14)
$f.Controls.Add($lbl)
$btn = New-Object System.Windows.Forms.Button
$btn.Text = '确定'
$btn.DialogResult = [System.Windows.Forms.DialogResult]::OK
$btn.Font = $lbl.Font
$f.Controls.Add($btn)
$f.AcceptButton = $btn
$btn.Location = New-Object System.Drawing.Point(18, $lbl.Height + 26)
$f.ClientSize = New-Object System.Drawing.Size(556, $lbl.Height + 70)
[void]$f.ShowDialog()
"""


def notify(title, text):
    # Build the script with the message embedded as a PowerShell
    # single-quoted string (escape embedded single quotes by doubling).
    safe = text.replace("'", "''")
    script = (f"$Title = '{title}'\n$Msg = '{safe}'\n"
              + PS_TEMPLATE)
    enc = base64.b64encode(script.encode("utf-16-le")).decode("ascii")
    subprocess.Popen(
        ["powershell", "-NoProfile", "-WindowStyle", "Hidden",
         "-EncodedCommand", enc],
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def progress_snapshot():
    """Best-effort one-line status from state file."""
    try:
        st = json.loads(STATE.read_text(encoding="utf-8"))
        ch = st.get("chain", {})
        warm = len(ch.get("warm") or [])
        return f"当前：第 {ch.get('round')} 轮，暖身链 {warm} 段"
    except Exception:
        return ""


def describe(line):
    for pat, fmt in RULES:
        m = pat.search(line)
        if m:
            return fmt(m)
    return line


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
                    for pat, fmt in RULES:
                        m = pat.search(line)
                        if m:
                            snap = progress_snapshot()
                            text = fmt(m)
                            if snap and "CHAIN" not in line:
                                text += f"\n\n{snap}"
                            notify(TITLE, text)
                            break
        except FileNotFoundError:
            pass
        except Exception:
            pass
        time.sleep(POLL)


if __name__ == "__main__":
    main()
