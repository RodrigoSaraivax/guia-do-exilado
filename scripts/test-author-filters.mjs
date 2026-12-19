// Usage: npm run test:author-filters
// The page below copies the shape of the profile filter list on pathofexile.com (17/12/2026), with made-up ids.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { parseProfile, parseDay, tagsFor, filterUrl, withFollowing, cleanSaved, PROFILE_URL } = require('../main/src/lootfilter/author-filters.cjs');

let checked = 0;
let errors = 0;
function test(name, fn) {
  checked++;
  try {
    fn();
  } catch (err) {
    errors++;
    console.log(`ERRO: ${name}\n  ${String(err.message).split('\n').join('\n  ')}`);
  }
}

function card({ id, name, ribbon = 'Public', platform = 'PoE 2', updated = 'Dec 17, 2026, 2:54:12 AM', followers = '12', copies = '', version = '1.0.1a', description = '', owner = false }) {
  return `<div class="item-filter">
    <h3 class="show-corner-ribbon"><a href="/item-filter/${id}">${name}</a></h3>

            <div class="corner-ribbon">${ribbon}</div>

    <div class="item-filter-buttons">
      ${owner ? `<a class="button-text" href="/item-filter/${id}">Edit</a>
            <form action="/item-filter/delete" method="post">
                <button type="submit" class="button-text red delete-item-filter" data-name="${name}" name="deleteId" value="100">Delete</button>
            </form>` : ''}
    </div>

    <div class="item-filter-details">
        <div class="item-filter-platform">
            <span class="item-filter-success" title="Item filter is valid."></span>
        Platform: ${platform}    (Last Valid Version: 1.0.0c)
</div>
<div class="item-filter-last-update">
        Last updated : ${updated}</div>        <p class="item-filter-description">${description}</p>
    </div>

    <div class="item-filter-badge-container">
            <div class="item-filter-badge followers"> Followers <span class="number">${followers}</span> </div>
            ${copies ? `<div class="item-filter-badge copies"> Copies <span class="number">${copies}</span> </div>` : ''}
            <div class="item-filter-custom-version">Version : ${version}</div>
    </div>
</div>`;
}

const page = (cards) => `<!doctype html><html><head><title>View Profile - Path of Exile</title></head><body>
<div class="container"><a href="https://www.pathofexile.com/item-filter/ladder/follower">Ladder</a><a href="/item-filter/create">Create</a>
<div class="item-filters-list-view small">
${cards.join('\n')}
</div>
<a href="/item-filter/ladder/follower">Ladder</a></div></body></html>`;

const PROFILE = page([
  card({ id: 'AAAA1111', name: 'Z - Late Endgame', owner: true, copies: '1' }),
  card({ id: 'BBBB2222', name: 'Z - Early Endgame', followers: '1,234', version: '1.0.1a.2026.351.2', updated: 'Dec 5, 2026, 3:04:01 AM' }),
  card({ id: 'CCCC3333', name: 'Z - Bow Campanha', description: 'Arcos &amp; flechas <b>bons</b>' }),
  card({ id: 'DDDD4444', name: 'Z - Service', followers: '3' }),
  card({ id: 'EEEE5555', name: 'Z - Private', ribbon: 'Private' }),
  card({ id: 'FFFF6666', name: 'Z - PoE 1 filter', platform: 'PoE 1' }),
  card({ id: 'AAAA1111', name: 'Z - Late Endgame again' }),
  card({ id: '../../x', name: 'Bad id' }),
]);

test('reads the public PoE 2 filters with name, version, date and followers', () => {
  const { filters, error } = parseProfile(PROFILE);
  assert.equal(error, undefined);
  assert.deepEqual(filters.map((f) => f.id), ['CCCC3333', 'BBBB2222', 'AAAA1111', 'DDDD4444']);
  const early = filters.find((f) => f.id === 'BBBB2222');
  assert.equal(early.name, 'Z - Early Endgame');
  assert.equal(early.version, '1.0.1a.2026.351.2');
  assert.equal(early.updatedAt, '2026-12-05');
  assert.equal(early.followers, 1234);
  assert.deepEqual(early.tags, ['early', 'endgame']);
});

test('description comes as plain text', () => {
  const bow = parseProfile(PROFILE).filters.find((f) => f.id === 'CCCC3333');
  assert.equal(bow.description, 'Arcos & flechas bons');
  assert.deepEqual(bow.tags, ['campaign']);
});

test('private, other-game, repeated and bad-id filters are left out', () => {
  const ids = parseProfile(PROFILE).filters.map((f) => f.id);
  assert.ok(!ids.includes('EEEE5555'));
  assert.ok(!ids.includes('FFFF6666'));
  assert.equal(ids.filter((id) => id === 'AAAA1111').length, 1);
  assert.ok(ids.every((id) => /^[A-Za-z0-9]+$/.test(id)));
});

