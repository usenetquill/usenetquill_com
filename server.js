/*
 * Netquill server (Node 18+, one dependency: ethers).
 *
 *   - serves the website
 *   - accounts and sessions (scrypt-hashed passwords, HttpOnly cookie)
 *   - x402 paid endpoints: vouchers are checked in chain.js, Netquill's own APIs are in services.js,
 *     and sellers' APIs are called through upstream.js
 *
 * NQ_DEMO=off is the live mode: real money only. Every simulated feature below (test wallet, interest,
 * clearing cycles, simulated chain) is then switched off and only exists for local development.
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Load .env (KEY=VALUE lines) without extra dependencies. Real environment variables win.
try {
  for (const line of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch {}

const PORT = Number(process.env.PORT) || 5173;
// Behind a reverse proxy (Caddy/Nginx) set HOST=127.0.0.1 so the app is not reachable directly.
const HOST = process.env.HOST || undefined;
// Public address of the site, e.g. https://netquill.io. Used for sitemap/robots and secure cookies.
const PUBLIC_URL = (process.env.NQ_PUBLIC_URL || '').replace(/\/$/, '');
const LIVE = process.env.NQ_DEMO === 'off'; // real money only: every simulated feature is off
const SECURE_COOKIE = PUBLIC_URL.startsWith('https://') ? '; Secure' : '';
const ROOT = path.join(__dirname, 'public');
const DB_FILE = path.join(__dirname, 'data', 'db.json');
const YEAR = 365 * 24 * 3600;
const APY = 0.05;
const RATE = 0.005;          // 0.5% of net settled volume
const GAS = 0.01;            // USDC per simulated on-chain tx
const GRACE_MS = 20_000;     // withdrawal grace period
const FAUCET_AMOUNT = 1000;
const STARTED = Date.now();
const { createChains } = require('./chain');
const { createServices } = require('./services');
const upstream = require('./upstream');
let apis = null; // Netquill's own paid APIs (live mode only)
let chain = null; // on-chain mode (NetquillVault on one or more networks), enabled with NQ_DEPLOYMENTS

/* ------------------------------------------------------------------ db */
let db;
function freshDb() {
  return {
    secret: crypto.randomBytes(32).toString('hex'),
    users: {}, sessions: {}, parties: {}, guarantees: [], settlements: [],
    chain: { height: 1, txs: [] }, contacts: []
  };
}
function load() {
  try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); }
  catch { db = freshDb(); }
  seedParties();
  save();
}
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
    fs.writeFileSync(DB_FILE + '.tmp', JSON.stringify(db));
    fs.renameSync(DB_FILE + '.tmp', DB_FILE);
  }, 50);
}

/* Seeded counterparties: each sells an API and also runs an agent that buys from users. */
const SERVICES = {
  weather: { party: 'p_skycast', name: 'Skycast Weather', price: 0.002, desc: 'Current weather for a city' },
  search:  { party: 'p_lexa', name: 'Lexa Search', price: 0.004, desc: 'Web search results' },
  images:  { party: 'p_pixelforge', name: 'Pixelforge Images', price: 0.02, desc: 'Generate a small image' }
};
function seedParties() {
  for (const s of Object.values(SERVICES)) {
    if (db.parties[s.party]) continue;
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    db.parties[s.party] = {
      id: s.party, name: s.name,
      publicJwk: publicKey.export({ format: 'jwk' }),
      privatePem: privateKey.export({ format: 'pem', type: 'pkcs8' })
    };
  }
}

/* ------------------------------------------------------------- helpers */
const id = (p) => p + '_' + crypto.randomBytes(8).toString('hex');
const round = (n) => Math.round(n * 1e6) / 1e6;
const now = () => Date.now();

function canonical(g) {
  const keys = ['scheme', 'version', 'payer', 'keyId', 'recipient', 'amount', 'asset', 'requestId', 'resource', 'timestamp'];
  return JSON.stringify(keys.map(k => [k, g[k]]));
}
function certify(g, sig) {
  return crypto.createHmac('sha256', db.secret).update(canonical(g) + '.' + sig).digest('hex');
}
function verifySig(jwk, g, sigB64) {
  try {
    const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    return crypto.verify('sha256', Buffer.from(canonical(g)), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sigB64, 'base64'));
  } catch { return false; }
}
function chainTx(type, from, to, amount, uid, meta = {}) {
  db.chain.height += 1;
  const tx = {
    hash: '0x' + crypto.createHash('sha256').update(db.secret + db.chain.height + type + now()).digest('hex'),
    block: db.chain.height, type, from, to, amount: round(amount), gas: GAS, at: now(), uid, ...meta
  };
  db.chain.txs.push(tx);
  if (db.chain.txs.length > 5000) db.chain.txs.shift();
  return tx;
}
function accrue(u) {
  const t = now();
  const dt = (t - (u.lastAccrual || t)) / 1000;
  if (dt > 0 && u.collateral > 0) {
    const y = u.collateral * APY * dt / YEAR;
    u.collateral += y; u.yieldEarned = (u.yieldEarned || 0) + y;
  }
  u.lastAccrual = t;
}
function locked(uidOrParty) {
  return db.guarantees.filter(g => g.status === 'open' && g.payer === uidOrParty).reduce((s, g) => s + g.amount, 0);
}
function pendingOut(u) { return (u.withdrawals || []).filter(w => w.status === 'pending').reduce((s, w) => s + w.amount, 0); }
function available(u) { return Math.max(0, u.collateral - locked(u.id) - pendingOut(u)); }
function partyName(pid) {
  if (db.parties[pid]) return db.parties[pid].name;
  if (db.users[pid]) return db.users[pid].name || db.users[pid].email;
  return pid;
}
function publicUser(u) {
  accrue(u);
  return {
    id: u.id, email: u.email, name: u.name, createdAt: u.createdAt,
    wallet: round(u.wallet), collateral: round(u.collateral), locked: round(locked(u.id)),
    pendingWithdrawals: round(pendingOut(u)), available: round(available(u)),
    yieldEarned: round(u.yieldEarned || 0), apy: APY, cycle: u.cycle,
    seller: u.seller, keys: u.keys.map(k => ({ id: k.id, label: k.label, createdAt: k.createdAt, publicJwk: k.jwk })),
    withdrawals: u.withdrawals || [], graceMs: GRACE_MS, rate: RATE, gas: GAS
  };
}

