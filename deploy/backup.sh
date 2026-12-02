#!/usr/bin/env bash
# Backs up Netquill data (accounts and vouchers). Run as root by netquill-backup.timer.
# Keeps every change for 48 hours, then one per day for 30 days. Never keeps a broken file.
set -euo pipefail
umask 077
SRC="${NQ_SRC:-/opt/netquill/app/data/db.json}"
DST="${NQ_DST:-/var/backups/netquill}"
mkdir -p "$DST"
[ -s "$SRC" ] || { echo "GAGAL: $SRC tidak ada atau kosong"; exit 1; }
TMP=$(mktemp "$DST/.new.XXXXXX"); trap 'rm -f "$TMP"' EXIT
cat "$SRC" > "$TMP"
/usr/bin/node -e 'const d=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));if(!d.secret||typeof d.users!=="object")throw new Error("isi tidak lengkap")' "$TMP" || { echo "GAGAL: data rusak, backup lama tidak disentuh"; exit 1; }
LAST=$(ls -1 "$DST"/db-*.json.gz 2>/dev/null | tail -1 || true)
# the watcher's block position changes constantly; it alone is not worth a new backup
norm() { sed -E 's/"lastScanned":[0-9]+//g'; }
if [ -z "$LAST" ] || [ "$(gzip -dc "$LAST" | norm | sha256sum)" != "$(norm < "$TMP" | sha256sum)" ]; then
  OUT="$DST/db-$(date -u +%Y%m%dT%H%M%SZ).json.gz"
  gzip -c "$TMP" > "$OUT.part" && gzip -t "$OUT.part" && sync "$OUT.part" && mv "$OUT.part" "$OUT"
  echo "tersimpan $(basename "$OUT")"
fi
# rotation: the newest file is always kept
NOW=$(date +%s); NEWEST=$(ls -1 "$DST"/db-*.json.gz | tail -1); PREV_DAY=""
for f in $(ls -1r "$DST"/db-*.json.gz); do
  AGE=$(( NOW - $(stat -c %Y "$f") )); DAY=$(basename "$f" | cut -c4-11)
  if [ "$f" != "$NEWEST" ] && [ $AGE -gt 172800 ] && { [ "$DAY" = "$PREV_DAY" ] || [ $AGE -gt 2592000 ]; }; then rm -f "$f"; else PREV_DAY=$DAY; fi
done
