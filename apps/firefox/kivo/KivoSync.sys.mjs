// الـ engine بتاع Kivo جوه Firefox Sync (patch على service.sys.mjs بيسجله): collection اسمها "kivo" في حساب Mozilla،
// متشفرة زي باقي Sync. البيانات نفسها وإزاي بتتقري وتتكتب في KivoSyncData.sys.mjs.
//
// Firefox بيعرف اللي اتغير من الـ tracker، وده بيعرفه بالمقارنة: الـ hash بتاع كل record دلوقتي مع آخر hash اترفع أو
// نزل (sync-state.json). فمفيش تغيير بيضيع لو Kivo كان مقفول أو الـ profile اتغير من نسخة تانية.
// اللي اتغير في الجهازين من آخر sync:
// - workspace: تابات الجهاز التاني وبعدها التابات اللي هنا بس، والاسم واللون من الأحدث.
// - profile أو صورة: الأحدث. وأول مرة خالص (مفيش sync قبل كده للـ record ده) الـ profile الأقدم هو اللي بيكسب، عشان
//   Kivo جديد على جهاز تاني ياخد شكل الـ profile القديم مش العكس.

import { CryptoWrapper } from "resource://services-sync/record.sys.mjs";
import { Store, SyncEngine, Tracker } from "resource://services-sync/engines.sys.mjs";
import {
  ENGINE,
  apply,
  changes,
  hash,
  parseId,
  readState,
  snapshot,
  writeState,
} from "moz-src:///browser/components/kivo/KivoSyncData.sys.mjs";

export function KivoRecord(collection, id) {
  CryptoWrapper.call(this, collection, id);
}

KivoRecord.prototype = {
  _logName: "Sync.Record.Kivo",
};
Object.setPrototypeOf(KivoRecord.prototype, CryptoWrapper.prototype);

function KivoStore(name, engine) {
  Store.call(this, name, engine);
}

KivoStore.prototype = {
  async getAllIDs() {
    const snap = await this.engine.local();
    return Object.fromEntries([...snap.items.keys()].map(id => [id, true]));
  },

  async itemExists(id) {
    return (await this.engine.local()).items.has(id);
  },

  async createRecord(id, collection) {
    const record = new KivoRecord(collection, id);
    const item = (await this.engine.local()).items.get(id);
    if (item) {
      record.cleartext = { ...item, id, changed: this.engine.changedAt(id) };
    } else {
      record.deleted = true;
    }
    return record;
  },

  async applyIncomingBatch(records) {
    return this.engine.applyBatch(records);
  },

  async changeItemID() {},

  // "Wipe" و "reset" في Sync مابيمسحوش بيانات الولد: Kivo بيرفعها تاني.
  async wipe() {},
};
Object.setPrototypeOf(KivoStore.prototype, Store.prototype);

/** التغييرات بتتعرف بالـ hash (فوق)، فالـ tracker مابيخزنش ids. KivoSyncData بيعمل sync قريب بعد أي تغيير. */
function KivoTracker(name, engine) {
  Tracker.call(this, name, engine);
}

KivoTracker.prototype = {
  async getChangedIDs() {
    return {};
  },
  async addChangedID() {},
  async removeChangedID() {},
};
Object.setPrototypeOf(KivoTracker.prototype, Tracker.prototype);

export function KivoEngine(service) {
  SyncEngine.call(this, "Kivo", service);
}

