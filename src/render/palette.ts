export const INK = '#26302a';
export const MUTED = '#5a6158';
export const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export const PLACE_COLORS = { west: '#55702a', river: '#1f6c76', east: '#8a3d64' } as const;

const PATTERNS = ['stripe', 'spots', 'band', 'saddle'] as const;
export type Pattern = (typeof PATTERNS)[number];

export interface FamilyStyle {
  body: string;
  mark: string;
  /** Readable text color on top of `body`. */
  text: string;
  pattern: Pattern;
}

const cache = new Map<number, FamilyStyle>();

/** One look per founder. Hues run from teal through violet to red, so none reads as amber fruit. */
export function familyStyle(founderId: number): FamilyStyle {
  let style = cache.get(founderId);
  if (!style) {
    const hue = (175 + ((founderId * 0.618034) % 1) * 190) % 360;
    const light = [36, 46, 56][founderId % 3];
    style = {
      body: `hsl(${hue} 42% ${light}%)`,
      mark: `hsl(${hue} 60% 88%)`,
      text: '#fff',
      pattern: PATTERNS[Math.floor(founderId / 3) % PATTERNS.length],
    };
    cache.set(founderId, style);
  }
  return style;
}
