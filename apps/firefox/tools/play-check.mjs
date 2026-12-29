#!/usr/bin/env node
// الـ widgets بتاعة اللعب على Kivo متغلف، headless: الألبوم (باكو في اليوم)، والكراسة، واللغز، والعد التنازلي، والسباق،
// والكلمة، وصورة الفضا من سيرفر محلي (مفيش نت)، وكلهم بيفضلوا بعد ما Kivo يتقفل ويتفتح. وبعدين سبورة العيلة على اتنين
// profiles حقيقيين، كل واحد برنامج شغال لوحده: رسالة من الأول، وقلب من التاني، ومين حل اللغز.
//
// الجزء التاني بهوية KivoTest زي profiles-check.mjs، فمايشتغلوش مع بعض. --part one أو two لجزء لوحده.
//
// node apps/firefox/tools/play-check.mjs --kivo <Kivo.exe متغلف> --out <فولدر> [--part one|two]
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { launch, sleep, tabShot } from './kivo-bidi.mjs';

const { values: args } = parseArgs({ options: { kivo: { type: 'string' }, out: { type: 'string' }, part: { type: 'string' } } });
if (!args.kivo || !args.out) {
  console.error('usage: play-check.mjs --kivo <exe> --out <dir> [--part one|two]');
  process.exit(2);
}
mkdirSync(args.out, { recursive: true });

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` ${JSON.stringify(detail).slice(0, 400)}`}`);
};
const json = JSON.stringify;

/** Kivo Home في نافذة شغالة: الرسايل زي ما الصفحة بتبعتها، وتاب جديد، وكود جوه الصفحة. */
async function home(kivo) {
  await kivo.evaluate('window.resizeTo(1500, 1000); "ok"');
  let addon = null;
  for (let i = 0; i < 80 && !addon; i++) {
    addon = await kivo.evaluate('WebExtensionPolicy.getByID("home@kivo")?.getURL("") ?? null');
    if (!addon) await sleep(250);
  }
  const page = async () => {
    for (let i = 0; i < 40; i++) {
      const context = (await kivo.send('browsingContext.getTree', {})).contexts.findLast((c) => c.url.startsWith(addon))?.context;
      if (context) return context;
      await sleep(250);
    }
    throw new Error('Kivo Home never opened');
  };
  const inPage = async (expression) => kivo.evaluateIn(await page(), expression);
  return {
    inPage,
    /** { ok, r } أو { ok: false, e }. */
    async bridge(type, payload = {}) {
      return JSON.parse(await inPage(`browser.kivo.request(${json({ type, payload })}).then(r => JSON.stringify({ ok: true, r }), e => JSON.stringify({ ok: false, e: e.message }))`));
    },
    async fresh() {
      await kivo.evaluate('(BrowserCommands?.openTab ?? BrowserOpenTab)(); "ok"');
      await sleep(1000);
      await kivo.evaluate('for (const t of [...gBrowser.tabs]) if (t !== gBrowser.selectedTab) gBrowser.removeTab(t); "ok"');
      await sleep(1200);
    },
    async waitFor(expression, ms = 10000) {
      for (let t = 0; t < ms; t += 200) {
        if (await inPage(expression)) return true;
        await sleep(200);
      }
      return false;
    },
  };
}

const widget = (type, x, y, h = 6, settings = {}) => ({ id: type, type, x, y, w: 6, h, settings });
const WIDGETS = [
  widget('album', 0, 0), widget('family', 6, 0), widget('sketch', 12, 0), widget('puzzle', 18, 0, 6, { lang: 'en' }),
  widget('countdown', 0, 6, 5, { title: 'Eid', date: '2027-03-10', icon: 'moon' }), widget('typing', 6, 6, 5), widget('word', 12, 6, 5), widget('space', 18, 6, 5),
];
const THEME = {
  version: 1, preset: 'clean', mode: 'light', accent: '#2f80ed', font: 'baloo', corners: 'round', sites: 'theme', look: 'house',
  background: { kind: 'color', color: '#eef1f6' }, start: { buddy: true, clock: true, fact: true, tiles: true },
};
const LINE = { c: 5, w: 2, p: [100, 100, 400, 300, 700, 120] };

async function one() {
  // صورة JPEG صغيرة من Kivo نفسه، والسيرفر بيقدّمها مكان أرشيف NASA.
  let picture = null;
  const asked = [];
  const server = createServer((req, res) => {
    asked.push(req.url);
    if (!picture || req.url.includes('missing')) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': 'image/jpeg' }).end(picture);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const prefs = { 'kivo.widgets.spaceUrls': `http://127.0.0.1:${server.address().port}/{id}.jpg` };
  const profile = mkdtempSync(join(tmpdir(), 'kivo-play-'));
  let kivo = await launch(args.kivo, prefs, { profile });
  try {
    let h = await home(kivo);
    const jpeg = await kivo.evaluate(`(() => {
      const c = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
      c.width = 320; c.height = 200;
      const x = c.getContext("2d"); x.fillStyle = "#c04020"; x.fillRect(0, 0, 320, 200);
      return c.toDataURL("image/jpeg").split(",")[1];
    })()`);
    picture = Buffer.from(jpeg, 'base64');

    await h.bridge('theme.set', { theme: THEME });
    const kept = await h.bridge('widgets.set', { widgets: WIDGETS });
    check('all eight new widgets are kept with their settings', kept.ok && json(kept.r.widgets) === json(WIDGETS), kept.r?.widgets?.map((w) => w.type) ?? kept.e);
    await h.fresh();
    const drawn = JSON.parse(await h.inPage(`JSON.stringify(${json(WIDGETS.map((w) => w.type))}.filter(t => document.querySelector(".widget-" + t)?.textContent.trim()))`));
    check('all eight are drawn', drawn.length === 8, drawn);
    const broken = JSON.parse(await h.inPage('JSON.stringify([...document.images].filter(i => i.complete && !i.naturalWidth).map(i => i.src))'));
    check('every picture loads', broken.length === 0, broken);
    // مناظر Classic صور خلفية من CSS، فبتتحمّل هنا بنفس العنوان اللي الصفحة بتستخدمه.
    await h.bridge('theme.set', { theme: { ...THEME, look: undefined } });
    await h.fresh();
    const scenes = JSON.parse(await h.inPage(`Promise.all([...document.querySelectorAll(".painted > .scene b, .painted > .pal")].map(async (el) => {
      const url = getComputedStyle(el).backgroundImage.match(/url\\("(.+?)"\\)/)?.[1] ?? "";
      const img = new Image(); img.src = url;
      return img.decode().then(() => "", () => el.closest(".widget").className + " " + url);
    })).then((list) => JSON.stringify({ cards: document.querySelectorAll(".painted > .scene").length, broken: list.filter(Boolean) }))`));
    check('seven cards have their painted scene in Classic, and it loads', scenes.cards === 7 && scenes.broken.length === 0, scenes);
    writeFileSync(join(args.out, 'classic.png'), await tabShot(kivo));
    await h.bridge('theme.set', { theme: THEME });
    await h.fresh();

    // ---------- الألبوم، بالزراير نفسها ----------
    const before = (await h.bridge('play.get')).r.album;
    check('a new album is empty with a pack ready', before.have.length === 0 && before.ready, before);
    const clicked = await h.inPage(`(() => { const b = [...document.querySelectorAll(".widget-album button")].find(b => /pack/i.test(b.textContent)); b?.click(); return b?.textContent.trim() ?? null; })()`);
    await h.waitFor('document.querySelector("button.pack")');
    await h.inPage('document.querySelector("button.pack").click(); "ok"');
    let album = before;
    for (let i = 0; i < 30 && album.ready; i++) {
      await sleep(200);
      album = (await h.bridge('play.get')).r.album;
    }
    check('the pack button gives two new stickers', album.have.length === 2 && new Set(album.have).size === 2 && !album.ready, { clicked, album });
    check('and they go in the album', await h.waitFor('(() => { const b = [...document.querySelectorAll("button")].find(b => /in my album/i.test(b.textContent)); b?.click(); return !!document.querySelector(".leaf .spot.fresh img"); })()'));
    const again = await h.bridge('play.openPack');
    check('one pack a day', !again.ok, again.e);

    // ---------- الكراسة ----------
    const saved = await h.bridge('sketch.save', { strokes: [LINE] });
    check('a drawing is kept', saved.ok && saved.r.pages.length === 1 && json(saved.r.pages[0].strokes) === json([LINE]), saved.r?.pages?.length ?? saved.e);
    const bad = await h.bridge('sketch.save', { strokes: [{ c: 5, w: 2, p: '<img src=x>' }] });
    check('only lines are a drawing', !bad.ok, bad.e);

    // ---------- الفضا ----------
    check('the space picture comes from the host', await h.waitFor('document.querySelector(".widget-space .view img")?.src.startsWith("data:image/jpeg")'), asked);
    const times = asked.length;
    await h.fresh();
    await h.waitFor('document.querySelector(".widget-space .view img")?.src.startsWith("data:image/jpeg")');
    check('and is asked for once', asked.length === times && times === 1, asked);
    const missing = await h.bridge('space.get', { id: 'missing' });
    check('a missing picture is an error, not a broken image', !missing.ok, missing.e);
    const outside = await h.bridge('space.get', { id: '../../secret' });
    check('only picture ids', !outside.ok && asked.length === times + 1, outside.e);

    // ---------- profile واحد: السبورة شغالة لوحدها ----------
    const alone = await h.bridge('family.post', { text: 'Hello <b>me</b>', paper: 1 });
    check('the board works with one profile, as plain words', alone.ok && alone.r.posts[0]?.text === 'Hello <b>me</b>' && alone.r.posts[0].mine, alone.r?.posts?.[0] ?? alone.e);
    await h.fresh();
    check('words stay words on the board', await h.inPage('document.querySelector(".widget-family").textContent.includes("<b>me</b>") && !document.querySelector(".widget-family b")'));
    writeFileSync(join(args.out, 'play.png'), await tabShot(kivo));

    // ---------- بعد ما يتقفل ويتفتح ----------
    await kivo.quit();
    kivo = await launch(args.kivo, prefs, { profile });
    h = await home(kivo);
    await sleep(800);
    const later = { album: (await h.bridge('play.get')).r?.album, pages: (await h.bridge('sketch.list')).r?.pages, posts: (await h.bridge('family.list')).r?.posts, widgets: (await h.bridge('widgets.get')).r?.widgets };
    check('stickers, drawings, notes and widgets are there after a restart',
      json(later.album?.have) === json(album.have) && !later.album.ready && later.pages?.length === 1 && later.posts?.length === 1 && later.widgets?.length === 8,
      { have: later.album?.have, pages: later.pages?.length, posts: later.posts?.length, widgets: later.widgets?.length });
  } finally {
    await kivo.quit();
    server.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
}

