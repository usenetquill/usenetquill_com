/* Renders every content page based on <main data-page="..."> */
(() => {
  const { $, $$, api, toast, esc, fmt, paintArt, observeReveals, SOLUTIONS } = window.NQ;
  const C = window.NQ_CONTENT;
  const main = $('main[data-page]');
  if (!main) return;
  const qs = new URLSearchParams(location.search);
  const setTitle = t => { document.title = t + ' | Netquill'; };
  const date = d => new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const wrap = html => `<div class="wrap">${html}</div>`;
  const cta = (h = 'Try it with a small amount', p = 'The contract is not audited. Only deposit what you can afford to lose.') => `
    <div class="cta-band reveal"><div><h2>${h}</h2><p>${p}</p></div>
    <div class="actions"><a class="btn btn-accent" href="/app#signup">Create account</a><a class="btn btn-dark" href="/docs">Read the docs</a></div></div>`;
  const code = (label, text) => `<div class="code"><div class="code-head"><span>${label}</span><button type="button" data-copy>Copy</button></div><pre>${esc(text)}</pre></div>`;

  const R = {
    /* ---------------- solutions ---------------- */
    solution() {
      const slug = qs.get('s');
      const s = C.solutions[slug];
      if (!s) {
        setTitle('Solutions');
        return wrap(`<section class="page-hero"><p class="eyebrow">Solutions</p><h1>Who Netquill is for</h1><p class="lead">Pick the one closest to what you are building.</p></section>
          <div class="grid g3">${SOLUTIONS.map(([id, t, d]) => `<a class="card reveal" href="/solution?s=${id}"><h3>${t}</h3><p>${d}</p><span class="more">Read more →</span></a>`).join('')}</div>${cta()}`);
      }
      setTitle(s.title);
      return wrap(`
        <section class="page-hero"><p class="crumbs"><a href="/solution">Solutions</a> / ${esc(s.title)}</p><h1>${s.h1}</h1><p class="lead">${s.lead}</p>
          <div class="actions"><a class="btn btn-accent" href="/app#signup">Open dashboard</a><a class="btn btn-dark" href="/docs#quickstart">Read the quickstart</a></div></section>
        <section class="block"><div class="grid g3">${s.points.map(([h, p], i) => `<div class="card reveal" style="--d:${i * .06}s"><div class="num-badge">0${i + 1}</div><h3>${h}</h3><p>${p}</p></div>`).join('')}</div></section>
        <section class="block"><p class="eyebrow">How to set it up</p><h2 class="h2 block-title">Three steps</h2>
          <div class="timeline">${s.steps.map((st, i) => `<div class="tl-item done reveal"><p class="when">Step ${i + 1}</p><h3>${st}</h3></div>`).join('')}</div></section>
        ${cta()}`);
    },

    /* ---------------- how it works ---------------- */
    developers() {
      setTitle('How it works');
      return wrap(`
        <section class="page-hero"><p class="eyebrow">How it works</p><h1>Deposit, pay, net, settle</h1><p class="lead">Agents pay with signed vouchers. Only settlements are written on-chain.</p>
          <div class="actions"><a class="btn btn-accent" href="/docs#quickstart">Quickstart</a></div></section>
        <section class="block"><div class="grid g4">
          ${[['Deposit', 'Put USDC into the vault contract. It backs your payments and earns no interest.'], ['Pay', 'Your agent key signs a voucher. Netquill checks it against your collateral.'], ['Net', 'Debts in both directions cancel out.'], ['Settle', 'One transaction per counterparty moves the difference.']]
            .map(([h, p], i) => `<div class="card reveal"><div class="num-badge">0${i + 1}</div><h3>${h}</h3><p>${p}</p></div>`).join('')}
        </div></section>
        <section class="block prose"><h2 style="margin-top:0">What can go wrong</h2><ul>
          <li>The contract is not audited. A bug could lose the money in it.</li>
          <li>A seller is paid only from collateral the payer still has.</li>
          <li>If our server is offline, new payments stop and automatic settlement does not run. Sellers can still submit vouchers they downloaded to the contract, and you can withdraw with your wallet.</li></ul></section>
        ${cta()}`);
    },

    /* ---------------- APIs ---------------- */
    apis() {
      setTitle('APIs');
      setTimeout(async () => {
        const box = $('#apiList');
        try {
          const d = await api('/api/services');
          if (!d.live) { box.innerHTML = '<p class="empty">Paid APIs are only available on the live network.</p>'; return; }
          box.innerHTML = `<div class="grid g2">${d.services.map(a => `<div class="card"><p class="kicker">${esc(a.price)} USDC per request</p><h3>${esc(a.name)}</h3><p>${esc(a.description)}</p><p class="mono" style="font-size:12px;word-break:break-all">GET ${esc(a.endpoint)}${a.params.length ? '?' + a.params.map(([k]) => esc(k) + '=…').join('&amp;') : ''}</p><a class="more" href="/app?api=${esc(a.id)}#onchain">Use it →</a></div>`).join('')}</div>`;
        } catch (e) { box.innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
      });
      return wrap(`<section class="page-hero"><p class="eyebrow">APIs</p><h1>APIs you can pay for</h1><p class="lead">Run by Netquill and read from Elysium when you ask. You are not charged if the request is invalid or the lookup fails.</p></section>
        <div id="apiList"><p class="empty">Loading…</p></div>
        <p class="muted" style="margin-top:24px;font-size:14px">This data is also available for free from a public Elysium RPC. Here you pay for a ready-made answer an agent can buy without an API key. No guarantee of accuracy.</p>`);
    },

    /* ---------------- pricing ---------------- */
    pricing() {
      setTitle('Pricing');
      const html = wrap(`
        <section class="page-hero center"><p class="eyebrow center">Pricing</p><h1><span class="grad-text">0.5%</span> of what settles</h1>
          <p class="lead">There is no fee per request. The fee is taken from what the seller receives when a payment settles.</p></section>
        <section class="block"><div class="grid g3">
          <div class="card"><h3>0.5% on settlement</h3><p>Applied to the net amount paid on-chain. The contract limits the fee to 1%.</p></div>
          <div class="card"><h3>Gas in HYPE</h3><p>You pay gas for deposits, withdrawals and key changes. Our operator pays gas for dashboard settlements of 0.5 USDC or more per counterparty.</p></div>
          <div class="card"><h3>No interest</h3><p>Collateral earns nothing while it sits in the vault.</p></div></div></section>
        <section class="block"><p class="eyebrow">Example</p><h2 class="h2">How netting changes the fee</h2>
          <div class="netbox reveal" style="margin-top:20px"><div><small>You owe them</small><b>$400</b></div><div><small>They owe you</small><b>$270</b></div><div class="hl"><small>One payment settles</small><b>$130</b></div></div>
          <p class="muted" style="margin-top:16px">The fee is 0.5% of $130, which is $0.65.</p></section>
        <section class="block" id="calculator"><p class="eyebrow">Calculator</p><h2 class="h2 block-title">Estimate your cost</h2>
          <div class="calc"><div class="card" id="calcInputs"></div><div class="card" id="calcOut"></div></div></section>
        ${cta()}`);
      setTimeout(initCalc);
      return html;
    },

    /* ---------------- about, changelog, legal ---------------- */
    about() {
      setTitle('About');
      return wrap(`<section class="page-hero"><p class="eyebrow">About</p><h1>Payments for AI agents, settled in batches</h1>
          <p class="lead">Netquill is a new project. The first version of the vault contract was deployed on Elysium on 1 December 2026. It has not been audited.</p></section>
        <section class="block"><div class="grid g2">
          <div class="card"><h3>Vault contract</h3><p class="mono" style="word-break:break-all">0x998623e312a8ED971A21FB06d5eFe93AD975c923</p></div>
          <div class="card"><h3>Owner (2-of-2 Safe)</h3><p class="mono" style="word-break:break-all">0xF4932AB0A5b0C19DD75da1049194522974EE9A22</p></div></div></section>
        <section class="block"><div class="grid g3">
          <a class="card" href="https://elysium.kinetiq.xyz/address/0x998623e312a8ED971A21FB06d5eFe93AD975c923" target="_blank" rel="noopener"><h3>Explorer</h3><p>Deposits, withdrawals and settlements of the vault on Elysium.</p><span class="more">Open →</span></a>
          <a class="card" href="https://github.com/usenetquill/usenetquill_com" target="_blank" rel="noopener"><h3>Source code</h3><p>Website, server, SDK and contract, MIT licence.</p><span class="more">GitHub →</span></a>
          <a class="card" href="https://x.com/usenetquill" target="_blank" rel="noopener"><h3>News</h3><p>Updates and announcements.</p><span class="more">@usenetquill on X →</span></a></div></section>`);
    },
    changelog() {
      setTitle('Changelog');
      return wrap(`<section class="page-hero"><p class="eyebrow">Changelog</p><h1>What changed</h1></section>
        <div class="timeline">${C.changelog.map(([v, d, t, items]) => `<div class="tl-item done reveal"><p class="when">${v} · ${date(d)}</p><h3>${t}</h3><ul class="prose" style="font-size:15px;margin:8px 0 0 18px">${items.map(i => `<li>${i}</li>`).join('')}</ul></div>`).join('')}</div>`);
    },
    legal() {
      const doc = C.legal[qs.get('doc')] ? qs.get('doc') : 'terms';
      const d = C.legal[doc];
      setTitle(d[0]);
      return wrap(`<section class="page-hero"><p class="eyebrow">Legal</p><h1>${d[0]}</h1><p class="muted mono" style="font-size:12px">Last updated 1 December 2026</p><div class="actions">${Object.entries(C.legal).map(([k, v]) => `<a class="btn ${k === doc ? 'btn-light' : 'btn-ghost'}" href="/legal?doc=${k}">${v[0]}</a>`).join('')}</div></section>
        <div class="prose">${d[1]}</div>`);
    },

    /* ---------------- contact ---------------- */
    contact() {
      setTitle('Contact');
      const topic = qs.get('topic') || 'general';
      const TOPICS = [['general', 'General question'], ['support', 'Technical support'], ['security', 'Security report'], ['privacy', 'Privacy request']];
      const heads = { support: 'Get support', security: 'Report a security issue' };
      const html = wrap(`<section class="page-hero"><p class="eyebrow">Contact</p><h1>${heads[topic] || 'Send us a message'}</h1></section>
        <div class="grid g2" style="align-items:start">
          <form class="card form" id="contactForm" novalidate>
            <div class="grid g2"><div class="field"><label for="c-name">Name</label><input class="input" id="c-name" name="name" required autocomplete="name"></div>
            <div class="field"><label for="c-email">Email</label><input class="input" id="c-email" name="email" type="email" required autocomplete="email"></div></div>
            <div class="field"><label for="c-company">Company (optional)</label><input class="input" id="c-company" name="company" autocomplete="organization"></div>
            <div class="field"><label for="c-topic">Topic</label><select class="select" id="c-topic" name="topic">${TOPICS.map(([v, l]) => `<option value="${v}"${v === topic ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
            <div class="field"><label for="c-msg">Message</label><textarea class="textarea" id="c-msg" name="message" required minlength="10"></textarea></div>
            <p class="form-msg" id="c-out" role="status"></p>
            <button class="btn btn-accent" type="submit" style="justify-content:center">Send message</button>
          </form>
          <div class="grid">
            <div class="card"><h3>Support</h3><p>Integration help and bug reports. Check the <a href="/docs" style="text-decoration:underline">docs</a> and <a href="/status" style="text-decoration:underline">status page</a> first.</p></div>
            <div class="card"><h3>News</h3><p>Updates and announcements on X: <a href="https://x.com/usenetquill" target="_blank" rel="noopener" style="text-decoration:underline">@usenetquill</a>.</p></div>
            <div class="card"><h3>Security</h3><p>Found a vulnerability? Choose "Security report". Please do not include private keys.</p></div>
          </div>
        </div>`);
      setTimeout(() => {
        $('#contactForm').onsubmit = async e => {
          e.preventDefault();
          const out = $('#c-out'), btn = e.target.querySelector('button[type=submit]');
          btn.disabled = true; out.className = 'form-msg'; out.textContent = 'Sending…';
          try {
            const d = await api('/api/contact', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
            out.className = 'form-msg ok'; out.textContent = `Thanks, we got your message. Reference: ${d.ticket}`;
            e.target.reset(); toast('Message sent', 'ok');
          } catch (err) { out.className = 'form-msg error'; out.textContent = err.message; }
          btn.disabled = false;
        };
      });
      return html;
    },

    /* ---------------- status ---------------- */
    status() {
      setTitle('System status');
      setTimeout(loadStatus);
      return wrap(`<section class="page-hero"><p class="eyebrow">Status</p><h1>System status</h1><p class="lead">Checked by the Netquill server when you open this page. Past incidents are not recorded.</p></section>
        <div id="statusBox"><p class="empty">Checking…</p></div>`);
    }
  };

  /* ---------------- status loader ---------------- */
  async function loadStatus() {
    const box = $('#statusBox');
    try {
      const t0 = performance.now();
      const s = await api('/api/status');
      const rtt = Math.round(performance.now() - t0);
      const up = s.uptimeSec, uptime = up > 86400 ? Math.floor(up / 86400) + 'd ' + Math.floor(up % 86400 / 3600) + 'h' : up > 3600 ? Math.floor(up / 3600) + 'h ' + Math.floor(up % 3600 / 60) + 'm' : Math.floor(up / 60) + 'm ' + (up % 60) + 's';
      box.innerHTML = `<div class="status-banner${s.status === 'operational' ? '' : ' down'}"><span class="status-dot"></span><b style="font-weight:500">${s.status === 'operational' ? 'All checks passed' : 'Some checks failed'}</b><span class="muted" style="margin-left:auto;font-size:14px">Checked ${new Date().toLocaleTimeString()} · ${rtt}ms round trip</span></div>
        <div class="kpis" style="margin-top:16px">
          <div class="kpi"><small>Server uptime</small><b>${uptime}</b></div>
        </div>
        <div class="card" style="margin-top:16px">${s.components.map(c => `<div class="comp"><div><b style="font-weight:500">${c.name}</b>${c.latencyMs != null ? `<span class="muted mono" style="font-size:12px;margin-left:10px">${c.latencyMs}ms</span>` : ''}</div><span class="pill ${c.status === 'operational' ? 'ok' : 'out'}">${esc(c.status)}</span></div>`).join('')}</div>`;
    } catch (e) {
      box.innerHTML = `<div class="status-banner down"><span class="status-dot"></span><b style="font-weight:500">The API is not responding</b><span class="muted" style="margin-left:auto;font-size:14px">${esc(e.message)}</span></div>`;
    }
    clearTimeout(loadStatus.t); loadStatus.t = setTimeout(loadStatus, 10000);
  }

  /* ---------------- pricing calculator ---------------- */
  function initCalc() {
    const S = { req: 1e6, price: 0.01, cadence: 30, rate: 0.5, gas: 0.01, cps: 5, offset: 30 };
    const fields = [
      ['req', 'Paid requests per month', 10000, 50000000, 10000, v => fmt(v, 0)],
      ['price', 'Average price per request (USDC)', 0.0005, 1, 0.0005, v => '$' + fmt(v, 4)],
      ['cps', 'Counterparties you settle with', 1, 200, 1, v => fmt(v, 0)],
      ['offset', 'Share of flows that offset', 0, 90, 5, v => v + '%'],
      ['gas', 'Gas per on-chain transaction (USDC)', 0.001, 1, 0.001, v => '$' + fmt(v, 3)]
    ];
    $('#calcInputs').innerHTML = fields.map(([k, l, min, max, step, f]) => `<div class="range-row"><div class="top"><span>${l}</span><b id="v-${k}">${f(S[k])}</b></div><input type="range" id="r-${k}" min="${min}" max="${max}" step="${step}" value="${S[k]}" aria-label="${l}"></div>`).join('')
      + `<div class="range-row"><div class="top"><span>How often you settle</span></div><div class="seg" id="cad">${[['Hourly', 720], ['Daily', 30], ['Weekly', 4]].map(([l, v]) => `<button type="button" data-v="${v}" class="${v === S.cadence ? 'on' : ''}">${l}</button>`).join('')}</div></div>`;
    fields.forEach(([k, , , , , f]) => $('#r-' + k).addEventListener('input', e => { S[k] = +e.target.value; $('#v-' + k).textContent = f(S[k]); calc(); }));
    $$('#cad button').forEach(b => b.onclick = () => { S.cadence = +b.dataset.v; $$('#cad button').forEach(x => x.classList.toggle('on', x === b)); calc(); });
    function calc() {
      const volume = S.req * S.price;
      const rawGas = S.req * S.gas;
      const rawTotal = rawGas;
      const txs = Math.min(S.req, S.cadence * S.cps);
      const net = volume * (1 - S.offset / 100);
      const fee = net * S.rate / 100;
      const gas = txs * S.gas;
      const total = fee + gas;
      const saved = rawTotal - total;
      $('#calcOut').innerHTML = `<p class="muted" style="font-size:14px">Monthly payment volume: <b style="color:var(--fg)">$${fmt(volume)}</b></p>
        <div class="compare" style="margin-top:16px">
          <div class="col"><h4>One transfer per request</h4><dl><dt>On-chain transactions</dt><dd>${fmt(S.req, 0)}</dd><dt>Gas</dt><dd>$${fmt(rawGas)}</dd><dt>Fees</dt><dd>$0.00</dd><dt class="total">Monthly cost</dt><dd class="total">$${fmt(rawTotal)}</dd></dl></div>
          <div class="col us"><h4>With Netquill</h4><dl><dt>On-chain transactions</dt><dd>${fmt(txs, 0)}</dd><dt>Gas</dt><dd>$${fmt(gas)}</dd><dt>Fee (${S.rate}% of $${fmt(net, 0)} net)</dt><dd>$${fmt(fee)}</dd><dt class="total">Monthly cost</dt><dd class="total">$${fmt(total)}</dd></dl></div>
        </div>
        <div class="savings">${saved >= 0 ? `You save <b>$${fmt(saved)}</b> a month` : `Plain x402 is <b>$${fmt(-saved)}</b> cheaper at this volume`}<br><span class="muted" style="font-size:13px">${fmt(S.req, 0)} transactions become ${fmt(txs, 0)}.</span></div>
        <p class="hint">Estimate only, using the numbers you enter. The gas price is an assumption.</p>`;
    }
    calc();
  }

  /* ---------------- render ---------------- */
  const page = main.dataset.page;
  if (R[page]) {
    main.innerHTML = R[page]();
    $$('.art[data-art]', main).forEach(paintArt);
    observeReveals(main);
    const share = $('#share');
    if (share) share.onclick = () => navigator.clipboard.writeText(location.href).then(() => toast('Link copied', 'ok'));
    if (location.hash) { const t = document.getElementById(location.hash.slice(1)); if (t) setTimeout(() => t.scrollIntoView(), 50); }
  }
})();
