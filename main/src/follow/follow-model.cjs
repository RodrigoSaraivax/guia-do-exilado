'use strict';
// Followed build, the same shape for every source (PoB, Mobalytics, Maxroll, poe.ninja). Pure: no Electron or file access.

const FOLLOW_FORMAT = 1;
const MAX_LEVEL = 100;

function fold(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

function validLevel(n) {
  return Number.isInteger(n) && n >= 1 && n <= MAX_LEVEL ? n : null;
}

// Mobalytics adds "{3}" ordering marks to titles ("Act 1 {1}").
function cleanTitle(title) {
  return String(title || '')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const RE_ACT = /\b(?:act|ato)\s*(\d)\b/;
const RE_RANGE = /(?:^|[^\d])(\d{1,3})\s*(?:-|–|ao|a|to)\s*(\d{1,3})(?!\d)/;
const RE_UP_TO = /\b(?:ate|up to|until|till)\s+(?:o\s+)?(?:level|lvl|lv|nivel|nv)?\.?\s*\d{1,3}\b/;
const RE_LABELED = /\b(?:level|lvl|lv|nivel|nv)\.?\s*(\d{1,3})\b/;
const RE_PLUS = /(?:^|[^\d])(\d{1,3})\s*\+/;

// Start level and act written in a stage title, in English or Portuguese ("Level 15-28 (Act 2)", "Do 15 ao 30", "59+", "Até level 14").
function levelHints(title) {
  const t = fold(cleanTitle(title));
  const act = RE_ACT.exec(t);
  // "Act 4+" names an act, not level 4.
  const lv = t.replace(/\b(?:act|ato)\s*\d\s*\+?/g, ' ');
  const range = RE_RANGE.exec(lv);
  const labeled = RE_LABELED.exec(lv);
  const plus = RE_PLUS.exec(lv);
  let level = null;
  if (range && Number(range[1]) < Number(range[2])) level = validLevel(Number(range[1]));
  else if (RE_UP_TO.test(lv)) level = 1;
  else if (labeled) level = validLevel(Number(labeled[1]));
  else if (plus) level = validLevel(Number(plus[1]));
  return { level, act: act ? Number(act[1]) : null };
}

// PoB, Mobalytics and Maxroll name the equipment slots differently.
const SLOT_ALIASES = {
  weapon: ['weapon 1', 'weapon', 'mainhand', 'main hand', 'weapon1'],
  offhand: ['weapon 2', 'offhand', 'off hand', 'weapon2', 'shield'],
  helmet: ['helmet', 'helm'],
  body: ['body armour', 'body armor', 'body', 'chest'],
  gloves: ['gloves'],
  boots: ['boots'],
  amulet: ['amulet'],
  ring1: ['ring 1', 'ring', 'leftring', 'left ring', 'ring1'],
  ring2: ['ring 2', 'rightring', 'right ring', 'ring2'],
  ring3: ['ring 3', 'extraring', 'extra ring', 'ring3'],
  belt: ['belt'],
};

const SLOT_ORDER = ['weapon', 'offhand', 'helmet', 'body', 'gloves', 'boots', 'amulet', 'ring1', 'ring2', 'ring3', 'belt'];

function slotOf(name) {
  const n = fold(name)
    .replace(/([a-z])([0-9])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  for (const [slot, names] of Object.entries(SLOT_ALIASES)) if (names.includes(n) || names.includes(n.replace(/ /g, ''))) return slot;
  const extra = /^(flask|charm)\s*(\d)$/.exec(n);
  return extra ? `${extra[1]}${extra[2]}` : null;
}

// Weapon set 1/2 points and the attribute picked on attribute points (all in "nodes" too), kept only when present.
function treeSets(t) {
  const out = {};
  for (const k of ['set1', 'set2', 'str', 'dex', 'int']) {
    const ids = Array.isArray(t?.[k]) ? t[k].filter((n) => Number.isInteger(n) && n > 0) : [];
    if (ids.length) out[k] = ids;
  }
  return out;
}

// Item and gem art the source gives (poe.ninja): only GGG's image host, same as the window CSP.
const RE_GAME_ICON = /^https:\/\/web\.poecdn\.com\/[^\s"'<>()\\]{1,400}$/;
const gameIcon = (v) => (typeof v === 'string' && RE_GAME_ICON.test(v) ? v : '');

function makeStage(fields) {
  const hints = levelHints(fields.title);
  const sourceLevel = validLevel(fields.level);
  const tree = fields.tree && Array.isArray(fields.tree.nodes) && fields.tree.nodes.length ? fields.tree : null;
  return {
    id: String(fields.id ?? ''),
    title: cleanTitle(fields.title),
    level: sourceLevel ?? hints.level,
    levelFrom: sourceLevel != null ? 'source' : hints.level != null ? 'title' : null,
    act: hints.act,
    userLevel: null,
    skipped: false,
    groups: Array.isArray(fields.groups) ? fields.groups.filter((g) => g && Array.isArray(g.gems) && g.gems.length) : [],
    tree,
    items: Array.isArray(fields.items) ? fields.items.filter((i) => i && i.slot && (i.name || i.mods?.length)) : [],
    notes: String(fields.notes || '').trim(),
  };
}

function hasContent(stage) {
  return Boolean(stage && (stage.groups.length || stage.tree || stage.items.length || stage.notes));
}

function makeBuild(fields) {
  return {
    format: FOLLOW_FORMAT,
    id: String(fields.id || ''),
    name: String(fields.name || '').trim(),
    className: String(fields.className || ''),
    ascendancy: String(fields.ascendancy || ''),
    source: { kind: String(fields.sourceKind || 'pob'), url: String(fields.sourceUrl || '') },
    importedAt: Number(fields.importedAt) || 0,
    notes: String(fields.notes || '').trim(),
    stages: (fields.stages || []).filter(hasContent),
    pob: null,
  };
}

Object.assign(exports, { FOLLOW_FORMAT, fold, cleanTitle, levelHints, slotOf, SLOT_ORDER, treeSets, gameIcon, makeStage, makeBuild });
