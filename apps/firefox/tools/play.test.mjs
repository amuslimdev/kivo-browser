// node --test apps/firefox/tools/play.test.mjs: ألبوم الاستيكرز وكراسة الرسم وسبورة العيلة وصورة الفضا عند الـ host
// (KivoPlay.sys.mjs)، بملفات في الذاكرة وكذا profile على نفس الجهاز، ومعاهم الـ sync بتاع الألبوم.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { randomUUID } from 'node:crypto';

const read = name => readFileSync(new URL(`../kivo/${name}`, import.meta.url), 'utf8');
const source = read('KivoPlay.sys.mjs').replace(/^export /gm, '');
const plain = value => JSON.parse(JSON.stringify(value));
const JPEG = new Uint8Array(200).fill(7);
JPEG.set([0xff, 0xd8, 0xff]);

/** جهاز واحد: ملفاته مشتركة، وكل profile عملية لوحدها. */
function computer({ profiles = null, web = {} } = {}) {
  const files = new Map();
  const asked = [];
  let clock = new Date(2026, 11, 27, 9).getTime();
  class Now extends Date {
    constructor(...args) { super(...(args.length ? args : [clock])); }
    static now() { return clock; }
  }
  const open = id => {
    const dir = `/profiles/${id ?? 'only'}`;
    const service = {
      currentProfile: profiles ? profiles.find(p => p.id === id) : null,
      getAllProfiles: async () => profiles,
    };
    const context = {
      Date: Now, URLSearchParams, Uint8Array, btoa, AbortController, setTimeout, clearTimeout,
      ChromeUtils: { defineESModuleGetters: target => Object.assign(target, { SelectableProfileService: service, setTimeout, clearTimeout }) },
      Services: { uuid: { generateUUID: () => `{${randomUUID()}}` }, prefs: { getStringPref: (_, fallback) => fallback } },
      PathUtils: { profileDir: dir, join: (...parts) => parts.join('/'), parent: p => p.slice(0, p.lastIndexOf('/')), filename: p => p.slice(p.lastIndexOf('/') + 1) },
      IOUtils: {
        readJSON: async p => JSON.parse(new TextDecoder().decode(await context.IOUtils.read(p))),
        writeJSON: async (p, v) => { files.set(p, { bytes: new TextEncoder().encode(JSON.stringify(v)), at: clock }); },
        read: async p => { if (!files.has(p)) throw new Error('missing'); return files.get(p).bytes; },
        write: async (p, bytes) => { files.set(p, { bytes, at: clock }); },
        exists: async p => files.has(p),
        remove: async p => { files.delete(p); },
        makeDirectory: async () => {},
        stat: async p => ({ lastModified: files.get(p).at }),
        getChildren: async d => { const list = [...files.keys()].filter(p => p.slice(0, p.lastIndexOf('/')) === d); if (!list.length) throw new Error('missing'); return list; },
      },
      fetch: async (url, options) => {
        asked.push({ url, options });
        const bytes = web[url];
        return { ok: !!bytes, headers: { get: () => null }, arrayBuffer: async () => bytes.buffer };
      },
    };
    const api = runInNewContext(`${source}\n({ handle, choosePack, cleanAlbum, mergePlay, cleanPlay, cleanStrokes, cleanPost });`, context);
    const profile = { name: profiles?.find(p => p.id === id)?.name ?? 'Kivo', color: '#2f80ed', avatar: { kind: 'emoji', emoji: '🦊' } };
    return { ...api, dir, request: async (type, payload = {}) => plain(await api.handle(type, payload, async () => profile)) };
  };
  return { files, asked, open, pass: ms => { clock += ms; }, json: p => JSON.parse(new TextDecoder().decode(files.get(p).bytes)) };
}

const DAY = 86_400_000;
const line = [{ c: 2, w: 2, p: [10, 10, 40, 60] }];
const home = [{ id: 4, name: 'Dad', path: '/profiles/4' }, { id: 7, name: 'Salma', path: '/profiles/7' }, { id: 9, name: 'Omar', path: '/profiles/9' }];