/* -------------------------------------------------------------- http */
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.xml': 'application/xml', '.txt': 'text/plain' };

function send(res, code, body, headers = {}) {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(code, { 'Content-Type': isObj ? 'application/json' : 'text/plain', 'Cache-Control': 'no-store', ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
}
const fail = (res, code, error) => send(res, code, { error });

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 1e5) { reject(new Error('too large')); req.destroy(); } });
    req.on('end', () => { try { const v = data ? JSON.parse(data) : {}; if (!v || typeof v !== 'object' || Array.isArray(v)) throw 0; resolve(v); } catch { reject(new Error('invalid json')); } });
  });
}
function cookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(p => p[0]).map(([k, ...v]) => { const raw = v.join('='); try { return [k, decodeURIComponent(raw)]; } catch { return [k, raw]; } }));
}
/* Attempt limits, kept in memory. Behind our proxy the client address is in X-Real-IP. */
const hits = new Map();
setInterval(() => { const t = now(); for (const [k, h] of hits) if (h.until < t) hits.delete(k); }, 60_000).unref();
const clientIp = (req) => (HOST === '127.0.0.1' && req.headers['x-real-ip']) || req.socket.remoteAddress || '?';
function over(key, max) { const h = hits.get(key); return !!h && h.until > now() && h.n >= max; }
function hit(key, ms) { const h = hits.get(key); if (h && h.until > now()) h.n++; else hits.set(key, { n: 1, until: now() + ms }); }
const MIN15 = 15 * 60_000, HOUR = 60 * 60_000;
const TOO_MANY = 'Too many attempts. Try again in 15 minutes.';
function checkPass(u, pw) {
  const a = Buffer.from(hashPass(String(pw || '').slice(0, 200), u.salt), 'hex'), b = Buffer.from(u.pass, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
/* Password check for a signed-in user, with its own limit. */
function checkPassword(req, u, pw) {
  const k = 'pw:' + u.id;
  if (over(k, 6)) return false;
  if (checkPass(u, pw)) return true;
  hit(k, MIN15); return false;
}
function sessionUser(req) {
  const tok = cookies(req).nq_sess;
  const s = tok && db.sessions[tok];
  if (!s || s.exp < now()) return null;
  return db.users[s.uid] || null;
}
function hashPass(pw, salt) { return crypto.scryptSync(pw, salt, 64).toString('hex'); }

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
};

/* Link previews and search engines: every page gets Open Graph tags built from its own title and description. */
function withMeta(html, page) {
  const title = (/<title>(.*?)<\/title>/.exec(html) || [])[1] || 'Netquill', desc = (/name="description" content="([^"]*)"/.exec(html) || [])[1] || '';
  const link = PUBLIC_URL + (page === 'index' ? '/' : '/' + page);
  const tags = [`<meta property="og:type" content="website" />`, `<meta property="og:site_name" content="Netquill" />`, `<meta property="og:title" content="${title}" />`, `<meta property="og:description" content="${desc}" />`,
    `<meta property="og:image" content="${PUBLIC_URL}/og.png" />`, `<meta name="twitter:card" content="summary_large_image" />`, `<meta name="twitter:site" content="@usenetquill" />`];
  // these show a different document per query string, so they have no single address
  if (!['solution', 'legal', '404'].includes(page)) tags.push(`<meta property="og:url" content="${link}" />`, `<link rel="canonical" href="${link}" />`);
  if (page === 'app' || page === '404') tags.push('<meta name="robots" content="noindex" />');
  return html.replace('</head>', tags.join('\n') + '\n</head>');
}

