#!/usr/bin/env bash
# Restores Netquill data from a backup. The current data is kept aside first.
#   sudo bash restore.sh              list backups
#   sudo bash restore.sh latest       restore the newest
#   sudo bash restore.sh <file name>  restore that one
set -euo pipefail
DST=/var/backups/netquill; APP=/opt/netquill/app
if [ -z "${1:-}" ]; then ls -1 "$DST"/db-*.json.gz | xargs -n1 basename | tail -30; exit 0; fi
if [ "$1" = latest ]; then F=$(ls -1 "$DST"/db-*.json.gz | tail -1); else F="$DST/$(basename "$1")"; fi
[ -f "$F" ] || { echo "Tidak ditemukan: $F"; exit 1; }
gzip -t "$F"
read -rp "Pulihkan dari $(basename "$F")? Pembayaran setelah backup ini akan hilang. Ketik PULIHKAN: " C
[ "$C" = PULIHKAN ] || { echo "Dibatalkan."; exit 1; }
systemctl stop netquill
( umask 077; [ -f "$APP/data/db.json" ] && cp -p "$APP/data/db.json" "$DST/before-restore-$(date -u +%Y%m%dT%H%M%SZ).json"; gzip -dc "$F" > "$APP/data/db.json.restore" )
chown netquill:netquill "$APP/data/db.json.restore"; chmod 600 "$APP/data/db.json.restore"
mv "$APP/data/db.json.restore" "$APP/data/db.json"
systemctl start netquill; sleep 3; systemctl is-active netquill
