'use strict';
// Gem setups and passive trees from a PoB2 build XML. Pure: no Electron or file access.
// Builds older than skill sets keep <Skill> right under <Skills>; they become set 1.

// An entity past the last Unicode code point stays as text (fromCodePoint would throw).
const codePoint = (cp, raw) => (cp <= 0x10ffff ? String.fromCodePoint(cp) : raw);

function decodeXml(val) {
  return String(val || '')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (m, n) => codePoint(Number(n), m))
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => codePoint(parseInt(n, 16), m))
    .replace(/&amp;/g, '&');
}

function attrsOf(text) {
  const out = {};
  for (const m of String(text || '').matchAll(/([A-Za-z_][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1]] = decodeXml(m[2] ?? m[3] ?? '');
  return out;
}

// One pass with indexOf: a lazy regex rescans to the end for every unclosed tag (slow on a broken paste).
function* tagsOf(xml, tag) {
  const s = String(xml || '');
  const open = new RegExp(`<${tag}\\b([^>]*?)(\\/?)>`, 'g');
  const close = `</${tag}>`;
  let closed = true;
  let m;
  while ((m = open.exec(s))) {
    if (m[2]) {
      yield { attrs: m[1], body: '' };
      continue;
    }
    const start = m.index + m[0].length;
    const end = closed ? s.indexOf(close, start) : -1;
    if (end < 0) {
      closed = false;
      continue;
    }
    yield { attrs: m[1], body: s.slice(start, end) };
    open.lastIndex = end + close.length;
  }
}

function block(xml, tag) {
  for (const t of tagsOf(xml, tag)) return { attrs: attrsOf(t.attrs), body: t.body };
  return null;
}

function blocks(xml, tag) {
  return [...tagsOf(xml, tag)].map((t) => ({ attrs: attrsOf(t.attrs), body: t.body }));
}

function numberOr(v, fallback) {
  const n = Number(v);
  return v !== undefined && v !== '' && v !== 'nil' && Number.isFinite(n) ? n : fallback;
}

function parseGem(attrs) {
  const gemId = attrs.gemId || '';
  const skillId = attrs.skillId || '';
  return {
    name: attrs.nameSpec || '',
    support: /SupportGem/i.test(gemId) || /^Support/.test(skillId),
    enabled: attrs.enabled === undefined ? true : attrs.enabled === 'true',
    level: numberOr(attrs.level, null),
    quality: numberOr(attrs.quality, 0),
    gemId,
  };
}

function parseGroup(skill) {
  const a = skill.attrs;
  return {
    label: a.label || '',
    enabled: a.enabled === 'true' || a.active === 'true',
    slot: a.slot || '',
    // Skills granted by an item or a passive (not socketed by the player) have a source.
    source: a.source || '',
    gems: [...skill.body.matchAll(/<Gem\b([^>]*?)\/?>/g)].map((m) => parseGem(attrsOf(m[1]))),
  };
}

function parseSkillSets(xml) {
  const skills = block(xml, 'Skills');
  if (!skills) return [];
  const activeId = numberOr(skills.attrs.activeSkillSet, 1);
  const sets = blocks(skills.body, 'SkillSet');
  const raw = sets.length ? sets.map((s, i) => ({ id: numberOr(s.attrs.id, i + 1), title: s.attrs.title || '', body: s.body })) : [{ id: 1, title: '', body: skills.body }];
  return raw.map((s) => ({
    id: s.id,
    title: s.title,
    active: s.id === activeId,
    groups: blocks(s.body, 'Skill').map(parseGroup),
  }));
}

const nodeList = (text) =>
  String(text || '')
    .split(',')
    .map((x) => Number(x.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);

// Points that only count with one weapon set: <WeaponSet1 nodes="..."/> inside the Spec (they are in "nodes" too).
function weaponSetsOf(body) {
  const out = {};
  for (const n of [1, 2]) {
    const ids = nodeList(block(body, `WeaponSet${n}`)?.attrs.nodes);
    if (ids.length) out[`set${n}`] = ids;
  }
  return out;
}

// Attribute picked on each attribute point: <AttributeOverride strNodes="..." dexNodes="..." intNodes="..."/> inside the Spec.
function attributesOf(body) {
  const a = block(body, 'AttributeOverride')?.attrs || {};
  const out = {};
  for (const k of ['str', 'dex', 'int']) {
    const ids = nodeList(a[`${k}Nodes`]);
    if (ids.length) out[k] = ids;
  }
  return out;
}

function parseTreeSpecs(xml) {
  const tree = block(xml, 'Tree');
  if (!tree) return [];
  const activeId = numberOr(tree.attrs.activeSpec, 1);
  return blocks(tree.body, 'Spec').map((s, i) => {
    const a = s.attrs;
    const nodes = nodeList(a.nodes);
    return {
      id: i + 1,
      title: a.title || '',
      active: i + 1 === activeId,
      treeVersion: a.treeVersion || '',
      classId: numberOr(a.classId, 0),
      ascendClassId: numberOr(a.ascendClassId, 0),
      nodes,
      ...weaponSetsOf(s.body),
      ...attributesOf(s.body),
    };
  });
}

// Lines PoB writes about the item, not its modifiers.
const ITEM_META = /^(?:Unique ID|Item Level|Quality|LevelReq|Level|Sockets|Rune|Limited to|Radius|Requires|Implicits|Armour|Evasion|Evasion Rating|Energy Shield|Ward|Spirit|Block|Charm Slots|Catalyst|CatalystQuality|Talisman Tier|Has Alt Variant|Selected Variant|Variant|League|Source|Prefix|Suffix|Crafted|Note|Item Class|ArmourBasePercentile|EvasionBasePercentile|EnergyShieldBasePercentile)\b[^:]*:/i;
const ITEM_FLAGS = /^(?:Corrupted|Mirrored|Fractured Item|Synthesised Item|Sanctified|Unidentified|Split|Desecrated)$/i;

function itemLines(body) {
  return decodeXml(String(body || '').replace(/<[^>]+>/g, ''))
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

function stripModTags(line) {
  return line.replace(/^(?:\{[^}]*\}\s*)+/, '').trim();
}

function parseItem(body) {
  const lines = itemLines(body);
  const rarityLine = /^Rarity:\s*(\w+)/i.exec(lines[0] || '');
  if (!rarityLine) return null;
  const rarity = rarityLine[1].toLowerCase();
  let i = 1;
  const name = lines[i++] || '';
  const twoLines = (rarity === 'rare' || rarity === 'unique') && lines[i] && !ITEM_META.test(lines[i]) && !ITEM_FLAGS.test(lines[i]);
  const base = twoLines ? lines[i++] : name;
  let implicitCount = 0;
  const mods = [];
  for (; i < lines.length; i++) {
    const l = lines[i];
    const imp = /^Implicits:\s*(\d+)/i.exec(l);
    if (imp) implicitCount = Number(imp[1]);
    else if (!ITEM_META.test(l) && !ITEM_FLAGS.test(l)) mods.push(stripModTags(l));
  }
  return { name, base, rarity, mods: mods.filter(Boolean), implicitCount: Math.min(implicitCount, mods.length) };
}

function parseItems(xml) {
  const items = block(xml, 'Items');
  if (!items) return { activeSetId: 0, sets: [], byId: new Map() };
  const byId = new Map();
  for (const m of tagsOf(items.body, 'Item')) {
    const id = numberOr(attrsOf(m.attrs).id, 0);
    const item = parseItem(m.body);
    if (id && item) byId.set(id, item);
  }
  const activeSetId = numberOr(items.attrs.activeItemSet, 1);
  const sets = blocks(items.body, 'ItemSet').map((s, i) => {
    const id = numberOr(s.attrs.id, i + 1);
    const slots = {};
    for (const m of s.body.matchAll(/<Slot\b([^>]*?)\/?>/g)) {
      const a = attrsOf(m[1]);
      const itemId = numberOr(a.itemId, 0);
      if (itemId && a.name && !/swap/i.test(a.name)) slots[a.name] = itemId;
    }
    return { id, title: s.attrs.title || '', active: id === activeSetId, slots };
  });
  return { activeSetId, sets, byId };
}

// PoB colours note text with ^0-^9 and ^xRRGGBB.
function parseNotes(xml) {
  const notes = block(xml, 'Notes');
  if (!notes) return '';
  return decodeXml(notes.body)
    .replace(/\^x[0-9a-f]{6}/gi, '')
    .replace(/\^\d/g, '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseBuildMeta(xml) {
  const b = block(xml, 'Build');
  const a = b ? b.attrs : {};
  // PoB writes "None" when the character has no ascendancy yet.
  const asc = /^none$/i.test(a.ascendClassName || '') ? '' : a.ascendClassName || '';
  return { className: a.className || '', ascendClassName: asc, level: numberOr(a.level, 0), targetVersion: a.targetVersion || '' };
}

function isPobXml(xml) {
  return /^\s*(?:<\?xml[\s\S]*?\?>\s*)?<PathOfBuilding2?\b/.test(String(xml || ''));
}

function parseBuildData(xml) {
  return { meta: parseBuildMeta(xml), skillSets: parseSkillSets(xml), treeSpecs: parseTreeSpecs(xml) };
}

Object.assign(exports, { parseSkillSets, parseTreeSpecs, parseBuildMeta, parseBuildData, parseItem, parseItems, parseNotes, isPobXml });
