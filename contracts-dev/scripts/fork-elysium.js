// Starts a local fork of Elysium mainnet on port 8548 (chain ID 99901) for dress rehearsals.
// Everything you do against it stays on your computer. No real funds move.
const { spawn } = require("child_process");
const path = require("path");
const bin = path.join(__dirname, "..", "node_modules", "hardhat", "internal", "cli", "bootstrap.js");
const rpc = process.env.ELYSIUM_RPC_URL || "https://rpc.elysium.kinetiq.xyz";
const child = spawn(process.execPath, [bin, "node", "--port", "8548", "--fork", rpc], {
  cwd: path.join(__dirname, ".."),
  stdio: "inherit",
  env: { ...process.env, HARDHAT_CHAIN_ID: "99901" }
});
child.on("exit", (code) => process.exit(code ?? 0));
