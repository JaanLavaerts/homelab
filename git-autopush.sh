#!/usr/bin/env bash
# Commit and push homelab config changes to GitHub. Runs as jaan from cron:
#   0 5 * * * /home/jaan/homelab/git-autopush.sh >> /home/jaan/.local/state/git-autopush.log 2>&1
set -Eeuo pipefail

REPO="/home/jaan/homelab"
HC_PING_URL="http://192.168.1.10:8001/ping/9ce09997-fab2-47bb-98d8-bea9611619b9"

out=$(mktemp)
trap 'rc=$?; cat "$out" >&3; curl -fsS -m 10 --retry 5 -o /dev/null --data-binary @"$out" "$HC_PING_URL/$rc"; rm -f "$out"' EXIT
exec 3>&1 >"$out" 2>&1

echo "$(date '+%F %T') git auto-push started"
cd "$REPO"
# root-owned container data dirs can't be read; harmless
git add -A 2>&1 | { grep -v 'could not open directory' || true; }

# Repo is public: refuse to push anything that looks like a secret
if leaked=$(git diff --cached --name-only | grep -E '(^|/)\.env$|\.(key|pem)$|id_(rsa|ed25519)'); then
  echo "ERROR: refusing to commit possible secrets:"; echo "$leaked"
  git reset -q
  exit 1
fi

if git diff --cached --quiet; then
  echo "No changes"
else
  git diff --cached --stat
  git commit -q -m "auto: $(date '+%F') config changes on $(hostname)"
fi

git pull -q --rebase
git push -q
echo "$(date '+%F %T') git auto-push OK ($(git rev-parse --short HEAD))"
