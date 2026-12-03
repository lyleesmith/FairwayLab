// Driving Range All-Clubs Visualizer & Overlap Analyzer
import { analyzeBagGapping } from './stats.js';

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Determine clean yardage axis bounds based on visible clubs with data.
 */
function getAxisBounds(items) {
  const withData = items.filter((it) => it.stats.hasData);
  if (!withData.length) return { minAxis: 50, maxAxis: 300 };

  let lo = Infinity;
  let hi = -Infinity;
  withData.forEach(({ stats }) => {
    if (stats.min < lo) lo = stats.min;
    if (stats.max > hi) hi = stats.max;
  });

  const minAxis = Math.max(0, Math.floor((lo - 15) / 25) * 25);
  const maxAxis = Math.max(minAxis + 75, Math.ceil((hi + 15) / 25) * 25);
  return { minAxis, maxAxis };
}

/**
 * Render the Horizontal Gapping Lanes + Yard-by-Yard Overlap Heatmap Rail SVG.
 */
function buildLanesRangeSvg(orderedItems, pairs, settings, hoveredClubId) {
  const showShots = settings.rangeShowShots !== false;
  const showOverlaps = settings.rangeShowOverlaps !== false;

  const { minAxis, maxAxis } = getAxisBounds(orderedItems);
  const spanYds = Math.max(1, maxAxis - minAxis);

  const W = 1040;
  const padLeft = 112;
  const padRight = 36;
  const padTop = 44;
  const rowH = 38;
  const heatRailH = 44;
  const padBottom = 26;
  const chartW = W - padLeft - padRight;
  const rowsAreaH = Math.max(1, orderedItems.length) * rowH;
  const H = padTop + rowsAreaH + 22 + heatRailH + padBottom;

  const xOf = (yds) => padLeft + ((yds - minAxis) / spanYds) * chartW;

  // Yardage grid ticks every 25 yards (or 10 if zoomed tight)
  const step = spanYds <= 100 ? 10 : 25;
  const ticks = [];
  for (let y = Math.ceil(minAxis / step) * step; y <= maxAxis; y += step) {
    ticks.push(y);
  }

  // Coverage density per 1-yard bucket across visible clubs with data
  const activeWithData = orderedItems.filter((it) => it.stats.hasData);
  const bucketStart = Math.floor(minAxis);
  const bucketEnd = Math.ceil(maxAxis);
  const coverage = [];
  for (let yd = bucketStart; yd < bucketEnd; yd++) {
    let count = 0;
    const clubsHere = [];
    for (const item of activeWithData) {
      if (yd + 0.5 >= item.stats.min && yd + 0.5 <= item.stats.max) {
        count++;
        clubsHere.push(item.club.shortName);
      }
    }
    coverage.push({ yd, count, clubsHere });
  }

  let svg = `
    <defs>
      <linearGradient id="rangeTurfBg" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#0b2f1a"/>
        <stop offset="50%" stop-color="#114225"/>
        <stop offset="100%" stop-color="#0b2f1a"/>
      </linearGradient>
      <pattern id="overlapHatch" width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
        <rect width="8" height="8" fill="rgba(245, 158, 11, 0.22)"/>
        <line x1="0" y1="0" x2="0" y2="8" stroke="rgba(251, 113, 133, 0.72)" stroke-width="2.2"/>
      </pattern>
    </defs>

    <!-- Range Turf Background -->
    <rect x="0" y="0" width="${W}" height="${H}" rx="12" fill="#0b1526"/>
    <rect x="${padLeft}" y="${padTop}" width="${chartW}" height="${rowsAreaH}" rx="8" fill="url(#rangeTurfBg)" stroke="rgba(134, 239, 172, 0.16)" stroke-width="1"/>

    <!-- Alternating Range Mowing Stripes (every 25y) -->
    ${ticks
      .map((t, idx) => {
        if (idx % 2 !== 0) return '';
        const x1 = xOf(t);
        const x2 = xOf(Math.min(maxAxis, t + step));
        return `<rect x="${x1}" y="${padTop}" width="${Math.max(0, x2 - x1)}" height="${rowsAreaH}" fill="rgba(255,255,255,0.025)"/>`;
      })
      .join('')}

    <!-- Tee Box Marker on Left -->
    <rect x="${padLeft - 8}" y="${padTop}" width="6" height="${rowsAreaH}" rx="3" fill="#22c55e" fill-opacity="0.45"/>

    <!-- Top Axis Yardage Labels & Vertical Gridlines -->
    ${ticks
      .map((t) => {
        const x = xOf(t);
        const isMajor = t % 50 === 0;
        return `
          <line x1="${x}" y1="${padTop}" x2="${x}" y2="${padTop + rowsAreaH}"
                stroke="${isMajor ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.09)'}"
                stroke-dasharray="${isMajor ? '4,3' : '2,4'}" stroke-width="1"/>
          <text x="${x}" y="${padTop - 12}" fill="${isMajor ? '#f8fafc' : '#94a3b8'}"
                font-size="${isMajor ? '11.5' : '10.5'}" font-weight="${isMajor ? '700' : '500'}"
                font-family="ui-monospace, monospace" text-anchor="middle">${t}y</text>
          ${
            isMajor
              ? `<circle cx="${x}" cy="${padTop - 27}" r="3" fill="#fbbf24" fill-opacity="0.7"/>`
              : ''
          }
        `;
      })
      .join('')}
  `;

  // Row separators
  orderedItems.forEach((item, idx) => {
    const rowY = padTop + idx * rowH;
    if (idx > 0) {
      svg += `<line x1="${padLeft}" y1="${rowY}" x2="${padLeft + chartW}" y2="${rowY}" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>`;
    }
  });

  // Adjacent Overlap Ribbons (drawn underneath club bars so overlaps glow between lanes)
  if (showOverlaps) {
    pairs.forEach((pair) => {
      if (!pair.hasOverlap) return;
      const x1 = xOf(pair.overlapStart);
      const x2 = xOf(pair.overlapEnd);
      const w = Math.max(4, x2 - x1);
      const topRowY = padTop + Math.min(pair.indexA, pair.indexB) * rowH + 6;
      const botRowY = padTop + Math.max(pair.indexA, pair.indexB) * rowH + rowH - 6;
      const midY = (topRowY + botRowY) / 2;
      const midX = (x1 + x2) / 2;

      svg += `
        <g class="overlap-ribbon">
          <title>Overlap between ${escapeHtml(pair.longer.club.shortName)} &amp; ${escapeHtml(pair.shorter.club.shortName)}: ${pair.overlapYds.toFixed(1)} yds (${pair.overlapStart}y – ${pair.overlapEnd}y)</title>
          <rect x="${x1}" y="${topRowY}" width="${w}" height="${botRowY - topRowY}" rx="4"
                fill="url(#overlapHatch)" stroke="#fb7185" stroke-width="1.3" stroke-dasharray="3,2"/>
          <g transform="translate(${midX}, ${midY})">
            <rect x="-32" y="-9" width="64" height="18" rx="9" fill="#450a0a" stroke="#fb7185" stroke-width="1.1"/>
            <text x="0" y="3.5" fill="#fecdd3" font-size="9.5" font-weight="700" text-anchor="middle">⚡ ${pair.overlapYds.toFixed(1)}y</text>
          </g>
        </g>
      `;
    });
  }

  // Draw each club lane
  orderedItems.forEach((item, idx) => {
    const { club, stats } = item;
    const cy = padTop + idx * rowH + rowH / 2;
    const isDimmed = hoveredClubId && hoveredClubId !== club.id;
    const isHovered = hoveredClubId === club.id;

    svg += `<g class="range-club-row" data-club-id="${escapeHtml(club.id)}" opacity="${isDimmed ? 0.35 : 1}" style="cursor:pointer;">`;

    // Left Club Label Badge
    svg += `
      <rect x="10" y="${cy - 12}" width="88" height="24" rx="6"
            fill="${isHovered ? club.color + '33' : '#162236'}"
            stroke="${isHovered ? club.color : '#334155'}" stroke-width="${isHovered ? 1.6 : 1}"/>
      <circle cx="23" cy="${cy}" r="4.5" fill="${club.color}"/>
      <text x="34" y="${cy + 4}" fill="#f8fafc" font-size="11.5" font-weight="700">${escapeHtml(club.shortName)}</text>
      <text x="92" y="${cy + 3.5}" fill="#94a3b8" font-size="10" font-family="ui-monospace, monospace" text-anchor="end">
        ${stats.hasData ? `${stats.avg.toFixed(0)}y` : '—'}
      </text>
    `;

    if (stats.hasData) {
      const xMin = xOf(stats.min);
      const xMax = xOf(stats.max);
      const xQ1 = xOf(stats.q1);
      const xQ3 = xOf(stats.q3);
      const xAvg = xOf(stats.avg);
      const barW = Math.max(8, xMax - xMin);
      const iqrW = Math.max(4, xQ3 - xQ1);

      // Subtle hover highlight strip across lane
      if (isHovered) {
        svg += `<rect x="${padLeft}" y="${cy - rowH / 2 + 1}" width="${chartW}" height="${rowH - 2}" fill="${club.color}" fill-opacity="0.08"/>`;
      }

      // Full Playing Window Capsule (Min -> Max)
      svg += `
        <rect x="${xMin}" y="${cy - 10}" width="${barW}" height="20" rx="10"
              fill="${club.color}" fill-opacity="0.28" stroke="${club.color}" stroke-width="${isHovered ? 2.2 : 1.6}"/>
        <!-- Core IQR Band -->
        <rect x="${xQ1}" y="${cy - 6.5}" width="${iqrW}" height="13" rx="6.5"
              fill="${club.color}" fill-opacity="0.45"/>
      `;

      // Individual kept shots
      if (showShots) {
        stats.kept.forEach((shotVal, sIdx) => {
          const sx = xOf(shotVal);
          const jitterY = ((sIdx % 3) - 1) * 3.5;
          svg += `<circle cx="${sx}" cy="${cy + jitterY}" r="2.8" fill="#ffffff" fill-opacity="0.92" stroke="#0f172a" stroke-width="0.9"/>`;
        });
      }

      // Cleaned Avg Diamond Marker
      svg += `
        <polygon points="${xAvg},${cy - 7} ${xAvg + 5.5},${cy} ${xAvg},${cy + 7} ${xAvg - 5.5},${cy}"
                 fill="#fbbf24" stroke="#0f172a" stroke-width="1.3"/>
      `;

      // Right-hand min-max label if room
      const labelX = Math.min(padLeft + chartW - 4, xMax + 7);
      const anchor = labelX > padLeft + chartW - 58 ? 'end' : 'start';
      const tx = anchor === 'end' ? xMin - 7 : labelX;
      svg += `
        <text x="${tx}" y="${cy + 3.5}" fill="#cbd5e1" font-size="9.5" font-family="ui-monospace, monospace" text-anchor="${anchor}">
          ${stats.min}–${stats.max}y
        </text>
      `;
    } else {
      svg += `<text x="${padLeft + 14}" y="${cy + 4}" fill="#64748b" font-size="10.5" font-style="italic">No carry shots logged</text>`;
    }

    svg += `</g>`;
  });

  // Coverage & Overlap Heatmap Rail at Bottom
  const railTop = padTop + rowsAreaH + 22;
  svg += `
    <text x="${padLeft - 10}" y="${railTop + 15}" fill="#cbd5e1" font-size="10.5" font-weight="700" text-anchor="end">OVERLAP</text>
    <text x="${padLeft - 10}" y="${railTop + 28}" fill="#94a3b8" font-size="9.5" text-anchor="end">HEATMAP</text>
    <rect x="${padLeft}" y="${railTop}" width="${chartW}" height="${heatRailH - 12}" rx="6" fill="#0f172a" stroke="#334155" stroke-width="1"/>
  `;

  coverage.forEach((b) => {
    const bx = xOf(b.yd);
    const bw = Math.max(1.2, xOf(b.yd + 1) - bx + 0.4);
    let fill = 'rgba(51, 65, 85, 0.25)';
    if (b.count === 1) fill = 'rgba(34, 197, 94, 0.55)';
    else if (b.count === 2) fill = 'rgba(245, 158, 11, 0.85)';
    else if (b.count >= 3) fill = 'rgba(244, 63, 94, 0.92)';

    const tip =
      b.count === 0
        ? `${b.yd} yds: No club window covers this yardage (Gap)`
        : `${b.yd} yds: Covered by ${b.count} club${b.count > 1 ? 's' : ''} (${b.clubsHere.join(', ')})`;

    svg += `
      <rect x="${bx}" y="${railTop + 2}" width="${bw}" height="${heatRailH - 16}" fill="${fill}">
        <title>${escapeHtml(tip)}</title>
      </rect>
    `;
  });

  // Mini legend inside bottom rail margin
  const legY = railTop + heatRailH + 6;
  svg += `
    <g transform="translate(${padLeft}, ${legY})">
      <rect x="0" y="-8" width="10" height="8" rx="2" fill="rgba(51, 65, 85, 0.5)"/>
      <text x="15" y="-1" fill="#94a3b8" font-size="9.5">Gap (0 clubs)</text>

      <rect x="108" y="-8" width="10" height="8" rx="2" fill="rgba(34, 197, 94, 0.65)"/>
      <text x="123" y="-1" fill="#94a3b8" font-size="9.5">Clean Coverage (1 club)</text>

      <rect x="268" y="-8" width="10" height="8" rx="2" fill="rgba(245, 158, 11, 0.9)"/>
      <text x="283" y="-1" fill="#fbbf24" font-size="9.5" font-weight="600">2-Club Overlap</text>

      <rect x="392" y="-8" width="10" height="8" rx="2" fill="rgba(244, 63, 94, 0.92)"/>
      <text x="407" y="-1" fill="#fda4af" font-size="9.5" font-weight="600">3+ Club Overlap</text>
    </g>
  `;

  return `<svg viewBox="0 0 ${W} ${H}" class="range-svg range-svg-lanes" xmlns="http://www.w3.org/2000/svg">${svg}</svg>`;
}

