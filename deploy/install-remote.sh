#!/usr/bin/env bash
# Runs on the server: installs /tmp/netquill-release.tar.gz into /opt/netquill/app (keeps .env and data).
set -euo pipefail
APP=/opt/netquill/app
OLD=/home/ubuntu/netquill
id -u netquill >/dev/null 2>&1 || sudo useradd --system --home-dir /opt/netquill --no-create-home --shell /usr/sbin/nologin netquill
sudo mkdir -p "$APP"
if [ -d "$APP/data" ]; then
  sudo install -d -m 700 /opt/netquill/backups
  sudo tar -czf "/opt/netquill/backups/app-$(date +%F-%H%M%S).tar.gz" --exclude=node_modules --exclude=.env -C /opt/netquill app
  sudo sh -c "ls -1t /opt/netquill/backups/app-*.tar.gz | tail -n +11 | xargs -r rm -f; find /opt/netquill/backups -name 'app-*.tar.gz' -mtime +30 -delete"
fi
sudo rm -rf "$APP/public"
sudo tar --no-same-owner -xzf /tmp/netquill-release.tar.gz -C "$APP" 2>/dev/null
rm -f /tmp/netquill-release.tar.gz
(cd "$APP" && sudo npm ci --omit=dev --no-audit --no-fund >/dev/null)
sudo chown -R root:root "$APP"
sudo find "$APP" \( -path "$APP/data" -o -path "$APP/.env" \) -prune -o ! -type l -exec chmod u=rwX,go=rX {} +
sudo install -d -m 700 -o netquill -g netquill "$APP/data"
if [ ! -f "$APP/.env" ]; then
  # first install: stop the old service, then move its data and settings
  sudo systemctl stop netquill
  [ -f "$OLD/data/db.json" ] && sudo install -m 600 -o netquill -g netquill "$OLD/data/db.json" "$APP/data/db.json"
  sudo install -m 600 -o netquill -g netquill "$OLD/.env" "$APP/.env"
fi
sudo chown -R netquill:netquill "$APP/data" "$APP/.env"
sudo chmod 600 "$APP/.env"
sudo install -m 644 "$APP/deploy/netquill.service" /etc/systemd/system/netquill.service
sudo install -m 644 "$APP/deploy/netquill-backup.service" "$APP/deploy/netquill-backup.timer" /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now netquill-backup.timer >/dev/null 2>&1
sudo systemctl restart netquill
sleep 4
systemctl is-active netquill
ps -o user= -p "$(systemctl show netquill -p MainPID --value)"
curl -s -o /dev/null -w 'lokal %{http_code}\n' http://127.0.0.1:5173/
