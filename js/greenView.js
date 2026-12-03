// Individual Green Visualizer (both All-Greens Grid and Focused Single-Club Green Inspector)
import { computeGreenMetrics } from './stats.js';

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Deterministic horizontal jitter so identical or close carry yardages fan out neatly
 */
function deterministicJitter(index, total, spreadWidth) {
  const pattern = [0, -1, 1, -2, 2, -0.5, 0.5, -1.5, 1.5, -2.5, 2.5];
  const slot = pattern[index % pattern.length];
  return (slot / 2.5) * (spreadWidth / 2);
}

/**
 * Render the full-size detailed top-down green SVG for a single club.
 */
export function buildDetailedGreenSvg(club, stats, settings) {
  const W = 440;
  const H = 520;
  const cx = W / 2;
  const greenCenterY = 260;

  const greenDepth = settings.greenDepth || 30;
  const pinPosition = settings.pinPosition || 'middle';
  const showOutliers = settings.showOutliersOnGreen !== false;

  // Keep green visual size pleasing while scaling yardage accurately
  // 30-yd green = 270px (9 px/yd). Scale smoothly for 20-45yd greens so it always fits cleanly.
  const targetGreenHeightPx = 268;
  const pxPerYard = targetGreenHeightPx / greenDepth;
  const greenRy = targetGreenHeightPx / 2;
  const greenRx = 122;

  const greenMetrics = computeGreenMetrics(stats, greenDepth, pinPosition);

  // Pin position inside the centered green
  let pinOffsetFromCenterY = 0; // positive = closer to front (bottom)
  if (pinPosition === 'front') pinOffsetFromCenterY = greenRy * 0.5;
  if (pinPosition === 'back') pinOffsetFromCenterY = -greenRy * 0.5;
  const pinY = greenCenterY + pinOffsetFromCenterY;

  const backEdgeY = greenCenterY - greenRy;
  const frontEdgeY = greenCenterY + greenRy;
  const clubColor = club.color || '#38bdf8';

  const uid = `g_${club.id.replace(/[^a-zA-Z0-9]/g, '')}`;

  let svg = `
    <defs>
      <radialGradient id="${uid}_fw" cx="50%" cy="50%" r="72%">
        <stop offset="0%" stop-color="#14532d"/>
        <stop offset="100%" stop-color="#071d10"/>
      </radialGradient>
      <radialGradient id="${uid}_gr" cx="50%" cy="46%" r="58%">
        <stop offset="0%" stop-color="#22c55e"/>
        <stop offset="78%" stop-color="#16a34a"/>
        <stop offset="100%" stop-color="#15803d"/>
      </radialGradient>
      <linearGradient id="${uid}_sand" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#fde68a" stop-opacity="0.82"/>
        <stop offset="100%" stop-color="#d97706" stop-opacity="0.48"/>
      </linearGradient>
      <clipPath id="${uid}_greenClip">
        <ellipse cx="${cx}" cy="${greenCenterY}" rx="${greenRx}" ry="${greenRy}"/>
      </clipPath>
    </defs>

    <!-- Fairway backdrop -->
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#${uid}_fw)"/>

    <!-- Fairway mowing stripes -->
    ${[0, 1, 2, 3, 4, 5, 6, 7]
      .map((i) =>
        i % 2 === 0
          ? `<rect x="0" y="${i * 65}" width="${W}" height="65" fill="rgba(255,255,255,0.022)"/>`
          : ''
      )
      .join('')}

    <!-- Subtle fairway bunkers (visual depth cues outside the target corridor) -->
    <path d="M 52 355 Q 35 320 65 305 Q 92 296 98 332 Q 102 365 76 376 Q 58 380 52 355 Z"
          fill="url(#${uid}_sand)" stroke="rgba(254, 243, 199, 0.3)" stroke-width="1.2"/>
    <path d="M 358 148 Q 392 146 396 184 Q 398 214 370 218 Q 345 218 344 185 Q 343 152 358 148 Z"
          fill="url(#${uid}_sand)" stroke="rgba(254, 243, 199, 0.3)" stroke-width="1.2"/>

    <!-- Fringe / Apron -->
    <ellipse cx="${cx}" cy="${greenCenterY}" rx="${greenRx + 15}" ry="${greenRy + 15}"
             fill="#146c35" stroke="rgba(134, 239, 172, 0.16)" stroke-width="1.5"/>

    <!-- Putting Green Surface -->
    <ellipse cx="${cx}" cy="${greenCenterY}" rx="${greenRx}" ry="${greenRy}"
             fill="url(#${uid}_gr)" stroke="#86efac" stroke-width="2" stroke-opacity="0.58"/>

    <!-- Green mowing stripes (clipped to green) -->
    <g clip-path="url(#${uid}_greenClip)">
      ${[-4, -2, 0, 2, 4]
        .map(
          (k) =>
            `<rect x="${cx + k * 28 - 14}" y="${backEdgeY}" width="28" height="${greenRy * 2}" fill="rgba(255,255,255,0.045)"/>`
        )
        .join('')}
    </g>

    <!-- Target Centerline -->
    <line x1="${cx}" y1="24" x2="${cx}" y2="${H - 24}" stroke="rgba(255,255,255,0.12)" stroke-dasharray="4,5" stroke-width="1"/>
  `;

  // Yardage grid lines relative to pin (every 5 yards)
  for (let offset = -30; offset <= 30; offset += 5) {
    if (offset === 0) continue;
    const y = pinY - offset * pxPerYard;
    if (y > 38 && y < H - 38) {
      const absCarry = stats.hasData ? Math.round(stats.avg + offset) : null;
      svg += `
        <line x1="48" y1="${y}" x2="${W - 44}" y2="${y}" stroke="rgba(255,255,255,0.13)" stroke-dasharray="3,4" stroke-width="1"/>
        <text x="42" y="${y + 3.5}" fill="rgba(226,232,240,0.68)" font-size="10" font-family="ui-monospace, monospace" text-anchor="end">
          ${absCarry !== null ? `${absCarry}y` : `${offset > 0 ? '+' : ''}${offset}y`}
        </text>
        <text x="${W - 38}" y="${y + 3.5}" fill="rgba(148,163,184,0.55)" font-size="9.5" text-anchor="start">
          ${offset > 0 ? `+${offset}` : offset}
        </text>
      `;
    }
  }

  // Front & Back Edge labels with exact yardages
  const backCarryLabel = stats.hasData
    ? `BACK EDGE · ${(stats.avg + greenMetrics.backOffset).toFixed(0)}y (+${greenMetrics.backOffset}y)`
    : `BACK EDGE (+${greenMetrics.backOffset}y)`;
  const frontCarryLabel = stats.hasData
    ? `FRONT EDGE · ${(stats.avg + greenMetrics.frontOffset).toFixed(0)}y (${greenMetrics.frontOffset}y)`
    : `FRONT EDGE (${greenMetrics.frontOffset}y)`;

  svg += `
    <text x="${cx}" y="${backEdgeY - 22}" fill="#cbd5e1" font-size="10.5" font-weight="600" letter-spacing="0.04em" text-anchor="middle">${backCarryLabel}</text>
    <text x="${cx}" y="${frontEdgeY + 30}" fill="#cbd5e1" font-size="10.5" font-weight="600" letter-spacing="0.04em" text-anchor="middle">${frontCarryLabel}</text>
    <text x="${cx}" y="${H - 12}" fill="rgba(148,163,184,0.55)" font-size="10" text-anchor="middle">▲ APPROACH DIRECTION (FROM TEE / FAIRWAY)</text>
  `;

  if (stats.hasData) {
    const minY = pinY - (stats.min - stats.avg) * pxPerYard;
    const maxY = pinY - (stats.max - stats.avg) * pxPerYard;
    const q1Y = pinY - (stats.q1 - stats.avg) * pxPerYard;
    const q3Y = pinY - (stats.q3 - stats.avg) * pxPerYard;

    const zoneTop = Math.max(30, Math.min(H - 34, maxY));
    const zoneBottom = Math.max(30, Math.min(H - 34, minY));
    const zoneHeight = Math.max(8, zoneBottom - zoneTop);

    const iqrTop = Math.max(30, Math.min(H - 34, q3Y));
    const iqrBottom = Math.max(30, Math.min(H - 34, q1Y));
    const iqrHeight = Math.max(4, iqrBottom - iqrTop);

    // Full Playing Window (Min -> Max)
    svg += `
      <rect x="${cx - 78}" y="${zoneTop}" width="156" height="${zoneHeight}" rx="16"
            fill="${clubColor}" fill-opacity="0.20" stroke="${clubColor}" stroke-width="2"/>

      <!-- Core 50% IQR Window -->
      <rect x="${cx - 56}" y="${iqrTop}" width="112" height="${iqrHeight}" rx="10"
            fill="${clubColor}" fill-opacity="0.22" stroke="${clubColor}" stroke-opacity="0.7" stroke-dasharray="3,2" stroke-width="1.2"/>

      <!-- Playing Max Line & Pill -->
      <line x1="${cx - 86}" y1="${zoneTop}" x2="${cx + 86}" y2="${zoneTop}" stroke="#86efac" stroke-width="2"/>
      <g transform="translate(${cx + 90}, ${zoneTop - 11})">
        <rect x="0" y="0" width="84" height="22" rx="5" fill="#0f172a" fill-opacity="0.94" stroke="#86efac" stroke-width="1.2"/>
        <text x="42" y="14.5" fill="#86efac" font-size="10.5" font-weight="700" text-anchor="middle">Max ${stats.max}y</text>
      </g>

      <!-- Playing Min Line & Pill -->
      <line x1="${cx - 86}" y1="${zoneBottom}" x2="${cx + 86}" y2="${zoneBottom}" stroke="#fca5a5" stroke-width="2"/>
      <g transform="translate(${cx + 90}, ${zoneBottom - 11})">
        <rect x="0" y="0" width="84" height="22" rx="5" fill="#0f172a" fill-opacity="0.94" stroke="#fca5a5" stroke-width="1.2"/>
        <text x="42" y="14.5" fill="#fca5a5" font-size="10.5" font-weight="700" text-anchor="middle">Min ${stats.min}y</text>
      </g>
    `;

    // Outliers (faded hollow red X markers, clamped cleanly if far off-green)
    if (showOutliers && stats.outliers.length > 0) {
      stats.outliers.forEach((val, idx) => {
        const rawY = pinY - (val - stats.avg) * pxPerYard;
        const clamped = rawY < 26 || rawY > H - 28;
        const sy = Math.max(28, Math.min(H - 30, rawY));
        const jx = deterministicJitter(idx + 3, stats.outliers.length, 88);
        const sx = cx + jx;
        const delta = (val - stats.avg).toFixed(1);
        svg += `
          <g class="shot-dot outlier-dot" opacity="${clamped ? 0.72 : 0.85}">
            <title>Outlier (excluded): ${val} yds (${delta > 0 ? '+' : ''}${delta}y vs avg)${clamped ? ' — off scale' : ''}</title>
            <circle cx="${sx}" cy="${sy}" r="5.5" fill="rgba(248, 113, 113, 0.16)" stroke="#f87171" stroke-width="1.4" stroke-dasharray="2,1.5"/>
            <line x1="${sx - 2.6}" y1="${sy - 2.6}" x2="${sx + 2.6}" y2="${sy + 2.6}" stroke="#f87171" stroke-width="1.4"/>
            <line x1="${sx + 2.6}" y1="${sy - 2.6}" x2="${sx - 2.6}" y2="${sy + 2.6}" stroke="#f87171" stroke-width="1.4"/>
          </g>
        `;
      });
    }

    // Kept Shots (crisp golf ball dots)
    stats.kept.forEach((val, idx) => {
      const sy = Math.max(26, Math.min(H - 28, pinY - (val - stats.avg) * pxPerYard));
      const jx = deterministicJitter(idx, stats.kept.length, 64);
      const sx = cx + jx;
      const rel = val - stats.avg;
      const onGreen = rel >= greenMetrics.frontOffset && rel <= greenMetrics.backOffset;
      const deltaStr = `${rel >= 0 ? '+' : ''}${rel.toFixed(1)}y`;
      svg += `
        <g class="shot-dot">
          <title>${escapeHtml(club.name)}: ${val} yds (${deltaStr} vs avg) · ${onGreen ? 'On Green' : 'Off Green'}</title>
          <circle cx="${sx}" cy="${sy}" r="5" fill="#ffffff" stroke="${onGreen ? '#0f172a' : '#f59e0b'}" stroke-width="1.8"/>
          <circle cx="${sx}" cy="${sy}" r="2" fill="${clubColor}"/>
        </g>
      `;
    });
  }

  // Pin & Target Line (Cleaned Avg)
  svg += `
    <line x1="${cx - 94}" y1="${pinY}" x2="${cx + 94}" y2="${pinY}" stroke="#fbbf24" stroke-width="2" stroke-dasharray="5,3"/>
    <circle cx="${cx}" cy="${pinY}" r="5.5" fill="#0f172a" stroke="#fbbf24" stroke-width="2"/>
    <line x1="${cx}" y1="${pinY}" x2="${cx}" y2="${pinY - 34}" stroke="#f8fafc" stroke-width="2" stroke-linecap="round"/>
    <polygon points="${cx},${pinY - 34} ${cx + 22},${pinY - 27} ${cx},${pinY - 20}" fill="#ef4444"/>
  `;

  if (stats.hasData) {
    svg += `
      <g transform="translate(${cx - 178}, ${pinY - 12})">
        <rect x="0" y="0" width="84" height="24" rx="5" fill="#0f172a" fill-opacity="0.96" stroke="#fbbf24" stroke-width="1.5"/>
        <text x="42" y="15.5" fill="#fbbf24" font-size="11" font-weight="700" text-anchor="middle">Avg ${stats.avg.toFixed(1)}y</text>
      </g>
    `;
  } else {
    svg += `
      <rect x="${cx - 124}" y="${pinY + 18}" width="248" height="34" rx="8" fill="rgba(15,23,42,0.9)" stroke="#334155"/>
      <text x="${cx}" y="${pinY + 39}" fill="#e2e8f0" font-size="12" text-anchor="middle">Add carry distances to plot on green</text>
    `;
  }

  return `<svg viewBox="0 0 ${W} ${H}" class="detailed-green-svg" xmlns="http://www.w3.org/2000/svg">${svg}</svg>`;
}

