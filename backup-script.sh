#!/usr/bin/env bash
# Homelab backup.
#   1. For each stack: stop its running containers, rsync its data into a local
#      snapshot (hardlinked against the previous one), start the containers again.
#   2. Upload the snapshot to Backblaze B2 with rclone.
# Must run as root (container data is root-owned). Example root crontab:
#   0 4 * * * /home/jaan/homelab/backup-script.sh >> /var/log/homelab-backup.log 2>&1
set -Eeuo pipefail

# ---------------------------------------------------------------- config ----
HOMELAB_DIR="/home/jaan/homelab"
DOCKHAND_DIR="/home/jaan/dockhand"
STAGING_DIR="/var/backups/homelab"
REMOTE="bakske-crypt:"                    # crypt remote -> bakske:bakske/encrypted
export RCLONE_CONFIG="/home/jaan/.config/rclone/rclone.conf"

# Healthchecks ping URL (empty to disable). Receives /start and the exit code.
HC_PING_URL="http://192.168.1.10:8001/ping/d2f393e7-6ed9-48fc-a72c-6c6d860d28bd"

# Abort before stopping anything if the snapshot would exceed this size
# (protects against a new stack accidentally bind-mounting a media folder).
MAX_SIZE_GB=25

# Private keys / node state (.env files are always included).
# Only enable when REMOTE is an rclone "crypt" remote.
INCLUDE_SECRETS=true

# Stacks (directory names) that are never stopped; their files are copied live.
NO_STOP_STACKS=(tailscale)

# Patterns are relative to each stack directory. Patterns with a "/" match the
# end of a path, so they keep working wherever the stack lives.
EXCLUDES=(
  # logs
  'logs/' 'log/' 'log_archive/' '*.log' '*.log.[0-9]*' 'logs.db' 'logs.db-*'
  # caches / regenerable data
  'cache/' 'Cache/' 'MediaCover/' 'thumbnails/'
  'prowlarr/config/Definitions/'
  'jellyfin/config/data/metadata/'
  'jellyfin/config/data/transcodes/'
  'jellyfin/config/data/temp/'
  'jellyfin/config/data/data/trickplay/'
  'jellyfin/config/data/data/subtitles/'
  'jellyfin/config/data/data/attachments/'
  'jellyfin/config/data/data/livetv/'
  'tracearr/imagecache/'
  'tracearr/redis/'
)

SECRET_EXCLUDES=(
  '.encryption_key'
  'beszel_data/id_ed25519'
  'tailscale/state/'
)

# ---------------------------------------------------------------- helpers ----
log() { printf '%s %s\n' "$(date '+%F %T')" "$*"; }
die() { LAST_ERROR="$*"; log "ERROR: $*"; exit 1; }

ping_hc() {
  [[ -n $HC_PING_URL ]] || return 0
  # retries cover healthchecks itself still starting after its stack was restarted
  curl -fsS -m 10 --retry 5 --retry-connrefused --retry-delay 5 -o /dev/null \
    --data-raw "${2:-}" "$HC_PING_URL/$1" || log "WARNING: healthchecks ping failed"
}

SNAP_CUR="$STAGING_DIR/current"
SNAP_NEW="$STAGING_DIR/next"
TOTAL_BYTES=0
LAST_ERROR=""
STOPPED_COMPOSE=""
STOPPED_SERVICES=()

RSYNC_OPTS=(-aHx --numeric-ids --no-specials --no-devices)
for p in "${EXCLUDES[@]}"; do RSYNC_OPTS+=(--exclude="$p"); done
if [[ $INCLUDE_SECRETS != true ]]; then
  for p in "${SECRET_EXCLUDES[@]}"; do RSYNC_OPTS+=(--exclude="$p"); done
fi

