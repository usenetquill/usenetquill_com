// Read-only mainnet checks. Usage: npm run preflight:elysium
const hre = require("hardhat");
const { preflight } = require("./preflight-lib");

preflight(hre).then((r) => { process.exitCode = r.ok ? 0 : 1; }).catch((e) => { console.error(e.message || e); process.exitCode = 1; });
