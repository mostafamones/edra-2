"""App labels select the JavaScript mobile client checks."""
import json
import os
from pathlib import Path


def select(labels):
    apps = [app for app in ("staff", "student") if f"mobile:{app}" in labels]
    return dict(apps=apps, staff="staff" in apps, student="student" in apps)


if __name__ == "__main__":
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    labels = {item["name"].lower() for item in event["pull_request"]["labels"]}
    with open(os.environ["GITHUB_OUTPUT"], "a") as output:
        for key, value in select(labels).items():
            print(f"{key}={json.dumps(value)}", file=output)
