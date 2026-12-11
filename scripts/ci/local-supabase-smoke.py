"""Disposable real Auth/REST smoke; never print credentials, response bodies or row data."""
import json
import secrets
import shlex
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request

def main():
    env = {}
    for line in open(sys.argv[1], encoding="utf-8"):
        if "=" in line:
            key, value = line.strip().split("=", 1)
            parsed = shlex.split(value)
            if len(parsed) == 1:
                env[key] = parsed[0]
    url = env["API_URL"].rstrip("/")
    parsed = urllib.parse.urlsplit(url)
    assert parsed.scheme == "http" and parsed.hostname in ("127.0.0.1", "localhost")
    assert parsed.port == 54321 and not parsed.username and not parsed.password
    anon = env["ANON_KEY"]
    service = env["SERVICE_ROLE_KEY"]
    # No proxy or redirects: requests are always sent directly to loopback.
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            return None
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    def request(path, key, bearer=None, data=None):
        req = urllib.request.Request(
            url + path,
            data=json.dumps(data).encode() if data is not None else None,
            headers={"apikey": key, "Authorization": "Bearer " + (bearer or key),
                     "Content-Type": "application/json"},
        )
        try:
            with opener.open(req, timeout=30) as response:
                body = response.read()
                return json.loads(body) if body else None
        except urllib.error.HTTPError as e:
            raise RuntimeError(f"Local endpoint {path.split('?')[0]} HTTP {e.code}") from None
    names = subprocess.check_output(["docker", "ps", "--format", "{{.Names}} {{.Status}}"], text=True)
    for component in ("db", "auth", "rest", "storage", "realtime"):
        assert any(line.startswith(f"supabase_{component}_elimtiyaz-ci ") and
                   "Up " in line and "unhealthy" not in line and "(health: starting)" not in line
                   for line in names.splitlines()), f"Required service not running: {component}"
    email = "ci-smoke-" + secrets.token_hex(8) + "@example.test"
    password = secrets.token_urlsafe(32)
    created = request("/auth/v1/admin/users", service, data={
        "email": email, "password": password, "email_confirm": True,
    })
    assert created["id"]
    auth = request("/auth/v1/token?grant_type=password", anon,
                   data={"email": email, "password": password})
    token = auth["access_token"]
    user = request("/auth/v1/user", anon, bearer=token)
    assert user["id"] == created["id"]
    rows = request("/rest/v1/user_profiles?select=id&limit=1", anon, bearer=token)
    assert isinstance(rows, list)
    print("Local required containers running; disposable actual Auth sign-in and authenticated REST request passed.")
    print("Scope: readiness smoke only; no full FinancialsPage, staff/parent/tenant persona or workbook acceptance claim.")

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        # Only controlled messages are safe. Never print exceptions that may include a response.
        if isinstance(exc, RuntimeError) and str(exc).startswith("Local endpoint "):
            print(str(exc), file=sys.stderr)
        else:
            print("Local stack smoke failed: " + type(exc).__name__, file=sys.stderr)
        sys.exit(1)
