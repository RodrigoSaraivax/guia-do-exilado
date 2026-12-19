'use strict';
// The followed build is also the Upgrader build: PoB file link, stages rebuilt when the file changes, gem and tree sets for Caps / Alt+T.
const path = require('node:path');
const { buildFromPobXml } = require('./pob-follow.cjs');
const { treeSets } = require('./follow-model.cjs');

const norm = (p) => path.resolve(String(p || '')).toLowerCase();

// Only files the app wrote (Upgrader builds folder) or that the player added in Upgrader › Minhas builds are read.
function pobPathAllowed(xmlPath, profiles, managedDir) {
  if (!xmlPath || !/\.xml$/i.test(xmlPath)) return false;
  const target = norm(xmlPath);
  if (managedDir && path.dirname(target) === norm(managedDir)) return true;
  return (profiles || []).some((p) => p && p.xmlPath && norm(p.xmlPath) === target);
}

const stageKey = (s) => String(s.title || '').trim().toLowerCase();

// Stages read again from the edited PoB file; the start levels typed and stages skipped stay (same stage id, else same title).
// Stages that came from the site (Mobalytics, Maxroll) stay: there the PoB file only feeds the Upgrader.
function refreshFromXml(old, xml, mtimeMs) {
  if (old.source.kind === 'mobalytics' || old.source.kind === 'maxroll') return { ...old, pob: { ...old.pob, mtimeMs } };
  const fresh = buildFromPobXml(xml, { id: old.id, name: old.name, sourceKind: old.source.kind, sourceUrl: old.source.url, importedAt: old.importedAt });
  const mine = new Map();
  for (const s of old.stages) mine.set(s.id, s).set('t:' + stageKey(s), s);
  const stages = fresh.stages.map((s) => {
    const was = mine.get(s.id) ?? mine.get('t:' + stageKey(s));
    return was ? { ...s, userLevel: was.userLevel ?? s.userLevel, skipped: was.skipped === true } : s;
  });
  return { ...fresh, name: old.name || fresh.name, stages, pob: { ...old.pob, mtimeMs } };
}

// New followed build from an Upgrader build (Minhas builds).
function fromProfile(profile, xml, opts) {
  const build = buildFromPobXml(xml, { id: opts.id, name: profile.name, sourceKind: 'pob', importedAt: opts.importedAt });
  return { ...build, pob: { profileId: profile.id, xmlPath: profile.xmlPath, mtimeMs: opts.mtimeMs } };
}

// Caps on a gem and Alt+T read the followed build in the shape of a PoB build: one gem set and one tree per stage.
function toBuildData(build, current, stageName) {
  // Skipped stages (branches the player does not take) are left out; "current" counts only the others, as the Alt+B card gets them.
  const stages = build.stages.filter((s) => !s.skipped);
  const at = Number.isInteger(current) && current >= 0 ? Math.min(current, Math.max(0, stages.length - 1)) : 0;
  const skillSets = stages.map((s, i) => ({
    id: i + 1,
    title: s.title || stageName(i + 1),
    active: i === at,
    groups: s.groups.map((g) => ({
      label: g.label,
      enabled: g.enabled,
      slot: '',
      source: '',
      gems: g.gems.map((x) => ({ name: x.name, support: x.support, enabled: true, level: x.level, quality: 0, gemId: x.gameId })),
    })),
  }));
  const withTree = stages.map((s, i) => ({ s, i })).filter(({ s }) => s.tree);
  // The tree shown first is the one of the current stage, else the last one before it.
  const treeAt = withTree.reduce((best, t, k) => (t.i <= at ? k : best), 0);
  const treeSpecs = withTree.map(({ s, i }, k) => ({
    id: i + 1,
    title: s.title || stageName(i + 1),
    active: k === treeAt,
    treeVersion: s.tree.version || '',
    classId: Number.isInteger(s.tree.classId) ? s.tree.classId : 0,
    ascendClassId: Number.isInteger(s.tree.ascendClassId) ? s.tree.ascendClassId : 0,
    nodes: s.tree.nodes,
    ...treeSets(s.tree),
  }));
  return {
    profileId: build.id,
    name: build.name,
    meta: { className: build.className, ascendClassName: build.ascendancy, level: 0, targetVersion: '' },
    skillSets,
    treeSpecs,
  };
}

Object.assign(exports, { pobPathAllowed, refreshFromXml, fromProfile, toBuildData });
