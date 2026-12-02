/*
 * Deploys NetquillVault and writes the result to deployments/<network>.json,
 * which the Netquill server reads to connect to the chain.
 *
 *   Local:    npx hardhat node   (separate terminal)   then   npm run deploy:local
 *   Testnet:  npm run deploy:testnet
 *   Mainnet:  npm run deploy:mainnet   (needs CONFIRM_MAINNET=yes and an audited build)
 *   Elysium:  npm run deploy:elysium-testnet / deploy:elysium
 */
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { preflight } = require("./preflight-lib");
const { ethers, network } = hre;

const isLocal = ["hardhat", "localhost", "localElysium"].includes(network.name);
const MAINNETS = ["robinhood", "elysium", "elysiumFork"]; // elysiumFork = local rehearsal with mainnet rules
const TESTNETS = ["robinhoodTestnet", "elysiumTestnet"];
const NATIVE = network.name.toLowerCase().includes("elysium") ? "HYPE" : "ETH";

async function main() {
  const [deployer] = await ethers.getSigners();
  if (!deployer) throw new Error("No deployer account. Set DEPLOYER_PRIVATE_KEY in contracts-dev/.env (never commit it).");

  const { chainId } = await ethers.provider.getNetwork();
  const balance = await ethers.provider.getBalance(deployer.address);
  console.log(`Network:  ${network.name} (chain ${chainId})`);
  console.log(`Deployer: ${deployer.address}  balance ${ethers.formatEther(balance)} ${NATIVE}`);

  if (MAINNETS.includes(network.name)) {
    const pf = await preflight(hre);
    if (!pf.ok) throw new Error("Preflight failed. Nothing was deployed.");
    if (process.env.CONFIRM_MAINNET !== "yes") throw new Error("Refusing to deploy to mainnet without CONFIRM_MAINNET=yes. Nothing was deployed.");
  }

  // Stablecoin used as collateral
  let tokenAddress = process.env.TOKEN_ADDRESS;
  let mock = false;
  if (!tokenAddress) {
    if (!isLocal && !TESTNETS.includes(network.name)) throw new Error("Set TOKEN_ADDRESS to the stablecoin contract on this network.");
    console.log("No TOKEN_ADDRESS set: deploying MockUSDC (test only)...");
    const usdc = await (await ethers.getContractFactory("MockUSDC")).deploy();
    await usdc.waitForDeployment();
    tokenAddress = await usdc.getAddress();
    mock = true;
  }
  const token = await ethers.getContractAt("IERC20Metadata", tokenAddress);
  const [symbol, decimals] = await Promise.all([token.symbol(), token.decimals()]);
  console.log(`Token:    ${symbol} (${decimals} decimals) at ${tokenAddress}`);

  const owner = process.env.VAULT_OWNER || deployer.address;
  const feeRecipient = process.env.FEE_RECIPIENT || owner;
  const feeBps = Number(process.env.FEE_BPS ?? 50);
  const delay = Number(process.env.WITHDRAWAL_DELAY_SECONDS ?? (isLocal ? 3600 : 86400));

  // Deposit caps in whole tokens (0 = no limit). Mainnet defaults keep the amount at risk small until an audit.
  const isMainnet = MAINNETS.includes(network.name);
  const capAccount = ethers.parseUnits(String(process.env.MAX_DEPOSIT_PER_ACCOUNT ?? (isMainnet ? 1000 : 0)), decimals);
  const capTotal = ethers.parseUnits(String(process.env.MAX_TOTAL_DEPOSITS ?? (isMainnet ? 20000 : 0)), decimals);
  console.log(`Caps:     ${capAccount ? ethers.formatUnits(capAccount, decimals) : "none"} per account, ${capTotal ? ethers.formatUnits(capTotal, decimals) : "none"} total`);

  const vault = await (await ethers.getContractFactory("NetquillVault")).deploy(tokenAddress, owner, feeRecipient, feeBps, delay, capAccount, capTotal);
  const receipt = await vault.deploymentTransaction().wait();
  const vaultAddress = await vault.getAddress();
  console.log(`Vault:    ${vaultAddress} (block ${receipt.blockNumber})`);

  const out = {
    network: network.name, chainId: Number(chainId), rpcUrl: network.config.url || "http://127.0.0.1:8545",
    nativeSymbol: NATIVE, vault: vaultAddress, token: tokenAddress, tokenSymbol: symbol, tokenDecimals: Number(decimals), mockToken: mock,
    owner, feeRecipient, feeBps, withdrawalDelay: delay, maxPerAccount: capAccount.toString(), maxTotal: capTotal.toString(), deployBlock: receipt.blockNumber, deployedAt: new Date().toISOString()
  };
  const dir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${network.name}.json`), JSON.stringify(out, null, 2));
  console.log(`Saved deployments/${network.name}.json`);

  if (!isLocal) {
    console.log("\nVerify on the explorer with:");
    console.log(`npx hardhat verify --network ${network.name} ${vaultAddress} ${tokenAddress} ${owner} ${feeRecipient} ${feeBps} ${delay} ${capAccount} ${capTotal}`);
  }
}

main().catch((e) => { console.error(e.message || e); process.exitCode = 1; });