KivoEngine.prototype = {
  _storeObj: KivoStore,
  _trackerObj: KivoTracker,
  _recordObj: KivoRecord,
  version: 1,
  syncPriority: 15,

  _snapshot: null,
  _state: null,
  // workspace اتغيرت في الجهازين -> النسخة اللي هنا، عشان تتدمج.
  _merges: null,

  /** حالة Kivo هنا، مرة لكل sync (وتاني بعد ما اللي نازل يتكتب). */
  async local() {
    this._snapshot ??= await snapshot();
    return this._snapshot;
  },

  async state() {
    this._state ??= await readState();
    return this._state;
  },

  changedAt(id) {
    return this._state?.items[id]?.pending?.at ?? Date.now();
  },

  async _syncStartup() {
    this._snapshot = null;
    this._state = null;
    this._merges = new Map();
    await this.state();
    await SyncEngine.prototype._syncStartup.call(this);
  },

  /** الـ records اللي اتغيرت، ووقت أول مرة شفنا التغيير ده (عشان "الأحدث يكسب"). */
  async _changes(all) {
    const snap = await this.local();
    const state = await this.state();
    const ids = all ? [...snap.items.keys()] : changes(snap, state);
    const now = Date.now();
    const result = {};
    for (const id of ids) {
      const value = snap.hashes.get(id) ?? null;
      const entry = state.items[id] ?? {};
      if (entry.hash !== value && entry.pending?.hash !== value) {
        state.items[id] = { ...entry, pending: { hash: value, at: now } };
      }
      result[id] = now / 1000;
    }
    const keys = new Set(state.profiles);
    for (const key of snap.profiles.keys()) {
      keys.add(key);
    }
    state.profiles = [...keys];
    return result;
  },

  async pullAllChanges() {
    return this._changes(true);
  },

  async pullNewChanges() {
    return this._changes(false);
  },

  async getChangedIDs() {
    return this._changes(false);
  },

  async trackRemainingChanges() {},

  async _reconcile(item) {
    const parsed = parseId(item.id);
    const snap = await this.local();
    const state = await this.state();
    if (!parsed || !snap.inScope(parsed.key)) {
      return false;
    }
    const id = item.id;
    const local = snap.items.get(id) ?? null;
    const localHash = snap.hashes.get(id) ?? null;
    const base = state.items[id]?.hash ?? null;
    const localChanged = local !== null && localHash !== base;

    if (item.deleted) {
      // بس الـ workspaces بتتمسح. profile أو صورة اتمسحوا من جهاز تاني بيفضلوا هنا.
      if (parsed.kind !== "w" || !local) {
        delete state.items[id];
        return false;
      }
      if (localChanged) {
        return false;
      }
      this._modified.delete(id);
      return true;
    }

    const remoteHash = hash(item.cleartext);
    if (remoteHash === null) {
      this._log.warn(`Ignoring a Kivo record that isn't valid: ${id}`);
      return false;
    }
    if (remoteHash === localHash) {
      state.items[id] = { hash: localHash };
      this._modified.delete(id);
      return false;
    }
    if (!localChanged) {
      this._modified.delete(id);
      return true;
    }
    if (parsed.kind === "w") {
      // بيتدمجوا (KivoSyncData.apply)، والنتيجة بتترفع.
      this._merges.set(id, local);
      return true;
    }
    const remoteWins =
      base === null
        ? (item.cleartext.created ?? Infinity) < (local.created ?? Infinity)
        : (item.cleartext.changed ?? 0) > this.changedAt(id);
    if (remoteWins) {
      this._modified.delete(id);
    }
    return remoteWins;
  },

  async applyBatch(records) {
    if (!records.length) {
      return [];
    }
    const snap = await this.local();
    const state = await this.state();
    const deleted = new Set(state.profiles.filter(key => !snap.profiles.has(key)));
    const failed = await apply(records, snap, {
      deleted,
      merges: this._merges,
      newer: id => (records.find(record => record.id === id)?.cleartext.changed ?? 0) > this.changedAt(id),
    });
    // الحالة بعد الكتابة هي اللي هتترفع (الـ workspaces المدموجة) وهي اللي بتتقارن الـ sync الجاي.
    this._snapshot = null;
    const after = await this.local();
    for (const record of records) {
      const id = record.id;
      if (failed.includes(id) || !parseId(id)) {
        continue;
      }
      if (this._merges.has(id)) {
        state.items[id] = { hash: hash(record.cleartext) };
      } else if (after.items.has(id)) {
        state.items[id] = { hash: after.hashes.get(id) };
      } else {
        delete state.items[id];
      }
    }
    for (const key of after.profiles.keys()) {
      if (!state.profiles.includes(key)) {
        state.profiles.push(key);
      }
    }
    await writeState(state);
    return failed;
  },

  async _onRecordsWritten(succeeded) {
    const snap = await this.local();
    const state = await this.state();
    for (const id of succeeded) {
      if (snap.items.has(id)) {
        state.items[id] = { hash: snap.hashes.get(id) };
      } else {
        delete state.items[id];
      }
    }
    await writeState(state);
  },

  async _syncFinish() {
    await SyncEngine.prototype._syncFinish.call(this);
    await writeState(await this.state());
  },

  async _syncCleanup() {
    try {
      await SyncEngine.prototype._syncCleanup.call(this);
    } finally {
      this._snapshot = null;
      this._merges = null;
    }
  },

  async _resetClient() {
    await SyncEngine.prototype._resetClient.call(this);
    // الـ sync الجاي بيقارن كل حاجة من الأول (pullAllChanges)، وأي حاجة مختلفة بتترفع.
    const state = await readState();
    await writeState({ ...state, items: {} });
    this._state = null;
  },
};
Object.setPrototypeOf(KivoEngine.prototype, SyncEngine.prototype);
