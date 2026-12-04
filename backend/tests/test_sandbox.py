"""The Docker sandbox, for real. Needs Docker running and the three images pulled.

Skipped unless you ask for them:
    OUTCODED_DOCKER_TESTS=1 pytest tests/test_sandbox.py
"""

import os

import pytest

from generator import sandbox

pytestmark = pytest.mark.skipif(
    os.environ.get("OUTCODED_DOCKER_TESTS") != "1" or not sandbox.docker_available(),
    reason="set OUTCODED_DOCKER_TESTS=1 (with Docker running) to run these",
)


def test_python_and_javascript_run():
    assert sandbox.run_snippet("python", "print(sum(x * x for x in range(4)))").stdout == "14\n"
    assert sandbox.run_snippet("javascript", "console.log([1, 2].map(String).join(' '))").stdout == "1 2\n"


def test_crashes_come_back_as_errors():
    result = sandbox.run_snippet("python", "print('a' + 1)")
    assert result.exit_code != 0 and "TypeError" in result.stderr


def test_no_network():
    code = "import urllib.request\nurllib.request.urlopen('http://example.com', timeout=3)"
    result = sandbox.run_snippet("python", code)
    assert result.exit_code != 0 and "urlopen error" in result.stderr


def test_no_writing_outside_tmp_and_not_root():
    code = "import os\nprint(os.getuid())\nopen('/oops', 'w')"
    result = sandbox.run_snippet("python", code)
    assert result.stdout.strip() == "65534"  # nobody
    assert "Read-only file system" in result.stderr or "Permission denied" in result.stderr


def test_endless_loops_are_stopped():
    result = sandbox.run_snippet("python", "while True: pass", timeout=4)
    assert result.timed_out


def test_sql_runs_in_postgres_and_snippets_dont_leak():
    with sandbox.SqlSandbox() as sql:
        setup = "create table t (x int); insert into t values (1), (2), (null);"
        assert sql.run(setup, "select count(*), count(x) from t").stdout == "3, 2\n"
        assert sql.run(setup, "select x is distinct from 1 from t where x is null").stdout == "t\n"
        # The table from the first snippet is gone: each one is rolled back.
        assert sql.run("", "select count(*) from pg_tables where tablename = 't'").stdout == "0\n"
        assert "division by zero" in sql.run("", "select 1 / 0").stderr