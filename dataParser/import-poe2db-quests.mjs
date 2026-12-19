// Usage: node dataParser/import-poe2db-quests.mjs
import fs from 'node:fs';
import path from 'node:path';

const UA = { 'User-Agent': 'guia-do-exilado-data-import (open source, github.com/zahduk/guia-do-exilado)' };

function toLines(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<br\s*\/?>/g, '\n')
    .replace(/<\/(div|tr|li|h\d|p|td)>/g, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean);
}

function parse(lines, words) {
  const quests = [];
  for (let i = 0; i + 2 < lines.length; i++) {
    const kind = lines[i + 1];
    const act = lines[i + 2];
    if (!words.kind.includes(kind) || !words.act.test(act)) continue;
    const q = { name: lines[i], optional: kind === words.kind[1], act, reward: '' };
    let j = i + 3;
    if (lines[j] && words.reward.test(lines[j])) {
      q.reward = lines[j].replace(words.reward, '').trim().replace(/\s+,/g, ',');
      j++;
    }
    quests.push(q);
  }
  return quests;
}

async function get(lang) {
  const res = await fetch(`https://poe2db.tw/${lang}/Quest`, { headers: UA });
  if (!res.ok) throw new Error(lang + ' ' + res.status);
  return toLines(await res.text());
}

const en = parse(await get('us'), { kind: ['Normal', 'Optional'], act: /^(Act \d|Interlude)/, reward: /^Reward:\s*/ });
await new Promise((r) => setTimeout(r, 800));
const ptLines = await get('pt');
const pt = parse(ptLines, { kind: ['Normal', 'Opcional'], act: /^(Ato \d|Interlúdio)/, reward: /^Recompensa:\s*/ });

// The two languages are paired by position: refuse to write shifted or missing translations.
const actNo = (act) => (/(\d+)/.exec(act ?? '') || [])[1] ?? (/(Interlude|Interlúdio)/.test(act ?? '') ? 'I' : '');
if (!en.length) throw new Error('poe2db (us): no quest found, the page layout may have changed. quests.json was not touched.');
if (en.length !== pt.length) throw new Error(`poe2db: ${en.length} quests in English and ${pt.length} in Portuguese. quests.json was not touched.`);
const shifted = en.findIndex((q, i) => q.optional !== pt[i].optional || actNo(q.act) !== actNo(pt[i].act));
if (shifted >= 0) throw new Error(`poe2db: English and Portuguese lists do not line up at quest ${shifted + 1} (${en[shifted].name}). quests.json was not touched.`);

// Interlude quests the 1.0 patch disabled; poe2db may still list them (with or without "The").
const DISABLED_IN_1_0 = new Set(['Recruit the Ezomytes', 'Recruit the Maraketh', 'Recruit the Vaal', 'Clearing the Way', 'Howling Winds', 'Siege of Oriath']);
const disabled = (name) => DISABLED_IN_1_0.has(name.replace(/^The /, ''));
// poe2db shows unused game data ([DNT-UNUSED] ...) and "None" where the quest gives nothing.
const realReward = (r) => (r && !/\[(DNT|UNUSED)/i.test(r) && !/^(None|Nenhum|Nenhuma)$/i.test(r) ? r : undefined);

const out = en.map((q, i) => ({
  name: q.name,
  namePt: pt[i]?.name,
  act: q.act,
  optional: q.optional,
  reward: realReward(q.reward),
  rewardPt: realReward(pt[i]?.reward),
})).filter((q) => !disabled(q.name));
fs.writeFileSync(
  path.resolve('renderer/public/data/quests.json'),
  JSON.stringify({ _source: 'Missões e recompensas de poe2db.tw (/us/Quest e /pt/Quest).', quests: out }, null, 1),
);
console.log('missões EN', en.length, 'PT', pt.length);
for (const q of out.filter((q) => /^Act [1-3]/.test(q.act)).slice(0, 60)) console.log(q.act, '|', q.optional ? 'opc' : '   ', '|', q.name, '→', q.reward ?? '-', '||', q.namePt, '→', q.rewardPt ?? '-');