/** الـ profile التاني برنامج لوحده، بنفس هوية الاختبار اللي launch كتبها، زي ما القايمة بتفتحه. */
async function openSecond(path) {
  const app = dirname(args.kivo);
  const identity = join(app, 'browser', 'application-test.ini');
  const engine = spawn(join(app, 'kivo-browser.exe'), ['-app', identity, '-profile', path, '-no-remote', '--headless', '--remote-debugging-port', '0'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, MOZ_HEADLESS: '1', MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1', KIVO_APP_FILE: identity, KIVO_UPDATES_DIR: join(path, 'kivo-updates') },
  });
  let log = '';
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => (engine.kill(), reject(new Error(`the second profile never answered\n${log}`))), 45000);
    const onData = (chunk) => {
      log += chunk;
      const m = /WebDriver BiDi listening on (ws:\/\/[^\s]+)/.exec(log);
      if (m) {
        clearTimeout(timer);
        resolve(`${m[1].replace(/\/$/, '')}/session`);
      }
    };
    engine.stdout.on('data', onData);
    engine.stderr.on('data', onData);
  });
  const socket = new WebSocket(url);
  await new Promise((resolve) => socket.addEventListener('open', resolve, { once: true }));
  let id = 0;
  const pending = new Map();
  socket.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data);
    const p = pending.get(msg.id);
    pending.delete(msg.id);
    if (p) msg.type === 'error' ? p.reject(new Error(msg.message)) : p.resolve(msg.result);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject });
    socket.send(json({ id, method, params }));
  });
  await send('session.new', { capabilities: {} });
  let chrome = null;
  for (let i = 0; i < 60 && !chrome; i++) {
    chrome = (await send('browsingContext.getTree', { 'moz:scope': 'chrome' })).contexts.find((c) => c.url === 'chrome://browser/content/browser.xhtml')?.context;
    if (!chrome) await sleep(250);
  }
  const evaluateIn = async (context, expression) => {
    const r = await send('script.evaluate', { expression, target: { context }, awaitPromise: true });
    if (r.type === 'exception') throw new Error(r.exceptionDetails?.text ?? 'script exception');
    return r.result?.value;
  };
  return { send, evaluateIn, evaluate: (e) => evaluateIn(chrome, e), end: () => (socket.close(), engine.kill()) };
}

