/* Home page only: hero rotator, payment diagram, architecture stack, ecosystem silk, rays, marquee, FAQ. */
(() => {
  const { $, $$, Silk, reduce, observeReveals, api, fmt } = window.NQ;

  /* ---------- ecosystem card silk ---------- */
  const eco = $('#silk2');
  if (eco) {
    const s2 = Silk(eco, { lines: 80, y0: -.05, drop: .6, mid: .45, k: 4.5, sp0: .25, spread: .7, amp: .08, speed: .7, mouse: false, glow: 1.6, color: [255, 210, 180], hi: [255, 90, 130] });
    new IntersectionObserver(([e]) => e.isIntersecting ? s2.play() : s2.pause()).observe(eco);
  }

  /* ---------- hero rotator ---------- */
  const words = $$('#rotator .word');
  let wi = 0;
  if (!reduce) setInterval(() => {
    const cur = words[wi]; wi = (wi + 1) % words.length; const nxt = words[wi];
    cur.classList.remove('is-active'); cur.classList.add('is-leaving');
    nxt.classList.remove('is-leaving'); nxt.classList.add('is-active');
    setTimeout(() => cur.classList.remove('is-leaving'), 900);
  }, 3200);

  /* ---------- payment diagram ---------- */
  const FLOWS = {
    raw: [
      { f: 0, t: 1, l: 'GET /resource', c: 'The agent calls a paid API with a normal HTTP request.' },
      { f: 1, t: 0, l: '402 Payment Required', c: 'The API replies with the price instead of the data.' },
      { f: 0, t: 1, l: 'Retry with a signed transfer', c: 'The agent signs a token transfer and sends the request again.' },
      { f: 1, t: 3, l: 'Broadcast the transfer on-chain', c: 'The API, or a facilitator it uses, submits that transfer on-chain before it responds.' },
      { f: 3, t: 1, l: 'Wait for confirmation', c: 'It waits for the block to confirm. That takes seconds and costs gas.', dashed: 1 },
      { f: 1, t: 0, l: '200 OK', c: 'After that, the agent gets its response.' },
      { note: '× 55 calls → 55 on-chain transactions', c: 'This happens on every request. 55 requests means 55 transactions and 55 gas fees.' }
    ],
    vx: [
      { f: 0, t: 1, l: 'GET /resource', c: 'The agent calls a paid API with a normal HTTP request.' },
      { f: 1, t: 0, l: '402 Payment Required', c: 'The API replies with the price, same as before.' },
      { f: 0, t: 1, l: 'Retry with a signed voucher', c: 'The agent signs a voucher for the new running total it owes this seller. No transfer is made.' },
      { f: 1, t: 2, l: 'Check the voucher', c: 'Netquill checks the signature, the agent key and the payer’s available collateral in the vault.' },
      { f: 2, t: 1, l: 'Voucher accepted', c: 'Netquill records the voucher. It replaces the previous one for this seller.' },
      { f: 1, t: 0, l: '200 OK', c: 'The agent gets its response. Nothing has been written on-chain.' },
      { note: '× 55 calls → nothing on-chain', c: 'After 55 requests there are still no on-chain transactions, only one latest voucher per seller.' },
      { self: 2, l: 'Net both directions', c: 'If the seller also owes the payer, the two totals cancel out and only the difference is left.' },
      { f: 2, t: 3, l: 'One settlement on-chain', c: 'Anyone with the voucher settles it with one transaction instead of 55. The vault pays the seller.' }
    ]
  };
  const rowsEl = $('#dgRows'), countEl = $('#dgCount'), capEl = $('#dgCap'), numEl = $('#dgNum'), statsEl = $('#stats');
  let mode = 'raw', step = 0;
  const pct = i => 12.5 + i * 25;
  const pad = n => String(n).padStart(2, '0');
  function build() {
    rowsEl.innerHTML = '';
    FLOWS[mode].forEach((s, i) => {
      const row = document.createElement('div');
      row.className = 'dg-row';
      if (s.note) {
        row.classList.add('note');
        row.innerHTML = `<div class="dg-label" style="left:50%"><em>${pad(i + 1)}</em>${s.note}</div>`;
      } else if (s.self != null) {
        row.classList.add('self');
        row.innerHTML = `<div class="loop" style="left:${pct(s.self)}%"></div><div class="dg-label" style="left:calc(${pct(s.self)}% + 36px);top:12px"><em>${pad(i + 1)}</em>${s.l}</div>`;
      } else {
        const a = Math.min(s.f, s.t), b = Math.max(s.f, s.t);
        if (s.t < s.f) row.classList.add('rev');
        if (s.dashed) row.classList.add('dashed');
        row.innerHTML = `<div class="dg-label" style="left:${(pct(a) + pct(b)) / 2}%"><em>${pad(i + 1)}</em>${s.l}</div><div class="dg-arrow" style="left:${pct(a)}%;width:${pct(b) - pct(a)}%"></div>`;
      }
      rowsEl.appendChild(row);
    });
    statsEl.className = 'stats ' + mode;
    render();
  }
  function render() {
    const rows = $$('.dg-row', rowsEl), flow = FLOWS[mode];
    rows.forEach((r, i) => { r.classList.toggle('shown', i <= step); r.classList.toggle('current', i === step); });
    countEl.textContent = `${pad(step + 1)} / ${pad(flow.length)}`;
    numEl.textContent = pad(step + 1);
    capEl.classList.add('swap');
    setTimeout(() => { capEl.textContent = flow[step].c; capEl.classList.remove('swap'); }, 180);
  }
  function advance() {
    if (step < FLOWS[mode].length - 1) { step++; render(); }
    else if (mode === 'raw') setMode('vx');
    else { step = 0; render(); }
  }
  function setMode(m) {
    mode = m; step = 0;
    $$('.dg-tab').forEach(t => { const on = t.dataset.mode === m; t.classList.toggle('is-on', on); t.setAttribute('aria-selected', on); });
    build();
  }
  $('#diagram').addEventListener('click', e => {
    const tab = e.target.closest('.dg-tab');
    if (tab) { e.stopPropagation(); setMode(tab.dataset.mode); return; }
    advance();
  });
  $('#diagram').addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') { e.preventDefault(); advance(); }
  });
  build();

  /* ---------- architecture stack ---------- */
  const slabs = $$('.slab'), labels = $$('#stackLabels li'), steps = $$('.arch-step');
  const LAYER_SETS = { 0: [0, 1], 1: [1], 2: [2], 3: [3] };
  function activate(stepEl) {
    steps.forEach(s => s.classList.toggle('active', s === stepEl));
    const on = LAYER_SETS[stepEl.dataset.layer];
    slabs.forEach(s => s.classList.toggle('on', on.includes(+s.dataset.i)));
    labels.forEach(l => l.classList.toggle('on', on.includes(+l.dataset.i)));
  }
  const archIO = new IntersectionObserver(es => es.forEach(e => e.isIntersecting && activate(e.target)), { rootMargin: '-45% 0px -45% 0px' });
  steps.forEach(s => archIO.observe(s));
  activate(steps[0]);

  /* ---------- customer rays ---------- */
  const rays = $('#rays');
  if (rays) {
    let html = `<defs>
      <linearGradient id="rayG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3e8" stop-opacity=".9"/><stop offset=".5" stop-color="#ff9a6a" stop-opacity=".35"/><stop offset="1" stop-color="#ff4f8b" stop-opacity="0"/></linearGradient>
      <radialGradient id="apex"><stop offset="0" stop-color="#fff"/><stop offset=".3" stop-color="#ffb07a" stop-opacity=".8"/><stop offset="1" stop-color="#ff4f8b" stop-opacity="0"/></radialGradient></defs>`;
    const N = 64;
    for (let i = 0; i < N; i++) {
      const k = i / (N - 1);
      const x2 = 400 + (k - .5) * 2 * 330 * (0.6 + .4 * Math.abs(k - .5) * 2);
      const y2 = 250 - Math.pow(Math.abs(k - .5) * 2, 2) * 70;
      html += `<line x1="400" y1="8" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="url(#rayG)" stroke-width=".7" opacity="${(.25 + .75 * (1 - Math.abs(k - .5) * 2)).toFixed(2)}"/>`;
    }
    for (let i = 0; i < 9; i++) {
      const k = Math.random();
      const x2 = 400 + (k - .5) * 2 * 330, y2 = 250 - Math.pow(Math.abs(k - .5) * 2, 2) * 70;
      html += `<line class="spark" x1="400" y1="8" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#ffc59a" stroke-width="1.2" stroke-linecap="round" pathLength="100" stroke-dasharray="6 94" style="animation-delay:${(i * .55).toFixed(2)}s"/>`;
    }
    html += `<circle cx="400" cy="8" r="26" fill="url(#apex)"/><circle cx="400" cy="8" r="2.5" fill="#fff"/>`;
    rays.innerHTML = html;
  }

  /* ---------- marquee ---------- */
  const mq = $('#marquee');
  if (mq) mq.innerHTML += mq.innerHTML.replace(/<span class="logo/g, '<span aria-hidden="true" class="logo');

  /* ---------- FAQ ---------- */
  const FAQ = [
    ['Is it live?', 'The vault contract has been on Elysium mainnet since 1 December 2026. It is new and has not been audited. The On-chain tab in the dashboard shows which network it is connected to.'],
    ['Has the contract been audited?', 'No. That is why deposits are capped at 1,000 USDC per account and 20,000 USDC in total. A bug could still lose the money in the vault, so only deposit what you can afford to lose.'],
    ['Does collateral earn interest?', 'No. USDC stays in the vault contract and earns nothing.'],
    ['Who controls the money?', 'The vault contract holds it. It pays out only against a voucher signed by you or a key you authorised, or when you withdraw. The owner, a 2-of-2 Safe, can change the fee (up to 1%), the withdrawal delay and the deposit caps, and can pause new deposits. It cannot move your funds.'],
    ['What is a voucher?', 'A signed message stating the total you owe one seller so far. A newer voucher replaces the old one, so using an old voucher again pays nothing.'],
    ['Can a seller end up unpaid?', 'Yes, it is possible. Netquill checks a payer’s collateral before accepting a voucher, but the contract pays only from collateral that is still there. Sellers should settle regularly.'],
    ['How does netting lower costs?', 'If you owe someone 40 and they owe you 27, one transaction moves 13. The other 27 cancels out.'],
    ['What does it cost?', 'The seller pays 0.5% of what is settled. There is no fee per request. Deposits and withdrawals cost gas in HYPE.'],
    ['Which token and network?', 'USDC on Elysium, chain ID 99901.'],
    ['How do withdrawals work?', 'You request a withdrawal, wait 24 hours, then finalise it. During that time sellers can still claim what you owe them, so you may receive less than you requested.'],
    ['Does it work with any x402 client?', 'It follows the x402 flow but uses its own scheme, netquill-evm. Your client has to support that scheme. Our SDK does.']
  ];
  const faqEl = $('#faqList');
  FAQ.forEach(([q, a], i) => {
    const d = document.createElement('div');
    d.className = 'qa reveal'; d.style.setProperty('--d', (i * .03) + 's');
    d.innerHTML = `<button aria-expanded="false"><span>${q}</span><i class="chev"></i></button><div class="qa-a"><div><p>${a}</p></div></div>`;
    d.querySelector('button').addEventListener('click', () => {
      const open = d.classList.toggle('open');
      d.querySelector('button').setAttribute('aria-expanded', open);
    });
    faqEl.appendChild(d);
  });
  observeReveals(faqEl);
})();
