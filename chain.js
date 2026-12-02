/*
 * On-chain mode: connects the Netquill server to one or more deployed NetquillVault contracts
 * (Robinhood Chain, Elysium, their testnets, or local Hardhat nodes).
 *
 * Enable with NQ_DEPLOYMENTS: a comma-separated list of deployments/<network>.json files written
 * by contracts-dev/scripts/deploy.js (NQ_DEPLOYMENT with a single file still works).
 *
 * Optional env, per network key (the deployment's network name in upper case, e.g. ROBINHOOD, ELYSIUM):
 *   NQ_RPC_URL_<KEY>         RPC the server uses (defaults to the one in the deployment file)
 *   NQ_PUBLIC_RPC_URL_<KEY>  RPC that wallets are told to add
 *   NQ_EXPLORER_URL_<KEY>    block explorer base URL
 *   NQ_OPERATOR_KEY_<KEY>    clearing operator for that network (falls back to NQ_OPERATOR_KEY)
 *
 * The server never holds user funds. It verifies EIP-712 vouchers, keeps the latest voucher per
 * payer/recipient pair on each network, and (if an operator key is set) submits claim/settlePair
 * transactions. Anyone holding a voucher can submit the same transactions themselves.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ethers } = require('ethers');
const rpc = require('./rpc');

const VAULT_ABI = [
  'function collateral(address) view returns (uint256)',
  'function pendingWithdrawal(address) view returns (uint128 amount, uint64 readyAt)',
  'function settled(address,address) view returns (uint256)',
  'function isActiveSigner(address,address) view returns (bool)',
  'function signerRevokedAt(address) view returns (uint64)',
  'function totalCollateral() view returns (uint256)',
  'function maxPerAccount() view returns (uint256)',
  'function maxTotal() view returns (uint256)',
  'event WithdrawalRequested(address indexed account, uint256 amount, uint64 readyAt)',
  'event SignerRevoked(address indexed account, address indexed signer, uint64 effectiveAt)',
  'function depositFor(address,uint256)',
  'function claim((address payer,address recipient,uint256 cumulativeAmount) v, bytes signature) returns (uint256)',
  'function settlePair((address payer,address recipient,uint256 cumulativeAmount) ab, bytes sigAB, (address payer,address recipient,uint256 cumulativeAmount) ba, bytes sigBA) returns (uint256)'
];
const ERC20_ABI = ['function balanceOf(address) view returns (uint256)', 'function approve(address,uint256) returns (bool)', 'function mint(address,uint256)'];
const TYPES = { Voucher: [{ name: 'payer', type: 'address' }, { name: 'recipient', type: 'address' }, { name: 'cumulativeAmount', type: 'uint256' }] };

/* Known networks. Values come from public sources; confirm them with each network's docs. */
const KNOWN = {
  4663: { name: 'Robinhood Chain', family: 'robinhood', native: 'ETH', explorer: 'https://robinhoodchain.blockscout.com' },
  46630: { name: 'Robinhood Chain Testnet', family: 'robinhood', native: 'ETH', explorer: 'https://explorer.testnet.chain.robinhood.com' },
  99901: { name: 'Elysium', family: 'elysium', native: 'HYPE', explorer: 'https://elysium.kinetiq.xyz' },
  99801: { name: 'Elysium Testnet', family: 'elysium', native: 'HYPE', explorer: 'https://elysium.kinetiq.xyz/testnet-explorer' },
  31337: { name: 'Local chain (Robinhood setup)', family: 'robinhood', native: 'ETH', explorer: '', local: true },
  31338: { name: 'Local chain (Elysium setup)', family: 'elysium', native: 'HYPE', explorer: '', local: true }
};

