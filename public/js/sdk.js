/*
 * Netquill SDK. One file, for browsers and Node 18+.
 *
 *   Browser:  <script src="https://usenetquill.com/js/sdk.js"></script>   ->  window.Netquill
 *   Node:     save this file as netquill.cjs                              ->  require('./netquill.cjs')
 *
 *   const client = new Netquill.EvmClient({ payer, agent, network: 'eip155:99901', server: 'https://usenetquill.com', maxPrice: '0.01' });
 *   const res = await client.fetch('/x402/gas');
 *
 * Client, createKey and store belong to the local demo and are not used on the live network.
 */
globalThis.Netquill = (() => {
  const FIELDS = ['scheme', 'version', 'payer', 'keyId', 'recipient', 'amount', 'asset', 'requestId', 'resource', 'timestamp'];
  const canonical = g => JSON.stringify(FIELDS.map(k => [k, g[k]]));
  const toB64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const ALG = { name: 'ECDSA', namedCurve: 'P-256' };

  async function createKey() {
    const kp = await crypto.subtle.generateKey(ALG, true, ['sign', 'verify']);
    const publicJwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
    const privateJwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
    return { publicJwk: { kty: publicJwk.kty, crv: publicJwk.crv, x: publicJwk.x, y: publicJwk.y }, privateJwk };
  }

  async function signGuarantee(privateJwk, g) {
    const key = await crypto.subtle.importKey('jwk', privateJwk, ALG, false, ['sign']);
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(canonical(g)));
    return toB64(sig);
  }

  /* Private keys stay in this browser (localStorage), keyed by account. */
  const store = {
    all(uid) { try { return JSON.parse(localStorage.getItem('nq-keys-' + uid)) || {}; } catch { return {}; } },
    get(uid, keyId) { return this.all(uid)[keyId] || null; },
    put(uid, keyId, jwk) { const a = this.all(uid); a[keyId] = jwk; localStorage.setItem('nq-keys-' + uid, JSON.stringify(a)); },
    remove(uid, keyId) { const a = this.all(uid); delete a[keyId]; localStorage.setItem('nq-keys-' + uid, JSON.stringify(a)); }
  };

  class Client {
    constructor({ payer, keyId, privateJwk, onEvent }) {
      Object.assign(this, { payer, keyId, privateJwk, onEvent: onEvent || (() => {}) });
    }
    async fetch(url, init = {}) {
      const t0 = performance.now();
      const ms = () => Math.round(performance.now() - t0) + 'ms';
      this.onEvent({ type: 'request', text: `GET ${url}` });
      const first = await fetch(url, init);
      if (first.status !== 402) { this.onEvent({ type: 'response', status: first.status, text: `${first.status} (no payment needed)` }); return first; }

      const req = await first.json();
      const accept = (req.accepts || []).find(a => a.scheme === 'netquill-credit');
      if (!accept) throw new Error('Server does not accept the netquill-credit scheme');
      this.onEvent({ type: '402', text: `402 Payment Required · ${accept.amount} ${accept.asset} to ${accept.payTo}` });

      const guarantee = {
        scheme: 'netquill-credit', version: 1, payer: this.payer, keyId: this.keyId,
        recipient: accept.payTo, amount: accept.amount, asset: accept.asset,
        requestId: crypto.randomUUID(), resource: accept.resource, timestamp: Date.now()
      };
      const signature = await signGuarantee(this.privateJwk, guarantee);
      this.onEvent({ type: 'signed', text: `Signed guarantee ${guarantee.requestId.slice(0, 8)}… (ECDSA P-256) · ${signature.slice(0, 18)}…` });

      const headers = new Headers(init.headers || {});
      headers.set('X-PAYMENT', btoa(JSON.stringify({ guarantee, signature, keyId: this.keyId })));
      const second = await fetch(url, { ...init, headers });
      const receiptHeader = second.headers.get('X-PAYMENT-RESPONSE');
      let receipt = null;
      try { receipt = receiptHeader ? JSON.parse(atob(receiptHeader)) : null; } catch {}
      if (second.ok) this.onEvent({ type: 'ok', text: `200 OK in ${ms()} · certificate ${receipt ? receipt.certificate.slice(0, 16) + '…' : 'n/a'}`, receipt });
      else {
        let err = ''; try { err = (await second.clone().json()).error; } catch {}
        this.onEvent({ type: 'error', text: `${second.status} ${err || 'Payment rejected'}` });
      }
      second.receipt = receipt;
      return second;
    }
  }

  /*
   * On-chain client (NetquillVault). Pays with EIP-712 cumulative vouchers signed by an agent key
   * (an ethers v6 Wallet) that the payer authorised on-chain. Works in browsers and in Node 18+.
   *
   *   server    the Netquill server. Default: this page's origin, or https://usenetquill.com in Node.
   *             Only URLs on this server are paid, because it also reports the running total.
   *   maxPrice  the most you pay for one request, in USDC. Default 0.05. A higher price throws, nothing is signed.
   */
  const VOUCHER_TYPES = { Voucher: [{ name: 'payer', type: 'address' }, { name: 'recipient', type: 'address' }, { name: 'cumulativeAmount', type: 'uint256' }] };
  const show = (units, d) => { const s = BigInt(units).toString().padStart(d + 1, '0'); return (s.slice(0, -d) + '.' + s.slice(-d)).replace(/\.?0+$/, ''); };
  const toUnits = (n, d) => { const m = /^(\d+)(?:\.(\d+))?$/.exec(typeof n === 'number' ? n.toFixed(d) : String(n)); if (!m || (m[2] || '').length > d) throw new Error('maxPrice must be a number with at most ' + d + ' decimals'); return BigInt(m[1] + (m[2] || '').padEnd(d, '0')); };
  class EvmClient {
    constructor({ payer, agent, network, server, maxPrice = '0.05', onEvent }) {
      Object.assign(this, { payer, agent, network, maxPrice, server: new URL(server || (globalThis.location && globalThis.location.origin) || 'https://usenetquill.com').origin, onEvent: onEvent || (() => {}) });
    }
    async fetch(url, init = {}) {
      const t0 = Date.now(), target = new URL(url, this.server);
      if (target.origin !== this.server) throw new Error(`This client only pays ${this.server}`);
      this.onEvent({ type: 'request', text: `GET ${target.pathname}${target.search}` });
      for (let attempt = 0; ; attempt++) {
        const first = await fetch(target, init);
        if (first.status !== 402) return first;
        const req = await first.json();
        const accept = (req.accepts || []).find(a => a.scheme === 'netquill-evm' && (!this.network || a.network === this.network));
        if (!accept) throw new Error(this.network ? `This API does not accept vouchers on ${this.network}` : 'This API does not accept on-chain vouchers');
        const d = accept.extra.decimals, price = BigInt(accept.amount);
        if (price > toUnits(this.maxPrice, d)) throw new Error(`The price is ${show(price, d)} ${accept.extra.symbol}, above your limit of ${this.maxPrice}. Nothing was signed.`);
        this.onEvent({ type: '402', text: `402 Payment Required · ${show(price, d)} ${accept.extra.symbol} on ${accept.extra.networkName || accept.network} to ${accept.payTo.slice(0, 8)}…` });
        const stateUrl = new URL(accept.extra.stateUrl, this.server);
        if (stateUrl.origin !== this.server) throw new Error('Unexpected state address');
        stateUrl.searchParams.set('payer', this.payer); stateUrl.searchParams.set('recipient', accept.payTo);
        const sr = await fetch(stateUrl), state = await sr.json();
        if (!sr.ok) throw new Error(state.error || 'Could not read the running total');
        const voucher = { payer: this.payer, recipient: accept.payTo, cumulativeAmount: (BigInt(state.cumulative) + price).toString() };
        const domain = { name: accept.extra.name, version: accept.extra.version, chainId: Number(accept.network.split(':')[1]), verifyingContract: accept.extra.vault };
        const signature = await this.agent.signTypedData(domain, VOUCHER_TYPES, voucher);
        this.onEvent({ type: 'signed', text: `Signed EIP-712 voucher · cumulative ${show(voucher.cumulativeAmount, d)} · ${signature.slice(0, 14)}…` });
        const headers = new Headers(init.headers || {});
        headers.set('X-PAYMENT', btoa(JSON.stringify({ scheme: 'netquill-evm', network: accept.network, voucher, signature })));
        let res;
        // The voucher has been sent: without an answer we cannot know whether it was recorded.
        try { res = await fetch(target, { ...init, headers }); } catch (e) { throw Object.assign(new Error('The connection was lost after the voucher was sent. Check your positions before paying again.'), { unconfirmed: true, cause: e }); }
        if (res.status === 409 && attempt < 2) continue; // another request was recorded first: read the total again
        if (res.ok) this.onEvent({ type: 'ok', text: `200 OK in ${Date.now() - t0}ms · voucher accepted, nothing sent on-chain` });
        else { let e = ''; try { e = (await res.clone().json()).error; } catch {} this.onEvent({ type: 'error', text: `${res.status} ${e}` }); }
        return res;
      }
    }
  }

  return { createKey, signGuarantee, canonical, store, Client, EvmClient, VOUCHER_TYPES };
})();
if (typeof module === 'object' && module.exports) module.exports = globalThis.Netquill;