test('a name with a script tag never comes back as markup', () => {
  const { filters } = parseProfile(page([card({ id: 'GGGG7777', name: 'Z &lt;img src=x onerror=alert(1)&gt;' })]));
  assert.equal(filters[0].name, 'Z <img src=x onerror=alert(1)>');
  // Angular shows it as text; what matters here is that no control characters or tags from the page itself pass.
  const raw = parseProfile(page([card({ id: 'GGGG7777', name: 'Z <script>x</script>\u0007 Filter' })]));
  assert.equal(raw.filters[0].name, 'Z x Filter');
});

test('a card with an extra class still reads', () => {
  const html = page([card({ id: 'HHHH8888', name: 'Z - Late Endgame' }).replace('<div class="item-filter">', '<div class="item-filter featured" data-x="1">')]);
  assert.deepEqual(parseProfile(html).filters.map((f) => f.id), ['HHHH8888']);
});

test('an empty list is a list, not an error', () => {
  assert.deepEqual(parseProfile(page([])), { filters: [] });
});

test('Cloudflare check page reads as blocked', () => {
  const html = '<!DOCTYPE html><html><head><title>Just a moment...</title></head><body><script>window._cf_chl_opt={}</script></body></html>';
  assert.deepEqual(parseProfile(html), { error: 'blocked' });
  assert.deepEqual(parseProfile('<html><head><title>Um momento…</title></head></html>'), { error: 'blocked' });
});

test('sign-in page reads as login', () => {
  assert.deepEqual(parseProfile('<html><body><p>You must log in to view this page.</p></body></html>'), { error: 'login' });
});

test('a changed page, empty text or a huge page read as shape', () => {
  assert.deepEqual(parseProfile('<html><body><div class="new-layout"></div></body></html>'), { error: 'shape' });
  assert.deepEqual(parseProfile(''), { error: 'shape' });
  assert.deepEqual(parseProfile('x'.repeat(1024 * 1024 + 1)), { error: 'shape' });
});

test('dates in other forms', () => {
  assert.equal(parseDay('Last updated : Jan 2, 2027, 10:58:59 AM'), '2027-01-02');
  assert.equal(parseDay('September 30, 2026'), '2026-09-30');
  assert.equal(parseDay('sometime'), '');
  assert.equal(parseDay('Foo 12, 2026'), '');
});

test('tags from the name', () => {
  assert.deepEqual(tagsFor('Z - Uber Endgame'), ['uber', 'endgame']);
  assert.deepEqual(tagsFor('Z - Crossbow Campanha'), ['campaign']);
  assert.deepEqual(tagsFor('Z - Service'), []);
  assert.deepEqual(tagsFor('Z - Late Maps'), ['late', 'endgame']);
});

test('filter links only for valid ids, always on the official site', () => {
  assert.equal(filterUrl('AbCd1234'), 'https://www.pathofexile.com/item-filter/AbCd1234');
  assert.equal(filterUrl('../login'), '');
  assert.equal(filterUrl('a'), '');
  assert.equal(filterUrl('AbCd1234?x=1'), '');
  assert.ok(PROFILE_URL.startsWith('https://www.pathofexile.com/account/view-profile/'));
});

test('followed filters are found by the name the game wrote, case and spaces aside', () => {
  const { filters } = parseProfile(PROFILE);
  const online = [
    { file: 'Z - Early Endgame.filter', name: 'z -  early endgame' },
    { file: 'Other.filter', name: 'NeverSink Semi-Strict' },
  ];
  const list = withFollowing(filters, online);
  assert.equal(list.find((f) => f.id === 'BBBB2222').file, 'Z - Early Endgame.filter');
  assert.equal(list.find((f) => f.id === 'CCCC3333').file, null);
  assert.equal(list.find((f) => f.id === 'CCCC3333').url, 'https://www.pathofexile.com/item-filter/CCCC3333');
});

test('saved list: an edited or broken file never reaches the screen as is', () => {
  assert.deepEqual(cleanSaved(null), { filters: [], fetchedAt: null });
  assert.deepEqual(cleanSaved({ filters: 'x' }), { filters: [], fetchedAt: null });
  const saved = cleanSaved({
    fetchedAt: 1766000000000,
    filters: [
      { id: 'AbCd1234', name: 'Z - Early Endgame', version: '1.0', updatedAt: '2026-12-17', followers: 5, description: 'ok' },
      { id: 'bad/id', name: 'x' },
      { id: 'EfGh5678', name: '   ' },
      { id: 'IjKl9012', name: 'Z - Bow Campanha', updatedAt: 'yesterday', followers: -3, url: 'https://evil.example' },
    ],
  });
  assert.equal(saved.fetchedAt, 1766000000000);
  assert.deepEqual(saved.filters.map((f) => f.id), ['AbCd1234', 'IjKl9012']);
  const bow = saved.filters[1];
  assert.equal(bow.updatedAt, '');
  assert.equal(bow.followers, null);
  assert.equal(bow.url, undefined);
  assert.deepEqual(bow.tags, ['campaign']);
});

console.log(`${checked - errors}/${checked} testes dos filtros do autor passaram.`);
if (errors) process.exit(1);
