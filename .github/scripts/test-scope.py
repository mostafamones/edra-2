"""Exercise label combinations and the actual Git diff used by the CI selector."""
import itertools
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

HERE = Path(__file__).resolve().parent


class ScopeTests(unittest.TestCase):
    def test_mobile_matrix(self):
        with tempfile.TemporaryDirectory() as tmp:
            event, output = Path(tmp, "event"), Path(tmp, "output")
            for flags in itertools.product([False, True], repeat=4):
                staff, student, android, ios = flags
                names = ["staff", "student", "android", "ios"]
                labels = [{"name": "mobile:" + key} for key, on in zip(names, flags) if on]
                labels.append({"name": "area:mobile"})
                event.write_text(json.dumps({"pull_request": {"labels": labels}}))
                output.write_text("")
                subprocess.run(["python3", HERE / "mobile-scope.py"], check=True,
                               env=dict(os.environ, GITHUB_EVENT_PATH=str(event), GITHUB_OUTPUT=str(output)))
                actual = {k: json.loads(v) for k, v in
                          (line.split("=", 1) for line in output.read_text().splitlines())}
                expected = {key: any(flags) and (on or not other) for key, on, other in
                            zip(names, flags, [student, staff, ios, android])}
                expected["apps"] = [app for app in names[:2] if expected[app]]
                self.assertEqual(actual, expected, flags)

    def test_changed_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            def git(*args):
                return subprocess.check_output(["git", "-c", "user.name=CI", "-c", "user.email=ci@example.invalid",
                                                *args], cwd=tmp, text=True).strip()

            git("init", "-q")
            git("commit", "-qm", "base", "--allow-empty")
            for name, scopes in [
                ("web/src/module/README.md", set()),
                ("mobile/student/src/App.tsx", set()),
                (".github/workflows/mobile.yml", set()),
                ("web/e2e/student-portal.spec.ts", {"student"}),
                ("web/supabase/functions/test/index.ts", {"edge"}),
                ("web/supabase/tests/test.sql", {"database"}),
                ("web/supabase/migrations/1_change.sql", {"database", "attendance"}),
            ]:
                path = Path(tmp, name)
                path.parent.mkdir(parents=True, exist_ok=True)
                path.touch()
                git("add", name)
                git("commit", "-qm", name)
                output = Path(tmp, "output")
                output.write_text("")
                subprocess.run(["bash", HERE / "detect-ci-scope.sh"], cwd=tmp, check=True,
                               env=dict(os.environ, GITHUB_OUTPUT=str(output), BASE_SHA="HEAD^", HEAD_SHA="HEAD",
                                        GITHUB_EVENT_NAME="pull_request"), stdout=subprocess.DEVNULL)
                self.assertEqual({line[4:-5] for line in output.read_text().splitlines()
                                  if line.endswith("=true")}, scopes, name)


unittest.main()
