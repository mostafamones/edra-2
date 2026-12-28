"""App labels select clients. Platform labels narrow the native build matrix."""
import json
import os
from pathlib import Path


def select(labels):
    apps = [app for app in ("staff", "student") if f"mobile:{app}" in labels]
    platforms = [os_name for os_name in ("android", "ios") if f"mobile:{os_name}" in labels]
    if platforms and not apps:
        apps = ["staff", "student"]
    if apps and not platforms:
        platforms = ["android", "ios"]
    return dict(apps=apps, staff="staff" in apps, student="student" in apps,
                android="android" in platforms, ios="ios" in platforms)


if __name__ == "__main__":
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    labels = {item["name"].lower() for item in event["pull_request"]["labels"]}
    with open(os.environ["GITHUB_OUTPUT"], "a") as output:
        for key, value in select(labels).items():
            print(f"{key}={json.dumps(value)}", file=output)
