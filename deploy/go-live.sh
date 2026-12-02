#!/usr/bin/env bash
# Connects usenetquill.com to the Elysium mainnet vault. You run this yourself on the server.
# The operator key is typed at a hidden prompt and stored only in /opt/netquill/app/.env (mode 600, user netquill).
#   bash go-live.sh          go live
#   bash go-live.sh demo     back to the demo (the key is removed from .env)
set -euo pipefail
set +x
APP=/opt/netquill/app
ENVF=$APP/.env
BASE="PORT=5173
HOST=127.0.0.1
NQ_PUBLIC_URL=https://usenetquill.com"

write_env() { sudo install -m 600 -o netquill -g netquill /dev/null "$ENVF.new"; sudo tee "$ENVF.new" >/dev/null; sudo mv "$ENVF.new" "$ENVF"; sudo systemctl restart netquill; sleep 4; }

if [ "${1:-}" = demo ]; then
  printf '%s\n' "$BASE" | write_env
  echo "Kembali ke mode demo. Dana di vault tidak terpengaruh."; systemctl is-active netquill; exit 0
fi

read -rsp "Private key dompet OPERATOR (tidak akan terlihat): " K; echo
K="${K//[[:space:]]/}"; [[ "$K" == 0x* ]] || K="0x$K"
[[ "$K" =~ ^0x[0-9a-fA-F]{64}$ ]] || { echo "Bukan private key yang valid. Dibatalkan."; exit 1; }

cd "$APP"
OP_KEY="$K" node -e '
const { ethers } = require("ethers"); const d = require("./contracts-dev/deployments/elysium.json");
const p = new ethers.JsonRpcProvider("https://rpc.elysium.kinetiq.xyz", 99901, { staticNetwork: true });
(async () => {
  const a = new ethers.Wallet(process.env.OP_KEY).address, low = a.toLowerCase();
  const owners = (await new ethers.Contract(d.owner, ["function getOwners() view returns (address[])"], p).getOwners()).map(x => x.toLowerCase());
  const bal = await p.getBalance(a);
  console.log("Alamat operator: " + a + "\nSaldo: " + ethers.formatEther(bal) + " HYPE");
  if (owners.includes(low)) throw new Error("Ini dompet PEMILIK SAFE. Pakai dompet operator yang berbeda.");
  if (low === "0x693106022993480e198b7ebb0488e924ed513006") throw new Error("Ini dompet DEPLOY. Pakai dompet operator yang berbeda.");
  if (bal < ethers.parseEther("0.005")) throw new Error("Saldo HYPE kurang dari 0,005.");
})().catch(e => { console.error("DIBATALKAN: " + (e.shortMessage || e.message)); process.exit(1); });'
read -rp "Ketik LIVE untuk menyambungkan website ke uang sungguhan: " C
[ "$C" = LIVE ] || { echo "Dibatalkan, tidak ada yang berubah."; exit 1; }

printf '%s\n' "$BASE" "NQ_DEMO=off" "NQ_DEPLOYMENTS=contracts-dev/deployments/elysium.json" \
  "NQ_RPC_URL_ELYSIUM=https://rpc.elysium.kinetiq.xyz" "NQ_PUBLIC_RPC_URL_ELYSIUM=https://rpc.elysium.kinetiq.xyz" \
  "NQ_EXPLORER_URL_ELYSIUM=https://elysium.kinetiq.xyz" "NQ_WATCH_INTERVAL_MS=30000" "NQ_OPERATOR_KEY_ELYSIUM=$K" | write_env
unset K
systemctl is-active netquill
sudo journalctl -u netquill -n 4 --no-pager -o cat | grep -E "chain|running|rror" || true
curl -s -m 20 https://usenetquill.com/api/chain/config | grep -oE '"(enabled|demo|network|operator)":[^,]*' || true
