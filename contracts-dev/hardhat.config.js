require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config();

// Network values for Robinhood Chain. Confirm them against the official docs
// (https://docs.robinhood.com/chain) before deploying; override any of them in .env.
const RH_MAINNET_RPC = process.env.ROBINHOOD_RPC_URL || "https://rpc.mainnet.chain.robinhood.com";
const RH_TESTNET_RPC = process.env.ROBINHOOD_TESTNET_RPC_URL || "https://rpc.testnet.chain.robinhood.com";
const RH_MAINNET_ID = Number(process.env.ROBINHOOD_CHAIN_ID || 4663);
const RH_TESTNET_ID = Number(process.env.ROBINHOOD_TESTNET_CHAIN_ID || 46630);

// Elysium (Kinetiq): Arbitrum Orbit L2 settling to HyperEVM, gas paid in HYPE.
// Confirm against https://elysium.kinetiq.xyz/docs before deploying; override in .env.
const ELY_MAINNET_RPC = process.env.ELYSIUM_RPC_URL || "https://rpc.elysium.kinetiq.xyz";
const ELY_TESTNET_RPC = process.env.ELYSIUM_TESTNET_RPC_URL || "https://testnet-rpc.elysium.kinetiq.xyz";
const ELY_MAINNET_ID = Number(process.env.ELYSIUM_CHAIN_ID || 99901);
const ELY_TESTNET_ID = Number(process.env.ELYSIUM_TESTNET_CHAIN_ID || 99801);
const ELY_EXPLORER = process.env.ELYSIUM_EXPLORER_URL || "https://elysium.kinetiq.xyz"; // addresses at /address/<addr>
const ELY_TESTNET_EXPLORER = process.env.ELYSIUM_TESTNET_EXPLORER_URL || "https://elysium.kinetiq.xyz/testnet-explorer";

// The deployer key is read from .env and never committed. Use a dedicated deploy wallet.
const accounts = process.env.DEPLOYER_PRIVATE_KEY ? [process.env.DEPLOYER_PRIVATE_KEY] : [];

module.exports = {
  solidity: {
    version: "0.8.28",
    settings: { optimizer: { enabled: true, runs: 500 }, evmVersion: "cancun" }
  },
  networks: {
    hardhat: {
      chainId: Number(process.env.HARDHAT_CHAIN_ID || 31337),
      // needed to fork Elysium (an Arbitrum Orbit chain unknown to Hardhat)
      chains: { 99901: { hardforkHistory: { cancun: 0 } }, 4663: { hardforkHistory: { cancun: 0 } } }
    },
    localhost: { url: process.env.LOCAL_RPC_URL || "http://127.0.0.1:8546", chainId: 31337 },
    robinhoodTestnet: { url: RH_TESTNET_RPC, chainId: RH_TESTNET_ID, accounts },
    robinhood: { url: RH_MAINNET_RPC, chainId: RH_MAINNET_ID, accounts },
    // Second local node, used to test the Elysium setup side by side with Robinhood.
    localElysium: { url: process.env.LOCAL_ELYSIUM_RPC_URL || "http://127.0.0.1:8547", chainId: 31338 },
    elysiumTestnet: { url: ELY_TESTNET_RPC, chainId: ELY_TESTNET_ID, accounts },
    elysium: { url: ELY_MAINNET_RPC, chainId: ELY_MAINNET_ID, accounts },
    // Local fork of Elysium mainnet for dress rehearsals (npm run fork:elysium). No real funds involved.
    elysiumFork: { url: process.env.ELYSIUM_FORK_URL || "http://127.0.0.1:8548", chainId: ELY_MAINNET_ID }
  },
  etherscan: {
    // Blockscout explorers accept any non-empty key.
    apiKey: { robinhood: "blockscout", robinhoodTestnet: "blockscout", elysium: "blockscout", elysiumTestnet: "blockscout" },
    customChains: [
      { network: "elysium", chainId: ELY_MAINNET_ID, urls: { apiURL: ELY_EXPLORER + "/api", browserURL: ELY_EXPLORER } },
      { network: "elysiumTestnet", chainId: ELY_TESTNET_ID, urls: { apiURL: ELY_TESTNET_EXPLORER + "/api", browserURL: ELY_TESTNET_EXPLORER } },
      { network: "robinhood", chainId: RH_MAINNET_ID, urls: { apiURL: (process.env.ROBINHOOD_EXPLORER_URL || "https://robinhoodchain.blockscout.com") + "/api", browserURL: process.env.ROBINHOOD_EXPLORER_URL || "https://robinhoodchain.blockscout.com" } },
      { network: "robinhoodTestnet", chainId: RH_TESTNET_ID, urls: { apiURL: (process.env.ROBINHOOD_TESTNET_EXPLORER_URL || "https://explorer.testnet.chain.robinhood.com") + "/api", browserURL: process.env.ROBINHOOD_TESTNET_EXPLORER_URL || "https://explorer.testnet.chain.robinhood.com" } }
    ]
  },
  sourcify: { enabled: false }
};
