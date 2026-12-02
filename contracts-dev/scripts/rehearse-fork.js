/*
 * Dress rehearsal against a LOCAL fork of Elysium mainnet (npm run fork:elysium).
 * Uses the real USDC contract and the vault from deployments/elysiumFork.json.
 * Borrows USDC from an existing holder via the fork's impersonation; nothing touches the real chain.
 *
 *   npx hardhat run scripts/rehearse-fork.js --network elysiumFork
 */
const hre = require("hardhat");
const { ethers, network } = hre;
const dep = require("../deployments/elysiumFork.json");

const U = (n) => ethers.parseUnits(String(n), 6);
const fmt = (b) => ethers.formatUnits(b, 6);
const TYPES = { Voucher: [{ name: "payer", type: "address" }, { name: "recipient", type: "address" }, { name: "cumulativeAmount", type: "uint256" }] };
const ERC20 = ["function balanceOf(address) view returns (uint256)", "function transfer(address,uint256) returns (bool)", "function approve(address,uint256) returns (bool)", "event Transfer(address indexed from, address indexed to, uint256 value)"];

async function findHolder(usdc, min) {
  const latest = await ethers.provider.getBlockNumber();
  for (let span = 2000; span <= 64000; span *= 2) {
    const logs = await usdc.queryFilter(usdc.filters.Transfer(), latest - span, latest);
    const cands = [...new Set(logs.map((l) => l.args.to))].reverse();
    for (const c of cands) {
      if ((await ethers.provider.getCode(c)) !== "0x") continue; // EOAs only
      if ((await usdc.balanceOf(c)) >= min) return c;
    }
  }
  throw new Error("No USDC holder with enough balance found in recent blocks");
}

async function main() {
  if (network.name !== "elysiumFork") throw new Error("Run this only against the local fork (--network elysiumFork).");
  const [, , , payerA, payerB, seller, agent] = await ethers.getSigners();
  const usdc = new ethers.Contract(dep.token, ERC20, ethers.provider);
  const vault = await ethers.getContractAt("NetquillVault", dep.vault);
  const domain = { name: "Netquill", version: "1", chainId: dep.chainId, verifyingContract: dep.vault };
  const ok = (m) => console.log("  ✔ " + m);

  console.log(`Vault ${dep.vault} on fork of Elysium (chain ${dep.chainId}), token ${dep.token}`);
  const holder = await findHolder(usdc, U(2500));
  console.log(`Borrowing USDC from holder ${holder} on the fork`);
  await network.provider.send("hardhat_impersonateAccount", [holder]);
  await network.provider.send("hardhat_setBalance", [holder, "0x" + (10n ** 18n).toString(16)]);
  const whale = await ethers.getSigner(holder);
  await (await usdc.connect(whale).transfer(payerA.address, U(1200))).wait();
  await (await usdc.connect(whale).transfer(payerB.address, U(500))).wait();
  ok("real USDC transferred to test accounts");

  for (const s of [payerA, payerB]) await (await usdc.connect(s).approve(dep.vault, ethers.MaxUint256)).wait();
  await (await vault.connect(payerA).deposit(U(1000))).wait();
  ok("deposit of 1000 USDC (the per-account cap) accepted");
  try { await vault.connect(payerA).deposit.staticCall(U(1)); throw new Error("cap not enforced"); }
  catch (e) { if (e.message === "cap not enforced") throw e; ok("deposit above the cap rejected (" + (e.revert?.name || "reverted") + ")"); }
  await (await vault.connect(payerB).deposit(U(300))).wait();

  await (await vault.connect(payerA).authorizeSigner(agent.address)).wait();
  const v1 = { payer: payerA.address, recipient: seller.address, cumulativeAmount: U("2.5") };
  const s1 = await agent.signTypedData(domain, TYPES, v1);
  const before = await usdc.balanceOf(seller.address);
  await (await vault.claim(v1, s1)).wait();
  const got = (await usdc.balanceOf(seller.address)) - before;
  if (got !== U("2.4875")) throw new Error("seller received " + fmt(got));
  ok(`agent-signed voucher claimed: seller got ${fmt(got)} USDC (2.5 minus 0.5% fee)`);
  await vault.claim.staticCall(v1, s1).then(() => { throw new Error("replay paid"); }, () => ok("replayed voucher pays nothing"));

  const ab = { payer: payerA.address, recipient: payerB.address, cumulativeAmount: U(40) };
  const ba = { payer: payerB.address, recipient: payerA.address, cumulativeAmount: U(27) };
  const [sab, sba] = [await payerA.signTypedData(domain, TYPES, ab), await payerB.signTypedData(domain, TYPES, ba)];
  const colA = await vault.collateral(payerA.address);
  await (await vault.settlePair(ab, sab, ba, sba)).wait();
  const moved = colA - (await vault.collateral(payerA.address));
  if (moved !== U(13)) throw new Error("net moved " + fmt(moved));
  ok("netting 40 vs 27 moved exactly 13 USDC");

  const fees = await usdc.balanceOf(dep.feeRecipient);
  ok(`fees collected at the Safe: ${fmt(fees)} USDC`);
  const total = await vault.totalCollateral(), held = await usdc.balanceOf(dep.vault);
  if (total !== held) throw new Error(`totalCollateral ${fmt(total)} != vault balance ${fmt(held)}`);
  ok(`vault accounting matches its USDC balance (${fmt(held)} USDC)`);

  await (await vault.connect(payerB).requestWithdrawal(U(100))).wait();
  await network.provider.send("evm_increaseTime", [86400]);
  await network.provider.send("evm_mine", []);
  const bB = await usdc.balanceOf(payerB.address);
  await (await vault.connect(payerB).finalizeWithdrawal()).wait();
  ok(`withdrawal after 24h returned ${fmt((await usdc.balanceOf(payerB.address)) - bB)} USDC`);

  console.log("\nRehearsal passed against real Elysium USDC on a local fork.");
}

main().catch((e) => { console.error("REHEARSAL FAILED:", e.shortMessage || e.message || e); process.exitCode = 1; });
