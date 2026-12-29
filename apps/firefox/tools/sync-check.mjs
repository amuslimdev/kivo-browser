// الـ engine بتاع Kivo على حساب Mozilla (KivoSync.sys.mjs) من غير سيرفر: profile A بيعمل الـ records، و B بيقارنها
// ويكتبها (الثيم والـ sidebar والـ workspace بتاباتها)، وبعدين workspace اتغيرت في الاتنين (دمج)، وبعدين inbox لـ
// profile تالت (C) بياخده لما يفتح. الـ profiles مؤقتة، مابتلمسش بيانات Kivo.
//
//   node apps/firefox/tools/sync-check.mjs <Kivo متغلف: Kivo.exe، أو Kivo.app/Contents/MacOS/Kivo>
import { launch, sleep } from './kivo-bidi.mjs';
import { mkdtempSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const exe = process.argv[2];
const IMPORTS = `
  const D = ChromeUtils.importESModule("moz-src:///browser/components/kivo/KivoSyncData.sys.mjs");
  const S = ChromeUtils.importESModule("moz-src:///browser/components/kivo/KivoSync.sys.mjs");
  const { KivoWorkspaces } = ChromeUtils.importESModule("moz-src:///browser/components/kivo/KivoWorkspaces.sys.mjs");
  const { Weave } = ChromeUtils.importESModule("resource://services-sync/main.sys.mjs");
  const { SessionStore } = ChromeUtils.importESModule("moz-src:///browser/components/sessionstore/SessionStore.sys.mjs");
  const { E10SUtils } = ChromeUtils.importESModule("resource://gre/modules/E10SUtils.sys.mjs");
  const wait = ms => new Promise(r => setTimeout(r, ms));
  await Weave.Service.promiseInitialized;
  const engine = Weave.Service.engineManager.get("kivo");
  const fresh = async () => {
    engine._snapshot = null;
    engine._state = await D.readState();
    engine._merges = new Map();
    engine._modified = engine.emptyChangeset();
    engine._modified.replace(await engine.pullNewChanges());
  };
  const incoming = async records => {
    const list = [];
    for (const r of records) {
      const rec = new S.KivoRecord("kivo", r.id);
      rec.cleartext = r.cleartext;
      if (await engine._reconcile(rec)) list.push(rec);
    }
    const failed = await engine._store.applyIncomingBatch(list);
    return { applied: list.map(r => r.id), failed, merged: [...engine._merges.keys()] };
  };
  const tabsOf = win => SessionStore.getWindowState(win).windows[0].tabs.map(t => ({ urls: t.entries.map(e => e.url), index: t.index, pinned: !!t.pinned }));
`;

function check(label, ok, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ` ${extra}` : ''}`);
  if (!ok) process.exitCode = 1;
}

// ---------- A ----------
const a = await launch(exe);
let exported;
let engineOn;
try {
  exported = JSON.parse(await a.evaluate(`(async () => {
    ${IMPORTS}
    if (!engine) return JSON.stringify({ error: "no engine", engines: Weave.Service.engineManager.getAll().map(e => e.name) });
    const theme = JSON.stringify({ version: 1, preset: "clean", mode: "dark", accent: "#e5484d", font: "cairo", corners: "bubbly", background: { kind: "color", color: "#101820" }, start: {}, sites: "theme" });
    let themeOk = true;
    try { ChromeUtils.importESModule("moz-src:///browser/components/kivo/KivoData.sys.mjs").cleanTheme(JSON.parse(theme), false); } catch (e) { themeOk = String(e); }
    Services.prefs.setStringPref("kivo.theme", theme);
    Services.prefs.setStringPref("sidebar.main.tools", "history,bookmarks,kivosite-abc");
    await IOUtils.makeDirectory(PathUtils.join(PathUtils.profileDir, "kivo"), { ignoreExisting: true });
    await IOUtils.writeJSON(PathUtils.join(PathUtils.profileDir, "kivo", "profile.json"), { avatar: { kind: "emoji", emoji: "🦊" }, character: "young-genius" });
    await IOUtils.writeJSON(PathUtils.join(PathUtils.profileDir, "kivo", "play.json"), { version: 1, album: { have: [0, 1, 14], last: [1, 14], day: 20261227 } });
    const win = await KivoWorkspaces.create({ name: "School", color: "#2f80ed" });
    const id = win.kivoWorkspaceId;
    const home = WebExtensionPolicy.getByID("home@kivo")?.getURL("index.html") ?? null;
    const sys = E10SUtils.SERIALIZED_SYSTEMPRINCIPAL;
    const tabs = [
      { entries: [{ url: "https://example.com/a", title: "A", triggeringPrincipal_base64: sys }], index: 1 },
      { entries: [{ url: "https://example.org/1", title: "1", triggeringPrincipal_base64: sys }, { url: "https://example.org/2", title: "2", triggeringPrincipal_base64: sys }], index: 2, pinned: true },
      { entries: [{ url: "file:///etc/hosts", triggeringPrincipal_base64: sys }], index: 1 },
    ];
    if (home) tabs.push({ entries: [{ url: home, title: "Home", triggeringPrincipal_base64: sys }], index: 1 });
    SessionStore.setWindowState(win, { windows: [{ tabs, selected: 2, extData: { "kivo-workspace": id } }] }, true);
    await wait(1500);
    await fresh();
    engine._modified.replace(await engine.pullAllChanges());
    const records = [];
    for (const rid of engine._modified.ids()) {
      const r = await engine._createRecord(rid);
      records.push({ id: rid, cleartext: r.cleartext });
    }
    return JSON.stringify({ themeOk, theme, home, wsId: id, records, hashes: Object.fromEntries((await engine.local()).hashes), main: (await engine.local()).main });
  })()`));
  // حساب Mozilla من قبل الـ engine (meta/global مافيهوش kivo)، و engine.kivo=false من sync بنسخة قبل كده: Firefox
  // كان بيقفله على إنه اتقفل من جهاز تاني. دلوقتي بيرجع قبل الـ sync وبيفضل شغال.
  engineOn = JSON.parse(await a.evaluate(`(async () => {
    ${IMPORTS}
    const { EngineSynchronizer } = ChromeUtils.importESModule("resource://services-sync/stages/enginesync.sys.mjs");
    const flag = "services.sync.engineStatusChanged.kivo";
    Services.prefs.setBoolPref("services.sync.engine.kivo", false);
    Services.prefs.clearUserPref(flag);
    Services.obs.notifyObservers(null, "weave:service:sync:start");
    const atStart = { enabled: engine.enabled, flag: Services.prefs.getBoolPref(flag, false) };
    const meta = { isNew: false, payload: { engines: { clients: { version: 1 }, bookmarks: { version: 2 } }, declined: [] } };
    await new EngineSynchronizer(Weave.Service)._updateEnabledFromMeta(meta, 2, Weave.Service.engineManager);
    Services.obs.notifyObservers(null, "weave:service:sync:finish");
    return JSON.stringify({
      atStart,
      enabled: engine.enabled,
      userSet: Services.prefs.prefHasUserValue("services.sync.engine.kivo"),
      declined: Weave.Service.engineManager.getDeclined(),
    });
  })()`));
} finally {
  await a.quit();
}
if (exported.error) {
  console.log(JSON.stringify(exported));
  process.exit(1);
}
check('engine registered, theme valid', exported.themeOk === true, String(exported.themeOk));
check('engine.kivo=false from an older sync comes back on before the next sync',
  engineOn.atStart.enabled === true && engineOn.atStart.flag === true && !engineOn.userSet, JSON.stringify(engineOn));
check('an account without the kivo engine keeps it on (not "disabled remotely")',
  engineOn.enabled === true && !engineOn.declined.includes('kivo'), JSON.stringify(engineOn));
check('A is main', exported.main === true);
const ws = exported.records.find(r => r.id.startsWith('w_main_'));
check('A has records', exported.records.length >= 2, exported.records.map(r => r.id).join(' '));
const wsTabs = ws?.cleartext.window?.tabs ?? [];
check('workspace record drops file:// and maps Kivo Home', wsTabs.length === (exported.home ? 3 : 2) && !JSON.stringify(wsTabs).includes('file:') && (!exported.home || JSON.stringify(wsTabs).includes('kivo-home:index.html')), JSON.stringify(wsTabs.map(t => t.entries.map(e => e.url))));
check('selected tab recorded', Number.isInteger(ws?.cleartext.window?.selected), String(ws?.cleartext.window?.selected));
console.log('record sizes:', exported.records.map(r => `${r.id}=${JSON.stringify(r.cleartext).length}`).join(' '));

// ---------- B ----------
const dirC = mkdtempSync(join(tmpdir(), 'kivo-sync-c-'));
const b = await launch(exe);
try {
  const res = JSON.parse(await b.evaluate(`(async () => {
    ${IMPORTS}
    const data = ${JSON.stringify(exported)};
    await wait(1000);
    await fresh();
    const first = await incoming(data.records);
    await wait(1500);
    const list = await KivoWorkspaces.list();
    const ws = list.find(w => w.id === data.wsId);
    const win = ws && await KivoWorkspaces.open(ws.id);
    await wait(2000);
    const tabs = win ? tabsOf(win) : null;
    const selected = win ? SessionStore.getWindowState(win).windows[0].selected : null;
    await fresh();
    const snap = await engine.local();
    const same = data.records.filter(r => snap.hashes.get(r.id) !== data.hashes[r.id]).map(r => r.id);
    const pending = D.changes(snap, engine._state);

    // Merge: a tab here, and the other device added a different tab.
    win.gBrowser.addTab("https://b.example/new", { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
    await wait(1500);
    await KivoWorkspaces.saveNow();
    await fresh();
    const record = data.records.find(r => r.id.startsWith("w_main_"));
    const remote = JSON.parse(JSON.stringify(record));
    remote.cleartext.window.tabs.push({ entries: [{ url: "https://a.example/new", title: "new" }], index: 1 });
    remote.cleartext.name = "School 2";
    remote.cleartext.changed = Date.now() + 60000;
    const second = await incoming([remote]);
    await wait(2000);
    const mergedTabs = tabsOf(win).map(t => t.urls.at(-1));
    const name = (await KivoWorkspaces.list()).find(w => w.id === data.wsId)?.name;
    const stillModified = engine._modified.has(record.id);

    // The sticker album: what either device has stays, and a record from an older Kivo (no album) takes nothing away.
    const albumFile = PathUtils.join(PathUtils.profileDir, "kivo", "play.json");
    const album = async () => (await IOUtils.readJSON(albumFile).catch(() => null))?.album ?? null;
    const albums = { first: await album() };
    await IOUtils.writeJSON(albumFile, { version: 1, album: { have: [2, 40], last: [2, 40], day: 20261228 } });
    await fresh();
    const profileRecord = data.records.find(r => r.id === "p_main");
    const snapNow = await engine.local();
    await D.apply([profileRecord], snapNow);
    albums.merged = await album();
    const older = JSON.parse(JSON.stringify(profileRecord));
    delete older.cleartext.files["play.json"];
    await D.apply([older], await engine.local());
    albums.older = await album();

    // Inbox for another profile (C).
    const snapC = { main: true, profiles: new Map([["kidkey123456", { key: "kidkey123456", dir: ${JSON.stringify(dirC)}, current: false, profile: null, name: "Kid" }]]) };
    const kid = data.records.map(r => ({ id: r.id.replace("_main", "_kidkey123456"), cleartext: { ...r.cleartext, key: "kidkey123456" } }));
    const failedC = await D.apply(kid, snapC);
    return JSON.stringify({
      first, tabs, selected, same, pending,
      theme: Services.prefs.getStringPref("kivo.theme", "") === data.theme,
      tools: Services.prefs.getStringPref("sidebar.main.tools", ""),
      profileJson: await IOUtils.readJSON(PathUtils.join(PathUtils.profileDir, "kivo", "profile.json")).catch(e => String(e)),
      second, mergedTabs, name, stillModified, failedC, albums,
    });
  })()`));
  check('B applied everything', res.first.failed.length === 0 && res.first.applied.length === exported.records.length, JSON.stringify(res.first));
  check('B theme and sidebar', res.theme && res.tools === 'history,bookmarks,kivosite-abc', res.tools);
  check('B profile.json', res.profileJson?.avatar?.emoji === '🦊', JSON.stringify(res.profileJson));
  const want = wsTabs.map(t => t.entries.map(e => e.url.replace('kivo-home:', 'HOME/')));
  const got = res.tabs?.map(t => t.urls.map(u => u.replace(/^moz-extension:\/\/[^/]+\//, 'HOME/')));
  check('B workspace tabs = record (order, back history)', JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got));
  check('B pin and index', res.tabs?.every((t, i) => t.pinned === !!wsTabs[i].pinned && t.index === wsTabs[i].index));
  check('B selected tab = record', res.selected === ws.cleartext.window.selected, `${res.selected} vs ${ws.cleartext.window.selected}`);
  check('B hashes equal A (no echo)', res.same.length === 0, res.same.join(' '));
  check('B nothing to upload after apply', res.pending.length === 0, res.pending.join(' '));
  check('merge kept both new tabs', res.second.merged.length === 1 && res.mergedTabs.includes('https://a.example/new') && res.mergedTabs.includes('https://b.example/new'), JSON.stringify(res.mergedTabs));
  check('merge: newer name wins, result uploads', res.name === 'School 2' && res.stillModified, `${res.name} ${res.stillModified}`);
  check('B gets the sticker album', JSON.stringify(res.albums.first?.have) === '[0,1,14]', JSON.stringify(res.albums.first));
  check('stickers from both devices stay, newest pack last', JSON.stringify(res.albums.merged) === '{"have":[0,1,2,14,40],"last":[2,40],"day":20261228}', JSON.stringify(res.albums.merged));
  check('an older Kivo without an album takes no stickers', JSON.stringify(res.albums.older) === JSON.stringify(res.albums.merged), JSON.stringify(res.albums.older));
  check('inbox written for C', res.failedC.length === 0 && existsSync(join(dirC, 'kivo', 'sync-inbox.json')), JSON.stringify(res.failedC));
} finally {
  await b.quit();
}

// ---------- C ----------
const c = await launch(exe, {}, { profile: dirC });
try {
  await sleep(3000);
  const res = JSON.parse(await c.evaluate(`(async () => {
    ${IMPORTS}
    await D.KivoSyncData.consumeInbox();
    const list = await KivoWorkspaces.list();
    return JSON.stringify({
      theme: Services.prefs.getStringPref("kivo.theme", ""),
      names: list.map(w => w.name + ":" + w.tabs),
      inbox: await IOUtils.exists(PathUtils.join(PathUtils.profileDir, "kivo", "sync-inbox.json")),
    });
  })()`));
  check('C took the inbox', res.theme === exported.theme && res.names.length === 1 && res.names[0].startsWith('School:') && !res.inbox, JSON.stringify(res));
} finally {
  await c.quit();
  rmSync(dirC, { recursive: true, force: true });
}
for (const kivo of [a, b, c]) {
  const errors = kivo.log().split('\n').filter(l => /kivo/i.test(l) && /error|exception|warn/i.test(l));
  if (errors.length) console.log(errors.slice(0, 12).join('\n'));
}
