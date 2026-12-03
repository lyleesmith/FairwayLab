// Statistical & gapping analysis engine for golf carry distances

export const OUTLIER_MODES = {
  IQR_15: 'iqr_15',
  IQR_10: 'iqr_10',
  NONE: 'none',
};

export function percentile(sorted, p) {
  if (!sorted.length) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

/**
 * Analyze an array of numeric carry distances for a single club.
 * Supports 1.5x IQR (TrackMan-style default), 1.0x IQR (strict), or Off.
 */
export function analyzeShots(shots, outlierMode = OUTLIER_MODES.IQR_15) {
  if (!shots || shots.length === 0) {
    return {
      hasData: false,
      count: 0,
      kept: [],
      outliers: [],
      avg: null,
      median: null,
      min: null,
      max: null,
      q1: null,
      q3: null,
      stdDev: null,
      spread: null,
      shortDev: null,
      longDev: null,
      rawAvg: null,
    };
  }

  const valid = shots.filter((v) => typeof v === 'number' && !Number.isNaN(v) && v > 0 && v < 500);
  if (valid.length === 0) {
    return {
      hasData: false,
      count: 0,
      kept: [],
      outliers: [],
      avg: null,
      median: null,
      min: null,
      max: null,
      q1: null,
      q3: null,
      stdDev: null,
      spread: null,
      shortDev: null,
      longDev: null,
      rawAvg: null,
    };
  }

  const sorted = [...valid].sort((a, b) => a - b);
  const rawAvg = valid.reduce((a, b) => a + b, 0) / valid.length;

  let kept = [];
  let outliers = [];

  if (outlierMode === OUTLIER_MODES.NONE || sorted.length < 4) {
    kept = [...valid];
  } else {
    const multiplier = outlierMode === OUTLIER_MODES.IQR_10 ? 1.0 : 1.5;
    const q1Raw = percentile(sorted, 0.25);
    const q3Raw = percentile(sorted, 0.75);
    const iqr = q3Raw - q1Raw;
    const lower = q1Raw - multiplier * iqr;
    const upper = q3Raw + multiplier * iqr;

    valid.forEach((val) => {
      if (val >= lower && val <= upper) {
        kept.push(val);
      } else {
        outliers.push(val);
      }
    });

    if (kept.length === 0) {
      kept = [...valid];
      outliers = [];
    }
  }

  const keptSorted = [...kept].sort((a, b) => a - b);
  const sum = kept.reduce((acc, v) => acc + v, 0);
  const avg = sum / kept.length;
  const median = percentile(keptSorted, 0.5);
  const q1 = percentile(keptSorted, 0.25);
  const q3 = percentile(keptSorted, 0.75);
  const min = keptSorted[0];
  const max = keptSorted[keptSorted.length - 1];
  const variance = kept.reduce((acc, v) => acc + (v - avg) ** 2, 0) / kept.length;
  const stdDev = Math.sqrt(variance);
  const spread = max - min;
  const shortDev = min - avg;
  const longDev = max - avg;

  return {
    hasData: true,
    count: valid.length,
    kept,
    keptSorted,
    outliers,
    avg: Number(avg.toFixed(1)),
    median: Number(median.toFixed(1)),
    min: Number(min.toFixed(1)),
    max: Number(max.toFixed(1)),
    q1: Number(q1.toFixed(1)),
    q3: Number(q3.toFixed(1)),
    stdDev: Number(stdDev.toFixed(1)),
    spread: Number(spread.toFixed(1)),
    shortDev: Number(shortDev.toFixed(1)),
    longDev: Number(longDev.toFixed(1)),
    rawAvg: Number(rawAvg.toFixed(1)),
  };
}

/**
 * Compute how many kept shots land within a target green depth around a pin position.
 * pinPosition: 'front' (25% deep), 'middle' (50% deep), 'back' (75% deep)
 * When aiming your Cleaned Avg at the pin:
 * - middle pin: green spans [-depth/2, +depth/2] relative to avg
 * - front pin:  green spans [-depth*0.25, +depth*0.75] relative to avg
 * - back pin:   green spans [-depth*0.75, +depth*0.25] relative to avg
 */
export function computeGreenMetrics(stats, greenDepth = 30, pinPosition = 'middle') {
  if (!stats || !stats.hasData) {
    return {
      frontOffset: -greenDepth / 2,
      backOffset: greenDepth / 2,
      inGreenCount: 0,
      shortCount: 0,
      longCount: 0,
      hitPct: 0,
      windowFitsGreen: false,
    };
  }

  let frontRatio = 0.5;
  if (pinPosition === 'front') frontRatio = 0.25;
  if (pinPosition === 'back') frontRatio = 0.75;

  const frontOffset = -(greenDepth * frontRatio);
  const backOffset = greenDepth * (1 - frontRatio);

  let inGreenCount = 0;
  let shortCount = 0;
  let longCount = 0;

  stats.kept.forEach((shot) => {
    const rel = shot - stats.avg;
    if (rel < frontOffset) shortCount++;
    else if (rel > backOffset) longCount++;
    else inGreenCount++;
  });

  const hitPct = Math.round((inGreenCount / stats.kept.length) * 100);
  const windowFitsGreen = stats.shortDev >= frontOffset && stats.longDev <= backOffset;

  return {
    frontOffset: Number(frontOffset.toFixed(1)),
    backOffset: Number(backOffset.toFixed(1)),
    inGreenCount,
    shortCount,
    longCount,
    hitPct,
    windowFitsGreen,
  };
}

/**
 * Compute adjacent club gaps and playing-window overlaps.
 * Expects clubs ordered longest -> shortest (or analyzes sorted by avg descending).
 */
export function analyzeBagGapping(clubs, outlierMode = OUTLIER_MODES.IQR_15) {
  const analyzed = clubs.map((club) => ({
    club,
    stats: analyzeShots(club.shots, outlierMode),
  }));

  // Build pairs in current bag order (adjacent clubs that both have data)
  const pairs = [];
  for (let i = 0; i < analyzed.length - 1; i++) {
    const longer = analyzed[i];
    const shorter = analyzed[i + 1];
    if (!longer.stats.hasData || !shorter.stats.hasData) continue;

    // Ensure high = longer avg, low = shorter avg so overlap math works even if bag isn't strictly sorted
    const high = longer.stats.avg >= shorter.stats.avg ? longer : shorter;
    const low = longer.stats.avg >= shorter.stats.avg ? shorter : longer;

    const avgGap = Number((high.stats.avg - low.stats.avg).toFixed(1));
    // Playing window overlap: low's max exceeds high's min
    const overlapYds = Number((low.stats.max - high.stats.min).toFixed(1));
    const hasOverlap = overlapYds > 0;
    const overlapStart = hasOverlap ? high.stats.min : null;
    const overlapEnd = hasOverlap ? Math.min(low.stats.max, high.stats.max) : null;

    // Core IQR overlap
    const iqrOverlapYds = Number((low.stats.q3 - high.stats.q1).toFixed(1));

    let status = 'ideal';
    let label = 'Ideal Gap';
    if (hasOverlap && overlapYds >= 3) {
      status = 'overlap';
      label = `Overlap ${overlapYds.toFixed(1)}y`;
    } else if (hasOverlap) {
      status = 'slight-overlap';
      label = `Touch ${overlapYds.toFixed(1)}y`;
    } else if (avgGap < 8) {
      status = 'tight';
      label = 'Tight Gap';
    } else if (avgGap > 20) {
      status = 'wide';
      label = 'Large Gap';
    }

    pairs.push({
      indexA: i,
      indexB: i + 1,
      longer: high,
      shorter: low,
      avgGap,
      overlapYds: hasOverlap ? overlapYds : 0,
      separationYds: hasOverlap ? 0 : Number(Math.abs(overlapYds).toFixed(1)),
      hasOverlap,
      overlapStart,
      overlapEnd,
      iqrOverlapYds: iqrOverlapYds > 0 ? iqrOverlapYds : 0,
      status,
      label,
    });
  }

  // Also detect any non-adjacent overlaps among visible clubs with data
  const withData = analyzed.filter((a) => a.stats.hasData);
  const overlapClubIds = new Set();
  pairs.forEach((p) => {
    if (p.hasOverlap) {
      overlapClubIds.add(p.longer.club.id);
      overlapClubIds.add(p.shorter.club.id);
    }
  });

  // Coverage density along 1-yard buckets for heatmap rail
  let minRange = Infinity;
  let maxRange = -Infinity;
  withData.forEach(({ stats }) => {
    if (stats.min < minRange) minRange = stats.min;
    if (stats.max > maxRange) maxRange = stats.max;
  });

  return {
    analyzed,
    pairs,
    overlapClubIds,
    overlapCount: pairs.filter((p) => p.hasOverlap).length,
    minRange: Number.isFinite(minRange) ? minRange : 60,
    maxRange: Number.isFinite(maxRange) ? maxRange : 280,
  };
}
