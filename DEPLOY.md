# Putting Netquill on your domain and VPS

## Current production setup (usenetquill.com)

| What | Where |
|---|---|
| Domain | https://usenetquill.com (www redirects to it) |
| Server | Ubuntu 22.04 VPS, shared with other sites |
| App | `/opt/netquill/app`, systemd service `netquill`, own user `netquill`, listens on `127.0.0.1:5173` |
| Web server | the existing Nginx: `/etc/nginx/sites-available/usenetquill.com` |
| HTTPS | Let's Encrypt via Certbot (renews automatically) |
| Settings | `/opt/netquill/app/.env` |

Push code changes: `powershell -ExecutionPolicy Bypass -File deploy\update-vps.ps1` (server address and key go in `deploy\vps.local.ps1`, which is not in git)
Logs: `ssh <user>@<server> "sudo journalctl -u netquill -f"`

This VPS already runs Nginx for other sites, so **do not run `deploy/setup-ubuntu.sh` on it**
(that script installs Caddy on ports 80/443 and is meant for an empty server).

---

The rest of this file describes setting up a fresh, empty VPS. Assumes an Ubuntu 22.04 or 24.04 VPS with root SSH access, at least 1 GB RAM.
Commands marked **PC** run in PowerShell on your computer; **VPS** runs over SSH.

## 1. Buy the domain

`netquill.com` and `netquill.dev` are already registered by someone else (checked 28 Nov 2026).
These looked unregistered at the registries; your registrar shows the final price:

| Domain | Why |
|---|---|
| **netquill.io** | Recommended. The usual choice for developer and infrastructure products. |
| netquill.xyz | Cheap and very common in crypto. |
| netquill.finance | Says "payments/finance" at a glance. |
| getnetquill.com | If you want a .com. |

Buy at a registrar with good DNS (Cloudflare Registrar, Porkbun or Namecheap). Turn on auto-renew
and registrar lock. Consider also taking `netquill.xyz` and pointing it at the main domain so nobody
copies the brand.

## 2. Point DNS at the VPS

At your DNS provider add (replace `203.0.113.10` with your VPS IP):

| Type | Name | Value | TTL |
|---|---|---|---|
| A | `@` | `203.0.113.10` | Auto / 300 |
| A | `www` | `203.0.113.10` | Auto / 300 |
| AAAA | `@` and `www` | your VPS IPv6 (only if it has one) | Auto |

If you use Cloudflare, set the records to **DNS only** (grey cloud) for the first setup so Caddy can
get the HTTPS certificate. You can switch to proxied (orange cloud) afterwards with SSL mode
**Full (strict)**.

Check it from the PC: `nslookup netquill.io` should show your VPS IP.

## 3. Upload the app

**PC** (inside the `app` folder):

```powershell
powershell -ExecutionPolicy Bypass -File deploy\package.ps1
scp netquill-release.tar.gz root@203.0.113.10:/tmp/
```

**VPS**:

```bash
mkdir -p /opt/netquill/app
tar -xzf /tmp/netquill-release.tar.gz -C /opt/netquill/app
```

## 4. Run the setup script

**VPS** (use your domain and an email for certificate notices):

```bash
sudo bash /opt/netquill/app/deploy/setup-ubuntu.sh netquill.io you@example.com
```

It installs Node.js 22 and Caddy, creates a `netquill` system user, installs dependencies, starts the
app as a systemd service on `127.0.0.1:5173`, and serves it over HTTPS on your domain with automatic
Let's Encrypt certificates. It also opens only ports 22, 80 and 443 in the firewall.

Open `https://netquill.io`. The demo testnet works straight away.

## 5. Turn on Elysium mainnet

After you have deployed the contract (see [MAINNET.md](MAINNET.md)):

1. Upload `contracts-dev/deployments/elysium.json` to `/opt/netquill/app/contracts-dev/deployments/`.
2. Edit `/opt/netquill/app/.env` and add the lines from `.env.production.example`
   (`NQ_DEMO=off`, `NQ_DEPLOYMENTS=...`, `NQ_OPERATOR_KEY_ELYSIUM=...`).
   Keep `HOST=127.0.0.1` and `NQ_PUBLIC_URL=https://your-domain`.
3. `systemctl restart netquill`, then `journalctl -u netquill -n 20` should show `[chain] Elysium (chain 99901) ...`.

The operator key lives only in that `.env` file (readable by the `netquill` user only).

## Updating the site later

**PC**: run `deploy\package.ps1` and `scp` the archive again.
**VPS**:

```bash
tar -xzf /tmp/netquill-release.tar.gz -C /opt/netquill/app
chown -R netquill:netquill /opt/netquill
sudo -u netquill bash -c 'cd /opt/netquill/app && npm ci --omit=dev'
systemctl restart netquill
```

`.env` and `data/` are never in the archive, so updates don't overwrite them.

## Day to day

| Task | Command (VPS) |
|---|---|
| Live logs | `journalctl -u netquill -f` |
| Restart | `systemctl restart netquill` |
| Status | `systemctl status netquill` |
| HTTPS / proxy logs | `journalctl -u caddy -f` |
| Back up accounts and vouchers | `cp /opt/netquill/app/data/db.json ~/db-$(date +%F).json` |

Back up `data/db.json` regularly. On mainnet it holds the latest signed vouchers, which are needed to
settle on-chain.
