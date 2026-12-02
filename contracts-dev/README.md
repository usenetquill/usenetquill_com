# Netquill contracts (Robinhood Chain and Elysium)

`NetquillVault` holds stablecoin collateral and pays out signed, cumulative EIP-712 vouchers.
It is non-custodial: the owner can change the fee (max 1%), the fee recipient and the
withdrawal delay (1 hour to 30 days), and pause new deposits. Nothing else. There is no
function that lets the owner or the Netquill server move user funds.

## How payments work

1. A payer deposits collateral: `approve` then `deposit`.
2. The payer authorises an agent key: `authorizeSigner(agent)`.
3. For each paid request the agent signs `Voucher(payer, recipient, cumulativeAmount)`, where
   `cumulativeAmount` is the running total owed to that recipient.
4. Anyone can submit the latest voucher:
   - `claim(voucher, sig)` pays `cumulativeAmount - settled` from the payer's collateral.
   - `settlePair(ab, sigAB, ba, sigBA)` offsets two-way debts and moves only the net.
5. Withdrawals (`requestWithdrawal`, then `finalizeWithdrawal`) and signer revocations only take
   effect after `withdrawalDelay`. Until then, sellers can still claim what they are owed.

## Commands

```
npm install
npm test                 # 21 tests
npm run node             # local Hardhat node on port 8546
npm run deploy:local     # deploys MockUSDC + vault to the local node
npm run deploy:testnet   # Robinhood Chain testnet
npm run deploy:mainnet   # Robinhood Chain mainnet (blocked unless CONFIRM_MAINNET=yes)

npm run node:elysium         # second local node on port 8547 (chain 31338)
npm run deploy:local-elysium
npm run deploy:elysium-testnet   # Elysium testnet (chain 99801, gas in HYPE)
npm run deploy:elysium           # Elysium mainnet (chain 99901, blocked unless CONFIRM_MAINNET=yes)
```

Each deploy writes `deployments/<network>.json`. Point the website server at one or more of them with
`NQ_DEPLOYMENTS=contracts-dev/deployments/robinhood.json,contracts-dev/deployments/elysium.json` in `app/.env`.

## Deploying to Robinhood Chain testnet

1. `cp .env.example .env` and set `DEPLOYER_PRIVATE_KEY` to a fresh wallet used only for deploying.
2. Get testnet ETH for that address from the Robinhood Chain faucet.
3. Leave `TOKEN_ADDRESS` empty to deploy a test token, or set it to a testnet stablecoin.
4. `npm run deploy:testnet`, then run the `npx hardhat verify ...` line it prints.
5. In `app/.env` set `NQ_DEPLOYMENTS=contracts-dev/deployments/robinhoodTestnet.json` and
   `NQ_OPERATOR_KEY` (a separate wallet with a little testnet ETH), then `node server.js`.

## Deploying to Elysium

Same steps as Robinhood, with two differences:

- Gas is paid in **HYPE**, so fund the deploy wallet and the operator wallet with HYPE on Elysium.
- Use `npm run deploy:elysium-testnet` / `npm run deploy:elysium`.

"Elysium" here means Kinetiq's Elysium (an Arbitrum Orbit L2 that settles to Hyperliquid's HyperEVM):
mainnet chain ID 99901, testnet 99801, RPC `https://rpc.elysium.kinetiq.xyz`. It is not the older
Vulcan Forged "Elysium Chain" (chain ID 1339). To target that one instead, add a network to
`hardhat.config.js` with its chain ID and RPC.

## Before mainnet (real money)

Do not skip these.

- [ ] Independent security audit of `NetquillVault.sol`.
- [ ] Confirm chain ID, RPC and explorer against the official docs (https://docs.robinhood.com/chain,
      https://elysium.kinetiq.xyz/docs). This code assumes Robinhood 4663 / 46630 and Elysium 99901 / 99801.
      All of them can be overridden in `.env`.
- [ ] Find a verified stablecoin on Elysium. We found no USDC address for it; set `TOKEN_ADDRESS` yourself.
- [ ] Confirm the stablecoin address on the explorer. There is no Circle-native USDC on Robinhood
      Chain as far as we could find. A bridged USDC address seen in third-party sources is
      `0x80e0e24718dbFcad49ECAA6F1e6C89A190586cA8` (unverified). Set `TOKEN_ADDRESS` yourself.
- [ ] Set `VAULT_OWNER` to a multisig, not the deploy wallet.
- [ ] Use a dedicated RPC provider (the public RPC is rate-limited).
- [ ] Keep `NQ_OPERATOR_KEY` in a secrets manager. It only needs gas money (ETH on Robinhood, HYPE on Elysium).
- [ ] Run the server so sellers' vouchers get claimed before any payer's withdrawal delay ends
      (watch `WithdrawalRequested` events and call `/api/chain/settle`).
- [ ] Legal review: holding collateral and settling payments for others may be regulated where you operate.
- [ ] `CONFIRM_MAINNET=yes npm run deploy:mainnet`

## Known limits

- The off-chain server makes sure a payer's vouchers never exceed its collateral. On-chain, if a
  payer somehow over-commits, claims are paid first come, first served, and the rest stays owed.
- Collateral does not earn interest yet. There is no lending pool integration on Robinhood Chain in
  this version. The website's "5% APY" only applies to the simulated testnet mode.
