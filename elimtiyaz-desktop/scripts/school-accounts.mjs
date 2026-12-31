// Operator-only bootstrap. The renderer never receives a secret key or a password.
import { createClient } from "@supabase/supabase-js";

export function parseLogins(line) {
  const items = line.trim().replace(/^test logins:\s*/i,"").split(/\s+\|\s+/);
  if (items.length !== 4) throw Error("Enter exactly four email / password pairs separated by | with spaces. Omit the Gmail entry.");
  const accounts = items.map((item,index) => {
    const match = item.match(/^([^\s@]+@[^\s@]+)\s+\/\s+(.+)$/);
    if (!match || match[2].length < 12) throw Error("Each account needs an email / password pair and at least 12 password characters.");
    const email = match[1].toLowerCase();
    const [local, domain] = email.split("@");
    if (!/^[a-z0-9._-]+$/.test(local) || domain !== "elimtiyaz.dz" || (local === "admin") !== (index === 0))
      throw Error("Use the school admin first, followed by three school workers.");
    const name = local.split(".").map(s => s.charAt(0).toUpperCase()+s.slice(1)).join(" ");
    return {email, password:match[2], name, role:index === 0 ? "super_admin" : "worker"};
  });
  for (const key of ["email","password"])
    if (new Set(accounts.map(a => a[key])).size !== 4) throw Error("Use distinct emails and passwords.");
  return accounts;
}

export function authCreator(url, secret) {
  if (!/^sb_secret_[\w-]+$/.test(secret)) throw Error("Enter a new secret API key locally.");
  const client = createClient(url,secret,{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch:(input, options) => fetch(input,{...options,redirect:"error",signal:AbortSignal.timeout(20000)})},
  });
  return async body => {
    const {data,error} = await client.auth.admin.createUser(body);
    if (error || !data.user?.id) throw Error("Supabase Auth creation failed. Check the secret key, password policy or duplicate account. HTTP " + (error?.status ?? "unknown"));
    return data.user.id;
  };
}

export async function provision(db,ref,accounts,create,activate,transaction) {
  const {rows:[setup]} = await db.query(`select s.owner_id,t.id tenant from supabase_migrations.elimtiyaz_setup s
    cross join public.tenants t where s.ref=$1 and t.is_active
    and (select count(*) from public.tenants where is_active)=1`,[ref]);
  if (!setup) throw Error("Expected a single school on this setup target.");
  const marker = "school-test-v1:" + ref;
  const lookup = async () => (await db.query(`select u.id, lower(u.email) email, p.id profile, p.status,
    p.tenant_id, u.email_confirmed_at is not null confirmed,
    u.raw_app_meta_data->>'school_setup' marker,
    array(select r.code::text from public.role_assignments a join public.roles r on r.id=a.role_id
      where a.user_profile_id=p.id and a.revoked_at is null) as roles
    from auth.users u left join public.user_profiles p on p.auth_user_id=u.id limit 5`)).rows;
  const validate = rows => {
    if (rows.length > accounts.length || rows.some(row => row.marker !== marker || !row.confirmed ||
        row.tenant_id !== setup.tenant || !accounts.some(a => a.email === row.email)))
      throw Error("Unrelated or incomplete Auth user found. No existing account will be taken over.");
  };
  let rows = await lookup();
  validate(rows);
  let reviewer;
  for (const account of accounts) {
    const {email,password,role,name} = account;
    let row = rows.find(r => r.email === email);
    if (!row) {
      if (role === "super_admin" && (setup.owner_id || rows.length)) throw Error("Administrator already initialized or missing.");
      const id = await create({email,password,email_confirm:true,
        user_metadata:{full_name:name,requested_role:"staff"},
        app_metadata:{tenant_id:setup.tenant,created_by_admin:true,school_setup:marker}});
      rows = await lookup();
      validate(rows);
      row = rows.find(r => r.email === email && r.id === id);
      if (!row) throw Error("Auth identity verification failed.");
    }
    if (row.status === "pending" && !row.roles.length) {
      if (role === "super_admin") {
        await activate(db,ref,row.id,email);
        setup.owner_id=row.id;
      } else {
        await transaction(db,async () => {
          const locked = await db.query(`select p.id from public.user_profiles p join auth.users u on p.auth_user_id=u.id
            where p.id=$1 and p.status='pending' and p.tenant_id=$2 and u.id=$3
            and lower(u.email)=$4 and u.raw_app_meta_data->>'school_setup'=$5
            and not exists(select 1 from public.role_assignments where user_profile_id=p.id)
            for update of p`,[row.profile,setup.tenant,row.id,email,marker]);
          if (!locked.rows.length) throw Error("Worker profile changed. Stopping.");
          await db.query("select public.admin_create_user_account($1,'worker',$2,$3,'Test worker setup')",
            [row.id,setup.tenant,reviewer]);
        });
      }
    }
    rows = await lookup();
    validate(rows);
    const verified = rows.find(r => r.id === row.id && r.email === email);
    if (verified?.status !== "active" || verified.roles.length !== 1 || verified.roles[0] !== role)
      throw Error("Unexpected account status or role. No password or existing role was replaced.");
    if (role === "super_admin") {
      if (setup.owner_id !== verified.id) throw Error("Administrator ownership mismatch.");
      reviewer=verified.profile;
    }
    console.log("Verified active",role,name);
  }
}
