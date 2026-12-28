"""Disposable real Auth/REST smoke; never print credentials, response bodies or row data."""
import json
from contextlib import contextmanager
import os
import re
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
    def request(path, key, bearer=None, data=None, *, upsert=False, method=None):
        req = urllib.request.Request(
            url + path, method=method,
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
        verify_portal_delivery(request, anon, service)
        verify_staff_reviews(request, anon, service, first)
    print("Scope excludes parent portal and packaged Windows acceptance.")

def verify_portal_delivery(request, anon, service):
    from pathlib import Path
    tenants = [str(uuid.uuid4()), str(uuid.uuid4())]
    families = []
    for school in tenants:
        recipient = create_account(request, service)
        workbook_reader(school, recipient)("""
insert into tenants(id,name,slug) values(:'tenant','Test','school-' || :'tenant');
insert into academic_years(tenant_id,code,label,start_date,end_date,term_structure,is_current,is_archived)
values(:'tenant','2026-2027','2026-2027','2026-09-01','2027-06-30','trimester',true,false);
insert into academic_levels(tenant_id,cycle,year_label,year_number,grade_code,sort_order)
values(:'tenant','primaire','1AP',1,'1ap',1);
insert into subjects(tenant_id,code,name_fr) values(:'tenant','test','Test');
with activated as (
 update user_profiles set tenant_id=:'tenant',status='active' where auth_user_id=:'uid' returning id,tenant_id
)
insert into role_assignments(tenant_id,user_profile_id,role_id)
select p.tenant_id,p.id,r.id from activated p cross join roles r where r.code='super_admin';
""")
        if school == tenants[0]:
            sql = workbook_reader(school, recipient)
            root = Path(__file__).resolve().parents[2] / "elimtiyaz-desktop"
            sql((root / "scripts/ci/timetable-draft.sql").read_text(encoding="utf-8"))
            profile = sql("select id from user_profiles where auth_user_id=:'uid';")
            result = subprocess.run(
                ["node", "--import=tsx", "scripts/ci/timetable-draft.mjs"], cwd=root, text=True,
                capture_output=True, timeout=90, input=json.dumps(dict(tenant=school, anon=anon,
                    token=sign_in(request, anon, recipient), profile=profile)))
            if result.returncode or result.stdout.strip() != "PASS":
                if re.fullmatch(r"Failed local [a-z ]+", result.stdout.strip()):
                    print(result.stdout.strip(), flush=True)
                raise RuntimeError("Local timetable probe failed")
            print("Authenticated draft move kept 135/136. Collision, interrupted read and publication refused.", flush=True)
    for i, tenant in enumerate([tenants[0], tenants[0], tenants[1]]):
        account = create_account(request, service)
        parent, child, section = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
        sql = workbook_reader(tenant, account)
        sql(f"""
with activated as (
 update user_profiles set tenant_id=:'tenant', status='active'
 where auth_user_id=:'uid' returning id,tenant_id
)
insert into role_assignments(tenant_id,user_profile_id,role_id)
select p.tenant_id,p.id,r.id from activated p cross join roles r where r.code='parent';
insert into parents(id,tenant_id,parent_code,first_name,last_name,primary_phone,auth_user_id)
values('{parent}',:'tenant','P{i}','Test','Famille','055000000{i}',:'uid');
insert into classes(id,tenant_id,academic_year_id,academic_level_id,section,code)
select '{section}',y.tenant_id,y.id,l.id,'{chr(65+i)}','1AP-{i}'
from academic_years y join academic_levels l on l.tenant_id=y.tenant_id
where y.tenant_id=:'tenant' and l.grade_code='1ap' and y.code='2026-2027';
insert into students(id,tenant_id,parent_id,student_code,first_name,last_name,date_of_birth,class_id)
values('{child}',:'tenant','{parent}','S{i}','Test','Élève','2014-01-01','{section}');
""")
        profile = sql("select id from user_profiles where auth_user_id=:'uid';")
        subject = sql("select id from subjects where tenant_id=:'tenant' and code='test';")
        families.append(dict(tenant=tenant, parent=str(parent), child=str(child), profile=profile,
                             section=str(section), subject=subject,
                             token=sign_in(request, anon, account)))
    workers = []
    for _ in range(3):
        account = create_account(request, service)
        sql = workbook_reader(tenants[0], account)
        profile = sql("""
with activated as (
 update user_profiles set tenant_id=:'tenant',status='active'
 where auth_user_id=:'uid' returning id,tenant_id
), granted as (
 insert into role_assignments(tenant_id,user_profile_id,role_id)
 select p.tenant_id,p.id,r.id from activated p cross join roles r where r.code='worker'
 returning user_profile_id
)
select user_profile_id from granted;
""")
        workers.append(dict(profile=str(uuid.UUID(profile)), token=sign_in(request, anon, account)))
    probe = Path(__file__).resolve().parents[2] / "elimtiyaz-desktop/scripts/ci/portal-delivery.mjs"
    result = subprocess.run(["node", str(probe)], text=True, capture_output=True, timeout=110,
                            input=json.dumps(dict(anon=anon, service=service, families=families, workers=workers)))
    if result.returncode or result.stdout.strip() != "PASS":
        if re.fullmatch(r"Failed local [a-z ]+", result.stdout.strip()):
            print(result.stdout.strip(), flush=True)
        raise RuntimeError("Local endpoint portal boundary probe failed")
    print("Private expense upload, signed read and unrelated worker refusal passed.", flush=True)
    print("Authenticated storage and payment event isolation passed with private replies, ledger, installments, notifications and class-filtered homework for three families across two schools.", flush=True)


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
    if "--renderer" in sys.argv[2:]:
        verify_renderer(request, anon, first, cases[0][0], service)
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

def workbook_signature(sql):
    # Compare stable business fields across two independent tenant imports.
    # UUIDs, generated receipt numbers and execution timestamps are not identity
    # evidence across tenants. Each stream retains multiplicity and family links.
    # Only hashes and counts leave the database, and neither is printed.
    return sql("""
with families as (
  select id, jsonb_build_array(first_name,last_name,primary_phone) identity
  from parents where tenant_id=:'tenant' and deleted_at is null
), children as (
  select s.id,s.parent_id,
         jsonb_build_array(p.identity,s.first_name,s.last_name,s.grade_level_code) identity
  from students s left join families p on p.id=s.parent_id
  where s.tenant_id=:'tenant' and s.deleted_at is null
), records as (
  select 'parents' stream,identity payload from families
  union all select 'students',identity from children
  union all select 'payments',jsonb_build_array(p.identity,s.identity,
    f.student_id is null or s.parent_id=f.parent_id,f.amount,f.category,f.method,
    f.status,f.collected_at::date,ay.code)
  from payments f left join families p on p.id=f.parent_id
  left join children s on s.id=f.student_id
  left join academic_years ay on ay.id=f.academic_year_id and ay.tenant_id=f.tenant_id
  where f.tenant_id=:'tenant'
  union all select 'ledger',jsonb_build_array(p.identity,s.identity,
    f.student_id is null or s.parent_id=f.parent_id,f.entry_type,f.amount,f.category,
    f.source_type,f.method,f.payment_status,f.entry_date::date)
  from ledger_entries f left join families p on p.id=f.parent_id
  left join children s on s.id=f.student_id
  where f.tenant_id=:'tenant'
  union all select 'installments',jsonb_build_array(p.identity,s.identity,
    s.parent_id=f.parent_id,f.tranche_number,f.label,f.category,
    f.amount_due,f.amount_paid,f.amount_pending,f.due_date,f.status,ay.code)
  from installments f left join families p on p.id=f.parent_id
  left join children s on s.id=f.student_id
  left join academic_years ay on ay.id=f.academic_year_id and ay.tenant_id=f.tenant_id
  where f.tenant_id=:'tenant'
)
select stream,count(*),md5(jsonb_agg(payload order by payload)::text)
from records group by stream order by stream;
""")


def report_race_signatures(expected, actual):
    # Never print hashes or raw workbook rows. Only fixed stream names,
    # aggregate counts and equality verdicts are safe in public CI logs.
    def parse(value):
        streams = {}
        for line in value.splitlines():
            name, count, digest = line.split("|")
            assert name in ("parents", "students", "payments", "ledger", "installments")
            streams[name] = (int(count), digest)
        return streams

    reference, observed = parse(expected), parse(actual)
    for stream in ("parents", "students", "payments", "ledger", "installments"):
        before = reference.get(stream, (0, None))
        after = observed.get(stream, (0, None))
        print("Race stream", stream, "expected", before[0], "actual", after[0],
              "signature_equal", before == after, flush=True)


def t661_exception_summary(exc):
    # One safe line for the T-661 failure dumps: the exception class plus the
    # first line of its message, with any hash-like token redacted. Never
    # tracebacks, response bodies, row data or workbook identifiers.
    first = str(exc).splitlines()[0] if str(exc) else ""
    first = re.sub(r"[0-9a-f]{32}", "<hash>", first)[:200]
    return type(exc).__name__ + (": " + first if first else "")


_T661_ANNOTATION_BUDGET = [0]


def t661_annotation(message):
    # Public check-run annotation for the T-661 diagnostics: the same
    # redaction contract as the failure dumps, collapsed to one capped
    # line. Actions job logs now require sign-in even on this public
    # repository, so the annotations are the only anonymous evidence
    # channel. Only the CI environment emits them; local runs are quiet.
    if os.environ.get("GITHUB_ACTIONS") != "true" or _T661_ANNOTATION_BUDGET[0] >= 10:
        return
    _T661_ANNOTATION_BUDGET[0] += 1
    safe = " ".join(str(message).split()).replace("::", "; ")
    print("::error title=T-661 diagnostics::" + safe[:480], flush=True)


def confirm_fixture_cells(page):
    # Disposable test schools only. Confirm the known earlier cells to
    # exercise replay, never silently accept a new disputed row in CI.
    for checkbox in page.locator("[data-cell-confirm]").all():
        assert checkbox.get_attribute("data-row") in {"746", "768", "771", "990", "1090"}
        checkbox.check()


def workbook_first_import_race(browser, account, tenant, origin, workbook, request, anon,
                               service_key, sql, expected):
    # Independent storage, separate authenticated staff and a previously empty
    # tenant. Hold both admission requests until BOTH previews have
    # passed confirmation and reached the actual mutation boundary.
    import time
    from collections import Counter
    from playwright.sync_api import expect

    other = create_account(request, service_key)
    uid = uuid.UUID(other[0])
    sql(f"""
with activated as (
  update public.user_profiles set tenant_id=:'tenant'::uuid, status='active'
  where auth_user_id='{uid}' returning id, tenant_id
)
insert into public.role_assignments(user_profile_id,tenant_id,role_id)
select p.id,p.tenant_id,r.id from activated p cross join public.roles r where r.code='super_admin';
""")
    assert workbook_signature(sql) == "", "race tenant was not empty"
    contexts, pages, commits = [], [], []
    held, reached = [], set()
    released = False
    phase = "opening previews"
    outcomes = [Counter(), Counter()]
    endpoint_names = {
        "/rest/v1/rpc/upsert_parent_from_import": "parent RPC",
        "/rest/v1/rpc/upsert_student_from_import": "student RPC",
        "/rest/v1/rpc/upsert_payment_from_import": "payment RPC",
        "/rest/v1/rpc/upsert_ledger_entry_from_import": "ledger RPC",
        "/rest/v1/rpc/upsert_installment_from_import": "installment RPC",
        "/rest/v1/parents": "parents",
        "/rest/v1/students": "students",
        "/rest/v1/payments": "payments",
        "/rest/v1/ledger_entries": "ledger",
        "/rest/v1/installments": "installments",
        "/rest/v1/payment_conflict_reviews": "reviews",
    }
    safe_codes = {"23505", "23503", "23502", "23514", "42501", "40001",
                  "40P01", "57014", "42P10", "PGRST116", "PGRST202"}

    def observe(index, response):
        req = response.request
        endpoint = endpoint_names.get(urllib.parse.urlsplit(req.url).path)
        if endpoint is None or req.method not in ("POST", "PATCH", "DELETE", "PUT"):
            return
        status = response.status
        code = "-"
        if status >= 400:
            try:
                candidate = response.json().get("code")
                if candidate in safe_codes:
                    code = candidate
            except Exception:
                pass  # Never log response bodies or parsing errors.
        outcomes[index][(endpoint, req.method, str(status), code)] += 1

    def failed_request(index, req):
        endpoint = endpoint_names.get(urllib.parse.urlsplit(req.url).path)
        if endpoint is not None and req.method in ("POST", "PATCH", "DELETE", "PUT"):
            outcomes[index][(endpoint, req.method, "network failure", "-")] += 1

    def report_outcomes():
        for index, outcome in enumerate(outcomes):
            for (endpoint, method, status, code), count in sorted(outcome.items()):
                print("Race client", index + 1, endpoint, method, status, code, count, flush=True)

    def report_pages():
        for index, page in enumerate(pages):
            for label, locator in (
                ("interrupted", page.get_by_text("Import interrompu", exact=False)),
                ("partial", page.get_by_text("Import partiel", exact=True)),
                ("success", page.get_by_text("Import réussi", exact=True)),
                ("stale", page.get_by_text("Les données ont changé", exact=True)),
                ("done", page.get_by_role("button", name="Terminé", exact=True)),
            ):
                print("Race client", index + 1, label, locator.first.is_visible(), flush=True)

    def gate(index, route):
        nonlocal released
        req = route.request
        if not req.url.startswith((origin + "/", "http://localhost:54321/")):
            return route.abort()
        if (not released and req.method == "POST"
                and urllib.parse.urlsplit(req.url).path == "/rest/v1/rpc/begin_workbook_import"):
            held.append(route)
            reached.add(index)
            if len(reached) == 2:
                released = True
                for waiting in held:
                    waiting.continue_()
                held.clear()
            return
        route.continue_()

    try:
        for index, actor in enumerate((account, other)):
            ctx = browser.new_context(service_workers="block", viewport={"width": 1600, "height": 1000})
            contexts.append(ctx)
            config = dict(supabase_url="http://localhost:54321", supabase_anon_key=anon,
                          supabase_use_supabase=True)
            ctx.add_init_script("localStorage.setItem('el-imtiyaz.local-config', JSON.stringify("
                                + json.dumps(config) + "))")
            ctx.route("**/*", lambda route, i=index: gate(i, route))
            page = ctx.new_page()
            pages.append(page)
            page.on("response", lambda response, i=index: observe(i, response))
            page.on("requestfailed", lambda req, i=index: failed_request(i, req))
            page.set_default_timeout(30000)
            page.goto(origin)
            page.locator("input[type=email]").fill(actor[1])
            page.locator("input[type=password]").fill(actor[2])
            page.get_by_text("Se connecter", exact=True).click()
            page.get_by_text("Élèves & Parents", exact=True).first.click()
            page.get_by_text("Inscription groupée", exact=True).first.click()
            page.get_by_role("button", name="Import Excel", exact=True).first.click()
            page.locator("input[type=file]").set_input_files(workbook)
            commit = page.get_by_role("button", name=re.compile(r"^Importer \("))
            commit.wait_for(timeout=90000)
            confirm_fixture_cells(page)
            ack = page.get_by_role("checkbox", name=re.compile("J'ai examiné"))
            if ack.is_visible():
                ack.check()
            expect(commit).to_be_enabled()
            commits.append(commit)
        phase = "empty tenant after previews"
        assert workbook_signature(sql) == "", "preview modified the business streams"
        phase = "workbook admission barrier"
        for commit in commits:
            commit.click()
        deadline = time.monotonic() + 90
        while not released and time.monotonic() < deadline:
            pages[0].wait_for_timeout(200)
        assert released, "both first imports did not reach the admission boundary"
        print("Two independently authenticated first imports reached the write boundary", flush=True)
        phase = "both imports completing"
        deadline = time.monotonic() + 600
        while time.monotonic() < deadline:
            winners = [i for i, p in enumerate(pages)
                       if p.get_by_text("Import réussi", exact=True).is_visible()]
            rejected = [i for i, p in enumerate(pages)
                        if p.get_by_text("Un import est déjà en cours", exact=True).is_visible()]
            if len(winners) + len(rejected) == 2:
                break
            if any(p.get_by_text(re.compile("Import interrompu|Import partiel|Vérification impossible")).first.is_visible()
                   for p in pages):
                raise AssertionError("first-import race interrupted")
            pages[0].wait_for_timeout(250)
        phase = "one writer and one explicit refusal"
        report_pages()
        assert len(winners) == len(rejected) == 1 and winners != rejected
        assert not outcomes[rejected[0]], "refused workstation attempted business mutations"
        expect(pages[winners[0]].get_by_role("button", name="Terminé", exact=True)).to_be_visible()
        phase = "first-import stream equality"
        actual = workbook_signature(sql)
        report_race_signatures(expected, actual)
        assert actual == expected, "first-import race differs from sequential control"
        print("First-import race matched all five business stream signatures", flush=True)
        # The rejected workstation must reload and safely retry after release.
        phase = "retry preview and execution"
        page = pages[rejected[0]]
        page.locator("input[type=file]").set_input_files(workbook)
        commit = page.get_by_role("button", name=re.compile(r"^Importer \("))
        commit.wait_for(timeout=90000)
        confirm_fixture_cells(page)
        ack = page.get_by_role("checkbox", name=re.compile("J'ai examiné"))
        if ack.is_visible():
            ack.check()
        commit.click()
        expect(page.get_by_role("button", name="Terminé", exact=True)).to_be_visible(timeout=600000)
        expect(page.get_by_text("Import réussi", exact=True)).to_be_visible()
        phase = "retry stream equality"
        actual = workbook_signature(sql)
        report_race_signatures(expected, actual)
        assert actual == expected, "retry after first-import race changed business streams"
        print("Identical retry after first-import race preserved every stream", flush=True)
        report_outcomes()
    except Exception:
        print("First-import acceptance failed at:", phase, flush=True)
        try:
            report_outcomes()
            report_pages()
        except Exception:
            print("Race UI outcome diagnostic unavailable", flush=True)
        try:
            report_race_signatures(expected, workbook_signature(sql))
        except Exception:
            print("Race SQL signature diagnostic unavailable", flush=True)
        raise
    finally:
        for ctx in contexts:
            ctx.close()


def workbook_interrupted_import(browser, account, origin, workbook, anon, sql, expected, crash_table=None, cancel=False):
    # A separate fresh tenant from the two-writer race. Fail at an actual
    # durable installment boundary, not during preview or before any writes.
    # The same account on new browser storage must recover without SQL repairs.
    from playwright.sync_api import expect

    config = dict(supabase_url="http://localhost:54321", supabase_anon_key=anon,
                  supabase_use_supabase=True)
    import time
    held = []
    crash_routes = []
    table = crash_table or "installments"
    assert table in ("ledger_entries", "payments", "installments")
    attempted = 0
    blocked = 0
    # T-661 diagnostics: per-phase evidence for the failed fresh-workstation
    # recovery CI run. Only phase names, elapsed seconds, request counters
    # and aggregate counts are printed. Never credentials, rows, hashes,
    # response bodies or workbook identifiers.
    diag_started = time.monotonic()
    diag_phase = "preparing interruption tenant"
    diag_pages = []

    def diag(marker):
        nonlocal diag_phase
        diag_phase = marker
        print("[T661-DIAG]", table, "phase:", marker,
              "elapsed", round(time.monotonic() - diag_started, 1),
              "attempted", attempted, "blocked", blocked, flush=True)

    def failure_dump(site, exc=None):
        # Capture the inner failing assertion and the safe runtime state at
        # the failure point instead of relying on the final failed-cases list.
        # The parts list mirrors the prints below into one public check-run
        # annotation; the printed log lines stay byte-identical.
        parts = ["failure_dump " + site, "phase=" + diag_phase,
                 "elapsed=" + str(round(time.monotonic() - diag_started, 1)),
                 "attempted=" + str(attempted), "blocked=" + str(blocked),
                 "held=" + str(len(held))]
        if exc is not None:
            parts.append("exc=" + t661_exception_summary(exc))
        print("[T661-DIAG]", table, "failure_dump:", site,
              "phase:", diag_phase,
              "elapsed", round(time.monotonic() - diag_started, 1),
              "attempted", attempted, "blocked", blocked,
              "held", len(held), flush=True)
        if exc is not None:
            print("[T661-DIAG] exception:", t661_exception_summary(exc), flush=True)
        try:
            admission_state = sql("""select count(*) || '|' ||
                         count(*) filter (where expires_at > clock_timestamp()) || '|' ||
                         count(attempt) || '|' ||
                         count(*) filter (where actor=:'uid')
                         from workbook_admission where tenant_id=:'tenant';""")
            progress_state = sql(f"""select count(*) || '|' ||
                         count(*) filter (where completed_at is not null) || '|' ||
                         coalesce(max((writes->>'{table}')::int), 0)
                         from workbook_progress where tenant_id=:'tenant';""")
            parts.append("admission=" + admission_state)
            parts.append("progress=" + progress_state)
            print("[T661-DIAG] admission total|active|assigned|own:", admission_state, flush=True)
            print("[T661-DIAG] progress total|completed|table_writes:", progress_state, flush=True)
        except Exception:
            parts.append("admission=unavailable")
            print("[T661-DIAG] database state unavailable", flush=True)
        for page in diag_pages[-1:]:
            try:
                ui_state = "|".join(str(flag) for flag in (
                    page.get_by_text("Import interrompu", exact=False).first.is_visible(),
                    page.get_by_text("Import partiel", exact=True).is_visible(),
                    page.get_by_text("Import réussi", exact=True).is_visible(),
                    page.get_by_role("button", name="Terminé", exact=True).is_visible()))
                parts.append("ui=" + ui_state)
                print("[T661-DIAG] ui interrupted|partial|success|done:",
                      page.get_by_text("Import interrompu", exact=False).first.is_visible(),
                      page.get_by_text("Import partiel", exact=True).is_visible(),
                      page.get_by_text("Import réussi", exact=True).is_visible(),
                      page.get_by_role("button", name="Terminé", exact=True).is_visible(),
                      flush=True)
            except Exception:
                parts.append("ui=unavailable")
                print("[T661-DIAG] ui state unavailable", flush=True)
        t661_annotation(" ".join(parts))

    def local_only(route, interrupt):
        nonlocal attempted, blocked
        req = route.request
        if not req.url.startswith((origin + "/", "http://localhost:54321/")):
            return route.abort()
        if (interrupt and req.method == "POST"
                and urllib.parse.urlsplit(req.url).path == "/rest/v1/" + table):
            attempted += 1
            if cancel and attempted == 1:
                # Let PostgreSQL commit, but withhold the acknowledgement so
                # the clerk can stop while a real request remains in flight.
                held.append((route, route.fetch(max_redirects=0)))
                return
            if attempted > 1:
                blocked += 1
                if crash_table:
                    # Keep the second request pending until the process dies.
                    # Retain it so the controller can settle Playwright's route task.
                    crash_routes.append(route)
                    return
                return route.abort("failed")
        route.continue_()

    def wait_for_release(page):
        # The terminal UI is rendered before the writer's finally block ends.
        # Closing its context immediately can cancel end_workbook_import.
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            if sql("""select count(*) from workbook_admission where tenant_id=:'tenant'
                      and attempt is null and actor is null and expires_at is null;""") == "1":
                diag("admission released")
                return
            page.wait_for_timeout(100)
        raise AssertionError("Workbook writer did not release admission")

    def run_import(interrupt=False, recovery=False, writer=None):
        ctx = (writer or browser).new_context(service_workers="block", viewport={"width": 1600, "height": 1000})
        try:
            ctx.add_init_script("localStorage.setItem('el-imtiyaz.local-config', JSON.stringify("
                                + json.dumps(config) + "))")
            ctx.route("**/*", lambda route: local_only(route, interrupt))
            page = ctx.new_page()
            diag_pages.append(page)
            page.set_default_timeout(30000)
            # Record fixed endpoint names and status only, never payloads or URLs.
            milestones = {
                "/rest/v1/rpc/begin_workbook_import": "admission",
                "/rest/v1/rpc/track_workbook": "checkpoint tracking",
                "/rest/v1/" + table: "first batch",
                "/rest/v1/rpc/complete_workbook": "checkpoint completion",
                "/rest/v1/rpc/end_workbook_import": "release",
            }

            def observe(response):
                if response.request.method != "POST":
                    return
                label = milestones.pop(urllib.parse.urlsplit(response.url).path, None)
                if label:
                    diag(f"{label} HTTP {response.status}")

            page.on("response", observe)
            diag("sign-in start")
            page.goto(origin)
            page.locator("input[type=email]").fill(account[1])
            page.locator("input[type=password]").fill(account[2])
            page.get_by_text("Se connecter", exact=True).click()
            diag("sign-in complete")
            if recovery:
                expect(page.locator('[data-workbook-state="pending"]')).to_be_visible()
                expect(page.get_by_text("Finances", exact=True)).to_have_count(0)
                expect(page.locator("table, [role=grid]")).to_have_count(0)
                page.get_by_role("button", name="Reprendre l’import Excel", exact=True).click()
            else:
                page.get_by_text("Élèves & Parents", exact=True).first.click()
                page.get_by_text("Inscription groupée", exact=True).first.click()
                page.get_by_role("button", name="Import Excel", exact=True).first.click()
            diag("registration navigation complete")
            page.locator("input[type=file]").set_input_files(workbook)
            commit = page.get_by_role("button", name=re.compile(r"^Importer \("))
            commit.wait_for(timeout=90000)
            diag("preview ready")
            confirm_fixture_cells(page)
            ack = page.get_by_role("checkbox", name=re.compile("J'ai examiné"))
            if ack.is_visible():
                ack.check()
            review = page.get_by_role("checkbox", name=re.compile("Import interrompu"))
            if recovery:
                expect(commit).to_be_disabled()
                review.check()
            else:
                expect(review).to_have_count(0)
            expect(commit).to_be_enabled()
            diag("review dialog resolved")
            if interrupt:
                assert workbook_signature(sql) == "", "interruption preview mutated business streams"
            commit.click()
            diag("admission submitted")
            if interrupt and cancel:
                deadline = time.monotonic() + 600
                while not held and time.monotonic() < deadline:
                    page.wait_for_timeout(100)
                (route, response), = held
                assert response.ok
                page.get_by_role("button", name="Arrêter l’import", exact=True).click()
                route.fulfill(response=response)
                expect(page.get_by_text("Import arrêté.", exact=False).first).to_be_visible(timeout=90000)
                expect(page.get_by_text("Import réussi", exact=True)).not_to_be_visible()
                assert attempted == 1 and blocked == 0
                diag("cancellation observed")
                wait_for_release(page)
                print("Clerk cancellation preserved the batch and released admission", flush=True)
                return
            if writer:
                import signal
                deadline = time.monotonic() + 600
                while not blocked and time.monotonic() < deadline:
                    page.wait_for_timeout(100)
                assert attempted == 2 and blocked == 1
                diag("termination boundary reached")
                assert writer is not browser and writer.is_connected()
                # Only the new disposable Chromium instance. A pidfd pins
                # the process even if its numeric PID later gets reused.
                session = writer.new_browser_cdp_session()
                processes = session.send("SystemInfo.getProcessInfo")["processInfo"]
                pid, = [proc["id"] for proc in processes if proc["type"] == "browser"]
                assert pid > 1
                descriptor = os.pidfd_open(pid)
                try:
                    signal.pidfd_send_signal(descriptor, signal.SIGKILL)
                    # Pump Playwright on the surviving controller until it
                    # observes the writer disconnect.
                    with browser.new_page() as observer:
                        deadline = time.monotonic() + 15
                        while writer.is_connected() and time.monotonic() < deadline:
                            observer.wait_for_timeout(50)
                finally:
                    os.close(descriptor)
                assert browser.is_connected() and not writer.is_connected()
                # Only after the browser is gone. No response can reach the
                # writer, so this cannot turn a crash into a handled error.
                assert len(crash_routes) == 1
                crash_routes.pop().abort()
                diag("writer process terminated and route settled")
                return
            if interrupt:
                expect(page.get_by_text(re.compile(r"Import interrompu|Import partiel")).first).to_be_visible(
                    timeout=600000)
                expect(page.get_by_text("Import réussi", exact=True)).not_to_be_visible()
                assert attempted > 1 and blocked > 0, "installment failure was not injected"
                diag("interruption observed")
            else:
                done = page.get_by_role("button", name="Terminé", exact=True)
                # These are terminal refusals, not the review checkbox. Fail
                # immediately with a fixed reason instead of a generic timeout.
                failures = {
                    "Les données ont changé": "stale preview",
                    "Vérification impossible": "verification failed",
                    "Un import est déjà en cours": "admission busy",
                    "Import interrompu · Vérifiez les opérations déjà enregistrées": "interrupted",
                }
                terminal = done
                for title in failures:
                    terminal = terminal.or_(page.get_by_text(title, exact=True))
                expect(terminal.first).to_be_visible(timeout=600000)
                for title, reason in failures.items():
                    if page.get_by_text(title, exact=True).first.is_visible():
                        raise AssertionError("Workbook refused: " + reason)
                expect(done).to_be_visible()
                expect(page.get_by_text("Import réussi", exact=True)).to_be_visible()
            wait_for_release(page)
        except Exception as exc:
            failure_dump(("recovery run" if recovery else "interrupt run")
                         + (" with writer termination" if writer else ""), exc)
            raise
        finally:
            if not writer or writer.is_connected():
                ctx.close()

    assert workbook_signature(sql) == "", "interruption tenant was not empty"
    reader = None
    if crash_table == "installments":
        reader = browser.new_context(service_workers="block")
        reader.add_init_script("localStorage.setItem('el-imtiyaz.local-config', JSON.stringify(" + json.dumps(config) + "))")
        reader.route("**/*", lambda route: local_only(route, False))
        warm = reader.new_page()
        warm.goto(origin)
        warm.locator("input[type=email]").fill(account[1])
        warm.locator("input[type=password]").fill(account[2])
        warm.get_by_text("Se connecter", exact=True).click()
        warm.get_by_text("Finances", exact=True).first.click()
        warm.locator("main").first.wait_for()
    if crash_table:
        print("Isolated browser termination after first batch", table, flush=True)
        writer = browser.browser_type.launch(channel="chrome", args=[
            "--no-proxy-server", "--host-resolver-rules=MAP localhost 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"])
        try:
            run_import(interrupt=True, writer=writer)
        finally:
            if writer.is_connected():
                writer.close()
    else:
        print("Starting controlled durable installment interruption", flush=True)
        run_import(interrupt=True)
    try:
        assert sql(f"""select count(*) from workbook_progress where tenant_id=:'tenant'
            and completed_at is null and (writes->>'{table}')::int=500;""") == "1"
        partial = workbook_signature(sql)
        report_race_signatures(expected, partial)

        def parse(value):
            return {row.split("|", 1)[0]: row for row in value.splitlines()}

        reference, observed = parse(expected), parse(partial)
        for stream in ("parents", "students"):
            assert observed.get(stream) == reference[stream], f"interrupted import lost active {stream} links"
        if crash_table:
            order = ["parents", "students", "ledger", "payments", "installments"]
            stopped = "ledger" if table == "ledger_entries" else table
            index = order.index(stopped)
            assert set(observed) == set(order[:index+1])
            for stream in order[:index]:
                assert observed[stream] == reference[stream], stream
            assert int(observed[stopped].split("|")[1]) == 500
            # Confirm a real orphan before simulating passage of the 15-minute
            # lease on this disposable tenant. No stream or checkpoint repair.
            assert sql("""with expired as (
              update workbook_admission a set expires_at=clock_timestamp()-interval '1 second'
              from workbook_progress p where p.tenant_id=:'tenant' and p.tenant_id=a.tenant_id
              and p.attempt=a.attempt and a.actor=:'uid' and a.expires_at>clock_timestamp()
              and p.completed_at is null returning a.tenant_id)
              select count(*) from expired;""") == "1"
            assert workbook_signature(sql) == partial
            print("Orphaned lease confirmed, expiry simulated", table, flush=True)
        else:
            assert set(reference) == set(observed), "missing stream after installment interruption"
            for stream in ("parents", "students", "payments", "ledger"):
                assert observed[stream] == reference[stream], "non-installment stream differs after interruption"
            assert int(observed["installments"].split("|")[1]) == 500, "first durable installment batch not isolated"
            assert observed["installments"] != reference["installments"], "interruption did not leave a partial stream"
            print("Controlled interruption: one durable batch, four reconciled streams, no false success", flush=True)
        if reader:
            for event in ("focus", "online"):
                warm.evaluate("event => window.dispatchEvent(new Event(event))", event)
                expect(warm.locator('[data-workbook-state="pending"]')).to_be_visible()
                expect(warm.locator("table, [role=grid], [role=dialog]")).to_have_count(0)
                expect(warm.get_by_text("Finances", exact=True)).to_have_count(0)
            print("Warm finance reader withheld after interruption and reconnect", flush=True)
        diag("interrupted stream state recorded")
    except Exception as exc:
        failure_dump("interrupted state verification", exc)
        raise

    for turn in (1, 2):
        print("Fresh workstation recovery attempt", turn, flush=True)
        try:
            run_import(recovery=turn == 1)
            assert sql("""select count(*) || '|' || count(completed_at)
                       from workbook_progress where tenant_id=:'tenant';""") == "1|1", "expected one completed checkpoint"
            actual = workbook_signature(sql)
            report_race_signatures(expected, actual)
            assert actual == expected, "fresh workstation recovery differs from sequential control"
            diag("checkpoint completed")
        except Exception as exc:
            failure_dump("fresh workstation recovery attempt " + str(turn), exc)
            raise
    if reader:
        warm.evaluate("window.dispatchEvent(new Event('online'))")
        warm.get_by_role("button", name="Actualiser les dossiers").click()
        warm.get_by_text("Finances", exact=True).first.click()
        expect(warm.locator("[data-workbook-state]")).to_have_count(0)
        check_receipt_table(warm, browser_downloads=False)
        reader.close()
        print("Ordinary reader reopened receipts after recovery", flush=True)
    print("Interrupted workbook recovered and identical retry preserved all five streams", flush=True)


def historical_preview_race(page, workbook, start, sql, request, anon, account):
    """T-660: change a family after review, while the final dialog is open."""
    import io
    import zipfile
    from playwright.sync_api import expect

    # Same simulated prior period as the Session 93 variant. Keep the
    # original workbook and all cached sheet values untouched.
    payload = io.BytesIO()
    with zipfile.ZipFile(workbook) as source, zipfile.ZipFile(payload, "w") as target:
        for part in source.infolist():
            data = source.read(part)
            if part.filename == "xl/workbook.xml":
                assert b"ETAT 20262027" in data
                data = data.replace(b"ETAT 20262027", f"ETAT {start-1}{start}".encode())
            target.writestr(part, data)
    period = f"{start-1}–{start}"
    page.locator("input[type=file]").set_input_files({
        "name": "historique.xlsx",
        "mimeType": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "buffer": payload.getvalue(),
    })
    label = "Enregistrer pour " + period
    review = page.get_by_role("button", name=label, exact=True)
    review.wait_for(timeout=90000)
    confirm_fixture_cells(page)
    ack = page.get_by_role("checkbox", name=re.compile("J'ai examiné"))
    if ack.is_visible():
        ack.check()
    review.click()
    dialog = page.get_by_role("dialog").filter(has_text="Enregistrer l'année " + period + " ?").last
    expect(dialog).to_be_visible()
    parent = uuid.UUID(sql("""
select id from public.parents where tenant_id=:'tenant' and email='concurrent-edit@example.invalid';
"""))
    request(f"/rest/v1/parents?id=eq.{parent}", anon, bearer=sign_in(request, anon, account),
            data={"email": "historical-edit@example.invalid"}, method="PATCH")
    changed = f"""
select count(*) from public.parents where tenant_id=:'tenant' and id='{parent}'
and email='historical-edit@example.invalid';
"""
    assert sql(changed) == "1", "second authenticated session did not save"
    before = workbook_signature(sql)
    dialog.get_by_role("button", name=label, exact=True).click()
    expect(page.get_by_text("Les données ont changé", exact=True)).to_be_visible(timeout=90000)
    assert sql(changed) == "1" and workbook_signature(sql) == before
    print("Historical confirmation rejected after authenticated family edit", flush=True)


def check_pdf_download(page, button):
    # Chrome owns these temporary files. Never publish their names or data.
    with page.expect_download(timeout=30000) as event:
        button.press("Enter")
    download = event.value
    try:
        assert download.failure() is None
        data = download.path().read_bytes()
        assert data.startswith(b"%PDF-") and data.rstrip().endswith(b"%%EOF")
    finally:
        download.delete()


def check_receipt_table(page, *, browser_downloads):
    """Exercise the actual imported rows without printing any customer data."""
    from playwright.sync_api import expect

    page.keyboard.press("Escape")
    page.get_by_text("Finances", exact=True).first.click()
    page.get_by_role("tab", name=re.compile("^Reçus")).click()
    panel = page.get_by_role("tabpanel", name=re.compile("^Reçus"))
    region = panel.get_by_role("region", name="Tableau de données")
    row = region.locator("tbody tr").first
    pdf = row.get_by_role("button", name="Télécharger le reçu PDF")
    expect(pdf).to_be_visible(timeout=30000)
    original = page.viewport_size
    try:
        for width in (1024, 800):
            page.set_viewport_size({"width": width, "height": 720})
            region.focus()
            expect(region).to_be_focused()
            assert region.evaluate("""el => {
                const r = el.getBoundingClientRect();
                return r.width > 0 && r.left >= -1 && r.right <= innerWidth + 1;
            }"""), "receipt scroll area outside viewport"
            assert row.evaluate("""el => {
                const cell = el.cells[2];
                return cell.textContent.trim().length > 0 && cell.scrollWidth <= cell.clientWidth + 1;
            }"""), "receipt amount clipped"
            row.focus()
            page.keyboard.press("Tab")
            expect(pdf).to_be_focused()
            # Scroll and measure the same attached button even if a live
            # subscription replaces the row between separate DOM calls.
            assert pdf.evaluate("""el => {
                el.scrollIntoView({block:"nearest", inline:"nearest", behavior:"instant"});
                const b = el.getBoundingClientRect();
                const r = el.closest('[role=region]').getBoundingClientRect();
                return el.isConnected && b.height >= 30 && b.left >= r.left && b.right <= r.right + 1;
            }"""), "receipt PDF unreachable"
        if browser_downloads:
            check_pdf_download(page, pdf)
        page.get_by_role("tab", name="Paiements", exact=True).click()
        payments = page.get_by_role("tabpanel", name="Paiements", exact=True)
        payment_region = payments.get_by_role("region", name="Tableau de données")
        payment = payment_region.locator("tbody tr[tabindex]").first
        expect(payment).to_be_visible(timeout=30000)
        for width in (1024, 800):
            page.set_viewport_size({"width": width, "height": 720})
            payment_region.focus()
            expect(payment_region).to_be_focused()
            assert payment_region.evaluate("""el => {
                const rect = el.getBoundingClientRect();
                el.scrollLeft = el.scrollWidth;
                const last = el.querySelector("tbody tr td:last-child").getBoundingClientRect();
                el.scrollLeft = 0;
                return rect.left >= -1 && rect.right <= innerWidth + 1 && last.right <= rect.right + 1;
            }"""), "payment table not contained or last column unreachable"
            assert payment.evaluate("""el => {
                const amount = el.cells[1];
                return amount.textContent.trim().length > 0 && amount.scrollWidth <= amount.clientWidth + 1;
            }"""), "payment amount clipped"
            payment.press("Enter")
            drawer = page.get_by_role("dialog")
            action = drawer.get_by_role("button", name="Reçu PDF", exact=True)
            expect(action).to_be_visible()
            action.focus()
            expect(action).to_be_focused()
            if browser_downloads and width == 800:
                check_pdf_download(page, action)
            page.keyboard.press("Escape")
            expect(drawer).not_to_be_visible()
        print("Keyboard payment table and receipt drawer passed at 1024 and 800", flush=True)
        print("Receipt table, amounts and keyboard PDF access passed at 1024 and 800", flush=True)
    finally:
        if original:
            page.set_viewport_size(original)


def workbook_reader(tenant, account):
    def sql(statement):
        return subprocess.run([
            "docker", "exec", "-i", "supabase_db_elimtiyaz-ci", "psql", "-X",
            "-U", "postgres", "-d", "postgres", "-At", "-v", "ON_ERROR_STOP=1",
            "--single-transaction", "--file=-", "--set=tenant=" + tenant,
            "--set=uid=" + account[0],
        ], input=statement, text=True, capture_output=True, check=True, timeout=60).stdout.strip()

    return sql


def packaged_purge(page, sql, tenant, baseline):
    """Only the disposable package, an isolated CI stack and its freshly seeded test school."""
    from playwright.sync_api import expect
    import time

    # Start from the persisted session, clear any import dialogs and open the
    # general settings route. All purge actions use the rendered controls.
    page.reload()
    page.get_by_text("Élèves & Parents", exact=True).first.wait_for(timeout=45000)
    page.evaluate("location.hash = '#/settings'")
    if (os.environ.get("GITHUB_ACTIONS") != "true"
            or not page.url.startswith("file:") or "/app.asar/dist/index.html" not in page.url
            or page.evaluate("JSON.parse(localStorage.getItem('el-imtiyaz.local-config')).supabase_url") != "http://localhost:54321"
            or page.evaluate("JSON.parse(localStorage.getItem('el-imtiyaz.session')).tenantId") != tenant
            or sql("select count(*) from tenants where id=:'tenant' and slug='ci-book-' || :'tenant';") != "1"):
        raise RuntimeError("Purge restricted to this run's disposable workbook fixture")
    preview = page.get_by_role("button", name="Prévisualiser (aucune suppression)", exact=True)
    execute = page.get_by_role("button", name="Purger définitivement", exact=True)
    expect(execute).to_be_disabled()
    preview.click()
    page.locator("#purge-confirm-phrase").fill("PURGER")
    expect(execute).to_be_enabled(timeout=60000)
    assert workbook_signature(sql) == baseline, "Preview changed the workbook"
    execute.click()
    confirm = page.get_by_role("button", name="Oui, purger définitivement", exact=True)
    started = time.monotonic()
    confirm.click()
    page.get_by_text(re.compile("^Purge exécutée")).first.wait_for(timeout=120000)
    print("Packaged purge seconds", round(time.monotonic()-started, 2), flush=True)
    for table in ("parents", "students", "ledger_entries", "payments", "installments"):
        assert sql(f"select count(*) from public.{table} where tenant_id=:'tenant';") == "0", table
    assert sql("select count(*) from academic_years where tenant_id=:'tenant' and is_current;") == "1"
    assert sql("select count(*) from user_profiles where tenant_id=:'tenant' and auth_user_id=:'uid';") == "1"


def workbook_acceptance(context, account, tenant, origin, workbook, request, anon, service_key,
                        race_against=None, recovery_against=None, packaged_page=None, crash_table=None, cancel=False):
    # Mirror T-626's isolated tenant and administrator. Neither the browser
    # nor the importer receives the database owner or service credential.
    from datetime import date
    from playwright.sync_api import expect

    sql = workbook_reader(tenant, account)
    now = date.today()
    start = now.year if now.month >= 9 else now.year - 1
    print("Preparing disposable workbook tenant", flush=True)
    sql(f"""
insert into public.tenants(id,slug,name) values (:'tenant','ci-book-' || :'tenant','Local workbook test');
with profile as (
  update public.user_profiles set tenant_id=:'tenant'::uuid, status='active'
  where auth_user_id=:'uid'::uuid returning id,tenant_id
)
insert into public.role_assignments(user_profile_id,tenant_id,role_id)
select p.id,p.tenant_id,r.id from profile p cross join public.roles r where r.code='super_admin';
insert into public.academic_years(tenant_id,code,label,start_date,end_date,term_structure,is_current,is_archived)
values (:'tenant','{start}-{start+1}','{start}-{start+1}','{start}-09-01','{start+1}-06-30','trimester',true,false);
insert into public.academic_years(tenant_id,code,label,start_date,end_date,term_structure,is_current,is_archived)
values (:'tenant','{start-1}-{start}','{start-1}-{start}','{start-1}-09-01','{start}-06-30','trimester',false,false);
""")
    if recovery_against is not None:
        workbook_interrupted_import(context.browser, account, origin, workbook, anon, sql,
                                    recovery_against, crash_table, cancel)
        return
    if race_against is not None:
        workbook_first_import_race(context.browser, account, tenant, origin, workbook, request,
                                   anon, service_key, sql, race_against)
        return
    page = packaged_page if packaged_page is not None else context.new_page()
    page.set_default_timeout(30000)
    if packaged_page is None:
        page.goto(origin)
    page.locator("input[type=email]").fill(account[1])
    page.locator("input[type=password]").fill(account[2])
    page.get_by_text("Se connecter", exact=True).click()
    page.get_by_text("Élèves & Parents", exact=True).first.click()
    page.get_by_text("Inscription groupée", exact=True).first.click()
    snapshots = []
    signatures = []
    import time
    for turn in ((0, 1, 2, 3) if packaged_page is not None else (1, 2, 3)):
        started = time.monotonic()
        print(f"Workbook preview {turn}", flush=True)
        page.get_by_role("button", name="Import Excel", exact=True).first.click()
        page.locator("input[type=file]").set_input_files(workbook)
        commit = page.get_by_role("button", name=re.compile(r"^Importer \("))
        commit.wait_for(timeout=90000)
        if turn == 1:
            viewport = page.viewport_size
            try:
                page.set_viewport_size({"width": 800, "height": 720})
                summary = page.get_by_role("region", name="Lignes par feuille")
                expect(summary).to_be_visible()
                summary.focus()
                expect(summary).to_be_focused()
                expect(summary.get_by_role("columnheader")).to_have_count(5)
                assert summary.evaluate("""el => {
                    el.scrollLeft = el.scrollWidth;
                    return el.querySelector('th:last-child').getBoundingClientRect().right
                        <= Math.min(innerWidth, el.getBoundingClientRect().right) + 1;
                }"""), "last preview column unreachable"
            finally:
                if viewport:
                    page.set_viewport_size(viewport)
        # Exercise the UI acknowledgement in this throwaway fixture only.
        confirm_fixture_cells(page)
        ack = page.get_by_role("checkbox", name=re.compile("J'ai examiné"))
        if ack.is_visible():
            ack.check()
        if turn == 3:
            # Simulate a separate writer between preview and confirmation.
            sql("""
update public.parents set email='concurrent-edit@example.invalid'
where id=(select id from public.parents where tenant_id=:'tenant' order by id limit 1);
""")
            commit.click()
            expect(page.get_by_text("Les données ont changé", exact=True)).to_be_visible(timeout=90000)
            assert sql("""
select count(*) from public.parents where tenant_id=:'tenant' and email='concurrent-edit@example.invalid';
""") == "1"
            print("Concurrent parent edit invalidated reviewed preview", flush=True)
            historical_preview_race(page, workbook, start, sql, request, anon, account)
            check_receipt_table(page, browser_downloads=packaged_page is None)
            break
        reviewed = time.monotonic()
        commit.click()
        print(f"Workbook commit {turn}", flush=True)
        done = page.get_by_role("button", name="Terminé", exact=True)
        done.wait_for(timeout=600000)
        expect(page.get_by_text("Import réussi", exact=True)).to_be_visible()
        summary = sql("""
select (select count(*) from public.parents where tenant_id=:'tenant' and deleted_at is null),
       (select count(*) from public.students where tenant_id=:'tenant' and deleted_at is null),
       (select count(*) from public.ledger_entries where tenant_id=:'tenant'),
       (select count(*) from public.payments where tenant_id=:'tenant'),
       (select count(*) from public.installments where tenant_id=:'tenant'),
       (select sum(amount) from public.payments where tenant_id=:'tenant'),
       (select sum(amount_due) from public.installments where tenant_id=:'tenant'),
       (select sum(amount_paid) from public.installments where tenant_id=:'tenant'),
       (select sum(amount_pending) from public.installments where tenant_id=:'tenant');
""").split("|")
        counts = list(map(int, summary[:5]))
        print("Workbook tenant counts (parents, students, ledger, payments, installments)", counts, flush=True)
        assert min(counts) > 0 and counts[1] >= 1100 and counts[2] > 1000 and all(summary[5:])
        signature = workbook_signature(sql)
        finished = time.monotonic()
        print("Workbook timing", "package" if packaged_page is not None else "renderer",
              turn, "preview", round(reviewed-started, 2), "commit and SQL readback",
              round(finished-reviewed, 2), "total", round(finished-started, 2), flush=True)
        if turn == 0:
            original = (summary, signature)
        else:
            if packaged_page is not None:
                assert original == (summary, signature), "Post-purge import changed financial or roster data"
            snapshots.append(summary)
            signatures.append(signature)
        done.click()
        expect(done).not_to_be_visible()
        # A completed generation invalidates every previously seeded cache.
        # Do not navigate away until the final writer has released admission.
        import time
        deadline = time.monotonic() + 30
        while sql("select count(*) from workbook_admission where tenant_id=:'tenant' and expires_at>clock_timestamp();") != "0":
            assert time.monotonic() < deadline
            page.wait_for_timeout(200)
        if turn == 0:
            packaged_purge(page, sql, tenant, signature)
        # The purge card requests F5 to discard cached data before rebuilding.
        page.reload()
        page.get_by_text("Élèves & Parents", exact=True).first.click()
        page.get_by_text("Inscription groupée", exact=True).first.click()
        if packaged_page is not None and turn == 2:
            # The previous edition covers the same year. Inspect it without approving
            # any uncertain matches or combining two versions of the same receipts.
            started = time.monotonic()
            page.get_by_role("button", name="Import Excel", exact=True).first.click()
            page.locator("input[type=file]").set_input_files(workbook.with_name("Suivis clients  2026_2027.xlsx"))
            overlap = page.locator("summary").filter(has_text="paiement(s) déjà compté(s)").first
            overlap.wait_for(timeout=120000)
            count = int(overlap.inner_text().split()[0])
            assert count == 652 and workbook_signature(sql) == signature
            expect(page.get_by_role("button", name=re.compile(r"^Importer \("))).to_be_disabled()
            page.locator("summary").filter(has_text="Journal des imports").first.click()
            selector = page.get_by_label("Classeur à examiner", exact=True)
            expect(selector.locator("option")).to_have_count(5)
            page.get_by_label("Filtrer les alertes", exact=True).select_option("changed")
            expect(page.get_by_text(re.compile(r"455 alertes affichées"))).to_be_visible()
            page.get_by_label("Décision", exact=True).select_option("À vérifier")
            save = page.get_by_role("button", name="Enregistrer la décision", exact=True)
            expect(save).to_be_disabled()
            page.get_by_label("Justification", exact=True).fill("Contrôle CI sans correction")
            save.click()
            expect(page.get_by_text("Décision enregistrée.", exact=True)).to_be_visible(timeout=30000)
            assert workbook_signature(sql) == signature
            assert sql("select count(*) from payment_conflict_reviews where tenant_id=:'tenant' and origin='import' and resolution='deferred' and finding_key like 'excel:%';") == "1"
            print("Mixed edition blocked and human audit recorded without ledger changes", flush=True)
            print("Comparison preview overlaps", count, "seconds", round(time.monotonic()-started, 2), flush=True)
            page.reload()
            page.get_by_text("Élèves & Parents", exact=True).first.click()
            page.get_by_text("Inscription groupée", exact=True).first.click()
            # Reopen the local journal without selecting or parsing the workbook again.
            page.get_by_role("button", name="Import Excel", exact=True).first.click()
            page.locator("summary").filter(has_text="Journal des imports").first.click()
            selector.select_option(index=1)
            page.get_by_label("Filtrer les alertes", exact=True).select_option("changed")
            page.locator("summary").filter(has_text="Historique de cette alerte").first.click()
            expect(page.get_by_text(re.compile("Contrôle CI sans correction")).last).to_be_visible()
            assert workbook_signature(sql) == signature
            print("Review history reopened after reload without financial changes", flush=True)
            page.reload()
            page.get_by_text("Élèves & Parents", exact=True).first.click()
            page.get_by_text("Inscription groupée", exact=True).first.click()
    assert snapshots[0] == snapshots[1], "workbook repeat changed counts or totals"
    assert signatures[0] == signatures[1], "workbook repeat changed business stream signatures"
    print("Authenticated workbook import and repeat stable across five SQL counts and four sums", flush=True)

    if packaged_page is not None:
        return signatures[0]

    # Five independent authenticated sessions, three users, one existing FI.
    # Use the owner connection only for fixtures and independent readback.
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier
    accounts = [account, create_account(request, service_key), create_account(request, service_key)]
    for other in accounts[1:]:
        uid = uuid.UUID(other[0])
        sql(f"""
with activated as (
  update public.user_profiles set tenant_id=:'tenant'::uuid, status='active'
  where auth_user_id='{uid}' returning id, tenant_id
)
insert into public.role_assignments(user_profile_id,tenant_id,role_id)
select p.id,p.tenant_id,r.id from activated p cross join public.roles r where r.code='financial_officer';
""")
    tokens = [sign_in(request, anon, accounts[i]) for i in (0, 1, 2, 0, 1)]
    fixture = json.loads(sql("""
select json_build_object('id',i.id,'args',json_build_object(
  'p_tenant_id',i.tenant_id,'p_parent_id',i.parent_id,'p_student_id',i.student_id,
  'p_category',i.category,'p_label',i.label,'p_amount_due',i.amount_due,
  'p_amount_paid',i.amount_paid,'p_amount_pending',i.amount_pending,
  'p_due_date',i.due_date,'p_paid_date',i.paid_date,'p_status',i.status,
  'p_academic_cycle',i.academic_cycle,'p_academic_year',ay.code))
from installments i join academic_years ay on ay.id=i.academic_year_id
where i.tenant_id=:'tenant' and i.source_type='bulk_import' and i.tranche_number=0
order by i.id limit 1;
"""))
    totals = """
select count(*),sum(amount_due),sum(amount_paid),sum(amount_pending),
 (select sum(amount) from payments where tenant_id=:'tenant')
from installments where tenant_id=:'tenant';
"""
    before = sql(totals)
    barrier = Barrier(5, timeout=15)

    def replay(index):
        barrier.wait()
        return request("/rest/v1/rpc/upsert_installment_from_import", anon, bearer=tokens[index],
                       data={**fixture["args"], "p_installment_ref": f"ci-replay-{index}"})

    with ThreadPoolExecutor(max_workers=5) as workers:
        replies = list(workers.map(replay, range(5)))
    assert all(r == [{"installment_id": fixture["id"], "was_inserted": False}] for r in replies)
    assert sql(totals) == before
    print("Five simultaneous registration retries across three accounts preserved identity and totals", flush=True)

    # Compare the actual authenticated aging RPC with independent base records.
    expected = json.loads(sql("""
select json_object_agg(parent_id, json_build_array(balance,origin)) from (
  select i.parent_id, sum(i.amount_due-i.amount_paid-i.amount_pending) balance,
    (array_agg(ay.label order by i.due_date,i.id))[1] origin
  from installments i left join academic_years ay on ay.id=i.academic_year_id
  where i.tenant_id=:'tenant' and i.amount_due>i.amount_paid+i.amount_pending
  group by i.parent_id
) open_rows;
"""))
    import time
    started = time.monotonic()
    rows = request("/rest/v1/rpc/compute_debt_aging_summary?select=parent_id,outstanding_amount,origin_academic_year",
                   anon, bearer=tokens[0], data={})
    actual = {r["parent_id"]: [r["outstanding_amount"], r["origin_academic_year"]]
              for r in rows if r["outstanding_amount"] > 0}
    assert expected and all(v[1] for v in expected.values()) and actual == expected
    print("Origin and open amount matched for", len(actual), "families in", round(time.monotonic()-started, 2), "seconds", flush=True)
    return signatures[0]


@contextmanager
def package_window(pw, dist, config, profile):
    import time
    assert config["supabase_url"] == "http://localhost:54321"
    binary = dist.parent / "node_modules/electron/dist/ElImtiyaz"
    profile.mkdir(exist_ok=True)
    (profile / "DevToolsActivePort").unlink(missing_ok=True)
    folder = str(profile)
    (profile / "config.json").write_text(json.dumps(config))
    proc = subprocess.Popen([
        str(binary), "--user-data-dir=" + folder, "--remote-debugging-port=0",
        "--remote-debugging-address=127.0.0.1", "--disable-background-networking",
        "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost",
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        port_file = profile / "DevToolsActivePort"
        for _ in range(300):
            if port_file.exists() and port_file.stat().st_size:
                break
            if proc.poll() is not None:
                raise RuntimeError("Packaged application exited before startup")
            time.sleep(.1)
        port = int(port_file.read_text().splitlines()[0])
        endpoint = f"http://127.0.0.1:{port}"
        print("Package debugging endpoint ready", flush=True)
        # Electron exposes the debugging port before creating its main
        # window. Wait for the ASAR target, never an initial blank tab.
        for _ in range(300):
            with urllib.request.urlopen(endpoint + "/json/list", timeout=3) as response:
                targets = json.load(response)
            if any(t.get("type") == "page" and "/app.asar/dist/index.html" in t.get("url", "")
                   for t in targets):
                break
            time.sleep(.1)
        else:
            print("Renderer targets", [(t.get("type"), urllib.parse.urlsplit(t.get("url", "")).scheme) for t in targets], flush=True)
            raise RuntimeError("Package window unavailable")
        print("Package ASAR target ready", flush=True)
        browser = pw.chromium.connect_over_cdp(endpoint)
        print("Package browser attached", flush=True)
        page = next(p for ctx in browser.contexts for p in ctx.pages
                    if p.url.startswith("file:") and "/app.asar/dist/index.html" in p.url)
        ctx = page.context
        page.wait_for_load_state("domcontentloaded")
        print("Package renderer loaded", flush=True)
        ctx.route("**/*", lambda route: route.continue_() if route.request.url.startswith(
            ("file://", "http://localhost:54321/")) else route.abort())
        page.evaluate("config => localStorage.setItem('el-imtiyaz.local-config', JSON.stringify(config))", config)
        page.reload(wait_until="domcontentloaded")
        page.set_viewport_size({"width": 1600, "height": 1000})
        yield page
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()


def open_crm_editor(page, account, code, *, student=False):
    from playwright.sync_api import expect

    email = page.locator("input[type=email]").first
    crm = page.get_by_text("Élèves & Parents", exact=True).first
    email.or_(crm).first.wait_for(timeout=45000)
    if email.is_visible():
        email.fill(account[1])
        page.locator("input[type=password]").fill(account[2])
        page.get_by_text("Se connecter", exact=True).click()
    crm.click()
    tab = re.compile("^Élèves" if student else "^Parents")
    page.get_by_role("tab", name=tab).click()
    search = page.get_by_placeholder("Rechercher un élève…" if student else "Rechercher par nom, téléphone, code…")
    search.fill(code)
    rows = page.get_by_role("tabpanel", name=tab).locator("tbody tr[tabindex]")
    expect(rows).to_have_count(1, timeout=30000)
    rows.first.press("Enter")
    page.get_by_role("button", name="Modifier", exact=True).first.click()
    editor = page.get_by_role("dialog", name="Modifier l'élève" if student else "Modifier le parent", exact=True)
    expect(editor).to_be_visible()
    return editor


def placement_signature(sql):
    return sql("""
select c.id, string_agg(s.student_code,',' order by s.student_code),count(s.id),
 count(s.id) filter (where s.gender is null)
from classes c join academic_years y on y.id=c.academic_year_id
 left join students s on s.class_id=c.id and s.tenant_id=c.tenant_id and s.grade_level_code=c.grade_code
where c.tenant_id=:'tenant' and y.code='2027-2028' and c.grade_code='1ap'
group by c.id order by c.id
""")


def check_packaged_schedule_and_placement(page, sql):
    from playwright.sync_api import expect
    from datetime import date

    print("Comparing packaged mixed schedule across Dashboard and Finance", flush=True)
    page.locator('nav a[href$="#/"]').first.click()
    # This fixture uses a settled September row and unpaid transport in
    # October. Both screens must show the range but age only October.
    due = page.get_by_test_id("wave-due-1")
    span = re.compile(r"15 sept\. 2026\s*→\s*15 oct\. 2026")
    expect(due).to_contain_text(span, timeout=30000)
    first = due.inner_text()
    page.locator('nav a[href$="/financials"]').first.click()
    page.get_by_role("tab", name="Tranches", exact=True).click()
    year = page.get_by_test_id("year-filter")
    year.click()
    page.get_by_role("option", name="2026-2027", exact=True).click()
    strip = page.get_by_test_id("strip-due-1")
    expect(strip).to_contain_text(span, timeout=30000)
    today = date.fromisoformat(page.evaluate("new Date().toISOString().slice(0,10)"))
    days = (today - date(2026,10,15)).days
    for line in (first, strip.inner_text()):
        assert not re.search(r"\b0 j de retard", line)
        if days > 30:
            lag = re.search(r"(\d+) j de retard", line)
            assert lag and int(lag[1]) in (days-1, days)
    print("Mixed schedule and unpaid date passed on both screens", flush=True)

    print("Splitting an actual draft in the packaged class studio", flush=True)
    page.locator('nav a[href$="/academics"]').first.click()
    page.get_by_role("tab", name="Niveaux & Classes").first.click()
    page.get_by_role("button",name="Constitution des Classes & Répartition").first.click()
    studio = page.get_by_role("dialog").last
    try:
        expect(studio).to_contain_text("2027-2028",timeout=30000)
    except AssertionError:
        print("Placement diagnostic. Dialogs", page.get_by_role("dialog").count(),
              "missing school year", studio.get_by_text("Année scolaire manquante",exact=True).count(),
              "selectors", studio.get_by_role("combobox").count(),flush=True)
        raise
    print("Class studio selected the correct successor year", flush=True)
    expect(studio.get_by_text("Non renseigné",exact=True)).to_have_count(2,timeout=30000)
    expect(studio.get_by_role("button",name="Confirmer la Répartition (0)")).to_be_disabled()
    print("Unassigned pupils visible and empty finalization refused",flush=True)
    studio.get_by_text("Créer ou diviser des sections",exact=True).click()
    studio.get_by_role("button",name="Répartir les élèves en réserve").click()
    halves = studio.get_by_role("button",name=re.compile(r"^Diviser .* en deux \(3\)"))
    expect(halves).to_have_count(2)
    halves.first.click()
    expect(halves).to_have_count(1)
    expect(studio.get_by_role("button",name=re.compile(r"^Diviser .* en deux \(2\)"))).to_have_count(1)
    print("Saving three draft classes and six pupils in one submission", flush=True)
    studio.get_by_role("button",name="Confirmer la Répartition (6)").click()
    expect(page.get_by_text("Constitution des classes validée",exact=True).first).to_be_visible(timeout=30000)
    signature = placement_signature(sql)
    rows = [line.split('|') for line in signature.splitlines()]
    assert sorted(int(r[2]) for r in rows) == [1,2,3]
    assert sum(int(r[3]) for r in rows) == 2
    assert sorted(code for r in rows for code in r[1].split(',')) == ["U"+str(n) for n in range(1,7)]
    print("SQL confirms grades, year, exact roster, two unspecified and section sizes 1/2/3",flush=True)
    return signature


def check_packaged_menus(page):
    """Exercise actual nav links and language controls with an authenticated administrator."""
    from playwright.sync_api import expect
    nav = page.locator("aside nav")
    links = nav.get_by_role("link")
    locales = [
        ("Changer de langue", "English", "en", "ltr", "Inter", "Collapse menu", "Expand menu",
         ["Dashboard", "Students & Parents", "Academics", "Finances", "Staff", "Automations", "Settings"]),
        ("Change language", "العربية", "ar", "rtl", "IBM Plex Sans Arabic", "طي القائمة", "توسيع القائمة",
         ["لوحة التحكم", "التلاميذ والأولياء", "التربية", "المالية", "الموظفون", "الأتمتة", "الإعدادات"]),
        ("تغيير اللغة", "Français", "fr", "ltr", "Inter", "Replier le menu", "Déplier le menu",
         ["Tableau de bord", "Élèves & Parents", "Pédagogie", "Finances", "Personnel", "Automatisations", "Paramètres"]),
    ]
    expect(links).to_have_count(7)
    destinations = links.evaluate_all("items => items.map(a => a.getAttribute('href'))")
    for switch, name, locale, direction, font, collapse, expand, labels in locales:
        print("Checking signed-in menu", locale, flush=True)
        page.get_by_role("button", name=switch, exact=True).click()
        page.get_by_role("menuitem", name=re.compile(name)).click()
        expect(page.locator("html")).to_have_attribute("lang", locale)
        expect(page.locator("html")).to_have_attribute("dir", direction)
        expect(links).to_have_text(labels)
        assert nav.evaluate("""async (node, font) => {
          const faces = await document.fonts.load('14px "' + font + '"', node.textContent)
          return faces.length > 0 && faces.every(f => f.status === 'loaded')
        }""", font)
        page.get_by_role("button", name=collapse, exact=True).click()
        for index, label in enumerate(labels):
            expect(nav.get_by_role("link", name=label, exact=True)).to_have_attribute("href", destinations[index])
        page.get_by_role("button", name=expand, exact=True).click()
        expect(links).to_have_text(labels)
    print("Three signed-in locales, seven destinations, expanded and collapsed names, RTL and fonts passed", flush=True)


def verify_packaged_reenrollment(pw, dist, config, path, account, tenant):
    """Exercise the real wizard against a separate local school with one returning student."""
    from playwright.sync_api import expect
    sql = workbook_reader(tenant, account)
    sql("""
insert into academic_years(tenant_id,code,label,start_date,end_date,term_structure,is_current,is_archived)
values(:'tenant','2025-2026','2025-2026','2025-09-01','2026-06-30','trimester',false,false);
insert into classes(tenant_id,academic_year_id,academic_level_id,section,code,name)
select y.tenant_id,y.id,l.id,'B','OLD-1AP-B','Ancienne section' from academic_years y
 join academic_levels l on l.tenant_id=y.tenant_id where y.tenant_id=:'tenant' and y.code='2025-2026';
insert into students(tenant_id,parent_id,student_code,first_name,last_name,date_of_birth,grade_level_code,grade_level_id,gender)
select p.tenant_id,p.id,'U7','Test','Reprise','2019-04-01','1ap',l.id,null
from parents p join academic_levels l on p.tenant_id=l.tenant_id where p.tenant_id=:'tenant';
insert into student_academic_histories(tenant_id,student_id,academic_year,cycle,grade_code,grade_year,class_id,gpa,decision)
select s.tenant_id,s.id,'2025-2026','primaire','1ap',1,c.id,8,'repeated' from students s
 join classes c on c.tenant_id=s.tenant_id and c.code='OLD-1AP-B' where s.tenant_id=:'tenant' and s.student_code='U7';
""")

    def saved():
        return sql("""
select s.grade_level_code,c.code,y.code,re.status,re.source_class_name,
 (select string_agg(i.tranche_number::text||'='||i.amount_due::int,',' order by i.tranche_number)
 from installments i where i.student_id=s.id and i.tenant_id=s.tenant_id and i.academic_year_id=y.id),
 (select count(*) from installments i where i.student_id=s.id),
 (select sum(amount)::int from ledger_entries where student_id=s.id and tenant_id=s.tenant_id),
 (select count(*) from ledger_entries where student_id=s.id and amount<=0)
from students s join classes c on c.id=s.class_id and c.tenant_id=s.tenant_id join academic_years y on y.id=c.academic_year_id
join re_enrollments re on re.student_id=s.id and re.target_class_id=s.class_id
where s.tenant_id=:'tenant' and s.student_code='U7' and s.gender is null;
""")

    def open_list(page):
        login = page.locator("input[type=email]").first
        crm = page.locator('nav a[href$="/crm"]').first
        login.or_(crm).first.wait_for(timeout=45000)
        if login.is_visible():
            login.fill(account[1])
            page.locator("input[type=password]").fill(account[2])
            page.get_by_text("Se connecter", exact=True).click()
        crm.click(timeout=45000)
        page.get_by_role("tab", name=re.compile("^Réinscription")).click()
        tab = page.get_by_role("tabpanel", name=re.compile("^Réinscription"))
        years = tab.get_by_role("combobox")
        years.first.click()
        page.get_by_role("option", name=re.compile("^2025-2026")).click()
        years.nth(1).click()
        page.get_by_role("option", name="2026-2027", exact=True).click()
        return tab

    print("Checking packaged re-enrollment into a code-only class", flush=True)
    with package_window(pw, dist, config, path) as page:
        tab = open_list(page)
        tab.get_by_role("button", name="Générer / Rafraîchir la liste").click()
        row = tab.locator("tbody tr[tabindex]").filter(has_text="Test Reprise")
        expect(row).to_have_count(1, timeout=30000)
        row.press("Enter")
        wizard = page.get_by_role("dialog", name=re.compile("^Réinscrire "))
        expect(wizard).to_contain_text("Ancienne section")
        wizard.get_by_role("combobox").nth(1).click()
        expect(page.get_by_role("option", name="Ancienne section")).to_have_count(0)
        page.get_by_role("option", name="1AP-A", exact=True).click()
        wizard.get_by_role("button", name="Suivant", exact=True).click()
        reduction = wizard.get_by_placeholder("ex. 5000", exact=True)
        reduction.fill("220001")
        wizard.get_by_role("button", name="Terminer").click()
        expect(wizard).to_contain_text("La remise dépasse les frais de scolarité")
        expect(reduction).to_have_value("220001")
        assert not saved()
        print("Excess reduction preserved the draft, correcting to 100000", flush=True)
        reduction.fill("100000")
        total = wizard.get_by_text("Total 2026-2027", exact=True).locator("..")
        expect(total).to_contain_text(re.compile(r"145\s*000"))
        wizard.get_by_role("button", name="Terminer").click()
        expect(page.get_by_text("Réinscription enregistrée", exact=True).first).to_be_visible(timeout=30000)
        expected = "1ap|1AP-A|2026-2027|re_enrolled|Ancienne section|0=25000,2=54500,3=65500|3|145000|0"
        assert saved() == expected
    with package_window(pw, dist, config, path) as page:
        tab = open_list(page)
        expect(tab.locator("tbody tr").filter(has_text="Test Reprise")).to_have_count(1, timeout=30000)
        assert saved() == expected
    print("Re-enrollment restart passed, source class kept, target confirmed. FI 25000 and tuition 0/54500/65500 equal the 145000 quote and ledger.", flush=True)


def verify_school_switch(pw, dist, config, request, service):
    """One ASAR profile, two synthetic schools and three accounts."""
    import tempfile
    from pathlib import Path
    from playwright.sync_api import expect

    accounts = []
    for label in ("CedarTrial", "OliveTrial"):
        school = str(uuid.uuid4())
        actor = create_account(request, service)
        sql = workbook_reader(school, actor)
        sql(f"""
insert into tenants(id,name,slug) values(:'tenant','Test','ci-access-' || :'tenant');
insert into academic_years(tenant_id,code,label,start_date,end_date,term_structure,is_current,is_archived)
values(:'tenant','2026-2027','2026-2027','2026-09-01','2027-06-30','trimester',true,false);
insert into academic_levels(tenant_id,cycle,year_label,year_number,grade_code,sort_order)
values(:'tenant','primaire','1AP',1,'1ap',1);
insert into classes(tenant_id,academic_year_id,academic_level_id,section,code)
select y.tenant_id,y.id,l.id,'A','1AP-A' from academic_years y join academic_levels l
 on l.tenant_id=y.tenant_id where y.tenant_id=:'tenant';
insert into parents(tenant_id,parent_code,first_name,last_name,primary_phone)
values(:'tenant','P01','Test','{label}','0550000099');
insert into payments(tenant_id,parent_id,payment_number,receipt_number,amount,method,status,category)
select tenant_id,id,'{label}','{label}',100,'cash','paid','tuition' from parents where tenant_id=:'tenant';
with activated as (
 update user_profiles set tenant_id=:'tenant',status='active',display_name='Administrator'
 where auth_user_id=:'uid' returning id,tenant_id
)
insert into role_assignments(tenant_id,user_profile_id,role_id)
select p.tenant_id,p.id,r.id from activated p cross join roles r where r.code='super_admin';
""")
        accounts.append((actor, school, label))
    worker = create_account(request, service)
    workbook_reader(accounts[1][1],worker)("""
with activated as (
 update user_profiles set tenant_id=:'tenant',status='active',display_name='Worker'
 where auth_user_id=:'uid' returning id,tenant_id
)
insert into role_assignments(tenant_id,user_profile_id,role_id)
select p.tenant_id,p.id,r.id from activated p cross join roles r where r.code='worker';
""")
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "switch"
        with package_window(pw, dist, config, path) as page:
            def enter(actor):
                email = page.locator("input[type=email]").first
                email.wait_for(timeout=45000)
                email.fill(actor[1])
                page.locator("input[type=password]").fill(actor[2])
                page.get_by_text("Se connecter", exact=True).click()
                page.locator('nav a[href$="/personnel"]').first.wait_for(timeout=45000)

            def leave():
                page.get_by_test_id("staff-profile-menu").click()
                with page.expect_event("load", timeout=30000):
                    page.get_by_role("menuitem", name="Se déconnecter").click()
                page.locator("input[type=email]").first.wait_for(timeout=30000)

            def palette():
                page.get_by_text("Rechercher…", exact=True).first.click()
                field = page.get_by_placeholder(re.compile("^Rechercher ou poser"))
                expect(field).to_be_visible()
                return field

            for i,(actor, school, label) in enumerate(accounts):
                print("Checking packaged school", i + 1, flush=True)
                enter(actor)
                if i == 0:
                    check_packaged_menus(page)
                page.locator('nav a[href$="/settings"]').first.click()
                page.get_by_role("tab",name="Synchronisation").first.click()
                page.get_by_role("button",name="Base hors ligne",exact=True).click()
                page.locator('[name="local-alias"]').fill("copy" + str(i))
                page.locator('[name="local-secret"]').fill("private synthetic trial")
                page.get_by_role("button",name="Créer une copie depuis le serveur").click()
                expect(page.get_by_text("Enregistrement local confirmé",exact=True)).to_be_visible(timeout=30000)
                expect(page.get_by_role("button",name=re.compile(label,re.I)).first).to_be_visible()
                page.get_by_role("button",name="Verrouiller la base").click()
                print("Checking packaged search and recent results", i+1, flush=True)
                field = palette()
                dialog = page.get_by_role("dialog").last
                expect(dialog).not_to_contain_text(re.compile(accounts[1-i][2],re.I))
                field.fill("Trial")
                result = dialog.get_by_text(re.compile(label,re.I)).first
                expect(result).to_be_visible(timeout=15000)
                expect(dialog).not_to_contain_text(re.compile(accounts[1-i][2],re.I))
                result.click()
                page.wait_for_function("() => localStorage.getItem('el-imtiyaz.session') && Object.keys(localStorage).some(k => k.startsWith('el-imtiyaz:recent-searches') && k.includes('" + school + "'))")
                # Search navigation loads CRM lazily. Escape before the drawer
                # mounts leaves it blocking the next navigation.
                details = page.get_by_text("Coordonnées Administratives", exact=True).first
                expect(details).to_be_visible(timeout=30000)
                page.keyboard.press("Escape")
                expect(details).to_be_hidden()
                print("Checking recent search after leaving CRM", i+1, flush=True)
                page.locator('nav a[href$="/settings"]').first.click()
                palette()
                expect(page.get_by_role("dialog").last).to_contain_text(re.compile(label,re.I))
                page.keyboard.press("Escape")
                expect(field).to_be_hidden()
                print("Signing out of packaged school", i+1, flush=True)
                leave()

            print("Checking restricted staff on the same profile", flush=True)
            enter(worker)
            page.locator('nav a[href$="/personnel"]').first.click()
            expect(page.get_by_role("tab",name="Mon espace")).to_be_visible()
            expect(page.get_by_role("tab",name="Annuaire & Profils")).to_have_count(0)
            expect(page.locator('nav a[href$="/financials"]')).to_have_count(0)
            field = palette()
            dialog = page.get_by_role("dialog").last
            expect(dialog).not_to_contain_text(re.compile("OliveTrial",re.I))
            expect(dialog).not_to_contain_text("Paiements")
            field.fill("Trial")
            expect(dialog).to_contain_text("Aucun résultat")
            page.keyboard.press("Escape")
            leave()
        with package_window(pw, dist, config, path) as page:
            page.get_by_role("button",name="Base hors ligne",exact=True).click(timeout=45000)
            page.locator('[name="local-alias"]').fill("copy0")
            page.locator('[name="local-secret"]').fill("private synthetic trial")
            page.get_by_role("button",name="Ouvrir la base").click()
            expect(page.get_by_role("button",name=re.compile("CedarTrial",re.I)).first).to_be_visible()
            expect(page.locator("body")).not_to_contain_text(re.compile("OliveTrial",re.I))
            page.get_by_role("button",name="Verrouiller la base").click()
            print("Packaged profile switched between two schools and restricted staff, then reopened the first encrypted snapshot.", flush=True)
            actor, school, _ = accounts[0]
            sql = workbook_reader(school,actor)
            sql("""
insert into academic_years(tenant_id,code,label,start_date,end_date,term_structure,is_current,is_archived)
values(:'tenant','2027-2028','2027-2028','2027-09-01','2028-06-30','trimester',false,false);
insert into students(tenant_id,parent_id,student_code,first_name,last_name,date_of_birth,
 grade_level_code,grade_level_id,gender)
select p.tenant_id,p.id,'U'||n,'Test','Placement'||n,'2019-04-01','1ap',l.id,
 case n%3 when 1 then 'male' when 2 then 'female' end
from parents p join academic_levels l on p.tenant_id=l.tenant_id
cross join generate_series(1,6) as n where p.tenant_id=:'tenant';
insert into installments(tenant_id,parent_id,student_id,academic_year_id,category,label,tranche_number,
 amount_due,amount_paid,due_date,status)
select s.tenant_id,s.parent_id,s.id,y.id,v.category,'Tranche 1',1,100,v.paid,v.due,v.status
from students s join academic_years y on s.tenant_id=y.tenant_id and y.is_current
join (values ('U1','tuition',100,date '2026-09-15','paid'),
             ('U2','transport',0,date '2026-10-15','unpaid')) v(code,category,paid,due,status)
on v.code=s.student_code where s.tenant_id=:'tenant';
""")
            enter(actor)
            saved = check_packaged_schedule_and_placement(page,sql)
        with package_window(pw, dist, config, path) as page:
            login = page.locator("input[type=email]").first
            classes = page.locator('nav a[href$="/academics"]').first
            login.or_(classes).first.wait_for(timeout=45000)
            if login.is_visible():
                enter(actor)
            classes.click()
            page.get_by_role("tab", name="Niveaux & Classes").first.click()
            page.get_by_role("button",name="Constitution des Classes & Répartition").first.click()
            studio = page.get_by_role("dialog").last
            expect(studio.get_by_role("button",name="Confirmer la Répartition (6)")).to_be_enabled(timeout=30000)
            expect(studio).to_contain_text("2027-2028")
            assert placement_signature(sql) == saved
            print("The restarted package reloaded six assignments and the SQL roster stayed identical.",flush=True)
        verify_packaged_reenrollment(pw, dist, config, Path(folder) / "renewal", accounts[1][0], accounts[1][1])


def verify_package(pw, dist, config, workbook, request, anon, service_key):
    """Two independent ASAR profiles, including a cold process restart."""
    import tempfile
    from pathlib import Path
    from playwright.sync_api import expect

    tenant = str(uuid.uuid4())
    account = create_account(request, service_key)
    sql = workbook_reader(tenant, account)
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        with package_window(pw, dist, config, root / "import") as page:
            workbook_acceptance(page.context, account, tenant, None, workbook, request, anon,
                                service_key, packaged_page=page)
            print("Packaged Electron import, retry and stale confirmation passed", flush=True)

        # Imported parents legitimately carry an empty first_name (the
        # canonical TUTEUR rules store the family name only), so select any
        # non-deleted parent with a family name; a missing row must fail with
        # a controlled message instead of an opaque unpack error.
        code = sql("""
select id::text || '|' || parent_code from public.parents where tenant_id=:'tenant'
and deleted_at is null and length(trim(last_name))>0
and primary_phone='(inconnu)' and preferred_language='fr'
order by id limit 1;
""")
        if "|" not in code:
            raise RuntimeError("Local endpoint parent selection: no named imported parent row")
        identifier, code = code.split("|", 1)
        parent = uuid.UUID(identifier)
        assert code
        other = create_account(request, service_key)
        uid = uuid.UUID(other[0])
        sql(f"""
with activated as (
  update public.user_profiles set tenant_id=:'tenant'::uuid, status='active'
  where auth_user_id='{uid}' returning id, tenant_id
)
insert into public.role_assignments(user_profile_id,tenant_id,role_id)
select p.id,p.tenant_id,r.id from activated p cross join public.roles r where r.code='super_admin';
""")
        def stored():
            return sql(f"select occupation from parents where tenant_id=:'tenant' and id='{parent}';")

        for mode, second in (("same", account), ("distinct", other)):
            left, right = root / (mode + "-a"), root / (mode + "-b")
            winner, draft = "Bureau A " + mode, "Bureau B " + mode
            with package_window(pw, dist, config, left) as a, package_window(pw, dist, config, right) as b:
                first = open_crm_editor(a, account, code)
                stale = open_crm_editor(b, second, code)
                field = stale.get_by_placeholder("Ingénieur")
                field.fill(draft)
                first.get_by_placeholder("Ingénieur").fill(winner)
                first.get_by_role("button", name="Enregistrer", exact=True).click()
                expect(first).not_to_be_visible(timeout=15000)
                assert stored() == winner
                save = stale.get_by_role("button", name="Enregistrer", exact=True)
                if save.is_enabled():
                    save.focus()
                    b.keyboard.press("Enter")
                expect(b.get_by_text(re.compile("Cette fiche a changé")).first).to_be_visible(timeout=15000)
                expect(field).to_have_value(draft)
                assert stored() == winner
                print("Concurrent draft retained and stale edit refused", mode, flush=True)

            with package_window(pw, dist, config, left) as a, package_window(pw, dist, config, right) as b:
                for page, user in ((a, account), (b, second)):
                    fresh = open_crm_editor(page, user, code)
                    expect(fresh.get_by_placeholder("Ingénieur")).to_have_value(winner)
                fresh.get_by_placeholder("Ingénieur").fill(draft)
                fresh.get_by_role("button", name="Enregistrer", exact=True).click()
                expect(fresh).not_to_be_visible(timeout=15000)
                assert stored() == draft
                print("Both restarted editors agree and fresh save persisted", mode, flush=True)


        # Separate saves expose accidental replacement of a legacy phone
        # during language-only edits. Compare independent DB fields each time.
        def contact_state():
            return sql(f"""
select primary_phone || '|' || preferred_language || '|' ||
 md5(jsonb_build_array(first_name,last_name,email,occupation,secondary_phone,address)::text)
from parents where id='{parent}' and tenant_id=:'tenant' and deleted_at is null;
""")

        phone, language, unchanged = contact_state().split("|")
        assert phone == "(inconnu)" and language == "fr"
        replacement_phone = "0551000001"
        for step in ("language", "phone", "restart"):
            with package_window(pw, dist, config, root / "contact") as page:
                editor = open_crm_editor(page, account, code)
                number = editor.get_by_placeholder("0550 12 34 56").first
                selector = editor.get_by_role("combobox", name="Langue préférée", exact=True)
                print("Checking packaged contact", step, flush=True)
                expect(number).to_have_value(phone)
                expect(selector).to_have_text("Français" if language == "fr" else "English")
                if step == "restart":
                    break
                if step == "language":
                    selector.click()
                    page.get_by_role("option", name="English", exact=True).click()
                    language = "en"
                else:
                    number.fill(replacement_phone)
                    phone = replacement_phone
                editor.get_by_role("button", name="Enregistrer", exact=True).click()
                expect(editor).not_to_be_visible(timeout=15000)
                assert contact_state() == f"{phone}|{language}|{unchanged}"

        before = workbook_signature(sql)
        with package_window(pw, dist, config, root / "replay") as page:
            page.locator("input[type=email]").fill(account[1])
            page.locator("input[type=password]").fill(account[2])
            page.get_by_text("Se connecter", exact=True).click()
            page.get_by_text("Élèves & Parents", exact=True).first.click()
            page.get_by_text("Inscription groupée", exact=True).first.click()
            page.get_by_role("button", name="Import Excel", exact=True).first.click()
            page.locator("input[type=file]").set_input_files(workbook)
            commit = page.get_by_role("button", name=re.compile(r"^Importer \("))
            commit.wait_for(timeout=90000)
            confirm_fixture_cells(page)
            ack = page.get_by_role("checkbox", name=re.compile("J'ai examiné"))
            if ack.is_visible():
                ack.check()
            commit.click()
            page.get_by_role("button", name="Terminé", exact=True).wait_for(timeout=600000)
            expect(page.get_by_text("Import réussi", exact=True)).to_be_visible()
        assert contact_state() == f"{replacement_phone}|en|{unchanged}"
        assert before and workbook_signature(sql) == before
        print("Packaged parent language, legacy phone, restart and replay passed", flush=True)

        # Imported pupils can lack a birth date: the ETAT workbook carries
        # no birth dates at all, so the import writes the DATA-018 pinned
        # placeholder (2000-01-01, "Non renseigné"), never NULL. Exercise a
        # middle-name edit and clearing it again in a separate process.
        # Compare real columns rather than renderer defaults.
        identity = sql("""
select id::text || '|' || student_code from students where tenant_id=:'tenant'
and deleted_at is null and length(trim(first_name))>0 and length(trim(last_name))>0
and date_of_birth = '2000-01-01' and middle_name is null order by id limit 1;
""")
        if "|" not in identity:
            raise RuntimeError("Local endpoint student selection: no eligible imported student row")
        sid, student_code = identity.split("|", 1)
        student_id = uuid.UUID(sid)
        def student_state():
            return sql(f"""
select md5(jsonb_build_array(date_of_birth,gender,class_id,grade_level_code,medical_notes,
 transport_tier,enrollment_status,is_active,payment_plan,first_name,last_name,parent_id)::text)
from students where id='{student_id}' and tenant_id=:'tenant';
""")
        baseline = student_state()
        assert baseline
        for current, replacement in (("", "Exemple"), ("Exemple", "")):
            with package_window(pw, dist, config, root / "pupil") as page:
                editor = open_crm_editor(page, account, student_code, student=True)
                field = editor.get_by_label("Deuxième prénom", exact=True)
                expect(field).to_have_value(current)
                # The DATA-018 placeholder is the honest value for imported
                # pupils without a birth date; the isolation check below
                # proves the middle-name edit leaves it byte-identical.
                expect(editor.locator("input[type=date]")).to_have_value("2000-01-01")
                field.fill(replacement)
                editor.get_by_role("button", name="Enregistrer", exact=True).click()
                expect(editor).not_to_be_visible(timeout=15000)
                assert student_state() == baseline, "unrelated student fields changed"
                assert sql(f"""
select coalesce(middle_name,'') from students where id='{student_id}' and tenant_id=:'tenant';
""") == replacement
        print("Packaged middle-name edit and clearing preserved other pupil fields", flush=True)


def verify_renderer(request, anon, account, tenant, service_key):
    from functools import partial
    from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
    from pathlib import Path
    from threading import Thread
    from playwright.sync_api import sync_playwright, expect

    # Synthetic fixture only. All decisions go through the actual renderer.
    parent, first, second = [str(uuid.uuid4()) for _ in range(3)]
    print("Installing synthetic payment pair", flush=True)
    subprocess.run([
        "docker", "exec", "-i", "supabase_db_elimtiyaz-ci", "psql", "-X",
        "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1",
        "--single-transaction", "--file=-", "--set=tenant=" + tenant,
        "--set=parent=" + parent, "--set=first=" + first, "--set=second=" + second,
    ], input="""
insert into public.parents (id, tenant_id, parent_code, first_name, last_name, primary_phone)
values (:'parent', :'tenant', 'CI90', 'Synthetic', 'Family', '0550000090');
insert into public.payments
(id, tenant_id, parent_id, payment_number, receipt_number, amount, method, status, category)
values (:'first', :'tenant', :'parent', 'CI90-A', 'CI90', 53211, 'cash', 'paid', 'tuition'),
       (:'second', :'tenant', :'parent', 'CI90-B', 'CI90', 53212, 'cash', 'paid', 'tuition');
""", text=True, capture_output=True, check=True, timeout=30)

    class QuietHandler(SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

    dist = Path(__file__).resolve().parents[2] / "elimtiyaz-desktop" / "dist"
    key = "duplicate_event:dup-receipt:CI90"
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(dist))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        origin = "http://127.0.0.1:" + str(server.server_port)
        browser = pw.chromium.launch(channel="chrome", args=[
            "--no-proxy-server", "--host-resolver-rules=MAP localhost 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"])
        context = browser.new_context(service_workers="block", viewport={"width": 1600, "height": 1000})
        config = dict(supabase_url="http://localhost:54321", supabase_anon_key=anon, supabase_use_supabase=True)
        context.add_init_script("localStorage.setItem('el-imtiyaz.local-config', JSON.stringify(" + json.dumps(config) + "))")
        if "--package" in sys.argv[2:]:
            verify_school_switch(pw, dist, config, request, service_key)
        submissions = []

        def local_only(route):
            req = route.request
            if not req.url.startswith((origin + "/", "http://localhost:54321/")):
                return route.abort()
            if req.method == "POST" and urllib.parse.urlsplit(req.url).path == "/rest/v1/payment_conflict_reviews":
                submissions.append(req.post_data_json)
                if len(submissions) == 1:
                    return route.fulfill(status=409, json={"message": "CI_PRIVATE_FAILURE", "code": "23505"},
                                         headers={"Access-Control-Allow-Origin": origin})
            route.continue_()

        context.route("**/*", local_only)
        page = context.new_page()
        page.set_default_timeout(30000)
        page.goto(origin)
        print("Signing in through Desktop", flush=True)
        page.locator("input[type=email]").fill(account[1])
        page.locator("input[type=password]").fill(account[2])
        page.get_by_text("Se connecter", exact=True).click()
        page.get_by_text("Finances", exact=True).first.click()
        balance = page.get_by_role("tab", name=re.compile("^Reste à payer"))
        expect(balance).to_have_count(1)
        balance.click()
        views = page.get_by_role("group", name="Vues du reste à payer")
        overview = views.get_by_role("button", name="Vue d’ensemble")
        history = views.get_by_role("button", name="Suivi par famille")
        expect(overview).to_have_attribute("aria-pressed", "true")
        history.click()
        expect(history).to_have_attribute("aria-pressed", "true")
        expect(page.get_by_text(re.compile("^Reste à payer sur les tranches ·"))).to_be_visible()
        expect(balance).to_have_attribute("aria-selected", "true")
        overview.click()
        expect(overview).to_have_attribute("aria-pressed", "true")
        print("Unified family balance navigation passed", flush=True)
        print("Opening staff diagnostics", flush=True)
        page.get_by_text("Diagnostic & Requêtes", exact=True).click()

        def field(name):
            return page.get_by_test_id("webhook-finding-" + name + "-" + key)

        print("Waiting for shared receipt", flush=True)
        field("evidence").click()
        note = "Comparer les deux reçus"
        field("resolution").select_option("deferred")
        field("note").fill(note)
        for payment, amount in ((first, "53211"), (second, "53212")):
            page.get_by_test_id("webhook-finding-open-" + key + "-" + payment).click()
            panel = page.get_by_role("tabpanel", name="Paiements", exact=True)
            row = panel.locator("tbody tr")
            expect(row).to_have_count(1)
            expect(row).to_contain_text(re.compile(amount[:2] + r"\s*" + amount[2:]))
            expect(page.get_by_role("dialog")).to_have_count(0)
            row.get_by_text(re.compile(amount[:2] + r"\s*" + amount[2:])).click()
            dialog = page.get_by_role("dialog")
            expect(dialog).to_contain_text(re.compile(amount[:2] + r"\s*" + amount[2:]))
            page.keyboard.press("Escape")
            expect(dialog).not_to_be_visible()
            panel.get_by_role("button", name="Retour au diagnostic").click()
            expect(field("resolution")).to_have_value("deferred")
            expect(field("note")).to_have_value(note)
        print("Both exact payment rows, drawers and returns passed", flush=True)
        field("save").click()
        expect(page.get_by_text("Décision non enregistrée.", exact=False).first).to_be_visible()
        expect(field("note")).to_have_value(note)
        expect(field("resolution")).to_have_value("deferred")
        print("Failed save retained draft", flush=True)
        expect(page.locator("body")).not_to_contain_text("CI_PRIVATE_FAILURE")
        field("save").click()
        expect(page.get_by_text("Décision enregistrée", exact=True).first).to_be_visible()
        print("Review save acknowledged", flush=True)
        assert len(submissions) == 2 and submissions[0] == submissions[1]
        context.close()
        # Fresh browser storage and a separate staff account for imports.
        importer = browser.new_context(service_workers="block", viewport={"width": 1600, "height": 1000})
        importer.add_init_script("localStorage.setItem('el-imtiyaz.local-config', JSON.stringify(" + json.dumps(config) + "))")
        importer.route("**/*", lambda route: route.continue_() if route.request.url.startswith(
            (origin + "/", "http://localhost:54321/")) else route.abort())
        workbook = dist.parents[1] / "Excel" / "2027-2026.xlsx"
        if "--package" in sys.argv:
            verify_package(pw, dist, config, workbook, request, anon, service_key)
        expected = workbook_acceptance(importer, create_account(request, service_key), str(uuid.uuid4()),
                                       origin, workbook, request, anon, service_key)
        importer.close()
        # All acceptance cases remain mandatory, but a failure in one must
        # not prevent the other from collecting its independent local evidence.
        failed_cases = []
        for case, options in (("first-import race", {"race_against": expected}),
                              ("durable batch recovery", {"recovery_against": expected}),
                              ("clerk cancellation", {"recovery_against": expected, "cancel": True}),
                              *((f"process termination {table}", {"recovery_against": expected, "crash_table": table})
                                for table in ("ledger_entries", "payments", "installments"))):
            scenario_context = browser.new_context(service_workers="block")
            try:
                workbook_acceptance(scenario_context, create_account(request, service_key),
                                    str(uuid.uuid4()), origin, workbook, request, anon,
                                    service_key, **options)
            except Exception as exc:
                failed_cases.append(case)
                print("[T661-DIAG] failure_dump case:", case,
                      t661_exception_summary(exc), flush=True)
                t661_annotation("failed case " + case + " exc=" + t661_exception_summary(exc))
                print("Workbook acceptance case failed:", case, type(exc).__name__, flush=True)
            finally:
                scenario_context.close()
        browser.close()
        server.shutdown()
        assert not failed_cases, "one or more mandatory workbook acceptance cases failed"
    token = sign_in(request, anon, account)
    row, = request("/rest/v1/payment_conflict_reviews?select=tenant_id,note,resolution,payment_ids&finding_key=eq." + key,
                   anon, bearer=token)
    assert row["tenant_id"] == tenant and row["note"] == note and row["resolution"] == "deferred"
    assert sorted(row["payment_ids"]) == sorted([first, second])
    print("Desktop staff login, failed save, identical retry and fresh authenticated readback passed.")

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        # Only controlled messages are safe. Never print exceptions that may include a response.
        if isinstance(exc, RuntimeError) and str(exc).startswith("Local endpoint "):
            t661_annotation("smoke failed " + t661_exception_summary(exc))
            print(str(exc), file=sys.stderr)
        else:
            import traceback
            lines = [str(frame.lineno) for frame in traceback.extract_tb(exc.__traceback__) if frame.filename == __file__]
            t661_annotation("smoke failed " + type(exc).__name__ + " lines " + ",".join(lines))
            print("Local stack smoke failed: " + type(exc).__name__ + " lines " + ",".join(lines), file=sys.stderr)
        sys.exit(1)
