"""Disposable real Auth/REST smoke; never print credentials, response bodies or row data."""
import json
import os
import secrets
import shlex
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid

def main():
    staff_mode = "--staff" in sys.argv[2:]
    if staff_mode:
        assert os.environ.get("GITHUB_ACTIONS") == "true"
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
    def request(path, key, bearer=None, data=None, *, upsert=False):
        req = urllib.request.Request(
            url + path,
            data=json.dumps(data).encode() if data is not None else None,
            headers={"apikey": key, "Authorization": "Bearer " + (bearer or key),
                     "Content-Type": "application/json",
                     **({"Prefer": "resolution=merge-duplicates,return=representation"} if upsert else {})},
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
    first = create_account(request, service)
    token = sign_in(request, anon, first)
    rows = request("/rest/v1/user_profiles?select=id&limit=1", anon, bearer=token)
    assert isinstance(rows, list)
    print("Local required containers running; disposable actual Auth sign-in and authenticated REST request passed.")
    if staff_mode:
        verify_staff_reviews(request, anon, service, first)
    print("Scope: no rendered FinancialsPage, parent workflow or workbook acceptance claim.")

def create_account(request, service):
    email = "ci-smoke-" + secrets.token_hex(8) + "@example.invalid"
    password = secrets.token_urlsafe(32)
    created = request("/auth/v1/admin/users", service, data={
        "email": email, "password": password, "email_confirm": True,
    })
    return (str(uuid.UUID(created["id"])), email, password)

def sign_in(request, anon, account):
    uid, email, password = account
    auth = request("/auth/v1/token?grant_type=password", anon,
                   data={"email": email, "password": password})
    token = auth["access_token"]
    user = request("/auth/v1/user", anon, bearer=token)
    assert user["id"] == uid
    return token

def seed_staff_reviews(first, second, finding_key):
    a, b = (str(uuid.uuid4()) for _ in range(2))
    review_a, review_b = (str(uuid.uuid4()) for _ in range(2))
    values = {"a": a, "b": b, "user_a": first[0], "user_b": second[0],
              "review_a": review_a, "review_b": review_b, "finding": finding_key}
    # Same trigger-created profiles and role assignment as the T-612 SQL
    # persona fixture; no Auth token is minted or impersonated by SQL.
    outcome = subprocess.run([
        "docker", "exec", "-i", "supabase_db_elimtiyaz-ci", "psql", "-X",
        "-U", "postgres", "-d", "postgres", "-At",
        "-v", "ON_ERROR_STOP=1", "--single-transaction", "--file=-",
        *(f"--set={key}={value}" for key, value in values.items()),
    ], input="""
insert into public.tenants (id, slug, name) values
  (:'a', 'ci-staff-a', 'Synthetic staff test A'),
  (:'b', 'ci-staff-b', 'Synthetic staff test B');
with activated as (
  update public.user_profiles
  set tenant_id = case when auth_user_id = :'user_a'::uuid then :'a'::uuid else :'b'::uuid end,
      status = 'active'
  where auth_user_id in (:'user_a'::uuid, :'user_b'::uuid)
  returning id, tenant_id
)
insert into public.role_assignments (user_profile_id, tenant_id, role_id)
select p.id, p.tenant_id, r.id from activated p cross join public.roles r
where r.code = 'financial_officer' and r.is_staff_role;
insert into public.payment_conflict_reviews
  (id, tenant_id, finding_key, origin, conflict_class, resolution, evidence_hash) values
  (:'review_a', :'a', :'finding', 'auditor', 'synthetic', 'reviewed', 'ci-only-a'),
  (:'review_b', :'b', :'finding', 'auditor', 'synthetic', 'reviewed', 'ci-only-b');
""", text=True, capture_output=True, check=True, timeout=30)
    assert outcome.stdout.splitlines().count("INSERT 0 2") == 3, "synthetic fixture installation"
    return [(a, review_a), (b, review_b)]

def verify_staff_reviews(request, anon, service, first):
    second = create_account(request, service)
    finding_key = "ci-staff-" + secrets.token_hex(8)
    cases = seed_staff_reviews(first, second, finding_key)
    path = "/rest/v1/payment_conflict_reviews?select=id,tenant_id"
    for account, (tenant, review), (_, foreign_review) in (
        (first, cases[0], cases[1]), (second, cases[1], cases[0])
    ):
        token = sign_in(request, anon, account)
        own = request(path + "&finding_key=eq." + finding_key, anon, bearer=token)
        assert own == [{"id": review, "tenant_id": tenant}], "staff tenant review visibility"
        foreign = request(path + "&id=eq." + foreign_review, anon, bearer=token)
        assert foreign == [], "foreign tenant review visible"
    verify_review_retry(request, anon, (first, second), cases, finding_key + "-retry")
    print("Local staff tenant reads, review insert, change, retry and fresh login readback passed.")

def verify_review_retry(request, anon, accounts, cases, finding):
    # Match SupabasePaymentConflictReviewRepository.saveReview. Both tenants
    # intentionally share a finding key but must retain independent decisions.
    path = "/rest/v1/payment_conflict_reviews"
    write = path + "?on_conflict=tenant_id,finding_key&select=*"
    expected = []
    for account, (tenant, _) in zip(accounts, cases, strict=True):
        token = sign_in(request, anon, account)
        draft = dict(tenant_id=tenant, finding_key=finding, origin="auditor",
                     conflict_class="possible_duplicate", evidence_hash="ci-" + tenant,
                     payment_ids=["synthetic-a", "synthetic-b"], resolved_by=None,
                     resolved_by_name="Synthetic staff", resolution="deferred", note="À revoir")
        identity = None
        for decision in ("deferred", "reviewed", "reviewed"):
            if decision == "reviewed":
                draft.update(resolution=decision, note="Reçu vérifié " + tenant)
            row, = request(write, anon, bearer=token, data=draft, upsert=True)
            if identity is None:
                identity = str(uuid.UUID(row["id"]))
            saved = dict(draft, id=identity)
            assert all(row[k] == v for k, v in saved.items()), "review upsert mismatch"
        expected.append(saved)

    # Re-read both only after the second writer has finished.
    assert expected[0]["id"] != expected[1]["id"], "shared review identity"
    for account, saved in zip(accounts, expected, strict=True):
        token = sign_in(request, anon, account)
        read = path + "?finding_key=eq." + finding + "&select=" + ",".join(saved)
        assert request(read, anon, bearer=token) == [saved], "review retry readback mismatch"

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
