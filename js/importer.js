// Smart Google Sheets / TrackMan CSV & TSV Importer and Exporter
import { CLUB_COLORS, inferCategory, inferShortName, makeClubId } from './data.js';

/**
 * Parse a delimited text (CSV or TSV pasted from Google Sheets) into a 2D array of trimmed strings.
 */
export function parseDelimited(text) {
  if (!text || !text.trim()) return [];
  const clean = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();

  // Detect delimiter: tabs (pasted from Google Sheets/Excel) vs commas vs semicolons
  const firstLines = clean.split('\n').slice(0, 5).join('\n');
  const tabCount = (firstLines.match(/\t/g) || []).length;
  const commaCount = (firstLines.match(/,/g) || []).length;
  const semiCount = (firstLines.match(/;/g) || []).length;

  let delim = ',';
  if (tabCount >= commaCount && tabCount > 0) delim = '\t';
  else if (semiCount > commaCount) delim = ';';

  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  rows.push(row);

  return rows.filter((r) => r.some((c) => c.length > 0));
}

function toCarryNumber(val) {
  if (val === null || val === undefined) return null;
  const cleaned = String(val).replace(/yds?|yards?|ft|m/gi, '').trim();
  if (!cleaned) return null;
  // Reject dates or strings with multiple hyphens/slashes
  if (/[/:]/.test(cleaned)) return null;
  const num = Number(cleaned);
  if (Number.isNaN(num) || num <= 5 || num >= 500) return null;
  return Number(num.toFixed(1));
}

function isLikelyClubName(val) {
  if (!val) return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  // Pure number is not a club name (except maybe wedge degree like 52° with degree symbol)
  if (/^\d+(\.\d+)?$/.test(trimmed)) return false;
  return /[a-zA-Z°]/.test(trimmed);
}

/**
 * Normalize a club label to match against existing clubs in the user's bag.
 */
export function canonicalClubKey(name) {
  const s = String(name || '')
    .toLowerCase()
    .replace(/°|deg|degrees/g, '')
    .trim();
  if (/\bdriver\b|^dr$|^1w$/.test(s)) return 'dr';
  const wood = s.match(/\b([2-9])\s*(?:w|wood)\b/);
  if (wood) return `${wood[1]}w`;
  const hyb = s.match(/\b([2-9])\s*(?:h|hyb|hybrid)\b/);
  if (hyb) return `${hyb[1]}h`;
  const iron = s.match(/\b([1-9])\s*(?:i|iron)\b/);
  if (iron) return `${iron[1]}i`;
  if (/\bpw\b|\bpitch/.test(s)) return 'pw';
  if (/\bgw\b|\baw\b|\bgap\b|\bapproach/.test(s)) return 'gw';
  if (/\bsw\b|\bsand/.test(s)) return 'sw';
  if (/\blw\b|\blob/.test(s)) return 'lw';
  const deg = s.match(/\b(4[68]|5[02468]|6[024])\b/);
  if (deg) return `${deg[1]}deg`;
  return s.replace(/[^a-z0-9]/g, '');
}

/**
 * Auto-detect spreadsheet layout and parse into [{ clubName, shots: number[] }].
 * Supports:
 * 1. Tidy/TrackMan log: header row with "Club" and "Carry" columns (can have extra columns)
 * 2. Wide Columns: Row 1 = Club names, Rows 2..N = Carry yardages
 * 3. Wide Rows: Col 1 = Club name, Cols 2..N = Carry yardages
 */
