/** Native quality identifiers, ordered by resolution, not by server array order. */
const QUALITY_HEIGHTS: Readonly<Record<string, number>> = {
  tiny: 144,
  small: 240,
  medium: 360,
  large: 480,
  hd720: 720,
  hd1080: 1080,
  hd1440: 1440,
  hd2160: 2160,
  hd2880: 2880,
  highres: 4320,
  hd4320: 4320,
};

export const VIDEO_QUALITY_OPTIONS = [
  { value: 'best', label: 'Meilleure qualité disponible' },
  { value: 'auto', label: 'Automatique (selon la connexion)' },
  { value: '2160', label: '4K (2160p)' },
  { value: '1440', label: '1440p' },
  { value: '1080', label: '1080p' },
  { value: '720', label: '720p' },
  { value: '480', label: '480p' },
  { value: '360', label: '360p' },
  { value: '240', label: '240p' },
  { value: '144', label: '144p' },
] as const;

export type VideoQualityPreference = typeof VIDEO_QUALITY_OPTIONS[number]['value'];

export function normalizeVideoQuality(value: unknown): VideoQualityPreference {
  return VIDEO_QUALITY_OPTIONS.find((option) => option.value === value)?.value ?? 'best';
}

export function qualityHeight(level: string): number | undefined {
  return QUALITY_HEIGHTS[level.toLowerCase()];
}

/** For a chosen ceiling, prefer the best level at or below it. A native
 * stream cannot be upgraded beyond the qualities actually offered. */
export function chooseVideoQuality(levels: readonly string[], preference: VideoQualityPreference): string | undefined {
  if (preference === 'auto') return levels.includes('auto') ? 'auto' : undefined;
  const ranked = levels
    .map((level) => ({ level, height: qualityHeight(level) }))
    .filter((entry): entry is { level: string; height: number } => entry.height !== undefined)
    .sort((a, b) => b.height - a.height);
  if (!ranked.length) return undefined;
  if (preference === 'best') return ranked[0].level;
  return ranked.find((entry) => entry.height <= Number(preference))?.level ?? ranked.at(-1)?.level;
}

export function preferenceForLevel(level: string): VideoQualityPreference {
  if (level === 'auto') return 'auto';
  const height = qualityHeight(level);
  if (height === undefined || height > 2160) return 'best';
  return normalizeVideoQuality(String(height));
}
