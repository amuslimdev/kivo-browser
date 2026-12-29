// بيانات الـ widgets اللي الأولاد بيلعبوا بيها: ألبوم الاستيكرز (play.*)، وكراسة الرسم (sketch.*)، وسبورة العيلة ولغز
// النهارده (family.*)، وصورة الفضا (space.get). الرسايل بتيجي من KivoData.handle، والعقد في shared/bridge/README.md.
//
// زي KivoData: الصفحة مش موثوقة، فكل حاجة بتتراجع هنا قبل ما تتحفظ، ومفيش غير كلام عادي وأرقام: الرسمة نقط على ورقة
// 1000×700، مش صورة ولا HTML. واللي بعت الرسالة اسمه من الـ profile نفسه، مش من الصفحة.
//
// - الألبوم في <profile>/kivo/play.json، مش في settings بتاعة الـ widget: لو الولد شال الـ widget أو غيّر القالب
//   الاستيكرز بتفضل. باكو واحد في اليوم، والـ host هو اللي بيختار، وكل باكو استيكرز جديدة (مفيش مكرر).
// - الكراسة في <profile>/kivo/sketchbook.json، آخر 12 رسمة.
// - سبورة العيلة مشتركة بين الـ profiles اللي على الجهاز ده: فولدر kivo/family في الـ profile الرئيسي (أصغر id). كل
//   profile برنامج شغال لوحده، فكل رسالة وكل قلب وكل حل ملف لوحده، ومفيش اتنين بيكتبوا في نفس الملف.
// - صورة الفضا من أرشيف صور NASA، بعنوان معروف و id متراجع ومن غير cookies، وبتتحفظ في kivo/space فاليوم كله من غير نت.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  SelectableProfileService: "resource:///modules/profiles/SelectableProfileService.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

const isObject = value => typeof value === "object" && value !== null && !Array.isArray(value);
const isInt = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

function kivoPath(...parts) {
  return PathUtils.join(PathUtils.profileDir, "kivo", ...parts);
}

async function readJson(path) {
  try {
    return await IOUtils.readJSON(path);
  } catch {
    return undefined;
  }
}

async function writeJson(path, value) {
  await IOUtils.makeDirectory(PathUtils.parent(path), { ignoreExisting: true });
  await IOUtils.writeJSON(path, value, { tmpPath: `${path}.tmp` });
}

/** اليوم بتوقيت الجهاز: 20261227. */
export function dayNumber(date = new Date()) {
  return date.getFullYear() * 10_000 + (date.getMonth() + 1) * 100 + date.getDate();
}

// تابين مفتوحين في نفس الـ profile: القراية والكتابة ورا بعض، عشان مايتفتحش باكوين في نفس اللحظة.
let queue = Promise.resolve();

function inOrder(work) {
  const result = queue.then(work);
  queue = result.catch(() => {});
  return result;
}

// ---------- ألبوم الاستيكرز ----------

/** 4 صفحات، كل صفحة 12 (web/ui/src/widgets/album.ts). */
export const STICKERS = 48;
export const PAGE_SIZE = 12;
export const PACK_SIZE = 2;
const PLAY_FILE = "play.json";

const stickerList = (value, max) =>
  Array.isArray(value) ? [...new Set(value.filter(id => isInt(id, 0, STICKERS - 1)))].slice(0, max) : [];

/** الألبوم بعد المراجعة: اللي عنده، وآخر باكو، ويوم آخر باكو. */
export function cleanAlbum(raw) {
  const album = isObject(raw) ? raw : {};
  const have = stickerList(album.have, STICKERS).sort((a, b) => a - b);
  return {
    have,
    last: stickerList(album.last, PACK_SIZE).filter(id => have.includes(id)),
    day: isInt(album.day, 20_000_101, 99_991_231) ? album.day : 0,
  };
}