/**
 * Render a compact miniature green SVG for the "All Greens" grid view.
 */
export function buildMiniGreenSvg(club, stats, settings) {
  const W = 220;
  const H = 216;
  const cx = W / 2;
  const greenCenterY = 108;

  const greenDepth = settings.greenDepth || 30;
  const pinPosition = settings.pinPosition || 'middle';

  const targetGreenHeightPx = 136;
  const pxPerYard = targetGreenHeightPx / greenDepth;
  const greenRy = targetGreenHeightPx / 2;
  const greenRx = 62;

  let pinOffsetFromCenterY = 0;
  if (pinPosition === 'front') pinOffsetFromCenterY = greenRy * 0.5;
  if (pinPosition === 'back') pinOffsetFromCenterY = -greenRy * 0.5;
  const pinY = greenCenterY + pinOffsetFromCenterY;

  const clubColor = club.color || '#38bdf8';
  const uid = `mg_${club.id.replace(/[^a-zA-Z0-9]/g, '')}`;

  let svg = `
    <defs>
      <radialGradient id="${uid}_fw" cx="50%" cy="50%" r="72%">
        <stop offset="0%" stop-color="#14532d"/>
        <stop offset="100%" stop-color="#071d10"/>
      </radialGradient>
      <radialGradient id="${uid}_gr" cx="50%" cy="46%" r="58%">
        <stop offset="0%" stop-color="#22c55e"/>
        <stop offset="85%" stop-color="#16a34a"/>
        <stop offset="100%" stop-color="#15803d"/>
      </radialGradient>
    </defs>

    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#${uid}_fw)"/>
    <!-- Subtle mowing bands -->
    <rect x="0" y="0" width="${W}" height="36" fill="rgba(255,255,255,0.02)"/>
    <rect x="0" y="72" width="${W}" height="36" fill="rgba(255,255,255,0.02)"/>
    <rect x="0" y="144" width="${W}" height="36" fill="rgba(255,255,255,0.02)"/>

    <!-- Fringe & Green -->
    <ellipse cx="${cx}" cy="${greenCenterY}" rx="${greenRx + 9}" ry="${greenRy + 9}" fill="#146c35" stroke="rgba(134,239,172,0.16)" stroke-width="1"/>
    <ellipse cx="${cx}" cy="${greenCenterY}" rx="${greenRx}" ry="${greenRy}" fill="url(#${uid}_gr)" stroke="#86efac" stroke-width="1.5" stroke-opacity="0.55"/>

    <!-- +/- 10y guides -->
    ${[-10, 10]
      .map((off) => {
        const y = pinY - off * pxPerYard;
        if (y < 14 || y > H - 14) return '';
        return `<line x1="22" y1="${y}" x2="${W - 22}" y2="${y}" stroke="rgba(255,255,255,0.13)" stroke-dasharray="2,3" stroke-width="1"/>`;
      })
      .join('')}
  `;

  if (stats.hasData) {
    const maxY = Math.max(12, Math.min(H - 12, pinY - (stats.max - stats.avg) * pxPerYard));
    const minY = Math.max(12, Math.min(H - 12, pinY - (stats.min - stats.avg) * pxPerYard));
    const q3Y = Math.max(12, Math.min(H - 12, pinY - (stats.q3 - stats.avg) * pxPerYard));
    const q1Y = Math.max(12, Math.min(H - 12, pinY - (stats.q1 - stats.avg) * pxPerYard));

    const zoneH = Math.max(6, minY - maxY);
    const iqrH = Math.max(3, q1Y - q3Y);

    svg += `
      <!-- Dispersion window -->
      <rect x="${cx - 42}" y="${maxY}" width="84" height="${zoneH}" rx="10"
            fill="${clubColor}" fill-opacity="0.26" stroke="${clubColor}" stroke-width="1.6"/>
      <!-- IQR core -->
      <rect x="${cx - 28}" y="${q3Y}" width="56" height="${iqrH}" rx="6"
            fill="${clubColor}" fill-opacity="0.28"/>
      <!-- Max & Min ticks -->
      <line x1="${cx - 46}" y1="${maxY}" x2="${cx + 46}" y2="${maxY}" stroke="#86efac" stroke-width="1.5"/>
      <line x1="${cx - 46}" y1="${minY}" x2="${cx + 46}" y2="${minY}" stroke="#fca5a5" stroke-width="1.5"/>
    `;

    // Mini shot dots
    stats.kept.forEach((val, idx) => {
      const sy = Math.max(12, Math.min(H - 12, pinY - (val - stats.avg) * pxPerYard));
      const jx = deterministicJitter(idx, stats.kept.length, 36);
      svg += `<circle cx="${cx + jx}" cy="${sy}" r="3.1" fill="#ffffff" stroke="#0f172a" stroke-width="1.1"/>`;
    });

    // Edge yardage tags
    svg += `
      <text x="${W - 8}" y="${maxY + 3}" fill="#86efac" font-size="9" font-weight="700" text-anchor="end">${stats.max}y</text>
      <text x="${W - 8}" y="${minY + 3}" fill="#fca5a5" font-size="9" font-weight="700" text-anchor="end">${stats.min}y</text>
    `;
  } else {
    svg += `<text x="${cx}" y="${greenCenterY + 26}" fill="#cbd5e1" font-size="10" text-anchor="middle">No shots</text>`;
  }

  // Pin & Average line
  svg += `
    <line x1="${cx - 48}" y1="${pinY}" x2="${cx + 48}" y2="${pinY}" stroke="#fbbf24" stroke-width="1.4" stroke-dasharray="3,2"/>
    <circle cx="${cx}" cy="${pinY}" r="3.4" fill="#0f172a" stroke="#fbbf24" stroke-width="1.4"/>
    <line x1="${cx}" y1="${pinY}" x2="${cx}" y2="${pinY - 19}" stroke="#fff" stroke-width="1.4"/>
    <polygon points="${cx},${pinY - 19} ${cx + 12},${pinY - 15} ${cx},${pinY - 11}" fill="#ef4444"/>
  `;

  return `<svg viewBox="0 0 ${W} ${H}" class="mini-green-svg" xmlns="http://www.w3.org/2000/svg">${svg}</svg>`;
}

