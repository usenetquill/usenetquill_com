/*
 * Creates a Safe multisig (v1.4.1, canonical contracts) to own the Netquill vault.
 * The Safe app may not list Elysium yet, but the Safe contracts are deployed there,
 * so the Safe works the same and can be managed later from any Safe-compatible tool.
 *
 *   SAFE_OWNERS=0xA...,0xB...,0xC...  SAFE_THRESHOLD=2  npm run safe:elysium
 *
 * Paid for by DEPLOYER_PRIVATE_KEY. Prints the address first and only sends the
 * transaction when CONFIRM_SAFE=yes.
 */
const hre = require("hardhat");
const { ethers, network } = hre;

const SAFE = {
  factory: "0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67", // SafeProxyFactory 1.4.1
  singleton: "0x29fcB43b46531BcA003ddC8FCB67FFE91900C762", // SafeL2 1.4.1
  fallbackHandler: "0xfd0732Dc9E303f09fCEf3a7388Ad10A83459Ec99" // CompatibilityFallbackHandler 1.4.1
};
const SAFE_ABI = [
  "function setup(address[] _owners,uint256 _threshold,address to,bytes data,address fallbackHandler,address paymentToken,uint256 payment,address paymentReceiver)",
  "function getOwners() view returns (address[])",
  "function getThreshold() view returns (uint256)"
];
const FACTORY_ABI = [
  "function createProxyWithNonce(address _singleton, bytes initializer, uint256 saltNonce) returns (address proxy)",
  "function proxyCreationCode() view returns (bytes)",
  "event ProxyCreation(address indexed proxy, address singleton)"
];

async function main() {
  const [payer] = await ethers.getSigners();
  if (!payer) throw new Error("Set DEPLOYER_PRIVATE_KEY in contracts-dev/.env");
  const owners = (process.env.SAFE_OWNERS || "").split(",").map((s) => s.trim()).filter(Boolean).map((a) => ethers.getAddress(a));
  const threshold = Number(process.env.SAFE_THRESHOLD || 2);
  if (owners.length < 2) throw new Error("Give at least 2 owner addresses in SAFE_OWNERS (comma-separated).");
  if (new Set(owners.map((o) => o.toLowerCase())).size !== owners.length) throw new Error("SAFE_OWNERS has duplicates.");
  if (threshold < 2 || threshold > owners.length) throw new Error(`SAFE_THRESHOLD must be between 2 and ${owners.length}.`);

  for (const [name, addr] of Object.entries(SAFE)) {
    if ((await ethers.provider.getCode(addr)) === "0x") throw new Error(`Safe ${name} contract not found on ${network.name} at ${addr}`);
  }

  const safeIface = new ethers.Interface(SAFE_ABI);
  const initializer = safeIface.encodeFunctionData("setup", [owners, threshold, ethers.ZeroAddress, "0x", SAFE.fallbackHandler, ethers.ZeroAddress, 0, ethers.ZeroAddress]);
  const saltNonce = BigInt(process.env.SAFE_SALT || Date.now());

  // Predict the address (CREATE2, same formula as SafeProxyFactory 1.4.1)
  const factory = new ethers.Contract(SAFE.factory, FACTORY_ABI, payer);
  const creationCode = await factory.proxyCreationCode();
  const salt = ethers.keccak256(ethers.solidityPacked(["bytes32", "uint256"], [ethers.keccak256(initializer), saltNonce]));
  const initCode = ethers.solidityPacked(["bytes", "uint256"], [creationCode, BigInt(SAFE.singleton)]);
  const predicted = ethers.getCreate2Address(SAFE.factory, salt, ethers.keccak256(initCode));

  console.log(`Network:   ${network.name}`);
  console.log(`Owners:    ${owners.join(", ")}`);
  console.log(`Threshold: ${threshold} of ${owners.length}`);
  console.log(`Safe will be: ${predicted}`);
  if (process.env.CONFIRM_SAFE !== "yes") {
    console.log("\nNothing sent. Check the owners, then run again with CONFIRM_SAFE=yes and the same SAFE_SALT:");
    console.log(`SAFE_SALT=${saltNonce}`);
    return;
  }

  const tx = await factory.createProxyWithNonce(SAFE.singleton, initializer, saltNonce);
  console.log(`Sent ${tx.hash}, waiting...`);
  await tx.wait();
  const safe = new ethers.Contract(predicted, SAFE_ABI, ethers.provider);
  const [got, th] = await Promise.all([safe.getOwners(), safe.getThreshold()]);
  console.log(`Safe created at ${predicted}: ${th} of ${got.length} (${got.join(", ")})`);
  console.log(`Put it in contracts-dev/.env:  VAULT_OWNER=${predicted}`);
}

main().catch((e) => { console.error(e.shortMessage || e.message || e); process.exitCode = 1; });
