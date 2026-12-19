'use strict';
// Maxroll planner → followed build. Each profile ("Leveling", "Endgame") splits into its sub-steps (Act1, Act2...) when it has them.
const model = require('./follow-model.cjs');
const common = require('./import-common.cjs');
const { pairStages } = require('./pob-follow.cjs');
const { HOSTS } = require('./import-input.cjs');
const { fail } = require('./follow-errors.cjs');

const PLANNER_API = 'https://planners.maxroll.gg/profiles/poe2/';
const RE_GUIDE_PROFILE = /data-poe2-profile=["']([A-Za-z0-9_-]{1,80})["']/;
// A guide page's own planner sits in its planner embeds (<div class="poe2-embed" data-poe2-id="planner">);
// item links in the text can carry another variant's profile and come first.
const RE_GUIDE_TAG = /<[a-z][^>]*\bdata-poe2-profile=["']([A-Za-z0-9_-]{1,80})["'][^>]*>/gi;
const RE_PLANNER_EMBED = /\bdata-poe2-id=["']planner["']/i;
// Maxroll slot names that slotOf does not read; the second weapon set is left out like in PoB.
const SLOT_NAMES = {
  BodyArmour: 'Body Armour',
  Helm: 'Helmet',
  Offhand: 'Offhand',
  Weapon2: null,
  Offhand2: null,
};
const PLACEHOLDER_ITEM_NAME = 'New Item';

const arr = (v) => (Array.isArray(v) ? v : []);
const minLevel = (o) =>
  Number.isInteger(o?.buildMetadata?.minLevel) && o.buildMetadata.minLevel > 0
    ? o.buildMetadata.minLevel
    : null;

function gemOf(g) {
  const known = common.gemById(g?.id);
  return {
    name: known?.name || common.humanizeGameId(g?.id),
    support: known ? known.support : /SupportGem/.test(String(g?.id)),
    level: Number.isInteger(g?.level) && g.level > 0 ? g.level : null,
    gameId: String(g?.id || ''),
  };
}

function groupsOf(step) {
  return arr(step?.skills)
    .map((s) => ({
      label: '',
      enabled: true,
      gems: arr(s?.gems)
        .filter((g) => g?.id)
        .map(gemOf),
    }))
    .filter((g) => g.gems.length);
}

const nodeId = (n) => (typeof n === 'number' ? n : Number(n?.id));

// History is either a flat node list or steps of { add: [...], remove: [...] } replayed in order.
// A point given as { id, set: 1 | 2 } only counts with that weapon set.
function treeOf(variant) {
  const nodes = new Map();
  const add = (n) => nodes.set(nodeId(n), n?.set === 1 || n?.set === 2 ? n.set : 0);
  for (const h of arr(variant?.history)) {
    if (h && typeof h === 'object' && (Array.isArray(h.add) || Array.isArray(h.remove))) {
      for (const n of arr(h.add)) add(n);
      for (const n of arr(h.remove)) nodes.delete(nodeId(n));
    } else add(h);
  }
  const ids = (want) => [...nodes].filter(([n, set]) => Number.isInteger(n) && n > 0 && (want == null || set === want)).map(([n]) => n);
  const list = ids(null);
  return list.length ? { version: '', nodes: list, ...model.treeSets({ set1: ids(1), set2: ids(2) }) } : null;
}

const RE_RANGE = /\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g;

// "(65-74)% increased Spell Damage" + { spell_damage_+%: 70 } → "70% increased Spell Damage"; a range with no rolled value stays.
function fillRanges(lines, rolled) {
  const left = Object.values(rolled || {}).filter((v) => typeof v === 'number');
  return lines.map((line) =>
    line.replace(RE_RANGE, (whole, lo, hi) => {
      const [a, b] = [Number(lo), Number(hi)].sort((x, y) => x - y);
      const i = left.findIndex((v) => (v >= a && v <= b) || (Math.abs(v) >= a && Math.abs(v) <= b));
      if (i < 0) return whole;
      const v = left.splice(i, 1)[0];
      // "reduced" stats are stored negative against a positive range; a range that allows negatives keeps the sign.
      return String(a < 0 ? v : Math.abs(v));
    }).replace(/\+-(?=\d)/g, '-'),
  );
}

function modTexts(group) {
  const out = [];
  for (const [modId, rolled] of Object.entries(group || {})) {
    const lines = common.modLinesById(modId);
    if (lines) out.push(...fillRanges(lines, rolled));
  }
  return out;
}

// Rares in the planner are often unnamed and their bases are internal ids; uniques come by game id.
function itemOf(it) {
  const unique = it?.unique ? common.uniqueById(it.unique) : null;
  const name = it?.name && it.name !== PLACEHOLDER_ITEM_NAME ? String(it.name) : unique?.name || '';
  const implicits = [...modTexts(it?.mods?.enchant), ...modTexts(it?.mods?.implicit)];
  const explicits = ['fractured', 'explicit', 'crafted'].flatMap((g) => modTexts(it?.mods?.[g]));
  return {
    name,
    base: unique?.base || '',
    rarity: String(it?.rarity || ''),
    mods: [...implicits, ...explicits],
    implicitCount: implicits.length,
  };
}

function itemsOf(variant, items) {
  const out = [];
  for (const [rawSlot, itemId] of Object.entries(variant?.items || {})) {
    const slotName = Object.hasOwn(SLOT_NAMES, rawSlot) ? SLOT_NAMES[rawSlot] : rawSlot;
    const slot = slotName ? model.slotOf(slotName) : null;
    const it = items && Object.hasOwn(items, itemId) ? items[itemId] : null;
    if (!slot || !it) continue;
    const item = itemOf(it);
    if (item.name || item.mods.length) out.push({ slot, ...item });
  }
  return out;
}

function profileNotes(profile) {
  const w = profile?.widgetNotes || {};
  return common.joinNotes([
    common.richText(w.skills),
    common.richText(w.passives),
    common.richText(w.equipment),
  ]);
}

function stagesOfProfile(profile, index, items) {
  const steps = arr(profile?.skills?.steps).map((s) => ({ ...s, title: String(s?.name || '') }));
  const trees = arr(profile?.passives?.variants).map((v) => ({
    ...v,
    title: String(v?.name || ''),
  }));
  const gear = arr(profile?.equipment?.variants).map((v) => ({
    ...v,
    title: String(v?.name || ''),
  }));
  const pairs =
    steps.length || trees.length || gear.length ? pairStages(steps, trees, gear) : [{ title: '' }];
  const name = String(profile?.name || '');
  return pairs.map((p, i) => {
    // The profile's level starts its first sub-step; the others use the equipment or skill step level.
    const level =
      i === 0
        ? (minLevel(profile) ?? minLevel(p.itemSet) ?? minLevel(p.skills))
        : (minLevel(p.itemSet) ?? minLevel(p.skills));
    const sub = pairs.length > 1 ? p.title : '';
    return model.makeStage({
      id: `${index + 1}.${i + 1}`,
      title: sub && name ? `${name}: ${sub}` : name || sub,
      level,
      groups: groupsOf(p.skills),
      tree: treeOf(p.spec),
      items: itemsOf(p.itemSet, items),
      notes: i === 0 ? profileNotes(profile) : '',
    });
  });
}

// "Druid1" → "Druid": the planner keeps the class in its ascendancy code.
function classOf(profile) {
  const m = /^([A-Za-z]+)\d*$/.exec(String(profile?.ascendancy || ''));
  return m ? m[1] : '';
}

// planner = the JSON from planners.maxroll.gg (its "data" is JSON text).
function buildFromMaxrollPlanner(planner, opts = {}) {
  let data = planner?.data;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      fail('invalid');
    }
  }
  const profiles = arr(data?.profiles);
  if (!profiles.length) fail('invalid');
  const stages = profiles.flatMap((p, i) => stagesOfProfile(p, i, data.items || {}));
  return model.makeBuild({
    id: opts.id,
    name: model.cleanTitle(planner?.name) || String(profiles[0]?.name || ''),
    className: classOf(profiles[0]),
    ascendancy: '',
    sourceKind: 'maxroll',
    sourceUrl: opts.sourceUrl,
    importedAt: opts.importedAt,
    stages,
  });
}

function plannerIdFromGuide(html) {
  const text = String(html || '');
  for (const m of text.matchAll(RE_GUIDE_TAG)) if (RE_PLANNER_EMBED.test(m[0])) return m[1];
  return RE_GUIDE_PROFILE.exec(text)?.[1] || null;
}

// One guide page and one planner per import: when the player follows a build, and once at app start for the followed one.
async function importMaxroll(target, opts, deps) {
  let id = target.id;
  let sourceUrl = target.url;
  if (target.kind === 'maxroll-guide') {
    id = plannerIdFromGuide(
      await deps.fetchText(target.url, { hosts: [HOSTS.maxroll], accept: 'text/html' }),
    );
    if (!id) fail('not-found');
    sourceUrl = target.url;
  }
  const planner = await deps.fetchJson(PLANNER_API + encodeURIComponent(id), {
    hosts: [HOSTS.maxrollPlanner],
  });
  return buildFromMaxrollPlanner(planner, { ...opts, sourceUrl });
}

Object.assign(exports, { buildFromMaxrollPlanner, plannerIdFromGuide, importMaxroll });
