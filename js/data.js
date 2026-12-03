// Bag data model, defaults, club categories, color palette, and localStorage persistence

export const STORAGE_KEY = 'golf_yardage_studio_v2';

export const CLUB_COLORS = [
  '#38bdf8', // sky
  '#60a5fa', // blue
  '#818cf8', // indigo
  '#a78bfa', // violet
  '#c084fc', // purple
  '#e879f9', // fuchsia
  '#f472b6', // pink
  '#fb7185', // rose
  '#fb923c', // orange
  '#fbbf24', // amber
  '#a3e635', // lime
  '#34d399', // emerald
  '#2dd4bf', // teal
  '#22d3ee', // cyan
];

export const CLUB_CATEGORIES = [
  { id: 'woods', label: 'Woods & Hybrids' },
  { id: 'long-irons', label: 'Long Irons' },
  { id: 'mid-irons', label: 'Mid & Short Irons' },
  { id: 'wedges', label: 'Wedges' },
];

export const STARTER_BLANK_BAG = [
  { id: 'drv', shortName: 'DR', name: 'Driver', category: 'woods', color: '#38bdf8', visible: true, shots: [] },
  { id: '3w', shortName: '3W', name: '3 Wood', category: 'woods', color: '#60a5fa', visible: true, shots: [] },
  { id: '5w', shortName: '5W', name: '5 Wood / Hybrid', category: 'woods', color: '#818cf8', visible: true, shots: [] },
  { id: '4i', shortName: '4i', name: '4 Iron', category: 'long-irons', color: '#a78bfa', visible: true, shots: [] },
  { id: '5i', shortName: '5i', name: '5 Iron', category: 'long-irons', color: '#c084fc', visible: true, shots: [] },
  { id: '6i', shortName: '6i', name: '6 Iron', category: 'mid-irons', color: '#e879f9', visible: true, shots: [] },
  { id: '7i', shortName: '7i', name: '7 Iron', category: 'mid-irons', color: '#f472b6', visible: true, shots: [] },
  { id: '8i', shortName: '8i', name: '8 Iron', category: 'mid-irons', color: '#fb7185', visible: true, shots: [] },
  { id: '9i', shortName: '9i', name: '9 Iron', category: 'mid-irons', color: '#fb923c', visible: true, shots: [] },
  { id: 'pw', shortName: 'PW', name: 'Pitching Wedge', category: 'wedges', color: '#fbbf24', visible: true, shots: [] },
  { id: 'gw', shortName: 'GW', name: 'Gap Wedge (50°–52°)', category: 'wedges', color: '#a3e635', visible: true, shots: [] },
  { id: 'sw', shortName: 'SW', name: 'Sand Wedge (54°–56°)', category: 'wedges', color: '#34d399', visible: true, shots: [] },
  { id: 'lw', shortName: 'LW', name: 'Lob Wedge (58°–60°)', category: 'wedges', color: '#2dd4bf', visible: true, shots: [] },
];

export const DEFAULT_CLUBS = [
  {
    id: 'drv',
    shortName: 'DR',
    name: 'Callaway Paradym Ai Smoke Triple Diamond Driver',
    category: 'woods',
    color: '#38bdf8',
    visible: true,
    shots: [248.7, 241.9, 235.7, 234.6, 238.3, 230.1],
  },
  {
    id: '3w',
    shortName: '3W',
    name: 'Callaway FT Fusion 3 Wood',
    category: 'woods',
    color: '#60a5fa',
    visible: true,
    shots: [222.6, 226.5, 226.2, 215.0, 226.8, 219.7],
  },
  {
    id: '5w',
    shortName: '5W',
    name: 'Callaway FT Fusion 5 Wood',
    category: 'woods',
    color: '#818cf8',
    visible: true,
    shots: [208.7, 208.6, 213.2, 216.9, 220.7, 221.4, 221.4, 211.5],
  },
  {
    id: '3i',
    shortName: '3i',
    name: 'TaylorMade R9 3 Iron',
    category: 'long-irons',
    color: '#a78bfa',
    visible: true,
    shots: [203.7, 202.8, 203.6, 206.7, 189.5, 201.0, 210.2],
  },
  {
    id: '4i',
    shortName: '4i',
    name: 'TaylorMade R9 4 Iron',
    category: 'long-irons',
    color: '#c084fc',
    visible: true,
    shots: [198.2, 182.9, 188.1, 198.6, 194.7, 202.0, 196.7],
  },
  {
    id: '5i',
    shortName: '5i',
    name: 'TaylorMade R9 5 Iron',
    category: 'long-irons',
    color: '#e879f9',
    visible: true,
    shots: [184.9, 171.1, 178.3, 185.7, 178.2, 180.9],
  },
  {
    id: '6i',
    shortName: '6i',
    name: 'TaylorMade R9 6 Iron',
    category: 'mid-irons',
    color: '#f472b6',
    visible: true,
    shots: [164.1, 173.7, 171.2, 166.5, 163.6, 171.0, 170.3],
  },
  {
    id: '7i',
    shortName: '7i',
    name: 'TaylorMade R9 7 Iron',
    category: 'mid-irons',
    color: '#fb7185',
    visible: true,
    shots: [159.7, 159.5, 157.8, 155.3, 155.4, 151.4, 155.7, 160.0],
  },
  {
    id: '8i',
    shortName: '8i',
    name: 'TaylorMade R9 8 Iron',
    category: 'mid-irons',
    color: '#fb923c',
    visible: true,
    shots: [144.5, 144.0, 137.6, 144.2, 138.7, 145.5, 141.7],
  },
  {
    id: '9i',
    shortName: '9i',
    name: 'TaylorMade R9 9 Iron',
    category: 'mid-irons',
    color: '#fbbf24',
    visible: true,
    shots: [129.6, 133.0, 130.4, 140.3, 131.5, 136.5],
  },
  {
    id: 'pw',
    shortName: 'PW',
    name: 'TaylorMade R9 PW',
    category: 'wedges',
    color: '#a3e635',
    visible: true,
    shots: [120.1, 113.2, 123.1, 118.6, 123.5, 132.4, 131.5, 122.6, 122.6],
  },
  {
    id: '52',
    shortName: '52°',
    name: 'Titleist Vokey 52°',
    category: 'wedges',
    color: '#34d399',
    visible: true,
    shots: [105.0, 94.5, 109.8, 99.0, 97.2, 113.8, 120.2, 106.3, 111.9],
  },
  {
    id: '58',
    shortName: '58°',
    name: 'Titleist Vokey 58°',
    category: 'wedges',
    color: '#2dd4bf',
    visible: true,
    shots: [85.0, 79.8, 91.9, 87.8, 79.9, 81.5],
  },
];