export function parseSpreadsheetData(rawText) {
  const rows = parseDelimited(rawText);
  if (rows.length === 0) {
    return { format: 'empty', entries: [], warnings: ['No data detected.'] };
  }

  // 0. Check for TrackMan Yardage Gapping Calculator Sheet format:
  // A header row (possibly after title/summary rows and leading empty columns) containing
  // "Club" + multiple "Shot 1", "Shot 2", ... columns.
  const maxHeaderScan = Math.min(rows.length, 15);
  for (let r = 0; r < maxHeaderScan; r++) {
    const lowerRow = rows[r].map((c) => c.toLowerCase().trim());
    const clubIdx = lowerRow.findIndex((h) => /^club$|^club\s*name$/.test(h));
    const shotColIndices = [];
    lowerRow.forEach((h, idx) => {
      if (/^shot\s*\d+$/.test(h)) shotColIndices.push(idx);
    });

    if (clubIdx !== -1 && shotColIndices.length >= 2) {
      const entries = [];
      for (let i = r + 1; i < rows.length; i++) {
        const clubName = (rows[i][clubIdx] || '').trim();
        if (!isLikelyClubName(clubName)) continue;
        if (/^(total|average|avg|summary)$/i.test(clubName)) continue;
        const shots = shotColIndices
          .map((colIdx) => toCarryNumber(rows[i][colIdx]))
          .filter((v) => v !== null);
        if (shots.length > 0) {
          entries.push({ clubName, shots });
        }
      }
      if (entries.length > 0) {
        return {
          format: 'gapping-calculator',
          formatLabel: `TrackMan Gapping Sheet (Club + ${shotColIndices.length} Shot columns)`,
          entries,
          warnings: [],
        };
      }
    }
  }

  const header = rows[0].map((c) => c.toLowerCase());

  // 1. Check for Tidy / TrackMan format (has Club + Carry/Distance columns)
  const clubColIdx = header.findIndex((h) => /^club$|\bclub\b|club\s*name|club\s*type/.test(h));
  const carryColIdx = header.findIndex(
    (h) => /^carry$|\bcarry\b|carry\s*dist|carry\s*yds|carry\s*\(|distance|yards|yds/.test(h)
  );

  if (clubColIdx !== -1 && carryColIdx !== -1 && clubColIdx !== carryColIdx && rows.length >= 2) {
    const map = new Map();
    for (let r = 1; r < rows.length; r++) {
      const clubRaw = (rows[r][clubColIdx] || '').trim();
      const num = toCarryNumber(rows[r][carryColIdx]);
      if (!clubRaw || num === null) continue;
      if (!map.has(clubRaw)) map.set(clubRaw, []);
      map.get(clubRaw).push(num);
    }
    const entries = Array.from(map.entries()).map(([clubName, shots]) => ({ clubName, shots }));
    return {
      format: 'tidy',
      formatLabel: `Shot Log / TrackMan CSV (Club col ${clubColIdx + 1}, Carry col ${carryColIdx + 1})`,
      entries,
      warnings: entries.length ? [] : ['Found Club & Carry headers, but no valid carry numbers in rows.'],
    };
  }

  // 2. Check for Wide Rows format: each row starts with a club name followed by numeric carry shots
  let wideRowMatches = 0;
  for (const r of rows) {
    if (r.length >= 2 && isLikelyClubName(r[0])) {
      const nums = r.slice(1).map(toCarryNumber).filter((v) => v !== null);
      if (nums.length >= 1) wideRowMatches++;
    }
  }

  // 3. Check for Wide Columns format: Row 1 has club names, Rows 2..N have numbers underneath
  const firstRowClubCols = rows[0].filter((c) => isLikelyClubName(c)).length;
  let wideColNums = 0;
  if (rows.length >= 2 && firstRowClubCols >= 1) {
    for (let r = 1; r < rows.length; r++) {
      for (let c = 0; c < rows[0].length; c++) {
        if (isLikelyClubName(rows[0][c]) && toCarryNumber(rows[r][c]) !== null) {
          wideColNums++;
        }
      }
    }
  }

  // Decide between Wide Columns and Wide Rows
  if (wideColNums > 0 && (firstRowClubCols >= 2 || wideColNums >= wideRowMatches * 2)) {
    const entries = [];
    for (let c = 0; c < rows[0].length; c++) {
      const clubName = (rows[0][c] || '').trim();
      if (!isLikelyClubName(clubName)) continue;
      // Skip summary/index columns like "Shot", "Shot #", "Average", "Min", "Max"
      if (/^(shot\s*#?|#|index|date|notes?|avg|average|mean|min|max|gap|spread|std)$/i.test(clubName)) {
        continue;
      }
      const shots = [];
      for (let r = 1; r < rows.length; r++) {
        // Stop or skip if column 0 says "Average", "Min", "Max", "Total"
        const rowLabel = (rows[r][0] || '').toLowerCase();
        if (/^(avg|average|mean|min|max|median|std|gap|spread|count|total)\b/.test(rowLabel)) {
          continue;
        }
        const num = toCarryNumber(rows[r][c]);
        if (num !== null) shots.push(num);
      }
      if (shots.length > 0) {
        entries.push({ clubName, shots });
      }
    }
    if (entries.length > 0) {
      return {
        format: 'wide-columns',
        formatLabel: 'Google Sheets Columns (each column = 1 club)',
        entries,
        warnings: [],
      };
    }
  }

  if (wideRowMatches > 0) {
    const entries = [];
    for (const r of rows) {
      const clubName = (r[0] || '').trim();
      if (!isLikelyClubName(clubName)) continue;
      if (/^(club|shot|avg|average|min|max|total)$/i.test(clubName)) continue;
      const shots = r.slice(1).map(toCarryNumber).filter((v) => v !== null);
      if (shots.length > 0) {
        entries.push({ clubName, shots });
      }
    }
    if (entries.length > 0) {
      return {
        format: 'wide-rows',
        formatLabel: 'Google Sheets Rows (each row = 1 club)',
        entries,
        warnings: [],
      };
    }
  }

  // Fallback: maybe 2 columns with no header (Club, Carry)
  const twoColMap = new Map();
  for (const r of rows) {
    if (r.length >= 2 && isLikelyClubName(r[0])) {
      const num = toCarryNumber(r[1]);
      if (num !== null) {
        if (!twoColMap.has(r[0])) twoColMap.set(r[0], []);
        twoColMap.get(r[0]).push(num);
      }
    }
  }
  if (twoColMap.size > 0) {
    return {
      format: 'pairs',
      formatLabel: 'Two-Column List (Club, Carry)',
      entries: Array.from(twoColMap.entries()).map(([clubName, shots]) => ({ clubName, shots })),
      warnings: [],
    };
  }

  return {
    format: 'unknown',
    entries: [],
    warnings: [
      'Could not detect clubs and carry yardages. Try copying columns with club names in the top row, rows starting with club names, or a CSV with "Club" and "Carry" headers.',
    ],
  };
}

/**
 * Merge parsed spreadsheet entries into the existing bag according to mode:
 * - 'replace-shots': match clubs and replace their shots; add unmatched clubs
 * - 'append-shots': match clubs and append shots; add unmatched clubs
 * - 'replace-bag': discard current bag and create fresh bag from imported data
 */
export function applyImportToBag(existingClubs, entries, mode = 'replace-shots') {
  if (mode === 'replace-bag') {
    return entries.map((entry, idx) => ({
      id: makeClubId(entry.clubName),
      shortName: inferShortName(entry.clubName),
      name: entry.clubName,
      category: inferCategory(entry.clubName),
      color: CLUB_COLORS[idx % CLUB_COLORS.length],
      visible: true,
      shots: [...entry.shots],
    }));
  }

  const nextClubs = existingClubs.map((c) => ({ ...c, shots: [...c.shots] }));

  entries.forEach((entry) => {
    const key = canonicalClubKey(entry.clubName);
    let match = nextClubs.find(
      (c) =>
        c.name.toLowerCase() === entry.clubName.toLowerCase() ||
        c.shortName.toLowerCase() === entry.clubName.toLowerCase() ||
        (key && (canonicalClubKey(c.name) === key || canonicalClubKey(c.shortName) === key))
    );

    if (match) {
      if (mode === 'append-shots') {
        match.shots = [...match.shots, ...entry.shots];
      } else {
        match.shots = [...entry.shots];
      }
    } else {
      nextClubs.push({
        id: makeClubId(entry.clubName),
        shortName: inferShortName(entry.clubName),
        name: entry.clubName,
        category: inferCategory(entry.clubName),
        color: CLUB_COLORS[nextClubs.length % CLUB_COLORS.length],
        visible: true,
        shots: [...entry.shots],
      });
    }
  });

  return nextClubs;
}

/**
 * Export bag to Google Sheets-friendly Wide CSV (columns = clubs, rows = shots).
 */
export function exportWideCsv(clubs) {
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const maxShots = Math.max(0, ...clubs.map((c) => c.shots.length));
  const lines = [clubs.map((c) => esc(c.name)).join(',')];
  for (let i = 0; i < maxShots; i++) {
    lines.push(clubs.map((c) => (c.shots[i] !== undefined ? c.shots[i] : '')).join(','));
  }
  return lines.join('\n');
}

/**
 * Export bag to Tidy CSV (Club, Carry).
 */
export function exportTidyCsv(clubs) {
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = ['Club,ShortName,Carry'];
  clubs.forEach((c) => {
    c.shots.forEach((shot) => {
      lines.push(`${esc(c.name)},${esc(c.shortName)},${shot}`);
    });
  });
  return lines.join('\n');
}

export function downloadTextFile(filename, content, mime = 'text/csv;charset=utf-8;') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 500);
}
