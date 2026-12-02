// Starts a second local Hardhat node (chain 31338, port 8547) that stands in for Elysium,
// so Robinhood and Elysium setups can be tested side by side. Works on Windows, macOS and Linux.
const { spawn } = require("child_process");
const path = require("path");
const bin = path.join(__dirname, "..", "node_modules", "hardhat", "internal", "cli", "bootstrap.js");
const child = spawn(process.execPath, [bin, "node", "--port", "8547"], {
  cwd: path.join(__dirname, ".."),
  stdio: "inherit",
  env: { ...process.env, HARDHAT_CHAIN_ID: "31338" }
});
child.on("exit", (code) => process.exit(code ?? 0));
