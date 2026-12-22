"""Exercise older code paths in disposable UI tests, never in the app project."""
import os
import re
import subprocess
from pathlib import Path


def ui_test_target():
    # Xcode 27 ships an XCTest runner built for 17+. Keep this setting
    # isolated from the application that the runner launches.
    sdk = subprocess.check_output(
        ["xcrun", "--sdk", "iphonesimulator", "--show-sdk-version"], text=True)
    return "17.0" if int(sdk.split(".")[0]) >= 27 else "16.0"


def use_ipados16_fallbacks(copy: Path):
    if os.environ.get("SHANGAN_TEST_IPADOS16") != "1":
        return
    source = Path(__file__).resolve().parents[1] / "Shangan"
    if copy.resolve() == source.resolve():
        raise ValueError("Requires an isolated simulator copy")
    print("Testing iPadOS 16.0 branches on the installed simulator runtime", flush=True)
    for path in copy.glob("*.swift"):
        # Keep compiler availability checks intact. Select the older branch at
        # runtime without adding a feature flag to the shipped application.
        text = path.read_text()
        updated = re.sub(r"#available\(iOS (?:16\.4|17\.0|18\.0|26),", "#available(iOS 99.0,", text)
        if text != updated:
            path.write_text(updated)