/* ---------------------------------------------------------------- one network */
function createInstance(ctx, file) {
  const dep = JSON.parse(fs.readFileSync(path.resolve(__dirname, file), 'utf8'));
  const key = String(dep.network);
  const KEY = key.replace(/[^a-z0-9]/gi, '_').toUpperCase();
  const env = (name) => process.env[`${name}_${KEY}`];
  const meta = KNOWN[dep.chainId] || { name: dep.network, family: 'other', native: dep.nativeSymbol || 'ETH', explorer: '' };
  const local = !!meta.local;
  // NQ_RPC_URL (no suffix) is still honoured for the single-deployment setup
  const rpcUrl = env('NQ_RPC_URL') || (!process.env.NQ_DEPLOYMENTS && process.env.NQ_RPC_URL) || dep.rpcUrl;
  const publicRpc = env('NQ_PUBLIC_RPC_URL') || rpcUrl;
  const explorer = env('NQ_EXPLORER_URL') || meta.explorer;
  const native = dep.nativeSymbol || meta.native;

  const provider = new rpc.QueuedProvider(rpcUrl, dep.chainId);
  const vault = new ethers.Contract(dep.vault, VAULT_ABI, provider);
  const token = new ethers.Contract(dep.token, ERC20_ABI, provider);
  const opKey = env('NQ_OPERATOR_KEY') || process.env.NQ_OPERATOR_KEY;
  const operator = opKey ? new ethers.NonceManager(new ethers.Wallet(opKey, provider)) : null;
  const domain = { name: 'Netquill', version: '1', chainId: dep.chainId, verifyingContract: dep.vault };
  const D = dep.tokenDecimals;
  const toUnits = (n) => ethers.parseUnits(String(n), D);
  const fromUnits = (b) => Number(ethers.formatUnits(b, D));
  const caip = `eip155:${dep.chainId}`;

  const db = () => ctx.getDb();
  /* per-network voucher book; wallet links are shared across networks */
  function st() {
    const d = db();
    d.onchainNets = d.onchainNets || {};
    d.onchainNets[dep.chainId] = d.onchainNets[dep.chainId] || { vouchers: {}, log: [], settlements: [] };
    return d.onchainNets[dep.chainId];
  }
  const links = () => ctx.links();

  const partySigners = new Map();
  function partyWallet(pid) {
    const p = db().parties[pid];
    if (!p.evm) { const w = ethers.Wallet.createRandom(); p.evm = { address: w.address, privateKey: w.privateKey }; ctx.save(); }
    if (!partySigners.has(pid)) {
      const w = new ethers.Wallet(p.evm.privateKey, provider);
      const nm = new ethers.NonceManager(w);
      nm.address = w.address;
      nm.signTypedData = (d, t, v) => w.signTypedData(d, t, v);
      partySigners.set(pid, nm);
    }
    return partySigners.get(pid);
  }
  const partyByAddress = (addr) => Object.values(db().parties).find(p => p.evm && p.evm.address.toLowerCase() === addr.toLowerCase());
  const userByAddress = (addr) => { const L = links(); const uid = Object.keys(L).find(k => L[k].toLowerCase() === addr.toLowerCase()); return uid ? db().users[uid] : null; };
  const nameOf = (addr) => { const sw = ctx.serviceWallet && ctx.serviceWallet(); if (sw && sw.toLowerCase() === addr.toLowerCase()) return 'Netquill APIs'; const p = partyByAddress(addr); if (p) return p.name; const u = userByAddress(addr); const un = u && (dep.mockToken ? u.name : u.seller.name); /* a person's name is not shown to others */ if (un) return un; return addr.slice(0, 6) + '…' + addr.slice(-4); };
  const txUrl = (h) => explorer ? `${explorer}/tx/${h}` : null;
  function recipientFor(svc) {
    if (svc.wallet) return dep.mockToken ? null : svc.wallet;
    // Demo services only take test tokens. With real money, only real sellers (linked wallets) get paid.
    if (db().parties[svc.recipient]) return dep.mockToken ? partyWallet(svc.recipient).address : null;
    return links()[svc.recipient] || null;
  }

  /* per-payer lock so two concurrent requests can't both spend the same credit */
  const locks = new Map(), waitingPayers = new Map();
  async function withLock(k, fn) {
    const prev = locks.get(k) || Promise.resolve();
    let release; const p = new Promise(r => (release = r));
    locks.set(k, prev.then(() => p));
    await prev;
    try { return await fn(); } finally { release(); if (locks.get(k) === p) locks.delete(k); }
  }
  const latest = (payer, recipient) => (st().vouchers[payer.toLowerCase()] || {})[recipient.toLowerCase()] || null;

  const { multi, balanceCall, hasMulticall } = rpc.reader(provider);
  /* Everything about an account in one RPC call. agent is optional. */
  async function accountState(addr, agent) {
    const a = ethers.getAddress(addr);
    const book = Object.entries(st().vouchers[a.toLowerCase()] || {});
    const mc = await hasMulticall();
    const calls = [[vault, 'collateral', [a]], [vault, 'pendingWithdrawal', [a]], [token, 'balanceOf', [a]], [vault, 'totalCollateral', []], [vault, 'maxPerAccount', []], [vault, 'maxTotal', []],
      ...book.map(([r]) => [vault, 'settled', [a, ethers.getAddress(r)]]), ...(agent ? [[vault, 'isActiveSigner', [a, agent]]] : []), ...(mc ? [balanceCall(a)] : [])];
    const v = await multi(calls);
    const gas = mc ? v[v.length - 1] : await provider.getBalance(a);
    let outstanding = 0n;
    book.forEach(([, x], k) => { const c = BigInt(x.cumulative), done = v[6 + k]; if (c > done) outstanding += c - done; });
    const [col, pw, bal, total, maxA, maxT] = v;
    const avail = col - pw[0] - outstanding;
    return { address: a, collateral: col, pending: { amount: pw[0], readyAt: Number(pw[1]) }, tokenBalance: bal, gas, outstanding, available: avail > 0n ? avail : 0n,
      agentActive: agent ? v[6 + book.length] : null, limits: { totalCollateral: fromUnits(total), maxPerAccount: fromUnits(maxA), maxTotal: fromUnits(maxT) } };
  }
  const fmtState = (s) => ({ address: s.address, collateral: fromUnits(s.collateral), pending: { amount: fromUnits(s.pending.amount), readyAt: s.pending.readyAt }, tokenBalance: fromUnits(s.tokenBalance), gas: Number(ethers.formatEther(s.gas)), native, outstanding: fromUnits(s.outstanding), available: fromUnits(s.available), agentActive: s.agentActive, limits: s.limits });

  async function acceptVoucher({ voucher, signature, name, svc, produce }) {
    const recipient = recipientFor(svc);
    if (!recipient) return { code: 402, error: 'This seller has not linked a wallet yet' };
    let v;
    try { v = { payer: ethers.getAddress(voucher.payer), recipient: ethers.getAddress(voucher.recipient), cumulativeAmount: BigInt(voucher.cumulativeAmount) }; }
    catch { return { code: 400, error: 'Malformed voucher' }; }
    if (v.recipient !== recipient) return { code: 402, error: 'Voucher is for a different recipient' };
    if (v.payer === v.recipient) return { code: 402, error: 'Cannot pay yourself' };
    let signer;
    try { signer = ethers.verifyTypedData(domain, TYPES, v, signature); } catch { return { code: 401, error: 'Invalid signature' }; }
    const [active, revokedAt, settled0] = await multi([[vault, 'isActiveSigner', [v.payer, signer]], [vault, 'signerRevokedAt', [signer]], [vault, 'settled', [v.payer, v.recipient]]]);
    if (!active) return { code: 401, error: `Signer is not authorised for this payer on ${meta.name}` };
    // A revoked key keeps old vouchers claimable on-chain, but must not create new debt.
    if (signer !== v.payer && revokedAt !== 0n) return { code: 401, error: 'This signing key has been revoked' };
    const price = toUnits(svc.price);
    if ((waitingPayers.get(v.payer) || 0) >= 5) return { code: 429, error: 'Too many payments at once. Wait for the previous ones.' };
    waitingPayers.set(v.payer, (waitingPayers.get(v.payer) || 0) + 1);
    return withLock(v.payer, async () => {
      const prev = latest(v.payer, v.recipient);
      const settledNow = settled0; // only grows, and a newer voucher is always above it
      const base = prev && BigInt(prev.cumulative) > settledNow ? BigInt(prev.cumulative) : settledNow;
      const inc = v.cumulativeAmount - base;
      if (inc < price) return { code: 409, error: `Cumulative amount must be at least ${ethers.formatUnits(base + price, D)} (stale voucher?)`, expected: (base + price).toString() };
      const s = await accountState(v.payer);
      if (inc > s.available) return { code: 402, error: `Not enough available collateral on ${meta.name} (${ethers.formatUnits(s.available, D)} ${dep.tokenSymbol})` };
      // The payment is valid: get what is being paid for. If that fails, nothing is charged.
      let data;
      if (produce) {
        try { data = await produce(); } catch (e) { return { code: e.status || 502, error: e.message }; }
        // that can take seconds; a withdrawal may have started meanwhile
        const s2 = await accountState(v.payer);
        if (inc > s2.available) return { code: 402, error: 'Not enough available collateral' };
      }
      const hash = ethers.TypedDataEncoder.hash(domain, TYPES, v);
      const cert = crypto.createHmac('sha256', db().secret).update(hash + signature).digest('hex');
      const book = st().vouchers;
      book[v.payer.toLowerCase()] = book[v.payer.toLowerCase()] || {};
      book[v.payer.toLowerCase()][v.recipient.toLowerCase()] = { cumulative: v.cumulativeAmount.toString(), signature, signer, updatedAt: Date.now() };
      const rec = { id: ctx.id('ev'), network: key, payer: v.payer, recipient: v.recipient, amount: fromUnits(inc), cumulative: v.cumulativeAmount.toString(), resource: '/x402/' + name, signer, certificate: cert, createdAt: Date.now() };
      st().log.push(rec); if (st().log.length > 2000) st().log.shift();
      ctx.save();
      return { code: 200, rec, data };
    }).finally(() => { const c = waitingPayers.get(v.payer) - 1; if (c > 0) waitingPayers.set(v.payer, c); else waitingPayers.delete(v.payer); });
  }

  function requirementsExtra(name, svc) {
    const recipient = recipientFor(svc);
    if (!recipient) return [];
    return [{ scheme: 'netquill-evm', network: caip, asset: dep.token, amount: toUnits(svc.price).toString(), payTo: recipient, resource: '/x402/' + name,
      description: svc.desc, maxTimeoutSeconds: 120,
      extra: { vault: dep.vault, decimals: D, symbol: dep.tokenSymbol, name: 'Netquill', version: '1', networkName: meta.name, stateUrl: `/api/chain/state?net=${encodeURIComponent(key)}` } }];
  }

  const asV = (payer, recipient, x) => ({ payer: ethers.getAddress(payer), recipient: ethers.getAddress(recipient), cumulativeAmount: BigInt(x.cumulative) });
  const owedOn = async (payer, recipient, x) => { if (!x) return 0n; const s = await vault.settled(ethers.getAddress(payer), ethers.getAddress(recipient)); return BigInt(x.cumulative) > s ? BigInt(x.cumulative) - s : 0n; };
  function counterparties(a) {
    const book = st().vouchers, cps = new Set(Object.keys(book[a] || {}));
    for (const [payer, rs] of Object.entries(book)) if (rs[a]) cps.add(payer);
    return cps;
  }

  // The operator pays gas, so it only settles net amounts worth paying gas for. Anyone can still
  // settle any amount from their own wallet. Protective settlement uses a much lower floor.
  const MIN_SETTLE = dep.mockToken ? 0n : toUnits(process.env.NQ_MIN_SETTLE || '0.5');
  const MIN_PROTECT = dep.mockToken ? 0n : toUnits(process.env.NQ_MIN_PROTECT || '0.01');
  const settleFor = (addr, { protect = false } = {}) => withLock('operator', () => settleAll(addr, protect ? MIN_PROTECT : MIN_SETTLE));
  async function settleAll(addr, min) {
    if (!operator) throw Object.assign(new Error(`No operator key configured for ${meta.name}. Submit the claim from your wallet instead.`), { status: 400 });
    const a = ethers.getAddress(addr).toLowerCase(), book = st().vouchers, results = [], errors = [];
    results.skipped = 0;
    const vw = vault.connect(operator);
    for (const cp of counterparties(a)) {
      try {
        const out = (book[a] || {})[cp], inn = (book[cp] || {})[a];
        const [o1, o2] = await Promise.all([owedOn(a, cp, out), owedOn(cp, a, inn)]);
        if (o1 === 0n && o2 === 0n) continue;
        const net = o1 > o2 ? o1 - o2 : o2 - o1;
        // Protecting a seller looks at what this payer owes; a normal settlement looks at the net amount.
        if ((min === MIN_PROTECT ? (o1 > net ? o1 : net) : net) < min) { results.skipped++; continue; }
        const pair = o1 > 0n && o2 > 0n;
        const call = pair ? ['settlePair', [asV(a, cp, out), out.signature, asV(cp, a, inn), inn.signature]]
          : o1 > 0n ? ['claim', [asV(a, cp, out), out.signature]] : ['claim', [asV(cp, a, inn), inn.signature]];
        // Nothing can be paid while the debtor has no collateral; a later deposit makes it claimable.
        if (!pair && (await vault.collateral(ethers.getAddress(o1 > 0n ? a : cp))) === 0n) continue;
        await vw[call[0]].staticCall(...call[1]); // fails here, before a nonce is used
        const r = await (await vw[call[0]](...call[1])).wait();
        const row = { network: key, counterparty: nameOf(cp), address: ethers.getAddress(cp), youOwed: fromUnits(o1), owedToYou: fromUnits(o2), net: fromUnits(o2 - o1), txHash: r.hash, block: r.blockNumber, url: txUrl(r.hash), at: Date.now(), for: a };
        st().settlements.push(row); results.push(row);
      } catch (e) {
        operator.reset(); // never leave a nonce gap behind a failed send
        errors.push(`${cp}: ${e.shortMessage || e.message}`);
      }
    }
    ctx.save();
    if (errors.length) throw Object.assign(new Error(`${results.length} settled, ${errors.length} failed (${errors[0]})`), { status: 502 });
    return results;
  }

  async function positions(me) {
    const a = me.toLowerCase(), book = st().vouchers, rows = [], cps = [...counterparties(a)], A = ethers.getAddress(a);
    const done = await multi(cps.flatMap(cp => [[vault, 'settled', [A, ethers.getAddress(cp)]], [vault, 'settled', [ethers.getAddress(cp), A]]]));
    for (const [n, cp] of cps.entries()) {
      const out = (book[a] || {})[cp], inn = (book[cp] || {})[a];
      const C = ethers.getAddress(cp);
      const o1 = out && BigInt(out.cumulative) > done[2 * n] ? BigInt(out.cumulative) - done[2 * n] : 0n, o2 = inn && BigInt(inn.cumulative) > done[2 * n + 1] ? BigInt(inn.cumulative) - done[2 * n + 1] : 0n;
      rows.push({ counterparty: nameOf(C), address: C, youOwe: fromUnits(o1), owedToYou: fromUnits(o2), net: fromUnits(o2 - o1),
        outVoucher: out ? { payer: me, recipient: C, cumulativeAmount: out.cumulative, signature: out.signature } : null,
        inVoucher: inn ? { payer: C, recipient: me, cumulativeAmount: inn.cumulative, signature: inn.signature } : null });
    }
    const log = st().log.filter(r => r.payer.toLowerCase() === a || r.recipient.toLowerCase() === a).slice(-100).reverse()
      .map(r => ({ ...r, direction: r.payer.toLowerCase() === a ? 'out' : 'in', counterparty: nameOf(r.payer.toLowerCase() === a ? r.recipient : r.payer) }));
    return { rows, log, settlements: st().settlements.filter(s => s.for === a).slice(-50).reverse() };
  }

  async function devFund(addr, amount = 1000) {
    if (!dep.mockToken || !operator) throw Object.assign(new Error('Funding is only available with a test token and an operator key.'), { status: 400 });
    const a = ethers.getAddress(addr);
    if (local) await provider.send('hardhat_setBalance', [a, '0x' + (10n ** 18n).toString(16)]);
    const tx = await token.connect(operator).mint(a, toUnits(amount));
    await tx.wait();
    return { minted: amount, txHash: tx.hash };
  }

  async function simulateIncoming(uid, count) {
    if (!dep.mockToken || !operator) throw Object.assign(new Error('Simulation needs a test token and an operator key.'), { status: 400 });
    const me = links()[uid];
    if (!me) throw Object.assign(new Error('Link your wallet first.'), { status: 400 });
    const u = db().users[uid], price = toUnits(u.seller.price), pids = Object.keys(db().parties);
    let ok = 0;
    for (let i = 0; i < count; i++) {
      const pid = pids[i % pids.length], w = partyWallet(pid);
      if ((await vault.collateral(w.address)) < toUnits(50)) {
        await devFund(w.address, 200);
        await (await token.connect(w).approve(dep.vault, ethers.MaxUint256)).wait();
        await (await vault.connect(w).depositFor(w.address, toUnits(200))).wait();
      }
      const prev = latest(w.address, me), settledNow = await vault.settled(w.address, me);
      const base = prev && BigInt(prev.cumulative) > settledNow ? BigInt(prev.cumulative) : settledNow;
      const v = { payer: w.address, recipient: ethers.getAddress(me), cumulativeAmount: base + price };
      const signature = await w.signTypedData(domain, TYPES, v);
      const r = await acceptVoucher({ voucher: { ...v, cumulativeAmount: v.cumulativeAmount.toString() }, signature, name: 'u-' + uid, svc: { recipient: uid, price: u.seller.price, desc: 'Your endpoint' } });
      if (r.code === 200) ok++;
    }
    return ok;
  }

  /*
   * Seller protection: when a payer requests a withdrawal or revokes a signer, settle what it owes
   * right away, well before the withdrawal delay ends. Needs an operator key.
   */
  let watching = false;
  async function watchOnce() {
    if (!operator || watching) return;
    watching = true;
    try {
      const s = st();
      const latestBlock = await provider.getBlockNumber();
      let from = (s.lastScanned ?? (dep.deployBlock - 1)) + 1;
      while (from <= latestBlock) {
        const to = Math.min(latestBlock, from + 4999);
        const logs = await provider.getLogs({ address: dep.vault, fromBlock: from, toBlock: to, topics: [[ethers.id('WithdrawalRequested(address,uint256,uint64)'), ethers.id('SignerRevoked(address,address,uint64)')]] });
        const evs = logs.map(l => ({ args: { account: ethers.getAddress('0x' + l.topics[1].slice(26)) } }));
        s.protect = s.protect || {};
        for (const e of evs) s.protect[e.args.account.toLowerCase()] = true; // remembered until it succeeds
        s.lastScanned = to; s.lastScanAt = Date.now(); ctx.save();
        from = to + 1;
      }
      for (const p of Object.keys(s.protect || {})) {
        try {
          const r = await settleFor(p, { protect: true });
          delete s.protect[p];
          if (r.length) console.log(`[chain] ${meta.name}: ${p} started a withdrawal or revoked a key; settled ${r.length} position(s) for sellers`);
        } catch (e) { console.error(`[chain] ${meta.name}: protective settlement for ${p} will be retried: ${e.shortMessage || e.message}`); }
      }
      ctx.save();
    } catch (e) { console.error(`[chain] ${meta.name}: watcher error: ${e.shortMessage || e.message}`); }
    finally { watching = false; }
  }
  if (operator) { setTimeout(watchOnce, 3000); setInterval(watchOnce, Number(process.env.NQ_WATCH_INTERVAL_MS || 30000)).unref(); }

  /* Real checks for the status page, cached for 20 seconds. */
  let healthCache = null;
  async function health() {
    if (healthCache && Date.now() - healthCache.at < 20_000) return healthCache.v;
    const v = { network: false, operator: null, watcher: null };
    try {
      v.block = await provider.getBlockNumber(); v.network = true;
      if (operator) {
        v.operator = (await provider.getBalance(await operator.getAddress())) >= ethers.parseEther('0.002');
        v.watcher = Date.now() - (st().lastScanAt || 0) < 4 * Number(process.env.NQ_WATCH_INTERVAL_MS || 30000) + 30_000 && !Object.keys(st().protect || {}).length;
      }
    } catch {}
    healthCache = { at: Date.now(), v };
    return v;
  }

  async function rpcProxy(body) {
    const r = await fetch(rpcUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, json: await r.json() };
  }

  function publicConfig() {
    return { key, chainId: dep.chainId, chainIdHex: '0x' + dep.chainId.toString(16), caip, network: meta.name, family: meta.family, native, local,
      rpcUrl: local ? null : publicRpc, explorer, vault: dep.vault, token: dep.token, tokenSymbol: dep.tokenSymbol, tokenDecimals: D,
      mockToken: !!dep.mockToken, operator: !!operator, withdrawalDelay: dep.withdrawalDelay, feeBps: dep.feeBps, minSettle: fromUnits(MIN_SETTLE) };
  }

  console.log(`[chain] ${meta.name} (chain ${dep.chainId}) vault ${dep.vault} token ${dep.tokenSymbol}${operator ? ' · operator on' : ''}`);
  return { key, chainId: dep.chainId, caip, local, meta, watchOnce, health, acceptVoucher, requirementsExtra, publicConfig, accountState, fmtState, settleFor, positions, devFund, simulateIncoming, rpcProxy, vault };
}

