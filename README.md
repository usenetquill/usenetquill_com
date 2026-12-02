# Netquill

Pay per API request with signed vouchers backed by USDC, settled in batches on Elysium (chain 99901).
Live at https://usenetquill.com. The vault contract has not been audited.

| File | What it does |
|---|---|
| `server.js` | Website, accounts, x402 endpoints |
| `chain.js` | Vouchers, balances, settlement, seller protection |
| `services.js` | Netquill's own paid APIs |
| `upstream.js` | Calls a seller's API safely |
| `rpc.js` | RPC queue and multicall |
| `public/` | Website, dashboard and SDK (`js/sdk.js`) |
| `contracts-dev/` | `NetquillVault` contract, tests, deploy scripts |
| `deploy/` | Packaging, install, backup and restore scripts for the VPS |

Run locally: `npm install`, then `node server.js` (http://localhost:5173). Without `NQ_DEMO=off` it runs a demo with simulated money.

See [DEPLOY.md](DEPLOY.md) for the server and [MAINNET.md](MAINNET.md) for the live network.
Contact messages: `bash /opt/netquill/app/deploy/messages.sh` on the VPS.

License: MIT, see [LICENSE](LICENSE). This covers the code only, not the Netquill name or logo.
