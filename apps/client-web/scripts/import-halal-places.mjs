#!/usr/bin/env node
/**
 * Decided 2026-12-16 (owner): HayPay's map shows every place from the Haydar halal shops map
 * (github.com/Shokhzod2202/halal-shops-map): halal shops, halal restaurants and Russian/Uzbek
 * shops. Only the data is copied, never its design.
 *
 * Reads the site's published data (index.html `var DATA`, plus Kakao links from its snapshots)
 * and writes public/halal-places.json. Since 2026-12-20 it writes the same file into the store
 * app too (apps/market-web/public), whose distributor Map tab is HayPay's map. Run it again to
 * refresh:
 *
 *   node apps/client-web/scripts/import-halal-places.mjs            # from GitHub (main)
 *   node apps/client-web/scripts/import-halal-places.mjs <checkout> # from a local clone
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAW = 'https://raw.githubusercontent.com/Shokhzod2202/halal-shops-map/main';
const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '../public/halal-places.json');
/** Decided 2026-12-20 (owner): the distributor's Map tab shows the same places. */
const STORE_APP_OUT = join(HERE, '../../market-web/public/halal-places.json');
const local = process.argv[2];

async function read(path) {
  if (local) return readFile(join(local, path), 'utf8');
  const res = await fetch(`${RAW}/${path}`);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.text();
}

/** The JSON value that follows `var NAME = ` in the page. */
function embedded(html, name) {
  const at = html.indexOf(`var ${name} = `);
  if (at < 0) throw new Error(`var ${name} not found`);
  const start = at + `var ${name} = `.length;
  // Walk the JSON to its end (strings may hold braces).
  let depth = 0;
  let inString = false;
  for (let i = start; i < html.length; i += 1) {
    const c = html[i];
    if (inString) {
      if (c === '\\') i += 1;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{' || c === '[') depth += 1;
    else if (c === '}' || c === ']') {
      depth -= 1;
      if (depth === 0) return JSON.parse(html.slice(start, i + 1));
    }
  }
  throw new Error(`var ${name} is cut off`);
}

const text = (v) => (typeof v === 'string' ? v.trim() : '');
const link = (v) => (/^https:\/\//.test(text(v)) ? text(v) : '');
const round = (n) => Math.round(n * 1e6) / 1e6;

const html = await read('index.html');
const data = embedded(html, 'DATA');
const meta = embedded(html, 'META');
const kakao = new Map();
for (const file of ['snapshots/shops.json', 'snapshots/restaurants.json']) {
  const snap = JSON.parse(await read(file));
  for (const r of snap.records ?? []) if (link(r.kakao_map)) kakao.set(String(r.id), r.kakao_map);
}

const KINDS = { shops: 'shop', restaurants: 'restaurant', cis: 'cis' };
const places = [];
for (const [group, kind] of Object.entries(KINDS)) {
  for (const r of data[group] ?? []) {
    const lat = Number(r.lat);
    const lng = Number(r.lon ?? r.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !text(r.name)) continue;
    // South Korea only: anything else is a bad record.
    if (lat < 33 || lat > 39 || lng < 124 || lng > 132) continue;
    const id = `${kind}-${text(String(r.id ?? r.no))}`;
    const p = {
      id,
      kind,
      name: text(r.name),
      lat: round(lat),
      lng: round(lng),
    };
    const extra = {
      address: text(r.address),
      phone: text(r.phone),
      hours: text(r.hours_or_note ?? r.hours),
      about: kind === 'cis' ? text(r.biz) : '',
      naver: link(r.naver_map),
      kakao: link(kakao.get(String(r.id)) ?? r.kakao_map),
      instagram: link(r.instagram),
      telegram: link(r.telegram),
      menu: link(r.menu_url),
    };
    for (const [k, v] of Object.entries(extra)) if (v) p[k] = v;
    places.push(p);
  }
}
if (places.length < 100) throw new Error(`only ${places.length} places: refusing to write`);

const out = {
  source: 'https://shokhzod2202.github.io/halal-shops-map/',
  updated: text(meta.updated_iso).slice(0, 10) || null,
  places,
};
await writeFile(OUT, `${JSON.stringify(out)}\n`);
await writeFile(STORE_APP_OUT, `${JSON.stringify(out)}\n`);
const count = (k) => places.filter((p) => p.kind === k).length;
console.log(
  `halal-places.json: ${places.length} places (${count('shop')} shops, ${count('restaurant')} restaurants, ${count('cis')} Russian/Uzbek shops), data of ${out.updated}`,
);