export function inferShortName(name) {
  const n = name.trim();
  if (/driver/i.test(n) || /^dr$/i.test(n)) return 'DR';
  const wood = n.match(/(\d)\s*(?:w|wood)/i);
  if (wood) return `${wood[1]}W`;
  const hybrid = n.match(/(\d)\s*(?:h|hyb|hybrid|u|util)/i);
  if (hybrid) return `${hybrid[1]}H`;
  const iron = n.match(/(\d)\s*(?:i|iron)/i);
  if (iron) return `${iron[1]}i`;
  if (/pitch|pw/i.test(n)) return 'PW';
  if (/gap|gw|aw|approach/i.test(n)) return 'GW';
  if (/sand|sw/i.test(n)) return 'SW';
  if (/lob|lw/i.test(n)) return 'LW';
  const deg = n.match(/(\d{2})\s*°?/);
  if (deg) return `${deg[1]}°`;
  return n.slice(0, 4).toUpperCase();
}

export function inferCategory(name) {
  const n = name.toLowerCase();
  if (/driver|wood|hybrid|rescue|mini|\b[1-9]w\b|\b[1-9]h\b/.test(n)) return 'woods';
  if (/\b[1-5]\s*(i|iron)\b/.test(n)) return 'long-irons';
  if (/\b[6-9]\s*(i|iron)\b/.test(n)) return 'mid-irons';
  if (/wedge|pw|gw|aw|sw|lw|pitch|gap|sand|lob|4[68]|5[02468]|6[024]/.test(n)) return 'wedges';
  return 'mid-irons';
}

export function makeClubId(name) {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 20);
  return `${slug || 'club'}-${Math.random().toString(36).slice(2, 6)}`;
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.clubs) && parsed.clubs.length > 0) {
        // Ensure all fields exist
        const clubs = parsed.clubs.map((c, idx) => ({
          id: c.id || makeClubId(c.name || `club-${idx}`),
          shortName: c.shortName || inferShortName(c.name || `C${idx + 1}`),
          name: c.name || `Club ${idx + 1}`,
          category: c.category || inferCategory(c.name || ''),
          color: c.color || CLUB_COLORS[idx % CLUB_COLORS.length],
          visible: c.visible !== false,
          shots: Array.isArray(c.shots) ? c.shots.filter((v) => typeof v === 'number' && !Number.isNaN(v)) : [],
        }));
        return {
          clubs,
          settings: {
            outlierMode: parsed.settings?.outlierMode || 'iqr_15',
            greenDepth: parsed.settings?.greenDepth || 30,
            pinPosition: parsed.settings?.pinPosition || 'middle',
            showOutliersOnGreen: parsed.settings?.showOutliersOnGreen ?? true,
            rangeLayout: parsed.settings?.rangeLayout || 'lanes',
            rangeShowShots: parsed.settings?.rangeShowShots ?? true,
            rangeShowOverlaps: parsed.settings?.rangeShowOverlaps ?? true,
            rangeOrder: parsed.settings?.rangeOrder || 'bag', // 'bag' | 'carry-desc' | 'carry-asc'
          },
        };
      }
    }
  } catch (err) {
    console.warn('Could not load saved bag state:', err);
  }

  return {
    clubs: JSON.parse(JSON.stringify(DEFAULT_CLUBS)),
    settings: {
      outlierMode: 'iqr_15',
      greenDepth: 30,
      pinPosition: 'middle',
      showOutliersOnGreen: true,
      rangeLayout: 'lanes',
      rangeShowShots: true,
      rangeShowOverlaps: true,
      rangeOrder: 'bag',
    },
  };
}

export function saveState(state) {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        clubs: state.clubs,
        settings: state.settings,
      })
    );
  } catch (err) {
    console.warn('Could not persist bag state:', err);
  }
}

export function parseShotString(raw) {
  if (!raw || typeof raw !== 'string') return [];
  return raw
    .split(/[\s,;|\t\n]+/)
    .map((token) => token.replace(/[^0-9.\-]/g, ''))
    .map((s) => parseFloat(s))
    .filter((n) => !Number.isNaN(n) && n > 0 && n < 500)
    .map((n) => Number(n.toFixed(1)));
}