/**
 * Prevent vertical label collisions in a side callout column (top-to-bottom sorted by y).
 */
function resolveLabelCollisions(entries, minGap, minY, maxY) {
  if (!entries.length) return entries;
  const sorted = [...entries].sort((a, b) => a.targetY - b.targetY);
  sorted.forEach((e) => {
    e.labelY = Math.max(minY, Math.min(maxY, e.targetY));
  });
  // Push down overlapping labels
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].labelY < sorted[i - 1].labelY + minGap) {
      sorted[i].labelY = sorted[i - 1].labelY + minGap;
    }
  }
  // If pushed past bottom, shift back up smoothly
  if (sorted[sorted.length - 1].labelY > maxY) {
    sorted[sorted.length - 1].labelY = maxY;
    for (let i = sorted.length - 2; i >= 0; i--) {
      if (sorted[i].labelY > sorted[i + 1].labelY - minGap) {
        sorted[i].labelY = sorted[i + 1].labelY - minGap;
      }
    }
  }
  return sorted;
}

/**
 * Render the Top-Down Driving Range Fairway View:
 * All clubs stacked vertically down a central mowed fairway corridor so overlaps sit directly on top of each other.
 */
function buildFieldRangeSvg(orderedItems, pairs, settings, hoveredClubId) {
  const showShots = settings.rangeShowShots !== false;
  const showOverlaps = settings.rangeShowOverlaps !== false;

  const { minAxis, maxAxis } = getAxisBounds(orderedItems);
  const fieldMin = Math.max(0, minAxis - 20);
  const fieldMax = maxAxis + 12;
  const spanYds = Math.max(50, fieldMax - fieldMin);

  const W = 940;
  const H = 760;
  const cx = W / 2;
  const teeY = H - 38;
  const topY = 34;
  const usableH = teeY - topY - 26;

  const yOf = (yds) => teeY - 20 - ((yds - fieldMin) / spanYds) * usableH;

  // Central Fairway Corridor geometry (narrower at tee, gently widens downrange)
  const fwHalfBottom = 96;
  const fwHalfTop = 148;
  const fwHalfAtY = (y) => {
    const t = Math.max(0, Math.min(1, (teeY - y) / (teeY - topY)));
    return fwHalfBottom + t * (fwHalfTop - fwHalfBottom);
  };

  // Yardage grid every 25 yards
  const step = spanYds <= 110 ? 10 : 25;
  const yardLines = [];
  for (let y = Math.ceil(fieldMin / step) * step; y <= fieldMax; y += step) {
    if (y > 0) yardLines.push(y);
  }

  let svg = `
    <defs>
      <radialGradient id="roughBg" cx="50%" cy="60%" r="75%">
        <stop offset="0%" stop-color="#0b2917"/>
        <stop offset="100%" stop-color="#05130b"/>
      </radialGradient>
      <linearGradient id="fairwayCorridor" x1="0%" y1="100%" x2="0%" y2="0%">
        <stop offset="0%" stop-color="#15803d"/>
        <stop offset="55%" stop-color="#166534"/>
        <stop offset="100%" stop-color="#14532d"/>
      </linearGradient>
      <linearGradient id="fwBunker" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#fde68a" stop-opacity="0.72"/>
        <stop offset="100%" stop-color="#d97706" stop-opacity="0.38"/>
      </linearGradient>
      <pattern id="fieldOverlapHatch" width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
        <rect width="8" height="8" fill="rgba(245, 158, 11, 0.22)"/>
        <line x1="0" y1="0" x2="0" y2="8" stroke="rgba(251, 113, 133, 0.78)" stroke-width="2"/>
      </pattern>
      <clipPath id="fairwayClip">
        <path d="M ${cx - fwHalfBottom} ${teeY}
                 C ${cx - fwHalfBottom - 16} ${teeY - 220}, ${cx - fwHalfTop + 8} ${topY + 210}, ${cx - fwHalfTop} ${topY}
                 Q ${cx} ${topY - 16} ${cx + fwHalfTop} ${topY}
                 C ${cx + fwHalfTop - 8} ${topY + 210}, ${cx + fwHalfBottom + 16} ${teeY - 220}, ${cx + fwHalfBottom} ${teeY} Z"/>
      </clipPath>
    </defs>

    <!-- Outer Rough Backdrop -->
    <rect x="0" y="0" width="${W}" height="${H}" rx="12" fill="url(#roughBg)"/>

    <!-- Subtle decorative rough trees / contours far left & right -->
    <circle cx="52" cy="110" r="34" fill="#071e11" opacity="0.7"/>
    <circle cx="888" cy="145" r="38" fill="#071e11" opacity="0.7"/>
    <circle cx="48" cy="490" r="42" fill="#071e11" opacity="0.6"/>
    <circle cx="894" cy="540" r="36" fill="#071e11" opacity="0.6"/>

    <!-- Fairway Semi-Rough / First Cut Outline -->
    <path d="M ${cx - fwHalfBottom - 16} ${teeY}
             C ${cx - fwHalfBottom - 32} ${teeY - 220}, ${cx - fwHalfTop - 8} ${topY + 210}, ${cx - fwHalfTop - 16} ${topY}
             Q ${cx} ${topY - 26} ${cx + fwHalfTop + 16} ${topY}
             C ${cx + fwHalfTop + 8} ${topY + 210}, ${cx + fwHalfBottom + 32} ${teeY - 220}, ${cx + fwHalfBottom + 16} ${teeY} Z"
          fill="#0f3d21" stroke="rgba(134, 239, 172, 0.14)" stroke-width="1.2"/>

    <!-- Fairway Sculpted Corridor -->
    <path d="M ${cx - fwHalfBottom} ${teeY}
             C ${cx - fwHalfBottom - 16} ${teeY - 220}, ${cx - fwHalfTop + 8} ${topY + 210}, ${cx - fwHalfTop} ${topY}
             Q ${cx} ${topY - 16} ${cx + fwHalfTop} ${topY}
             C ${cx + fwHalfTop - 8} ${topY + 210}, ${cx + fwHalfBottom + 16} ${teeY - 220}, ${cx + fwHalfBottom} ${teeY} Z"
          fill="url(#fairwayCorridor)" stroke="rgba(134, 239, 172, 0.34)" stroke-width="1.5"/>

    <!-- Horizontal Fairway Mowing Stripes (clipped inside fairway) -->
    <g clip-path="url(#fairwayClip)">
      ${Array.from({ length: 18 })
        .map((_, i) =>
          i % 2 === 0
            ? `<rect x="${cx - 190}" y="${topY - 16 + i * 42}" width="380" height="42" fill="rgba(255,255,255,0.032)"/>`
            : ''
        )
        .join('')}
    </g>

    <!-- Subtle Fairway-Side Bunkers (outside the landing zone corridor) -->
    <path d="M ${cx - fwHalfTop - 36} 215 Q ${cx - fwHalfTop - 52} 186 ${cx - fwHalfTop - 24} 174 Q ${cx - fwHalfTop - 4} 174 ${cx - fwHalfTop - 10} 205 Q ${cx - fwHalfTop - 16} 230 ${cx - fwHalfTop - 36} 215 Z"
          fill="url(#fwBunker)" stroke="rgba(254, 243, 199, 0.25)" stroke-width="1"/>
    <path d="M ${cx + fwHalfTop + 10} 395 Q ${cx + fwHalfTop + 34} 388 ${cx + fwHalfTop + 42} 418 Q ${cx + fwHalfTop + 44} 446 ${cx + fwHalfTop + 18} 448 Q ${cx + fwHalfTop + 4} 436 ${cx + fwHalfTop + 10} 395 Z"
          fill="url(#fwBunker)" stroke="rgba(254, 243, 199, 0.25)" stroke-width="1"/>

    <!-- Center Target Line straight down the fairway -->
    <line x1="${cx}" y1="${topY}" x2="${cx}" y2="${teeY - 8}" stroke="rgba(255,255,255,0.18)" stroke-dasharray="5,5" stroke-width="1.2"/>

    <!-- Distance Lines across the fairway -->
    ${yardLines
      .map((yds) => {
        const y = yOf(yds);
        if (y < topY + 6 || y > teeY - 26) return '';
        const hw = fwHalfAtY(y);
        const isMajor = yds % 50 === 0;
        return `
          <path d="M ${cx - hw} ${y + 3} Q ${cx} ${y - 4} ${cx + hw} ${y + 3}"
                fill="none" stroke="${isMajor ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.11)'}"
                stroke-dasharray="${isMajor ? '5,4' : '2,4'}" stroke-width="${isMajor ? 1.2 : 1}"/>
          ${
            isMajor
              ? `
                <rect x="${cx - hw - 44}" y="${y - 9}" width="38" height="18" rx="4" fill="#0f172a" fill-opacity="0.88" stroke="rgba(148,163,184,0.35)"/>
                <text x="${cx - hw - 25}" y="${y + 3.5}" fill="#e2e8f0" font-size="9.5" font-weight="700" font-family="ui-monospace, monospace" text-anchor="middle">${yds}y</text>
                <rect x="${cx + hw + 6}" y="${y - 9}" width="38" height="18" rx="4" fill="#0f172a" fill-opacity="0.88" stroke="rgba(148,163,184,0.35)"/>
                <text x="${cx + hw + 25}" y="${y + 3.5}" fill="#e2e8f0" font-size="9.5" font-weight="700" font-family="ui-monospace, monospace" text-anchor="middle">${yds}y</text>
              `
              : `
                <text x="${cx - hw - 8}" y="${y + 3}" fill="rgba(148,163,184,0.55)" font-size="8.5" font-family="ui-monospace, monospace" text-anchor="end">${yds}y</text>
              `
          }
        `;
      })
      .join('')}

    <!-- Tee Box at Bottom of Fairway -->
    <rect x="${cx - 64}" y="${teeY - 6}" width="128" height="24" rx="6" fill="#1e293b" stroke="#475569" stroke-width="1.5"/>
    <circle cx="${cx - 34}" cy="${teeY + 6}" r="3.2" fill="#f8fafc"/>
    <circle cx="${cx + 34}" cy="${teeY + 6}" r="3.2" fill="#f8fafc"/>
    <text x="${cx}" y="${teeY + 9.5}" fill="#cbd5e1" font-size="9.5" font-weight="700" letter-spacing="0.08em" text-anchor="middle">TEE BOX</text>
  `;

  // Compute tight, fairway-centered positions & alternating left/right callout columns
  const withDataItems = [];
  const leftLabels = [];
  const rightLabels = [];

  orderedItems.forEach((item, idx) => {
    if (!item.stats.hasData) return;
    // Slight alternating offset (±16px) around the fairway centerline so adjacent ellipses
    // sit directly stacked on the fairway AND remain visually distinct where they overlap.
    const side = idx % 2 === 0 ? -1 : 1;
    const clubX = cx + side * 16;
    const avgY = yOf(item.stats.avg);
    const entry = { item, idx, side, clubX, targetY: avgY, labelY: avgY };
    withDataItems.push(entry);
    if (side < 0) leftLabels.push(entry);
    else rightLabels.push(entry);
  });

  resolveLabelCollisions(leftLabels, 36, topY + 14, teeY - 34);
  resolveLabelCollisions(rightLabels, 36, topY + 14, teeY - 34);

  // Direct Overlap Bands inside the Fairway Corridor (drawn behind club ellipses)
  if (showOverlaps) {
    pairs.forEach((pair) => {
      if (!pair.hasOverlap) return;
      const yTop = yOf(pair.overlapEnd);
      const yBot = yOf(pair.overlapStart);
      const h = Math.max(6, yBot - yTop);
      const midY = (yTop + yBot) / 2;
      const bandHalfW = Math.min(fwHalfAtY(midY) - 10, 74);

      svg += `
        <g class="overlap-ribbon">
          <title>Overlap: ${escapeHtml(pair.longer.club.shortName)} &amp; ${escapeHtml(pair.shorter.club.shortName)} share ${pair.overlapYds.toFixed(1)} yds (${pair.overlapStart}y–${pair.overlapEnd}y)</title>
          <rect x="${cx - bandHalfW}" y="${yTop}" width="${bandHalfW * 2}" height="${h}" rx="5"
                fill="url(#fieldOverlapHatch)" stroke="#fb7185" stroke-width="1.3" stroke-dasharray="3,2"/>
          <g transform="translate(${cx + bandHalfW - 2}, ${midY})">
            <rect x="-24" y="-8.5" width="48" height="17" rx="8.5" fill="#450a0a" stroke="#fb7185" stroke-width="1"/>
            <text x="0" y="3" fill="#fecdd3" font-size="8.8" font-weight="700" text-anchor="middle">⚡${pair.overlapYds.toFixed(1)}y</text>
          </g>
        </g>
      `;
    });
  }

  // Draw each club's vertically stacked fairway ellipse + shots + side callout pill
  const leftPillX = 16;
  const pillW = 178;
  const rightPillX = W - 16 - pillW;

  withDataItems.forEach(({ item, side, clubX, labelY }) => {
    const { club, stats } = item;
    const isDimmed = hoveredClubId && hoveredClubId !== club.id;
    const isHovered = hoveredClubId === club.id;

    const yMin = yOf(stats.min);
    const yMax = yOf(stats.max);
    const yAvg = yOf(stats.avg);
    const yQ1 = yOf(stats.q1);
    const yQ3 = yOf(stats.q3);

    const ellipseH = Math.max(12, yMin - yMax);
    const ellipseMidY = (yMin + yMax) / 2;
    // Scale lateral ellipse radius subtly with carry distance (wider dispersion for driver, tighter for wedges)
    const rx = Math.max(26, Math.min(48, 22 + (stats.avg / 260) * 24));

    const pillX = side < 0 ? leftPillX : rightPillX;
    const leaderStartX = side < 0 ? pillX + pillW : pillX;
    const leaderElbowX = side < 0 ? cx - fwHalfAtY(yAvg) - 50 : cx + fwHalfAtY(yAvg) + 50;
    const ellipseEdgeX = side < 0 ? clubX - rx : clubX + rx;

    svg += `<g class="range-club-row" data-club-id="${escapeHtml(club.id)}" opacity="${isDimmed ? 0.28 : 1}" style="cursor:pointer;">`;

    // Leader line connecting side callout pill to club landing zone on fairway
    svg += `
      <polyline points="${leaderStartX},${labelY} ${leaderElbowX},${labelY} ${ellipseEdgeX},${yAvg}"
                fill="none" stroke="${club.color}" stroke-opacity="${isHovered ? 0.95 : 0.45}"
                stroke-width="${isHovered ? 1.8 : 1.1}" stroke-dasharray="${isHovered ? 'none' : '3,3'}"/>
    `;

    // Full Playing Window Dispersion Ellipse inside fairway
    svg += `
      <ellipse cx="${clubX}" cy="${ellipseMidY}" rx="${rx}" ry="${ellipseH / 2}"
               fill="${club.color}" fill-opacity="${isHovered ? 0.38 : 0.22}"
               stroke="${club.color}" stroke-width="${isHovered ? 2.4 : 1.7}"/>

      <!-- Core 50% IQR Inner Ellipse -->
      <ellipse cx="${clubX}" cy="${(yQ1 + yQ3) / 2}" rx="${rx * 0.62}" ry="${Math.max(4, (yQ1 - yQ3) / 2)}"
               fill="${club.color}" fill-opacity="0.32"/>
    `;

    // Individual kept shots clustered tightly inside ellipse
    if (showShots) {
      stats.kept.forEach((val, sIdx) => {
        const sy = yOf(val);
        const jx = (((sIdx % 5) - 2) / 2.2) * (rx * 0.56);
        svg += `<circle cx="${clubX + jx}" cy="${sy}" r="2.6" fill="#ffffff" stroke="#0f172a" stroke-width="0.9"/>`;
      });
    }

    // Cleaned Avg diamond right on club's vertical axis
    svg += `
      <polygon points="${clubX},${yAvg - 5} ${clubX + 4.5},${yAvg} ${clubX},${yAvg + 5} ${clubX - 4.5},${yAvg}"
               fill="#fbbf24" stroke="#0f172a" stroke-width="1.2"/>
    `;

    // Side Callout Pill (left or right of fairway)
    svg += `
      <g transform="translate(${pillX}, ${labelY - 14})">
        <rect x="0" y="0" width="${pillW}" height="28" rx="7"
              fill="${isHovered ? '#1e293b' : '#0f172a'}" fill-opacity="0.95"
              stroke="${club.color}" stroke-width="${isHovered ? 2 : 1.2}"/>
        <circle cx="13" cy="14" r="4.2" fill="${club.color}"/>
        <text x="23" y="17.5" fill="#f8fafc" font-size="11" font-weight="800">${escapeHtml(club.shortName)}</text>
        <text x="64" y="17.5" fill="#fbbf24" font-size="10.5" font-weight="700" font-family="ui-monospace, monospace">${stats.avg.toFixed(0)}y</text>
        <text x="${pillW - 8}" y="17.5" fill="#94a3b8" font-size="9.5" font-family="ui-monospace, monospace" text-anchor="end">${stats.min}–${stats.max}</text>
      </g>
    `;

    svg += `</g>`;
  });

  return `<svg viewBox="0 0 ${W} ${H}" class="range-svg range-svg-field" xmlns="http://www.w3.org/2000/svg">${svg}</svg>`;
}