/** نفس الـ profile على جهازين (KivoSyncData): اللي في أي واحد فيهم بيفضل. */
export function mergePlay(local, remote) {
  const a = cleanAlbum(local?.album);
  const b = cleanAlbum(remote?.album);
  const newer = b.day > a.day ? b : a;
  return { version: 1, album: cleanAlbum({ have: [...a.have, ...b.have], last: newer.last, day: newer.day }) };
}

export function cleanPlay(raw) {
  return isObject(raw) ? { version: 1, album: cleanAlbum(raw.album) } : undefined;
}

/** باكو جديد: واحد من أول صفحة لسه ناقصة (عشان الصفحة تكمل وتبقى دهبي)، والباقي من أي حتة. مفيش مكرر. */
export function choosePack(have, random = Math.random) {
  const missing = Array.from({ length: STICKERS }, (_, id) => id).filter(id => !have.includes(id));
  const pack = [];
  while (pack.length < PACK_SIZE && missing.length) {
    const page = Math.floor(missing[0] / PAGE_SIZE);
    const from = pack.length ? missing : missing.filter(id => Math.floor(id / PAGE_SIZE) === page);
    const id = from[Math.floor(random() * from.length)];
    pack.push(id);
    missing.splice(missing.indexOf(id), 1);
  }
  return pack;
}

const albumReply = (album, today) => ({ ...album, ready: album.day !== today && album.have.length < STICKERS });

async function readAlbum() {
  return cleanAlbum((await readJson(kivoPath(PLAY_FILE)))?.album);
}

async function openPack() {
  const album = await readAlbum();
  const today = dayNumber();
  if (!albumReply(album, today).ready) {
    throw new Error(album.have.length < STICKERS ? "Today's pack is already open" : "The album is complete");
  }
  const pack = choosePack(album.have);
  const next = cleanAlbum({ have: [...album.have, ...pack], last: pack, day: today });
  await writeJson(kivoPath(PLAY_FILE), { version: 1, album: next });
  return { album: albumReply(next, today), pack };
}

// ---------- الرسم ----------

export const PAPER = [1000, 700];
const MAX_STROKES = 400;
const MAX_NUMBERS = 24_000;
const MAX_PAGES = 12;
const SKETCH_FILE = "sketchbook.json";
const ID = /^[a-z0-9]{8,24}$/;

/** الرسمة: خطوط، كل خط لون (0 الأستيكة) وتخانة ونقط [x, y, x, y...] على الورقة. أي حاجة تانية null. */
export function cleanStrokes(raw) {
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_STROKES) {
    return null;
  }
  let numbers = 0;
  const strokes = [];
  for (const stroke of raw) {
    if (!isObject(stroke) || !isInt(stroke.c, 0, 11) || !isInt(stroke.w, 1, 4) || !Array.isArray(stroke.p)) {
      return null;
    }
    numbers += stroke.p.length;
    if (!stroke.p.length || stroke.p.length % 2 || numbers > MAX_NUMBERS || !stroke.p.every((n, i) => isInt(n, 0, PAPER[i % 2]))) {
      return null;
    }
    strokes.push({ c: stroke.c, w: stroke.w, p: [...stroke.p] });
  }
  return strokes;
}

const newId = () => Services.uuid.generateUUID().toString().replace(/[{}-]/g, "").slice(0, 16);

async function readPages() {
  const raw = await readJson(kivoPath(SKETCH_FILE));
  const pages = [];
  for (const page of Array.isArray(raw?.pages) ? raw.pages : []) {
    const strokes = cleanStrokes(page?.strokes);
    if (strokes && ID.test(page.id ?? "") && Number.isSafeInteger(page.at)) {
      pages.push({ id: page.id, at: page.at, strokes });
    }
  }
  return pages.slice(0, MAX_PAGES);
}