async function two() {
  const kivo = await launch(args.kivo, {}, { registered: true });
  let other = null;
  try {
    const dad = await home(kivo);
    const path = await kivo.evaluate(`(async () => {
      const { SelectableProfileService: S } = ChromeUtils.importESModule("resource:///modules/profiles/SelectableProfileService.sys.mjs");
      await S.init();
      await S.maybeSetupDataStore();
      await S.currentProfile.setNameAsync("Dad");
      const salma = await S.createNewProfile(false);
      await salma.setNameAsync("Salma");
      return salma.path;
    })()`);
    other = await openSecond(path);
    const salma = await home(other);
    await sleep(1500);
    const board = { widgets: [widget('family', 0, 0), widget('puzzle', 6, 0)] };
    await Promise.all([dad.bridge('widgets.set', board), salma.bridge('widgets.set', board)]);

    const posted = await dad.bridge('family.post', { text: 'Good luck today', paper: 2 });
    check('Dad writes on the board', posted.ok && posted.r.posts.length === 1 && posted.r.posts[0].from.name === 'Dad', posted.r?.posts?.[0] ?? posted.e);
    await salma.fresh();
    check('Salma sees it on her own Kivo', await salma.waitFor('document.querySelector(".widget-family")?.textContent.includes("Good luck today")'));
    const seen = (await salma.bridge('family.list')).r.posts[0];
    check('with who wrote it, and not as hers', seen.from.name === 'Dad' && !seen.mine && !seen.canDelete, seen);
    const refused = await salma.bridge('family.delete', { id: seen.id });
    check('she cannot take it down', !refused.ok, refused.e);

    await salma.inPage('document.querySelector(".widget-family .heart, .widget-family [aria-label*=eart]")?.click(); "ok"');
    let hearts = 0;
    for (let i = 0; i < 30 && !hearts; i++) {
      await sleep(200);
      hearts = (await dad.bridge('family.list')).r.posts[0].hearts;
    }
    check('her heart reaches Dad', hearts === 1, hearts);
    const drawing = await salma.bridge('family.post', { strokes: [LINE] });
    const atDad = (await dad.bridge('family.list')).r.posts;
    check('her drawing reaches Dad', drawing.ok && atDad.length === 2 && atDad[0].from.name === 'Salma' && json(atDad[0].strokes) === json([LINE]), atDad[0]?.from ?? drawing.e);
    check('the main profile may take any note down', atDad.every((p) => p.canDelete));

    await salma.bridge('family.solved');
    await sleep(50);
    await dad.bridge('family.solved');
    const solves = (await dad.bridge('family.solves')).r.solves;
    check('who solved the puzzle first', solves.map((s) => s.name).join() === 'Salma,Dad' && solves[1].mine, solves.map((s) => s.name));

    await dad.bridge('play.openPack');
    const hers = (await salma.bridge('play.get')).r.album;
    check('each profile has its own album', hers.have.length === 0 && hers.ready, hers);
    await dad.fresh();
    writeFileSync(join(args.out, 'family.png'), await tabShot(kivo));
  } finally {
    other?.end();
    await kivo.close();
  }
}

let code = 0;
try {
  if (args.part !== 'two') await one();
  if (args.part !== 'one') await two();
} catch (error) {
  console.error(error);
  code = 1;
}
const failed = results.filter((r) => !r.ok);
console.log(`${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : code);
