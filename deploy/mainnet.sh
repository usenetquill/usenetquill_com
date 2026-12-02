#!/usr/bin/env bash
# Deploy NetquillVault to Elysium mainnet from the server. You run this yourself.
#   bash mainnet.sh safe        show the Safe address (sends nothing)
#   bash mainnet.sh safe-create create the Safe (spends HYPE)
#   bash mainnet.sh preflight   checks only (sends nothing)
#   bash mainnet.sh deploy      deploy the vault (spends HYPE, irreversible)
# The deploy key is typed at a hidden prompt, kept in memory for one run and never written to disk.
set -euo pipefail
set +x
cd "$(dirname "$0")/../contracts-dev"
export HARDHAT_DISABLE_TELEMETRY_PROMPT=true
MODE="${1:-}"
ENV=.env

if [ ! -f "$ENV" ]; then
  ( umask 077; cat > "$ENV" <<'EOF'
SAFE_OWNERS=
SAFE_THRESHOLD=2
SAFE_SALT=20261201
VAULT_OWNER=
FEE_RECIPIENT=
TOKEN_ADDRESS=0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65
FEE_BPS=50
WITHDRAWAL_DELAY_SECONDS=86400
MAX_DEPOSIT_PER_ACCOUNT=1000
MAX_TOTAL_DEPOSITS=20000
EOF
  )
fi
get() { sed -n "s/^$1=//p" "$ENV" | tail -1 | tr -d '\r'; }
put() { sed -i "s|^$1=.*|$1=$2|" "$ENV"; }

ask_owners() {
  [ -n "$(get SAFE_OWNERS)" ] && return
  read -rp "Alamat PUBLIK pemilik Safe, pisahkan koma tanpa spasi (min. 2): " OWN
  [[ "$OWN" =~ ^0x[0-9a-fA-F]{40}(,0x[0-9a-fA-F]{40})+$ ]] || { echo "Format salah. Butuh minimal 2 alamat 0x + 40 karakter."; exit 1; }
  put SAFE_OWNERS "$OWN"
}
ask_key() {
  local k
  read -rsp "Private key dompet DEPLOY (tidak akan terlihat): " k; echo
  k="${k//[[:space:]]/}"; [[ "$k" == 0x* ]] || k="0x$k"
  [[ "$k" =~ ^0x[0-9a-fA-F]{64}$ ]] || { echo "Bukan private key yang valid (64 karakter hex). Dibatalkan."; exit 1; }
  export DEPLOYER_PRIVATE_KEY="$k"
}
run() { node_modules/.bin/hardhat run "scripts/$1" --network elysium; }
confirm() { read -rp "Ketik $1 untuk melanjutkan: " c; [ "$c" = "$1" ] || { echo "Dibatalkan, tidak ada yang dikirim."; exit 1; }; }

unset CONFIRM_SAFE CONFIRM_MAINNET
case "$MODE" in
  safe)
    ask_owners; ask_key; run create-safe.js ;;
  safe-create)
    [ -z "$(get VAULT_OWNER)" ] || { echo "Safe sudah dicatat: $(get VAULT_OWNER)"; exit 1; }
    ask_owners; ask_key; run create-safe.js
    confirm BUAT
    OUT=$(CONFIRM_SAFE=yes run create-safe.js) || { echo "$OUT"; exit 1; }
    echo "$OUT"
    ADDR=$(echo "$OUT" | sed -n 's/^Safe created at \(0x[0-9a-fA-F]\{40\}\).*/\1/p')
    [ -n "$ADDR" ] || { echo "Alamat Safe tidak terbaca. Kirim keluaran di atas ke Claude."; exit 1; }
    put VAULT_OWNER "$ADDR"; put FEE_RECIPIENT "$ADDR"
    echo "Dicatat di .env: VAULT_OWNER dan FEE_RECIPIENT = $ADDR" ;;
  preflight)
    ask_key; run preflight.js ;;
  deploy)
    [ ! -e deployments/elysium.json ] || { echo "Sudah pernah di-deploy (deployments/elysium.json ada). Dibatalkan."; exit 1; }
    ask_key; run preflight.js || { echo "Preflight gagal, tidak ada yang dikirim."; exit 1; }
    confirm DEPLOY
    CONFIRM_MAINNET=yes run deploy.js ;;
  *)
    echo "Pakai: bash mainnet.sh safe | safe-create | preflight | deploy"; exit 1 ;;
esac