async function savePage(payload) {
  const strokes = cleanStrokes(payload.strokes);
  if (!strokes) {
    throw new Error("Not a Kivo drawing");
  }
  const pages = await readPages();
  const id = ID.test(payload.id ?? "") && pages.some(page => page.id === payload.id) ? payload.id : newId();
  const next = [{ id, at: Date.now(), strokes }, ...pages.filter(page => page.id !== id)].slice(0, MAX_PAGES);
  await writeJson(kivoPath(SKETCH_FILE), { version: 1, pages: next });
  return { id, pages: next };
}

async function deletePage(id) {
  const next = (await readPages()).filter(page => page.id !== id);
  await writeJson(kivoPath(SKETCH_FILE), { version: 1, pages: next });
  return { pages: next };
}

// ---------- سبورة العيلة ----------

const MAX_POSTS = 60;
const SHOWN_POSTS = 30;
const MAX_TEXT = 200;
const POST_FILE = /^p-([a-z0-9]{8,24})\.json$/;
const HEART_FILE = /^h-([a-z0-9]{8,24})-(main|\d{1,6})\.json$/;
const SOLVE_FILE = /^s-(\d{8})-(main|\d{1,6})\.json$/;
const HEX = /^#[0-9a-f]{6}$/i;

const trim = (value, max) => [...String(value ?? "").replace(/[\u0000-\u0009\u000b-\u001f\u007f\u2028\u2029]/g, " ").trim()].slice(0, max).join("");

/**
 * مين أنا، وفولدر العيلة فين. الـ profile الرئيسي مفتاحه "main" دايمًا: لو الجهاز كان profile واحد وبعدين اتعمل تاني،
 * رسايله القديمة بتفضل بتاعته.
 */
async function family() {
  const service = lazy.SelectableProfileService;
  const me = service.currentProfile ?? null;
  const all = me ? await service.getAllProfiles() : [];
  const main = all.reduce((first, profile) => (!first || profile.id < first.id ? profile : first), null);
  const isMain = !me || !main || me.id === main.id;
  return {
    key: isMain ? "main" : String(me.id),
    isMain,
    members: Math.max(1, all.length),
    dir: PathUtils.join(isMain ? PathUtils.profileDir : main.path, "kivo", "family"),
  };
}

/** بطاقة اللي كتب: من الـ profile نفسه (KivoData.readProfile). */
function signature(profile, key) {
  return {
    key,
    name: trim(profile.name, 40) || "Someone",
    color: HEX.test(profile.color ?? "") ? profile.color : "#7964bc",
    emoji: profile.avatar?.kind === "emoji" ? trim(profile.avatar.emoji, 8) : "",
  };
}

function cleanSignature(raw) {
  return isObject(raw) && /^(main|\d{1,6})$/.test(raw.key ?? "")
    ? { key: raw.key, name: trim(raw.name, 40) || "Someone", color: HEX.test(raw.color ?? "") ? raw.color : "#7964bc", emoji: trim(raw.emoji, 8) }
    : null;
}

/** الرسالة بعد المراجعة: كلام، أو رسمة، أو الاتنين. */
export function cleanPost(raw) {
  if (!isObject(raw)) {
    return null;
  }
  const text = trim(raw.text, MAX_TEXT);
  const strokes = raw.strokes == null ? null : cleanStrokes(raw.strokes);
  if ((!text && !strokes) || (raw.strokes != null && !strokes)) {
    return null;
  }
  return { text, strokes, paper: isInt(raw.paper, 0, 4) ? raw.paper : 0 };
}

async function familyFiles(dir) {
  try {
    return (await IOUtils.getChildren(dir)).map(path => ({ path, name: PathUtils.filename(path) }));
  } catch {
    return [];
  }
}

