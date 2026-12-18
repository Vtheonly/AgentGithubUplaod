"""CI-only PG15 compatibility projection for the immutable 0001 and 0009 migrations.

No production path: fixed ephemeral RUNNER_TEMP scratch directory, fixed
local Docker container, exact canonical source hash. PG18 pg_dump-style
named NOT NULL table constraints duplicate inline NOT NULL declarations.
PG15 cannot represent those named catalog entries; inline enforcement remains.
No other SQL is rewritten, no security policies are modified.
"""
import hashlib
import os
from pathlib import Path
import re
import subprocess
import sys

BASELINE = "0001_initial_consolidated_schema.sql"
EXPECTED_SHA = "d0639aff8ecfd4dcc5d3e5c4db57eed7737d7c0a6aa6096409a3fe1bd0f7ec27"
EXPECTED_COUNT = 917
REVIEWS = "0009_payment_conflict_reviews.sql"
REVIEWS_SHA = "a65a2b77f4bd880f3849cc69f8fd89b96aec088605d3c4753159f8fcad8f305e"
REVIEW_TARGETS = {("payment_conflict_reviews", name) for name in ("tenant_id", "finding_key")}
TABLE_START = re.compile(rb"create table public\.([a-z0-9_]+) \(\n")
NAMED = re.compile(rb"  constraint ([a-z0-9_]+) NOT NULL ([a-z0-9_]+),\n")
INLINE = re.compile(rb"  ([a-z0-9_]+) [^\r\n]+ not null,\n")
ANY_NAMED = re.compile(rb"\s*constraint\s+\S+\s+not null\s+\S+", re.I)

def require(ok, message):
    if not ok:
        raise ValueError(message)

def project(raw, expected_count=EXPECTED_COUNT):
    """Remove whole exact redundant lines; fail closed on unexpected form."""
    result, expected = [], set()
    table = None
    inline = set()
    for line in raw.splitlines(keepends=True):
        start = TABLE_START.fullmatch(line)
        if start:
            require(table is None, "nested table declaration")
            table = start[1].decode()
            inline = set()
        if table is not None and line == b");\n":
            table = None
            inline = set()
        if table is not None:
            column = INLINE.fullmatch(line)
            if column and column[1] != b"constraint":
                inline.add(column[1])
        match = NAMED.fullmatch(line)
        if match:
            require(table is not None, "named constraint outside a public table")
            require(match[2] in inline, "named constraint has no same-table inline NOT NULL")
            key = (table, match[2].decode())
            require(key not in expected, "duplicate named constraint target")
            expected.add(key)
            continue
        require(not ANY_NAMED.match(line), "unrecognized named NOT NULL form")
        result.append(line)
    require(table is None, "unterminated public table")
    require(len(expected) == expected_count, "unexpected named NOT NULL count")
    return b"".join(result), expected

def self_test():
    good = (b"create table public.t (\n  a integer not null,\n"
            b"  constraint t_a_not_null NOT NULL a,\n"
            b"  constraint t_pk PRIMARY KEY (a)\n);\n"
            b"alter table public.t enable row level security;\n")
    projected, columns = project(good, 1)
    require(columns == {("t", "a")}, "positive target")
    require(projected == good.replace(b"  constraint t_a_not_null NOT NULL a,\n", b""), "byte preservation")
    bad = [
        good.replace(b"a integer not null,", b"a integer,"),
        good.replace(b"NOT NULL a,", b"NOT NULL b,"),
        good.replace(b"NOT NULL a,", b"NOT NULL a"),
        good.replace(b"  constraint t_a_not_null NOT NULL a,\n", b""),
        good + b"  constraint outside NOT NULL a,\n",
        good.replace(b"  constraint t_a_not_null NOT NULL a,\n", b"  constraint t_a_not_null NOT NULL a,\n  constraint repeated NOT NULL a,\n"),
    ]
    for sample in bad:
        try:
            project(sample, 1)
        except ValueError:
            continue
        raise AssertionError("invalid projection input accepted")
    print("PG15 projection controls: 7/7")

def source_and_scratch(mode):
    require(os.environ.get("GITHUB_ACTIONS") == "true", "CI only")
    root = Path(__file__).resolve().parents[2]
    source = root / "elimtiyaz-desktop/supabase/migrations"
    scratch = Path(os.environ["RUNNER_TEMP"]).resolve() / "elimtiyaz-local-stack/supabase/migrations"
    require(scratch.is_dir() and scratch.resolve() == scratch and not scratch.is_relative_to(root), "scratch directory guard")
    require(set(p.name for p in source.glob("*.sql")) == set(p.name for p in scratch.glob("*.sql")), "chain filenames differ")
    raw = (source / BASELINE).read_bytes()
    require(hashlib.sha256(raw).hexdigest() == EXPECTED_SHA, "canonical baseline hash drift")
    projected, targets = project(raw)
    review_raw = (source / REVIEWS).read_bytes()
    require(hashlib.sha256(review_raw).hexdigest() == REVIEWS_SHA, "canonical review migration hash drift")
    review_projected, review_targets = project(review_raw, len(REVIEW_TARGETS))
    require(review_targets == REVIEW_TARGETS, "unexpected payment review NOT NULL targets")
    for path in source.glob("*.sql"):
        other = scratch / path.name
        require(not other.is_symlink(), "scratch symlink refused")
        if path.name == REVIEWS and mode != "prepare":
            require(other.read_bytes() == review_projected, "scratch review projection differs from expected")
        elif path.name != BASELINE:
            require(path.read_bytes() == other.read_bytes(), "successor migration bytes changed")
    return source, scratch, raw, projected, targets, review_projected

