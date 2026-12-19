// Usage: node dataParser/import-poe2db-craft.mjs [slug ...] (no arguments = every class; pages cached in dataParser/.cache-poe2db/)
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const cacheDir = path.join(import.meta.dirname, '.cache-poe2db');
const outDir = path.join(root, 'renderer', 'public', 'data', 'craft');
const UA = 'Mozilla/5.0 (compatible; guia-do-exilado-import; +https://github.com/zahduk/guia-do-exilado)';

export const CLASSES = [
  // One-hand weapons
  { slug: 'Claws', group: 'weapon', kind: 'claw' },
  { slug: 'Daggers', group: 'weapon', kind: 'dagger' },
  { slug: 'Flails', group: 'weapon', kind: 'flail' },
  { slug: 'One_Hand_Axes', group: 'weapon', kind: 'axe1' },
  { slug: 'One_Hand_Maces', group: 'weapon', kind: 'mace1' },
  { slug: 'One_Hand_Swords', group: 'weapon', kind: 'sword1' },
  { slug: 'Spears', group: 'weapon', kind: 'spear' },
  { slug: 'Wands', group: 'weapon', kind: 'wand' },
  { slug: 'Sceptres', group: 'weapon', kind: 'sceptre' },
  // Two-hand weapons
  { slug: 'Bows', group: 'weapon', kind: 'bow' },
  { slug: 'Crossbows', group: 'weapon', kind: 'crossbow' },
  { slug: 'Quarterstaves', group: 'weapon', kind: 'quarterstaff' },
  { slug: 'Staves', group: 'weapon', kind: 'staff' },
  { slug: 'Talismans', group: 'weapon', kind: 'talisman' },
  { slug: 'Traps', group: 'weapon', kind: 'trap' },
  { slug: 'Two_Hand_Axes', group: 'weapon', kind: 'axe2' },
  { slug: 'Two_Hand_Maces', group: 'weapon', kind: 'mace2' },
  { slug: 'Two_Hand_Swords', group: 'weapon', kind: 'sword2' },
  // Off-hand
  // Since 1.0 shields are three classes (Tower = STR, Targe = STR/DEX, Crest = STR/INT).
  { slug: 'Tower_Shields', group: 'offhand', kind: 'shield' },
  { slug: 'Targes', group: 'offhand', kind: 'shield' },
  { slug: 'Crest_Shields', group: 'offhand', kind: 'shield' },
  { slug: 'Bucklers', group: 'offhand', kind: 'buckler' },
  { slug: 'Foci', group: 'offhand', kind: 'focus' },
  { slug: 'Quivers', group: 'offhand', kind: 'quiver' },
  // Armour
  { slug: 'Helmets_str', group: 'armour', kind: 'helmet', attr: 'str' },
  { slug: 'Helmets_dex', group: 'armour', kind: 'helmet', attr: 'dex' },
  { slug: 'Helmets_int', group: 'armour', kind: 'helmet', attr: 'int' },
  { slug: 'Helmets_str_dex', group: 'armour', kind: 'helmet', attr: 'str_dex' },
  { slug: 'Helmets_str_int', group: 'armour', kind: 'helmet', attr: 'str_int' },
  { slug: 'Helmets_dex_int', group: 'armour', kind: 'helmet', attr: 'dex_int' },
  { slug: 'Body_Armours_str', group: 'armour', kind: 'body', attr: 'str' },
  { slug: 'Body_Armours_dex', group: 'armour', kind: 'body', attr: 'dex' },
  { slug: 'Body_Armours_int', group: 'armour', kind: 'body', attr: 'int' },
  { slug: 'Body_Armours_str_dex', group: 'armour', kind: 'body', attr: 'str_dex' },
  { slug: 'Body_Armours_str_int', group: 'armour', kind: 'body', attr: 'str_int' },
  { slug: 'Body_Armours_dex_int', group: 'armour', kind: 'body', attr: 'dex_int' },
  { slug: 'Body_Armours_str_dex_int', group: 'armour', kind: 'body', attr: 'str_dex_int' },
  { slug: 'Gloves_str', group: 'armour', kind: 'gloves', attr: 'str' },
  { slug: 'Gloves_dex', group: 'armour', kind: 'gloves', attr: 'dex' },
  { slug: 'Gloves_int', group: 'armour', kind: 'gloves', attr: 'int' },
  { slug: 'Gloves_str_dex', group: 'armour', kind: 'gloves', attr: 'str_dex' },
  { slug: 'Gloves_str_int', group: 'armour', kind: 'gloves', attr: 'str_int' },
  { slug: 'Gloves_dex_int', group: 'armour', kind: 'gloves', attr: 'dex_int' },
  { slug: 'Boots_str', group: 'armour', kind: 'boots', attr: 'str' },
  { slug: 'Boots_dex', group: 'armour', kind: 'boots', attr: 'dex' },
  { slug: 'Boots_int', group: 'armour', kind: 'boots', attr: 'int' },
  { slug: 'Boots_str_dex', group: 'armour', kind: 'boots', attr: 'str_dex' },
  { slug: 'Boots_str_int', group: 'armour', kind: 'boots', attr: 'str_int' },
  { slug: 'Boots_dex_int', group: 'armour', kind: 'boots', attr: 'dex_int' },
  // Jewellery
  { slug: 'Rings', group: 'jewellery', kind: 'ring' },
  { slug: 'Amulets', group: 'jewellery', kind: 'amulet' },
  { slug: 'Belts', group: 'jewellery', kind: 'belt' },
  // Jewels
  { slug: 'Ruby', group: 'jewel', kind: 'jewel' },
  { slug: 'Emerald', group: 'jewel', kind: 'jewel' },
  { slug: 'Sapphire', group: 'jewel', kind: 'jewel' },
  { slug: 'Diamond', group: 'jewel', kind: 'jewel' },
  { slug: 'Time-Lost_Ruby', group: 'jewel', kind: 'jewel' },
  { slug: 'Time-Lost_Emerald', group: 'jewel', kind: 'jewel' },
  { slug: 'Time-Lost_Sapphire', group: 'jewel', kind: 'jewel' },
  { slug: 'Time-Lost_Diamond', group: 'jewel', kind: 'jewel' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function page(lang, slug) {
  fs.mkdirSync(cacheDir, { recursive: true });
  const file = path.join(cacheDir, `${lang}_${slug}.html`);
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  await sleep(1500);
  const res = await fetch(`https://poe2db.tw/${lang}/${slug}`, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${lang}/${slug}: HTTP ${res.status}`);
  const html = await res.text();
  fs.writeFileSync(file, html);
  return html;
}

const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
const text = (html) =>
  String(html ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => ENT[m])
    .replace(/[ \t]+/g, ' ')
    .trim();

// PoE2DB leaves internal stat lines and "[Shown|Link]" markup in augment effects.
const cleanEffect = (t) =>
  t
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => !/^(local |display )/i.test(l))
    .join('\n')
    .replace(/\[([^\]|]+)\|[^\]]+\]/g, '$1')
    .trim();

function modsView(html) {
  const key = 'new ModsView(';
  const i = html.indexOf(key);
  if (i < 0) throw new Error('ModsView não encontrado');
  const s = html.slice(i + key.length);
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let j = 0; j < s.length; j++) {
    const c = s[j];
    if (inStr) {
      if (esc) esc = false;
      else if (c === String.fromCharCode(92)) esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') {
      depth--;
      if (depth === 0) return JSON.parse(s.slice(0, j + 1));
    }
  }
  throw new Error('ModsView sem fim');
}

const idOf = (hover) => decodeURIComponent(String(hover ?? '')).replace(/^[?]s=/, '').replace(/^Data[^A-Za-z]+Mods[^A-Za-z]+/, '');
const tagsOf = (row) => (row.mod_no ?? []).map((h) => (/data-tag="([^"]+)"/.exec(h) || [])[1]).filter(Boolean);
const linkName = (html) => text(/>([^<]+)<\/a>/.exec(String(html))?.[1] ?? html);

function modRow(r, pt, src) {
  const out = {
    id: r.hover ? idOf(r.hover) : r.Code ?? '',
    fam: (r.ModFamilyList ?? [])[0] ?? '',
    gen: Number(r.ModGenerationTypeID),
    lvl: Number(r.Level),
    w: Number(r.DropChance),
    tags: tagsOf(r).filter((t) => !/_mod$/.test(t)),
    en: text(r.str),
    pt: pt ? text(pt.str) : '',
  };
  if (src === 'normal') out.name = { en: r.Name, pt: pt?.Name ?? r.Name };
  // PoE2DB writes a bare number 1 (real weights come as strings) when it has no weight for the modifier.
  if (src === 'normal' && r.DropChance === 1) out.unk = true;
  if (src === 'desecrated') out.lord = (tagsOf(r).find((t) => /_mod$/.test(t)) ?? '').replace(/_mod$/, '');
  if (src === 'desecrated') out.name = { en: r.Name, pt: pt?.Name ?? r.Name };
  if (src === 'socket') {
    out.essence = { en: linkName(r.Name), pt: pt ? linkName(pt.Name) : linkName(r.Name) };
  }
  if (src === 'source') {
    out.name = { en: r.Name, pt: pt?.Name ?? r.Name };
  }
  if (src === 'essence') {
    out.essence = { en: linkName(r.Name), pt: pt ? linkName(pt.Name) : linkName(r.Name) };
    out.perfect = r.IsPerfect === '1' || r.IsPerfect === 1;
    out.alloy = !!r.IsAlloy;
    out.removes = !!r.Removes;
    out.req = Number(r.reqlvl ?? 0);
    out.items = r.spawn_no ?? [];
  }
  return out;
}

function zip(en, pt, src, filter) {
  const rows = [];
  en.forEach((r, i) => {
    const p = pt[i] && (pt[i].Level === r.Level && JSON.stringify(pt[i].ModFamilyList) === JSON.stringify(r.ModFamilyList)) ? pt[i] : null;
    if (filter && !filter(r)) return;
    rows.push(modRow(r, p, src));
  });
  return rows;
}

function bases(html, slug) {
  const m = new RegExp(`id="(${slug.replace(/_/g, '')}Item|[A-Za-z]+BaseItem)"`).exec(html);
  const start = m ? m.index : -1;
  if (start < 0) return [];
  const end = html.indexOf('id="ModifiersCalc"', start);
  const block = html.slice(start, end > 0 ? end : start + 400000);
  return block
    .split('<div class="flex-shrink-0">')
    .slice(1)
    .map((card) => {
      const name = /<a class="whiteitem[^"]*"[^>]*>([^<]+)<\/a>/.exec(card)?.[1];
      if (!name) return null;
      const img = /<img[^>]*src="([^"]+)"/.exec(card)?.[1] ?? '';
      const props = [...card.matchAll(/<div class="property">(.*?)<\/div>/g)].map((m) => text(m[1]));
      const req = text(/<div class="requirements">(.*?)<\/div>/.exec(card)?.[1] ?? '');
      const implicit = [...card.matchAll(/<div class="implicitMod">(.*?)<\/div>/g)].flatMap((m) => text(m[1]).split('\n')).filter(Boolean);
      const lvl = Number(/Level (\d+)/.exec(req)?.[1] ?? /Nível (\d+)/.exec(req)?.[1] ?? 0);
      return { name: text(name), img, props, req, lvl, implicit };
    })
    .filter(Boolean);
}

// Jewel pages describe a single base: name from the page title, picture from og:image.
function jewelBase(html) {
  const name = text(/<title>([^<]+?) - PoE2DB/.exec(html)?.[1] ?? '');
  const img = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1] ?? '';
  return name ? [{ name, img, props: [], req: '', lvl: 0, implicit: [] }] : [];
}

function socketRows(en, pt) {
  return en.map((r, i) => ({
    name: { en: linkName(r.Name), pt: pt[i] ? linkName(pt[i].Name) : linkName(r.Name) },
    fam: (r.ModFamilyList ?? [])[0] ?? '',
    en: cleanEffect(text(r.str)),
    pt: pt[i] ? cleanEffect(text(pt[i].str)) : '',
  }));
}

// The class pages leave out augments listed for "Weapon" or "Martial Weapon, Wand or Staff" (Thrud's Might, Jiquani's...): the Augment page fills them in,
// using its labels ("Martial Weapon:", "One Hand Mace or Quarterstaff:") split on ", | or | and ".
const ALL = ['All Equipment'];
const ARMOUR = ['Armour', ...ALL];
const MARTIAL = ['Weapon', 'Martial Weapon', ...ALL];
const CASTER = ['Weapon', 'Caster Weapon', ...ALL];
const AUGMENT_SLOTS = {
  claw: [...MARTIAL, 'Claws', 'Claw'],
  dagger: [...MARTIAL, 'Daggers', 'Dagger'],
  flail: [...MARTIAL, 'Flails', 'Flail'],
  axe1: [...MARTIAL, 'One Hand Axes', 'One Hand Axe'],
  mace1: [...MARTIAL, 'One Hand Maces', 'One Hand Mace'],
  sword1: [...MARTIAL, 'One Hand Swords', 'One Hand Sword'],
  spear: [...MARTIAL, 'Spears', 'Spear'],
  wand: [...CASTER, 'Wand', 'Wands'],
  sceptre: [...CASTER, 'Sceptres', 'Sceptre'],
  bow: [...MARTIAL, 'Bows', 'Bow'],
  crossbow: [...MARTIAL, 'Crossbows', 'Crossbow'],
  quarterstaff: [...MARTIAL, 'Quarterstaves', 'Quarterstaff'],
  staff: [...CASTER, 'Staff', 'Staves'],
  talisman: [...MARTIAL, 'Talismans', 'Talisman'],
  trap: [...MARTIAL, 'Traps', 'Trap'],
  axe2: [...MARTIAL, 'Two Hand Axes', 'Two Hand Axe'],
  mace2: [...MARTIAL, 'Two Hand Maces', 'Two Hand Mace'],
  sword2: [...MARTIAL, 'Two Hand Swords', 'Two Hand Sword'],
  shield: [...ARMOUR, 'Shield', 'Shields'],
  buckler: [...ARMOUR, 'Buckler', 'Bucklers'],
  focus: [...ARMOUR, 'Focus', 'Foci'],
  body: [...ARMOUR, 'Body Armour', 'Body Armours'],
  helmet: [...ARMOUR, 'Helmet', 'Helmets'],
  gloves: [...ARMOUR, 'Gloves'],
  boots: [...ARMOUR, 'Boots'],
};

function augmentCards(html) {
  const start = html.search(/id="[A-Za-z]+Item" class="tab-pane/);
  const end = html.search(/id="[A-Za-z]+Ref"/);
  if (start < 0) throw new Error('lista de Augment não encontrada');
  return html
    .slice(start, end > start ? end : undefined)
    .split('<div class="col"><div class="d-flex')
    .slice(1)
    .map((card) => ({
      name: text(/class="whiteitem[^"]*"[^>]*>([^<]+)<\/a>/.exec(card)?.[1] ?? ''),
      imp: [...card.matchAll(/<div class="implicitMod">([\s\S]*?)<\/div>/g)].map((m) => text(m[1]).replace(/\s+/g, ' ')),
    }));
}

let augmentList = null;
async function augments() {
  augmentList ??= Promise.all([page('us', 'Augment'), page('pt', 'Augment')]).then(([us, pt]) => {
    const en = augmentCards(us);
    const br = augmentCards(pt);
    // Both pages list the same cards in the same order; a mismatch falls back to English.
    return en.map((a, i) => ({ ...a, pt: br.length === en.length && br[i].imp.length === a.imp.length ? br[i] : a }));
  });
  return augmentList;
}

const slotsOf = (line) => line.slice(0, line.indexOf(':')).split(/, | or | and /).map((s) => s.trim());
const effectOf = (line) => line.slice(line.indexOf(':') + 1).trim();

async function missingAugments(kind, have) {
  const slots = AUGMENT_SLOTS[kind];
  if (!slots) return [];
  const names = new Set(have.map((s) => s.name.en));
  const out = [];
  for (const a of await augments()) {
    if (!a.name || names.has(a.name) || /^\[DNT/.test(a.name)) continue;
    const idx = a.imp.map((l, i) => (l.includes(':') && slotsOf(l).some((s) => slots.includes(s)) ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) continue;
    out.push({
      name: { en: a.name, pt: a.pt.name || a.name },
      fam: a.name.replace(/^(Lesser|Greater|Perfect) /, '').replace(/[^A-Za-z]/g, ''),
      en: cleanEffect(idx.map((i) => effectOf(a.imp[i])).join(', ')),
      pt: cleanEffect(idx.map((i) => effectOf(a.pt.imp[i])).join(', ')),
    });
  }
  return out;
}

const SOURCES = [
  ['soul', 'soul'],
  ['destruction', 'destruction'],
  ['chronomancy', 'chronomancy'],
  ['marksman', 'marksman'],
  ['decay', 'decay'],
  ['berserking', 'berserking'],
  ['bloodmark', 'bloodmark'],
  ['breach_otherworldly', 'otherworldly'],
  ['breach_minion', 'genesis_minion'],
  ['breach_caster', 'genesis_caster'],
  ['corrupted', 'corrupted'],
  ['corruption_upgrade', 'sacrifice'],
];
function sources(en, pt) {
  const out = [];
  for (const [key, id] of SOURCES) {
    const rows = en[key] ?? [];
    if (!rows.length) continue;
    const title = (x) => text(x?.config?.[key]?.title ?? id).replace(/\s+/g, ' ');
    out.push({
      id,
      title: { en: title(en), pt: title(pt) },
      rows: rows.map((r, i) => {
        const p = pt[key]?.[i];
        const row = modRow(r, p && p.Level === r.Level ? p : null, 'source');
        row.gen = Number(r.ModGenerationTypeID);
        return row;
      }),
    });
  }
  return out;
}

// Class pages are titled with the slug, so official names come from the app's name list.
const NAMES_PT = JSON.parse(fs.readFileSync(path.join(root, 'renderer', 'public', 'data', 'names-pt.json'), 'utf8'));
function classTitle({ slug, attr }, ptHtml) {
  const en = (attr ? slug.slice(0, -(attr.length + 1)) : slug).replace(/_/g, ' ');
  const pt = NAMES_PT.classes?.[en] ?? text(/<title>([^<]+?) - PoE2DB/.exec(ptHtml)?.[1] ?? '');
  if (!pt) throw new Error(`sem nome em português para a classe ${en}`);
  return { en, pt };
}

const imgDir = path.join(root, 'renderer', 'public', 'icons', 'bases');
async function localImage(url) {
  if (!url) return '';
  const file = url.split('/').pop().replace(/[^A-Za-z0-9._-]/g, '_');
  const dest = path.join(imgDir, file);
  if (!fs.existsSync(dest) || fs.statSync(dest).size < 100) {
    try {
      fs.mkdirSync(imgDir, { recursive: true });
      await sleep(150);
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
    } catch {
      return url;
    }
  }
  return 'icons/bases/' + file;
}

// Craft of Exile has the 1.0 weights PoE2DB still lacks (it writes 1): only those rows are filled, matched by text, level and side.
const COE_VERSION = '1.0.0.1';
async function coeFile(name) {
  const file = path.join(cacheDir, `coe_${COE_VERSION}_${name}.json`);
  if (!fs.existsSync(file)) {
    await sleep(1500);
    const res = await fetch(`https://beta.craftofexile.com/json/poe2/${COE_VERSION}/${name === 'loc' ? 'localization/english' : 'data'}.json`, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`Craft of Exile ${name}: HTTP ${res.status}`);
    fs.writeFileSync(file, await res.text());
  }
  const raw = fs.readFileSync(file, 'utf8');
  return JSON.parse(raw.slice(raw.search(/[[{]/)).replace(/;\s*$/, ''));
}

const normText = (t) =>
  String(t)
    .replace(/\[([^\]|]*)\|([^\]]*)\]/g, '$2')
    .replace(/\[([^\]]*)\]/g, '$1')
    .replace(/\((-?[\d.]+)[—–-](-?[\d.]+)\)/g, '#')
    .replace(/\d+(?:\.\d+)?/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

let coe = null;
async function coeWeights(cls, title) {
  coe ??= Promise.all([coeFile('data'), coeFile('loc')]);
  const [d, lang] = await coe;
  const name = cls.attr ? `${title} (${cls.attr.toUpperCase().replace(/_/g, '/')})` : title;
  const list = (x) => x.entries ?? x;
  const c = list(d.classes).find((x) => lang[x.label] === name);
  if (!c) return new Map();
  const weights = d.classmods[c.id] ?? {};
  const side = new Map(list(d.modgroups).map((g) => [g.id, g.type]));
  const out = new Map();
  for (const m of list(d.mods)) {
    const w = weights[m.id];
    if (!(w > 1)) continue;
    // Two-value stats repeat the same line once per value.
    const text = [...new Set(m.stats.map((st) => lang[st.label]))].join(' ');
    const key = `${normText(text)}|${m.minlvl}|${side.get(m.group)}`;
    // Two mods with the same line, level and side but other weights: no way to tell them apart, so neither is used.
    out.set(key, out.has(key) && out.get(key) !== w ? null : w);
  }
  return out;
}

async function build(cls) {
  const [us, pt] = await Promise.all([page('us', cls.slug), page('pt', cls.slug)]);
  const en = modsView(us);
  const br = modsView(pt);
  const enBases = cls.group === 'jewel' ? jewelBase(us) : bases(us, cls.slug);
  const ptBases = cls.group === 'jewel' ? jewelBase(pt) : bases(pt, cls.slug);
  const data = {
    slug: cls.slug,
    group: cls.group,
    kind: cls.kind,
    attr: cls.attr ?? '',
    code: en.opt?.ItemClassesCode ?? '',
    // Jewel pages are one base each (Ruby, Time-Lost Ruby...): the base name is the title.
    title: cls.group === 'jewel' && enBases[0] ? { en: enBases[0].name, pt: ptBases[0]?.name ?? enBases[0].name } : classTitle(cls, pt),
    bases: enBases.map((b, i) => ({ ...b, pt: ptBases[i]?.name ?? b.name, ptProps: ptBases[i]?.props ?? b.props, ptImplicit: ptBases[i]?.implicit ?? b.implicit })),
    mods: zip(en.normal ?? [], br.normal ?? [], 'normal', (r) => Number(r.DropChance) > 0 && ['1', '2'].includes(String(r.ModGenerationTypeID))),
    essences: [],
    alloys: [],
    desecrated: zip(en.desecrated ?? [], br.desecrated ?? [], 'desecrated'),
    sockets: socketRows(en.socketable ?? [], br.socketable ?? []),
    sources: sources(en, br),
  };
  const coeW = await coeWeights(cls, data.title.en);
  let filled = 0;
  for (const r of data.mods) {
    // PoE2DB shows 1 when it has no real weight; no real weight in the data is that low.
    if (r.w > 1) continue;
    const w = coeW.get(`${normText(r.en)}|${r.lvl}|${r.gen}`);
    if (w) {
      r.w = w;
      delete r.unk;
      filled++;
    } else r.unk = true;
  }
  // A class with no real weight at all rolls every modifier evenly: nothing to flag there.
  if (!data.mods.some((r) => r.w > 1)) for (const r of data.mods) delete r.unk;
  const ess = zip([...(en.essence ?? []), ...(en.perfect_essence ?? [])], [...(br.essence ?? []), ...(br.perfect_essence ?? [])], 'essence');
  data.essences = ess.filter((r) => !r.alloy);
  data.alloys = ess.filter((r) => r.alloy);
  data.sockets = [...data.sockets, ...(await missingAugments(cls.kind, data.sockets))];
  for (const b of data.bases) b.img = await localImage(b.img);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, `${cls.slug}.json`), JSON.stringify(data));
  console.log(`${cls.slug}: ${data.bases.length} bases, ${data.mods.length} tiers (${filled} pesos do Craft of Exile, ${data.mods.filter((r) => r.unk).length} sem peso), ${data.essences.length} essências, ${data.desecrated.length} profanados, ${data.sockets.length} augments`);
  return { slug: cls.slug, group: cls.group, kind: cls.kind, attr: cls.attr ?? '', title: data.title, bases: data.bases.length };
}

const want = process.argv.slice(2);
const list = want.length ? CLASSES.filter((c) => want.includes(c.slug)) : CLASSES;
const index = [];
const failed = [];
for (const c of list) {
  try {
    index.push(await build(c));
  } catch (e) {
    failed.push(c.slug);
    console.log(`ERRO ${c.slug}: ${e.message}`);
  }
}
// A class that failed would vanish from the Craft tab: keep the old index instead.
if (failed.length) {
  console.log(`index.json não foi regravado (falharam: ${failed.join(', ')})`);
  process.exitCode = 1;
} else if (!want.length) fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify({ source: 'poe2db.tw', generated: new Date().toISOString().slice(0, 10), classes: index }));