async function familyList() {
  const { key, isMain, members, dir } = await family();
  const files = await familyFiles(dir);
  const posts = [];
  for (const { path, name } of files) {
    const id = POST_FILE.exec(name)?.[1];
    if (!id) {
      continue;
    }
    const raw = await readJson(path);
    const post = cleanPost(raw);
    const from = cleanSignature(raw?.from);
    if (post && from && Number.isSafeInteger(raw.at)) {
      posts.push({ id, at: raw.at, ...post, from });
    }
  }
  posts.sort((a, b) => b.at - a.at);
  const hearts = files.map(({ name }) => HEART_FILE.exec(name)).filter(Boolean);
  return {
    members,
    posts: posts.slice(0, SHOWN_POSTS).map(({ from, ...post }) => ({
      ...post,
      from: { name: from.name, color: from.color, emoji: from.emoji },
      mine: from.key === key,
      canDelete: from.key === key || isMain,
      hearts: hearts.filter(match => match[1] === post.id).length,
      hearted: hearts.some(match => match[1] === post.id && match[2] === key),
    })),
  };
}

async function removePost(dir, id) {
  for (const { path, name } of await familyFiles(dir)) {
    if (POST_FILE.exec(name)?.[1] === id || HEART_FILE.exec(name)?.[1] === id) {
      await IOUtils.remove(path, { ignoreAbsent: true });
    }
  }
}

async function familyPost(payload, profile) {
  const post = cleanPost(payload);
  if (!post) {
    throw new Error("Write something or draw a picture first.");
  }
  const { key, dir } = await family();
  await writeJson(PathUtils.join(dir, `p-${newId()}.json`), { version: 1, at: Date.now(), ...post, from: signature(profile, key) });
  // آخر 60 رسالة، والأقدم بتتشال بقلوبها.
  const all = [];
  for (const { path, name } of await familyFiles(dir)) {
    const id = POST_FILE.exec(name)?.[1];
    if (id) {
      all.push({ id, at: Number((await readJson(path))?.at) || 0 });
    }
  }
  all.sort((a, b) => b.at - a.at);
  for (const { id } of all.slice(MAX_POSTS)) {
    await removePost(dir, id);
  }
  return familyList();
}

async function familyHeart(payload) {
  const { key, dir } = await family();
  if (!ID.test(payload.id ?? "") || !(await IOUtils.exists(PathUtils.join(dir, `p-${payload.id}.json`)))) {
    throw new Error("That message is gone.");
  }
  const heart = PathUtils.join(dir, `h-${payload.id}-${key}.json`);
  if (payload.on === true) {
    await writeJson(heart, { at: Date.now() });
  } else {
    await IOUtils.remove(heart, { ignoreAbsent: true });
  }
  return familyList();
}

async function familyDelete(payload) {
  const { key, isMain, dir } = await family();
  if (ID.test(payload.id ?? "")) {
    const from = cleanSignature((await readJson(PathUtils.join(dir, `p-${payload.id}.json`)))?.from);
    if (from && from.key !== key && !isMain) {
      throw new Error("Only the person who wrote it can take it down.");
    }
    await removePost(dir, payload.id);
  }
  return familyList();
}

/** مين حل لغز النهارده، بالترتيب. */
async function solvesOf(day, { dir, key }) {
  const solves = [];
  for (const { path, name } of await familyFiles(dir)) {
    const match = SOLVE_FILE.exec(name);
    if (!match || Number(match[1]) !== day) {
      continue;
    }
    const raw = await readJson(path);
    const from = cleanSignature(raw?.from);
    if (from && Number.isSafeInteger(raw.at)) {
      solves.push({ at: raw.at, name: from.name, color: from.color, emoji: from.emoji, mine: match[2] === key });
    }
  }
  return { solves: solves.sort((a, b) => a.at - b.at) };
}

async function familySolved(profile) {
  const home = await family();
  const day = dayNumber();
  const file = PathUtils.join(home.dir, `s-${day}-${home.key}.json`);
  // أول مرة بس، عشان وقت الحل مايتغيرش.
  if (!(await IOUtils.exists(file))) {
    await writeJson(file, { at: Date.now(), from: signature(profile, home.key) });
  }
  for (const { path, name } of await familyFiles(home.dir)) {
    const old = SOLVE_FILE.exec(name);
    if (old && Number(old[1]) !== day) {
      await IOUtils.remove(path, { ignoreAbsent: true });
    }
  }
  return solvesOf(day, home);
}

