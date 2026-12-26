// Profile identity is a scope, never a privilege or a secret.
export function deviceId(): string {
  const key = "el-imtiyaz.workstation.v1";
  const existing = localStorage.getItem(key);
  if (existing) return existing;
  const id = crypto.randomUUID();
  localStorage.setItem(key, id);
  if (localStorage.getItem(key) !== id) throw Error("Stockage du poste indisponible.");
  return id;
}
