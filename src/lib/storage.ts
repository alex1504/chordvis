import {
  DrillWeakStat,
  SavedProject,
  SongPracticeRecord,
  VisualizerPreset,
} from '../types/visualizer';

const DB_NAME = 'lumiere-midi-studio-db';
const DB_VERSION = 5;
const STORE_NAME = 'projects';
const AUDIO_STORE_NAME = 'project_audio';
const PRESETS_STORE_NAME = 'custom_presets';
const DRILL_STATS_STORE_NAME = 'drill_stats';
const PRACTICE_HISTORY_STORE_NAME = 'practice_history';
const FALLBACK_KEY = 'lumiere_midi_projects_fallback';
const PRESETS_FALLBACK_KEY = 'lumiere_midi_custom_presets_fallback';
const DRILL_STATS_FALLBACK_KEY = 'chordvis_drill_stats_fallback_v1';
const PRACTICE_HISTORY_FALLBACK_KEY = 'chordvis_practice_history_fallback_v1';

interface StoredAudioBlob {
  projectId: string;
  bytes: Uint8Array;
  mimeType?: string;
  name?: string;
  updatedAt: number;
}

let cachedDbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (cachedDbPromise) {
    return cachedDbPromise;
  }
  const promise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(AUDIO_STORE_NAME)) {
        db.createObjectStore(AUDIO_STORE_NAME, { keyPath: 'projectId' });
      }
      if (!db.objectStoreNames.contains(PRESETS_STORE_NAME)) {
        const pStore = db.createObjectStore(PRESETS_STORE_NAME, { keyPath: 'id' });
        pStore.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(DRILL_STATS_STORE_NAME)) {
        const dStore = db.createObjectStore(DRILL_STATS_STORE_NAME, { keyPath: 'key' });
        dStore.createIndex('lastSeenAt', 'lastSeenAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(PRACTICE_HISTORY_STORE_NAME)) {
        const hStore = db.createObjectStore(PRACTICE_HISTORY_STORE_NAME, { keyPath: 'songKey' });
        hStore.createIndex('lastPracticedAt', 'lastPracticedAt', { unique: false });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => {
        if (cachedDbPromise === promise) cachedDbPromise = null;
      };
      db.onversionchange = () => {
        db.close();
        if (cachedDbPromise === promise) cachedDbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      if (cachedDbPromise === promise) cachedDbPromise = null;
      reject(request.error ?? new Error('Failed to open IndexedDB'));
    };
    request.onblocked = () => {
      if (cachedDbPromise === promise) cachedDbPromise = null;
      reject(new Error('IndexedDB open blocked'));
    };
  });
  cachedDbPromise = promise;
  return promise;
}

// Helper for localStorage fallback serialization of Uint8Array
interface SerializedProject extends Omit<SavedProject, 'midiBytes' | 'customAudioBytes'> {
  midiBytesBase64: string;
  customAudioBytesBase64?: string;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function uint8ToBase64Async(bytes: Uint8Array): Promise<string> {
  if (bytes.byteLength < 64 * 1024 || typeof FileReader === 'undefined') {
    return uint8ToBase64(bytes);
  }
  return new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : uint8ToBase64(bytes));
    };
    reader.onerror = () => resolve(uint8ToBase64(bytes));
    const slice = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    reader.readAsDataURL(new Blob([slice], { type: 'application/octet-stream' }));
  });
}

async function base64ToUint8Async(b64: string): Promise<Uint8Array> {
  if (b64.length < 128 * 1024 || typeof fetch === 'undefined') {
    return base64ToUint8(b64);
  }
  try {
    const resp = await fetch(`data:application/octet-stream;base64,${b64}`);
    const buf = await resp.arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return base64ToUint8(b64);
  }
}

