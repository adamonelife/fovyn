"""Exercise actual Android UI on a fresh disposable emulator.

Baseline uses the published APK without credentials. Candidate uses a generated
debug APK with exact checkout web code and an isolated synthetic auth fixture;
no real credentials, production network calls, uploads or Health Connect writes.
The absent Samsung exporter limits real health checks to empty/permission/error.
"""

import json
import os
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
REPORT = {"baseline": BASELINE, "productionAccountUsed": False, "uploadsEnabled": False,
          "syntheticFixture": not BASELINE}
SLOW_EMULATOR = os.environ.get("SOFTWARE_EMULATION") == "true"


def adb(*args, timeout=None, check=True):
    if timeout is None:
        timeout = 60 if SLOW_EMULATOR else 15
    return subprocess.run(["adb", *args], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                          timeout=timeout, check=check).stdout


def nodes():
    try:
        adb("shell", "uiautomator", "dump", "--compressed", "/sdcard/fovyn-smoke.xml", timeout=60 if SLOW_EMULATOR else 12)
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


def tap_node(n):
    coords = [int(x) for x in re.findall(r"\d+", n.attrib.get("bounds", ""))]
    if n.attrib.get("enabled") == "false" or len(coords) != 4:
        return False
    x0, y0, x1, y1 = coords
    if x1 <= x0 or y1 <= y0:
        return False
    adb("shell", "input", "tap", str((x0 + x1) // 2), str((y0 + y1) // 2))
    return True


def click(items, pattern):
    for n in items:
        if any(re.fullmatch(pattern, n.attrib.get(a, ""), re.I) for a in ("text", "content-desc")) and tap_node(n):
            return True
    return False


def startup(label, expected="login", recover=False):
    deadline = time.monotonic() + (300 if SLOW_EMULATOR else 120)
    texts = []
    xml = b""
    state = "unclassified"
    recovered = False
    while time.monotonic() < deadline:
        items, xml = nodes()
        texts = phrases(items)
        s = " ".join(texts).lower()
        if "sign in to fovyn" in s or ("sign in" in s and "password" in s and "email" in s):
            state = "signed-out login visible"
            if expected == "login":
                break
        if all(word in s for word in ("training", "weekly", "nutrition", "reading")):
            state = "authenticated interface visible"
            if expected == "home":
                break
        if any(p in s for p in ("couldn’t start", "couldn't start", "couldn’t restore", "couldn't restore",
                                "could not load", "secure sign-in requires", "secure connection")):
            state = "explicit startup error"
            if recover and not recovered:
                capture(f"{label}-initial-error", xml)
                recovered = click(items, r"(?:Continue to |Go to )?Sign in(?: again)?")
                if recovered:
                    time.sleep(2)
                    continue
            break
        if "loading fovyn" in s:
            state = "still loading"
        time.sleep(2)
    REPORT[label] = {"state": state, "visibleText": texts, "signInRecoveryUsed": recovered}
    print(f"{label}: {state}", flush=True)
    capture(label, xml)
    return state


def open_health():
    # V2.2 toolbar or V2.2.1 native accessibility action, not an exported Intent.
    items, _ = nodes()
    if BASELINE:
        return click(items, r"Health Connect|Health Connect (status|settings)|Open Health Connect(?: status)?|(?:♥\s*)?Health")
    if not click(items, r"More"):
        return False
    time.sleep(1)
    items, _ = nodes()
    if not click(items, r"Account"):
        return False
    for _ in range(18):
        items, _ = nodes()
        # Enter via the explicit permission action; it opens the same native
        # panel without pre-starting Check Data, allowing us to test the button.
        if click(items, r"Review device permissions"):
            return True
        adb("shell", "input", "swipe", "350", "1100", "350", "300", "400")
        time.sleep(1)
    return False


def sign_in_fixture():
    # These values are synthetic only and the fixture blocks every live request.
    items, _ = nodes()
    fields = [n for n in items if n.attrib.get("class") == "android.widget.EditText"]
    if len(fields) < 2 or not tap_node(fields[0]):
        return False
    adb("shell", "input", "text", "runtime-test@example.invalid")
    items, _ = nodes()
    fields = [n for n in items if n.attrib.get("class") == "android.widget.EditText"]
    if len(fields) < 2 or not tap_node(fields[1]):
        return False
    adb("shell", "input", "text", "SyntheticOnly2026")
    adb("shell", "input", "keyevent", "KEYCODE_BACK")
    items, _ = nodes()
    return click(items, r"Sign in")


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
    deadline = time.monotonic() + (120 if SLOW_EMULATOR else 35)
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
    deadline = time.monotonic() + (240 if SLOW_EMULATOR else 85)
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
    # Hosted TCG successfully boots but dexopt/install can take minutes. Leave
    # production startup deadlines untouched; only extend host-side ADB waits.
    adb("install", "-r", APK, timeout=300 if SLOW_EMULATOR else 90)
    adb("shell", "am", "start", "-W", "-n", ACTIVITY, timeout=120 if SLOW_EMULATOR else 30)
    cold = startup("cold-start", recover=not BASELINE)
    adb("shell", "input", "keyevent", "KEYCODE_HOME")
    time.sleep(1)
    adb("shell", "am", "start", "-W", "-n", ACTIVITY)
    warm = startup("warm-start", recover=not BASELINE)
    if BASELINE:
        check_health()
        return
    if cold != "signed-out login visible" or warm != "signed-out login visible":
        raise RuntimeError("Fresh and warm startup must show login")
    items, _ = nodes()
    REPORT["healthHiddenWhileSignedOut"] = not any(re.search(r"health connect|open health|♥\s*health", t, re.I) for t in phrases(items))
    if not REPORT["healthHiddenWhileSignedOut"]:
        raise RuntimeError("Health controls exposed while signed out")
    if not sign_in_fixture():
        raise RuntimeError("Could not enter and submit synthetic credentials")
    if startup("synthetic-sign-in", expected="home") != "authenticated interface visible":
        raise RuntimeError("Synthetic sign-in did not reach authenticated interface")
    adb("shell", "am", "force-stop", PKG)
    adb("shell", "am", "start", "-W", "-n", ACTIVITY)
    if startup("restored-session", expected="home") != "authenticated interface visible":
        raise RuntimeError("Native encrypted session did not survive process restart")
    health = check_health()
    adb("shell", "am", "force-stop", PKG)
    # Seed a synthetically expired session into the actual native encrypted
    # store using the debug-only fixture marker; no app data is cleared.
    adb("shell", "run-as", PKG, "touch", "files/fovyn-runtime-expired")
    adb("shell", "am", "start", "-W", "-n", ACTIVITY)
    expired = startup("expired-session", recover=True)
    REPORT["candidateAcceptance"] = expired == "signed-out login visible" and health
    if not REPORT["candidateAcceptance"]:
        raise RuntimeError("Candidate failed expired session recovery or terminal health checks")


try:
    main()
finally:
    # Filter local logs to app diagnostic and Android runtime tags; do not use
    # authenticated accounts, record payloads, or unfiltered system logs.
    try:
        logs = adb("logcat", "-d", "-v", "brief", "FovynHealth:I", "FovynStartup:I", "FovynNativeAuth:D",
                   "FovynAuthDiagnostic:I", "FovynHealthCheck:I", "AndroidRuntime:E", "*:S")
        (OUT / "app-diagnostics.txt").write_bytes(logs)
    except subprocess.SubprocessError:
        pass
    (OUT / "report.json").write_text(json.dumps(REPORT, indent=2))
    print(json.dumps(REPORT), flush=True)