/**
 * Render the entire Driving Range view (SVG + interactive hover tooltips + Overlap Summary cards).
 */
export function renderDrivingRange({
  svgContainer,
  pairsContainer,
  tooltipEl,
  clubs,
  settings,
  hoveredClubId,
  onHoverClub,
  onSelectClub,
}) {
  const visibleClubs = clubs.filter((c) => c.visible !== false);

  // Order clubs per setting
  const baseAnalysis = analyzeBagGapping(visibleClubs, settings.outlierMode);
  let orderedItems = [...baseAnalysis.analyzed];

  if (settings.rangeOrder === 'carry-desc') {
    orderedItems.sort((a, b) => (b.stats.avg ?? -1) - (a.stats.avg ?? -1));
  } else if (settings.rangeOrder === 'carry-asc') {
    orderedItems.sort((a, b) => (a.stats.avg ?? 9999) - (b.stats.avg ?? 9999));
  }

  // Re-run pair overlap analysis in the displayed order so ribbons match adjacent rows/columns
  const orderedAnalysis = analyzeBagGapping(
    orderedItems.map((it) => it.club),
    settings.outlierMode
  );

  // Build SVG
  if (svgContainer) {
    if (orderedItems.length === 0) {
      svgContainer.innerHTML = `<div class="empty-state">Select at least one club above to display it on the driving range.</div>`;
    } else {
      svgContainer.innerHTML =
        settings.rangeLayout === 'field'
          ? buildFieldRangeSvg(orderedAnalysis.analyzed, orderedAnalysis.pairs, settings, hoveredClubId)
          : buildLanesRangeSvg(orderedAnalysis.analyzed, orderedAnalysis.pairs, settings, hoveredClubId);

      // Wire interactive hover & click on club groups
      const itemById = new Map(orderedAnalysis.analyzed.map((it) => [it.club.id, it]));
      const pairsByClubId = new Map();
      orderedAnalysis.pairs.forEach((p) => {
        const aId = p.longer.club.id;
        const bId = p.shorter.club.id;
        if (!pairsByClubId.has(aId)) pairsByClubId.set(aId, []);
        if (!pairsByClubId.has(bId)) pairsByClubId.set(bId, []);
        pairsByClubId.get(aId).push(p);
        pairsByClubId.get(bId).push(p);
      });

      svgContainer.querySelectorAll('.range-club-row').forEach((el) => {
        const clubId = el.getAttribute('data-club-id');
        el.addEventListener('mouseenter', (e) => {
          onHoverClub(clubId);
          showRangeTooltip(tooltipEl, itemById.get(clubId), pairsByClubId.get(clubId) || [], e);
        });
        el.addEventListener('mousemove', (e) => {
          positionTooltip(tooltipEl, e);
        });
        el.addEventListener('mouseleave', () => {
          onHoverClub(null);
          if (tooltipEl) tooltipEl.classList.add('hidden');
        });
        el.addEventListener('click', () => {
          if (tooltipEl) tooltipEl.classList.add('hidden');
          onSelectClub(clubId);
        });
      });
    }
  }

  // Render Overlap & Gapping Pair Cards
  if (pairsContainer) {
    if (orderedAnalysis.pairs.length === 0) {
      pairsContainer.innerHTML = `<div class="empty-inline">Add carry distances to at least two visible clubs to analyze gaps &amp; overlaps.</div>`;
    } else {
      pairsContainer.innerHTML = orderedAnalysis.pairs
        .map((p) => {
          let cls = 'pair-ideal';
          if (p.status === 'overlap') cls = 'pair-overlap';
          else if (p.status === 'slight-overlap') cls = 'pair-touch';
          else if (p.status === 'tight') cls = 'pair-tight';
          else if (p.status === 'wide') cls = 'pair-wide';

          const detailText = p.hasOverlap
            ? `Windows overlap by <strong>${p.overlapYds.toFixed(1)} yds</strong> (${p.overlapStart}–${p.overlapEnd}y)`
            : `Clean separation of <strong>${p.separationYds.toFixed(1)} yds</strong>`;

          return `
            <div class="pair-card ${cls}">
              <div class="pair-head">
                <div class="pair-clubs">
                  <span class="dot" style="background:${p.longer.club.color}"></span>
                  <strong>${escapeHtml(p.longer.club.shortName)}</strong>
                  <span class="pair-arrow">→</span>
                  <span class="dot" style="background:${p.shorter.club.color}"></span>
                  <strong>${escapeHtml(p.shorter.club.shortName)}</strong>
                </div>
                <span class="pair-badge">${escapeHtml(p.label)}</span>
              </div>
              <div class="pair-metrics">
                <span>Avg Gap: <strong>${p.avgGap.toFixed(1)}y</strong></span>
                <span class="pair-sep">${detailText}</span>
              </div>
            </div>
          `;
        })
        .join('');
    }
  }

  return orderedAnalysis;
}