function readFallback(): SavedProject[] {
  try {
    const raw = localStorage.getItem(FALLBACK_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as SerializedProject[];
    return list.map(({ midiBytesBase64, customAudioBytesBase64, ...rest }) => {
      const audioBytes = customAudioBytesBase64 ? base64ToUint8(customAudioBytesBase64) : undefined;
      return {
        ...rest,
        midiBytes: base64ToUint8(midiBytesBase64),
        customAudioBytes: audioBytes,
        hasCustomAudio: Boolean(rest.hasCustomAudio || (audioBytes && audioBytes.byteLength > 0)),
      };
    });
  } catch {
    return [];
  }
}

function writeFallback(projects: SavedProject[]): void {
  try {
    const serialized: SerializedProject[] = projects.map(({ midiBytes, customAudioBytes, ...rest }) => ({
      ...rest,
      hasCustomAudio: Boolean(rest.hasCustomAudio || (customAudioBytes && customAudioBytes.byteLength > 0)),
      midiBytesBase64: uint8ToBase64(midiBytes),
      customAudioBytesBase64:
        customAudioBytes && customAudioBytes.byteLength <= 1_500_000
          ? uint8ToBase64(customAudioBytes)
          : undefined,
    }));
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(serialized));
  } catch {
    // Retry without audio bytes if localStorage quota is tight
    try {
      const compact: SerializedProject[] = projects.map(({ midiBytes, customAudioBytes: _drop, ...rest }) => ({
        ...rest,
        midiBytesBase64: uint8ToBase64(midiBytes),
      }));
      localStorage.setItem(FALLBACK_KEY, JSON.stringify(compact));
    } catch {
      // Ignore quota errors in fallback mode
    }
  }
}

export async function getAllProjects(): Promise<SavedProject[]> {
  try {
    const db = await openDatabase();
    return await new Promise<SavedProject[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rawItems = (req.result as SavedProject[]) || [];
        // Keep in-memory list lightweight by stripping legacy inline audio bytes while preserving flag
        const items: SavedProject[] = rawItems.map((item) => {
          const hasAudio = Boolean(
            item.hasCustomAudio || (item.customAudioBytes && item.customAudioBytes.byteLength > 0)
          );
          if (item.customAudioBytes && item.customAudioBytes.byteLength > 0) {
            const { customAudioBytes: _inlineDrop, ...metaOnly } = item;
            return { ...metaOnly, hasCustomAudio: hasAudio };
          }
          return { ...item, hasCustomAudio: hasAudio };
        });
        items.sort((a, b) => b.updatedAt - a.updatedAt);
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return readFallback().sort((a, b) => b.updatedAt - a.updatedAt);
  }
}

export async function loadProjectAudioBytes(projectId: string): Promise<Uint8Array | undefined> {
  try {
    const db = await openDatabase();
    // First check dedicated project_audio blob store
    const blobEntry = await new Promise<StoredAudioBlob | undefined>((resolve, reject) => {
      const tx = db.transaction(AUDIO_STORE_NAME, 'readonly');
      const store = tx.objectStore(AUDIO_STORE_NAME);
      const req = store.get(projectId);
      req.onsuccess = () => resolve(req.result as StoredAudioBlob | undefined);
      req.onerror = () => reject(req.error);
    });
    if (blobEntry?.bytes && blobEntry.bytes.byteLength > 0) {
      return blobEntry.bytes;
    }
    // Backward compatibility: check legacy inline customAudioBytes on project record
    const legacyProj = await new Promise<SavedProject | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(projectId);
      req.onsuccess = () => resolve(req.result as SavedProject | undefined);
      req.onerror = () => reject(req.error);
    });
    if (legacyProj?.customAudioBytes && legacyProj.customAudioBytes.byteLength > 0) {
      return legacyProj.customAudioBytes;
    }
    return undefined;
  } catch {
    return readFallback().find((p) => p.id === projectId)?.customAudioBytes;
  }
}

export async function getProjectById(id: string): Promise<SavedProject | null> {
  try {
    const db = await openDatabase();
    const proj = await new Promise<SavedProject | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(id);
      req.onsuccess = () => resolve((req.result as SavedProject) ?? null);
      req.onerror = () => reject(req.error);
    });
    if (!proj) return null;
    if (!proj.customAudioBytes && proj.hasCustomAudio) {
      const audioBytes = await loadProjectAudioBytes(id);
      if (audioBytes) {
        return { ...proj, customAudioBytes: audioBytes, hasCustomAudio: true };
      }
    }
    return proj;
  } catch {
    return readFallback().find((p) => p.id === id) ?? null;
  }
}