// ---------- صورة الفضا ----------

const SPACE_PREF = "kivo.widgets.spaceUrls";
// المقاس المتوسط، ولو الصورة أصلًا صغيرة فالأصل.
const SPACE_URLS = "https://images-assets.nasa.gov/image/{id}/{id}~medium.jpg https://images-assets.nasa.gov/image/{id}/{id}~orig.jpg";
const SPACE_ID = /^[A-Za-z0-9_-]{3,60}$/;
const MAX_IMAGE = 3_000_000;
const KEPT_IMAGES = 8;

const isJpeg = bytes => bytes.length > 100 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

function jpegUrl(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:image/jpeg;base64,${btoa(binary)}`;
}

async function downloadImage(url) {
  const controller = new AbortController();
  const timer = lazy.setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", signal: controller.signal });
    if (!response.ok || Number(response.headers.get("content-length")) > MAX_IMAGE) {
      throw new Error("No picture");
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > MAX_IMAGE || !isJpeg(bytes)) {
      throw new Error("No picture");
    }
    return bytes;
  } finally {
    lazy.clearTimeout(timer);
  }
}

const loading = new Map();

async function spaceImage(id) {
  const file = kivoPath("space", `${id}.jpg`);
  const saved = await IOUtils.read(file).catch(() => null);
  if (saved && isJpeg(saved)) {
    return { url: jpegUrl(saved) };
  }
  let bytes = null;
  for (const template of Services.prefs.getStringPref(SPACE_PREF, SPACE_URLS).split(/\s+/).filter(Boolean)) {
    bytes ??= await downloadImage(template.replaceAll("{id}", id)).catch(() => null);
  }
  if (!bytes) {
    throw new Error("Couldn't get the picture");
  }
  await IOUtils.makeDirectory(kivoPath("space"), { ignoreExisting: true });
  await IOUtils.write(file, bytes, { tmpPath: `${file}.tmp` });
  const kept = [];
  for (const path of await IOUtils.getChildren(kivoPath("space"))) {
    kept.push({ path, at: (await IOUtils.stat(path)).lastModified });
  }
  kept.sort((a, b) => b.at - a.at);
  for (const { path } of kept.slice(KEPT_IMAGES)) {
    await IOUtils.remove(path, { ignoreAbsent: true });
  }
  return { url: jpegUrl(bytes) };
}

/** كذا تاب بيطلبوا نفس الصورة: تحميلة واحدة. */
function spaceGet(id) {
  if (typeof id !== "string" || !SPACE_ID.test(id)) {
    throw new Error("Invalid picture");
  }
  if (!loading.has(id)) {
    loading.set(id, spaceImage(id).finally(() => loading.delete(id)));
  }
  return loading.get(id);
}

// ---------- الرسايل ----------

/** getProfile: بطاقة الـ profile اللي شغال (KivoData.readProfile). */
export async function handle(type, payload, getProfile) {
  switch (type) {
    case "play.get":
      return { album: albumReply(await readAlbum(), dayNumber()) };
    case "play.openPack":
      return inOrder(openPack);
    case "sketch.list":
      return { pages: await readPages() };
    case "sketch.save":
      return inOrder(() => savePage(payload));
    case "sketch.delete":
      return inOrder(() => deletePage(payload.id));
    case "family.list":
      return familyList();
    case "family.post":
      return familyPost(payload, await getProfile());
    case "family.heart":
      return familyHeart(payload);
    case "family.delete":
      return familyDelete(payload);
    case "family.solves":
      return solvesOf(dayNumber(), await family());
    case "family.solved":
      return familySolved(await getProfile());
    case "space.get":
      return spaceGet(payload.id);
    default:
      throw new Error(`Unknown message ${type}`);
  }
}

/** بالاسم ده بيتحمّل من KivoData (lazy). */
export const KivoPlay = { handle };
