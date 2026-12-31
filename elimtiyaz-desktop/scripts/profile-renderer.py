"""Profile a disposable mock renderer. Requires Python Playwright and Chromium.
Run from elimtiyaz-desktop with python scripts/profile-renderer.py > profile.json
Optionally set CHROMIUM_PATH to an installed Chromium executable.
"""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import argparse

from playwright.sync_api import sync_playwright


ROUTES = ["crm", "academics", "personnel", "financials", "workflow", "settings", "profile", ""]


def profile(build, tabs=False):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.environ.get("CHROMIUM_PATH"),
            args=["--disable-gpu", "--allow-file-access-from-files"],
        )
        page = browser.new_page(viewport={"width": 1366, "height": 768},
                                offline=True, service_workers="block")
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        session = page.context.new_cdp_session(page)
        session.send("Performance.enable")
        session.send("Emulation.setCPUThrottlingRate", {"rate": 2})

        def metrics():
            return {item["name"]: item["value"] for item in
                    session.send("Performance.getMetrics")["metrics"]}

        def sample(start):
            end = metrics()
            elapsed = end["Timestamp"] - start["Timestamp"]
            return dict(
                elapsed_ms=round(1000 * elapsed),
                task_percent=round(100 * (end["TaskDuration"] - start["TaskDuration"]) / elapsed, 2),
                script_ms=round(1000 * (end["ScriptDuration"] - start["ScriptDuration"])),
                layout_ms=round(1000 * (end["LayoutDuration"] - start["LayoutDuration"])),
                heap_mb=round(end["JSHeapUsedSize"] / 1e6, 1),
                dom_elements=page.evaluate("document.getElementsByTagName('*').length"),
            )

        def idle():
            page.wait_for_timeout(700)
            start = metrics()
            page.wait_for_timeout(2500)
            return sample(start)

        page.goto((build / "index.html").resolve().as_uri())
        page.wait_for_selector("input[type=password]", timeout=15000)
        results = {"login_ms": round(page.evaluate("performance.now()")), "login_idle": idle()}
        # This is an offline mock fixture in a fresh, ephemeral browser context.
        page.evaluate("""localStorage.setItem('el-imtiyaz.session', JSON.stringify({
            userId:'demo', tenantId:'demo', role:'super_admin', displayName:'Demo',
            email:'demo@example.test', expiresAt:Date.now()+3600000, permissions:[], locale:'fr'
        }))""")
        page.reload()
        page.wait_for_selector("main", timeout=15000)
        page.wait_for_timeout(1500)
        results["dashboard_idle"] = idle()
        for visit in ("first", "repeat"):
            results[visit] = {}
            for route in ROUTES:
                start = metrics()
                page.evaluate("path => location.hash = '/' + path", route)
                page.wait_for_timeout(1100)
                page.wait_for_function("""path => location.hash === '#/' + path &&
                    document.querySelector('main')?.innerText.trim().length > 15""",
                    arg=route, timeout=10000)
                results[visit][route or "dashboard"] = sample(start)
        results["final_idle"] = idle()
        session.send("HeapProfiler.collectGarbage")
        results["retained_js_mb"] = round(metrics()["JSHeapUsedSize"] / 1e6, 1)
        if tabs:
            results["tabs"] = {}
            # Navigate through the real tab controls. No record actions or writes.
            for route in ["crm", "academics", "personnel", "financials", "settings"]:
                page.evaluate("path => location.hash = '/' + path", route)
                page.wait_for_timeout(1200)
                if route == "academics":
                    groups = ["Scolarité", "Organisation", "Passage et rentrée", "Accompagnement"]
                else:
                    groups = [None]
                for group in groups:
                    if group:
                        page.get_by_role("button", name=group, exact=True).first.click(timeout=5000)
                        page.wait_for_timeout(500)
                    bar = page.locator("main [role=tablist]").first
                    bar.wait_for(timeout=5000)
                    buttons = bar.get_by_role("tab")
                    for i in range(buttons.count()):
                        button = buttons.nth(i)
                        if button.is_disabled():
                            continue
                        label = button.inner_text().splitlines()[0]
                        start = metrics()
                        button.click(timeout=5000)
                        page.wait_for_function("""id => {
                            const el = document.getElementById(id);
                            return el && el.getAttribute('aria-selected') === 'true' &&
                              document.getElementById(el.getAttribute('aria-controls'))?.innerText.trim();
                        }""", arg=button.get_attribute("id"), timeout=8000)
                        page.wait_for_timeout(350)
                        results["tabs"][route + "/" + label] = sample(start)
        browser.close()
        if errors:
            raise RuntimeError(errors)
        return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--tabs", action="store_true")
    parser.add_argument("--build", type=Path, help="Reuse an offline mock build")
    args = parser.parse_args()
    if args.build:
        print(json.dumps(profile(args.build, args.tabs), indent=2))
        raise SystemExit
    with tempfile.TemporaryDirectory(prefix="desktop-profile-") as temp:
        out = Path(temp) / "dist"
        subprocess.run(["node", "node_modules/vite/bin/vite.js", "build", "--outDir", str(out)],
                       env={**os.environ, "VITE_USE_SUPABASE": "false",
                            "VITE_DESKTOP_PRODUCTION": "false"}, check=True,
                       stdout=subprocess.DEVNULL)
        print(json.dumps(profile(out, args.tabs), indent=2))
