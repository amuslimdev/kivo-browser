// بيانات Kivo على حساب Mozilla (Firefox Sync، الـ engine في KivoSync.sys.mjs): شكل كل profile (الثيم، والأفاتار، و Kivo
// Home، والـ sidebar) والـ workspaces بتاباتها، لكل الـ profiles، بتسجيل دخول واحد في الـ profile الرئيسي.
//
// - الـ profile الرئيسي: اللي داخل بحساب Mozilla، ومفيش profile أقدم منه (id أصغر) داخل بنفس الحساب. ده بيرفع
//   وبينزّل بيانات كل الـ profiles اللي في المجموعة (SelectableProfileService)، ومفتاحه في الحساب "main". أي profile
//   تاني مفتاحه حروف عشوائية في <profile>/kivo/sync.json، فنفس الـ profile بيبقى نفس المفتاح على كل جهاز.
//   profile داخل بنفس الحساب وفيه واحد أقدم منه بيعمل sync لنفسه بس.
// - الـ records: p_<key> (الاسم وملفات kivo/*.json والـ prefs)، و f_<key>_avatar و f_<key>_background (الصور)،
//   و w_<key>_<id> (workspace: اسمها ولونها وتاباتها). profile جه من جهاز تاني ومش موجود هنا بيتعمل، ومابيتمسحش أبدًا.
// - profile مش هو اللي شغال: اللي جاي ليه بيستنى في <profile>/kivo/sync-inbox.json (والصور في sync-inbox/)، والـ
//   profile ده بياخده أول ما يفتح، أو في خلال 30 ثانية لو مفتوح. الـ prefs بتاعته في prefs.js، وده بيتكتب من Firefox
//   بس، فمابنلمسوش.
// - التابات: عناوين كل تاب (آخر 10 لحد الصفحة الحالية)، من غير بيانات الفورمات ولا الـ cookies. صفحة Kivo Home
//   عنوانها بيتغير من profile للتاني (moz-extension://<uuid>)، فبتتكتب "kivo-home:". الملفات المحلية مابتتنقلش.
// - المقارنة: كل record ليه hash، وآخر hash اترفع أو نزل في <profile>/kivo/sync-state.json. الـ hash بتاع الـ
//   workspace من العناوين بس (مش العناوين المكتوبة على التابات ولا التاب المختار)، عشان جهازين مفتوحين مايفضلوش
//   يبعتوا لبعض.

import {
  cleanTheme,
  cleanTiles,
  cleanWidgets,
  windowsUserName,
} from "moz-src:///browser/components/kivo/KivoData.sys.mjs";
import { cleanPlay, mergePlay } from "moz-src:///browser/components/kivo/KivoPlay.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  DeferredTask: "resource://gre/modules/DeferredTask.sys.mjs",
  E10SUtils: "resource://gre/modules/E10SUtils.sys.mjs",
  KivoWorkspaces: "moz-src:///browser/components/kivo/KivoWorkspaces.sys.mjs",
  SelectableProfileService: "resource:///modules/profiles/SelectableProfileService.sys.mjs",
  Weave: "resource://services-sync/main.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
  setInterval: "resource://gre/modules/Timer.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

export const ENGINE = "kivo";
const ENGINE_PREF = `services.sync.engine.${ENGINE}`;
const ACCOUNT_PREF = "services.sync.username";
const UUIDS_PREF = "extensions.webextensions.uuids";
const HOME_ID = "home@kivo";
const HOME_SCHEME = "kivo-home:";
const MAIN = "main";
const KEY = /^[a-z0-9]{6,24}$/;
const WS_ID = /^[a-z0-9]{6,24}$/;
const RECORD_ID = /^([pfw])_(main|[a-z0-9]{6,24})(?:_([a-z0-9]{1,24}))?$/;
const HEX = /^#[0-9a-f]{6}$/i;
const WORKSPACE_TAG = "kivo-workspace";

// ملفات kivo/ اللي بتتنقل زي ما هي (بعد التحقق).
const FILES = ["profile.json", "widgets.json", "start.json", "home-presets.json", "play.json"];
// ألبوم الاستيكرز بيتجمّع مش بيتبدّل: اللي في أي جهاز بيفضل. ولو الـ record جه من غيره (نسخة أقدم من Kivo) مابيتمسحش.
const MERGED = "play.json";
const PHOTOS = { avatar: "avatar.png", background: "background.jpg" };
// Mozilla بتقبل record لحد 2 MB، والصورة بتكبر حوالي 1.8 مرة بعد base64 والتشفير.
const MAX_PHOTO = 1_000_000;
const PNG = [0x89, 0x50, 0x4e, 0x47];
const JPEG = [0xff, 0xd8, 0xff];
// الـ prefs اللي بتتنقل، ولوجوهات مواقع الـ sidebar (pref لكل موقع).
const PREFS = [
  "kivo.theme",
  "kivo.home.page",
  "kivo.sidebar.sites",
  "sidebar.main.tools",
  "browser.ml.chat.enabled",
  "browser.ml.chat.provider",
];
const ICON_PREFIX = "kivo.sidebar.siteIcon.";
// أي تغيير فيهم بيعمل sync قريب (الثيم بيبعت kivo-profile-changed كمان).
const WATCHED_PREFS = ["kivo.theme", "kivo.home.page", "kivo.sidebar.", "sidebar.main.tools", "browser.ml.chat."];

