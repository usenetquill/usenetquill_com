/*
 * Calls a seller's own API. The URL comes from users, so it is treated as hostile:
 * https on port 443 only, a public address only (checked on the address actually connected to),
 * no redirects, a time limit, a size limit, and text or JSON only.
 */
'use strict';
const https = require('https');
const dns = require('dns');
const net = require('net');

const TIMEOUT = 10_000, MAX_BYTES = 512 * 1024;
const err = (m, status = 400) => Object.assign(new Error(m), { status });

const blocked = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]]) blocked.addSubnet(a, n, 'ipv4');
for (const [a, n] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) blocked.addSubnet(a, n, 'ipv6');
const global6 = new net.BlockList(); global6.addSubnet('2000::', 3, 'ipv6');

function isPublic(ip) {
  const v = net.isIP(ip);
  if (v === 4) return !blocked.check(ip, 'ipv4');
  if (v === 6) return global6.check(ip, 'ipv6') && !blocked.check(ip, 'ipv6');
  return false;
}

/* Hosts that must never be called (our own site) and the addresses they resolve to. */
let ownHost = '', ownIps = new Set();
function protect(publicUrl) {
  try { ownHost = new URL(publicUrl).hostname.toLowerCase(); } catch { return; }
  const refresh = () => dns.lookup(ownHost, { all: true }, (e, list) => { if (!e) ownIps = new Set(list.map(x => x.address)); });
  refresh(); setInterval(refresh, 600_000).unref();
}

function parse(raw) {
  let u; try { u = new URL(String(raw)); } catch { throw err('Enter a full URL starting with https://'); }
  const h = u.hostname.toLowerCase().replace(/\.$/, '');
  if (u.protocol !== 'https:') throw err('Only https:// URLs are allowed');
  if (u.port && u.port !== '443') throw err('Only the standard https port is allowed');
  if (u.username || u.password) throw err('Do not put a password in the URL');
  if (net.isIP(h.replace(/^\[|\]$/g, '')) || !h.includes('.') || /\.(local|localhost|internal|lan|home|arpa)$/.test(h)) throw err('Use a public domain name');
  if (ownHost && (h === ownHost || h.endsWith('.' + ownHost))) throw err('This address is not allowed');
  if (u.href.length > 500) throw err('The URL is too long');
  u.hash = '';
  return u;
}

const lookup = (host, opts, cb) => dns.lookup(host, { all: true, family: opts.family || 0 }, (e, list) => {
  if (e) return cb(e);
  if (!list.length || list.some(x => !isPublic(x.address) || ownIps.has(x.address))) return cb(err('This address is not allowed'));
  return opts.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
});

function call(raw, query, key) {
  return new Promise((resolve, reject) => {
    let u; try { u = parse(raw); const own = new Set(u.searchParams.keys()); for (const [k, v] of query || []) if (!own.has(k)) u.searchParams.set(k, v); // a buyer cannot replace the seller's own parameters
      if (u.href.length > 4000) throw err('The request is too long'); } catch (e) { return reject(e); }
    let done = false, timer;
    const finish = (f, x) => { if (done) return; done = true; clearTimeout(timer); f(x); };
    const req = https.request(u, { method: 'GET', lookup, agent: false, headers: { 'User-Agent': 'Netquill/1.0', Accept: 'application/json, text/plain', 'Accept-Encoding': 'identity', ...(key ? { 'X-Netquill-Key': key } : {}) } }, (r) => {
      if (r.statusCode < 200 || r.statusCode > 299) { req.destroy(); return finish(reject, err(`The seller's API answered ${r.statusCode}`, 502)); }
      const type = String(r.headers['content-type'] || '').toLowerCase();
      if (!/json|^text\/plain/.test(type)) { req.destroy(); return finish(reject, err("The seller's API did not return JSON or text", 502)); }
      let size = 0; const parts = [];
      r.on('data', (c) => { size += c.length; if (size > MAX_BYTES) { req.destroy(); return finish(reject, err("The seller's response is too large", 502)); } parts.push(c); });
      r.on('end', () => {
        if (!r.complete) return finish(reject, err("The seller's response was cut off", 502));
        const text = Buffer.concat(parts).toString('utf8');
        if (!/json/.test(type)) return finish(resolve, text);
        try { finish(resolve, JSON.parse(text)); } catch { finish(reject, err("The seller's API returned invalid JSON", 502)); }
      });
      r.on('error', () => finish(reject, err("The seller's API did not respond", 502)));
    });
    timer = setTimeout(() => { req.destroy(); finish(reject, err("The seller's API took too long", 502)); }, TIMEOUT);
    req.on('error', (e) => finish(reject, e.status ? e : err("The seller's API could not be reached", 502)));
    req.end();
  });
}

module.exports = { call, parse, isPublic, protect };