function showRangeTooltip(tooltipEl, item, relatedPairs, evt) {
  if (!tooltipEl || !item) return;
  const { club, stats } = item;

  const overlaps = relatedPairs.filter((p) => p.hasOverlap);
  const overlapHtml = overlaps.length
    ? `<div class="tt-overlap">⚡ Overlaps with ${overlaps
        .map((p) => {
          const other = p.longer.club.id === club.id ? p.shorter.club.shortName : p.longer.club.shortName;
          return `${escapeHtml(other)} (${p.overlapYds.toFixed(1)}y)`;
        })
        .join(', ')}</div>`
    : `<div class="tt-clean">✓ No playing-window overlap with adjacent clubs</div>`;

  tooltipEl.innerHTML = `
    <div class="tt-head">
      <span class="dot" style="background:${club.color}"></span>
      <strong>${escapeHtml(club.name)}</strong>
    </div>
    ${
      stats.hasData
        ? `
      <div class="tt-grid">
        <div><span>Avg Carry</span><strong>${stats.avg.toFixed(1)}y</strong></div>
        <div><span>Window</span><strong>${stats.min}–${stats.max}y</strong></div>
        <div><span>Spread</span><strong>${stats.spread.toFixed(1)}y</strong></div>
        <div><span>Shots</span><strong>${stats.kept.length} kept / ${stats.outliers.length} cut</strong></div>
      </div>
      ${overlapHtml}
      <div class="tt-hint">Click to inspect on green →</div>
    `
        : `<div class="tt-empty">No carry shots logged yet. Click to add shots.</div>`
    }
  `;

  tooltipEl.classList.remove('hidden');
  positionTooltip(tooltipEl, evt);
}

function positionTooltip(tooltipEl, evt) {
  if (!tooltipEl) return;
  const pad = 14;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const rect = tooltipEl.getBoundingClientRect();
  let x = evt.clientX + pad;
  let y = evt.clientY + pad;
  if (x + rect.width > vw - 12) x = evt.clientX - rect.width - pad;
  if (y + rect.height > vh - 12) y = evt.clientY - rect.height - pad;
  tooltipEl.style.left = `${Math.max(8, x)}px`;
  tooltipEl.style.top = `${Math.max(8, y)}px`;
}
