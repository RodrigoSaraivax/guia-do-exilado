'use strict';
// Pure rules for the Services tab: input checks (same as the Worker), whisper text, reply cleaning and error texts.
const crypto = require('node:crypto');
const { tr } = require('../app/lang.cjs');

const KINDS = ['service', 'sell'];
const SERVICE_TYPES = ['ascendancy', 'boss', 'atlas', 'maps', 'campaign', 'craft', 'other'];
const BULK_TYPES = ['abyss', 'gold', 'bases', 'expedition', 'relic', 'fragment', 'gem', 'tablet', 'trial', 'waystone', 'other'];
const TYPES_OF = { service: SERVICE_TYPES, sell: BULK_TYPES };
const CURRENCIES = ['exalted', 'chaos', 'divine', 'mirror'];
const CURRENCY_NAMES = { exalted: 'Exalted', chaos: 'Chaos', divine: 'Divine', mirror: 'Mirror' };
const ETAS = ['15m', '30m', '1h', 'deal'];
const MAX_AMOUNT = 1e6;
const MAX_QTY = 100000;
const DAY_MIN = 1440;
const TIERS = ['none', 'bronze', 'silver', 'gold', 'platinum'];
const CHARACTER_RE = /^[\p{L}\p{N}_]{3,23}$/u;
const ACCOUNT_RE = /^[^#\s]{1,32}#\d{4}$/;
const LEAGUE_RE = /^[\p{L}\p{N} '\-]{2,40}$/u;
const DISCORD_ID_RE = /^\d{1,25}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{20,128}$/;
const STATE_RE = /^[A-Za-z0-9_-]{8,128}$/;
// Same list as cloudflare/servicos/worker.js.
const LINK_RE =
  /https?:|www\.|discord\s*\.\s*(?:gg|com|io)|bit\s*\.\s*ly|@(?:everyone|here)\b|\p{L}[\p{L}\p{N}_-]*\.(?:com|net|org|gg|io|ly|me|br|xyz|co|app|shop|store|site|link|tv|info|ru|cn|top|live|online|club|dev|us|uk|to|cc|biz|gl|ws|sh|pw|click|icu|vip|fun)(?![\p{L}\p{N}])/iu;
// C0, DEL and C1 controls, plus line/paragraph separators (a chat line must stay one line).
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;
const QUOTES_RE = /["'`\u2018\u2019\u201c\u201d\u00ab\u00bb]/g;
const LIMITS = { title: [3, 60], needs: [0, 80], details: [0, 300], vouchText: [0, 300] };
const MAX_BODY = 4096;
const WHISPER_MAX = 256;
const MAX_SERVICES = 100;
const MAX_LINKS = 10;
const MAX_REQUESTS = 200;

const ERROR_CODES = ['bad_input', 'login', 'banned', 'not_found', 'taken', 'limit', 'full_service', 'full_sell', 'too_soon', 'young', 'not_verified', 'self', 'already', 'server', 'offline', 'focus', 'busy', 'failed', 'cancelled'];

class ServiceError extends Error {
  constructor(code) {
    super(code);
    this.code = ERROR_CODES.includes(code) ? code : 'server';
  }
}

const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');

function cleanText(v, max) {
  return str(v).replace(CONTROL_RE, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

// Free text sent to the Worker: same rules it enforces, checked here so the player gets the message without a round trip.
function checkText(v, [min, max]) {
  const s = str(v).replace(CONTROL_RE, ' ').replace(/\s+/g, ' ').trim();
  if (s.length < min || s.length > max) throw new ServiceError('bad_input');
  if (s && (LINK_RE.test(s) || /^[/@]/.test(s))) throw new ServiceError('bad_input');
  return s;
}

function cleanId(v) {
  const n = typeof v === 'number' ? v : /^\d{1,15}$/.test(str(v)) ? Number(v) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

function needId(v) {
  const id = cleanId(v);
  if (!id) throw new ServiceError('bad_input');
  return id;
}

function needLeague(v) {
  const s = str(v).trim();
  if (!LEAGUE_RE.test(s)) throw new ServiceError('bad_input');
  return s;
}

function needKind(v) {
  if (!KINDS.includes(v)) throw new ServiceError('bad_input');
  return v;
}

function validateLink(character, account, league) {
  const c = str(character).trim();
  const a = str(account).trim();
  if (!CHARACTER_RE.test(c) || !ACCOUNT_RE.test(a)) throw new ServiceError('bad_input');
  return { character: c, account: a, league: needLeague(league) };
}

const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const num = (v) => (typeof v === 'number' ? v : typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(v) ? Number(v) : NaN);

// > 0, at most 1e6 and 2 decimal places.
function needAmount(v) {
  const a = num(v);
  if (!Number.isFinite(a) || a <= 0 || a > MAX_AMOUNT) throw new ServiceError('bad_input');
  if (Math.abs(a * 100 - Math.round(a * 100)) > 1e-6) throw new ServiceError('bad_input');
  return Math.round(a * 100) / 100;
}

function needInt(v, min, max) {
  const n = num(v);
  if (!isInt(n, min, max)) throw new ServiceError('bad_input');
  return n;
}

// The app always sends the hours: week days as a 7-bit mask (bit 0 = Sunday), minutes of the day and the PC time zone.
function needSchedule(i) {
  return {
    days: needInt(i.days, 1, 127),
    fromMin: needInt(i.fromMin, 0, DAY_MIN - 1),
    toMin: needInt(i.toMin, 0, DAY_MIN - 1),
    tz: needInt(i.tz, -720, 840),
  };
}

function validateService(input) {
  const i = input && typeof input === 'object' ? input : {};
  if (!KINDS.includes(i.kind) || !TYPES_OF[i.kind].includes(i.type) || !CURRENCIES.includes(i.currency)) throw new ServiceError('bad_input');
  const base = {
    linkId: needId(i.linkId),
    kind: i.kind,
    type: i.type,
    title: checkText(i.title, LIMITS.title),
    amount: needAmount(i.amount),
    currency: i.currency,
  };
  const extra = i.kind === 'service' ? { eta: ETAS.includes(i.eta) ? i.eta : fail(), needs: checkText(i.needs, LIMITS.needs) } : bulkQty(i);
  return { ...base, ...extra, ...needSchedule(i), details: checkText(i.details, LIMITS.details) };
}

function fail() {
  throw new ServiceError('bad_input');
}

function bulkQty(i) {
  const qty = needInt(i.qty, 1, MAX_QTY);
  return { qty, minQty: needInt(i.minQty, 1, qty) };
}

function validateVouch(requestId, stars, text) {
  const s = Number(stars);
  if (!Number.isInteger(s) || s < 1 || s > 5) throw new ServiceError('bad_input');
  return { requestId: needId(requestId), stars: s, text: checkText(text, LIMITS.vouchText) };
}

function bodyOf(obj) {
  const json = JSON.stringify(obj);
  if (Buffer.byteLength(json, 'utf8') > MAX_BODY) throw new ServiceError('bad_input');
  return json;
}

// "1.5" / "1,5", up to 2 decimals and no trailing zeros.
function fmtAmount(n, lang) {
  const s = String(Math.round(n * 100) / 100);
  return lang === 'en' ? s : s.replace('.', ',');
}

const cleanTitle = (title) => str(title).replace(CONTROL_RE, ' ').replace(QUOTES_RE, '').replace(/\s+/g, ' ').trim();

// One chat line, always "@character ...": never a slash command, never a second line. The title is cut to fit.
function fitLine(character, title, make) {
  const c = str(character).trim();
  if (!CHARACTER_RE.test(c)) return '';
  const name = cleanTitle(title);
  const room = WHISPER_MAX - make(c, '').length;
  if (room < 1) return '';
  const t = name.length > room ? name.slice(0, Math.max(0, room - 1)).trimEnd() + '…' : name;
  const line = make(c, t);
  return line.length <= WHISPER_MAX && line.startsWith('@') ? line : '';
}

function buildWhisper(character, title, lang, amount, currency) {
  const priced = amount > 0 && CURRENCIES.includes(currency);
  const value = priced ? `${fmtAmount(amount, lang)} ${CURRENCY_NAMES[currency]}` : '';
  const en = (c, t) => `@${c} Hi, I want to hire your "${t}" service${priced ? ` for ${value}` : ''} (Guia do Exilado).`;
  const pt = (c, t) => `@${c} Olá, quero contratar seu serviço "${t}"${priced ? ` por ${value}` : ''} (Guia do Exilado).`;
  return fitLine(character, title, lang === 'en' ? en : pt);
}

// Bulk listings are sales only, so the whisperer always asks to buy.
function buildBulkWhisper(character, kind, title, qty, unit, currency, lang) {
  if (kind !== 'sell' || !CURRENCIES.includes(currency) || !isInt(qty, 1, MAX_QTY) || !(unit > 0)) return '';
  const cur = CURRENCY_NAMES[currency];
  const total = fmtAmount(unit * qty, lang);
  const en = (c, t) => `@${c} Hi, I want to buy ${qty}x ${t} for ${total} ${cur} (Guia do Exilado).`;
  const pt = (c, t) => `@${c} Olá, quero comprar ${qty}x ${t} por ${total} ${cur} (Guia do Exilado).`;
  return fitLine(character, title, lang === 'en' ? en : pt);
}

function whisperFor(service, lang, qty) {
  if (service.kind === 'service') return buildWhisper(service.character, service.title, lang, service.amount, service.currency);
  return buildBulkWhisper(service.character, service.kind, service.title, qty, service.amount, service.currency, lang);
}

// Bulk requests need a quantity between the listing minimum and its total.
function needDealQty(service, qty) {
  if (service.kind === 'service') return null;
  const n = num(qty);
  if (!isInt(n, service.minQty || 1, service.qty || 0)) throw new ServiceError('bad_input');
  return n;
}

function makeVerifier() {
  return crypto.randomBytes(32).toString('base64url');
}

function challengeOf(verifier) {
  return crypto.createHash('sha256').update(String(verifier), 'ascii').digest('base64url');
}

// The done page of our own Worker, with a plausible state: anything else is ignored.
function doneState(url, base) {
  try {
    const u = new URL(url);
    const b = new URL(base);
    if (u.protocol !== 'https:' || u.host !== b.host || u.pathname !== '/oauth/done') return '';
    const state = u.searchParams.get('state') || '';
    return STATE_RE.test(state) ? state : '';
  } catch {
    return '';
  }
}

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const bool = (v) => v === true;
const time = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const list = (v, max, fn) => (Array.isArray(v) ? v.slice(0, max).map(fn).filter(Boolean) : []);

function cleanRep(r) {
  const o = isObj(r) ? r : {};
  const count = Number.isSafeInteger(o.count) && o.count > 0 ? o.count : 0;
  const average = typeof o.average === 'number' && o.average >= 1 && o.average <= 5 ? Math.round(o.average * 10) / 10 : null;
  return { count, average, tier: TIERS.includes(o.tier) ? o.tier : 'none' };
}

function cleanUser(u) {
  if (!isObj(u) || !DISCORD_ID_RE.test(str(u.id))) return null;
  return { id: str(u.id), name: cleanText(u.name, 40) };
}

function cleanLink(l) {
  if (!isObj(l)) return null;
  const id = cleanId(l.id);
  const character = str(l.character).trim();
  if (!id || !CHARACTER_RE.test(character)) return null;
  return {
    id,
    character,
    account: cleanText(l.account, 40),
    league: cleanText(l.league, 40),
    verified: bool(l.verified),
    verifiedAt: time(l.verifiedAt) || null,
  };
}

const intOrNull = (v, min, max) => (isInt(v, min, max) ? v : null);

function cleanSchedule(o) {
  if (!isObj(o)) return null;
  const days = intOrNull(o.days, 1, 127);
  const fromMin = intOrNull(o.fromMin, 0, DAY_MIN - 1);
  const toMin = intOrNull(o.toMin, 0, DAY_MIN - 1);
  const tz = intOrNull(o.tz, -720, 840);
  return days === null || fromMin === null || toMin === null || tz === null ? null : { days, fromMin, toMin, tz };
}

function cleanService(s) {
  if (!isObj(s)) return null;
  const id = cleanId(s.id);
  const character = str(s.character).trim();
  const owner = cleanUser(s.owner);
  // No kind = an old service; an unknown kind (the dropped 'buy') is left out.
  const kind = s.kind == null ? 'service' : s.kind;
  if (!KINDS.includes(kind)) return null;
  const amount = typeof s.amount === 'number' && s.amount > 0 && s.amount <= MAX_AMOUNT ? Math.round(s.amount * 100) / 100 : 0;
  if (!id || !TYPES_OF[kind].includes(s.type) || !CHARACTER_RE.test(character) || !owner || !amount || !CURRENCIES.includes(s.currency)) return null;
  const bulk = kind !== 'service';
  const qty = bulk ? intOrNull(s.qty, 1, MAX_QTY) : null;
  const minQty = bulk && qty ? intOrNull(s.minQty, 1, qty) : null;
  if (bulk && (!qty || !minQty)) return null;
  return {
    id,
    kind,
    type: s.type,
    title: cleanText(s.title, LIMITS.title[1]),
    amount,
    currency: s.currency,
    qty,
    minQty,
    eta: !bulk && ETAS.includes(s.eta) ? s.eta : null,
    needs: bulk ? '' : cleanText(s.needs, LIMITS.needs[1]),
    schedule: cleanSchedule(s.schedule),
    details: cleanText(s.details, LIMITS.details[1]),
    league: cleanText(s.league, 40),
    character,
    verified: bool(s.verified),
    owner,
    rep: cleanRep(s.rep),
    createdAt: time(s.createdAt),
    expiresAt: time(s.expiresAt),
  };
}

const REQUEST_KINDS = ['service', 'sale'];

function cleanRequest(r) {
  if (!isObj(r)) return null;
  const id = cleanId(r.id);
  const character = str(r.character).trim();
  if (!id) return null;
  return {
    id,
    serviceId: cleanId(r.serviceId) || null,
    character: CHARACTER_RE.test(character) ? character : '',
    title: cleanText(r.title, LIMITS.title[1]),
    qty: intOrNull(r.qty, 1, MAX_QTY),
    // Missing on an older Worker: the screen then shows no label.
    kind: REQUEST_KINDS.includes(r.kind) ? r.kind : null,
    createdAt: time(r.createdAt),
    canVouch: bool(r.canVouch),
    vouched: bool(r.vouched),
  };
}

function cleanServices(reply) {
  const o = isObj(reply) ? reply : {};
  return { services: list(o.services, MAX_SERVICES, cleanService), at: time(o.at) || Date.now() };
}

function cleanMe(reply) {
  const o = isObj(reply) ? reply : {};
  const user = cleanUser(o.user);
  if (!user) throw new ServiceError('server');
  return {
    loggedIn: true,
    user,
    links: list(o.links, MAX_LINKS, cleanLink),
    services: list(o.services, MAX_SERVICES, cleanService),
    rep: cleanRep(o.rep),
    verifyUrl: typeof o.verifyUrl === 'string' && /^https:\/\/(discord\.com|discord\.gg)\/[\w/.-]{1,120}$/.test(o.verifyUrl) ? o.verifyUrl : null,
  };
}

function cleanRequests(reply) {
  return list(isObj(reply) ? reply.requests : null, MAX_REQUESTS, cleanRequest);
}

function cleanClaim(reply) {
  const o = isObj(reply) ? reply : {};
  const token = str(o.token);
  if (!TOKEN_RE.test(token)) throw new ServiceError('server');
  return { token, user: cleanUser(o.user) };
}

// Server code from an error reply, or one picked from the HTTP status.
function codeOf(status, reply) {
  const code = isObj(reply) ? str(reply.error) : '';
  if (ERROR_CODES.includes(code)) return code;
  if (status === 401) return 'login';
  if (status === 403) return 'banned';
  if (status === 404) return 'not_found';
  if (status === 409) return 'already';
  if (status === 429) return 'limit';
  return 'server';
}

function errorText(code) {
  switch (code) {
    case 'bad_input':
      return tr('Confira os campos e tente de novo.', 'Check the fields and try again.');
    case 'login':
      return tr('Entre com o Discord para fazer isso.', 'Sign in with Discord to do this.');
    case 'banned':
      return tr('Sua conta está bloqueada nos serviços.', 'Your account is blocked from services.');
    case 'not_found':
      return tr('Não encontrado. Atualize a lista.', 'Not found. Refresh the list.');
    case 'taken':
      return tr('Esse personagem já está ligado a outra conta.', 'That character is already linked to another account.');
    case 'limit':
      return tr('Você chegou ao limite. Tente de novo mais tarde.', 'You reached the limit. Try again later.');
    case 'full_service':
      return tr('Você já tem 2 serviços no ar. Apague um para anunciar outro.', 'You already have 2 services up. Delete one to post another.');
    case 'full_sell':
      return tr('Você já tem 4 vendas no ar. Apague uma para anunciar outra.', 'You already have 4 sales up. Delete one to post another.');
    case 'too_soon':
      return tr('Ainda é cedo. Avalie 15 minutos depois do pedido.', 'Too soon. Rate 15 minutes after the request.');
    case 'young':
      return tr('Sua conta do Discord é muito nova para avaliar.', 'Your Discord account is too new to rate.');
    case 'not_verified':
      return tr('Confira o personagem no Discord antes de anunciar.', 'Verify the character on Discord before posting.');
    case 'self':
      return tr('Esse serviço é seu.', 'This service is yours.');
    case 'already':
      return tr('Isso já foi feito.', 'That was already done.');
    case 'offline':
      return tr('Os serviços estão fora do ar agora. Tente de novo daqui a pouco.', 'Services are offline right now. Try again soon.');
    case 'focus':
      return tr('Abra o jogo para sussurrar.', 'Open the game to whisper.');
    case 'busy':
      return tr('Aguarde um instante.', 'Wait a moment.');
    case 'failed':
      return tr('O jogo saiu da frente antes do sussurro. Clique de novo.', 'The game lost focus before the whisper. Click again.');
    case 'cancelled':
      return tr('O login foi cancelado.', 'Sign-in was cancelled.');
    default:
      return tr('Os serviços tiveram um problema. Tente de novo daqui a pouco.', 'Services had a problem. Try again soon.');
  }
}

Object.assign(exports, {
  KINDS,
  SERVICE_TYPES,
  BULK_TYPES,
  CURRENCIES,
  ETAS,
  CHARACTER_RE,
  ACCOUNT_RE,
  LEAGUE_RE,
  LINK_RE,
  TOKEN_RE,
  WHISPER_MAX,
  MAX_BODY,
  ServiceError,
  cleanText,
  cleanId,
  needId,
  needLeague,
  needKind,
  validateLink,
  validateService,
  validateVouch,
  bodyOf,
  buildWhisper,
  buildBulkWhisper,
  whisperFor,
  needDealQty,
  fmtAmount,
  makeVerifier,
  challengeOf,
  doneState,
  cleanRep,
  cleanService,
  cleanServices,
  cleanMe,
  cleanRequests,
  cleanClaim,
  codeOf,
  errorText,
});
