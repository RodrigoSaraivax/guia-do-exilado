// Usage: npm run test:regex
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';

// The app imports TypeScript files without extension.
registerHooks({
  resolve: (spec, ctx, next) => (spec.startsWith('./') && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const { statLines, modTokens, numberAtLeast, hasMin, mergeModData } = await import('../renderer/src/web/stash-search/mod-regex.ts');
const { BASE_CLASS_IDS } = await import('../renderer/src/web/stash-search/base-classes.ts');

const root = path.resolve(import.meta.dirname, '..');
const dir = path.join(root, 'renderer', 'public', 'data', 'regex');
let errors = 0;
let checked = 0;
const fail = (msg) => {
  if (++errors <= 30) console.log('ERRO: ' + msg);
};

for (const n of [1, 5, 9, 10, 45, 99, 100, 105, 199, 250, 999, 1000]) {
  const rx = new RegExp(`^${numberAtLeast(n)}$`);
  for (let v = 0; v <= 2500; v++) if (rx.test(String(v)) !== v >= n) fail(`numberAtLeast(${n}) errou em ${v}`);
}

const sample = (line, n) => line.replace(/#/g, String(n));

const allBases = fs.readdirSync(dir).flatMap((file) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')).bases.map((b) => ({ file, ...b })));

for (const file of fs.readdirSync(dir)) {
  const data = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const lines = statLines(data);
  for (const lang of ['en', 'pt']) {
    const tokens = modTokens(data, lang);
    const of = (l) => (lang === 'pt' ? l.pt : l.en);
    for (const l of lines) {
      const term = tokens.term(l.key);
      if (!term) {
        fail(`${file} ${lang}: sem token para "${of(l)}"`);
        continue;
      }
      const rx = new RegExp(term, 'i');
      checked++;
      if (!rx.test(sample(of(l), 7))) fail(`${file} ${lang}: "${term}" não acha "${of(l)}"`);
      const own = [of(l), ...l.alt.map((a) => a[lang])].map((o) => o.toLowerCase());
      for (const a of l.alt) if (!rx.test(sample(a[lang], 1))) fail(`${file} ${lang}: "${term}" não acha o singular "${a[lang]}"`);
      for (const o of [...lines.map(of), ...lines.flatMap((x) => x.alt.map((a) => a[lang])), ...data.extra[lang]]) {
        if (!own.includes(o.toLowerCase()) && rx.test(sample(o, 7))) fail(`${file} ${lang}: "${term}" de "${of(l)}" também acha "${o}"`);
      }
      if (l.dec) {
        if (!rx.test(sample(of(l), 7.86))) fail(`${file} ${lang}: "${term}" não acha o decimal de "${of(l)}"`);
        if (hasMin(l)) {
          const min = new RegExp(tokens.term(l.key, 6), 'i');
          if (!min.test(sample(of(l), 6.5)) || !min.test(sample(of(l), 18.4))) fail(`${file} ${lang}: mínimo não acha decimal em "${of(l)}" (${min.source})`);
          if (min.test(sample(of(l), 5.86))) fail(`${file} ${lang}: mínimo conta a casa decimal em "${of(l)}" (${min.source})`);
        }
      }
      if (hasMin(l)) {
        const min = new RegExp(tokens.term(l.key, 45), 'i');
        if (!min.test(sample(of(l), 45)) || !min.test(sample(of(l), 120))) fail(`${file} ${lang}: mínimo não acha "${of(l)}" (${min.source})`);
        if (min.test(sample(of(l), 12))) fail(`${file} ${lang}: mínimo aceita valor menor em "${of(l)}" (${min.source})`);
      }
    }
    for (const b of data.bases) {
      const name = lang === 'pt' ? b.pt : b.en;
      const term = tokens.base(b.en);
      if (!new RegExp(term, 'i').test(name)) fail(`${file} ${lang}: base "${term}" não acha "${name}"`);
      if (data.word) {
        const hit = allBases.find((o) => o.file !== file && new RegExp(term, 'i').test(o[lang]));
        if (hit) fail(`${file} ${lang}: base "${term}" também acha "${hit[lang]}"`);
      }
    }
  }
}

// "All equipment": every class gets every equipment modifier; each token must still find only its own line.
const equip = BASE_CLASS_IDS.map((id) => {
  const file = path.join(dir, `${id}.json`);
  if (!fs.existsSync(file)) fail(`classe ${id} sem arquivo de dados`);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
}).filter(Boolean);
let mergedChecked = 0;
for (const [i, own] of equip.entries()) {
  const merged = mergeModData(own, equip);
  const lines = statLines(merged);
  const ownKeys = new Set(statLines(own).map((l) => l.key));
  if (lines.filter((l) => ownKeys.has(l.key)).length !== ownKeys.size) fail(`${BASE_CLASS_IDS[i]}: perdeu mods próprios ao juntar`);
  for (const l of statLines(own)) if (lines.find((x) => x.key === l.key).gen !== l.gen) fail(`${BASE_CLASS_IDS[i]}: "${l.en}" trocou de lado (prefixo/sufixo) ao juntar`);
  for (const lang of ['en', 'pt']) {
    const tokens = modTokens(merged, lang);
    const of = (l) => (lang === 'pt' ? l.pt : l.en);
    const texts = [...lines.map(of), ...lines.flatMap((x) => x.alt.map((a) => a[lang])), ...merged.extra[lang]];
    for (const l of lines) {
      const term = tokens.term(l.key);
      if (!term) {
        fail(`todos (${BASE_CLASS_IDS[i]}) ${lang}: sem token para "${of(l)}"`);
        continue;
      }
      const rx = new RegExp(term, 'i');
      mergedChecked++;
      if (!rx.test(sample(of(l), 7))) fail(`todos (${BASE_CLASS_IDS[i]}) ${lang}: "${term}" não acha "${of(l)}"`);
      const own = [of(l), ...l.alt.map((a) => a[lang])].map((o) => o.toLowerCase());
      for (const o of texts) if (!own.includes(o.toLowerCase()) && rx.test(sample(o, 7))) fail(`todos (${BASE_CLASS_IDS[i]}) ${lang}: "${term}" de "${of(l)}" também acha "${o}"`);
      if (hasMin(l)) {
        const min = new RegExp(tokens.term(l.key, 45), 'i');
        if (!min.test(sample(of(l), 45)) || min.test(sample(of(l), 12))) fail(`todos (${BASE_CLASS_IDS[i]}) ${lang}: mínimo errado em "${of(l)}" (${min.source})`);
      }
    }
  }
}
if (!mergedChecked) fail('nenhum mod conferido em "todos os equipamentos"');

const { buildVendorRegex, VENDOR_CLASSES, VENDOR_GROUPS } = await import('../renderer/src/web/stash-search/vendor-regex.ts');
const { recoverVendorSel } = await import('../renderer/src/web/stash-search/vendor-regex-recover.ts');
const allClasses = VENDOR_CLASSES.flatMap((g) => g.options.map((o) => o.id));
const allOptions = VENDOR_GROUPS.flatMap((g) => g.options.map((o) => `${g.id}:${o.id}`));
let seed = 7;
const rand = (n) => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);
const pick = (list, k) => [...new Set(Array.from({ length: k }, () => list[rand(list.length)]))];
const roundTrip = (sel, lang) => {
  const text = buildVendorRegex({ ...sel, classes: new Set(sel.classes), options: new Set(sel.options), lang }).text;
  if (!text) return;
  checked++;
  const back = recoverVendorSel(text);
  const again = back && buildVendorRegex({ ...back, classes: new Set(back.classes), options: new Set(back.options), lang }).text;
  if (again !== text) fail(`vendor ${lang}: não voltou para as escolhas: ${text}`);
};
const base = { classes: [], options: [], modMode: 'any', moveSpeed: 0, minItemLevel: 0, maxReqLevel: 0 };
for (const lang of ['en', 'pt']) {
  for (const c of allClasses) roundTrip({ ...base, classes: [c] }, lang);
  for (const o of allOptions) for (const modMode of ['any', 'all']) roundTrip({ ...base, options: [o], modMode }, lang);
  for (let i = 0; i < 1500; i++)
    roundTrip(
      {
        classes: pick(allClasses, rand(4)),
        options: pick(allOptions, rand(7)),
        modMode: rand(2) ? 'all' : 'any',
        moveSpeed: rand(3) ? 0 : 1 + rand(99),
        minItemLevel: rand(3) ? 0 : 1 + rand(99),
        maxReqLevel: rand(3) ? 0 : 1 + rand(99),
      },
      lang,
    );
}
for (const text of ['', 'abc', '"foo"', '"s: da" extra', '"s: da" "foo|y: r"']) if (recoverVendorSel(text)) fail(`vendor: "${text}" não devia virar escolhas do Criar`);

const { buildMapTokens } = await import('../renderer/src/web/map-check/map-regex.ts');
const mapDefs = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'renderer', 'public', 'data', 'map-mods.json'), 'utf8')).mods;
const ptTokens = buildMapTokens(mapDefs, 'pt');
for (const d of mapDefs.filter((m) => m.ptPatterns?.length)) {
  checked++;
  const tok = ptTokens.get(d.id);
  if (!tok) fail(`waystone pt: mod ${d.id} sem busca`);
  else if (!d.ptPatterns.every((v) => v.some((l) => new RegExp(tok).test(l.toLowerCase())))) fail(`waystone pt: "${tok}" não acha o mod ${d.id}`);
  else {
    // A mod whose lines all show up inside a bigger mod may light that one too.
    const inside = (o) => d.ptPatterns.flat().every((l) => (o.ptPatterns ?? []).flat().includes(l));
    const other = mapDefs.find((o) => o.id !== d.id && !inside(o) && (o.ptPatterns ?? []).flat().some((l) => new RegExp(tok).test(l.toLowerCase().replace(/#/g, ' '))));
    if (other) fail(`waystone pt: "${tok}" (mod ${d.id}) também acha o mod ${other.id}`);
  }
}

console.log(errors ? `${errors} erro(s) em ${checked} buscas` : `Tudo certo: ${checked} buscas conferidas (${mergedChecked} com todos os equipamentos).`);
process.exit(errors ? 1 : 0);