restart_stopped() {
  if [[ -n $STOPPED_COMPOSE && ${#STOPPED_SERVICES[@]} -gt 0 ]]; then
    log "Starting: ${STOPPED_SERVICES[*]}"
    docker compose -f "$STOPPED_COMPOSE" start "${STOPPED_SERVICES[@]}" \
      || log "ERROR: failed to restart ${STOPPED_SERVICES[*]} ($STOPPED_COMPOSE)"
  fi
  STOPPED_COMPOSE=""
  STOPPED_SERVICES=()
}

on_exit() {
  local rc=$?
  restart_stopped
  if [[ $rc -eq 0 ]]; then log "Backup finished OK"; else log "Backup FAILED (exit $rc)"; fi
  ping_hc "$rc" "$LAST_ERROR"
}
trap on_exit EXIT

find_compose() {
  local f
  for f in compose.yaml compose.yml docker-compose.yaml docker-compose.yml; do
    [[ -f "$1/$f" ]] && { echo "$1/$f"; return; }
  done
}

# backup_dir <src dir> <snapshot rel path> <compose file or ""> [extra rsync args...]
backup_dir() {
  local src="${1%/}" rel="$2" compose="$3"; shift 3
  local opts=("${RSYNC_OPTS[@]}" "$@") bytes rc=0

  bytes=$(rsync -n --stats "${opts[@]}" "$src/" "$SNAP_NEW/$rel/" \
    | awk -F': ' '/^Total file size/ { gsub(/[^0-9]/, "", $2); print $2 }')
  TOTAL_BYTES=$((TOTAL_BYTES + ${bytes:-0}))
  if (( TOTAL_BYTES > MAX_SIZE_GB * 1024 ** 3 )); then
    die "snapshot would exceed ${MAX_SIZE_GB}GB at $src - check for new large bind mounts or raise MAX_SIZE_GB"
  fi

  if [[ -n $compose ]] && [[ ! " ${NO_STOP_STACKS[*]} " =~ " $(basename "$src") " ]]; then
    mapfile -t STOPPED_SERVICES < <(docker compose -f "$compose" ps --services --status running)
    if [[ ${#STOPPED_SERVICES[@]} -gt 0 ]]; then
      STOPPED_COMPOSE="$compose"
      log "Stopping: ${STOPPED_SERVICES[*]}"
      docker compose -f "$compose" stop "${STOPPED_SERVICES[@]}"
    fi
  fi

  log "Copying $src ($((${bytes:-0} / 1024 ** 2)) MB)"
  [[ -d "$SNAP_CUR/$rel" ]] && opts+=(--link-dest="$SNAP_CUR/$rel")
  mkdir -p "$SNAP_NEW/$rel"
  rsync "${opts[@]}" "$src/" "$SNAP_NEW/$rel/" || rc=$?
  restart_stopped
  # 24 = files vanished during transfer, expected for stacks copied live
  [[ $rc -eq 0 || $rc -eq 24 ]] || die "rsync failed for $src (exit $rc)"
}

# ------------------------------------------------------------------- main ----
[[ $EUID -eq 0 ]] || die "must run as root"
exec 9>/run/homelab-backup.lock
flock -n 9 || die "another backup is already running"

log "Backup started"
ping_hc start
mkdir -p "$STAGING_DIR"
rm -rf "$SNAP_NEW"

backup_dir "$HOMELAB_DIR" homelab "" --exclude=/stacks/ --exclude=/.git/ --exclude=/dockhand/

for dir in "$HOMELAB_DIR"/stacks/*/; do
  backup_dir "$dir" "stacks/$(basename "$dir")" "$(find_compose "$dir")"
done

if [[ -d $DOCKHAND_DIR ]]; then
  backup_dir "$DOCKHAND_DIR" dockhand "$(find_compose "$HOMELAB_DIR")" --exclude=/stacks/
  for dir in "$DOCKHAND_DIR"/stacks/*/*/; do
    [[ -d $dir ]] || continue
    backup_dir "$dir" "dockhand/stacks/${dir#"$DOCKHAND_DIR"/stacks/}" "$(find_compose "$dir")"
  done
fi

rm -rf "$SNAP_CUR"
mv "$SNAP_NEW" "$SNAP_CUR"
log "Snapshot ready: $((TOTAL_BYTES / 1024 ** 2)) MB"

log "Uploading to $REMOTE"
rclone sync "$SNAP_CUR" "$REMOTE" \
  --skip-links \
  --fast-list \
  --transfers 8 \
  --checkers 16 \
  --stats 5m --stats-one-line --stats-log-level NOTICE