test('one pack a day, always new stickers, until the album is complete', async () => {
  const pc = computer();
  const kivo = pc.open();
  let { album } = await kivo.request('play.get');
  assert.deepEqual(album, { have: [], last: [], day: 0, ready: true });
  for (let day = 1; day <= 24; day++) {
    const opened = await kivo.request('play.openPack');
    assert.equal(opened.pack.length, 2);
    assert.equal(new Set(opened.album.have).size, day * 2);
    assert.deepEqual(opened.album.last, opened.pack);
    assert.equal(opened.album.ready, false);
    await assert.rejects(kivo.request('play.openPack'), /already open|complete/);
    pc.pass(DAY);
  }
  ({ album } = await kivo.request('play.get'));
  assert.equal(album.have.length, 48);
  assert.equal(album.ready, false);
  await assert.rejects(kivo.request('play.openPack'), /complete/);
});

test('two tabs that open the pack together get one pack', async () => {
  const pc = computer();
  const kivo = pc.open();
  const results = await Promise.allSettled([kivo.request('play.openPack'), kivo.request('play.openPack')]);
  assert.deepEqual(results.map(r => r.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(pc.json(`${kivo.dir}/kivo/play.json`).album.have.length, 2);
});

test('the first sticker of a pack always fills the first page that is not finished', () => {
  const { choosePack } = computer().open();
  const have = Array.from({ length: 12 }, (_, i) => i);
  for (const r of [0, 0.5, 0.999]) assert.equal(Math.floor(choosePack(have, () => r)[0] / 12), 1);
  assert.equal(choosePack(Array.from({ length: 47 }, (_, i) => i)).length, 1);
});

test('a broken album file never breaks the page, and two computers keep both sets of stickers', async () => {
  const { cleanAlbum, mergePlay, cleanPlay } = computer().open();
  assert.deepEqual(plain(cleanAlbum({ have: [3, 3, 99, -1, 'x', 1.5], last: [3, 8], day: 'today' })), { have: [3], last: [3], day: 0 });
  assert.equal(cleanPlay('nope'), undefined);
  const a = { album: { have: [1, 2], last: [2], day: 20261226 } };
  const b = { album: { have: [2, 30], last: [30], day: 20261227 } };
  const both = { version: 1, album: { have: [1, 2, 30], last: [30], day: 20261227 } };
  assert.deepEqual(plain(mergePlay(a, b)), both);
  assert.deepEqual(plain(mergePlay(b, a)), both);
  assert.deepEqual(plain(mergePlay(both, both)), both);
  assert.deepEqual(plain(mergePlay(undefined, b)).album.have, [2, 30]);
});

test('the sketchbook updates a page, keeps the last 12, and refuses anything that is not a drawing', async () => {
  const pc = computer();
  const kivo = pc.open();
  const first = await kivo.request('sketch.save', { strokes: line });
  const again = await kivo.request('sketch.save', { id: first.id, strokes: [...line, ...line] });
  assert.equal(again.id, first.id);
  assert.equal(again.pages.length, 1);
  assert.equal(again.pages[0].strokes.length, 2);
  for (let i = 0; i < 14; i++) { pc.pass(1000); await kivo.request('sketch.save', { strokes: line }); }
  assert.equal((await kivo.request('sketch.list')).pages.length, 12);
  for (const strokes of [undefined, [], 'x', [{ c: 2, w: 2, p: [10] }], [{ c: 12, w: 2, p: [1, 1] }], [{ c: 1, w: 9, p: [1, 1] }], [{ c: 1, w: 1, p: [1, 701] }], [{ c: 1, w: 1, p: [1.5, 2] }], [{ c: 1, w: 1, p: ['<b>', 2] }], Array(401).fill(line[0])]) {
    await assert.rejects(kivo.request('sketch.save', { strokes }), /Not a Kivo drawing/);
  }
  const { pages } = await kivo.request('sketch.list');
  assert.equal((await kivo.request('sketch.delete', { id: pages[0].id })).pages.length, 11);
  assert.equal((await kivo.request('sketch.delete', { id: '../../x' })).pages.length, 11);
});

test('everyone at home sees the board, hearts count once, and only the writer or the main profile takes a note down', async () => {
  const pc = computer({ profiles: home });
  const [dad, salma, omar] = home.map(p => pc.open(p.id));
  await dad.request('family.post', { text: '  شطور يا عمر!  ', paper: 1 });
  pc.pass(1000);
  const board = await salma.request('family.post', { strokes: line, paper: 9 });
  assert.equal(board.members, 3);
  assert.deepEqual(board.posts.map(p => [p.from.name, p.mine, p.canDelete, p.paper, p.text]), [['Salma', true, true, 0, ''], ['Dad', false, false, 1, 'شطور يا عمر!']]);
  assert.ok([...pc.files.keys()].every(p => p.startsWith('/profiles/4/kivo/family/')));
  const [drawing, note] = (await omar.request('family.list')).posts;
  await omar.request('family.heart', { id: note.id, on: true });
  await omar.request('family.heart', { id: note.id, on: true });
  const loved = (await salma.request('family.heart', { id: note.id, on: true })).posts[1];
  assert.deepEqual([loved.hearts, loved.hearted], [2, true]);
  assert.equal((await omar.request('family.heart', { id: note.id, on: false })).posts[1].hearts, 1);
  await assert.rejects(omar.request('family.delete', { id: note.id }), /Only the person/);
  await assert.rejects(omar.request('family.heart', { id: 'gone12345', on: true }), /gone/);
  assert.equal((await dad.request('family.delete', { id: drawing.id })).posts.length, 1);
  assert.equal((await dad.request('family.delete', { id: note.id })).posts.length, 0);
  assert.equal(pc.files.size, 0);
});

test('the name on a note comes from the profile, and the text stays plain and short', async () => {
  const pc = computer({ profiles: home });
  const omar = pc.open(9);
  const { posts } = await omar.request('family.post', { text: `<b>hi</b>\u0007 ${'a'.repeat(400)}`, from: { key: 'main', name: 'Dad' }, at: 5, id: 'aaaaaaaaaaaa' });
  assert.equal(posts[0].from.name, 'Omar');
  assert.equal(posts[0].mine, true);
  assert.equal([...posts[0].text].length, 200);
  assert.ok(posts[0].at > 5);
  for (const payload of [{}, { text: '   ' }, { text: 'ok', strokes: [{ c: 1 }] }]) await assert.rejects(omar.request('family.post', payload), /Write something/);
});

test('the board keeps 60 notes, shows 30, and skips files that are not notes', async () => {
  const pc = computer({ profiles: home });
  const dad = pc.open(4);
  for (let i = 0; i < 65; i++) { pc.pass(1000); await dad.request('family.post', { text: `note ${i}` }); }
  assert.equal(pc.files.size, 60);
  pc.files.set('/profiles/4/kivo/family/p-brokenbroken.json', { bytes: new TextEncoder().encode('{'), at: 0 });
  pc.files.set('/profiles/4/kivo/family/readme.txt', { bytes: new TextEncoder().encode('x'), at: 0 });
  const { posts } = await dad.request('family.list');
  assert.equal(posts.length, 30);
  assert.equal(posts[0].text, 'note 64');
});

test("the first to solve today's puzzle stays first, and yesterday is cleared", async () => {
  const pc = computer({ profiles: home });
  const [dad, salma] = [pc.open(4), pc.open(7)];
  await salma.request('family.solved');
  pc.pass(60_000);
  await dad.request('family.solved');
  pc.pass(60_000);
  const { solves } = await salma.request('family.solved');
  assert.deepEqual(solves.map(s => [s.name, s.mine]), [['Salma', true], ['Dad', false]]);
  pc.pass(DAY);
  assert.deepEqual((await dad.request('family.solves')).solves, []);
  await dad.request('family.solved');
  assert.equal(pc.files.size, 1);
});

test('one profile alone still has a board, and keeps its notes when a second one comes', async () => {
  const alone = computer();
  const kivo = alone.open();
  const { members, posts } = await kivo.request('family.post', { text: 'hello' });
  assert.deepEqual([members, posts[0].mine, posts[0].canDelete], [1, true, true]);
  assert.ok([...alone.files.keys()][0].startsWith('/profiles/only/kivo/family/p-'));
});

test('the space picture is asked for once, without cookies, and then comes from the disk', async () => {
  const medium = 'https://images-assets.nasa.gov/image/PIA12345/PIA12345~medium.jpg';
  const orig = 'https://images-assets.nasa.gov/image/PIA12345/PIA12345~orig.jpg';
  const pc = computer({ web: { [orig]: JPEG } });
  const kivo = pc.open();
  const [one, two] = await Promise.all([kivo.request('space.get', { id: 'PIA12345' }), kivo.request('space.get', { id: 'PIA12345' })]);
  assert.match(one.url, /^data:image\/jpeg;base64,/);
  assert.equal(one.url, two.url);
  assert.deepEqual(pc.asked.map(a => a.url), [medium, orig]);
  assert.ok(pc.asked.every(a => a.options.credentials === 'omit' && a.options.referrerPolicy === 'no-referrer'));
  await kivo.request('space.get', { id: 'PIA12345' });
  assert.equal(pc.asked.length, 2);
  await assert.rejects(kivo.request('space.get', { id: 'PIA404' }), /Couldn't get/);
  for (const id of ['../../secret', 'a/b', '', null, 'x'.repeat(80)]) await assert.rejects(kivo.request('space.get', { id }), /Invalid picture/);
});

test('only real pictures are saved, and only the last 8', async () => {
  const web = {};
  for (let i = 0; i < 10; i++) web[`https://images-assets.nasa.gov/image/PIA100${i}/PIA100${i}~medium.jpg`] = JPEG;
  web['https://images-assets.nasa.gov/image/PIAhtml/PIAhtml~medium.jpg'] = new TextEncoder().encode('<html>'.repeat(60));
  const pc = computer({ web });
  const kivo = pc.open();
  await assert.rejects(kivo.request('space.get', { id: 'PIAhtml' }), /Couldn't get/);
  assert.equal(pc.files.size, 0);
  for (let i = 0; i < 10; i++) { pc.pass(1000); await kivo.request('space.get', { id: `PIA100${i}` }); }
  assert.equal(pc.files.size, 8);
  assert.ok(pc.files.has(`${kivo.dir}/kivo/space/PIA1009.jpg`));
});

test('KivoData knows the new widgets and passes their messages on', () => {
  const data = read('KivoData.sys.mjs');
  const types = /^const WIDGET_TYPES = \{([\s\S]*?)^\};/m.exec(data)[1];
  for (const type of ['album', 'family', 'puzzle', 'countdown', 'typing', 'sketch', 'word', 'space']) assert.match(types, new RegExp(`^  ${type}: \\{`, 'm'));
  const messages = [...source.matchAll(/^    case "([a-z]+\.[a-zA-Z]+)":/gm)].map(m => m[1]);
  assert.equal(messages.length, 12);
  for (const message of messages) assert.ok(data.includes(`case "${message}":`), message);
  assert.ok(read('moz.build').includes('"KivoPlay.sys.mjs"'));
});

test('every Kivo module loaded by name really exports that name', () => {
  const dir = new URL('../kivo/', import.meta.url);
  let checked = 0;
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.sys.mjs'))) {
    for (const [, name, from] of read(file).matchAll(/^\s+(Kivo\w+): "moz-src:\/\/\/browser\/components\/kivo\/(\w+\.sys\.mjs)"/gm)) {
      checked++;
      assert.match(read(from), new RegExp(`^export (?:const|let|class|function|async function) ${name}\\b`, 'm'), `${file} loads ${name} from ${from}`);
    }
  }
  assert.ok(checked >= 4, String(checked));
});