export async function saveProject(
  project: SavedProject,
  options?: { preserveExistingAudio?: boolean }
): Promise<void> {
  const preserveExistingAudio = Boolean(options?.preserveExistingAudio);
  const hasInlineAudio = Boolean(project.customAudioBytes && project.customAudioBytes.byteLength > 0);
  const explicitClearAudio = !preserveExistingAudio && project.hasCustomAudio === false && !hasInlineAudio;
  const effectiveHasAudio = hasInlineAudio || Boolean(project.hasCustomAudio);

  try {
    const db = await openDatabase();
    const { customAudioBytes, ...metaRecord } = project;

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_NAME, AUDIO_STORE_NAME], 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const audioStore = tx.objectStore(AUDIO_STORE_NAME);

      const writeRecord = (finalHasAudio: boolean, existingMeta?: SavedProject) => {
        const storedMeta: SavedProject = {
          ...metaRecord,
          hasCustomAudio: finalHasAudio,
          ...(preserveExistingAudio && finalHasAudio && existingMeta
            ? {
                customAudioName: metaRecord.customAudioName ?? existingMeta.customAudioName,
                customAudioMimeType: metaRecord.customAudioMimeType ?? existingMeta.customAudioMimeType,
                customAudioOffsetSec: metaRecord.customAudioOffsetSec ?? existingMeta.customAudioOffsetSec,
              }
            : {}),
        };
        store.put(storedMeta);
        if (hasInlineAudio && customAudioBytes) {
          const blobRec: StoredAudioBlob = {
            projectId: project.id,
            bytes: customAudioBytes,
            mimeType: project.customAudioMimeType,
            name: project.customAudioName,
            updatedAt: project.updatedAt,
          };
          audioStore.put(blobRec);
        } else if (explicitClearAudio) {
          audioStore.delete(project.id);
        }
      };

      if (preserveExistingAudio && !hasInlineAudio) {
        const existingReq = store.get(project.id);
        existingReq.onsuccess = () => {
          const existing = existingReq.result as SavedProject | undefined;
          writeRecord(Boolean(existing?.hasCustomAudio || effectiveHasAudio), existing);
        };
        existingReq.onerror = () => writeRecord(effectiveHasAudio);
      } else {
        writeRecord(effectiveHasAudio);
      }

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const existingList = readFallback();
    const existing = existingList.find((p) => p.id === project.id);
    const list = existingList.filter((p) => p.id !== project.id);
    const preservedAudio =
      preserveExistingAudio && !hasInlineAudio ? existing?.customAudioBytes : undefined;
    const finalHasAudio = Boolean(
      effectiveHasAudio || (preserveExistingAudio && (existing?.hasCustomAudio || preservedAudio))
    );
    list.unshift({
      ...project,
      hasCustomAudio: finalHasAudio,
      ...(preservedAudio ? { customAudioBytes: preservedAudio } : {}),
    });
    writeFallback(list);
  }
}

export async function deleteProject(id: string): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_NAME, AUDIO_STORE_NAME], 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.objectStore(AUDIO_STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const list = readFallback().filter((p) => p.id !== id);
    writeFallback(list);
  }
}

function readPresetsFallback(): VisualizerPreset[] {
  try {
    const raw = localStorage.getItem(PRESETS_FALLBACK_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as VisualizerPreset[];
  } catch {
    return [];
  }
}

function writePresetsFallback(presets: VisualizerPreset[]): void {
  try {
    localStorage.setItem(PRESETS_FALLBACK_KEY, JSON.stringify(presets));
  } catch {
    // Ignore quota errors
  }
}

export async function getAllCustomPresets(): Promise<VisualizerPreset[]> {
  try {
    const db = await openDatabase();
    return await new Promise<VisualizerPreset[]>((resolve, reject) => {
      const tx = db.transaction(PRESETS_STORE_NAME, 'readonly');
      const store = tx.objectStore(PRESETS_STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as VisualizerPreset[]) || [];
        items.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return readPresetsFallback().sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  }
}

export async function saveCustomPreset(preset: VisualizerPreset): Promise<void> {
  const payload: VisualizerPreset = {
    ...preset,
    isCustom: true,
    updatedAt: preset.updatedAt ?? Date.now(),
    createdAt: preset.createdAt ?? Date.now(),
  };
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PRESETS_STORE_NAME, 'readwrite');
      const store = tx.objectStore(PRESETS_STORE_NAME);
      const req = store.put(payload);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    const list = readPresetsFallback().filter((p) => p.id !== payload.id);
    list.unshift(payload);
    writePresetsFallback(list);
  }
}

export async function deleteCustomPreset(id: string): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PRESETS_STORE_NAME, 'readwrite');
      const store = tx.objectStore(PRESETS_STORE_NAME);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    const list = readPresetsFallback().filter((p) => p.id !== id);
    writePresetsFallback(list);
  }
}