/* ---------------------------------------------------------------- all networks + routes */
function createChains(ctx) {
  const files = (process.env.NQ_DEPLOYMENTS || process.env.NQ_DEPLOYMENT || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!files.length) return null;
  const links = () => { const d = ctx.getDb(); d.onchainLinks = d.onchainLinks || (d.onchain && d.onchain.links) || {}; return d.onchainLinks; };
  const nonces = () => { const d = ctx.getDb(); d.onchainNonces = d.onchainNonces || {}; return d.onchainNonces; };
  const nets = [];
  for (const f of files) {
    try { nets.push(createInstance({ ...ctx, links }, f)); }
    catch (e) { console.error(`[chain] could not load ${f}: ${e.message}`); }
  }
  if (!nets.length) return null;
  const pick = (k) => nets.find(n => n.key === k) || nets[0];
  const byCaip = (c) => nets.find(n => n.caip === c);
  const { route, send, fail } = ctx;
  const settleAt = new Map();
  const netOf = (url, body) => pick((body && body.net) || url.searchParams.get('net'));
  const guard = (fn) => async (req, res, x) => { try { await fn(req, res, x); } catch (e) { const busy = /rate limit|coalesce/i.test((e.message || '') + JSON.stringify(e.info || '')); fail(res, busy ? 503 : e.status || 500, busy ? 'The Elysium network is busy. Try again in a moment.' : e.shortMessage || e.message); } };

  route('GET', '/api/chain/config', false, async (req, res, { u }) =>
    send(res, 200, { enabled: true, demo: process.env.NQ_DEMO !== 'off', networks: nets.map(n => n.publicConfig()), linked: u ? links()[u.id] || null : null }));

  route('GET', '/api/chain/state', false, guard(async (req, res, { url }) => {
    const n = netOf(url);
    let payer, recipient;
    try { payer = ethers.getAddress(url.searchParams.get('payer')); recipient = ethers.getAddress(url.searchParams.get('recipient')); }
    catch { return fail(res, 400, 'Pass valid payer and recipient addresses'); }
    const s = await n.vault.settled(payer, recipient);
    const d = ctx.getDb(), book = ((d.onchainNets || {})[n.chainId] || { vouchers: {} }).vouchers;
    const prev = (book[payer.toLowerCase()] || {})[recipient.toLowerCase()];
    const base = prev && BigInt(prev.cumulative) > s ? BigInt(prev.cumulative) : s;
    send(res, 200, { network: n.key, payer, recipient, cumulative: base.toString(), settled: s.toString() });
  }));

  route('GET', '/api/chain/account', false, guard(async (req, res, { url }) => {
    const n = netOf(url);
    try { ethers.getAddress(url.searchParams.get('address')); } catch { return fail(res, 400, 'Invalid address'); }
    let agent = null; const ag = url.searchParams.get('agent');
    if (ag) { try { agent = ethers.getAddress(ag); } catch { return fail(res, 400, 'Invalid agent address'); } }
    send(res, 200, { network: n.key, ...n.fmtState(await n.accountState(url.searchParams.get('address'), agent)) });
  }));

  route('GET', '/api/chain/link-message', true, async (req, res, { u, url }) => {
    let addr; try { addr = ethers.getAddress(url.searchParams.get('address')); } catch { return fail(res, 400, 'Invalid address'); }
    const nonce = crypto.randomBytes(8).toString('hex');
    nonces()[u.id] = { nonce, addr, exp: Date.now() + 10 * 60_000 }; ctx.save();
    send(res, 200, { message: `Link wallet ${addr} to Netquill account ${u.id}.\nNonce: ${nonce}` });
  });
  route('POST', '/api/chain/link', true, async (req, res, { u, body }) => {
    const n = nonces()[u.id];
    if (!n || n.exp < Date.now()) return fail(res, 400, 'Link request expired. Try again.');
    let who; try { who = ethers.verifyMessage(`Link wallet ${n.addr} to Netquill account ${u.id}.\nNonce: ${n.nonce}`, body.signature); } catch { return fail(res, 400, 'Invalid signature'); }
    if (who !== n.addr) return fail(res, 401, 'Signature does not match the wallet');
    if (Object.entries(links()).some(([k, a]) => k !== u.id && a === who)) return fail(res, 409, 'This wallet is linked to another account');
    // Changing where a seller gets paid needs the password, not just an open session.
    if (links()[u.id] && links()[u.id] !== who && !ctx.checkPassword(req, u, body.password)) return fail(res, 403, 'Enter your account password to change the linked wallet.');
    links()[u.id] = who; delete nonces()[u.id]; ctx.save();
    send(res, 200, { linked: who });
  });

  route('GET', '/api/chain/positions', true, guard(async (req, res, { u, url }) => {
    const n = netOf(url), me = links()[u.id];
    if (!me) return send(res, 200, { network: n.key, linked: null, rows: [], log: [], settlements: [] });
    send(res, 200, { network: n.key, linked: me, ...(await n.positions(me)) });
  }));
  route('POST', '/api/chain/settle', true, guard(async (req, res, { u, url, body }) => {
    const me = links()[u.id];
    if (!me) return fail(res, 400, 'Link your wallet first.');
    // The operator pays gas, so a user cannot trigger this endlessly.
    const last = settleAt.get(u.id) || 0;
    if (Date.now() - last < 60_000) return fail(res, 429, 'You can settle once a minute.');
    settleAt.set(u.id, Date.now());
    const n = netOf(url, body), done = await n.settleFor(me);
    send(res, 200, { settlements: done, skipped: done.skipped, minimum: n.publicConfig().minSettle });
  }));
  route('POST', '/api/chain/dev/fund', true, guard(async (req, res, { url, body }) => send(res, 200, await netOf(url, body).devFund(body.address, 1000))));
  route('POST', '/api/chain/simulate', true, guard(async (req, res, { u, url, body }) =>
    send(res, 200, { accepted: await netOf(url, body).simulateIncoming(u.id, Math.min(30, Math.max(1, Number(body.count) || 10))) })));

  // JSON-RPC pass-through for the browser, only for local nodes (wallets use their own RPC elsewhere)
  route('POST', '/api/chain/rpc', false, guard(async (req, res, { url, body }) => {
    const n = netOf(url, null);
    if (!n.local) return fail(res, 403, 'RPC pass-through is only available for local nodes');
    if (!body || !/^(eth_|net_version|web3_clientVersion)/.test(body.method || '')) return fail(res, 400, 'Method not allowed');
    const r = await n.rpcProxy(body);
    send(res, r.status, r.json);
  }));

  return {
    enabled: true, nets,
    unlink: (uid) => { delete links()[uid]; delete nonces()[uid]; },
    hasOpenPositions: async (uid) => { const me = links()[uid]; if (!me) return false; for (const n of nets) if ((await n.positions(me)).rows.some(r => r.youOwe > 0 || r.owedToYou > 0)) return true; return false; },
    requirementsExtra: (name, svc) => nets.flatMap(n => n.requirementsExtra(name, svc)),
    acceptVoucher: (args) => {
      const n = args.network ? byCaip(args.network) : nets[0];
      if (!n) return { code: 400, error: `This server does not support network ${args.network}` };
      return n.acceptVoucher(args).then(r => ({ ...r, net: n }));
    },
    tokenSymbol: (caip) => (byCaip(caip) || nets[0]).publicConfig().tokenSymbol
  };
}

module.exports = { createChains };