function serveStatic(req, res, pathname) {
  let p; try { p = decodeURIComponent(pathname); } catch { return fail(res, 400, 'Bad address'); }
  if (p.includes('\0')) return fail(res, 400, 'Bad address');
  if (p.endsWith('/')) p += 'index.html';
  let file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT)) return fail(res, 403, 'forbidden');
  if (!path.extname(file) && fs.existsSync(file + '.html')) file += '.html';
  fs.readFile(file, (err, buf) => {
    if (err) {
      return fs.readFile(path.join(ROOT, '404.html'), (e2, b2) => {
        res.writeHead(404, { 'Content-Type': MIME['.html'] }); res.end(e2 ? 'Not found' : b2);
      });
    }
    const base = path.basename(file);
    if (PUBLIC_URL && (base === 'sitemap.xml' || base === 'robots.txt')) buf = Buffer.from(buf.toString('utf8').split('https://netquill.example').join(PUBLIC_URL));
    if (PUBLIC_URL && path.extname(file) === '.html') buf = Buffer.from(withMeta(buf.toString('utf8'), base.slice(0, -5)));
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', ...SECURITY_HEADERS });
    res.end(buf);
  });
}

/* ------------------------------------------------------- x402 sellers */
function resolveService(name) {
  if (LIVE) { const s = apis && apis.get(name); if (s) return s; if (SERVICES[name]) return null; }
  if (SERVICES[name]) return { ...SERVICES[name], recipient: SERVICES[name].party };
  const m = /^u-(u_[a-f0-9]+)$/.exec(name);
  if (m && Object.prototype.hasOwnProperty.call(db.users, m[1]) && db.users[m[1]].seller.enabled && (!LIVE || db.users[m[1]].seller.upstream)) {
    const u = db.users[m[1]];
    return { party: u.id, recipient: u.id, name: u.seller.name || (LIVE ? 'Netquill seller' : u.name + "'s API"), price: u.seller.price, desc: LIVE ? 'API of a Netquill seller' : 'Your own paid endpoint', upstream: u.seller.upstream, upstreamKey: u.seller.upstreamKey };
  }
  return null;
}
function serviceData(name, url, svc) {
  const q = (k, d) => url.searchParams.get(k) || d;
  if (name === 'weather') {
    const city = q('city', 'Jakarta');
    const seed = [...city].reduce((s, c) => s + c.charCodeAt(0), 0);
    return { city, tempC: 18 + (seed % 15) + Math.round(Math.random() * 3), humidity: 40 + (seed % 50), condition: ['Clear', 'Cloudy', 'Light rain', 'Thunderstorm', 'Windy'][seed % 5], observedAt: new Date().toISOString() };
  }
  if (name === 'search') {
    const query = q('q', 'agent payments');
    return { query, results: [1, 2, 3].map(i => ({ rank: i, title: `${query} — result ${i}`, url: `https://example.com/${encodeURIComponent(query.replace(/\s+/g, '-'))}/${i}` })) };
  }
  if (name === 'images') {
    const prompt = q('prompt', 'sunset');
    const h = [...prompt].reduce((s, c) => s + c.charCodeAt(0), 0) % 360;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${h},80%,60%)"/><stop offset="1" stop-color="hsl(${(h + 60) % 360},70%,25%)"/></linearGradient></defs><rect width="120" height="80" fill="url(#g)"/><circle cx="${30 + h % 60}" cy="34" r="14" fill="hsl(${(h + 30) % 360},95%,75%)"/></svg>`;
    return { prompt, image: 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64') };
  }
  return { message: `Hello from ${svc.name}`, servedAt: new Date().toISOString() };
}
function requirements(name, svc) {
  return {
    x402Version: 1,
    error: 'Payment required',
    accepts: [
      ...(LIVE ? [] : [{ scheme: 'netquill-credit', network: 'netquill-testnet', asset: 'USDC', amount: svc.price, payTo: svc.recipient, resource: '/x402/' + name, description: svc.desc, maxTimeoutSeconds: 120 }]),
      ...(chain ? chain.requirementsExtra(name, svc) : [])
    ]
  };
}

/* Accept a signed guarantee. Shared by HTTP requests and simulated agents. */
function acceptGuarantee({ guarantee: g, signature, name, svc }) {
  if (!g || typeof g !== 'object') return { code: 400, error: 'Missing guarantee' };
  if (g.scheme !== 'netquill-credit' || g.version !== 1) return { code: 400, error: 'Unsupported scheme' };
  if (g.recipient !== svc.recipient) return { code: 402, error: 'Guarantee is for a different recipient' };
  if (g.resource !== '/x402/' + name) return { code: 402, error: 'Guarantee is for a different resource' };
  if (g.asset !== 'USDC') return { code: 402, error: 'Unsupported asset' };
  if (!(Number(g.amount) >= svc.price)) return { code: 402, error: 'Amount is below the price' };
  if (Math.abs(now() - Number(g.timestamp)) > 120_000) return { code: 402, error: 'Guarantee expired' };
  if (db.guarantees.some(x => x.requestId === g.requestId)) return { code: 409, error: 'Request ID already used (replay)' };
  if (g.payer === g.recipient) return { code: 402, error: 'Cannot pay yourself' };

  let jwk, avail;
  if (db.users[g.payer]) {
    const u = db.users[g.payer];
    const key = u.keys.find(k => k.id === g.keyId);
    if (!key) return { code: 401, error: 'Unknown signing key' };
    jwk = key.jwk; accrue(u); avail = available(u);
  } else if (db.parties[g.payer]) {
    jwk = db.parties[g.payer].publicJwk; avail = 1e9;
  } else return { code: 401, error: 'Unknown payer' };

  if (!verifySig(jwk, g, signature)) return { code: 401, error: 'Invalid signature' };
  if (Number(g.amount) > avail) return { code: 402, error: `Not enough available credit (${round(avail)} USDC)` };

  const cert = certify(g, signature);
  const rec = {
    id: id('g'), payer: g.payer, recipient: g.recipient, amount: Number(g.amount), asset: g.asset,
    requestId: g.requestId, resource: g.resource, keyId: g.keyId, timestamp: Number(g.timestamp),
    signature, certificate: cert, status: 'open', createdAt: now()
  };
  db.guarantees.push(rec);
  save();
  return { code: 200, rec };
}

function partySign(pid, g) {
  const key = crypto.createPrivateKey(db.parties[pid].privatePem);
  return crypto.sign('sha256', Buffer.from(canonical(g)), { key, dsaEncoding: 'ieee-p1363' }).toString('base64');
}

/* ------------------------------------------------------------ cycles */
function closeCycle(u) {
  accrue(u);
  const open = db.guarantees.filter(g => g.status === 'open' && (g.payer === u.id || g.recipient === u.id));
  if (!open.length) return { error: 'There are no open guarantees in this cycle.' };
  const byCp = {};
  for (const g of open) {
    const cp = g.payer === u.id ? g.recipient : g.payer;
    byCp[cp] = byCp[cp] || { out: 0, in: 0, count: 0 };
    if (g.payer === u.id) byCp[cp].out += g.amount; else byCp[cp].in += g.amount;
    byCp[cp].count++;
  }
  const cycle = u.cycle;
  const rows = [];
  let totalFee = 0, totalGas = 0;
  for (const [cp, v] of Object.entries(byCp)) {
    const net = round(v.in - v.out);
    const abs = Math.abs(net);
    const fee = round(abs * RATE);
    let coveredByCollateral = 0;
    let tx = null;
    if (abs > 0) {
      if (net < 0) {
        let need = abs;
        const fromWallet = Math.min(u.wallet, need);
        u.wallet -= fromWallet; need -= fromWallet;
        if (need > 0) { u.collateral -= need; coveredByCollateral = need; }
        tx = chainTx('settlement', u.id, cp, abs, u.id, { cycle, partyName: partyName(cp) });
      } else {
        u.wallet += abs;
        tx = chainTx('settlement', cp, u.id, abs, u.id, { cycle, partyName: partyName(cp) });
      }
      totalGas += GAS;
    }
    totalFee += fee;
    const s = {
      id: id('s'), uid: u.id, cycle, counterparty: cp, counterpartyName: partyName(cp), guarantees: v.count,
      owed: round(v.out), owedToYou: round(v.in), net, fee, gas: abs > 0 ? GAS : 0,
      coveredByCollateral: round(coveredByCollateral), txHash: tx ? tx.hash : null, block: tx ? tx.block : null, at: now()
    };
    db.settlements.push(s); rows.push(s);
    // counterparty owned by another real user? credit/debit their wallet as well
    if (db.users[cp] && abs > 0) { db.users[cp].wallet += net < 0 ? abs : -abs; }
  }
  // fees and gas come out of the wallet first, then collateral
  let charge = round(totalFee + totalGas);
  const w = Math.min(u.wallet, charge); u.wallet -= w; charge -= w;
  if (charge > 0) u.collateral -= charge;
  for (const g of open) { g.status = 'settled'; g.cycle = cycle; }
  u.cycle += 1;
  save();
  return {
    cycle, guarantees: open.length, settlements: rows, txCount: rows.filter(r => r.txHash).length,
    grossVolume: round(open.reduce((s, g) => s + g.amount, 0)),
    netVolume: round(rows.reduce((s, r) => s + Math.abs(r.net), 0)), fee: round(totalFee), gas: round(totalGas)
  };
}

/* -------------------------------------------------------------- api */
const routes = [];
const route = (method, pattern, auth, fn) => routes.push({ method, re: new RegExp('^' + pattern + '$'), auth, fn });

route('POST', '/api/auth/signup', false, async (req, res, { body }) => {
  const email = String(body.email || '').trim().toLowerCase();
  const name = String(body.name || '').trim().slice(0, 60);
  const pw = String(body.password || '').slice(0, 200);
  const ipKey = 'signup:' + clientIp(req);
  if (over(ipKey, 10)) return fail(res, 429, 'Too many accounts from this address. Try again later.');
  if (email.length > 120) return fail(res, 400, 'Enter a valid email address.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail(res, 400, 'Enter a valid email address.');
  if (pw.length < 8) return fail(res, 400, 'Password must be at least 8 characters.');
  if (LIVE && body.terms !== 'yes') return fail(res, 400, 'Please confirm you are 18 or older and accept the terms.');
  if (Object.values(db.users).some(u => u.email === email)) return fail(res, 409, 'An account with this email already exists.');
  hit(ipKey, HOUR);
  const salt = crypto.randomBytes(16).toString('hex');
  const u = {
    id: id('u'), email, name: name || 'Netquill user', termsAcceptedAt: LIVE ? now() : null, salt, pass: hashPass(pw, salt), createdAt: now(),
    wallet: FAUCET_AMOUNT, collateral: 0, yieldEarned: 0, lastAccrual: now(), cycle: 1, keys: [], withdrawals: [],
    seller: { enabled: true, price: 0.003, name: '' }, lastFaucet: now()
  };
  db.users[u.id] = u;
  chainTx('faucet', 'faucet', u.id, FAUCET_AMOUNT, u.id);
  return login(res, u, 201);
});
route('POST', '/api/auth/login', false, async (req, res, { body }) => {
  const email = String(body.email || '').trim().toLowerCase();
  const ip = clientIp(req), keys = [['login:' + ip, 20], ['login:' + ip + ':' + email, 6], ['login::' + email, 40]];
  if (keys.some(([k, max]) => over(k, max))) return fail(res, 429, TOO_MANY);
  const u = Object.values(db.users).find(x => x.email === email);
  if (!u || !checkPass(u, body.password)) { keys.forEach(([k]) => hit(k, MIN15)); return fail(res, 401, 'Email or password is incorrect.'); }
  return login(res, u, 200);
});
function login(res, u, code) {
  const tok = crypto.randomBytes(32).toString('hex');
  db.sessions[tok] = { uid: u.id, exp: now() + 7 * 864e5 };
  save();
  send(res, code, { user: publicUser(u) }, { 'Set-Cookie': `nq_sess=${tok}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${7 * 86400}${SECURE_COOKIE}` });
}
route('POST', '/api/auth/logout', false, async (req, res) => {
  const tok = cookies(req).nq_sess; if (tok) delete db.sessions[tok]; save();
  send(res, 200, { ok: true }, { 'Set-Cookie': `nq_sess=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${SECURE_COOKIE}` });
});
route('POST', '/api/account/password', true, async (req, res, { u, body }) => {
  const pw = String(body.newPassword || '').slice(0, 200);
  if (pw.length < 8) return fail(res, 400, 'The new password must be at least 8 characters.');
  if (!checkPassword(req, u, body.password)) return fail(res, 403, 'Your current password is incorrect, or there were too many attempts.');
  u.salt = crypto.randomBytes(16).toString('hex'); u.pass = hashPass(pw, u.salt);
  for (const [t, s] of Object.entries(db.sessions)) if (s.uid === u.id) delete db.sessions[t]; // sign out everywhere
  return login(res, u, 200);
});
route('POST', '/api/account/delete', true, async (req, res, { u, body }) => {
  if (!checkPassword(req, u, body.password)) return fail(res, 403, 'Your password is incorrect, or there were too many attempts.');
  if (chain && await chain.hasOpenPositions(u.id)) return fail(res, 409, 'You still owe, or are owed, unsettled payments. Settle them first.');
  if (chain) chain.unlink(u.id);
  for (const [t, s] of Object.entries(db.sessions)) if (s.uid === u.id) delete db.sessions[t];
  delete db.users[u.id]; save();
  send(res, 200, { ok: true }, { 'Set-Cookie': `nq_sess=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${SECURE_COOKIE}` });
});
route('GET', '/api/me', false, async (req, res, { u }) => send(res, 200, { user: u ? publicUser(u) : null }));

route('POST', '/api/faucet', true, async (req, res, { u }) => {
  if (process.env.NQ_DEMO === 'off') return fail(res, 404, 'The test faucet is off on this server.');
  if (now() - (u.lastFaucet || 0) < 30_000) return fail(res, 429, 'Faucet is limited to once every 30 seconds.');
  u.wallet += FAUCET_AMOUNT; u.lastFaucet = now();
  chainTx('faucet', 'faucet', u.id, FAUCET_AMOUNT, u.id); save();
  send(res, 200, { user: publicUser(u) });
});
route('POST', '/api/deposit', true, async (req, res, { u, body }) => {
  const amt = round(Number(body.amount));
  accrue(u);
  if (!(amt > 0)) return fail(res, 400, 'Enter an amount above zero.');
  if (amt + GAS > u.wallet + 1e-9) return fail(res, 400, `Not enough test USDC in your wallet (you have ${round(u.wallet)}).`);
  u.wallet -= amt + GAS; u.collateral += amt;
  const tx = chainTx('deposit', u.id, 'vault', amt, u.id); save();
  send(res, 200, { user: publicUser(u), tx });
});
route('POST', '/api/withdraw', true, async (req, res, { u, body }) => {
  const amt = round(Number(body.amount));
  accrue(u);
  if (!(amt > 0)) return fail(res, 400, 'Enter an amount above zero.');
  if (amt > available(u) + 1e-9) return fail(res, 400, `You can withdraw at most ${round(available(u))} USDC right now. The rest backs open guarantees.`);
  u.withdrawals = u.withdrawals || [];
  u.withdrawals.push({ id: id('w'), amount: amt, requestedAt: now(), readyAt: now() + GRACE_MS, status: 'pending' });
  save(); send(res, 200, { user: publicUser(u) });
});
route('POST', '/api/withdraw/([a-z0-9_]+)/finalize', true, async (req, res, { u, m }) => {
  const w = (u.withdrawals || []).find(x => x.id === m[1]);
  if (!w || w.status !== 'pending') return fail(res, 404, 'Withdrawal not found.');
  if (now() < w.readyAt) return fail(res, 400, `Grace period ends in ${Math.ceil((w.readyAt - now()) / 1000)}s.`);
  accrue(u);
  if (w.amount > u.collateral - locked(u.id) + 1e-9) return fail(res, 400, 'Open guarantees still need this collateral. Close the cycle first.');
  u.collateral -= w.amount; u.wallet += w.amount - GAS; w.status = 'done'; w.doneAt = now();
  const tx = chainTx('withdrawal', 'vault', u.id, w.amount, u.id); save();
  send(res, 200, { user: publicUser(u), tx });
});
route('POST', '/api/withdraw/([a-z0-9_]+)/cancel', true, async (req, res, { u, m }) => {
  const w = (u.withdrawals || []).find(x => x.id === m[1]);
  if (!w || w.status !== 'pending') return fail(res, 404, 'Withdrawal not found.');
  w.status = 'cancelled'; save(); send(res, 200, { user: publicUser(u) });
});

route('POST', '/api/keys', true, async (req, res, { u, body }) => {
  const jwk = body.jwk;
  if (!jwk || jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.x || !jwk.y || jwk.d) return fail(res, 400, 'Send a public P-256 key in JWK format (no private part).');
  try { crypto.createPublicKey({ key: jwk, format: 'jwk' }); } catch { return fail(res, 400, 'Key could not be parsed.'); }
  if (u.keys.length >= 10) return fail(res, 400, 'You can register up to 10 keys.');
  const k = { id: id('k'), label: String(body.label || 'Agent key').slice(0, 40), jwk: { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }, createdAt: now() };
  u.keys.push(k); save();
  send(res, 201, { key: { id: k.id, label: k.label, createdAt: k.createdAt }, user: publicUser(u) });
});
route('DELETE', '/api/keys/([a-z0-9_]+)', true, async (req, res, { u, m }) => {
  u.keys = u.keys.filter(k => k.id !== m[1]); save(); send(res, 200, { user: publicUser(u) });
});

route('POST', '/api/seller', true, async (req, res, { u, body }) => {
  const price = round(Number(body.price));
  if (!(price >= 0.0001 && price <= 10)) return fail(res, 400, 'Price must be between 0.0001 and 10 USDC.');
  let up = u.seller.upstream || '';
  if (body.upstream !== undefined) {
    up = String(body.upstream).trim();
    if (up) { try { up = upstream.parse(up).href; } catch (e) { return fail(res, 400, e.message); } }
  }
  u.seller = { enabled: body.enabled !== false, price, name: String(body.name || '').slice(0, 40), upstream: up, upstreamKey: u.seller.upstreamKey || crypto.randomBytes(24).toString('hex') }; save();
  send(res, 200, { user: publicUser(u) });
});
route('POST', '/api/seller/test', true, async (req, res, { u }) => {
  if (!u.seller.upstream) return fail(res, 400, 'Save your API address first.');
  if (over('uptest:' + u.id, 10)) return fail(res, 429, 'Too many tests. Try again later.');
  hit('uptest:' + u.id, HOUR);
  try { const d = await upstream.call(u.seller.upstream, null, u.seller.upstreamKey); send(res, 200, { ok: true, sample: JSON.stringify(d).slice(0, 500) }); }
  catch (e) { fail(res, e.status === 400 ? 400 : 502, e.message); }
});
route('POST', '/api/simulate/incoming', true, async (req, res, { u, body }) => {
  const n = Math.min(100, Math.max(1, Number(body.count) || 10));
  if (!u.seller.enabled) return fail(res, 400, 'Turn on your seller endpoint first.');
  const name = 'u-' + u.id, svc = resolveService(name);
  const parties = Object.keys(db.parties);
  let ok = 0;
  for (let i = 0; i < n; i++) {
    const payer = parties[Math.floor(Math.random() * parties.length)];
    const g = { scheme: 'netquill-credit', version: 1, payer, keyId: 'party', recipient: u.id, amount: svc.price, asset: 'USDC', requestId: crypto.randomUUID(), resource: '/x402/' + name, timestamp: now() };
    const r = acceptGuarantee({ guarantee: g, signature: partySign(payer, g), name, svc });
    if (r.code === 200) ok++;
  }
  send(res, 200, { accepted: ok, user: publicUser(u) });
});

route('GET', '/api/guarantees', true, async (req, res, { u, url }) => {
  const status = url.searchParams.get('status');
  const list = db.guarantees.filter(g => (g.payer === u.id || g.recipient === u.id) && (!status || g.status === status))
    .slice(-300).reverse().map(g => ({ ...g, direction: g.payer === u.id ? 'out' : 'in', counterparty: partyName(g.payer === u.id ? g.recipient : g.payer) }));
  send(res, 200, { guarantees: list });
});
route('GET', '/api/cycle', true, async (req, res, { u }) => {
  const open = db.guarantees.filter(g => g.status === 'open' && (g.payer === u.id || g.recipient === u.id));
  const byCp = {};
  for (const g of open) {
    const cp = g.payer === u.id ? g.recipient : g.payer;
    byCp[cp] = byCp[cp] || { counterparty: partyName(cp), owed: 0, owedToYou: 0, count: 0 };
    if (g.payer === u.id) byCp[cp].owed += g.amount; else byCp[cp].owedToYou += g.amount;
    byCp[cp].count++;
  }
  const rows = Object.values(byCp).map(r => ({ ...r, owed: round(r.owed), owedToYou: round(r.owedToYou), net: round(r.owedToYou - r.owed) }));
  send(res, 200, { cycle: u.cycle, open: open.length, rows, gross: round(open.reduce((s, g) => s + g.amount, 0)), net: round(rows.reduce((s, r) => s + Math.abs(r.net), 0)) });
});
route('POST', '/api/cycle/close', true, async (req, res, { u }) => {
  const r = closeCycle(u);
  if (r.error) return fail(res, 400, r.error);
  send(res, 200, { result: r, user: publicUser(u) });
});
route('GET', '/api/settlements', true, async (req, res, { u }) => {
  send(res, 200, { settlements: db.settlements.filter(s => s.uid === u.id).slice(-200).reverse() });
});
route('GET', '/api/explorer', false, async (req, res, { url }) => {
  const mine = url.searchParams.get('mine');
  const u = sessionUser(req);
  let txs = db.chain.txs;
  if (mine && u) txs = txs.filter(t => t.uid === u.id);
  send(res, 200, { height: db.chain.height, txs: txs.slice(-100).reverse().map(t => ({ ...t, fromName: partyName(t.from), toName: partyName(t.to) })) });
});
route('GET', '/api/certificates/([a-z0-9_]+)', false, async (req, res, { m }) => {
  const g = db.guarantees.find(x => x.id === m[1]);
  if (!g) return fail(res, 404, 'Not found');
  const valid = certify(g, g.signature) === g.certificate;
  send(res, 200, { id: g.id, valid, status: g.status, amount: g.amount, asset: g.asset, payer: partyName(g.payer), recipient: partyName(g.recipient), certificate: g.certificate });
});

route('GET', '/api/services', false, async (req, res) => {
  if (LIVE) return send(res, 200, { live: true, services: apis ? apis.catalog() : [] });
  send(res, 200, { services: Object.entries(SERVICES).map(([k, s]) => ({ id: k, name: s.name, price: s.price, description: s.desc, endpoint: '/x402/' + k })) });
});

route('POST', '/api/contact', false, async (req, res, { body }) => {
  const name = String(body.name || '').trim(), email = String(body.email || '').trim(), message = String(body.message || '').trim();
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || message.length < 10) return fail(res, 400, 'Please fill in your name, a valid email and a message of at least 10 characters.');
  if (over('contact:' + clientIp(req), 5)) return fail(res, 429, 'Too many messages. Try again later.');
  hit('contact:' + clientIp(req), HOUR);
  const rec = { id: id('c'), name: name.slice(0, 80), email: email.slice(0, 120), company: String(body.company || '').slice(0, 80), topic: String(body.topic || 'general').slice(0, 40), message: message.slice(0, 4000), at: now() };
  db.contacts.push(rec); save();
  console.log('[contact] new message', rec.id, rec.topic);
  send(res, 201, { ok: true, ticket: rec.id });
});

route('GET', '/api/status', false, async (req, res) => {
  const comp = [{ name: 'Website', status: 'operational' }];
  if (LIVE && chain) {
    const h = await chain.nets[0].health();
    comp.push({ name: 'Elysium connection', status: h.network ? 'operational' : 'down' });
    comp.push({ name: 'Payments', status: h.network ? 'operational' : 'down' });
    if (h.operator !== null) comp.push({ name: 'Operator gas', status: h.operator ? 'operational' : 'low' });
    if (h.watcher !== null) comp.push({ name: 'Automatic seller settlement', status: h.watcher && h.operator ? 'operational' : 'degraded' });
  } else comp.push({ name: 'Simulated payments (demo)', status: 'operational' });
  send(res, 200, { status: comp.every(c => c.status === 'operational') ? 'operational' : 'degraded', startedAt: STARTED, uptimeSec: Math.round((now() - STARTED) / 1000), components: comp });
});

/* x402 paid endpoints */
async function handleX402(req, res, url, name) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'Only GET is supported');
  const svc = resolveService(name);
  if (!svc) return fail(res, 404, 'Unknown service');
  const header = req.headers['x-payment'];
  if (!header) return send(res, 402, requirements(name, svc));
  let payload;
  try { payload = JSON.parse(Buffer.from(header, 'base64').toString('utf8')); } catch { return fail(res, 400, 'X-PAYMENT must be base64-encoded JSON'); }
  if (!payload || typeof payload !== 'object') return fail(res, 400, 'X-PAYMENT must be base64-encoded JSON');
  if (payload.scheme === 'netquill-evm') {
    if (!payload.voucher || typeof payload.voucher !== 'object' || typeof payload.signature !== 'string') return fail(res, 400, 'Malformed voucher');
    if (!chain) return fail(res, 400, 'On-chain payments are not enabled on this server');
    // Runs only after the voucher is verified, and before it is recorded: a failed lookup is never charged.
    if (svc.wallet) { try { apis.check(name, url.searchParams); } catch (e) { return fail(res, 400, e.message); } }
    const produce = svc.wallet ? () => apis.fetch(name, url.searchParams) : LIVE ? () => upstream.call(svc.upstream, url.searchParams, svc.upstreamKey) : null;
    const r = await chain.acceptVoucher({ produce, voucher: payload.voucher, signature: payload.signature, network: payload.network, name, svc });
    if (r.code !== 200) return send(res, r.code, { ...(r.code === 402 ? requirements(name, svc) : {}), error: r.error, expected: r.expected });
    const receipt = Buffer.from(JSON.stringify({ voucherId: r.rec.id, certificate: r.rec.certificate, cumulative: r.rec.cumulative, status: 'accepted' })).toString('base64');
    return send(res, 200, { data: produce ? r.data : serviceData(name, url, svc), paid: { amount: r.rec.amount, asset: r.net.publicConfig().tokenSymbol, network: r.net.meta.name, to: svc.name, onchain: true, voucherId: r.rec.id } },
      { 'X-PAYMENT-RESPONSE': receipt, 'Access-Control-Expose-Headers': 'X-PAYMENT-RESPONSE' });
  }
  if (LIVE) return fail(res, 400, 'Only the netquill-evm scheme is accepted');
  const r = acceptGuarantee({ guarantee: payload.guarantee, signature: payload.signature, name, svc });
  if (r.code !== 200) return send(res, r.code, { ...(r.code === 402 ? requirements(name, svc) : {}), error: r.error });
  const receipt = Buffer.from(JSON.stringify({ guaranteeId: r.rec.id, certificate: r.rec.certificate, status: 'accepted' })).toString('base64');
  send(res, 200, { data: serviceData(name, url, svc), paid: { amount: r.rec.amount, asset: 'USDC', to: svc.name, guaranteeId: r.rec.id } },
    { 'X-PAYMENT-RESPONSE': receipt, 'Access-Control-Expose-Headers': 'X-PAYMENT-RESPONSE' });
}