/**
 * Render the All-Greens Grid showing each club separately on its own green card.
 */
export function renderAllGreensGrid(container, analyzedBag, settings, selectedClubId, onSelectClub) {
  if (!container) return;

  const greenDepth = settings.greenDepth || 30;
  const pinPosition = settings.pinPosition || 'middle';

  container.innerHTML = '';

  analyzedBag.forEach(({ club, stats }) => {
    const gm = computeGreenMetrics(stats, greenDepth, pinPosition);
    const card = document.createElement('article');
    card.className = `mini-green-card${club.id === selectedClubId ? ' is-selected' : ''}`;
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', `Inspect ${club.name} on green`);

    let hitBadgeClass = 'badge-muted';
    let hitLabel = 'No data';
    if (stats.hasData) {
      if (gm.hitPct >= 90) hitBadgeClass = 'badge-good';
      else if (gm.hitPct >= 70) hitBadgeClass = 'badge-warn';
      else hitBadgeClass = 'badge-danger';
      hitLabel = `${gm.hitPct}% Green`;
    }

    card.innerHTML = `
      <div class="mini-card-head">
        <div class="mini-club-id">
          <span class="club-pill" style="background:${club.color}22; border-color:${club.color}; color:${club.color}">
            ${escapeHtml(club.shortName)}
          </span>
          <div class="mini-club-titles">
            <h3 class="mini-club-name" title="${escapeHtml(club.name)}">${escapeHtml(club.name)}</h3>
            <span class="mini-shot-count">${stats.hasData ? `${stats.kept.length} kept${stats.outliers.length ? ` · ${stats.outliers.length} cut` : ''}` : '0 shots'}</span>
          </div>
        </div>
        <span class="status-badge ${hitBadgeClass}">${hitLabel}</span>
      </div>

      <div class="mini-svg-wrap">
        ${buildMiniGreenSvg(club, stats, settings)}
      </div>

      <div class="mini-card-stats">
        <div class="mini-stat">
          <span class="k">Min</span>
          <span class="v short-val">${stats.hasData ? stats.min : '—'}</span>
        </div>
        <div class="mini-stat">
          <span class="k">Avg</span>
          <span class="v avg-val" style="color:${club.color}">${stats.hasData ? stats.avg.toFixed(1) : '—'}</span>
        </div>
        <div class="mini-stat">
          <span class="k">Max</span>
          <span class="v long-val">${stats.hasData ? stats.max : '—'}</span>
        </div>
        <div class="mini-stat">
          <span class="k">Spread</span>
          <span class="v">${stats.hasData ? `${stats.spread.toFixed(0)}y` : '—'}</span>
        </div>
      </div>
    `;

    card.addEventListener('click', () => onSelectClub(club.id));
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onSelectClub(club.id);
      }
    });

    container.appendChild(card);
  });
}
