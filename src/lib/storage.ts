import { DrillWeakStat, SavedProject, VisualizerPreset } from '../types/visualizer';

const DB_NAME = 'lumiere-midi-studio-db';
const DB_VERSION = 4;
const STORE_NAME = 'projects';
const AUDIO_STORE_NAME = 'project_audio';
const PRESETS_STORE_NAME = 'custom_presets';
const DRILL_STATS_STORE_NAME = 'drill_stats';
const FALLBACK_KEY = 'lumiere_midi_projects_fallback';
const PRESETS_FALLBACK_KEY = 'lumiere_midi_custom_presets_fallback';
const DRILL_STATS_FALLBACK_KEY = 'chordvis_drill_stats_fallback_v1';

interface StoredAudioBlob {
  projectId: string;
  bytes: Uint8Array;
  mimeType?: string;
  name?: string;
  updatedAt: number;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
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
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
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

export async function saveProject(project: SavedProject): Promise<void> {
  const hasInlineAudio = Boolean(project.customAudioBytes && project.customAudioBytes.byteLength > 0);
  const explicitClearAudio = project.hasCustomAudio === false && !hasInlineAudio;
  const effectiveHasAudio = hasInlineAudio || Boolean(project.hasCustomAudio);

  try {
    const db = await openDatabase();
    const { customAudioBytes, ...metaRecord } = project;
    const storedMeta: SavedProject = {
      ...metaRecord,
      hasCustomAudio: effectiveHasAudio,
    };

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_NAME, AUDIO_STORE_NAME], 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const audioStore = tx.objectStore(AUDIO_STORE_NAME);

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

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const list = readFallback().filter((p) => p.id !== project.id);
    list.unshift({ ...project, hasCustomAudio: effectiveHasAudio });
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
  kind: 'note' | 'interval';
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

