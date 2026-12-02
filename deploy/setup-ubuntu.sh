#!/usr/bin/env bash
# One-time VPS setup for Netquill on Ubuntu 22.04 / 24.04 (run as root).
#
#   sudo bash setup-ubuntu.sh netquill.io you@example.com
#
# Installs Node.js 22, Caddy (automatic HTTPS), a firewall, a dedicated user and a systemd service.
# Expects the app in /opt/netquill/app (upload it first, see DEPLOY.md).
set -euo pipefail

DOMAIN="${1:?Usage: setup-ubuntu.sh <domain> <email for HTTPS certificates>}"
EMAIL="${2:?Usage: setup-ubuntu.sh <domain> <email for HTTPS certificates>}"
APP_DIR=/opt/netquill/app
APP_USER=netquill

if [ ! -f "$APP_DIR/server.js" ]; then
  echo "Upload the app to $APP_DIR first (server.js not found)." >&2
  exit 1
fi

echo "==> Packages"
apt-get update -y
apt-get install -y curl ca-certificates gnupg ufw debian-keyring debian-archive-keyring apt-transport-https

echo "==> Node.js 22"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
node -v

echo "==> Caddy"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

echo "==> App user and dependencies"
id -u "$APP_USER" >/dev/null 2>&1 || useradd --system --home /opt/netquill --shell /usr/sbin/nologin "$APP_USER"
mkdir -p "$APP_DIR/data"
chown -R "$APP_USER:$APP_USER" /opt/netquill
sudo -u "$APP_USER" bash -c "cd '$APP_DIR' && npm ci --omit=dev --no-audit --no-fund"

if [ ! -f "$APP_DIR/.env" ]; then
  cat > "$APP_DIR/.env" <<EOF
# Created by setup-ubuntu.sh. See .env.production.example for on-chain settings.
PORT=5173
HOST=127.0.0.1
NQ_PUBLIC_URL=https://$DOMAIN
EOF
  chown "$APP_USER:$APP_USER" "$APP_DIR/.env"
  chmod 600 "$APP_DIR/.env"
fi

echo "==> systemd service"
cp "$APP_DIR/deploy/netquill.service" /etc/systemd/system/netquill.service
systemctl daemon-reload
systemctl enable --now netquill
sleep 2
systemctl --no-pager --lines=5 status netquill || true

echo "==> Caddy (HTTPS for $DOMAIN and www.$DOMAIN)"
sed -e "s/{DOMAIN}/$DOMAIN/g" -e "s/{EMAIL}/$EMAIL/g" "$APP_DIR/deploy/Caddyfile" > /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy || systemctl restart caddy

echo "==> Firewall"
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

echo
echo "Done. Once DNS for $DOMAIN points at this server, open https://$DOMAIN"
echo "Logs:    journalctl -u netquill -f"
echo "Restart: systemctl restart netquill"
