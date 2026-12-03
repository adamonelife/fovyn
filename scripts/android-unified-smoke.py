"""Exercise actual Android UI on a fresh, signed-out disposable emulator.

Never enter credentials, enable unified uploads, or write Health Connect data.
The absent Samsung exporter/real account limits the result to login-surface
launch and empty/permission/error health states. Baseline is observational;
candidate rejects perpetual loading, crashes, and a missing data-check result.
"""

import json
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path

APK, BASELINE_TEXT, OUT = sys.argv[1:]
BASELINE = BASELINE_TEXT.lower() == "true"
OUT = Path(OUT)
OUT.mkdir(parents=True, exist_ok=True)
PKG = "com.fovyn.app"
ACTIVITY = PKG + "/com.fovyn.health.UnifiedActivity"
REPORT = {"baseline": BASELINE, "productionAccountUsed": False, "uploadsEnabled": False}


def adb(*args, timeout=15, check=True):
    return subprocess.run(["adb", *args], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                          timeout=timeout, check=check).stdout


def nodes():
    try:
        adb("shell", "uiautomator", "dump", "--compressed", "/sdcard/fovyn-smoke.xml", timeout=12)
        xml = adb("exec-out", "cat", "/sdcard/fovyn-smoke.xml")
        return list(ET.fromstring(xml).iter("node")), xml
    except (ET.ParseError, subprocess.SubprocessError):
        return [], b""


def phrases(items):
    return [value for n in items for attr in ("text", "content-desc")
            if (value := n.attrib.get(attr, "").strip())]


def capture(label, xml=None):
    if xml is None:
        _, xml = nodes()
    if xml:
        (OUT / f"{label}.xml").write_bytes(xml)
    (OUT / f"{label}.png").write_bytes(adb("exec-out", "screencap", "-p"))


def click(items, pattern):
    for n in items:
        if any(re.fullmatch(pattern, n.attrib.get(a, ""), re.I) for a in ("text", "content-desc")):
            coords = [int(x) for x in re.findall(r"\d+", n.attrib.get("bounds", ""))]
            if n.attrib.get("enabled") == "false" or len(coords) != 4:
                continue
            x0, y0, x1, y1 = coords
            adb("shell", "input", "tap", str((x0 + x1) // 2), str((y0 + y1) // 2))
            return True
    return False


def startup(label):
    deadline = time.monotonic() + 75
    texts = []
    xml = b""
    state = "unclassified"
    while time.monotonic() < deadline:
        items, xml = nodes()
        texts = phrases(items)
        s = " ".join(texts).lower()
        if "sign in to fovyn" in s or ("sign in" in s and "password" in s and "email" in s):
            state = "signed-out login visible"
            break
        if any(p in s for p in ("couldn’t start", "couldn't start", "couldn’t restore", "couldn't restore",
                                "could not load", "secure sign-in requires", "secure connection")):
            state = "explicit startup error"
            break
        if "loading fovyn" in s:
            state = "still loading"
        time.sleep(2)
    REPORT[label] = {"state": state, "visibleText": texts}
    print(f"{label}: {state}", flush=True)
    capture(label, xml)
    return state


def open_health():
    # V2.2 toolbar or V2.2.1 native accessibility action, not an exported Intent.
    items, _ = nodes()
    return click(items, r"Health Connect|Health Connect (status|settings)|Open Health Connect(?: status)?|(?:♥\s*)?Health")


def check_health():
    actual_permissions = {}
    for p in ("STEPS", "ACTIVE_CALORIES_BURNED", "TOTAL_CALORIES_BURNED", "EXERCISE", "SLEEP", "HEART_RATE", "DISTANCE"):
        permission = f"android.permission.health.READ_{p}"
        grant = adb("shell", "pm", "grant", PKG, permission, check=False).decode(errors="replace").strip()
        # pm grant does not guarantee that Health Connect considers it granted;
        # the panel's real permission status is separately captured.
        actual_permissions[p] = grant or "pm grant returned no text"
    REPORT["emulatorPermissionRequests"] = actual_permissions
    if not open_health():
        REPORT["health"] = {"state": "native Health Connect action not found"}
        capture("health-action-missing")
        return False
    time.sleep(2)
    capture("health-initial")
    deadline = time.monotonic() + 35
    clicked = False
    while time.monotonic() < deadline:
        items, xml = nodes()
        texts = phrases(items)
        if "health connect unavailable" in " ".join(texts).lower():
            REPORT["health"] = {"state": "explicit unavailable", "visibleText": texts}
            capture("health-unavailable", xml)
            return True
        if click(items, r"Check data(?: access \(no upload\))?"):
            clicked = True
            break
        adb("shell", "input", "swipe", "350", "850", "350", "350", "400")
        time.sleep(1)
    REPORT["checkActionInvoked"] = clicked
    if not clicked:
        REPORT["health"] = {"state": "check action disabled or missing", "visibleText": texts}
        capture("health-check-missing", xml)
        return False
    # Give the candidate's bounded independent reads room to complete. Scroll
    # only downward to find the legacy V2.2 status beneath its technical panel.
    deadline = time.monotonic() + 85
    state = "no terminal result"
    while time.monotonic() < deadline:
        items, xml = nodes()
        texts = phrases(items)
        text = " ".join(texts).lower()
        if "read-only check passed" in text:
            state = "legacy read-only result"
            break
        if "data available" in text and "no records available" not in text:
            state = "data available"
            break
        if "no records available" in text:
            state = "no records available"
            break
        if "health connect error" in text or "health connect read failed" in text:
            state = "explicit Health Connect error"
            break
        if "permissions required" in text and "checking data" not in text:
            state = "permissions required"
            break
        if BASELINE:
            adb("shell", "input", "swipe", "350", "850", "350", "350", "300")
        time.sleep(2)
    REPORT["health"] = {"state": state, "visibleText": texts}
    print(f"health: {state}", flush=True)
    capture("health-result", xml)
    return state != "no terminal result"


def main():
    # Clean, job-specific AVD; this is never the user's physical phone.
    print(adb("shell", "getprop", "ro.build.version.release").decode().strip())
    adb("shell", "wm", "size", "720x1440")
    adb("shell", "wm", "density", "320")
    adb("logcat", "-c")
    adb("install", "-r", APK, timeout=60)
    adb("shell", "am", "start", "-W", "-n", ACTIVITY)
    cold = startup("cold-start")
    adb("shell", "input", "keyevent", "KEYCODE_HOME")
    time.sleep(1)
    adb("shell", "am", "start", "-W", "-n", ACTIVITY)
    warm = startup("warm-start")
    health = check_health()
    REPORT["candidateAcceptance"] = cold == warm == "signed-out login visible" and health
    if not BASELINE and not REPORT["candidateAcceptance"]:
        raise RuntimeError("Candidate did not meet signed-out runtime/terminal health UI checks")


try:
    main()
finally:
    # Filter local logs to app diagnostic and Android runtime tags; do not use
    # authenticated accounts, record payloads, or unfiltered system logs.
    try:
        logs = adb("logcat", "-d", "-v", "brief", "FovynHealth:I", "FovynStartup:I", "AndroidRuntime:E", "*:S")
        (OUT / "app-diagnostics.txt").write_bytes(logs)
    except subprocess.SubprocessError:
        pass
    (OUT / "report.json").write_text(json.dumps(REPORT, indent=2))
    print(json.dumps(REPORT), flush=True)
