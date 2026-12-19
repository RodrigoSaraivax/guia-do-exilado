'use strict';
// poe.ninja character page → the character's PoB export (one stage). Plain requests get a Cloudflare 403, so the page window asks.
const { buildFromPobText } = require('./import-paste.cjs');
const { statusError } = require('./import-net.cjs');
const { fail } = require('./follow-errors.cjs');
const { gameIcon } = require('./follow-model.cjs');

function modelPath(target) {
  const e = encodeURIComponent;
  return `/api/protected/characters/poe2/profile/characters/${e(target.account)}/${e(target.league)}/${e(target.character)}/model/1`;
}

const arr = (v) => (Array.isArray(v) ? v : []);

// The character's own item and gem art, by lower-case name (magic items have no name: the full type line).
function ninjaIcons(char) {
  const items = new Map();
  const gems = new Map();
  const put = (map, key, icon) => {
    const url = gameIcon(icon);
    if (typeof key === 'string' && key && url && !map.has(key.toLowerCase())) map.set(key.toLowerCase(), url);
  };
  for (const it of [...arr(char?.items), ...arr(char?.flasks), ...arr(char?.jewels)]) {
    const d = it?.itemData;
    put(items, d?.name || d?.typeLine, d?.icon);
  }
  for (const skill of arr(char?.skills)) for (const g of arr(skill?.allGems)) put(gems, g?.name, g?.itemData?.icon);
  return { items, gems };
}

function withIcons(build, { items, gems }) {
  const gem = (g) => (gems.has(g.name.toLowerCase()) ? { ...g, icon: gems.get(g.name.toLowerCase()) } : g);
  const item = (i) => {
    const icon = items.get(i.name.toLowerCase()) ?? items.get(i.base.toLowerCase());
    return icon ? { ...i, icon } : i;
  };
  const stages = build.stages.map((s) => ({
    ...s,
    groups: s.groups.map((g) => ({ ...g, gems: g.gems.map(gem) })),
    items: s.items.map(item),
  }));
  return { ...build, stages };
}

// model = the JSON of the character model endpoint.
function buildFromNinjaModel(model, opts = {}) {
  const code = model?.charModel?.pathOfBuildingExport;
  if (typeof code !== 'string' || !code.trim()) fail('not-found');
  return withIcons(buildFromPobText(code, { ...opts, sourceKind: 'ninja' }), ninjaIcons(model.charModel));
}

async function importNinja(target, opts, deps) {
  const res = await deps.pageFetch('ninja', target.url, modelPath(target));
  if (res.status !== 200) fail(statusError(res.status));
  let json;
  try {
    json = JSON.parse(res.body);
  } catch {
    fail('invalid');
  }
  return buildFromNinjaModel(json, {
    ...opts,
    name: opts.name || target.character,
    sourceUrl: target.url,
  });
}

Object.assign(exports, { modelPath, ninjaIcons, buildFromNinjaModel, importNinja });