def sql(query):
    return subprocess.check_output(
        ["docker", "exec", "supabase_db_elimtiyaz-ci", "psql", "-X", "-U", "postgres",
         "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-At", "-F", "\t", "-c", query],
        text=True, stderr=subprocess.DEVNULL, timeout=60,
    ).strip().splitlines()

def verify_required_columns(targets):
    actual = {tuple(line.split("\t")) for line in sql(
        "select c.relname,a.attname from pg_attribute a join pg_class c on c.oid=a.attrelid "
        "join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' "
        "and c.relkind in ('r','p') and a.attnum>0 and not a.attisdropped and a.attnotnull"
    )}
    require(targets <= actual, "missing expected enforced NOT NULL columns")
    print(f"PG15 catalog: {len(targets)}/{len(targets)} original NOT NULL targets enforced")

def verify_baseline(raw, targets):
    verify_required_columns(targets)
    expected_rls = set(re.findall(rb"^alter table public\.([a-z0-9_]+) enable row level security;$", raw, re.M))
    actual_rls = {x.encode() for x in sql(
        "select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace "
        "where n.nspname='public' and c.relrowsecurity"
    )}
    require(len(expected_rls) == 99 and expected_rls <= actual_rls, "baseline RLS coverage mismatch")
    print("PG15 catalog: 99/99 baseline public tables have RLS enabled")
    expected_force = set(re.findall(rb"^alter table public\.([a-z0-9_]+) force row level security;$", raw, re.M))
    actual_force = {x.encode() for x in sql(
        "select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace "
        "where n.nspname='public' and c.relforcerowsecurity"
    )}
    require(expected_force <= actual_force, "baseline FORCE RLS coverage mismatch")
    print(f"PG15 catalog: {len(expected_force)}/{len(expected_force)} original FORCE RLS tables")
    # Exact policy identifiers, not merely a total; all SQL bytes that create
    # them are untouched. This is catalog shape, not persona acceptance.
    matches = re.findall(rb"^create policy ([a-z0-9_]+) on (public|storage)\.([a-z0-9_]+)\b", raw, re.M)
    expected_policies = {(s.decode(), t.decode(), p.decode()) for p,s,t in matches}
    actual_policies = {tuple(line.split("\t")) for line in sql(
        "select schemaname,tablename,policyname from pg_policies where schemaname in ('public','storage')"
    )}
    require(len(expected_policies) == 264 and expected_policies <= actual_policies, "baseline policy catalog mismatch")
    print("PG15 catalog: 264/264 baseline policy identifiers present")

def main():
    mode = sys.argv[1]
    if mode == "self-test":
        self_test()
        return
    source, scratch, raw, projected, targets, review_projected = source_and_scratch(mode)
    path = scratch / BASELINE
    if mode == "prepare":
        require(path.read_bytes() == raw, "scratch baseline was not byte-identical")
        require(sql("show server_version_num") == ["150008"], "unreviewed local PG version")
        require(sql("select count(*) from pg_available_extensions where name='pgjwt'") == ["1"], "pgjwt missing")
        path.write_bytes(projected)
        (scratch / REVIEWS).write_bytes(review_projected)
        print("PG15 scratch projection: 917 baseline and 2 review clauses removed; canonical migrations unchanged")
        print("Projected baseline SHA256:", hashlib.sha256(projected).hexdigest())
        return
    require(path.read_bytes() == projected, "scratch projection differs from expected")
    if mode == "verify":
        verify_baseline(raw, targets)
    elif mode == "verify-chain":
        versions = {p.name.split("_",1)[0] for p in source.glob("*.sql")}
        registered = set(sql("select version from supabase_migrations.schema_migrations"))
        require(versions <= registered, "migration registration missing")
        require(versions == {f"{n:04d}" for n in range(1, 24)}, "unexpected migration sequence")
        print("Local migration registrations: 23/23")
        verify_required_columns(REVIEW_TARGETS)
        require(sql("select relrowsecurity from pg_class where oid = 'public.payment_conflict_reviews'::regclass") == ["t"], "payment review RLS missing")
        review_policies = set(sql("select policyname from pg_policies where schemaname='public' and tablename='payment_conflict_reviews'"))
        require(review_policies == {"payment_conflict_reviews_select", "payment_conflict_reviews_write", "payment_conflict_reviews_update"}, "payment review policies differ")
        print("PG15 catalog: payment review RLS and all three policy identifiers present")
    else:
        raise ValueError("unknown mode")

if __name__ == "__main__":
    try:
        main()
    except ValueError as exc:
        # All ValueError messages above are fixed strings; do not print SQL or rows.
        print("Compatibility gate:", str(exc) if len(str(exc)) < 100 else "invalid input", file=sys.stderr)
        sys.exit(1)
    except Exception as exc:
        print("Compatibility gate:", type(exc).__name__, file=sys.stderr)
        sys.exit(1)
