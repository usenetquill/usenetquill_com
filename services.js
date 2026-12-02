/*
 * Netquill's own paid APIs (live mode). Every value is read from Elysium when the request is made.
 * validate() runs before payment, and run() must succeed before a voucher is accepted,
 * so nobody pays for a bad request or failed data.
 */
'use strict';
const { ethers } = require('ethers');
const { QueuedProvider, reader } = require('./rpc');

const USDC = '0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65';
const TIMEOUT = 12000;
const bad = (m) => Object.assign(new Error(m), { status: 400 });
const clip = (s) => String(s).slice(0, 64);

function createServices({ rpcUrl, wallet }) {
  const provider = new QueuedProvider(rpcUrl, 99901);
  const { multi, balanceCall } = reader(provider);
  let gasCache = null; // shared for 2 seconds
  const recipient = ethers.getAddress(wallet);
  const address = (q) => { try { return ethers.getAddress(String(q.get('address') || '').trim()); } catch { throw bad('Pass a valid ?address=0x…'); } };

  const list = {
    gas: {
      name: 'Elysium gas', price: 0.001, desc: 'Current gas price and latest block on Elysium', params: [],
      validate: () => ({}),
      async run() {
        if (gasCache && Date.now() - gasCache.at < 2000) return gasCache.v;
        const block = await provider.getBlock('latest'), price = BigInt(await provider.send('eth_gasPrice', []));
        const v = { block: block.number, blockTime: new Date(block.timestamp * 1000).toISOString(), gasPriceGwei: ethers.formatUnits(price, 'gwei'), transactionsInBlock: block.transactions.length };
        gasCache = { at: Date.now(), v };
        return v;
      }
    },
    address: {
      name: 'Address check', price: 0.005, desc: 'HYPE and USDC balance, wallet or contract, and Safe owners', params: [['address', 'Address (0x…)']],
      validate: (q) => ({ a: address(q) }),
      async run({ a }) {
        const usdc = new ethers.Contract(USDC, ['function balanceOf(address) view returns (uint256)'], provider);
        const s = new ethers.Contract(a, ['function getOwners() view returns (address[])', 'function getThreshold() view returns (uint256)'], provider);
        const [hype, bal, owners, th] = await multi([balanceCall(a), [usdc, 'balanceOf', [a]], [s, 'getOwners', []], [s, 'getThreshold', []]], { soft: true });
        const [code, nonce, block] = await Promise.all([provider.getCode(a), provider.getTransactionCount(a), provider.getBlockNumber()]);
        if (hype === null || bal === null) throw new Error('read failed');
        const out = { address: a, block, hype: ethers.formatEther(hype), usdc: ethers.formatUnits(bal, 6), transactionCount: nonce, isContract: code !== '0x', codeSizeBytes: (code.length - 2) / 2, safe: null };
        if (out.isContract) {
          if (owners && th) out.safe = { threshold: Number(th), owners: owners.slice(0, 50) };
        }
        return out;
      }
    },
    token: {
      name: 'Token info', price: 0.005, desc: 'Name, symbol, decimals and supply of an ERC-20 token', params: [['address', 'Token contract (0x…)']],
      validate: (q) => ({ a: address(q) }),
      async run({ a }) {
        const t = new ethers.Contract(a, ['function name() view returns (string)', 'function symbol() view returns (string)', 'function decimals() view returns (uint8)', 'function totalSupply() view returns (uint256)'], provider);
        const [name, symbol, decimals, supply] = await multi([[t, 'name', []], [t, 'symbol', []], [t, 'decimals', []], [t, 'totalSupply', []]], { soft: true });
        if (symbol == null || decimals == null || supply == null) throw bad('This address does not look like an ERC-20 token');
        return { address: a, name: name == null ? null : clip(name), symbol: clip(symbol), decimals: Number(decimals), totalSupply: ethers.formatUnits(supply, decimals), isOfficialUsdc: a === USDC };
      }
    },
    tx: {
      name: 'Transaction status', price: 0.005, desc: 'Status, sender, recipient, value and gas of a transaction', params: [['hash', 'Transaction hash (0x…)']],
      validate: (q) => { const h = String(q.get('hash') || '').trim(); if (!/^0x[0-9a-fA-F]{64}$/.test(h)) throw bad('Pass a valid ?hash=0x… (64 hex characters)'); return { h }; },
      async run({ h }) {
        const [t, r] = await Promise.all([provider.getTransaction(h), provider.getTransactionReceipt(h)]);
        if (!t) throw bad('Transaction not found on Elysium');
        return { hash: h, status: !r ? 'pending' : r.status === 1 ? 'success' : 'failed', block: r ? r.blockNumber : null, from: t.from, to: t.to, valueHype: ethers.formatEther(t.value), gasUsed: r ? r.gasUsed.toString() : null, logCount: r ? r.logs.length : null, createdContract: r ? r.contractAddress : null };
      }
    }
  };

  function withTimeout(p) {
    let t;
    return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error('timeout')), TIMEOUT); })]).finally(() => clearTimeout(t));
  }
  return {
    wallet: recipient,
    get: (name) => Object.prototype.hasOwnProperty.call(list, name) ? { ...list[name], recipient: 'netquill-apis', wallet: recipient } : null,
    catalog: () => Object.entries(list).map(([id, s]) => ({ id, name: s.name, price: s.price, description: s.desc, params: s.params, endpoint: '/x402/' + id })),
    check: (name, query) => { list[name].validate(query); },
    async fetch(name, query) {
      const s = list[name], args = s.validate(query);
      try { return await withTimeout(s.run(args)); }
      catch (e) { if (e.status) throw e; throw Object.assign(new Error('Elysium data is unavailable right now. You were not charged.'), { status: 502 }); }
    }
  };
}

module.exports = { createServices };
