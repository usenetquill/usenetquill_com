/* Netquill dashboard */
(() => {
  const { $, $$, api, toast, esc, fmt } = window.NQ;
  const root = $('#app');
  let user = null, services = [], tab = 'overview', tick = null;
  const onLeave = [];
  let liveOnly = false; // true when the server runs with NQ_DEMO=off

  const usd = (n, d = 2) => fmt(n, d) + ' USDC';
  const time = t => new Date(t).toLocaleString();
  const short = h => h ? h.slice(0, 10) + '…' + h.slice(-6) : '—';

  /* ------------------------------------------------------------ boot */
  async function boot() {
    try { user = (await api('/api/me')).user; } catch (e) { root.innerHTML = `<p class="empty">${esc(e.message)} <button class="btn btn-dark" onclick="location.reload()">Try again</button></p>`; return; }
    if (!user) return renderAuth(location.hash === '#signup' ? 'signup' : 'login');
    try { services = (await api('/api/services')).services; } catch {}
    if (window.NQOnchain) {
      const c = await window.NQOnchain.config();
      if (c.error) { root.innerHTML = `<div class="auth"><div class="card"><h1>Could not load the dashboard</h1><p class="muted" style="margin-bottom:18px">${esc(c.error)}</p><button class="btn btn-accent" id="again">Try again</button></div></div>`; $('#again').onclick = () => location.reload(); return; }
      if (c.enabled) {
        PANELS.onchain = () => window.NQOnchain.render();
        if (c.demo === false) { liveOnly = true; TABS.splice(0, TABS.length, ['onchain', 'On-chain', '01'], ['account', 'Account', '02']); tab = 'onchain'; } // production: real money only
        else TABS.push(['onchain', 'On-chain', '09']);
      }
    }
    const h = location.hash.slice(1);
    if (TABS.some(t => t[0] === h)) tab = h;
    renderShell();
  }

  /* ------------------------------------------------------------ auth */
  function renderAuth(mode) {
    const signup = mode === 'signup';
    root.innerHTML = `
      <div class="auth">
        <div class="card">
          <h1>${signup ? 'Create your account' : 'Sign in to Netquill'}</h1>
          <p class="muted" style="font-size:14px;margin-bottom:22px">${signup ? 'An account lets you link a wallet and use the dashboard.' : 'Use the email and password you signed up with.'}</p>
          <form class="form" id="authForm" novalidate>
            ${signup ? `<div class="field"><label for="f-name">Name (optional)</label><input class="input" id="f-name" name="name" autocomplete="name" placeholder="Ada Lovelace"></div>` : ''}
            <div class="field"><label for="f-email">Email</label><input class="input" id="f-email" name="email" type="email" autocomplete="email" required placeholder="you@company.com"></div>
            <div class="field"><label for="f-pass">Password</label><input class="input" id="f-pass" name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" required minlength="8" placeholder="At least 8 characters"></div>
            <p class="hint" style="margin:0">${signup ? 'Keep your password safe. It cannot be reset yet.' : 'Forgot it? Passwords cannot be reset yet. Your money stays reachable with your wallet.'}</p>
            ${signup ? `<label style="display:flex;flex-wrap:nowrap;align-items:flex-start;gap:10px;font-size:14px;cursor:pointer"><input type="checkbox" name="terms" value="yes" required style="margin-top:3px;flex:none;width:auto"> <span>I am 18 or older and I accept the <a href="/legal?doc=terms" target="_blank" style="text-decoration:underline">terms</a> and <a href="/legal?doc=privacy" target="_blank" style="text-decoration:underline">privacy policy</a>.</span></label>` : ''}
            <p class="form-msg" id="authMsg" role="alert"></p>
            <button class="btn btn-accent" type="submit" style="justify-content:center">${signup ? 'Create account' : 'Sign in'}</button>
          </form>
          <p class="switch">${signup ? 'Already have an account?' : 'New to Netquill?'} <button type="button" id="authSwitch">${signup ? 'Sign in' : 'Create an account'}</button></p>
        </div>
      </div>`;
    $('#authSwitch').onclick = () => { history.replaceState(null, '', signup ? '#login' : '#signup'); renderAuth(signup ? 'login' : 'signup'); };
    $('#authForm').onsubmit = async e => {
      e.preventDefault();
      const f = new FormData(e.target), btn = e.target.querySelector('button[type=submit]');
      btn.disabled = true; $('#authMsg').textContent = ''; $('#authMsg').className = 'form-msg';
      try {
        const d = await api(signup ? '/api/auth/signup' : '/api/auth/login', { method: 'POST', body: Object.fromEntries(f) });
        user = d.user;
        toast(signup ? 'Account created' : 'Signed in', 'ok');
        history.replaceState(null, '', '#overview');
        location.reload();
      } catch (err) { $('#authMsg').textContent = err.message; $('#authMsg').className = 'form-msg error'; btn.disabled = false; }
    };
    $('#f-' + (signup ? 'name' : 'email')).focus();
  }

  /* ------------------------------------------------------------ shell */
  const TABS = [
    ['overview', 'Overview', '01'], ['wallet', 'Wallet & collateral', '02'], ['keys', 'Agent keys', '03'],
    ['playground', 'Playground', '04'], ['guarantees', 'Guarantees', '05'], ['cycles', 'Cycles & settlement', '06'],
    ['seller', 'Sell your API', '07'], ['explorer', 'Explorer', '08']
  ];
  function renderShell() {
    root.innerHTML = `
      <div class="dash">
        <aside class="side">
          <div class="who"><b>${esc(user.name)}</b><span>${esc(user.email)}</span><span class="mono" style="margin-top:6px">${liveOnly ? 'Live network' : 'Netquill Testnet'}</span></div>
          ${TABS.map(([id, label, n]) => `<button class="tab${id === tab ? ' on' : ''}" data-tab="${id}"><i>${n}</i>${label}</button>`).join('')}
          <button class="logout" id="logout">Sign out</button>
        </aside>
        <section id="panel"></section>
      </div>`;
    $$('.side .tab').forEach(b => b.onclick = () => go(b.dataset.tab));
    $('#logout').onclick = async () => { await api('/api/auth/logout', { method: 'POST' }); toast('Signed out'); location.href = '/'; };
    go(tab, true);
  }
  function go(t, replace) {
    tab = t;
    $$('.side .tab').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    history[replace ? 'replaceState' : 'pushState'](null, '', '#' + t);
    clearInterval(tick);
    onLeave.splice(0).forEach(f => f());
    if (window.NQOnchain) window.NQOnchain.leave();
    PANELS[t]().catch(err => { $('#panel').innerHTML = `<p class="empty">${esc(err.message)}</p>`; if (err.status === 401) location.reload(); });
    window.scrollTo({ top: 0 });
  }
  addEventListener('popstate', () => { const h = location.hash.slice(1); if (user && TABS.some(t => t[0] === h)) go(h, true); });
  async function refreshUser() { user = (await api('/api/me')).user; return user; }
  const panel = (title, sub, actions = '') => `<div class="panel-head"><div><h1>${title}</h1><p>${sub}</p></div><div class="row">${actions}</div></div>`;
  const myKeys = () => user.keys.map(k => ({ ...k, local: !!Netquill.store.get(user.id, k.id) }));

  /* live yield ticker */
  function startTicker() {
    const base = user.collateral, t0 = Date.now(), y0 = user.yieldEarned;
    clearInterval(tick);
    tick = setInterval(() => {
      const dt = (Date.now() - t0) / 1000, add = base * user.apy * dt / (365 * 24 * 3600);
      $$('[data-live=collateral]').forEach(el => el.textContent = fmt(base + add, 6));
      $$('[data-live=yield]').forEach(el => el.textContent = fmt(y0 + add, 6));
    }, 250);
  }
  function kpis() {
    return `<div class="kpis">
      <div class="kpi"><small>Wallet</small><b>${fmt(user.wallet)}</b><span>test USDC you can deposit</span></div>
      <div class="kpi hl"><small>Collateral</small><b data-live="collateral">${fmt(user.collateral, 6)}</b><span>earning ${user.apy * 100}% APY</span></div>
      <div class="kpi"><small>Available credit</small><b>${fmt(user.available)}</b><span>${fmt(user.locked)} backs open guarantees</span></div>
      <div class="kpi"><small>Interest earned</small><b data-live="yield">${fmt(user.yieldEarned, 6)}</b><span>accrues every second</span></div>
    </div>`;
  }

  /* ------------------------------------------------------------ panels */
  const PANELS = {
    async account() {
      await refreshUser();
      $('#panel').innerHTML = panel('Account', esc(user.email)) + `
        <div class="split">
          <form class="card form" id="pwForm"><h3>Change password</h3>
            <div class="field"><label for="pwOld">Current password</label><input class="input" id="pwOld" type="password" autocomplete="current-password" required></div>
            <div class="field"><label for="pwNew">New password (8 or more characters)</label><input class="input" id="pwNew" type="password" autocomplete="new-password" minlength="8" required></div>
            <p class="hint">You will be signed out on other devices.</p><button class="btn btn-dark" type="submit">Change password</button></form>
          <form class="card form" id="delForm"><h3>Delete account</h3>
            <p>Removes your account, linked wallet and paid endpoint from our server. Money in the vault is not touched: you can still withdraw it with your wallet, directly through the contract.</p>
            <div class="field"><label for="delPw">Password</label><input class="input" id="delPw" type="password" autocomplete="current-password" required></div>
            <div class="field"><label for="delOk">Type DELETE to confirm</label><input class="input" id="delOk" autocomplete="off" required></div>
            <button class="btn btn-ghost" type="submit">Delete my account</button></form>
        </div>`;
      $('#pwForm').onsubmit = act(async e => { e.preventDefault(); await api('/api/account/password', { method: 'POST', body: { password: $('#pwOld').value, newPassword: $('#pwNew').value } }); toast('Password changed', 'ok'); PANELS.account(); });
      $('#delForm').onsubmit = act(async e => { e.preventDefault(); if ($('#delOk').value !== 'DELETE') throw new Error('Type DELETE to confirm'); await api('/api/account/delete', { method: 'POST', body: { password: $('#delPw').value } }); location.href = '/'; });
    },

    async overview() {
      await refreshUser();
      let guarantees = [], cycle = { open: 0 }, settlements = [];
      try { [guarantees, cycle, settlements] = await Promise.all([api('/api/guarantees').then(d => d.guarantees), api('/api/cycle'), api('/api/settlements').then(d => d.settlements)]); } catch {}
      const steps = [
        [user.collateral > 0, 'Deposit collateral', 'wallet'],
        [user.keys.length > 0, 'Create an agent key', 'keys'],
        [guarantees.some(g => g.direction === 'out'), 'Make a paid request', 'playground'],
        [settlements.length > 0, 'Close a cycle and settle', 'cycles']
      ];
      $('#panel').innerHTML = panel(`Welcome, ${esc(user.name)}`, 'Everything here runs on Netquill Testnet with test USDC. No real money moves.') + kpis() + `
        <div class="split">
          <div class="card"><h3>Getting started</h3>
            <ul class="steps-mini">${steps.map(([done, label, t], i) => `<li class="${done ? 'done' : ''}"><span class="dot">${done ? '✓' : i + 1}</span>${done ? label : `<button data-go="${t}">${label}</button>`}</li>`).join('')}</ul>
          </div>
          <div class="card"><h3>Current cycle #${user.cycle}</h3>
            <p>${cycle.open} open guarantee${cycle.open === 1 ? '' : 's'} · ${fmt(cycle.gross || 0, 4)} USDC gross · ${fmt(cycle.net || 0, 4)} USDC after netting</p>
            <div class="row" style="margin-top:16px"><button class="btn btn-dark" data-go="cycles">Review cycle</button><button class="btn btn-dark" data-go="playground">Make requests</button></div>
          </div>
        </div>
        <h3 style="margin:28px 0 12px;font-weight:500">Recent guarantees</h3>
        ${guaranteeTable(guarantees.slice(0, 8))}`;
      $$('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
      startTicker();
    },

    async wallet() {
      await refreshUser();
      const pend = user.withdrawals.filter(w => w.status === 'pending');
      $('#panel').innerHTML = panel('Wallet & collateral', 'Move test USDC from your wallet into the collateral vault. Collateral backs your guarantees and earns interest while it sits there.',
        `<button class="btn btn-dark" id="faucet">Get 1,000 test USDC</button>`) + kpis() + `
        <div class="split">
          <form class="card form" id="depForm"><h3>Deposit</h3>
            <div class="field"><label for="dep">Amount (USDC)</label><input class="input" id="dep" type="number" min="0.01" step="0.01" value="${Math.min(500, Math.floor(user.wallet)) || ''}" required></div>
            <p class="hint">Gas on testnet: ${user.gas} USDC per transaction.</p>
            <button class="btn btn-accent" type="submit">Deposit to vault</button>
          </form>
          <form class="card form" id="wdForm"><h3>Withdraw</h3>
            <div class="field"><label for="wd">Amount (USDC)</label><input class="input" id="wd" type="number" min="0.01" step="0.01" placeholder="Up to ${fmt(user.available)}" required></div>
            <p class="hint">Withdrawals wait ${user.graceMs / 1000}s before you can confirm them, and only go through if open guarantees don't need the collateral.</p>
            <button class="btn btn-dark" type="submit">Request withdrawal</button>
          </form>
        </div>
        <h3 style="margin:28px 0 12px;font-weight:500">Pending withdrawals</h3>
        ${pend.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Amount</th><th>Requested</th><th>Status</th><th></th></tr></thead><tbody>
          ${pend.map(w => `<tr><td class="num">${usd(w.amount)}</td><td>${time(w.requestedAt)}</td><td data-ready="${w.readyAt}"></td>
            <td class="row" style="justify-content:flex-end"><button class="btn btn-dark" data-fin="${w.id}">Confirm</button><button class="btn btn-ghost" data-cancel="${w.id}">Cancel</button></td></tr>`).join('')}
        </tbody></table></div>` : '<div class="table-wrap"><p class="empty">No pending withdrawals.</p></div>'}`;
      $('#faucet').onclick = act(async () => { await api('/api/faucet', { method: 'POST' }); toast('1,000 test USDC added', 'ok'); PANELS.wallet(); });
      $('#depForm').onsubmit = act(async e => {
        e.preventDefault();
        const d = await api('/api/deposit', { method: 'POST', body: { amount: $('#dep').value } });
        toast(`Deposited. Tx ${short(d.tx.hash)} in block #${d.tx.block}`, 'ok'); PANELS.wallet();
      });
      $('#wdForm').onsubmit = act(async e => {
        e.preventDefault();
        await api('/api/withdraw', { method: 'POST', body: { amount: $('#wd').value } });
        toast('Withdrawal requested. Confirm it after the grace period.', 'ok'); PANELS.wallet();
      });
      $$('[data-fin]').forEach(b => b.onclick = act(async () => { const d = await api(`/api/withdraw/${b.dataset.fin}/finalize`, { method: 'POST' }); toast(`Withdrawn. Tx ${short(d.tx.hash)}`, 'ok'); PANELS.wallet(); }));
      $$('[data-cancel]').forEach(b => b.onclick = act(async () => { await api(`/api/withdraw/${b.dataset.cancel}/cancel`, { method: 'POST' }); toast('Withdrawal cancelled'); PANELS.wallet(); }));
      const upd = () => $$('[data-ready]').forEach(td => {
        const left = Math.ceil((+td.dataset.ready - Date.now()) / 1000);
        td.innerHTML = left > 0 ? `<span class="pill open">ready in ${left}s</span>` : '<span class="pill ok">ready</span>';
      });
      upd(); startTicker();
      onLeave.splice(0).forEach(f => f());
      const t2 = setInterval(upd, 1000);
      onLeave.push(() => clearInterval(t2));
    },

    async keys() {
      await refreshUser();
      const keys = myKeys();
      $('#panel').innerHTML = panel('Agent keys', 'Your agent signs every guarantee with a P-256 key. The private key is generated and kept in this browser. Netquill only stores the public key.',
        `<input class="input" id="keyLabel" style="width:200px" maxlength="40" value="Agent ${keys.length + 1}" aria-label="Key name"><button class="btn btn-accent" id="newKey">Create key</button>`) + `
        ${keys.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Label</th><th>Key ID</th><th>Created</th><th>Private key</th><th></th></tr></thead><tbody>
          ${keys.map(k => `<tr><td>${esc(k.label)}</td><td class="mono">${k.id}</td><td>${time(k.createdAt)}</td>
            <td>${k.local ? '<span class="pill ok">in this browser</span>' : '<span class="pill">not on this device</span>'}</td>
            <td style="text-align:right"><button class="btn btn-ghost" data-del="${k.id}">Revoke</button></td></tr>`).join('')}
        </tbody></table></div>` : '<div class="table-wrap"><p class="empty">No keys yet. Create one to start paying for requests.</p></div>'}
        <div class="note-box" style="margin-top:20px">For production agents you would keep the private key in your agent's secret store. In this demo it lives in <code>localStorage</code>, so clearing site data removes it.</div>`;
      $('#newKey').onclick = act(async () => {
        const label = $('#keyLabel').value.trim() || 'Agent key';
        const k = await Netquill.createKey();
        const d = await api('/api/keys', { method: 'POST', body: { label, jwk: k.publicJwk } });
        Netquill.store.put(user.id, d.key.id, k.privateJwk);
        toast('Key created', 'ok'); PANELS.keys();
      });
      $$('[data-del]').forEach(b => b.onclick = act(async () => {
        if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Click again to revoke'; setTimeout(() => { if (document.body.contains(b)) { b.dataset.armed = ''; b.textContent = 'Revoke'; } }, 3000); return; }
        await api('/api/keys/' + b.dataset.del, { method: 'DELETE' });
        Netquill.store.remove(user.id, b.dataset.del); toast('Key revoked'); PANELS.keys();
      }));
    },

    async playground() {
      await refreshUser();
      const keys = myKeys().filter(k => k.local);
      const opts = services.map(s => `<option value="${s.id}" data-price="${s.price}">${esc(s.name)} · ${s.price} USDC</option>`).join('');
      $('#panel').innerHTML = panel('Playground', 'Call real x402 endpoints. Each request gets a 402, your browser signs a guarantee, Netquill verifies it and the API responds. Watch it happen in the log.') + kpis() + `
        <div class="split">
          <div class="card form">
            <div class="field"><label for="svc">Paid API</label><select class="select" id="svc">${opts}</select></div>
            <div class="field"><label for="param" id="paramLabel">City</label><input class="input" id="param" value="Jakarta"></div>
            <div class="field"><label for="key">Sign with</label>
              <select class="select" id="key">${keys.map(k => `<option value="${k.id}">${esc(k.label)} (${k.id.slice(0, 10)}…)</option>`).join('') || '<option value="">No key in this browser</option>'}</select></div>
            ${keys.length ? '' : `<p class="form-msg error">Create an agent key first. <button class="btn btn-dark" data-go="keys" style="margin-left:8px">Go to keys</button></p>`}
            ${user.collateral > 0 ? '' : `<p class="form-msg error">You have no collateral, so requests will be rejected. <button class="btn btn-dark" data-go="wallet" style="margin-left:8px">Deposit</button></p>`}
            <div class="row"><button class="btn btn-accent" id="send1">Send 1 request</button><button class="btn btn-dark" id="send55">Send 55 requests</button><button class="btn btn-ghost" id="raw">Call without paying</button></div>
            <div class="result-box" id="result"><span class="muted">The API response will show here.</span></div>
          </div>
          <div><div class="row" style="justify-content:space-between;margin-bottom:8px"><b style="font-weight:500">Request log</b><button class="btn btn-ghost" id="clearLog">Clear</button></div>
            <div class="log" id="log"><span class="l-dim">Waiting for your first request…</span></div></div>
        </div>`;
      $$('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
      const PARAMS = { weather: ['City', 'city', 'Jakarta'], search: ['Search query', 'q', 'x402 credit'], images: ['Prompt', 'prompt', 'sunset over the sea'] };
      const svcSel = $('#svc');
      svcSel.onchange = () => { const p = PARAMS[svcSel.value]; $('#paramLabel').textContent = p[0]; $('#param').value = p[2]; };
      const log = $('#log');
      const cls = { request: 'l-req', '402': 'l-402', signed: 'l-sig', ok: 'l-ok', error: 'l-err', response: 'l-dim' };
      const write = (e) => {
        if (log.querySelector('.l-dim') && log.children.length === 1) log.innerHTML = '';
        const line = document.createElement('div');
        line.className = cls[e.type] || ''; line.textContent = `${new Date().toLocaleTimeString()}  ${e.text}`;
        log.appendChild(line); log.scrollTop = log.scrollHeight;
      };
      $('#clearLog').onclick = () => { log.innerHTML = '<span class="l-dim">Log cleared.</span>'; };
      const url = () => { const p = PARAMS[svcSel.value]; return `/x402/${svcSel.value}?${p[1]}=${encodeURIComponent($('#param').value)}`; };
      const client = () => {
        const keyId = $('#key').value;
        if (!keyId) throw new Error('Create an agent key first.');
        return new Netquill.Client({ payer: user.id, keyId, privateJwk: Netquill.store.get(user.id, keyId), onEvent: write });
      };
      const show = async (res) => {
        const body = await res.json();
        refreshUser().then(() => { const k = $('#panel .kpis'); if (k) { k.outerHTML = kpis(); startTicker(); } }).catch(() => {});
        if (!res.ok) { $('#result').innerHTML = `<b style="color:#ff9aa8">${res.status}</b> ${esc(body.error || '')}`; return; }
        const d = body.data;
        $('#result').innerHTML = `<div class="mono muted" style="font-size:12px">Paid ${body.paid.amount} USDC to ${esc(body.paid.to)} · <a href="/api/certificates/${body.paid.guaranteeId}" target="_blank" style="text-decoration:underline">verify certificate</a></div>`
          + (d.image ? `<img src="${d.image}" alt="Generated image for ${esc(d.prompt)}">` : `<pre class="mono" style="white-space:pre-wrap;margin-top:8px">${esc(JSON.stringify(d, null, 2))}</pre>`);
      };
      $('#send1').onclick = act(async () => { const r = await client().fetch(url()); await show(r); });
      $('#send55').onclick = act(async () => {
        const c = client(); let ok = 0, last;
        write({ type: 'response', text: '— sending 55 requests —' });
        for (let i = 0; i < 55; i++) { last = await c.fetch(url()); if (last.ok) ok++; else break; }
        write({ type: ok === 55 ? 'ok' : 'error', text: `— ${ok}/55 paid, 0 on-chain transactions so far. Close the cycle to settle. —` });
        await show(last); toast(`${ok} requests paid off-chain`, 'ok');
      });
      $('#raw').onclick = act(async () => {
        write({ type: 'request', text: `GET ${url()} (no X-PAYMENT header)` });
        const r = await fetch(url()); const b = await r.json();
        write({ type: '402', text: `${r.status} ${JSON.stringify(b.accepts[0])}` });
        $('#result').innerHTML = `<b>${r.status}</b><pre class="mono" style="white-space:pre-wrap;margin-top:8px">${esc(JSON.stringify(b, null, 2))}</pre>`;
      });
      startTicker();
    },

    async guarantees() {
      const filter = sessionStorage.getItem('nq-gfilter') || '';
      const list = (await api('/api/guarantees' + (filter ? '?status=' + filter : ''))).guarantees;
      $('#panel').innerHTML = panel('Guarantees', 'Every paid request creates a signed guarantee. Open ones are settled when you close the cycle.',
        `<div class="seg">${[['', 'All'], ['open', 'Open'], ['settled', 'Settled']].map(([v, l]) => `<button data-f="${v}" class="${v === filter ? 'on' : ''}">${l}</button>`).join('')}</div>`) + guaranteeTable(list);
      $$('[data-f]').forEach(b => b.onclick = () => { sessionStorage.setItem('nq-gfilter', b.dataset.f); PANELS.guarantees(); });
    },

    async cycles() {
      await refreshUser();
      const [c, hist] = await Promise.all([api('/api/cycle'), api('/api/settlements').then(d => d.settlements)]);
      const saved = c.gross ? Math.round((1 - c.net / c.gross) * 100) : 0;
      $('#panel').innerHTML = panel(`Cycle #${c.cycle}`, 'Netquill adds up what you owe and what you are owed per counterparty. Closing the cycle settles one net amount each, on-chain.',
        `<button class="btn btn-accent" id="close" ${c.open ? '' : 'disabled'}>Close cycle &amp; settle</button>`) + `
        <div class="netbox" style="margin-bottom:16px">
          <div><small>Open guarantees</small><b>${c.open}</b></div>
          <div><small>Gross volume</small><b>${fmt(c.gross, 4)}</b></div>
          <div class="hl"><small>Net to settle</small><b>${fmt(c.net, 4)}</b></div>
        </div>
        ${c.open ? `<p class="hint" style="margin-bottom:12px">Netting removes ${saved}% of the volume before anything is written on-chain. ${c.rows.length} transaction${c.rows.length === 1 ? '' : 's'} instead of ${c.open}.</p>` : ''}
        ${c.rows.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Counterparty</th><th>Guarantees</th><th>You owe</th><th>Owed to you</th><th>Net</th></tr></thead><tbody>
          ${c.rows.map(r => `<tr><td>${esc(r.counterparty)}</td><td class="num">${r.count}</td><td class="num">${fmt(r.owed, 4)}</td><td class="num">${fmt(r.owedToYou, 4)}</td>
            <td class="num"><span class="pill ${r.net < 0 ? 'out' : 'in'}">${r.net < 0 ? 'you pay' : 'you receive'} ${fmt(Math.abs(r.net), 4)}</span></td></tr>`).join('')}
        </tbody></table></div>` : `<div class="table-wrap"><p class="empty">Nothing to settle yet. Make some paid requests in the <button data-go="playground" style="text-decoration:underline">playground</button>, or simulate buyers on <button data-go="seller" style="text-decoration:underline">your API</button>.</p></div>`}
        <h3 style="margin:30px 0 12px;font-weight:500">Settlement history</h3>
        ${hist.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Cycle</th><th>Counterparty</th><th>Net</th><th>Fee</th><th>Gas</th><th>Tx</th><th>When</th></tr></thead><tbody>
          ${hist.map(s => `<tr><td class="num">#${s.cycle}</td><td>${esc(s.counterpartyName)}</td><td class="num">${s.net < 0 ? '−' : '+'}${fmt(Math.abs(s.net), 4)}</td><td class="num">${fmt(s.fee, 6)}</td><td class="num">${fmt(s.gas, 2)}</td><td class="mono">${short(s.txHash)}${s.block ? ` <span class="muted">#${s.block}</span>` : ''}</td><td>${time(s.at)}</td></tr>`).join('')}
        </tbody></table></div>` : '<div class="table-wrap"><p class="empty">No settlements yet.</p></div>'}`;
      $$('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
      const btn = $('#close');
      if (btn) btn.onclick = act(async () => {
        const d = await api('/api/cycle/close', { method: 'POST' });
        const r = d.result;
        toast(`Cycle #${r.cycle} settled: ${r.guarantees} guarantees → ${r.txCount} transaction${r.txCount === 1 ? '' : 's'}`, 'ok');
        PANELS.cycles();
      });
    },

    async seller() {
      await refreshUser();
      const endpoint = `${location.origin}/x402/u-${user.id}`;
      $('#panel').innerHTML = panel('Sell your API', 'You also have your own paid endpoint. Other agents pay you with guarantees, and those offset what you owe them when the cycle closes.') + `
        <div class="split">
          <form class="card form" id="sellForm"><h3>Endpoint settings</h3>
            <div class="field"><label for="sname">Display name</label><input class="input" id="sname" value="${esc(user.seller.name)}" placeholder="${esc(user.name)}'s API"></div>
            <div class="field"><label for="sprice">Price per request (USDC)</label><input class="input" id="sprice" type="number" min="0.0001" max="10" step="0.0001" value="${user.seller.price}"></div>
            <label class="row" style="font-size:14px"><input type="checkbox" id="senabled" ${user.seller.enabled ? 'checked' : ''}> Accept payments</label>
            <button class="btn btn-accent" type="submit">Save</button>
          </form>
          <div class="card"><h3>Your endpoint</h3>
            <div class="code"><div class="code-head"><span>URL</span><button type="button" data-copy="#ep">Copy</button></div><pre id="ep">${endpoint}</pre></div>
            <div class="code"><div class="code-head"><span>Try it</span><button type="button" data-copy="#epc">Copy</button></div><pre id="epc">curl -i ${endpoint}</pre></div>
            <p class="hint">Without a payment header it answers 402 with your price.</p>
            <div class="row" style="margin-top:14px"><button class="btn btn-dark" id="sim">Simulate 20 buyers</button><a class="btn btn-ghost" href="/x402/u-${user.id}" target="_blank">Open endpoint</a></div>
          </div>
        </div>`;
      $('#sellForm').onsubmit = act(async e => {
        e.preventDefault();
        await api('/api/seller', { method: 'POST', body: { name: $('#sname').value, price: $('#sprice').value, enabled: $('#senabled').checked } });
        toast('Saved', 'ok'); PANELS.seller();
      });
      $('#sim').onclick = act(async () => {
        const d = await api('/api/simulate/incoming', { method: 'POST', body: { count: 20 } });
        toast(`${d.accepted} paid requests from other agents. Check your cycle.`, 'ok');
      });
    },

    async explorer() {
      const mine = sessionStorage.getItem('nq-xmine') !== '0';
      const d = await api('/api/explorer' + (mine ? '?mine=1' : ''));
      $('#panel').innerHTML = panel('Explorer', `Netquill Testnet · block height #${fmt(d.height, 0)}. Only deposits, withdrawals, faucet drips and net settlements are written here. Paid requests are not.`,
        `<div class="seg"><button data-m="1" class="${mine ? 'on' : ''}">My transactions</button><button data-m="0" class="${mine ? '' : 'on'}">All</button></div>`) + `
        ${d.txs.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Block</th><th>Hash</th><th>Type</th><th>From</th><th>To</th><th>Amount</th><th>Gas</th><th>Time</th></tr></thead><tbody>
          ${d.txs.map(t => `<tr><td class="num">#${t.block}</td><td class="mono">${short(t.hash)}</td><td><span class="pill">${t.type}</span></td><td>${esc(t.fromName)}</td><td>${esc(t.toName)}</td><td class="num">${fmt(t.amount, 4)}</td><td class="num">${fmt(t.gas, 2)}</td><td>${time(t.at)}</td></tr>`).join('')}
        </tbody></table></div>` : '<div class="table-wrap"><p class="empty">No transactions yet.</p></div>'}`;
      $$('[data-m]').forEach(b => b.onclick = () => { sessionStorage.setItem('nq-xmine', b.dataset.m); PANELS.explorer(); });
    }
  };

  function guaranteeTable(list) {
    if (!list.length) return '<div class="table-wrap"><p class="empty">No guarantees yet.</p></div>';
    return `<div class="table-wrap"><table class="table"><thead><tr><th>Direction</th><th>Counterparty</th><th>Amount</th><th>Resource</th><th>Status</th><th>Certificate</th><th>Time</th></tr></thead><tbody>
      ${list.map(g => `<tr><td><span class="pill ${g.direction}">${g.direction === 'out' ? 'paid' : 'received'}</span></td><td>${esc(g.counterparty)}</td><td class="num">${fmt(g.amount, 4)}</td>
        <td class="mono">${esc(g.resource.replace(/u-u_[a-f0-9]+/, 'your-api'))}</td><td><span class="pill ${g.status}">${g.status}${g.cycle ? ' #' + g.cycle : ''}</span></td>
        <td><a class="mono" href="/api/certificates/${g.id}" target="_blank" style="text-decoration:underline">${g.certificate.slice(0, 10)}…</a></td><td>${time(g.createdAt)}</td></tr>`).join('')}
    </tbody></table></div>`;
  }

  /* wraps a handler: disables the button, shows errors as toasts */
  function act(fn) {
    return async function (e) {
      const btn = (e && e.currentTarget && e.currentTarget.tagName === 'BUTTON') ? e.currentTarget : (e && e.target && e.target.querySelector ? e.target.querySelector('button[type=submit]') : null);
      if (btn) btn.disabled = true;
      try { await fn(e); }
      catch (err) {
        if (e && e.preventDefault) e.preventDefault();
        toast(err.message, 'error');
        if (err.status === 401) location.reload();
      }
      finally { if (btn && document.body.contains(btn)) btn.disabled = false; }
    };
  }
  boot();
})();
