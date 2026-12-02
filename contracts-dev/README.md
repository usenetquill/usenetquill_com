# NetquillVault

`NetquillVault` holds USDC collateral and pays out signed, cumulative EIP-712 vouchers.

**Live on Elysium mainnet** (chain 99901): `0x998623e312a8ED971A21FB06d5eFe93AD975c923`, deployed 1 December 2026.
Source verified on the [Elysium explorer](https://elysium.kinetiq.xyz/address/0x998623e312a8ED971A21FB06d5eFe93AD975c923?tab=contract).
Not audited. Deposits are capped at 1,000 USDC per account and 20,000 USDC in total.

The owner (a 2-of-2 Safe) can change the fee (at most 1%), the fee recipient, the withdrawal delay
(1 hour to 30 days) and the deposit caps, and can pause new deposits. There is no function that lets
the owner or the Netquill server move user funds.

## How payments work

1. A payer deposits collateral: `approve`, then `deposit`.
2. The payer authorises an agent key: `authorizeSigner(agent)`. A key belongs to one account.
3. For each paid request the agent signs `Voucher(payer, recipient, cumulativeAmount)`, where
   `cumulativeAmount` is the running total owed to that recipient.
4. Anyone can submit the latest voucher:
   - `claim(voucher, sig)` pays `cumulativeAmount - settled` from the payer's collateral.
   - `settlePair(ab, sigAB, ba, sigBA)` offsets two-way debts and moves only the net.
5. Withdrawals (`requestWithdrawal`, then `finalizeWithdrawal`) and key revocations take effect
   after `withdrawalDelay` (24 hours on mainnet). Until then, sellers can still claim what they are owed.

## Commands

```
npm install
npm test                 # 25 tests
npm run node             # local Hardhat node on port 8546
npm run deploy:local     # MockUSDC and vault on the local node
npm run fork:elysium     # local fork of Elysium mainnet on port 8548, for rehearsals
npm run deploy:elysium   # Elysium mainnet, blocked unless CONFIRM_MAINNET=yes
```

Each deploy writes `deployments/<network>.json`. The server reads it through `NQ_DEPLOYMENTS`.
Robinhood Chain networks are also configured in `hardhat.config.js` but nothing is deployed there.

## Known limits

- The server makes sure a payer's accepted vouchers never exceed its collateral. On-chain, if a payer
  is over-committed anyway, claims are paid first come, first served, and the rest stays owed.
- Collateral earns no interest.
- No independent audit yet.