const MAX_TABS = 500;
const MAX_ENTRIES = 10;
const MAX_NAME = 40;

const STATE_FILE = "sync-state.json";
const KEY_FILE = "sync.json";
const INBOX = "sync-inbox.json";
const INBOX_APPLYING = "sync-inbox.applying.json";
const INBOX_DIR = "sync-inbox";
const INBOX_EVERY = 30_000;
// sync للـ engine ده بس بعد ما حاجة تتغير بشوية، وقبل القفل لو فيه حاجة لسه ماطلعتش.
const SOON = 20_000;
const QUIT_WAIT = 6_000;

const isObject = value => typeof value === "object" && value !== null && !Array.isArray(value);

// ---------- أدوات ----------

function kivoPath(dir, ...parts) {
  return PathUtils.join(dir, "kivo", ...parts);
}

async function readJSON(path) {
  try {
    return await IOUtils.readJSON(path);
  } catch {
    return undefined;
  }
}

async function writeJSON(path, value) {
  await IOUtils.makeDirectory(PathUtils.parent(path), { ignoreExisting: true });
  await IOUtils.writeJSON(path, value, { tmpPath: `${path}.tmp` });
}

/** JSON بترتيب ثابت للمفاتيح، عشان نفس البيانات تطلع نفس الـ hash على أي جهاز. */
function stable(value) {
  if (Array.isArray(value)) {
    return `[${value.map(stable).join(",")}]`;
  }
  if (isObject(value)) {
    const keys = Object.keys(value)
      .filter(key => value[key] !== undefined)
      .sort();
    return `{${keys.map(key => `${JSON.stringify(key)}:${stable(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

function sha(text) {
  const hasher = Cc["@mozilla.org/security/hash;1"].createInstance(Ci.nsICryptoHash);
  hasher.init(Ci.nsICryptoHash.SHA256);
  const bytes = new TextEncoder().encode(text);
  hasher.update(bytes, bytes.length);
  return hasher.finish(true);
}

function trimName(name) {
  // eslint-disable-next-line no-control-regex
  return String(name ?? "").replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim().slice(0, MAX_NAME);
}

function startsWith(bytes, magic) {
  return magic.every((byte, i) => bytes[i] === byte);
}

function encodePhoto(bytes) {
  return ChromeUtils.base64URLEncode(bytes, { pad: true });
}

/** الصورة بعد التحقق: PNG للأفاتار و JPEG للخلفية، أو null. */
function decodePhoto(slot, data) {
  if (typeof data !== "string" || data.length > MAX_PHOTO * 1.4) {
    return null;
  }
  let bytes;
  try {
    bytes = new Uint8Array(ChromeUtils.base64URLDecode(data, { padding: "ignore" }));
  } catch {
    return null;
  }
  const ok = slot === "avatar" ? startsWith(bytes, PNG) : startsWith(bytes, JPEG);
  return ok && bytes.length <= MAX_PHOTO ? bytes : null;
}

async function readPhoto(path) {
  try {
    const info = await IOUtils.stat(path);
    if (info.type !== "regular" || info.size > MAX_PHOTO) {
      return null;
    }
    return await IOUtils.read(path);
  } catch {
    return null;
  }
}

export function parseId(id) {
  const match = RECORD_ID.exec(id ?? "");
  if (!match) {
    return null;
  }
  const [, kind, key, sub] = match;
  if (kind === "p" ? sub !== undefined : kind === "f" ? !(sub in PHOTOS) : !WS_ID.test(sub ?? "")) {
    return null;
  }
  return { kind, key, sub: sub ?? null };
}

// ---------- الـ prefs ----------

function tryJSON(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const PREF_CHECKS = {
  "kivo.theme": value => {
    if (typeof value !== "string" || value.length > 200_000) {
      return false;
    }
    try {
      cleanTheme(JSON.parse(value), false);
      return true;
    } catch {
      return false;
    }
  },
  "kivo.home.page": value => value === "firefox" || value === "kivo",
  "kivo.sidebar.sites": value => typeof value === "string" && value.length <= 50_000 && Array.isArray(tryJSON(value)),
  "sidebar.main.tools": value => typeof value === "string" && /^[\w,-]{0,2000}$/.test(value),
  "browser.ml.chat.enabled": value => typeof value === "boolean",
  "browser.ml.chat.provider": value => typeof value === "string" && (value === "" || (value.length <= 500 && value.startsWith("https://"))),
};

function checkPref(name, value) {
  if (name.startsWith(ICON_PREFIX)) {
    return (
      /^[a-z0-9]{1,12}$/.test(name.slice(ICON_PREFIX.length)) &&
      typeof value === "string" &&
      value.length <= 8192 &&
      /^data:image\/[a-z0-9.+-]+;base64,/.test(value)
    );
  }
  return PREF_CHECKS[name]?.(value) ?? false;
}

function cleanPrefs(raw) {
  const prefs = {};
  for (const [name, value] of Object.entries(isObject(raw) ? raw : {})) {
    if (checkPref(name, value)) {
      prefs[name] = value;
    }
  }
  return prefs;
}

function prefValue(name) {
  if (!Services.prefs.prefHasUserValue(name)) {
    return undefined;
  }
  switch (Services.prefs.getPrefType(name)) {
    case Ci.nsIPrefBranch.PREF_STRING:
      return Services.prefs.getStringPref(name);
    case Ci.nsIPrefBranch.PREF_BOOL:
      return Services.prefs.getBoolPref(name);
    case Ci.nsIPrefBranch.PREF_INT:
      return Services.prefs.getIntPref(name);
  }
  return undefined;
}

function livePrefs() {
  const prefs = {};
  for (const name of [...PREFS, ...Services.prefs.getChildList(ICON_PREFIX)]) {
    const value = prefValue(name);
    if (value !== undefined) {
      prefs[name] = value;
    }
  }
  return prefs;
}

/** الـ prefs زي ما في الـ record: اللي مش فيه بيرجع للافتراضي. */
function setPrefs(prefs) {
  const names = new Set([...PREFS, ...Services.prefs.getChildList(ICON_PREFIX), ...Object.keys(prefs)]);
  for (const name of names) {
    try {
      if (!(name in prefs)) {
        if (Services.prefs.prefHasUserValue(name)) {
          Services.prefs.clearUserPref(name);
        }
        continue;
      }
      const value = prefs[name];
      if (prefValue(name) === value) {
        continue;
      }
      if (typeof value === "boolean") {
        Services.prefs.setBoolPref(name, value);
      } else if (typeof value === "string") {
        Services.prefs.setStringPref(name, value);
      } else if (Number.isInteger(value)) {
        Services.prefs.setIntPref(name, value);
      }
    } catch (e) {
      console.error(`Kivo sync: pref ${name}`, e);
    }
  }
}

const PREF_LINE = /^user_pref\("((?:[^"\\]|\\.)*)",\s*(.+)\);$/;

/** الـ prefs اللي محتاجينها من prefs.js بتاع profile تاني (Firefox بيكتبه سطر لكل pref، والقيمة JSON تقريبًا). */
async function readPrefsFile(dir) {
  const prefs = {};
  let text;
  try {
    text = await IOUtils.readUTF8(PathUtils.join(dir, "prefs.js"));
  } catch {
    return prefs;
  }
  for (const line of text.split("\n")) {
    const match = PREF_LINE.exec(line.trim());
    if (!match) {
      continue;
    }
    const name = tryJSON(`"${match[1]}"`);
    if (
      typeof name !== "string" ||
      !(PREFS.includes(name) || name.startsWith(ICON_PREFIX) || name === ACCOUNT_PREF || name === UUIDS_PREF)
    ) {
      continue;
    }
    const value = tryJSON(match[2]);
    if (value !== undefined) {
      prefs[name] = value;
    }
  }
  return prefs;
}

// ---------- الملفات ----------

function cleanFile(file, value) {
  if (value === undefined || value === null) {
    return undefined;
  }
  try {
    switch (file) {
      case "profile.json":
        return isObject(value) && JSON.stringify(value).length <= 4096 ? value : undefined;
      case "widgets.json":
        return Array.isArray(value) ? cleanWidgets(value) : undefined;
      case "start.json":
        return Array.isArray(value) ? cleanTiles(value) : undefined;
      case "home-presets.json":
        return Array.isArray(value) && value.length <= 51 && JSON.stringify(value).length <= 1_000_000 ? value : undefined;
      case MERGED:
        return cleanPlay(value);
    }
  } catch {}
  return undefined;
}

function cleanFiles(raw) {
  const files = {};
  for (const file of FILES) {
    const value = cleanFile(file, isObject(raw) ? raw[file] : undefined);
    if (value !== undefined) {
      files[file] = value;
    }
  }
  return files;
}

// ---------- التابات ----------

/** أول جزء من عنوان Kivo Home في الـ profile ده (الـ uuid بتاع الـ extension بيتعمل لكل profile). */
function homeBase(uuids) {
  const map = typeof uuids === "string" ? tryJSON(uuids) : null;
  const uuid = isObject(map) ? map[HOME_ID] : null;
  return typeof uuid === "string" && /^[0-9a-f-]{36}$/i.test(uuid) ? `moz-extension://${uuid}/` : null;
}

function portableUrl(url, base) {
  if (typeof url !== "string" || url.length > 8192) {
    return null;
  }
  if (base && url.startsWith(base)) {
    return HOME_SCHEME + url.slice(base.length);
  }
  if (url.startsWith(HOME_SCHEME)) {
    const path = url.slice(HOME_SCHEME.length);
    return /^[\w\-./?#=&%~+:]{0,2000}$/.test(path) && !path.includes("..") ? url : null;
  }
  if (/^https?:\/\/[^\s]+$/i.test(url) || /^about:(newtab|home|blank)$/.test(url)) {
    return url;
  }
  return null;
}

function cleanGroup(group) {
  return {
    id: group.id,
    name: typeof group.name === "string" ? group.name.slice(0, 100) : "",
    color: typeof group.color === "string" && /^[a-z]{1,20}$/.test(group.color) ? group.color : "blue",
    collapsed: group.collapsed === true,
  };
}

/**
 * نافذة الـ workspace من غير اللي مالوش معنى على جهاز تاني: حالة الـ session store (أو record جاي) لـ
 * { tabs: [{ entries: [{ url, title }], index, pinned, hidden, userContextId, groupId, image }], selected, groups }.
 * base: أول عنوان Kivo Home في الـ profile، أو null لو العناوين جاية "kivo-home:" خلاص.
 */
function portableWindow(state, base) {
  if (!isObject(state) || !Array.isArray(state.tabs)) {
    return null;
  }
  const tabs = [];
  let selected = 1;
  state.tabs.forEach((tab, i) => {
    if (tabs.length >= MAX_TABS || !isObject(tab) || !Array.isArray(tab.entries)) {
      return;
    }
    const all = tab.entries;
    const index = Number.isInteger(tab.index) ? Math.min(Math.max(tab.index, 1), all.length) : all.length;
    const entries = [];
    for (const entry of all.slice(Math.max(0, index - MAX_ENTRIES), index)) {
      const url = portableUrl(entry?.url, base);
      if (url) {
        entries.push({ url, title: typeof entry.title === "string" ? entry.title.slice(0, 300) : "" });
      }
    }
    if (!entries.length) {
      return;
    }
    const out = { entries, index: entries.length };
    if (tab.pinned === true) {
      out.pinned = true;
    }
    if (tab.hidden === true) {
      out.hidden = true;
    }
    if (Number.isInteger(tab.userContextId) && tab.userContextId > 0 && tab.userContextId < 1e6) {
      out.userContextId = tab.userContextId;
    }
    if (typeof tab.groupId === "string" && tab.groupId && tab.groupId.length <= 64) {
      out.groupId = tab.groupId;
    }
    const image = tab.image;
    if (
      typeof image === "string" &&
      (/^https:\/\//.test(image) ? image.length <= 2048 : /^data:image\//.test(image) && image.length <= 8192)
    ) {
      out.image = image;
    }
    tabs.push(out);
    if (state.selected === i + 1) {
      selected = tabs.length;
    }
  });
  const used = new Set(tabs.map(tab => tab.groupId).filter(Boolean));
  const groups = (Array.isArray(state.groups) ? state.groups : [])
    .filter(group => isObject(group) && typeof group.id === "string" && used.has(group.id))
    .slice(0, 100)
    .map(cleanGroup);
  return { tabs, selected, groups };
}

/** اللي بيتقارن: العناوين وترتيبها بس. */
function tabsShape(win) {
  return {
    tabs: (win?.tabs ?? []).map(tab => [
      tab.entries.map(entry => entry.url),
      tab.index,
      !!tab.pinned,
      !!tab.hidden,
      tab.userContextId ?? 0,
      tab.groupId ?? "",
    ]),
    groups: (win?.groups ?? []).map(group => [group.id, group.name, group.color, group.collapsed]),
  };
}

function principalFor(url, userContextId) {
  if (!/^https?:/i.test(url)) {
    return lazy.E10SUtils.SERIALIZED_SYSTEMPRINCIPAL;
  }
  try {
    const principal = Services.scriptSecurityManager.createContentPrincipal(Services.io.newURI(url), { userContextId });
    return lazy.E10SUtils.serializePrincipal(principal);
  } catch {
    return undefined;
  }
}

/** النافذة المحمولة لحالة session store في الـ profile ده (setWindowState)، بعلامة الـ workspace. */
function sessionWindow(win, base, id) {
  const tabs = [];
  for (const tab of win?.tabs ?? []) {
    const entries = [];
    for (const entry of tab.entries) {
      const url = entry.url.startsWith(HOME_SCHEME)
        ? base && base + entry.url.slice(HOME_SCHEME.length).replace(/^\/+/, "")
        : entry.url;
      if (url) {
        entries.push({
          url,
          title: entry.title || undefined,
          triggeringPrincipal_base64: principalFor(url, tab.userContextId ?? 0),
        });
      }
    }
    if (!entries.length) {
      continue;
    }
    tabs.push({
      entries,
      index: Math.min(tab.index, entries.length),
      pinned: !!tab.pinned,
      hidden: !!tab.hidden,
      userContextId: tab.userContextId ?? 0,
      ...(tab.groupId ? { groupId: tab.groupId } : {}),
      ...(tab.image ? { image: tab.image } : {}),
    });
  }
  if (!tabs.length) {
    return null;
  }
  return {
    tabs,
    selected: Math.min(Math.max(win.selected ?? 1, 1), tabs.length),
    groups: (win.groups ?? []).map(group => ({ ...group })),
    extData: { [WORKSPACE_TAG]: id },
  };
}

/** نفس الـ workspace اتغيرت في الجهازين: تابات الجهاز التاني، وبعدها التابات اللي هنا بس (مفيش تاب بيضيع). */
function mergeWindows(remote, local) {
  const r = portableWindow(remote, null);
  const l = portableWindow(local, null);
  if (!r || !l) {
    return r ?? l;
  }
  const current = tab => tab.entries[tab.index - 1]?.url;
  const have = new Set(r.tabs.map(current));
  const tabs = [...r.tabs, ...l.tabs.filter(tab => !have.has(current(tab)))].slice(0, MAX_TABS);
  const groups = [...r.groups, ...l.groups.filter(group => !r.groups.some(other => other.id === group.id))];
  return { tabs, selected: r.selected, groups };
}

function cleanWorkspace(key, raw, base) {
  const name = trimName(raw?.name);
  if (!WS_ID.test(raw?.id ?? "") || !name) {
    return null;
  }
  return {
    kind: "workspace",
    key,
    ws: raw.id,
    name,
    color: HEX.test(raw.color ?? "") ? raw.color.toLowerCase() : "#7964bc",
    created: Number.isSafeInteger(raw.created) ? raw.created : 0,
    window: portableWindow(raw.window, base),
  };
}

// ---------- الـ hash ----------

/** hash الـ record بعد التحقق، أو null لو مش record سليم. الأوقات والمفاتيح برا الـ hash. */
export function hash(clear) {
  switch (clear?.kind) {
    case "profile":
      return sha(stable({ name: trimName(clear.name), files: cleanFiles(clear.files), prefs: cleanPrefs(clear.prefs) }));
    case "photo":
      return typeof clear.data === "string" ? sha(`${clear.file}:${clear.data}`) : null;
    case "workspace": {
      const name = trimName(clear.name);
      if (!name || !HEX.test(clear.color ?? "")) {
        return null;
      }
      return sha(stable({ name, color: clear.color.toLowerCase(), window: tabsShape(portableWindow(clear.window, null)) }));
    }
  }
  return null;
}

// ---------- الـ profiles ----------

/** مفتاح الـ profile في الحساب، ولو مالوش بيتعمله واحد. */
async function ownKey(dir) {
  const path = kivoPath(dir, KEY_FILE);
  const stored = await readJSON(path);
  if (KEY.test(stored?.key ?? "")) {
    return stored.key;
  }
  const key = Services.uuid.generateUUID().toString().replace(/[{}-]/g, "").slice(0, 12);
  await writeJSON(path, { key });
  return key;
}

async function profileCreated(dir) {
  const times = await readJSON(PathUtils.join(dir, "times.json"));
  return Number.isSafeInteger(times?.created) ? times.created : Date.now();
}

async function readInbox(dir) {
  const inbox = await readJSON(kivoPath(dir, INBOX));
  return isObject(inbox) ? inbox : null;
}

/** الـ records بتاعة profile: من ملفاته، ولو فيه inbox لسه مااتاخدش فاللي فيه هو اللي هيبقى. */
async function readProfileItems(profile, items) {
  const { key, dir, current } = profile;
  const inbox = current ? null : await readInbox(dir);
  const created = await profileCreated(dir);

  const files = {};
  for (const file of FILES) {
    const value = inbox?.profile ? inbox.profile.files?.[file] : await readJSON(kivoPath(dir, file));
    const clean = cleanFile(file, value);
    if (clean !== undefined) {
      files[file] = clean;
    }
  }
  const prefs = cleanPrefs(inbox?.profile ? inbox.profile.prefs : current ? livePrefs() : profile.prefs);
  items.set(`p_${key}`, { kind: "profile", key, name: trimName(profile.name), created, files, prefs });

  for (const [slot, file] of Object.entries(PHOTOS)) {
    const waiting = Array.isArray(inbox?.photos) && inbox.photos.includes(file);
    const bytes = await readPhoto(waiting ? kivoPath(dir, INBOX_DIR, file) : kivoPath(dir, file));
    if (bytes && decodePhoto(slot, encodePhoto(bytes))) {
      items.set(`f_${key}_${slot}`, { kind: "photo", key, file, created, data: encodePhoto(bytes) });
    }
  }

  const base = homeBase(current ? Services.prefs.getStringPref(UUIDS_PREF, "") : profile.prefs[UUIDS_PREF]);
  const list = current
    ? await lazy.KivoWorkspaces.snapshot()
    : ((await readJSON(kivoPath(dir, "workspaces.json"))) ?? (await readJSON(kivoPath(dir, "workspaces.json.bak"))))?.workspaces;
  const workspaces = new Map();
  for (const raw of Array.isArray(list) ? list : []) {
    const item = cleanWorkspace(key, raw, base);
    if (item) {
      workspaces.set(item.ws, item);
    }
  }
  const pending = isObject(inbox?.workspaces) ? inbox.workspaces : null;
  for (const [id, raw] of Object.entries(isObject(pending?.upsert) ? pending.upsert : {})) {
    const item = cleanWorkspace(key, { ...raw, id }, null);
    if (item) {
      workspaces.set(id, item);
    }
  }
  for (const id of Array.isArray(pending?.remove) ? pending.remove : []) {
    workspaces.delete(id);
  }
  for (const [id, item] of workspaces) {
    items.set(`w_${key}_${id}`, item);
  }
}

/**
 * الحالة هنا دلوقتي: الـ profiles اللي الـ sync ده مسؤول عنها، وكل record بالـ hash بتاعه.
 * onlyCurrent: الـ profile اللي شغال بس (عشان نعرف بسرعة فيه تغيير ولا لأ).
 */
export async function snapshot({ onlyCurrent = false } = {}) {
  const service = lazy.SelectableProfileService;
  const me = service.currentProfile ?? null;
  const account = Services.prefs.getStringPref(ACCOUNT_PREF, "");
  const others = [];
  if (me) {
    for (const profile of await service.getAllProfiles()) {
      if (profile.id !== me.id && (await IOUtils.exists(profile.path))) {
        others.push({ profile, prefs: await readPrefsFile(profile.path) });
      }
    }
  }
  const main = !account || !others.some(({ profile, prefs }) => profile.id < me.id && prefs[ACCOUNT_PREF] === account);
  const currentKey = main ? MAIN : await ownKey(PathUtils.profileDir);
  const profiles = new Map([
    [currentKey, { key: currentKey, dir: PathUtils.profileDir, current: true, profile: me, name: me?.name || windowsUserName() }],
  ]);
  if (main) {
    for (const { profile, prefs } of others) {
      const key = await ownKey(profile.path);
      if (!profiles.has(key)) {
        profiles.set(key, { key, dir: profile.path, current: false, profile, name: profile.name, prefs });
      }
    }
  }
  const items = new Map();
  for (const profile of profiles.values()) {
    if (onlyCurrent && !profile.current) {
      continue;
    }
    try {
      await readProfileItems(profile, items);
    } catch (e) {
      // profile مش متقري دلوقتي: مالوش records المرة دي، ومفيش حاجة بتتمسح بسببه.
      console.error(`Kivo sync: couldn't read profile ${profile.key}`, e);
      profile.unreadable = true;
    }
  }
  const hashes = new Map();
  for (const [id, item] of items) {
    hashes.set(id, hash(item));
  }
  return { main, currentKey, profiles, items, hashes, inScope: key => main || key === currentKey };
}

// ---------- الـ state ----------

export async function readState() {
  const state = await readJSON(kivoPath(PathUtils.profileDir, STATE_FILE));
  return {
    version: 1,
    items: isObject(state?.items) ? state.items : {},
    profiles: Array.isArray(state?.profiles) ? state.profiles.filter(key => typeof key === "string") : [],
  };
}

export async function writeState(state) {
  await writeJSON(kivoPath(PathUtils.profileDir, STATE_FILE), state);
}

/** الـ records اللي اتغيرت هنا من آخر sync، والـ workspaces اللي اتمسحت (ليها tombstone). */
export function changes(snap, state) {
  const changed = [];
  for (const [id, value] of snap.hashes) {
    if (value !== null && state.items[id]?.hash !== value) {
      changed.push(id);
    }
  }
  for (const id of Object.keys(state.items)) {
    const parsed = parseId(id);
    const profile = parsed && snap.profiles.get(parsed.key);
    if (parsed?.kind === "w" && profile && !profile.unreadable && !snap.items.has(id)) {
      changed.push(id);
    }
  }
  return changed;
}

// ---------- الكتابة ----------

let applying = 0;

async function applyProfileLive(clear) {
  const dir = PathUtils.profileDir;
  const files = cleanFiles(clear.files);
  for (const file of FILES) {
    if (file === MERGED) {
      if (file in files) {
        await writeJSON(kivoPath(dir, file), mergePlay(await readJSON(kivoPath(dir, file)), files[file]));
      }
    } else if (file in files) {
      await writeJSON(kivoPath(dir, file), files[file]);
    } else {
      await IOUtils.remove(kivoPath(dir, file), { ignoreAbsent: true });
    }
  }
  setPrefs(cleanPrefs(clear.prefs));
  const name = clear.name === undefined ? "" : trimName(clear.name);
  const me = lazy.SelectableProfileService.currentProfile;
  if (name && me && me.name !== name) {
    await me.setNameAsync(name);
  }
  Services.obs.notifyObservers(null, "kivo-profile-changed");
  Services.obs.notifyObservers(null, "kivo-pages-refresh");
}

async function applyWorkspaceLive(clear) {
  const base = homeBase(Services.prefs.getStringPref(UUIDS_PREF, ""));
  const portable = portableWindow(clear.window, null);
  const wanted = portable ? stable(tabsShape(portable)) : null;
  await lazy.KivoWorkspaces.applyRemote(
    {
      id: clear.ws,
      name: clear.name,
      color: clear.color,
      created: clear.created,
      window: portable && sessionWindow(portable, base, clear.ws),
    },
    live => wanted !== null && stable(tabsShape(portableWindow(live, base))) === wanted
  );
}

async function createProfile(key, clear) {
  const profile = await lazy.SelectableProfileService.createNewProfile(false);
  const name = trimName(clear?.name) || "Profile";
  await profile.setNameAsync(name);
  await writeJSON(kivoPath(profile.path, KEY_FILE), { key });
  return { key, dir: profile.path, current: false, profile, name };
}

/**
 * الـ records اللي نازلة. اللي للـ profile ده بيتكتب على طول، واللي لـ profile تاني في الـ inbox بتاعه. profile مش
 * موجود بيتعمل، إلا لو كان هنا واتمسح (deleted). merges: id -> الـ record المحلي، للـ workspaces اللي اتغيرت في
 * الجهازين. بيرجع الـ ids اللي مااتكتبتش (بتتجرب تاني الـ sync الجاي).
 */
export async function apply(records, snap, { deleted = new Set(), merges = new Map(), newer = () => true } = {}) {
  const order = { p: 0, f: 1, w: 2 };
  const list = records
    .map(record => ({ record, id: parseId(record.id) }))
    .filter(({ id }) => id)
    .sort((a, b) => order[a.id.kind] - order[b.id.kind] || (a.id.key === MAIN) - (b.id.key === MAIN));
  const failed = [];
  const inboxes = new Map();
  applying++;
  try {
    for (const { record, id } of list) {
      try {
        let target = snap.profiles.get(id.key);
        if (!target) {
          if (id.kind !== "p" || record.deleted || deleted.has(id.key) || !snap.main) {
            if (!record.deleted && !deleted.has(id.key) && snap.main) {
              failed.push(record.id);
            }
            continue;
          }
          target = await createProfile(id.key, record.cleartext);
          snap.profiles.set(id.key, target);
        }
        let clear = record.cleartext;
        if (id.kind === "w" && !record.deleted && merges.has(record.id)) {
          const local = merges.get(record.id);
          const remoteFirst = newer(record.id);
          clear = {
            ...clear,
            name: remoteFirst ? clear.name : local.name,
            color: remoteFirst ? clear.color : local.color,
            window: mergeWindows(clear.window, local.window),
          };
        }
        if (target.current) {
          await applyLive(id, record, clear);
        } else {
          await applyToInbox(id, record, clear, target, inboxes);
        }
      } catch (e) {
        console.error(`Kivo sync: couldn't apply ${record.id}`, e);
        failed.push(record.id);
      }
    }
    for (const [dir, inbox] of inboxes) {
      await writeJSON(kivoPath(dir, INBOX), inbox);
    }
  } finally {
    applying--;
  }
  return failed;
}

async function applyLive(id, record, clear) {
  if (id.kind === "p") {
    await applyProfileLive(clear);
  } else if (id.kind === "f") {
    const bytes = decodePhoto(id.sub, clear.data);
    if (!bytes) {
      throw new Error("Not a Kivo photo");
    }
    await IOUtils.makeDirectory(kivoPath(PathUtils.profileDir), { ignoreExisting: true });
    await IOUtils.write(kivoPath(PathUtils.profileDir, PHOTOS[id.sub]), bytes, {
      tmpPath: kivoPath(PathUtils.profileDir, `${PHOTOS[id.sub]}.tmp`),
    });
    Services.obs.notifyObservers(null, "kivo-profile-changed");
    Services.obs.notifyObservers(null, "kivo-pages-refresh");
  } else if (record.deleted) {
    await lazy.KivoWorkspaces.removeRemote(id.sub);
  } else {
    await applyWorkspaceLive({ ...clear, ws: id.sub });
  }
}

async function applyToInbox(id, record, clear, target, inboxes) {
  const { dir } = target;
  if (!inboxes.has(dir)) {
    inboxes.set(dir, (await readInbox(dir)) ?? { version: 1 });
  }
  const inbox = inboxes.get(dir);
  if (id.kind === "p") {
    inbox.profile = { files: cleanFiles(clear.files), prefs: cleanPrefs(clear.prefs) };
    const name = trimName(clear.name);
    if (name && target.profile && target.profile.name !== name) {
      await target.profile.setNameAsync(name);
      target.name = name;
    }
  } else if (id.kind === "f") {
    const bytes = decodePhoto(id.sub, clear.data);
    if (!bytes) {
      throw new Error("Not a Kivo photo");
    }
    const file = PHOTOS[id.sub];
    await IOUtils.makeDirectory(kivoPath(dir, INBOX_DIR), { ignoreExisting: true });
    await IOUtils.write(kivoPath(dir, INBOX_DIR, file), bytes);
    inbox.photos = [...new Set([...(Array.isArray(inbox.photos) ? inbox.photos : []), file])];
  } else {
    const pending = isObject(inbox.workspaces) ? inbox.workspaces : {};
    const upsert = isObject(pending.upsert) ? pending.upsert : {};
    let remove = Array.isArray(pending.remove) ? pending.remove.filter(other => other !== id.sub) : [];
    if (record.deleted) {
      delete upsert[id.sub];
      remove.push(id.sub);
    } else {
      upsert[id.sub] = {
        name: clear.name,
        color: clear.color,
        created: clear.created,
        window: portableWindow(clear.window, null),
      };
    }
    inbox.workspaces = { upsert, remove };
  }
}

// ---------- الـ inbox بتاع الـ profile ده ----------

let consuming = null;

async function applyInbox(inbox) {
  const dir = PathUtils.profileDir;
  if (isObject(inbox.profile)) {
    await applyProfileLive({ files: inbox.profile.files, prefs: inbox.profile.prefs });
  }
  let photos = false;
  for (const file of Array.isArray(inbox.photos) ? inbox.photos : []) {
    const slot = Object.keys(PHOTOS).find(name => PHOTOS[name] === file);
    const from = kivoPath(dir, INBOX_DIR, file);
    const bytes = slot && (await readPhoto(from));
    if (bytes && decodePhoto(slot, encodePhoto(bytes))) {
      await IOUtils.move(from, kivoPath(dir, file));
      photos = true;
    }
  }
  if (photos) {
    Services.obs.notifyObservers(null, "kivo-profile-changed");
    Services.obs.notifyObservers(null, "kivo-pages-refresh");
  }
  const pending = isObject(inbox.workspaces) ? inbox.workspaces : {};
  for (const [id, raw] of Object.entries(isObject(pending.upsert) ? pending.upsert : {})) {
    if (WS_ID.test(id)) {
      await applyWorkspaceLive({ ...raw, ws: id }).catch(console.error);
    }
  }
  for (const id of Array.isArray(pending.remove) ? pending.remove : []) {
    if (WS_ID.test(id)) {
      await lazy.KivoWorkspaces.removeRemote(id).catch(console.error);
    }
  }
}

/** اللي الـ profile الرئيسي سابه للـ profile ده. بيتنقل .applying الأول، فلو Kivo وقع في النص بيكمل المرة الجاية. */
function consumeInbox() {
  consuming ??= (async () => {
    const dir = PathUtils.profileDir;
    const waiting = kivoPath(dir, INBOX);
    const applyingPath = kivoPath(dir, INBOX_APPLYING);
    applying++;
    try {
      for (;;) {
        if (!(await IOUtils.exists(applyingPath))) {
          if (!(await IOUtils.exists(waiting))) {
            break;
          }
          await IOUtils.move(waiting, applyingPath);
        }
        const inbox = await readJSON(applyingPath);
        if (isObject(inbox)) {
          await applyInbox(inbox);
        }
        await IOUtils.remove(applyingPath);
      }
      await IOUtils.remove(kivoPath(dir, INBOX_DIR), { recursive: true, ignoreAbsent: true });
    } finally {
      applying--;
      consuming = null;
    }
  })();
  return consuming;
}

// ---------- امتى الـ sync ----------

function configured() {
  return !!Services.prefs.getStringPref(ACCOUNT_PREF, "") && Services.prefs.getBoolPref(ENGINE_PREF, false);
}

/**
 * الـ engine ده مالوش اختيار في "Choose what to sync"، فهو شغال طول ما Sync شغال. Firefox بيقفل أي engine مش في
 * meta/global بتاع الحساب على إنه اتقفل من جهاز تاني (_updateEnabledFromMeta)، وده حال كل حساب قبل الـ engine ده:
 * أول sync كان بيكتب engine.kivo=false ومابيرجعش تاني. فهنا (وقبل كل sync) بيرجع، ومتعلّم إنه اتفتح على الجهاز ده،
 * زي ما الإعدادات بتعمل لما تفتح engine، فـ Firefox بيضيفه للحساب بدل ما يقفله.
 */
function keepEngineOn() {
  if (Services.prefs.prefHasUserValue(ENGINE_PREF)) {
    Services.prefs.clearUserPref(ENGINE_PREF);
  }
  Services.prefs.setBoolPref(`services.sync.engineStatusChanged.${ENGINE}`, true);
}

/** فيه حاجة في الـ profile ده لسه ماطلعتش؟ */
async function hasLocalChanges() {
  const [snap, state] = await Promise.all([snapshot({ onlyCurrent: true }), readState()]);
  return changes(snap, state).some(id => parseId(id)?.key === snap.currentKey);
}

async function syncNow(why) {
  const service = lazy.Weave.Service;
  await service.promiseInitialized;
  if (service.locked || !service.engineManager.get(ENGINE)?.enabled) {
    return false;
  }
  await service.sync({ engines: [ENGINE], why });
  return true;
}

async function syncIfChanged(why) {
  if (configured() && (await hasLocalChanges())) {
    await syncNow(why);
  }
}

let soonTask = null;

function onLocalChange() {
  if (!applying && configured()) {
    soonTask.arm();
  }
}

/**
 * قبل ما Kivo يقفل: آخر تابات ترفع، عشان الجهاز التاني (أو Windows والماك على نفس الجهاز) يلاقيها. Firefox Sync
 * بيوقف أول ما quit-application يبدأ، فده بيستنى هنا (quit-application-granted) لحد 6 ثواني.
 */
function syncBeforeQuit() {
  if (!configured()) {
    return;
  }
  soonTask.disarm();
  let done = false;
  const deadline = Date.now() + QUIT_WAIT;
  const wake = lazy.setTimeout(() => {}, QUIT_WAIT + 100);
  syncIfChanged("kivo-quit")
    .catch(console.error)
    .finally(() => {
      done = true;
    });
  Services.tm.spinEventLoopUntil("Kivo: sync before quitting", () => done || Date.now() > deadline);
  lazy.clearTimeout(wake);
}

export const KivoSyncData = {
  /** category browser-before-ui-startup. */
  init() {
    // الـ engine شغال لوحده مع Sync، زي أي حاجة في Firefox مالهاش اختيار في "Choose what to sync".
    Services.prefs.getDefaultBranch("").setBoolPref(ENGINE_PREF, true);
    keepEngineOn();
    // weave:service:sync:start بييجي قبل ما الـ sync يقرا meta/global ويقرر مين شغال.
    Services.obs.addObserver(keepEngineOn, "weave:service:sync:start");
    consumeInbox().catch(console.error);
    lazy.setInterval(() => {
      IOUtils.exists(kivoPath(PathUtils.profileDir, INBOX))
        .then(found => found && consumeInbox())
        .catch(console.error);
    }, INBOX_EVERY);

    soonTask = new lazy.DeferredTask(() => syncIfChanged("kivo-change").catch(console.error), SOON);
    for (const topic of ["kivo-workspaces-changed", "kivo-workspaces-saved", "kivo-profile-changed"]) {
      Services.obs.addObserver(onLocalChange, topic);
    }
    for (const pref of WATCHED_PREFS) {
      Services.prefs.addObserver(pref, onLocalChange);
    }
    const restored = () => {
      Services.obs.removeObserver(restored, "sessionstore-windows-restored");
      // اللي اتغير على الجهاز التاني ينزل بدري، قبل ما الولد يبدأ يغيّر هنا.
      lazy.setTimeout(() => {
        if (configured()) {
          syncNow("kivo-startup").catch(console.error);
        }
      }, 5000);
    };
    Services.obs.addObserver(restored, "sessionstore-windows-restored");
    Services.obs.addObserver(syncBeforeQuit, "quit-application-granted");
  },

  /** للاختبارات: inbox الـ profile ده دلوقتي. */
  consumeInbox,
  syncNow,
};
