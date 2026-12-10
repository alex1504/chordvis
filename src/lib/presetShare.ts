import { VisualizerConfig } from '../types/visualizer';
import { VISUALIZER_PRESETS } from './presets';

export interface SharedPresetRecipe {
  name: string;
  config: VisualizerConfig;
}

function utf8ToBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToUtf8(b64Url: string): string {
  const padded = b64Url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64Url.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Encodes a visual style preset into a compact shareable URL (?recipe=...).
 * Strips large inline background images so the link stays short and shareable.
 */
export function encodePresetRecipeToUrl(name: string, config: VisualizerConfig): string {
  const cleanConfig: VisualizerConfig = structuredClone(config);
  if (cleanConfig.creatorPackaging?.backgroundImageDataUrl) {
    cleanConfig.creatorPackaging = {
      ...cleanConfig.creatorPackaging,
      backgroundImageDataUrl: undefined,
      backgroundMode:
        cleanConfig.creatorPackaging.backgroundMode === 'image'
          ? 'default'
          : cleanConfig.creatorPackaging.backgroundMode,
    };
  }
  // Drop track-specific overrides and transient PiP media settings
  delete cleanConfig.hiddenTracks;
  delete cleanConfig.trackHandOverrides;
  delete cleanConfig.handPip;

  const payload = {
    v: 1,
    n: name.trim().slice(0, 60) || 'Shared Preset',
    c: cleanConfig,
  };
  const encoded = utf8ToBase64Url(JSON.stringify(payload));
  const url = new URL(window.location.href);
  url.hash = '';
  url.searchParams.set('recipe', encoded);
  return url.toString();
}

export function parseSharedPresetRecipeFromUrl(search?: string): SharedPresetRecipe | null {
  try {
    const params = new URLSearchParams(search ?? window.location.search);
    const raw = params.get('recipe');
    if (!raw || raw.length > 16000) return null;
    const parsed = JSON.parse(base64UrlToUtf8(raw)) as {
      v?: number;
      n?: unknown;
      c?: Partial<VisualizerConfig>;
    };
    if (!parsed || typeof parsed !== 'object' || !parsed.c || typeof parsed.c !== 'object') {
      return null;
    }
    const base = structuredClone(VISUALIZER_PRESETS[0].config);
    const merged: VisualizerConfig = {
      ...base,
      ...parsed.c,
    };
    const name =
      typeof parsed.n === 'string' && parsed.n.trim().length > 0
        ? parsed.n.trim().slice(0, 60)
        : 'Shared Recipe';
    return { name, config: merged };
  } catch {
    return null;
  }
}

export function clearRecipeParamFromUrl(): void {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('recipe')) return;
    url.searchParams.delete('recipe');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  } catch {
    // ignore history errors in sandboxed iframes
  }
}
