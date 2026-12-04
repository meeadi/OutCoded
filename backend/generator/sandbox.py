"""Run AI-written code snippets safely, in throwaway Docker containers.

Every container is locked down the same way:
    --network none          no internet: the code can't download or send anything
    --read-only             it can't change its own files...
    --tmpfs /tmp            ...except a small scratch folder in memory, gone afterwards
    --memory, --cpus        it can't hog the machine
    --pids-limit            it can't fork-bomb
    --cap-drop ALL          no special Linux powers at all
    --security-opt no-new-privileges
    --user                  not root
    --rm                    deleted the moment it finishes
plus a time limit, after which the container is force-removed.

Python and JavaScript get a fresh container per snippet. SQL gets one Postgres
container per run (starting Postgres takes a few seconds), and each snippet
runs inside a transaction that's rolled back, so snippets can't see each other.
"""

import shutil
import subprocess
import time
import uuid
from dataclasses import dataclass

IMAGES = {
    "python": "python:3.12-alpine",
    "javascript": "node:22-alpine",
    "sql": "postgres:16-alpine",
}
TIME_LIMIT_S = 10

LOCKDOWN = [
    "--network", "none",
    "--read-only",
    "--tmpfs", "/tmp:size=64m,mode=1777",
    "--cpus", "1",
    "--pids-limit", "64",
    "--cap-drop", "ALL",
    "--security-opt", "no-new-privileges",
]


@dataclass
class RunResult:
    stdout: str
    stderr: str
    exit_code: int | None  # None when it ran out of time
    timed_out: bool = False


def docker_available() -> bool:
    """Is Docker installed, and is it running?"""
    if not shutil.which("docker"):
        return False
    return subprocess.run(["docker", "info"], capture_output=True).returncode == 0


def _run(command: list[str], code: str, container: str, timeout: float) -> RunResult:
    try:
        done = subprocess.run(command, input=code, capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        # Stopping the docker command doesn't stop the container: remove it by name.
        subprocess.run(["docker", "rm", "-f", container], capture_output=True)
        return RunResult("", "", None, timed_out=True)
    return RunResult(done.stdout, done.stderr, done.returncode)


def run_snippet(language: str, code: str, timeout: float = TIME_LIMIT_S) -> RunResult:
    """Run a Python or JavaScript snippet; the code goes in on stdin."""
    container = f"outcoded-{uuid.uuid4().hex[:12]}"
    program = {
        "python": ["--entrypoint", "python3", IMAGES["python"], "-I", "-"],  # -I: ignore env and user files
        "javascript": ["--entrypoint", "node", IMAGES["javascript"], "-"],
    }[language]
    command = [
        "docker", "run", "--rm", "-i", "--name", container, *LOCKDOWN,
        "--memory", "256m", "--user", "65534:65534",  # 65534 is "nobody"
        *program,
    ]
    return _run(command, code, container, timeout)


class SqlSandbox:
    """One throwaway Postgres for a whole run. Use it with `with SqlSandbox() as sql:`."""

    def __init__(self) -> None:
        self.container = f"outcoded-pg-{uuid.uuid4().hex[:12]}"

    def __enter__(self) -> "SqlSandbox":
        start = (
            "initdb -D /tmp/pg -A trust -U postgres > /dev/null"
            " && exec postgres -D /tmp/pg -k /tmp -c listen_addresses=''"
        )
        subprocess.run(
            [
                "docker", "run", "-d", "--rm", "--name", self.container, *LOCKDOWN,
                "--tmpfs", "/var/run/postgresql:mode=1777",
                "--memory", "512m", "--user", "postgres",
                "--entrypoint", "sh", IMAGES["sql"], "-c", start,
            ],
            capture_output=True,
            check=True,
        )
        for _ in range(60):  # up to ~30 s
            ready = subprocess.run(
                ["docker", "exec", self.container, "pg_isready", "-h", "/tmp", "-q"],
                capture_output=True,
            )
            if ready.returncode == 0:
                return self
            time.sleep(0.5)
        self.__exit__()
        raise RuntimeError("The SQL sandbox (Postgres) didn't start.")

    def __exit__(self, *_exc) -> None:
        subprocess.run(["docker", "rm", "-f", self.container], capture_output=True)

    def run(self, setup: str, query: str, timeout: float = TIME_LIMIT_S) -> RunResult:
        """Run setup + query in one transaction that's always rolled back.

        Output: one line per row, columns separated by ", " (e.g. "3, 1").
        """
        script = f"begin;\n{setup.strip()}\n;\n{query.strip()}\n;\nrollback;\n"
        command = [
            "docker", "exec", "-i",
            "-e", "PGOPTIONS=-c statement_timeout=5000",
            self.container,
            "psql", "-h", "/tmp", "-U", "postgres",
            "-X", "-q", "-A", "-t", "-F", ", ", "-v", "ON_ERROR_STOP=1",
        ]
        try:
            done = subprocess.run(command, input=script, capture_output=True, text=True, timeout=timeout)
        except subprocess.TimeoutExpired:
            return RunResult("", "", None, timed_out=True)
        return RunResult(done.stdout, done.stderr, done.returncode)