/* Shared by every page: layout, background, navigation, theme, helpers. */
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* ---------- site config: edit these when you have real accounts ---------- */
  const CONFIG = {
    social: {
      github: 'https://github.com/usenetquill/usenetquill_com',
      x: 'https://x.com/usenetquill',
      linkedin: ''  // e.g. 'https://www.linkedin.com/company/your-company'
    }
  };

  /* ---------- theme (applied before paint by the inline snippet in <head>) ---------- */
  const getTheme = () => document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  function setTheme(t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('nq-theme', t); } catch {}
  }

  /* ---------- layout ---------- */
  const SOLUTIONS = [
    ['api-providers', 'API providers', 'Charge per request, get paid in USDC'],
    ['agent-builders', 'Agent builders', 'Let an agent pay from a capped balance']
  ];
  const LOGO = `<svg class="brand-mark" viewBox="0 0 40 40" aria-hidden="true">
    <defs><mask id="nibcut"><rect width="40" height="40" fill="#fff"/><path d="M20 13.6l3.4 4.4-3.4 4.4-3.4-4.4z" fill="#000"/></mask></defs>
    <g mask="url(#nibcut)">
      <path d="M18.5 2.8C12.3 7.6 8.2 13.6 8.6 21L18.5 22.5Z" fill="#ffc35c"/>
      <path d="M8.6 21L20 38L18.5 22.5Z" fill="#e9852a"/>
      <path d="M21.5 2.8C27.7 7.6 31.8 13.6 31.4 21L21.5 22.5Z" fill="#ff6f9c"/>
      <path d="M31.4 21L20 38L21.5 22.5Z" fill="#c8336a"/>
    </g></svg>`;

  const header = `
  <header class="nav" id="nav">
    <div class="nav-inner">
      <a href="/" class="brand" aria-label="Netquill home">${LOGO}<span>Netquill</span></a>
      <nav class="menu" aria-label="Primary">
        <div class="dd">
          <button class="dd-btn" aria-haspopup="true">Solutions <i class="chev"></i></button>
          <div class="dd-panel wide">
            ${SOLUTIONS.slice(0, 8).map(([s, t, d]) => `<a href="/solution?s=${s}"><b>${t}</b><small>${d}</small></a>`).join('')}
          </div>
        </div>
        <div class="dd">
          <button class="dd-btn" aria-haspopup="true">Developers <i class="chev"></i></button>
          <div class="dd-panel">
            <a href="/developers"><b>How it works</b><small>The four steps, explained</small></a>
            <a href="/docs"><b>Documentation</b><small>Guides, SDK and API reference</small></a>
            <a href="/status"><b>API status</b><small>Current server status</small></a>
            <a href="/changelog"><b>Changelog</b><small>What changed in each release</small></a>
          </div>
        </div>
        <a href="/apis" class="menu-link">APIs</a>
        <a href="/pricing" class="menu-link">Pricing</a>
      </nav>
      <div class="nav-cta" id="navCta">
        <a href="/contact" class="btn btn-ghost">Contact</a>
        <a href="/app#signup" class="btn btn-light">Open dashboard</a>
      </div>
      <button class="burger" aria-label="Open menu" aria-expanded="false"><span></span><span></span></button>
    </div>
  </header>`;

  const col = (title, links) => `<div><h5>${title}</h5>${links.map(([t, h]) => `<a href="${h}">${t}</a>`).join('')}</div>`;
  const socials = [
    `<button type="button" id="themeToggle" aria-label="Switch colour theme" title="Switch theme"><svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg></button>`,
    `<a href="/contact" aria-label="Contact us" title="Contact us"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg></a>`,
    CONFIG.social.github && `<a href="${CONFIG.social.github}" target="_blank" rel="noopener" aria-label="GitHub"><svg viewBox="0 0 24 24"><path d="M9 19c-4 1.5-4-2-6-2.5M15 21v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12 12 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/></svg></a>`,
    CONFIG.social.linkedin && `<a href="${CONFIG.social.linkedin}" target="_blank" rel="noopener" aria-label="LinkedIn"><svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8 11v5M8 8v.01M12 16v-5M16 16v-3a2 2 0 0 0-4 0"/></svg></a>`,
    CONFIG.social.x && `<a href="${CONFIG.social.x}" target="_blank" rel="noopener" aria-label="Netquill on X" title="Netquill on X"><svg viewBox="0 0 24 24"><path d="M4 4h4.5L20 20h-4.5z"/><path d="M4 20l6.6-7.3M20 4l-6.4 7"/></svg></a>`
  ].filter(Boolean).join('');

  const footer = `
  <footer class="footer">
    <div class="dots dots-l" aria-hidden="true"></div>
    <div class="dots dots-r" aria-hidden="true"></div>
    <div class="wrap">
      <div class="foot-grid">
        ${col('Solutions', SOLUTIONS.map(([s, t]) => [t, '/solution?s=' + s]))}
        ${col('Product', [['APIs', '/apis'], ['How it works', '/developers'], ['Pricing', '/pricing'], ['Dashboard', '/app'], ['System status', '/status']])}
        ${col('Developers', [['Documentation', '/docs'], ['Quickstart', '/docs#quickstart'], ['API reference', '/docs#api'], ['SDK', '/docs#sdk'], ['Changelog', '/changelog']])}
        ${col('Company', [['About', '/about'], ['Contact', '/contact'], ['Get support', '/contact?topic=support']])}
        ${col('Legal', [['Terms', '/legal?doc=terms'], ['Privacy', '/legal?doc=privacy'], ['Restricted businesses', '/legal?doc=restricted'], ['Sitemap', '/sitemap.xml']])}
      </div>
      <div class="foot-bottom">
        <span>Netquill &copy; ${new Date().getFullYear()}</span>
        <div class="socials">${socials}</div>
      </div>
    </div>
  </footer>`;

  const bg = `<div class="bg-fixed" aria-hidden="true"><canvas id="silk"></canvas><div class="bg-vignette"></div></div>
    <div class="guides" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div>`;

  document.body.insertAdjacentHTML('afterbegin', bg + header);
  if (!document.body.hasAttribute('data-no-footer')) {
    const main = $('main');
    (main || document.body).insertAdjacentHTML('afterend', footer);
  }
  document.body.insertAdjacentHTML('beforeend', `<button class="to-top" id="toTop" aria-label="Back to top"><svg viewBox="0 0 24 24"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button><div class="toasts" id="toasts" aria-live="polite"></div>`);

  // highlight current nav item
  const here = location.pathname.replace(/\.html$/, '').replace(/\/$/, '') || '/';
  $$('.nav a, .footer a').forEach(a => {
    const p = a.getAttribute('href').split(/[?#]/)[0].replace(/\.html$/, '');
    if (p && p !== '/' && p === here) a.classList.add('is-current');
  });

  /* ---------- silk background ---------- */
  function Silk(canvas, opts) {
    const ctx = canvas.getContext('2d');
    let W = 0, H = 0, dpr = 1, running = true, raf = 0, mx = 0, my = 0, tmx = 0, tmy = 0;
    const o = Object.assign({
      lines: 90, step: 10, speed: 1, color: [255, 196, 150], hi: [255, 120, 110],
      y0: -0.1, drop: 0.62, mid: .55, k: 5, sp0: .1, spread: .8, amp: 0.05, glow: 1, mouse: true
    }, opts);
    function resize() {
      dpr = Math.min(devicePixelRatio || 1, 1.5);
      const r = canvas.getBoundingClientRect();
      W = r.width; H = r.height;
      canvas.width = W * dpr; canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (reduce) frame(8000);
    }
    resize();
    addEventListener('resize', resize);
    if (o.mouse) addEventListener('pointermove', e => { tmx = e.clientX / innerWidth - .5; tmy = e.clientY / innerHeight - .5; });

    function frame(ts) {
      const light = getTheme() === 'light';
      const t = ts / 1000 * o.speed;
      mx += (tmx - mx) * .04; my += (tmy - my) * .04;
      ctx.clearRect(0, 0, W, H);
      ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';
      const g = ctx.createLinearGradient(0, 0, W, 0);
      const [r, gg, b] = light ? [150, 90, 60] : o.color, [hr, hg, hb] = light ? [200, 60, 100] : o.hi;
      g.addColorStop(0, `rgba(${r},${gg},${b},.35)`);
      g.addColorStop(.45, `rgba(${r},${gg},${b},.75)`);
      g.addColorStop(.68, light ? 'rgba(120,60,40,1)' : 'rgba(255,240,225,1)');
      g.addColorStop(.85, `rgba(${hr},${hg},${hb},.9)`);
      g.addColorStop(1, `rgba(${hr},${hg},${hb},.4)`);
      ctx.strokeStyle = g;
      const N = o.lines;
      for (let i = 0; i < N; i++) {
        const s = i / (N - 1);
        ctx.globalAlpha = (Math.pow(1 - s, 1.7) * .55 + .08) * o.glow * (light ? .5 : 1);
        ctx.lineWidth = i < 3 ? 1.6 : .8;
        ctx.beginPath();
        for (let x = -40; x <= W + 40; x += o.step) {
          const u = x / W, iu = 1 - u;
          const sig = 1 / (1 + Math.exp(-(u - o.mid) * o.k));
          const yc = H * (o.y0 + o.drop * (1 - sig)) + my * 30;
          const sp = H * (o.sp0 + o.spread * iu) * s;
          const wave = Math.sin(u * 3.1 + t * .35 + s * 2.4 + mx * 1.2) * H * o.amp * (.4 + s)
                     + Math.sin(u * 7.3 - t * .27 + s * 5.1) * H * .008;
          x === -40 ? ctx.moveTo(x, yc + sp + wave) : ctx.lineTo(x, yc + sp + wave);
        }
        ctx.stroke();
      }
      if (!light) {
        ctx.globalAlpha = .18 * o.glow;
        const bloom = ctx.createRadialGradient(W * .68, H * .12, 0, W * .68, H * .12, W * .45);
        bloom.addColorStop(0, `rgba(${hr},${hg},${hb},.55)`);
        bloom.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = bloom; ctx.fillRect(0, 0, W, H);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      if (running && !reduce) raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
    return {
      pause() { running = false; cancelAnimationFrame(raf); },
      play() { if (!running) { running = true; raf = requestAnimationFrame(frame); } },
      redraw() { if (reduce) frame(8000); }
    };
  }

  const silkEl = $('#silk');
  const silk = Silk(silkEl, {});
  const fadeMax = document.body.dataset.bg === 'quiet' ? .85 : .72;
  if (document.body.dataset.bg === 'quiet') silkEl.style.opacity = '.35';
  const onScrollSilk = () => {
    if (document.body.dataset.bg === 'quiet') return;
    silkEl.style.opacity = (1 - Math.min(scrollY / innerHeight, 1) * fadeMax).toFixed(3);
  };
  addEventListener('scroll', onScrollSilk, { passive: true }); onScrollSilk();
  document.addEventListener('visibilitychange', () => document.hidden ? silk.pause() : silk.play());

  /* ---------- nav, burger, to-top, theme ---------- */
  const nav = $('#nav'), toTop = $('#toTop');
  const onScroll = () => {
    nav.classList.toggle('scrolled', scrollY > 30);
    toTop.classList.toggle('show', scrollY > innerHeight * .8);
  };
  addEventListener('scroll', onScroll, { passive: true }); onScroll();
  toTop.addEventListener('click', () => scrollTo({ top: 0, behavior: 'smooth' }));
  const burger = $('.burger');
  burger.addEventListener('click', () => burger.setAttribute('aria-expanded', nav.classList.toggle('open')));
  // touch devices: open dropdowns on tap
  $$('.dd-btn').forEach(b => b.addEventListener('click', () => b.parentElement.classList.toggle('tap-open')));
  const tt = $('#themeToggle');
  if (tt) tt.addEventListener('click', () => { setTheme(getTheme() === 'light' ? 'dark' : 'light'); silk.redraw(); toast(getTheme() === 'light' ? 'Light theme on' : 'Dark theme on'); });

  // signed-in users see "Dashboard" instead of the sign-up CTA
  fetch('/api/me', { credentials: 'same-origin' }).then(r => r.ok ? r.json() : null).then(d => {
    if (!d || !d.user) return;
    const cta = $('#navCta');
    if (cta) cta.innerHTML = `<a href="/docs" class="btn btn-ghost">Docs</a><a href="/app" class="btn btn-light">Dashboard</a>`;
  }).catch(() => {});

  /* ---------- reveal on scroll ---------- */
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }), { threshold: .12, rootMargin: '0px 0px -40px 0px' });
  const observeReveals = (root = document) => $$('.reveal:not(.in)', root).forEach(el => io.observe(el));
  observeReveals();

  /* ---------- toast ---------- */
  function toast(msg, type = 'info') {
    const el = document.createElement('div');
    el.className = 'toast ' + type; el.textContent = msg;
    $('#toasts').appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 400); }, 3200);
  }

  /* ---------- api helper ---------- */
  async function api(path, { method = 'GET', body } = {}) {
    const r = await fetch(path, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    let data = {};
    try { data = await r.json(); } catch {}
    if (!r.ok) { const e = new Error(data.error || ('Request failed (' + r.status + ')')); e.status = r.status; e.data = data; throw e; }
    return data;
  }

  /* ---------- painterly cover art (used by blog cards and posts) ---------- */
  const PALETTES = [
    { bg: ['#1c0d22', '#3b1030'], blobs: ['#ffb03a', '#ff6a3d', '#ff4f8b', '#ffe2a8'], seed: 3 },
    { bg: ['#0e1024', '#26103a'], blobs: ['#ffcf6a', '#ff7e5f', '#c74bff', '#ffe9c7'], seed: 11 },
    { bg: ['#25110a', '#4a1a12'], blobs: ['#ff9d2e', '#ffd36e', '#ff4f6d', '#7a2bd6'], seed: 21 },
    { bg: ['#0f1a1a', '#2b1420'], blobs: ['#ff6a8a', '#ffb03a', '#ffe6b0', '#ff3d6e'], seed: 37 }
  ];
  let artCount = 0;
  function paintArt(el) {
    const i = +el.dataset.art % PALETTES.length, p = PALETTES[i], uid = 'a' + (artCount++);
    let rnd = p.seed;
    const r = () => (rnd = (rnd * 9301 + 49297) % 233280) / 233280;
    const ox = 110 + r() * 180, oy = 60 + r() * 70, horizon = 150 + r() * 40;
    let strokes = '';
    for (let k = 0; k < 170; k++) {
      const x = r() * 420 - 10, y = r() * 260 - 5;
      const dx = x - ox, dy = y - oy, d = Math.hypot(dx, dy) + 1;
      const sky = y < horizon;
      const ang = sky ? Math.atan2(dy, dx) + Math.PI / 2 + Math.sin(d / 28) * .6 : Math.sin(x / 40 + y / 25) * .5;
      const len = 8 + r() * (sky ? 22 : 30);
      const x2 = x + Math.cos(ang) * len, y2 = y + Math.sin(ang) * len;
      const cx = (x + x2) / 2 + Math.cos(ang + 1.57) * len * .25, cy = (y + y2) / 2 + Math.sin(ang + 1.57) * len * .25;
      const c = sky ? p.blobs[(k % 3 === 0) ? 2 : (k % 5 === 0 ? 3 : 1)] : p.blobs[k % 2 ? 0 : 2];
      strokes += `<path d="M${x.toFixed(1)} ${y.toFixed(1)}Q${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}" stroke="${c}" stroke-width="${(3 + r() * 7).toFixed(1)}" stroke-linecap="round" fill="none" opacity="${(.35 + r() * .55).toFixed(2)}"/>`;
    }
    for (let ring = 5; ring >= 1; ring--) strokes += `<circle cx="${ox}" cy="${oy}" r="${ring * 11}" fill="none" stroke="${p.blobs[ring % 2 ? 3 : 0]}" stroke-width="7" stroke-dasharray="${14 + ring * 3} 6" opacity="${(.95 - ring * .12).toFixed(2)}"/>`;
    strokes += `<circle cx="${ox}" cy="${oy}" r="12" fill="${p.blobs[3]}"/>`;
    el.innerHTML = `<svg viewBox="0 0 400 250" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="bg${uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.bg[0]}"/><stop offset="1" stop-color="${p.bg[1]}"/></linearGradient>
        <filter id="paint${uid}" x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="2" seed="${p.seed}" result="n"/>
          <feDisplacementMap in="SourceGraphic" in2="n" scale="10" xChannelSelector="R" yChannelSelector="G" result="d"/>
          <feGaussianBlur in="d" stdDeviation=".4" result="b"/>
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="${p.seed + 2}" result="grain"/>
          <feColorMatrix in="grain" type="saturate" values="0" result="g2"/>
          <feComposite in="b" in2="g2" operator="arithmetic" k1="0" k2="1" k3=".08" k4="-.03"/>
        </filter>
      </defs>
      <rect width="400" height="250" fill="url(#bg${uid})"/>
      <g filter="url(#paint${uid})">${strokes}</g></svg>`;
  }
  $$('.art[data-art]').forEach(paintArt);

  /* ---------- copy buttons for code blocks ---------- */
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-copy]');
    if (!b) return;
    const target = b.dataset.copy ? $(b.dataset.copy) : b.closest('.code')?.querySelector('pre');
    navigator.clipboard.writeText((target || b).innerText).then(() => toast('Copied to clipboard')).catch(() => toast('Copy failed', 'error'));
  });

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n, d = 2) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

  window.NQ = { $, $$, api, toast, esc, fmt, paintArt, observeReveals, Silk, SOLUTIONS, reduce, CONFIG };
})();
