/*
 * JSON-RPC access that survives a rate-limited public endpoint:
 *   - one queue per RPC URL, with a minimum gap between calls
 *   - calls refused for rate limiting are retried (a refused call was not executed)
 *   - multi() reads many contract values with a single eth_call (Multicall3)
 */
'use strict';
const { ethers } = require('ethers');

const GAP = Number(process.env.NQ_RPC_GAP_MS || 110);
const LANES = 3;
const MAX_WAITING = 80;
const queues = new Map();
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const limited = (x) => x && x.error && (x.error.code === -32017 || x.error.code === 429 || /rate.?limit|too many requests/i.test(x.error.message || ''));

class QueuedProvider extends ethers.JsonRpcProvider {
  constructor(url, chainId) {
    super(url, chainId, { staticNetwork: true, cacheTimeout: -1, batchMaxCount: 1 });
    this._local = /127\.0\.0\.1|localhost/.test(url);
    if (!queues.has(url)) queues.set(url, { active: 0, next: 0, wake: [], waiting: 0 });
    this._q = queues.get(url);
  }
  async _send(payload) {
    if (this._local) return super._send(payload);
    if (this._q.waiting >= MAX_WAITING) throw Object.assign(new Error('The network connection is busy. Try again in a moment.'), { status: 503 });
    const q = this._q;
    q.waiting++;
    try {
      while (q.active >= LANES) await new Promise(r => q.wake.push(r));
      q.active++;
      try {
        for (let attempt = 0; ; attempt++) {
          // keep a minimum gap between the starts of any two calls
          const at = Math.max(Date.now(), q.next); q.next = at + GAP;
          if (at > Date.now()) await sleep(at - Date.now());
          const out = await super._send(payload);
          if (!out.some(limited) || attempt >= 6) return out;
          await sleep(300 * 2 ** Math.min(attempt, 4));
        }
      } finally { q.active--; const w = q.wake.shift(); if (w) w(); }
    } finally { q.waiting--; }
  }
}

const MC = '0xcA11bde05977b3631167028862bE2a173976CA11';
const MC_ABI = ['function aggregate3((address target,bool allowFailure,bytes callData)[] calls) payable returns ((bool success,bytes returnData)[])', 'function getEthBalance(address) view returns (uint256)'];

function reader(provider) {
  const mc = new ethers.Contract(MC, MC_ABI, provider);
  let has = null;
  /* calls: [contract, functionName, args]. Values in order; with soft=true a failed read becomes null. */
  async function multi(calls, { soft = false } = {}) {
    if (!calls.length) return [];
    if (has === null) has = (await provider.getCode(MC)) !== '0x';
    if (!has) return Promise.all(calls.map(([c, f, a]) => soft ? c[f](...a).catch(() => null) : c[f](...a)));
    const res = await mc.aggregate3.staticCall(calls.map(([c, f, a]) => ({ target: c.target, allowFailure: soft, callData: c.interface.encodeFunctionData(f, a) })));
    return res.map((r, i) => {
      const [c, f] = calls[i];
      if (!r.success) return null;
      try { const d = c.interface.decodeFunctionResult(f, r.returnData); return d.length === 1 ? d[0] : d; }
      catch (e) { if (soft) return null; throw e; }
    });
  }
  return { multi, balanceCall: (a) => [mc, 'getEthBalance', [a]], hasMulticall: async () => { if (has === null) has = (await provider.getCode(MC)) !== '0x'; return has; } };
}

module.exports = { QueuedProvider, reader };
