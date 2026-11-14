"""Watch autopilot-master.log and push progress to the taskbar queue.

Runs detached; tails the log. Milestone events are POSTed to the
ts-assistant chat-proxy /api/taskbar-notify endpoint, which lands them in
the custom taskbar's notification queue (no popup at all). If chat-proxy
is unreachable we fall back to a WinRT toast so events are not lost.
All user-facing text is Chinese.
"""
import base64
import json
import re
import subprocess
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
LOG = ROOT / "runs" / "autopilot-master.log"
STATE = ROOT / "runs" / "master-state.json"
POLL = 15

RULES = [
    (re.compile(r"chain r(\d+) done: score=([-\d.]+) reach=([\d.]+)"),
     lambda m: f"第 {m.group(1)} 轮训练完成\nscore={m.group(2)}  reach={m.group(3)} m"),
    (re.compile(r"CHAIN SUCCESS"),
     lambda m: "训练完成！\n机器人已爬完全梯"),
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
    (re.compile(r"CHECKPOINT r(\d+): paused"),
     lambda m: f"第 {m.group(1)} 轮到检查点，训练已暂停\n请看最新视频，没问题回复「继续」"),
    (re.compile(r"master autopilot exit"),
     lambda m: "编排器已退出"),
]

TITLE = "六足爬楼训练"

# WinRT toast -> taskbar Action Center queue. $Title/$MsgLines are
# substituted by notify(); each message line becomes a <text> node.
PS_TEMPLATE = r"""
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$texts = ''
foreach ($ln in $MsgLines) {
  $esc = [System.Security.SecurityElement]::Escape($ln)
  $texts += "<text>$esc</text>"
}
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml("<toast><visual><binding template=`"ToastGeneric`"><text>$Title</text>$texts</binding></visual></toast>")
$toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
$appid = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appid).Show($toast)
"""


def _ps_quote(value):
    return "'" + value.replace("'", "''") + "'"


TASKBAR_API = "http://127.0.0.1:8787/api/taskbar-notify"


def _toast(title, text):
    lines = [ln for ln in text.splitlines() if ln.strip()][:4]
    script = (f"$Title = {_ps_quote(title)}\n"
              f"$MsgLines = @({', '.join(_ps_quote(ln) for ln in lines)})\n"
              + PS_TEMPLATE)
    enc = base64.b64encode(script.encode("utf-16-le")).decode("ascii")
    subprocess.Popen(
        ["powershell", "-NoProfile", "-WindowStyle", "Hidden",
         "-EncodedCommand", enc],
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def _latest_reach_video():
    vids = sorted((ROOT / "runs").glob("*-reach.mp4"),
                  key=lambda p: p.stat().st_mtime)
    return str(vids[-1]) if vids else None


def notify(title, text, path=None):
    """Primary: taskbar notice queue via chat-proxy. Fallback: toast."""
    body = f"【{title}】{text}".replace("\n", " / ")[:200]
    payload = {"text": body}
    if path:
        payload["path"] = path
    try:
        req = urllib.request.Request(
            TASKBAR_API, data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"}, method="POST")
        urllib.request.urlopen(req, timeout=5).read()
        return
    except Exception:
        _toast(title, text)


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
                            # Round-done and checkpoint events carry the
                            # newest reach video so the taskbar entry can
                            # open it directly.
                            vpath = None
                            if re.search(r"chain r\d+ done", line) \
                                    or "CHECKPOINT" in line:
                                vpath = _latest_reach_video()
                            notify(TITLE, text, vpath)
                            break
        except FileNotFoundError:
            pass
        except Exception:
            pass
        time.sleep(POLL)


if __name__ == "__main__":
    main()
