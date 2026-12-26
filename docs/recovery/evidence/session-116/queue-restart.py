"""T-662/T-661 Linux crash drill using temporary profiles and local SQL only."""
import argparse
import json
import os
from pathlib import Path
import select
import shlex
import signal
import subprocess
import tempfile
import uuid

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
DESKTOP = HERE.parents[3] / "elimtiyaz-desktop"
ORIGIN = "http://localhost:5292/"


def read_reply(process):
    if not select.select([process.stdout], [], [], 60)[0]:
        raise TimeoutError("Timed out waiting for the disposable SQL database")
    line = process.stdout.readline()
    if not line:
        raise RuntimeError("Local SQL harness exited before responding")
    return json.loads(line)


def commit(process, batch, expected):
    process.stdin.write(json.dumps(batch) + "\n")
    process.stdin.flush()
    reply = read_reply(process)
    assert reply["synced"] == reply["families"] == expected
    return reply["applied"]


def open_profile(chromium, path, user, tenant):
    context = chromium.launch_persistent_context(
        str(path / "profile"),
        executable_path=str(path / "launch"),
        args=["--disable-gpu", "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND"],
        service_workers="block",
        timeout=20_000,
    )
    context.route("**/*", lambda route: route.fulfill(body="<html></html>", content_type="text/html")
                  if route.request.url == ORIGIN else route.abort())
    page = context.pages[0]
    page.set_default_timeout(10_000)
    page.goto(ORIGIN)
    page.add_script_tag(path=path.parent / "bundle.js")
    page.evaluate("([user, tenant]) => openOperator(user, tenant)", [user, tenant])
    return context, page


def crash_writer(context, path):
    # The private launcher records only its own PID. Pin that exact process
    # and validate the temporary profile before delivering the test signal.
    pid = int((path / "pid").read_text())
    fd = os.pidfd_open(pid)
    try:
        args = Path(f"/proc/{pid}/cmdline").read_bytes().split(b"\0")
        if os.fsencode("--user-data-dir=" + str(path / "profile")) not in args:
            raise RuntimeError("Refusing to stop a process outside the disposable profile")
        with context.expect_event("close", timeout=10_000):
            signal.pidfd_send_signal(fd, signal.SIGKILL)
    finally:
        os.close(fd)


def start_sync(page):
    page.evaluate("() => { window.isOnline = true; window.result = service.syncNow(); }")
    page.wait_for_function("window.sent.length === 1")
    return page.evaluate("window.sent[0]")


def exercise(chromium, executable, root, process, actor, school, index):
    path = root / f"station-{index}"
    path.mkdir(mode=0o700)
    launcher = path / "launch"
    launcher.write_text("#!/bin/sh\necho $$ > " + shlex.quote(str(path / "pid")) +
                        "\nexec " + shlex.quote(str(executable)) + ' "$@"\n')
    launcher.chmod(0o700)

    def login(user=actor, tenant=school):
        return open_profile(chromium, path, user, tenant)

    context, page = login()
    assert page.evaluate("service.getSnapshot().pendingCount") == 0
    ids = page.evaluate("""i => service.enqueueBatch(Array.from({ length: 51 }, (_, j) => ({
        operation: "insert", entity: "parent", isMock: false, importRunId: "fixture-" + i,
        payload: { firstName: "Test" + i, lastName: "Family" + j, code: "REPLAY" + i + "_" + j }
    })))""", index)
    assert len(set(ids)) == 51
    page.evaluate("""async () => {
        identity.actor = "system"; identity.school = "default"; await service.onSessionChanged();
    }""")
    assert page.evaluate("service.getSnapshot().pendingCount") == 0
    context.close()

    for user, tenant in [(str(uuid.uuid4()), school), (actor, str(uuid.uuid4()))]:
        context, page = login(user, tenant)
        assert page.evaluate("service.listEntries()") == []
        page.evaluate("async () => { await service.clearQueue(); window.isOnline = true; await service.syncNow(); }")
        assert page.evaluate("window.sent.length") == 0
        context.close()

    context, page = login()
    assert page.evaluate("service.getSnapshot().pendingCount") == 51
    first = start_sync(page)
    assert len(first) == 50
    target = 51 * index + 50
    print(f"Station {index + 1} is committing the first batch.", flush=True)
    commit(process, first, target)
    crash_writer(context, path)
    print(f"Station {index + 1} stopped with its reply withheld.", flush=True)

    context, page = login()
    assert page.evaluate("service.getSnapshot().pendingCount") == 51
    retry = start_sync(page)
    assert retry == first
    acknowledgement = commit(process, retry, target)
    page.evaluate("data => window.ack(data)", acknowledgement)
    page.wait_for_function("window.sent.length === 2")
    last = page.evaluate("window.sent[1]")
    assert len(last) == 1 and {row["id"] for row in retry + last} == set(ids)
    acknowledgement = commit(process, last, target + 1)
    page.evaluate("data => window.ack(data)", acknowledgement)
    assert page.evaluate("window.result") == {"pushed": 51, "failed": 0, "skippedMock": 0}
    assert page.evaluate("service.getSnapshot().syncedCount") == 51
    context.close()

    context, page = login()
    assert page.evaluate("service.getSnapshot().syncedCount") == 51
    page.evaluate("async () => { window.isOnline = true; await service.syncNow(); }")
    assert page.evaluate("window.sent.length") == 0
    context.close()
    print(f"Station {index + 1} passed. {target + 1} unique queue rows and families in total.", flush=True)


def main():
    if not __debug__:
        raise RuntimeError("Run with Python assertions enabled")
    parser = argparse.ArgumentParser()
    parser.add_argument("--chromium", type=Path)
    parser.add_argument("--stations", type=int, choices=[3, 4, 5], default=3)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        root = Path(tmp).resolve()
        executable = args.chromium or Path(pw.chromium.executable_path)
        with subprocess.Popen(
            ["node", str(HERE / "queue-server.mjs"), str(root / "bundle.js")],
            cwd=DESKTOP, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
        ) as process:
            try:
                fixture = read_reply(process)
                for i in range(args.stations):
                    exercise(pw.chromium, executable.resolve(strict=True), root, process,
                             fixture["actor"], fixture["school"], i)
            finally:
                process.stdin.close()
                process.wait(timeout=20)
            if process.returncode:
                raise RuntimeError("Local SQL harness failed")


if __name__ == "__main__":
    main()
