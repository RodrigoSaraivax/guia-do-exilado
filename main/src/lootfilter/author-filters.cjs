'use strict';
// Reads the author's public loot filters from his profile page on pathofexile.com (server HTML, no API).
// Pure functions only, so the tests run them in plain Node.

const SITE = 'https://www.pathofexile.com';
const PROFILE_URL = `${SITE}/account/view-profile/Zahduk-0615/item-filters`;
const MAX_HTML = 1024 * 1024;
const MAX_FILTERS = 30;
const ID_RE = /^[A-Za-z0-9]{4,16}$/;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const TAG_ORDER = ['campaign', 'early', 'late', 'uber', 'endgame'];

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decode(text) {
  return String(text).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, code) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? all;
    const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });
}

// Plain text only: tags out, control characters out, spaces folded.
function clean(raw, max) {
  return decode(String(raw ?? '').replace(/<[^>]*>/g, ' '))
    .replace(/[\x00-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

// "Dec 17, 2026" → "2026-12-17"; the time on the page follows the viewer's site settings, so only the day is kept.
function parseDay(text) {
  const m = /([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),\s*(\d{4})/.exec(String(text || ''));
  if (!m) return '';
  const month = MONTHS.indexOf(m[1].toLowerCase());
  const day = Number(m[2]);
  if (month < 0 || day < 1 || day > 31) return '';
  return `${m[3]}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function tagsFor(name) {
  const n = String(name).toLowerCase();
  const tags = [];
  if (/campanha|campaign/.test(n)) tags.push('campaign');
  if (/\bearly\b/.test(n)) tags.push('early');
  if (/\blate\b/.test(n)) tags.push('late');
  if (/\buber\b/.test(n)) tags.push('uber');
  if (/endgame|\bmaps?\b|mapas?/.test(n)) tags.push('endgame');
  return tags;
}

const rank = (f) => {
  const i = TAG_ORDER.findIndex((t) => f.tags.includes(t));
  return i < 0 ? TAG_ORDER.length : i;
};

function parseCard(html) {
  const head = /<h3[^>]*>\s*<a[^>]*href="\/item-filter\/([^"/?#]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(html);
  if (!head || !ID_RE.test(head[1])) return null;
  const name = clean(head[2], 120);
  if (!name) return null;
  const ribbon = clean(/class="corner-ribbon"[^>]*>([\s\S]*?)<\/div>/i.exec(html)?.[1], 40);
  const platform = clean(/class="item-filter-platform"[^>]*>([\s\S]*?)<\/div>/i.exec(html)?.[1], 120);
  // A private filter only shows to its owner, and other games' filters do not load in PoE 2.
  if (/private/i.test(ribbon) || !/poe\s*2|path of exile 2/i.test(platform)) return null;
  const followers = /followers"[^>]*>[\s\S]*?class="number"[^>]*>\s*([\d.,]+)\s*</i.exec(html)?.[1];
  const version = clean(/class="item-filter-custom-version"[^>]*>([\s\S]*?)<\/div>/i.exec(html)?.[1], 60).replace(/^version\s*:\s*/i, '');
  return {
    id: head[1],
    name,
    version,
    updatedAt: parseDay(clean(/class="item-filter-last-update"[^>]*>([\s\S]*?)<\/div>/i.exec(html)?.[1], 80)),
    followers: followers ? Number(followers.replace(/[.,]/g, '')) : null,
    description: clean(/<p class="item-filter-description"[^>]*>([\s\S]*?)<\/p>/i.exec(html)?.[1], 300),
    tags: tagsFor(name),
  };
}

// → { filters } or { error: 'blocked' | 'login' | 'shape' }.
function parseProfile(html) {
  const text = String(html || '');
  if (!text || text.length > MAX_HTML) return { error: 'shape' };
  const at = text.indexOf('item-filters-list-view');
  if (at < 0) {
    if (/<title>[^<]*(just a moment|um momento|attention required)/i.test(text) || /_cf_chl_opt|challenge-platform/.test(text)) return { error: 'blocked' };
    if (/you must log in|action="\/login"/i.test(text)) return { error: 'login' };
    return { error: 'shape' };
  }
  const seen = new Set();
  const filters = [];
  for (const part of text.slice(at).split(/<div class="item-filter(?:\s[^"]*)?"[^>]*>/i).slice(1)) {
    const card = parseCard(part);
    if (!card || seen.has(card.id)) continue;
    seen.add(card.id);
    filters.push(card);
    if (filters.length >= MAX_FILTERS) break;
  }
  filters.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  return { filters };
}

const filterUrl = (id) => (ID_RE.test(String(id)) ? `${SITE}/item-filter/${id}` : '');

const fold = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

// The game writes the site name into `#name:` of the downloaded file, so the names say who is followed.
function withFollowing(filters, online) {
  const byName = new Map(online.map((f) => [fold(f.name), f.file]));
  return filters.map((f) => ({ ...f, url: filterUrl(f.id), file: byName.get(fold(f.name)) ?? null }));
}

// The saved list is checked like the page: an edited file never reaches the screen as is.
function cleanSaved(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.filters)) return { filters: [], fetchedAt: null };
  const filters = raw.filters
    .slice(0, MAX_FILTERS)
    .filter((f) => f && typeof f === 'object' && ID_RE.test(String(f.id)) && typeof f.name === 'string' && f.name.trim())
    .map((f) => ({
      id: String(f.id),
      name: clean(f.name, 120),
      version: clean(f.version, 60),
      updatedAt: /^\d{4}-\d{2}-\d{2}$/.test(String(f.updatedAt)) ? String(f.updatedAt) : '',
      followers: Number.isInteger(f.followers) && f.followers >= 0 ? f.followers : null,
      description: clean(f.description, 300),
      tags: tagsFor(f.name),
    }));
  const at = Number(raw.fetchedAt);
  return { filters, fetchedAt: Number.isFinite(at) && at > 0 ? at : null };
}

Object.assign(exports, { SITE, PROFILE_URL, MAX_HTML, parseProfile, parseDay, tagsFor, filterUrl, withFollowing, cleanSaved, isFilterId: (id) => ID_RE.test(String(id)) });
