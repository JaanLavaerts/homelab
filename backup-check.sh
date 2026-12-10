#!/usr/bin/env bash
# Verify the B2 copy matches the latest local snapshot (listing only, no downloads)
# and that the last backup succeeded recently. Must run as root.
#   0 6 * * 0 /home/jaan/homelab/backup-check.sh >> /var/log/homelab-backup.log 2>&1
set -Eeuo pipefail

SNAPSHOT="/var/backups/homelab/current"
REMOTE="bakske-crypt:"
LOG="/var/log/homelab-backup.log"
MAX_AGE_DAYS=8
HC_PING_URL="http://192.168.1.10:8001/ping/b9429c38-36f6-44b0-a54f-8ae090ef9851"
export RCLONE_CONFIG="/home/jaan/.config/rclone/rclone.conf"

out=$(mktemp)
trap 'rc=$?; cat "$out" >&3; curl -fsS -m 10 --retry 5 -o /dev/null --data-binary @"$out" "$HC_PING_URL/$rc"; rm -f "$out"' EXIT
exec 3>&1 >"$out" 2>&1

echo "$(date '+%F %T') Backup check started"
[[ -d $SNAPSHOT ]] || { echo "ERROR: no local snapshot at $SNAPSHOT"; exit 1; }

last_ok=$(grep -a 'Backup finished OK' "$LOG" | tail -1 | cut -c1-19)
[[ -n $last_ok ]] || { echo "ERROR: no successful backup in $LOG"; exit 1; }
age_days=$(( ($(date +%s) - $(date -d "$last_ok" +%s)) / 86400 ))
echo "Last successful backup: $last_ok ($age_days days ago)"
(( age_days <= MAX_AGE_DAYS )) || { echo "ERROR: last backup older than $MAX_AGE_DAYS days"; exit 1; }

# Same flags as the upload; crypt remotes have no hashes, so compare sizes
rclone check "$SNAPSHOT" "$REMOTE" --size-only --skip-links --fast-list --checkers 16 2>&1 \
  | grep -v 'No common hash found' | tail -5
echo "$(date '+%F %T') Backup check OK"
