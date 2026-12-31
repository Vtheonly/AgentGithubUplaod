#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mode=${1:-check}
case "$mode" in
  start)
    ref=${2:-}
    [[ $ref =~ ^[a-z]{20}$ ]] || { echo "Usage: bash scripts/school.sh start PROJECT_REF"; exit 2; }
    export XDG_CONFIG_HOME="$HOME/.config/el-imtiyaz-schools/$ref"
    [[ -f "$XDG_CONFIG_HOME/el-imtiyaz-desktop/backend-profile.json" ]] || { echo "Run setup for this project first."; exit 2; }
    exec npm run electron:dev ;;
  check|setup|accounts) ;;
  *) echo "Usage: bash scripts/school.sh [check|setup|accounts|start PROJECT_REF]"; exit 2 ;;
esac
if [[ $# -eq 3 ]]; then
  ref=$2
  host=$3
  printf 'Target %s via %s\n' "$ref" "$host"
elif [[ $# -le 1 ]]; then
  echo "Use the destination project's Connect → Session pooler (port 5432). Never paste a connection string."
  read -r -p "Project reference (20 letters after postgres.): " ref
  read -r -p "Host only (such as aws-0-eu-west-1.pooler.supabase.com): " host
else
  echo "Usage: bash scripts/school.sh check|setup|accounts [PROJECT_REF HOST]"
  exit 2
fi
IFS= read -r -s -p "Database password (hidden): " SCHOOL_DB_PASSWORD
printf '\n'
if [[ "$mode" == accounts ]]; then
  IFS= read -r -s -p "New Supabase secret API key (hidden): " secret
  printf '\n'
  IFS= read -r -s -p "Paste the four school email / password pairs on ONE line, separated by | with spaces (hidden): " logins
  printf '\n'
  exec 3<<<"$secret
$logins"
  unset secret logins
fi
export SCHOOL_DB_PASSWORD
exec node scripts/setup-school-db.mjs "$mode" "$ref" "$host"