const SIMULATED = /^\/api\/(faucet|deposit|withdraw|keys|simulate|guarantees|cycle|settlements|explorer|certificates)(\/|$)/;

const OPEN_CORS = /^\/(x402\/|api\/services$|api\/chain\/(state|account)$)/;

/* ------------------------------------------------------------ server */
process.on('unhandledRejection', (e) => console.error('[unhandled]', e)); // log it, stay online
const server = http.createServer(async (req, res) => {
  // A request line such as "GET //" is not a valid URL and must not take the server down.
  let url; try { url = new URL(req.url, 'http://localhost'); } catch { return fail(res, 400, 'Bad address'); }
  try {
    if (OPEN_CORS.test(url.pathname)) {
      // Public, cookie-less endpoints: agents may call them from any website.
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Expose-Headers', 'X-PAYMENT-RESPONSE');
      if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'X-PAYMENT, Content-Type', 'Access-Control-Max-Age': '86400' }); return res.end(); }
    }
    if (url.pathname.startsWith('/x402/')) return await handleX402(req, res, url, url.pathname.slice(6));
    if (url.pathname.startsWith('/api/')) {
      if (LIVE && SIMULATED.test(url.pathname)) return fail(res, 404, 'Not available on the live network');
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = r.re.exec(url.pathname);
        if (!m) continue;
        const u = sessionUser(req);
        if (r.auth && !u) return fail(res, 401, 'Please sign in.');
        let body = {};
        if (req.method === 'POST') { try { body = await readBody(req); } catch (e) { return fail(res, 400, e.message); } }
        return await r.fn(req, res, { u, body, m, url });
      }
      return fail(res, 404, 'Unknown endpoint');
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'Method not allowed');
    serveStatic(req, res, url.pathname);
  } catch (e) {
    console.error(e);
    fail(res, 500, 'Internal error');
  }
});

upstream.protect(PUBLIC_URL);
load();
chain = createChains({ route, send, fail, getDb: () => db, save, id, checkPassword, serviceWallet: () => (apis ? apis.wallet : null) });
if (LIVE && chain) {
  const dep = JSON.parse(fs.readFileSync(path.join(__dirname, 'contracts-dev/deployments/elysium.json'), 'utf8'));
  // Payments for Netquill's own APIs go to this address (default: the Safe that owns the vault).
  apis = createServices({ rpcUrl: process.env.NQ_RPC_URL_ELYSIUM || dep.rpcUrl, wallet: process.env.NQ_SERVICE_WALLET || dep.owner });
}
server.listen(PORT, HOST, () => console.log(`Netquill running at http://${HOST || 'localhost'}:${PORT}${PUBLIC_URL ? ` (public: ${PUBLIC_URL})` : ''}`));

// Save pending writes and exit cleanly when systemd/pm2 stops the service.
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => {
  clearTimeout(saveTimer);
  try { fs.mkdirSync(path.dirname(DB_FILE), { recursive: true }); fs.writeFileSync(DB_FILE, JSON.stringify(db)); } catch {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
});