function readDrillStatsFallback(): DrillWeakStat[] {
  try {
    const raw = localStorage.getItem(DRILL_STATS_FALLBACK_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as DrillWeakStat[];
  } catch {
    return [];
  }
}

function writeDrillStatsFallback(stats: DrillWeakStat[]): void {
  try {
    localStorage.setItem(DRILL_STATS_FALLBACK_KEY, JSON.stringify(stats));
  } catch {
    // Ignore quota errors
  }
}

export async function getAllDrillStats(): Promise<DrillWeakStat[]> {
  try {
    const db = await openDatabase();
    return await new Promise<DrillWeakStat[]>((resolve, reject) => {
      const tx = db.transaction(DRILL_STATS_STORE_NAME, 'readonly');
      const store = tx.objectStore(DRILL_STATS_STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as DrillWeakStat[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return readDrillStatsFallback();
  }
}

export interface DrillAttemptUpdate {
  key: string;
  kind: 'note' | 'interval' | 'chord';
  label: string;
  isCorrect: boolean;
  reactionMs?: number;
}

export async function recordDrillAttemptsBatch(
  updates: DrillAttemptUpdate[]
): Promise<DrillWeakStat[]> {
  if (updates.length === 0) return getAllDrillStats();
  const now = Date.now();

  try {
    const db = await openDatabase();
    const existing = await getAllDrillStats();
    const map = new Map<string, DrillWeakStat>(existing.map((s) => [s.key, { ...s }]));

    for (const u of updates) {
      const prev = map.get(u.key);
      const next: DrillWeakStat = prev
        ? {
            ...prev,
            label: u.label,
            attempts: prev.attempts + 1,
            mistakes: prev.mistakes + (u.isCorrect ? 0 : 1),
            totalReactionMs:
              prev.totalReactionMs +
              (u.reactionMs !== undefined && u.reactionMs > 0 ? Math.min(15000, u.reactionMs) : 0),
            lastSeenAt: now,
          }
        : {
            key: u.key,
            kind: u.kind,
            label: u.label,
            attempts: 1,
            mistakes: u.isCorrect ? 0 : 1,
            totalReactionMs:
              u.reactionMs !== undefined && u.reactionMs > 0 ? Math.min(15000, u.reactionMs) : 0,
            lastSeenAt: now,
          };
      map.set(u.key, next);
    }

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(DRILL_STATS_STORE_NAME, 'readwrite');
      const store = tx.objectStore(DRILL_STATS_STORE_NAME);
      map.forEach((val) => {
        store.put(val);
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    return Array.from(map.values());
  } catch {
    const existing = readDrillStatsFallback();
    const map = new Map<string, DrillWeakStat>(existing.map((s) => [s.key, { ...s }]));
    for (const u of updates) {
      const prev = map.get(u.key);
      const next: DrillWeakStat = prev
        ? {
            ...prev,
            label: u.label,
            attempts: prev.attempts + 1,
            mistakes: prev.mistakes + (u.isCorrect ? 0 : 1),
            totalReactionMs:
              prev.totalReactionMs +
              (u.reactionMs !== undefined && u.reactionMs > 0 ? Math.min(15000, u.reactionMs) : 0),
            lastSeenAt: now,
          }
        : {
            key: u.key,
            kind: u.kind,
            label: u.label,
            attempts: 1,
            mistakes: u.isCorrect ? 0 : 1,
            totalReactionMs:
              u.reactionMs !== undefined && u.reactionMs > 0 ? Math.min(15000, u.reactionMs) : 0,
            lastSeenAt: now,
          };
      map.set(u.key, next);
    }
    const list = Array.from(map.values());
    writeDrillStatsFallback(list);
    return list;
  }
}

export async function clearAllDrillStats(): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(DRILL_STATS_STORE_NAME, 'readwrite');
      const store = tx.objectStore(DRILL_STATS_STORE_NAME);
      const req = store.clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Fallback below
  }
  writeDrillStatsFallback([]);
}

function getLocalDateKey(ts = Date.now()): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function readPracticeHistoryFallback(): SongPracticeRecord[] {
  try {
    const raw = localStorage.getItem(PRACTICE_HISTORY_FALLBACK_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as SongPracticeRecord[];
  } catch {
    return [];
  }
}

function writePracticeHistoryFallback(records: SongPracticeRecord[]): void {
  try {
    localStorage.setItem(PRACTICE_HISTORY_FALLBACK_KEY, JSON.stringify(records));
  } catch {
    // ignore quota errors
  }
}

export async function getAllPracticeRecords(): Promise<SongPracticeRecord[]> {
  try {
    const db = await openDatabase();
    return await new Promise<SongPracticeRecord[]>((resolve, reject) => {
      const tx = db.transaction(PRACTICE_HISTORY_STORE_NAME, 'readonly');
      const store = tx.objectStore(PRACTICE_HISTORY_STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const list = ((req.result as SongPracticeRecord[]) || []).sort(
          (a, b) => b.lastPracticedAt - a.lastPracticedAt
        );
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return readPracticeHistoryFallback().sort((a, b) => b.lastPracticedAt - a.lastPracticedAt);
  }
}

export async function savePracticeSessionRecord(session: {
  songKey: string;
  songName: string;
  accuracy: number;
  bestStreak: number;
  durationSec: number;
}): Promise<SongPracticeRecord[]> {
  const now = Date.now();
  const today = getLocalDateKey(now);
  const clampedAcc = Math.max(0, Math.min(100, Math.round(session.accuracy)));
  const addSec = Math.max(1, Math.min(7200, Math.round(session.durationSec)));

  const mergeRecord = (prev: SongPracticeRecord | undefined): SongPracticeRecord => {
    const dates = new Set(prev?.dailyDates ?? []);
    dates.add(today);
    return {
      songKey: session.songKey,
      songName: session.songName,
      bestAccuracy: Math.max(prev?.bestAccuracy ?? 0, clampedAcc),
      bestStreak: Math.max(prev?.bestStreak ?? 0, session.bestStreak),
      sessionsCount: (prev?.sessionsCount ?? 0) + 1,
      totalPracticeSec: (prev?.totalPracticeSec ?? 0) + addSec,
      lastPracticedAt: now,
      dailyDates: Array.from(dates).sort().slice(-120),
    };
  };

  try {
    const db = await openDatabase();
    const existing = await getAllPracticeRecords();
    const prev = existing.find((r) => r.songKey === session.songKey);
    const updated = mergeRecord(prev);

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PRACTICE_HISTORY_STORE_NAME, 'readwrite');
      tx.objectStore(PRACTICE_HISTORY_STORE_NAME).put(updated);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    const nextList = [updated, ...existing.filter((r) => r.songKey !== session.songKey)].sort(
      (a, b) => b.lastPracticedAt - a.lastPracticedAt
    );
    return nextList;
  } catch {
    const existing = readPracticeHistoryFallback();
    const prev = existing.find((r) => r.songKey === session.songKey);
    const updated = mergeRecord(prev);
    const nextList = [updated, ...existing.filter((r) => r.songKey !== session.songKey)].sort(
      (a, b) => b.lastPracticedAt - a.lastPracticedAt
    );
    writePracticeHistoryFallback(nextList);
    return nextList;
  }
}

export async function clearAllPracticeRecords(): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PRACTICE_HISTORY_STORE_NAME, 'readwrite');
      const req = tx.objectStore(PRACTICE_HISTORY_STORE_NAME).clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore
  }
  writePracticeHistoryFallback([]);
}

export function computePracticeDayStreak(records: SongPracticeRecord[]): number {
  const allDates = new Set<string>();
  for (const rec of records) {
    for (const d of rec.dailyDates ?? []) {
      allDates.add(d);
    }
  }
  if (allDates.size === 0) return 0;

  const cursor = new Date();
  cursor.setHours(12, 0, 0, 0);
  const todayKey = getLocalDateKey(cursor.getTime());
  if (!allDates.has(todayKey)) {
    // Allow streak to continue if user practiced yesterday
    cursor.setDate(cursor.getDate() - 1);
    if (!allDates.has(getLocalDateKey(cursor.getTime()))) {
      return 0;
    }
  }

  let streak = 0;
  while (allDates.has(getLocalDateKey(cursor.getTime()))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export interface StorageUsageEstimate {
  usageBytes: number;
  quotaBytes: number;
  percent: number;
}

export async function estimateLocalStorageUsage(): Promise<StorageUsageEstimate | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
      return null;
    }
    const est = await navigator.storage.estimate();
    const usage = est.usage ?? 0;
    const quota = est.quota ?? 0;
    const percent = quota > 0 ? Math.min(100, (usage / quota) * 100) : 0;
    return { usageBytes: usage, quotaBytes: quota, percent };
  } catch {
    return null;
  }
}

interface ChordvisBackupBundle {
  format: 'chordvis-library-backup';
  version: 1;
  exportedAt: number;
  projects: SerializedProject[];
  customPresets: VisualizerPreset[];
  drillStats: DrillWeakStat[];
  practiceRecords: SongPracticeRecord[];
}

export async function exportFullLibraryBackup(): Promise<string> {
  const [projects, customPresets, drillStats, practiceRecords] = await Promise.all([
    getAllProjects(),
    getAllCustomPresets(),
    getAllDrillStats(),
    getAllPracticeRecords(),
  ]);

  const serializedProjects: SerializedProject[] = projects.map(
    ({ midiBytes, customAudioBytes: _drop, ...rest }) => ({
      ...rest,
      // Omit multi-megabyte raw audio blobs from portable JSON backup while keeping MIDI & full config intact
      hasCustomAudio: false,
      midiBytesBase64: uint8ToBase64(midiBytes),
    })
  );

  const bundle: ChordvisBackupBundle = {
    format: 'chordvis-library-backup',
    version: 1,
    exportedAt: Date.now(),
    projects: serializedProjects,
    customPresets,
    drillStats,
    practiceRecords,
  };

  return JSON.stringify(bundle);
}

export async function importFullLibraryBackup(jsonText: string): Promise<{
  projects: number;
  presets: number;
  drillStats: number;
  practiceRecords: number;
}> {
  const parsed = JSON.parse(jsonText) as Partial<ChordvisBackupBundle>;
  if (!parsed || parsed.format !== 'chordvis-library-backup') {
    throw new Error('Invalid Chordvis backup file format');
  }

  let projectCount = 0;
  let presetCount = 0;
  let drillCount = 0;
  let practiceCount = 0;

  if (Array.isArray(parsed.projects)) {
    for (const raw of parsed.projects) {
      if (!raw || !raw.id || !raw.midiBytesBase64 || !raw.parsedMidi || !raw.config) continue;
      const { midiBytesBase64, customAudioBytesBase64: _a, ...rest } = raw;
      const proj: SavedProject = {
        ...rest,
        midiBytes: base64ToUint8(midiBytesBase64),
        hasCustomAudio: false,
      };
      await saveProject(proj, { preserveExistingAudio: true });
      projectCount++;
    }
  }

  if (Array.isArray(parsed.customPresets)) {
    for (const preset of parsed.customPresets) {
      if (!preset || !preset.id || !preset.config) continue;
      await saveCustomPreset(preset);
      presetCount++;
    }
  }

  if (Array.isArray(parsed.drillStats) && parsed.drillStats.length > 0) {
    try {
      const db = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(DRILL_STATS_STORE_NAME, 'readwrite');
        const store = tx.objectStore(DRILL_STATS_STORE_NAME);
        for (const stat of parsed.drillStats!) {
          if (stat && stat.key) {
            store.put(stat);
            drillCount++;
          }
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      writeDrillStatsFallback(parsed.drillStats);
      drillCount = parsed.drillStats.length;
    }
  }

  if (Array.isArray(parsed.practiceRecords) && parsed.practiceRecords.length > 0) {
    try {
      const db = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(PRACTICE_HISTORY_STORE_NAME, 'readwrite');
        const store = tx.objectStore(PRACTICE_HISTORY_STORE_NAME);
        for (const rec of parsed.practiceRecords!) {
          if (rec && rec.songKey) {
            store.put(rec);
            practiceCount++;
          }
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      writePracticeHistoryFallback(parsed.practiceRecords);
      practiceCount = parsed.practiceRecords.length;
    }
  }

  return {
    projects: projectCount,
    presets: presetCount,
    drillStats: drillCount,
    practiceRecords: practiceCount,
  };
}

interface ChordvisSingleProjectPackage {
  format: 'chordvis-project-package';
  version: 1;
  exportedAt: number;
  project: SerializedProject;
}

const MAX_EMBEDDED_AUDIO_BYTES = 18 * 1024 * 1024;

export async function exportSingleProjectPackage(
  project: SavedProject
): Promise<{ blob: Blob; filename: string; includesAudio: boolean }> {
  let audioBytes = project.customAudioBytes;
  if ((!audioBytes || audioBytes.byteLength === 0) && project.hasCustomAudio) {
    try {
      audioBytes = (await loadProjectAudioBytes(project.id)) ?? undefined;
    } catch {
      audioBytes = undefined;
    }
  }

  const includesAudio = Boolean(
    audioBytes && audioBytes.byteLength > 0 && audioBytes.byteLength <= MAX_EMBEDDED_AUDIO_BYTES
  );

  const { midiBytes, customAudioBytes: _drop, ...rest } = project;
  const [midiBytesBase64, customAudioBytesBase64] = await Promise.all([
    uint8ToBase64Async(midiBytes),
    includesAudio && audioBytes ? uint8ToBase64Async(audioBytes) : Promise.resolve(undefined),
  ]);
  const serialized: SerializedProject = {
    ...rest,
    hasCustomAudio: includesAudio,
    midiBytesBase64,
    ...(customAudioBytesBase64 ? { customAudioBytesBase64 } : {}),
  };

  const pkg: ChordvisSingleProjectPackage = {
    format: 'chordvis-project-package',
    version: 1,
    exportedAt: Date.now(),
    project: serialized,
  };

  const safeBase = (project.name || 'chordvis-project')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim();
  const blob = new Blob([JSON.stringify(pkg)], { type: 'application/json' });
  return {
    blob,
    filename: `${safeBase}.chordvis.json`,
    includesAudio,
  };
}

export async function importSingleProjectPackage(jsonText: string): Promise<SavedProject> {
  const parsed = JSON.parse(jsonText) as Partial<ChordvisSingleProjectPackage>;
  if (!parsed || parsed.format !== 'chordvis-project-package' || !parsed.project) {
    throw new Error('Invalid Chordvis single-project package format');
  }
  const raw = parsed.project;
  if (!raw.midiBytesBase64 || !raw.parsedMidi || !raw.config) {
    throw new Error('Project package is missing MIDI data or configuration');
  }

  const { midiBytesBase64, customAudioBytesBase64, ...rest } = raw;
  const now = Date.now();
  const freshId = `proj_${now}_${Math.random().toString(36).slice(2, 8)}`;
  const [midiBytes, customAudioBytes] = await Promise.all([
    base64ToUint8Async(midiBytesBase64),
    customAudioBytesBase64 ? base64ToUint8Async(customAudioBytesBase64) : Promise.resolve(undefined),
  ]);

  const project: SavedProject = {
    ...rest,
    id: freshId,
    midiBytes,
    hasCustomAudio: Boolean(customAudioBytes && customAudioBytes.byteLength > 0),
    customAudioBytes,
    createdAt: now,
    updatedAt: now,
  };

  await saveProject(project);
  return project;
}

const FAVORITE_PRESETS_STORAGE_KEY = 'chordvis_favorite_presets_v1';

export function getFavoritePresetIds(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITE_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function toggleFavoritePresetId(presetId: string): string[] {
  const current = new Set(getFavoritePresetIds());
  if (current.has(presetId)) {
    current.delete(presetId);
  } else {
    current.add(presetId);
  }
  const next = Array.from(current);
  try {
    localStorage.setItem(FAVORITE_PRESETS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}




