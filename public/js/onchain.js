/* Dashboard panel for on-chain mode (NetquillVault). */
window.NQOnchain = (() => {
  const { $, $$, api, toast, esc, fmt } = window.NQ;
  const E = () => window.ethers;
  const VAULT_ABI = [
    'function collateral(address) view returns (uint256)',
    'function isActiveSigner(address,address) view returns (bool)',
    'function deposit(uint256)',
    'function requestWithdrawal(uint256)',
    'function cancelWithdrawal()',
    'function finalizeWithdrawal()',
    'function authorizeSigner(address)',
    'function revokeSigner(address)',
    'error DepositCapExceeded(uint256 allowed)',
    'error InvalidSignature()',
    'error NothingOwed()',
    'error AmountTooLarge()',
    'error WithdrawalNotReady(uint64 readyAt)',
    'error EnforcedPause()',
    'error SignerTaken()',
    'error NotYourSigner()',
    'error NoPendingWithdrawal()',
    'error NotPair()',
    'function claim((address payer,address recipient,uint256 cumulativeAmount) v, bytes signature) returns (uint256)',
    'function settlePair((address payer,address recipient,uint256 cumulativeAmount) ab, bytes sigAB, (address payer,address recipient,uint256 cumulativeAmount) ba, bytes sigBA) returns (uint256)'
  ];
  const ERC20_ABI = ['function allowance(address,address) view returns (uint256)', 'function approve(address,uint256) returns (bool)'];

  let logHtml = '', resultHtml = '', pick = {}; // survive re-renders
  let all = null, cfg = null, signer = null, address = null, mode = null, timer = null;
  let seq = 0, shown = false, hooked = false, tried = false; // seq cancels renders that are no longer wanted
  const short = a => a ? a.slice(0, 6) + '…' + a.slice(-4) : '';
  const link = (kind, v) => cfg.explorer ? `<a href="${cfg.explorer}/${kind}/${v}" target="_blank" rel="noopener" class="mono" style="text-decoration:underline">${short(v)}</a>` : `<span class="mono">${short(v)}</span>`;
  const units = n => E().parseUnits(String(n), cfg.tokenDecimals);

  const q = (p) => p + (p.includes('?') ? '&' : '?') + 'net=' + encodeURIComponent(cfg.key);
  function select(key) {
    const n = all.networks.find(x => x.key === key) || all.networks[0];
    cfg = { ...n, linked: all.linked, enabled: true };
    try { localStorage.setItem('nq-net', cfg.key); } catch {}
  }
  async function config() {
    all = await api('/api/chain/config').catch(e => e.status === 404 ? { enabled: false } : { enabled: false, error: e.message }); // 404: not an on-chain server
    if (all.enabled) select(localStorage.getItem('nq-net'));
    return all;
  }

  /* ---------- wallets ---------- */
  async function connectInjected() {
    if (!window.ethereum) throw new Error('No browser wallet found. Install MetaMask or another EVM wallet.');
    const bp = new (E().BrowserProvider)(window.ethereum);
    await bp.send('eth_requestAccounts', []);
    await switchChain();
    await useInjected();
    remember(true);
  }
  const remember = on => { try { on ? localStorage.setItem('nq-wallet-on', '1') : localStorage.removeItem('nq-wallet-on'); } catch {} };
  async function switchChain() {
    const bp = new (E().BrowserProvider)(window.ethereum);
    try { await bp.send('wallet_switchEthereumChain', [{ chainId: cfg.chainIdHex }]); }
    catch (e) {
      if (e.code === 4902 || (e.error && e.error.code === 4902) || /Unrecognized chain/i.test(e.message)) {
        await bp.send('wallet_addEthereumChain', [{ chainId: cfg.chainIdHex, chainName: cfg.network, rpcUrls: [cfg.rpcUrl || location.origin + q('/api/chain/rpc')], nativeCurrency: { name: cfg.native, symbol: cfg.native, decimals: 18 }, blockExplorerUrls: cfg.explorer ? [cfg.explorer] : [] }]);
      } else throw e;
    }
    if (!(await onRightChain())) throw new Error(`Switch your wallet to ${cfg.network} (chain ${cfg.chainId}).`);
  }
  const onRightChain = async () => Number(await window.ethereum.request({ method: 'eth_chainId' })) === cfg.chainId;
  async function useInjected() {
    const bp = new (E().BrowserProvider)(window.ethereum);
    signer = await bp.getSigner(); address = await signer.getAddress(); mode = 'injected';
    if (hooked || !window.ethereum.on) return;
    hooked = true;
    const changed = () => { if (mode !== 'injected') return; signer = null; address = null; tried = false; if (shown) render(); };
    window.ethereum.on('accountsChanged', changed);
    window.ethereum.on('chainChanged', changed);
  }
  /* After a reload: reuse a connection the wallet already granted, without opening a popup. */
  async function reconnect() {
    if (tried || signer || !window.ethereum) return;
    tried = true;
    try {
      if (localStorage.getItem('nq-wallet-on') !== '1') return;
      const acc = await window.ethereum.request({ method: 'eth_accounts' });
      if (acc.length && await onRightChain()) await useInjected();
    } catch {}
  }
  function rpcProvider() { return new (E().JsonRpcProvider)(location.origin + q('/api/chain/rpc'), cfg.chainId, { staticNetwork: true, batchMaxCount: 1, cacheTimeout: -1 }); }
  function connectDev() {
    // Local node only: a throwaway key kept in this browser. Never used on a real network.
    let k = localStorage.getItem('nq-devwallet');
    if (!k) { k = E().Wallet.createRandom().privateKey; localStorage.setItem('nq-devwallet', k); }
    signer = new (E().Wallet)(k, rpcProvider()); address = signer.address; mode = 'dev';
  }
  function agentFor(addr) {
    const key = 'nq-evm-agent-' + addr.toLowerCase();
    let k = localStorage.getItem(key);
    if (!k) { k = E().Wallet.createRandom().privateKey; localStorage.setItem(key, k); }
    return new (E().Wallet)(k);
  }
  const vault = () => new (E().Contract)(cfg.vault, VAULT_ABI, signer);
  const token = () => new (E().Contract)(cfg.token, ERC20_ABI, signer);

  async function sendTx(label, fn) {
    if (mode === 'injected' && !(await onRightChain())) { await switchChain(); throw new Error(`Your wallet was on another network. It is on ${cfg.network} now: try again.`); }
    toast(`${label}: confirm in your wallet…`);
    const tx = await fn();
    toast(`${label}: sent ${short(tx.hash)}, waiting for confirmation…`);
    const r = await tx.wait();
    toast(`${label}: confirmed in block ${r.blockNumber}`, 'ok');
    return r;
  }
  const errMsg = e => {
    let r = e && e.revert;
    if (!r) {
      // estimateGas errors carry the raw revert data; decode it with the vault ABI
      const data = e && (e.data || (e.info && e.info.error && e.info.error.data) || (e.error && e.error.data));
      if (typeof data === 'string' && data.length >= 10) { try { r = new (E().Interface)(VAULT_ABI).parseError(data); } catch {} }
    }
    if (r && r.name === 'DepositCapExceeded') return `That is over the deposit limit. You can deposit at most ${E().formatUnits(r.args[0], cfg.tokenDecimals)} ${cfg.tokenSymbol} more.`;
    if (r && r.name === 'WithdrawalNotReady') return `Not ready yet. You can finalize it from ${new Date(Number(r.args[0]) * 1000).toLocaleString()}.`;
    const plain = { AmountTooLarge: 'That is more than your collateral in the vault.', NothingOwed: 'Nothing left to settle: it was already paid, or there is no collateral to pay it from.', SignerTaken: 'That key already belongs to another account. Use a different key.', NotYourSigner: 'That key is not authorised by this wallet.', NoPendingWithdrawal: 'There is no pending withdrawal.', InvalidSignature: 'The contract did not accept the signature.' };
    if (r && plain[r.name]) return plain[r.name];
    if (e && (e.code === 'ACTION_REJECTED' || e.code === 4001)) return 'You cancelled it in your wallet.';
    if (e && e.code === 'INSUFFICIENT_FUNDS') return `Not enough ${cfg.native} for gas.`;
    if (r && r.name === 'EnforcedPause') return 'Deposits are paused right now.';
    if (r && r.name) return r.name.replace(/([a-z])([A-Z])/g, '$1 $2');
    return (e && (e.shortMessage || (e.info && e.info.error && e.info.error.message) || e.reason || e.message)) || 'Something went wrong';
  };
  function guard(fn) {
    return async (ev) => {
      const b = ev && ev.currentTarget; if (b && b.tagName === 'BUTTON') b.disabled = true;
      try { await fn(ev); } catch (e) { toast(errMsg(e), 'error'); }
      finally { if (b && document.body.contains(b)) b.disabled = false; }
    };
  }

  /* Two clicks for anything that is hard to undo. */
  function armed(b, text) {
    if (b.dataset.armed === '1') return true;
    const was = b.textContent;
    b.dataset.armed = '1'; b.textContent = text;
    setTimeout(() => { if (b.isConnected && b.dataset.armed === '1') { b.dataset.armed = ''; b.textContent = was; } }, 6000);
    return false;
  }
  function leave() { shown = false; seq++; clearInterval(timer); }

  /* ---------- render ---------- */
  async function render() {
    const my = ++seq, panel = $('#panel');
    shown = true;
    clearInterval(timer);
    if (!all) await config();
    await reconnect();
    if (my !== seq) return;
    if (!all.enabled) { panel.innerHTML = `<p class="empty">On-chain mode is not enabled on this server.</p>`; return; }
    const picker = all.networks.length > 1 ? `<div class="seg" id="netPick" role="tablist" aria-label="Network">${all.networks.map(n => `<button data-net="${esc(n.key)}" class="${n.key === cfg.key ? 'on' : ''}" role="tab" aria-selected="${n.key === cfg.key}">${esc(n.network)}</button>`).join('')}</div>` : '';
    const head = `<div class="panel-head"><div><h1>On-chain</h1><p>${esc(cfg.network)} · chain ${cfg.chainId} · gas in ${esc(cfg.native)}. Collateral lives in the NetquillVault contract. Payments are EIP-712 vouchers, settled on-chain in one transaction per counterparty.</p></div><div class="row">${picker}</div></div>`;
    const net = `<div class="card" style="margin-bottom:16px"><div class="grid g4" style="gap:12px">
      <div><p class="kicker">Network</p><b>${esc(cfg.network)}</b></div>
      <div><p class="kicker">Vault</p>${link('address', cfg.vault)}</div>
      <div><p class="kicker">Collateral token</p><b>${esc(cfg.tokenSymbol)}</b> ${link('token', cfg.token)}${cfg.mockToken ? ' <span class="pill open">test token</span>' : ''}</div>
      <div><p class="kicker">Protocol fee</p><b>${cfg.feeBps / 100}%</b> <span class="muted">· withdraw delay ${Math.round(cfg.withdrawalDelay / 3600)}h</span></div></div>
      ${cfg.mockToken ? '' : '<div class="note-box" style="margin-top:16px">This vault holds real funds and has not been audited yet. Deposits are capped while that is the case. Only deposit what you can afford to lose.</div>'}</div>`;

    if (!signer) {
      panel.innerHTML = head + net + `<div class="card"><h3>Connect a wallet</h3><p>Use a browser wallet such as MetaMask. We will ask it to switch to ${esc(cfg.network)}.</p>
        <div class="row" style="margin-top:16px"><button class="btn btn-accent" id="cInj">Connect wallet</button>${cfg.local ? '<button class="btn btn-dark" id="cDev">Use local dev wallet</button>' : ''}</div>
        ${cfg.local ? '<p class="hint">The local dev wallet is a throwaway key stored in this browser. It only works with the local test node.</p>' : ''}</div>`;
      $('#cInj').onclick = guard(async () => { await connectInjected(); render(); });
      if ($('#cDev')) $('#cDev').onclick = guard(async () => { connectDev(); render(); });
      bindPicker();
      return;
    }

    const agent = agentFor(address);
    let s, pos;
    try { [s, pos] = await Promise.all([api(q('/api/chain/account?address=' + address + '&agent=' + agent.address)), api(q('/api/chain/positions'))]); }
    catch (e) { if (my !== seq) return; if (e.status === 401) return location.reload(); panel.innerHTML = head + net + `<div class="card"><h3>Could not load your balances</h3><p>${esc(e.message)} Your money and payments are not affected.</p><div class="row" style="margin-top:14px"><button class="btn btn-accent" id="retry">Try again</button></div></div>`; $('#retry').onclick = () => render(); return; }
    const catalog = cfg.mockToken ? [] : await api('/api/services').then(d => d.services || []).catch(() => []);
    const me = await api('/api/me').then(d => d.user).catch(() => null);
    const agentOk = s.agentActive === true;
    if (my !== seq) return;
    const linked = cfg.linked && cfg.linked.toLowerCase() === address.toLowerCase();
    const sym = esc(cfg.tokenSymbol);
    const ready = s.pending.readyAt * 1000;

    panel.innerHTML = head + net + `
      <div class="kpis">
        <div class="kpi"><small>Wallet</small><b>${fmt(s.tokenBalance, 4)}</b><span>${sym} · ${fmt(s.gas, 4)} ${esc(s.native)} for gas</span></div>
        <div class="kpi hl"><small>Collateral in vault</small><b>${fmt(s.collateral, 4)}</b><span>${sym}</span></div>
        <div class="kpi"><small>Available to spend</small><b>${fmt(s.available, 4)}</b><span>${fmt(s.outstanding, 4)} owed in unsettled vouchers</span></div>
        <div class="kpi"><small>Pending withdrawal</small><b>${fmt(s.pending.amount, 4)}</b><span id="wdLeft">${s.pending.readyAt ? '' : 'none'}</span></div>
      </div>
      <div class="split">
        <div class="card"><h3>Wallet</h3>
          <p class="mono" style="font-size:13px;color:var(--fg2)">${address} <span class="pill">${mode === 'dev' ? 'dev wallet' : 'browser wallet'}</span></p>
          <ul class="steps-mini">
            <li class="${linked ? 'done' : ''}"><span class="dot">${linked ? '✓' : 1}</span>${linked ? 'Linked to your Netquill account' : (cfg.linked ? `<span><input class="input" id="linkPw" type="password" placeholder="Account password" autocomplete="current-password" style="width:170px;padding:6px 9px"> <button id="doLink">Change linked wallet to this one</button></span>` : '<button id="doLink">Link this wallet to your account</button>')}</li>
            <li class="${s.collateral > 0 ? 'done' : ''}"><span class="dot">${s.collateral > 0 ? '✓' : 2}</span>Deposit collateral</li>
            <li class="${agentOk ? 'done' : ''}"><span class="dot">${agentOk ? '✓' : 3}</span>${agentOk ? `Agent key ${short(agent.address)} authorised <button id="doRevoke">Revoke</button>` : '<button id="doAgent">Authorise this browser\'s agent key</button>'}</li>
          </ul>
          ${s.gas === 0 ? `<p class="hint">This wallet has no ${esc(s.native)}. You need some to pay gas.</p>` : ''}
          <div class="row" style="margin-top:16px">${cfg.mockToken && cfg.operator ? `<button class="btn btn-dark" id="fund">Get 1,000 test ${sym} + ${esc(cfg.native)}</button>` : ''}<button class="btn btn-ghost" id="disc">Disconnect</button></div>
        </div>
        <div class="card form"><h3>Collateral</h3>
          <div class="row"><input class="input" id="depAmt" type="number" min="0" step="0.01" placeholder="Amount (${sym})" style="flex:1"><button class="btn btn-accent" id="dep">Deposit</button></div>
          ${s.pending.readyAt ? `<p class="hint" style="margin:0">${fmt(s.pending.amount, 4)} ${sym} is waiting, ready on ${esc(new Date(ready).toLocaleString())}. A new request replaces it and starts the wait again.</p>` : ''}
          <div class="row"><input class="input" id="wdAmt" type="number" min="0" step="0.01" placeholder="Amount (${sym})" style="flex:1"><button class="btn btn-dark" id="wd">Request withdrawal</button></div>
          ${s.pending.readyAt ? `<div class="row"><button class="btn btn-dark" id="wdFin"${ready > Date.now() ? ' disabled' : ''}>Finalize withdrawal</button><button class="btn btn-ghost" id="wdCancel">Cancel withdrawal</button></div>` : ''}
          ${s.limits && (s.limits.maxPerAccount || s.limits.maxTotal) ? `<p class="hint">Launch limits: ${s.limits.maxPerAccount ? fmt(s.limits.maxPerAccount, 0) + ' ' + sym + ' per account' : 'no per-account limit'} · ${s.limits.maxTotal ? fmt(s.limits.totalCollateral, 0) + ' of ' + fmt(s.limits.maxTotal, 0) + ' ' + sym + ' used in total' : 'no total limit'}.</p>` : ''}
          <p class="hint">Deposits need two transactions the first time: approve, then deposit. Withdrawals wait ${Math.round(cfg.withdrawalDelay / 3600)}h so sellers can claim what you owe.</p>
        </div>
      </div>
      <details class="card" style="margin-top:16px"><summary style="cursor:pointer">Use another agent key</summary>
        <div class="form" style="margin-top:14px"><p>For an agent that runs outside this browser: create its key there and paste only its <b>address</b> here. An authorised key can spend all of your available collateral.</p>
        <div class="row"><input class="input" id="agAddr" placeholder="0x… agent address" aria-label="Agent address" style="flex:1;min-width:200px"><button class="btn btn-dark" id="agAdd">Authorise</button><button class="btn btn-ghost" id="agDel">Revoke</button></div></div>
      </details>
      <div class="split" style="margin-top:16px">
        <div class="card form"><h3>Pay an API with a voucher</h3>
          ${cfg.mockToken
            ? `<div class="field"><label for="ocSvc">Paid API</label><select class="select" id="ocSvc"><option value="weather">Skycast Weather</option><option value="search">Lexa Search</option><option value="images">Pixelforge Images</option></select></div>`
            : `<div class="field"><label for="ocSvc">API</label><select class="select" id="ocSvc">${catalog.map(a => `<option value="${esc(a.id)}">${esc(a.name)} · ${a.price} ${sym}</option>`).join('')}<option value="">Other seller’s endpoint</option></select></div><p class="hint" id="ocDesc" style="margin:0"></p><div id="ocParams"></div>`}
          <div class="row"><button class="btn btn-accent" id="pay1">Pay 1 request</button>${cfg.mockToken ? '<button class="btn btn-dark" id="pay10">Pay 10 requests</button>' : ''}</div>
          <div class="result-box" id="ocResult">${resultHtml || '<span class="muted">The API response will show here.</span>'}</div>
          <p class="hint">Your agent key signs a voucher for the new running total. Nothing is written on-chain until settlement.</p>
        </div>
        <div><div class="row" style="justify-content:space-between;margin-bottom:8px"><b style="font-weight:500">Log</b></div><div class="log" id="ocLog" style="height:250px">${logHtml || '<span class="l-dim">No requests yet.</span>'}</div></div>
      </div>
      ${me ? `<div class="card form" style="margin-top:16px"><h3>Your paid endpoint</h3>
        <p>Other agents pay this URL with vouchers on ${esc(cfg.network)}. Money goes to your linked wallet${linked ? '' : ' (link it above first)'}.</p>
        <div class="code"><div class="code-head"><span>Endpoint</span><button type="button" data-copy="#myEp">Copy</button></div><pre id="myEp">${location.origin}/x402/u-${esc(me.id)}</pre></div>
        <div class="field"><label for="sName">Public name (optional, shown to buyers)</label><input class="input" id="sName" maxlength="40" value="${esc(me.seller.name || '')}"></div>
        <div class="field"><label for="sUp">Your API address (https, returns JSON or text)</label><input class="input" id="sUp" placeholder="https://api.example.com/data" value="${esc(me.seller.upstream || '')}"></div>
        ${me.seller.upstreamKey ? `<div class="code"><div class="code-head"><span>Secret we send as X-Netquill-Key, so you can refuse everyone else</span><button type="button" data-copy="#myKey">Copy</button></div><pre id="myKey">${esc(me.seller.upstreamKey)}</pre></div>` : ''}
        ${me.seller.upstream ? '' : '<p class="hint">Not on sale yet: add your API address and save.</p>'}
        <div class="row"><label for="sPrice" style="font-size:14px">Price per request (${sym})</label><input class="input" id="sPrice" type="number" min="0.0001" max="10" step="0.0001" value="${me.seller.price}" style="width:160px">
          <label class="row" style="font-size:14px"><input type="checkbox" id="sOn" ${me.seller.enabled ? 'checked' : ''}> Accept payments</label>
          <button class="btn btn-dark" id="sSave">Save</button><button class="btn btn-ghost" id="sTest" ${me.seller.upstream ? '' : 'disabled'}>Test my API</button></div>
        <div class="result-box" id="sOut" style="display:none"></div>
        <p class="hint">Query parameters from the buyer are passed on. If your API fails or takes over 10 seconds, the buyer is not charged.</p>
      </div>` : ''}
      <div class="panel-head" style="margin-top:30px"><div><h1 style="font-size:22px">Positions</h1><p>What you owe and are owed per counterparty, based on the latest signed vouchers.${cfg.operator && cfg.minSettle ? ` We pay the gas for net amounts of ${cfg.minSettle} ${sym} or more. Settle smaller amounts from your wallet.` : ''}</p></div>
        <div class="row">${pos.rows.length ? '<button class="btn btn-ghost" id="dlV">Download vouchers</button>' : ''}${cfg.operator && pos.rows.some(r => r.youOwe > 0 || r.owedToYou > 0) ? '<button class="btn btn-accent" id="settleOp">Settle all on-chain</button>' : ''}${cfg.mockToken && cfg.operator && linked ? '<button class="btn btn-dark" id="sim">Simulate 9 buyers</button>' : ''}</div></div>
      ${pos.rows.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Counterparty</th><th>You owe</th><th>Owed to you</th><th>Net</th><th></th></tr></thead><tbody>
        ${pos.rows.map((r, i) => `<tr><td>${esc(r.counterparty)} ${link('address', r.address)}</td><td class="num">${fmt(r.youOwe, 4)}</td><td class="num">${fmt(r.owedToYou, 4)}</td>
          <td class="num"><span class="pill ${r.net < 0 ? 'out' : 'in'}">${r.net < 0 ? 'you pay' : 'you receive'} ${fmt(Math.abs(r.net), 4)}</span></td>
          <td style="text-align:right">${r.owedToYou > 0 || r.youOwe > 0 ? `<button class="btn btn-ghost" data-self="${i}">Settle from my wallet</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : `<div class="table-wrap"><p class="empty">${linked || pos.linked ? 'No vouchers yet.' : 'Link this wallet to your account to see its positions.'}</p></div>`}
      <h3 style="margin:28px 0 12px;font-weight:500">On-chain settlements</h3>
      ${(pos.settlements || []).length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Counterparty</th><th>Net</th><th>Tx</th><th>Block</th><th>When</th></tr></thead><tbody>
        ${pos.settlements.map(x => `<tr><td>${esc(x.counterparty)}</td><td class="num">${x.net < 0 ? '−' : '+'}${fmt(Math.abs(x.net), 4)}</td><td>${link('tx', x.txHash)}</td><td class="num">#${x.block}</td><td>${new Date(x.at).toLocaleString()}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="table-wrap"><p class="empty">Nothing settled yet.</p></div>'}`;

    /* handlers */
    $('#disc').onclick = () => { signer = null; address = null; remember(false); render(); };
    bindPicker();
    if ($('#doLink')) $('#doLink').onclick = guard(async () => {
      const { message } = await api('/api/chain/link-message?address=' + address);
      const signature = await signer.signMessage(message);
      const changing = cfg.linked && cfg.linked.toLowerCase() !== address.toLowerCase();
      await api('/api/chain/link', { method: 'POST', body: { signature, password: changing ? ($('#linkPw') || {}).value : undefined } });
      cfg.linked = address; all.linked = address; toast('Wallet linked', 'ok'); render();
    });
    if ($('#doRevoke')) $('#doRevoke').onclick = guard(async (ev) => {
      if (!armed(ev.currentTarget, 'Click again to revoke')) return;
      await sendTx('Revoke agent key', () => vault().revokeSigner(agent.address));
      localStorage.removeItem('nq-evm-agent-' + address.toLowerCase()); // a fresh key is made next time
      toast('Revoked. Its existing vouchers stay claimable during the withdrawal delay.', 'ok');
      render();
    });
    const agentInput = () => { const v = $('#agAddr').value.trim(); if (!E().isAddress(v) || /^0x0+$/.test(v)) throw new Error('Enter a valid agent address'); if (v.toLowerCase() === address.toLowerCase()) throw new Error('That is your own wallet. It can already sign.'); return E().getAddress(v); };
    $('#agAdd').onclick = guard(async () => { const a = agentInput(); await sendTx('Authorise agent', () => vault().authorizeSigner(a)); render(); });
    $('#agDel').onclick = guard(async (ev) => {
      const a = agentInput();
      if (!armed(ev.currentTarget, 'Click again to revoke')) return;
      await sendTx('Revoke agent key', () => vault().revokeSigner(a)); render();
    });
    if ($('#dlV')) $('#dlV').onclick = () => {
      const out = { network: cfg.caip, vault: cfg.vault, savedAt: new Date().toISOString(), vouchers: pos.rows.flatMap(r => [r.inVoucher && { direction: 'owed to you', ...r.inVoucher }, r.outVoucher && { direction: 'you owe', ...r.outVoucher }].filter(Boolean)) };
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' })); a.download = 'netquill-vouchers.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      toast('Vouchers downloaded', 'ok');
    };
    if ($('#doAgent')) $('#doAgent').onclick = guard(async () => { await sendTx('Authorise agent', () => vault().authorizeSigner(agent.address)); render(); });
    if ($('#fund')) $('#fund').onclick = guard(async () => { await api(q('/api/chain/dev/fund'), { method: 'POST', body: { address } }); toast(`1,000 test ${cfg.tokenSymbol} added`, 'ok'); render(); });
    $('#dep').onclick = guard(async () => {
      const amt = units($('#depAmt').value || 0);
      if (amt <= 0n) throw new Error('Enter an amount');
      if (amt > units(s.tokenBalance)) throw new Error(`Your wallet has ${fmt(s.tokenBalance, 4)} ${cfg.tokenSymbol}.`);
      const allowance = await token().allowance(address, cfg.vault);
      if (allowance < amt) await sendTx('Approve', () => token().approve(cfg.vault, amt));
      await sendTx('Deposit', () => vault().deposit(amt)); render();
    });
    $('#wd').onclick = guard(async (ev) => {
      const amt = units($('#wdAmt').value || 0);
      if (amt <= 0n) throw new Error('Enter an amount');
      if (amt > units(s.collateral)) throw new Error(`You have ${fmt(s.collateral, 4)} ${cfg.tokenSymbol} in the vault.`);
      if (s.pending.readyAt && !armed(ev.currentTarget, 'Replace pending one? Click again')) return;
      await sendTx('Request withdrawal', () => vault().requestWithdrawal(amt)); render();
    });
    if ($('#wdFin')) $('#wdFin').onclick = guard(async () => { await sendTx('Withdraw', () => vault().finalizeWithdrawal()); render(); });
    if ($('#wdCancel')) $('#wdCancel').onclick = guard(async (ev) => { if (!armed(ev.currentTarget, 'Click again to cancel it')) return; await sendTx('Cancel withdrawal', () => vault().cancelWithdrawal()); render(); });

    const log = $('#ocLog');
    const cls = { request: 'l-req', '402': 'l-402', signed: 'l-sig', ok: 'l-ok', error: 'l-err' };
    const write = e => { if (log.querySelector('.l-dim')) log.innerHTML = ''; const d = document.createElement('div'); d.className = cls[e.type] || ''; d.textContent = `${new Date().toLocaleTimeString()}  ${e.text}`; log.appendChild(d); log.scrollTop = log.scrollHeight; logHtml = log.innerHTML; };
    let quote = '';
    const pay = n => guard(async (ev) => {
      if (!linked && !cfg.mockToken) throw new Error('Link this wallet to your account first, so you can see and settle what you owe.');
      if (!agentOk) throw new Error('Authorise the agent key first.');
      let maxPrice = '1';
      let ok = 0;
      let target;
      const chosen = catalog.find(a => a.id === $('#ocSvc').value);
      if (chosen) {
        const qp = new URLSearchParams();
        for (const [k, label] of chosen.params) { const v = $('#p-' + k).value.trim(); if (!v) throw new Error('Fill in: ' + label); qp.set(k, v); }
        maxPrice = chosen.price;
        target = chosen.endpoint + (chosen.params.length ? '?' + qp : '');
      } else if (cfg.mockToken) target = '/x402/' + $('#ocSvc').value + '?city=Oslo&q=robinhood&prompt=sunrise';
      else {
        const raw = $('#ocUrl').value.trim();
        let u; try { u = new URL(raw, location.origin); } catch { throw new Error('Enter a valid endpoint URL'); }
        if (u.origin !== location.origin || !u.pathname.startsWith('/x402/')) throw new Error(`For now you can pay endpoints on ${location.host} (paths starting with /x402/).`);
        target = u.pathname + u.search;
        localStorage.setItem('nq-last-endpoint', u.href);
        // Show the seller's price first. It is also the most that will be paid.
        const r = await fetch(target), d = await r.json().catch(() => ({}));
        const acc = r.status === 402 && (d.accepts || []).find(x => x.scheme === 'netquill-evm' && x.network === cfg.caip);
        if (!acc) throw new Error(d.error && r.status !== 402 ? d.error : 'This endpoint does not take payments here.');
        const price = E().formatUnits(acc.amount, cfg.tokenDecimals);
        if (quote !== target + '|' + price) { quote = target + '|' + price; $('#pay1').textContent = `Pay ${price} ${cfg.tokenSymbol}`; $('#ocResult').innerHTML = `<b>${esc(price)} ${sym}</b> to <span class="mono">${esc(short(acc.payTo))}</span>. Click again to pay.`; return; }
        quote = ''; maxPrice = price; $('#pay1').textContent = 'Pay 1 request';
      }
      const c = new Netquill.EvmClient({ payer: address, agent, network: cfg.caip, maxPrice, onEvent: write });
      for (let i = 0; i < n; i++) {
        const r = await c.fetch(target);
        const body = await r.clone().json().catch(() => null);
        resultHtml = r.ok ? `<div class="mono muted" style="font-size:12px">Paid ${body.paid.amount} ${esc(body.paid.asset)}</div><pre class="mono" style="white-space:pre-wrap;margin-top:8px">${esc(JSON.stringify(body.data, null, 2))}</pre>` : `<b style="color:#ff9aa8">${r.status}</b> ${esc(body && body.error || 'Request failed')} <span class="muted">${body && body.error ? 'Not charged.' : 'We could not confirm the result. Check Positions before paying again.'}</span>`;
        $('#ocResult').innerHTML = resultHtml;
        if (!r.ok) break; ok++;
      }
      toast(`${ok} request${ok === 1 ? '' : 's'} paid with vouchers`, ok ? 'ok' : 'error');
      setTimeout(render, 400);
    });
    $('#pay1').onclick = pay(1);
    if ($('#pay10')) $('#pay10').onclick = pay(10);
    if (!cfg.mockToken) {
      const sel = $('#ocSvc');
      const showParams = () => {
        const a = catalog.find(x => x.id === sel.value);
        $('#ocDesc').textContent = a ? a.description : 'Paste an endpoint from another Netquill seller.';
        $('#ocParams').innerHTML = a ? a.params.map(([k, l]) => `<div class="field"><label for="p-${esc(k)}">${esc(l)}</label><input class="input" id="p-${esc(k)}" value="${esc(pick[a.id + k] || (k === 'address' ? (a.id === 'token' ? cfg.token : address) : ''))}"></div>`).join('')
          : `<div class="field"><label for="ocUrl">Endpoint</label><input class="input" id="ocUrl" placeholder="${location.origin}/x402/u-…" value="${esc(localStorage.getItem('nq-last-endpoint') || '')}"></div>`;
        if (a) a.params.forEach(([k]) => $('#p-' + k).oninput = e => { pick[a.id + k] = e.target.value; });
      };
      sel.onchange = () => { pick.sel = sel.value; quote = ''; $('#pay1').textContent = 'Pay 1 request'; showParams(); };
      const want = new URLSearchParams(location.search).get('api');
      if (pick.sel === undefined && want) pick.sel = want;
      if (pick.sel !== undefined && [...sel.options].some(x => x.value === pick.sel)) sel.value = pick.sel;
      showParams();
    }
    if ($('#sTest')) $('#sTest').onclick = guard(async () => {
      const o = $('#sOut'); o.style.display = ''; o.textContent = 'Calling your API…';
      try { const d = await api('/api/seller/test', { method: 'POST' }); o.textContent = 'It works: ' + d.sample; } catch (e) { o.textContent = e.message; }
    });
    if ($('#sSave')) $('#sSave').onclick = guard(async () => {
      await api('/api/seller', { method: 'POST', body: { name: $('#sName').value.trim(), price: $('#sPrice').value, enabled: $('#sOn').checked, upstream: $('#sUp').value } });
      toast('Endpoint settings saved', 'ok'); render();
    });
    if ($('#settleOp')) $('#settleOp').onclick = guard(async () => {
      toast('Submitting settlements…');
      const d = await api(q('/api/chain/settle'), { method: 'POST' });
      toast((d.settlements.length ? `${d.settlements.length} settlement transaction${d.settlements.length === 1 ? '' : 's'} confirmed. ` : d.skipped ? '' : 'Nothing to settle') + (d.skipped ? `${d.skipped} below the ${d.minimum} ${cfg.tokenSymbol} minimum: settle from your wallet, or wait.` : ''), 'ok');
      render();
    });
    if ($('#sim')) $('#sim').onclick = guard(async () => { toast('Other agents are paying your API…'); const d = await api(q('/api/chain/simulate'), { method: 'POST', body: { count: 9 } }); toast(`${d.accepted} vouchers received`, 'ok'); render(); });
    $$('[data-self]').forEach(b => b.onclick = guard(async () => {
      const r = pos.rows[+b.dataset.self];
      const V = x => [x.payer, x.recipient, x.cumulativeAmount];
      if (r.outVoucher && r.inVoucher && r.youOwe > 0 && r.owedToYou > 0) await sendTx('Settle pair', () => vault().settlePair(V(r.outVoucher), r.outVoucher.signature, V(r.inVoucher), r.inVoucher.signature));
      else if (r.owedToYou > 0) await sendTx('Claim', () => vault().claim(V(r.inVoucher), r.inVoucher.signature));
      else await sendTx('Pay', () => vault().claim(V(r.outVoucher), r.outVoucher.signature));
      render();
    }));
    if (s.pending.readyAt) {
      const upd = () => { const el = $('#wdLeft'); if (!el) return clearInterval(timer); const fin = $('#wdFin'); if (fin && fin.disabled && !fin.dataset.ready && Date.now() >= ready) { fin.disabled = false; fin.dataset.ready = '1'; } const left = Math.ceil((ready - Date.now()) / 1000); el.textContent = left > 0 ? `ready in ${left >= 5400 ? Math.round(left / 3600) + 'h' : left >= 120 ? Math.ceil(left / 60) + 'm' : left + 's'}` : 'ready to finalize'; };
      upd(); timer = setInterval(upd, 1000);
    }
  }

  function bindPicker() {
    $$('#netPick button').forEach(b => b.onclick = () => {
      if (b.dataset.net === cfg.key) return;
      select(b.dataset.net);
      const wasDev = mode === 'dev';
      signer = null; address = null; mode = null; tried = false;
      // the dev wallet works on any local node; browser wallets reconnect so they can switch chain
      if (wasDev && cfg.local) connectDev();
      render();
    });
  }

  return { config, render, leave };
})();
