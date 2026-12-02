/*
 * Read-only checks before a mainnet deploy. Sends no transactions.
 * Used by scripts/preflight.js and automatically by scripts/deploy.js on mainnets.
 */

// Stablecoins confirmed against official sources AND checked on-chain.
// Elysium USDC: https://elysium.kinetiq.xyz/docs/contract-addresses ("WHYPE and USDC are the canonical ones").
const CANONICAL_TOKENS = {
  elysium: { address: "0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65", symbol: "USDC", decimals: 6 }
};
const EXPECTED_CHAIN = { elysium: 99901, robinhood: 4663 };
const SAFE_ABI = ["function getThreshold() view returns (uint256)", "function getOwners() view returns (address[])"];
const ERC20_ABI = ["function symbol() view returns (string)", "function decimals() view returns (uint8)"];

async function preflight(hre, { quiet = false } = {}) {
  const { ethers, network } = hre;
  const out = [];
  const add = (level, check, detail) => out.push({ level, check, detail });
  const native = network.name.toLowerCase().includes("elysium") ? "HYPE" : "ETH";
  const env = process.env;

  // 1. network
  let chainId;
  try { chainId = Number((await ethers.provider.getNetwork()).chainId); }
  catch (e) { add("FAIL", "RPC reachable", `${network.config.url}: ${e.shortMessage || e.message}`); return report(out, quiet); }
  const netKey = network.name === "elysiumFork" ? "elysium" : network.name; // the fork is checked like mainnet
  const expected = EXPECTED_CHAIN[netKey];
  if (expected && chainId !== expected) add("FAIL", "Chain ID", `node says ${chainId}, expected ${expected}`);
  else add("PASS", "Chain ID", `${chainId} via ${network.config.url}`);
  const block = await ethers.provider.getBlockNumber();
  add("PASS", "RPC reachable", `latest block ${block}`);

  // 2. collateral token
  const canonical = CANONICAL_TOKENS[netKey];
  if (!env.TOKEN_ADDRESS) add("FAIL", "TOKEN_ADDRESS", canonical ? `not set. Use the canonical ${canonical.symbol}: ${canonical.address}` : "not set");
  else {
    let addr;
    try { addr = ethers.getAddress(env.TOKEN_ADDRESS); } catch { add("FAIL", "TOKEN_ADDRESS", "not a valid address"); }
    if (addr) {
      const code = await ethers.provider.getCode(addr);
      if (code === "0x") add("FAIL", "Token contract", `no contract at ${addr}`);
      else {
        const t = new ethers.Contract(addr, ERC20_ABI, ethers.provider);
        const [sym, dec] = await Promise.all([t.symbol(), t.decimals()]);
        if (canonical && addr !== ethers.getAddress(canonical.address)) add("FAIL", "Token is canonical", `${addr} (${sym}) is not the canonical ${canonical.symbol} ${canonical.address}. Look-alike tokens exist.`);
        else add(canonical ? "PASS" : "WARN", "Token", `${sym}, ${dec} decimals at ${addr}${canonical ? " (canonical)" : " (no canonical address on record: verify it yourself)"}`);
      }
    }
  }

  // 3. owner should be a multisig
  if (!env.VAULT_OWNER) add("FAIL", "VAULT_OWNER", "not set. Use your Safe multisig address.");
  else {
    let owner;
    try { owner = ethers.getAddress(env.VAULT_OWNER); } catch { add("FAIL", "VAULT_OWNER", "not a valid address"); }
    if (owner) {
      const code = await ethers.provider.getCode(owner);
      if (code === "0x") add("FAIL", "Owner is a multisig", `${owner} is a plain wallet, not a contract. Deploy a Safe on this network first.`);
      else {
        try {
          const safe = new ethers.Contract(owner, SAFE_ABI, ethers.provider);
          const [th, owners] = await Promise.all([safe.getThreshold(), safe.getOwners()]);
          add(Number(th) >= 2 ? "PASS" : "WARN", "Owner is a multisig", `Safe ${owner}: ${th} of ${owners.length} signers${Number(th) < 2 ? " (use at least 2)" : ""}`);
        } catch { add("WARN", "Owner is a multisig", `${owner} is a contract but does not look like a Safe. Check it.`); }
      }
    }
  }

  // 4. fee, delay, caps
  const feeBps = Number(env.FEE_BPS ?? 50);
  add(feeBps <= 100 ? "PASS" : "FAIL", "Fee", `${feeBps / 100}% (max 1%)`);
  if (!env.FEE_RECIPIENT) add("WARN", "FEE_RECIPIENT", "not set, fees will go to the owner");
  else add("PASS", "FEE_RECIPIENT", env.FEE_RECIPIENT);
  const delay = Number(env.WITHDRAWAL_DELAY_SECONDS ?? 86400);
  add(delay >= 86400 ? "PASS" : "WARN", "Withdrawal delay", `${delay / 3600}h${delay < 86400 ? " (under 24h gives sellers little time to claim)" : ""}`);
  const capA = Number(env.MAX_DEPOSIT_PER_ACCOUNT ?? 1000), capT = Number(env.MAX_TOTAL_DEPOSITS ?? 20000);
  if (env.AUDITED !== "yes" && (capA === 0 || capT === 0)) add("FAIL", "Deposit caps", "the contract is not audited, so both caps must be above 0");
  else add("PASS", "Deposit caps", `${capA || "no limit"} per account, ${capT || "no limit"} total`);

  // 5. deployer and gas
  const [deployer] = await ethers.getSigners();
  if (!deployer) add("FAIL", "Deployer", "DEPLOYER_PRIVATE_KEY not set in contracts-dev/.env");
  else {
    const bal = await ethers.provider.getBalance(deployer.address);
    const F = await ethers.getContractFactory("NetquillVault");
    const tx = await F.getDeployTransaction(env.TOKEN_ADDRESS || deployer.address, env.VAULT_OWNER || deployer.address, env.FEE_RECIPIENT || deployer.address, feeBps, delay, 0, 0);
    let gas;
    try { gas = await ethers.provider.estimateGas({ ...tx, from: deployer.address }); } catch { gas = 3_000_000n; }
    const fee = await ethers.provider.getFeeData();
    const cost = gas * (fee.maxFeePerGas || fee.gasPrice || 0n) * 2n; // 2x margin
    add(bal >= cost ? "PASS" : "FAIL", "Deployer gas", `${deployer.address} has ${ethers.formatEther(bal)} ${native}, needs about ${ethers.formatEther(cost)} ${native}`);
  }

  // 6. explicit confirmation
  add(env.CONFIRM_MAINNET === "yes" ? "PASS" : "WARN", "CONFIRM_MAINNET", env.CONFIRM_MAINNET === "yes" ? "set" : "not set (deploy will refuse to run)");

  return report(out, quiet);
}

function report(out, quiet) {
  if (!quiet) {
    console.log("\nPreflight");
    for (const r of out) console.log(`  ${r.level.padEnd(4)}  ${r.check.padEnd(22)} ${r.detail}`);
  }
  const failed = out.filter((r) => r.level === "FAIL").length;
  if (!quiet) console.log(failed ? `\n${failed} check(s) failed. Fix them before deploying.\n` : "\nAll required checks passed.\n");
  return { ok: failed === 0, results: out };
}

module.exports = { preflight, CANONICAL_TOKENS };
