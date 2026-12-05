// FairwayLab Main Controller
import {
  fetchSharedBag,
  formatAuthError,
  initCloud,
  onAuthChange,
  publishSharedBag,
  queueSaveUserBag,
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
  signOutUser,
  signUpWithEmail,
  stopBagSubscription,
  subscribeToUserBag,
  testAppCheckToken,
} from './cloud.js';
import {
  CLUB_COLORS,
  DEFAULT_CLUBS,
  STARTER_BLANK_BAG,
  inferCategory,
  inferShortName,
  loadState,
  makeClubId,
  parseShotString,
  saveState,
} from './data.js';
import { isFirebaseConfigured } from './firebase-config.js';
import { buildDetailedGreenSvg, renderAllGreensGrid } from './greenView.js';
import {
  applyImportToBag,
  downloadTextFile,
  exportTidyCsv,
  exportWideCsv,
  parseSpreadsheetData,
} from './importer.js';
import { renderDrivingRange } from './rangeView.js';
import {
  formatAiScanError,
  formatReadableDate,
  scanTrackManScreenshots,
} from './screenshotImporter.js';
import { analyzeBagGapping, analyzeShots, computeGreenMetrics } from './stats.js';

const state = loadState();
let activeTab = 'range'; // 'range' | 'all-greens' | 'inspector'
let selectedClubId = state.clubs[7]?.id || state.clubs[0]?.id || null;
let activeRangePreset = 'all';
let pendingImport = null; // { entries, isJsonBackup, rawJsonState, isScreenshot }
let importSource = 'screenshot'; // 'screenshot' | 'spreadsheet'
let queuedShotFiles = []; // [{ file, url }]
let scannedShotData = null; // { groups, dates, modelUsed, fileCount }
let selectedScanDates = new Set();
let removedScanShotIds = new Set();
let selectedModalColor = CLUB_COLORS[0];
let toastTimer = null;

// Cloud & Sharing state
let cloudReady = false;
let currentUser = null;
let syncStatus = 'local'; // 'local' | 'syncing' | 'synced' | 'offline' | 'error'
let authMode = 'signin'; // 'signin' | 'signup'
let isViewingShared = false;
let isApplyingRemote = false;

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
}

function getSelectedClub() {
  let club = state.clubs.find((c) => c.id === selectedClubId);
  if (!club && state.clubs.length > 0) {
    club = state.clubs[0];
    selectedClubId = club.id;
  }
  return club || null;
}

function persistAndRender(options = {}) {
  if (!isViewingShared) {
    saveState(state);
    if (currentUser && cloudReady && !isApplyingRemote) {
      queueSaveUserBag(currentUser.uid, state, {
        onSaving: () => setSyncStatus('syncing'),
        onSaved: () => setSyncStatus('synced'),
        onError: () => setSyncStatus('offline'),
      });
    }
  }
  renderAll(options);
}

function setSyncStatus(nextStatus) {
  syncStatus = nextStatus;
  updateAccountButton();
}

function updateAccountButton() {
  const dot = document.getElementById('syncDot');
  const label = document.getElementById('accountBtnLabel');
  const syncText = document.getElementById('accountSyncText');
  if (!dot || !label) return;

  dot.className = 'sync-dot';
  if (!isFirebaseConfigured()) {
    dot.classList.add('local');
    label.textContent = 'Cloud Sync';
    return;
  }

  if (!currentUser) {
    dot.classList.add('local');
    label.textContent = 'Sign In';
    return;
  }

  const shortUser = currentUser.displayName
    ? currentUser.displayName.split(' ')[0]
    : currentUser.email?.split('@')[0] || 'Account';

  if (syncStatus === 'syncing') {
    dot.classList.add('syncing');
    label.textContent = `${shortUser} · Syncing`;
    if (syncText) syncText.textContent = 'Syncing changes to Cloud Firestore…';
  } else if (syncStatus === 'offline' || syncStatus === 'error') {
    dot.classList.add('offline');
    label.textContent = `${shortUser} · Offline`;
    if (syncText) syncText.textContent = 'Saved locally — will sync when back online';
  } else {
    dot.classList.add('synced');
    label.textContent = `${shortUser} ✓`;
    if (syncText) syncText.textContent = 'Synced in real time across your devices';
  }
}

function switchTab(tabName) {
  activeTab = tabName;
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const isMatch = btn.dataset.tab === tabName;
    btn.classList.toggle('active', isMatch);
    btn.setAttribute('aria-selected', String(isMatch));
  });
  document.querySelectorAll('.view-section').forEach((sec) => {
    sec.classList.toggle('active', sec.id === `view-${tabName}`);
  });
  renderAll();
}

function selectClubAndInspect(clubId, goToInspector = true) {
  selectedClubId = clubId;
  if (goToInspector && activeTab !== 'inspector') {
    switchTab('inspector');
  } else {
    renderAll();
  }
}

/* ===========================
   KPI BAR & GLOBAL CONTROLS
   =========================== */
function renderKpis(bagAnalysis) {
  const clubsWithData = bagAnalysis.analyzed.filter((a) => a.stats.hasData).length;
  const keptShots = bagAnalysis.analyzed.reduce((sum, a) => sum + a.stats.kept.length, 0);
  const overlaps = bagAnalysis.overlapCount;

  document.getElementById('kpiClubs').textContent = `${clubsWithData}/${state.clubs.length}`;
  document.getElementById('kpiShots').textContent = String(keptShots);

  const ovEl = document.getElementById('kpiOverlaps');
  ovEl.textContent = String(overlaps);
  ovEl.classList.toggle('has-overlaps', overlaps > 0);
}

function syncSettingsControls() {
  document.getElementById('outlierSelect').value = state.settings.outlierMode;
  document.getElementById('rangeOrderSelect').value = state.settings.rangeOrder;
  document.getElementById('rangeShowOverlaps').checked = state.settings.rangeShowOverlaps;
  document.getElementById('rangeShowShots').checked = state.settings.rangeShowShots;
  document.getElementById('allGreensDepth').value = String(state.settings.greenDepth);
  document.getElementById('inspectorGreenDepth').value = String(state.settings.greenDepth);
  document.getElementById('showOutliersToggle').checked = state.settings.showOutliersOnGreen;

  document.querySelectorAll('#rangeLayoutSeg .seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.layout === state.settings.rangeLayout);
  });
  document.querySelectorAll('#allGreensPinSeg .seg-btn, #inspectorPinSeg .seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.pin === state.settings.pinPosition);
  });
}

/* ===========================
   DRIVING RANGE VIEW
   =========================== */
function renderRangeClubToggles() {
  const wrap = document.getElementById('rangeClubToggles');
  if (!wrap) return;
  wrap.innerHTML = '';

  state.clubs.forEach((club) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `club-toggle-pill${club.visible === false ? ' is-off' : ''}`;
    btn.title = `${club.name} — click to toggle on driving range`;
    btn.innerHTML = `<span class="dot" style="background:${club.color}"></span><span>${escapeHtml(club.shortName)}</span>`;
    btn.addEventListener('click', () => {
      club.visible = club.visible === false ? true : false;
      activeRangePreset = 'custom';
      updatePresetButtons();
      persistAndRender();
    });
    wrap.appendChild(btn);
  });
}

function updatePresetButtons() {
  document.querySelectorAll('#rangePresetBtns .chip-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.preset === activeRangePreset);
  });
}

function applyRangePreset(preset) {
  if (preset === 'overlaps') {
    const full = analyzeBagGapping(state.clubs, state.settings.outlierMode);
    if (full.overlapClubIds.size === 0) {
      showToast('No playing-window overlaps detected across your clubs right now.');
      return;
    }
    state.clubs.forEach((c) => {
      c.visible = full.overlapClubIds.has(c.id);
    });
  } else if (preset === 'all') {
    state.clubs.forEach((c) => {
      c.visible = true;
    });
  } else {
    state.clubs.forEach((c) => {
      c.visible = c.category === preset;
    });
  }
  activeRangePreset = preset;
  updatePresetButtons();
  persistAndRender();
}

function applyRangeHoverHighlight(hoveredClubId) {
  const container = document.getElementById('rangeSvgContainer');
  if (!container) return;
  container.querySelectorAll('.range-club-row').forEach((g) => {
    const id = g.getAttribute('data-club-id');
    if (!hoveredClubId) {
      g.setAttribute('opacity', '1');
    } else {
      g.setAttribute('opacity', id === hoveredClubId ? '1' : '0.32');
    }
  });
}

function renderRangeSection() {
  renderRangeClubToggles();
  updatePresetButtons();
  renderDrivingRange({
    svgContainer: document.getElementById('rangeSvgContainer'),
    pairsContainer: document.getElementById('rangePairsGrid'),
    tooltipEl: document.getElementById('rangeTooltip'),
    clubs: state.clubs,
    settings: state.settings,
    hoveredClubId: null,
    onHoverClub: (clubId) => applyRangeHoverHighlight(clubId),
    onSelectClub: (clubId) => selectClubAndInspect(clubId, true),
  });
}

/* ===========================
   ALL GREENS GRID VIEW
   =========================== */
function renderAllGreensSection(bagAnalysis) {
  renderAllGreensGrid(
    document.getElementById('allGreensGrid'),
    bagAnalysis.analyzed,
    state.settings,
    selectedClubId,
    (clubId) => selectClubAndInspect(clubId, true)
  );
}

/* ===========================
   GREEN INSPECTOR & BAG TABLE
   =========================== */
function renderInspectorSection(bagAnalysis, { skipTextareaSync = false } = {}) {
  const tbody = document.getElementById('bagTableBody');
  const pairByIndexA = new Map(bagAnalysis.pairs.map((p) => [p.indexA, p]));

  tbody.innerHTML = '';

  bagAnalysis.analyzed.forEach(({ club, stats }, idx) => {
    const pair = pairByIndexA.get(idx);
    let gapHtml = '<span style="color:var(--muted)">—</span>';
    if (pair) {
      if (pair.hasOverlap) {
        gapHtml = `<span class="gap-pill overlap" title="Overlaps next club by ${pair.overlapYds} yds">${pair.avgGap.toFixed(1)}y · ⚡${pair.overlapYds.toFixed(1)}y</span>`;
      } else {
        gapHtml = `<span class="gap-pill">${pair.avgGap.toFixed(1)}y</span>`;
      }
    }

    const tr = document.createElement('tr');
    tr.className = `club-row${club.id === selectedClubId ? ' selected' : ''}`;
    tr.innerHTML = `
      <td>
        <div class="club-cell">
          <span class="club-pill" style="background:${club.color}22; border-color:${club.color}; color:${club.color}">${escapeHtml(club.shortName)}</span>
          <span class="club-cell-name" title="${escapeHtml(club.name)}">${escapeHtml(club.name)}</span>
        </div>
      </td>
      <td class="avg-val">${stats.hasData ? stats.avg.toFixed(1) : '—'}</td>
      <td>${stats.hasData ? `${stats.min}–${stats.max}` : '—'}</td>
      <td>${stats.hasData ? `${stats.spread.toFixed(1)}y` : '—'}</td>
      <td>
        ${
          stats.hasData
            ? `<span class="short-val">${stats.shortDev.toFixed(1)}</span> / <span class="long-val">+${stats.longDev.toFixed(1)}</span>`
            : '—'
        }
      </td>
      <td>${gapHtml}</td>
      <td>${stats.hasData ? `${stats.kept.length}${stats.outliers.length ? ` <span style="color:#fca5a5">(-${stats.outliers.length})</span>` : ''}` : '0'}</td>
      <td>
        <div class="row-actions">
          <button type="button" class="mini-ico-btn" data-move-up="${club.id}" title="Move up" ${idx === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" class="mini-ico-btn" data-move-down="${club.id}" title="Move down" ${idx === state.clubs.length - 1 ? 'disabled' : ''}>↓</button>
          <button type="button" class="mini-ico-btn" data-edit-club="${club.id}" title="Edit club">✎</button>
        </div>
      </td>
    `;

    tr.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      selectedClubId = club.id;
      renderAll();
    });

    tbody.appendChild(tr);
  });

  // Wire row action buttons
  tbody.querySelectorAll('[data-move-up]').forEach((btn) => {
    btn.addEventListener('click', () => moveClub(btn.dataset.moveUp, -1));
  });
  tbody.querySelectorAll('[data-move-down]').forEach((btn) => {
    btn.addEventListener('click', () => moveClub(btn.dataset.moveDown, 1));
  });
  tbody.querySelectorAll('[data-edit-club]').forEach((btn) => {
    btn.addEventListener('click', () => openClubModal(btn.dataset.editClub));
  });

  // Selected Club Editor + Detailed Green
  const club = getSelectedClub();
  const editor = document.getElementById('shotEditor');
  if (!club) {
    editor.classList.add('hidden');
    return;
  }
  editor.classList.remove('hidden');

  const stats = analyzeShots(club.shots, state.settings.outlierMode);
  const gm = computeGreenMetrics(stats, state.settings.greenDepth, state.settings.pinPosition);

  document.getElementById('editorClubName').textContent = club.name;

  if (!skipTextareaSync) {
    document.getElementById('bulkShotTextarea').value = club.shots.join(', ');
  }

  // Shot chips (click to remove individual shot)
  const chipsEl = document.getElementById('shotChipsContainer');
  chipsEl.innerHTML = '';
  if (!club.shots.length) {
    chipsEl.innerHTML = `<span style="color:var(--muted); font-size:0.78rem;">No carry distances yet — type one above or paste from Google Sheets.</span>`;
  } else {
    const outlierCounts = {};
    stats.outliers.forEach((v) => {
      outlierCounts[v] = (outlierCounts[v] || 0) + 1;
    });

    club.shots.forEach((val, shotIdx) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      const isOutlier = outlierCounts[val] > 0;
      if (isOutlier) outlierCounts[val]--;
      chip.className = `shot-chip ${isOutlier ? 'outlier' : 'kept'}`;
      chip.title = isOutlier
        ? 'Excluded outlier — click to delete this shot'
        : 'Kept shot — click to delete this shot';
      chip.innerHTML = `<span>${val}y</span><span class="x">×</span>`;
      chip.addEventListener('click', () => {
        club.shots.splice(shotIdx, 1);
        persistAndRender();
      });
      chipsEl.appendChild(chip);
    });
  }

  // Right panel: Inspector Header & Metrics
  const pill = document.getElementById('inspectorClubPill');
  pill.textContent = club.shortName;
  pill.style.background = `${club.color}22`;
  pill.style.borderColor = club.color;
  pill.style.color = club.color;

  document.getElementById('inspectorClubTitle').textContent = club.name;
  const pinLabel =
    state.settings.pinPosition === 'front'
      ? 'Front Pin'
      : state.settings.pinPosition === 'back'
      ? 'Back Pin'
      : 'Middle Pin';
  document.getElementById('inspectorClubSubtitle').textContent = `${state.settings.greenDepth}-yd Target Green · ${pinLabel}`;

  document.getElementById('mMin').textContent = stats.hasData ? `${stats.min}y` : '—';
  document.getElementById('mShortDev').textContent = stats.hasData ? `${stats.shortDev.toFixed(1)}y vs avg` : '—';
  document.getElementById('mAvg').textContent = stats.hasData ? `${stats.avg.toFixed(1)}y` : '—';
  document.getElementById('mMedian').textContent = stats.hasData ? `Median: ${stats.median}y` : 'Median: —';
  document.getElementById('mMax').textContent = stats.hasData ? `${stats.max}y` : '—';
  document.getElementById('mLongDev').textContent = stats.hasData ? `+${stats.longDev.toFixed(1)}y vs avg` : '—';

  const hitEl = document.getElementById('mGreenHit');
  const hitSub = document.getElementById('mGreenBreakdown');
  if (stats.hasData) {
    hitEl.textContent = `${gm.hitPct}%`;
    hitEl.style.color = gm.hitPct >= 90 ? '#86efac' : gm.hitPct >= 70 ? '#fde68a' : '#fda4af';
    hitSub.textContent = `${gm.inGreenCount}/${stats.kept.length} on (${gm.shortCount}S · ${gm.longCount}L)`;
  } else {
    hitEl.textContent = '—';
    hitEl.style.color = '';
    hitSub.textContent = '—';
  }

  document.getElementById('detailedGreenSvgWrap').innerHTML = buildDetailedGreenSvg(
    club,
    stats,
    state.settings
  );
}

function moveClub(clubId, dir) {
  const idx = state.clubs.findIndex((c) => c.id === clubId);
  const target = idx + dir;
  if (idx < 0 || target < 0 || target >= state.clubs.length) return;
  const [moved] = state.clubs.splice(idx, 1);
  state.clubs.splice(target, 0, moved);
  persistAndRender();
}

/* ===========================
   MASTER RENDER
   =========================== */
function renderAll(options = {}) {
  syncSettingsControls();
  const bagAnalysis = analyzeBagGapping(state.clubs, state.settings.outlierMode);
  renderKpis(bagAnalysis);

  if (activeTab === 'range') {
    renderRangeSection();
  } else if (activeTab === 'all-greens') {
    renderAllGreensSection(bagAnalysis);
  } else {
    renderInspectorSection(bagAnalysis, options);
  }
}

/* ===========================
   IMPORT MODAL LOGIC
   =========================== */
function clearQueuedShotImages() {
  queuedShotFiles.forEach((item) => {
    try {
      URL.revokeObjectURL(item.url);
    } catch {}
  });
  queuedShotFiles = [];
  scannedShotData = null;
  selectedScanDates = new Set();
  removedScanShotIds = new Set();
  document.getElementById('shotImgInput').value = '';
  document.getElementById('shotImgThumbs').innerHTML = '';
  document.getElementById('shotImgBar').classList.add('hidden');
  document.getElementById('shotDateFilterBar').classList.add('hidden');
  setShotScanStatus('');
}

function setShotScanStatus(msg, kind = 'info') {
  const el = document.getElementById('shotScanStatus');
  if (!el) return;
  if (!msg) {
    el.classList.add('hidden');
    el.textContent = '';
    el.className = 'shot-scan-status hidden';
    return;
  }
  el.textContent = msg;
  el.className = `shot-scan-status ${kind}`;
}

function setImportModeRadio(modeValue) {
  const radio = document.querySelector(`input[name="importMode"][value="${modeValue}"]`);
  if (radio) radio.checked = true;
}

function setImportSource(source) {
  importSource = source === 'spreadsheet' ? 'spreadsheet' : 'screenshot';
  document.querySelectorAll('#importSourceSeg .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.importSource === importSource);
  });
  document.getElementById('importScreenshotPane').classList.toggle('hidden', importSource !== 'screenshot');
  document.getElementById('importSpreadsheetPane').classList.toggle('hidden', importSource !== 'spreadsheet');

  if (importSource === 'screenshot') {
    setImportModeRadio('append-shots');
    renderScreenshotPreview();
  } else {
    setImportModeRadio('replace-shots');
    updateImportPreview(document.getElementById('importPasteArea').value);
  }
}

function openImportModal() {
  pendingImport = null;
  clearQueuedShotImages();
  document.getElementById('shotTargetDateInput').value = '';
  document.getElementById('shotSkipDupesChk').checked = false;
  document.getElementById('importPasteArea').value = '';
  document.getElementById('importFileInput').value = '';
  setImportSource('screenshot');
  document.getElementById('confirmImportBtn').disabled = true;
  document.getElementById('importModal').classList.remove('hidden');
}

function renderShotThumbnails() {
  const bar = document.getElementById('shotImgBar');
  const wrap = document.getElementById('shotImgThumbs');
  if (!queuedShotFiles.length) {
    bar.classList.add('hidden');
    wrap.innerHTML = '';
    return;
  }
  bar.classList.remove('hidden');
  wrap.innerHTML = queuedShotFiles
    .map(
      (item, idx) => `
      <div class="shot-thumb-chip">
        <img src="${item.url}" alt="${escapeHtml(item.file.name)}" />
        <span title="${escapeHtml(item.file.name)}">${escapeHtml(item.file.name)}</span>
        <button type="button" class="shot-thumb-remove" data-remove-thumb="${idx}" aria-label="Remove screenshot">✕</button>
      </div>
    `
    )
    .join('');

  wrap.querySelectorAll('[data-remove-thumb]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.removeThumb);
      const removed = queuedShotFiles.splice(idx, 1)[0];
      if (removed) {
        try {
          URL.revokeObjectURL(removed.url);
        } catch {}
      }
      scannedShotData = null;
      selectedScanDates = new Set();
      removedScanShotIds = new Set();
      document.getElementById('shotDateFilterBar').classList.add('hidden');
      setShotScanStatus('');
      renderShotThumbnails();
      renderScreenshotPreview();
    });
  });
}

function addShotImageFiles(fileList) {
  const imgs = Array.from(fileList || []).filter((f) => f && f.type.startsWith('image/'));
  if (!imgs.length) {
    showToast('Please select image screenshots (PNG, JPG, HEIC).');
    return;
  }
  imgs.forEach((file) => {
    queuedShotFiles.push({ file, url: URL.createObjectURL(file) });
  });
  scannedShotData = null;
  selectedScanDates = new Set();
  removedScanShotIds = new Set();
  document.getElementById('shotDateFilterBar').classList.add('hidden');
  setShotScanStatus('');
  renderShotThumbnails();
  renderScreenshotPreview();
}

function renderDateFilterChips() {
  const bar = document.getElementById('shotDateFilterBar');
  const chipsEl = document.getElementById('shotDateChips');
  if (!scannedShotData || !scannedShotData.dates.length) {
    bar.classList.add('hidden');
    chipsEl.innerHTML = '';
    return;
  }
  bar.classList.remove('hidden');
  chipsEl.innerHTML = scannedShotData.dates
    .map((d) => {
      const active = selectedScanDates.has(d.dateISO);
      return `
        <button type="button" class="date-chip-btn${active ? ' active' : ''}" data-date-iso="${escapeHtml(d.dateISO)}">
          <span>${active ? '✓' : '+'}</span>
          <span>${escapeHtml(d.dateLabel)}</span>
          <span class="date-count">(${d.count})</span>
        </button>
      `;
    })
    .join('');

  chipsEl.querySelectorAll('[data-date-iso]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const iso = btn.dataset.dateIso;
      if (selectedScanDates.has(iso)) selectedScanDates.delete(iso);
      else selectedScanDates.add(iso);
      document.getElementById('shotTargetDateInput').value =
        selectedScanDates.size === 1 && !selectedScanDates.has('undated')
          ? Array.from(selectedScanDates)[0]
          : '';
      renderDateFilterChips();
      renderScreenshotPreview();
    });
  });
}

function computeDuplicateFlags(shots, existingClubShots) {
  const counts = new Map();
  (existingClubShots || []).forEach((v) => {
    const key = Number(v).toFixed(1);
    counts.set(key, (counts.get(key) || 0) + 1);
  });
  return shots.map((s) => {
    const key = Number(s.carry).toFixed(1);
    const rem = counts.get(key) || 0;
    if (rem > 0) {
      counts.set(key, rem - 1);
      return { shot: s, isDupe: true };
    }
    return { shot: s, isDupe: false };
  });
}

function renderScreenshotPreview() {
  if (importSource !== 'screenshot') return;
  const previewEl = document.getElementById('importPreview');
  const confirmBtn = document.getElementById('confirmImportBtn');

  if (!scannedShotData) {
    pendingImport = null;
    confirmBtn.disabled = true;
    previewEl.innerHTML = queuedShotFiles.length
      ? `<div class="preview-empty">${queuedShotFiles.length} screenshot${queuedShotFiles.length === 1 ? '' : 's'} ready. Click <strong>Scan Screenshots with AI</strong> above to read Carry yardages and dates.</div>`
      : '<div class="preview-empty">Choose 1 or more TrackMan screenshots and click Scan to extract Carry yardages by date.</div>';
    return;
  }

  const skipDupes = Boolean(document.getElementById('shotSkipDupesChk')?.checked);
  const entries = [];
  let totalIncluded = 0;
  let totalExcludedByDate = 0;
  let totalDupesSkipped = 0;

  const cardsHtml = scannedShotData.groups
    .map((group) => {
      const activeShots = group.shots.filter((s) => !removedScanShotIds.has(s.id));
      const dateFiltered = activeShots.filter((s) => selectedScanDates.has(s.dateISO));
      totalExcludedByDate += activeShots.length - dateFiltered.length;

      const matchedClub =
        group.targetClubId && group.targetClubId !== '__new__'
          ? state.clubs.find((c) => c.id === group.targetClubId)
          : null;

      const flagged = computeDuplicateFlags(dateFiltered, matchedClub ? matchedClub.shots : []);
      const dupeCount = flagged.filter((f) => f.isDupe).length;
      const finalFlagged = skipDupes ? flagged.filter((f) => !f.isDupe) : flagged;
      if (skipDupes) totalDupesSkipped += dupeCount;

      const carryValues = finalFlagged.map((f) => f.shot.carry);
      totalIncluded += carryValues.length;

      if (carryValues.length > 0) {
        entries.push({
          clubName: matchedClub ? matchedClub.name : group.newClubName,
          shots: carryValues,
        });
      }

      const st = analyzeShots(carryValues, state.settings.outlierMode);
      const clubOptions = [
        ...state.clubs.map(
          (c) =>
            `<option value="${escapeHtml(c.id)}"${group.targetClubId === c.id ? ' selected' : ''}>${escapeHtml(c.name)}</option>`
        ),
        `<option value="__new__"${group.targetClubId === '__new__' ? ' selected' : ''}>+ Add as new club (${escapeHtml(group.newClubName)})</option>`,
      ].join('');

      const subtitleParts = [
        group.detectedClubModel ? `${group.detectedClubModel}` : '',
        carryValues.length
          ? `${carryValues.length} shot${carryValues.length === 1 ? '' : 's'} · Avg ${st.avg.toFixed(1)}y · Min ${st.min.toFixed(1)}y · Max ${st.max.toFixed(1)}y`
          : '0 shots selected for chosen date(s)',
      ].filter(Boolean);

      return `
        <div class="ai-preview-card">
          <div class="ai-preview-card-head">
            <div class="ai-preview-club-title">
              <strong>${escapeHtml(group.detectedClubType)}</strong>
              <small>${escapeHtml(subtitleParts.join(' · '))}</small>
            </div>
            <select class="ai-club-select" data-group-key="${escapeHtml(group.groupKey)}" aria-label="Target club in bag">
              ${clubOptions}
            </select>
          </div>
          ${
            finalFlagged.length
              ? `<div class="ai-shot-pills">
                  ${finalFlagged
                    .map(
                      ({ shot, isDupe }) => `
                    <span class="ai-shot-pill${isDupe ? ' is-dupe' : ''}" title="${escapeHtml(shot.dateLabel)}${isDupe ? ' · Already in club' : ''}">
                      ${shot.carry.toFixed(1)}y
                      <button type="button" data-drop-shot="${escapeHtml(shot.id)}" aria-label="Remove ${shot.carry.toFixed(1)} yards">×</button>
                    </span>`
                    )
                    .join('')}
                </div>`
              : `<div class="preview-warn">No shots match the currently selected date filter for this club.</div>`
          }
          ${
            dupeCount > 0
              ? `<div class="ai-dupe-note">⚠ ${dupeCount} shot${dupeCount === 1 ? '' : 's'} match carry values already in ${escapeHtml(matchedClub?.shortName || 'this club')}${skipDupes ? ' (skipped)' : ''}.</div>`
              : ''
          }
        </div>
      `;
    })
    .join('');

  if (!entries.length) {
    pendingImport = null;
    confirmBtn.disabled = true;
  } else {
    pendingImport = { isJsonBackup: false, isScreenshot: true, entries };
    confirmBtn.disabled = false;
  }

  const metaRight = [
    `${entries.length} club${entries.length === 1 ? '' : 's'} · ${totalIncluded} carry shot${totalIncluded === 1 ? '' : 's'}`,
    totalExcludedByDate > 0 ? `${totalExcludedByDate} filtered out by date` : '',
    totalDupesSkipped > 0 ? `${totalDupesSkipped} dupes skipped` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  previewEl.innerHTML = `
    <div class="preview-meta">
      <span>✓ TrackMan AI Scan (${scannedShotData.fileCount} screenshot${scannedShotData.fileCount === 1 ? '' : 's'})</span>
      <span>${escapeHtml(metaRight)}</span>
    </div>
    <div class="ai-preview-groups">${cardsHtml}</div>
  `;

  previewEl.querySelectorAll('[data-group-key]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const grp = scannedShotData.groups.find((g) => g.groupKey === sel.dataset.groupKey);
      if (grp) {
        grp.targetClubId = sel.value;
        renderScreenshotPreview();
      }
    });
  });

  previewEl.querySelectorAll('[data-drop-shot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      removedScanShotIds.add(btn.dataset.dropShot);
      renderScreenshotPreview();
    });
  });
}

async function runScreenshotScan() {
  if (!queuedShotFiles.length) {
    showToast('Choose at least one TrackMan screenshot first.');
    return;
  }
  const scanBtn = document.getElementById('scanShotsBtn');
  scanBtn.disabled = true;
  scanBtn.textContent = 'Scanning…';
  setShotScanStatus(`Scanning screenshot 1 of ${queuedShotFiles.length} with Firebase AI Logic…`, 'info');

  try {
    const result = await scanTrackManScreenshots(
      queuedShotFiles.map((q) => q.file),
      state.clubs,
      (idx, total, fileName) => {
        setShotScanStatus(`Scanning screenshot ${idx} of ${total} (${fileName}) with Firebase AI Logic…`, 'info');
      }
    );

    scannedShotData = result;
    removedScanShotIds = new Set();

    const targetISO = (document.getElementById('shotTargetDateInput').value || '').trim();
    selectedScanDates = new Set();

    if (targetISO) {
      if (result.dates.some((d) => d.dateISO === targetISO)) {
        selectedScanDates.add(targetISO);
        setShotScanStatus(
          `Filtered to ${formatReadableDate(targetISO)} only. Toggle other dates below if needed.`,
          'info'
        );
      } else {
        setShotScanStatus(
          `No shots found for ${formatReadableDate(targetISO)} in these screenshots. Pick from the detected dates below.`,
          'error'
        );
      }
    } else if (result.dates.length > 1) {
      // Auto-pick newest date only to prevent duplicating older sessions
      selectedScanDates.add(result.dates[0].dateISO);
      setShotScanStatus(
        `Detected ${result.dates.length} dates — pre-selected newest date (${result.dates[0].dateLabel}) only to prevent duplicates.`,
        'info'
      );
    } else if (result.dates.length === 1) {
      selectedScanDates.add(result.dates[0].dateISO);
      setShotScanStatus('');
    } else {
      setShotScanStatus('No individual shot carry yardages were found in those images. Try cropping closer to the Shots list.', 'error');
    }

    renderDateFilterChips();
    renderScreenshotPreview();
  } catch (err) {
    console.error('TrackMan screenshot scan error:', err);
    scannedShotData = null;
    document.getElementById('shotDateFilterBar').classList.add('hidden');
    setShotScanStatus(formatAiScanError(err), 'error');
    renderScreenshotPreview();
  } finally {
    scanBtn.disabled = false;
    scanBtn.textContent = 'Scan Screenshots with AI';
  }
}

function updateImportPreview(rawText, filename = '') {
  const previewEl = document.getElementById('importPreview');
  const confirmBtn = document.getElementById('confirmImportBtn');
  const trimmed = (rawText || '').trim();

  if (!trimmed) {
    pendingImport = null;
    confirmBtn.disabled = true;
    previewEl.innerHTML =
      '<div class="preview-empty">Paste Google Sheets data or choose a CSV file to preview detected clubs &amp; shots.</div>';
    return;
  }

  // Check if full JSON backup
  if (trimmed.startsWith('{') || filename.endsWith('.json')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && Array.isArray(parsed.clubs) && parsed.clubs.length > 0) {
        pendingImport = { isJsonBackup: true, rawJsonState: parsed, entries: [] };
        confirmBtn.disabled = false;
        const shotTotal = parsed.clubs.reduce((s, c) => s + (Array.isArray(c.shots) ? c.shots.length : 0), 0);
        previewEl.innerHTML = `
          <div class="preview-meta">
            <span>✓ Detected FairwayLab JSON Backup</span>
            <span>${parsed.clubs.length} clubs · ${shotTotal} shots</span>
          </div>
          <div class="preview-list">
            ${parsed.clubs
              .map(
                (c) => `
              <div class="preview-item">
                <strong>${escapeHtml(c.name)}</strong>
                <span>${Array.isArray(c.shots) ? c.shots.length : 0} carry shots</span>
              </div>`
              )
              .join('')}
          </div>
        `;
        return;
      }
    } catch {
      // Fall through to CSV parser
    }
  }

  const parsed = parseSpreadsheetData(trimmed);
  if (!parsed.entries.length) {
    pendingImport = null;
    confirmBtn.disabled = true;
    previewEl.innerHTML = `<div class="preview-warn">⚠ ${escapeHtml(parsed.warnings[0] || 'Could not parse spreadsheet data.')}</div>`;
    return;
  }

  const totalShots = parsed.entries.reduce((s, e) => s + e.shots.length, 0);
  pendingImport = { isJsonBackup: false, entries: parsed.entries };
  confirmBtn.disabled = false;

  previewEl.innerHTML = `
    <div class="preview-meta">
      <span>✓ ${escapeHtml(parsed.formatLabel)}</span>
      <span>${parsed.entries.length} clubs · ${totalShots} shots</span>
    </div>
    <div class="preview-list">
      ${parsed.entries
        .map((e) => {
          const st = analyzeShots(e.shots, state.settings.outlierMode);
          return `
            <div class="preview-item">
              <strong>${escapeHtml(e.clubName)}</strong>
              <span>${e.shots.length} shots · Avg ${st.hasData ? st.avg.toFixed(1) + 'y' : '—'}</span>
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

function handleImportFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const text = String(reader.result || '');
    document.getElementById('importPasteArea').value = text;
    updateImportPreview(text, file.name);
  };
  reader.readAsText(file);
}

/* ===========================
   ADD / EDIT CLUB MODAL
   =========================== */
function renderColorSwatches() {
  const wrap = document.getElementById('clubColorSwatches');
  wrap.innerHTML = '';
  CLUB_COLORS.forEach((hex) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `color-swatch-btn${hex === selectedModalColor ? ' selected' : ''}`;
    btn.style.background = hex;
    btn.title = hex;
    btn.addEventListener('click', () => {
      selectedModalColor = hex;
      renderColorSwatches();
    });
    wrap.appendChild(btn);
  });
}

function openClubModal(clubId = null) {
  const club = clubId ? state.clubs.find((c) => c.id === clubId) : null;
  document.getElementById('clubModalTitle').textContent = club ? 'Edit Club' : 'Add Club to Bag';
  document.getElementById('clubFormId').value = club ? club.id : '';
  document.getElementById('clubFormName').value = club ? club.name : '';
  document.getElementById('clubFormShort').value = club ? club.shortName : '';
  document.getElementById('clubFormCategory').value = club ? club.category : 'mid-irons';
  selectedModalColor = club ? club.color : CLUB_COLORS[state.clubs.length % CLUB_COLORS.length];
  document.getElementById('deleteClubBtn').classList.toggle('hidden', !club);
  renderColorSwatches();
  document.getElementById('clubModal').classList.remove('hidden');
  document.getElementById('clubFormName').focus();
}

/* ===========================
   EVENT WIRING
   =========================== */
function wireEvents() {
  // Main tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Global Outlier mode
  document.getElementById('outlierSelect').addEventListener('change', (e) => {
    state.settings.outlierMode = e.target.value;
    persistAndRender();
  });

  // Export dropdown
  const exportBtn = document.getElementById('exportMenuBtn');
  const exportMenu = document.getElementById('exportMenu');
  exportBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    exportMenu.classList.toggle('hidden');
  });
  document.addEventListener('click', () => exportMenu.classList.add('hidden'));

  exportMenu.querySelectorAll('[data-export]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.dataset.export;
      const dateStr = new Date().toISOString().slice(0, 10);
      if (kind === 'wide-csv') {
        downloadTextFile(`golf-carry-sheets-${dateStr}.csv`, exportWideCsv(state.clubs));
        showToast('Exported Google Sheets CSV (columns = clubs)');
      } else if (kind === 'tidy-csv') {
        downloadTextFile(`golf-carry-log-${dateStr}.csv`, exportTidyCsv(state.clubs));
        showToast('Exported Shot Log CSV (Club, Carry)');
      } else if (kind === 'json') {
        downloadTextFile(
          `fairwaylab-backup-${dateStr}.json`,
          JSON.stringify(state, null, 2),
          'application/json'
        );
        showToast('Exported full JSON backup');
      }
    });
  });

  // Driving Range controls
  document.querySelectorAll('#rangeLayoutSeg .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.rangeLayout = btn.dataset.layout;
      persistAndRender();
    });
  });

  document.getElementById('rangeOrderSelect').addEventListener('change', (e) => {
    state.settings.rangeOrder = e.target.value;
    persistAndRender();
  });

  document.getElementById('rangeShowOverlaps').addEventListener('change', (e) => {
    state.settings.rangeShowOverlaps = e.target.checked;
    persistAndRender();
  });

  document.getElementById('rangeShowShots').addEventListener('change', (e) => {
    state.settings.rangeShowShots = e.target.checked;
    persistAndRender();
  });

  document.querySelectorAll('#rangePresetBtns .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => applyRangePreset(btn.dataset.preset));
  });

  // Green Depth & Pin Position (synced across All Greens & Inspector)
  const onDepthChange = (val) => {
    state.settings.greenDepth = Number(val);
    persistAndRender();
  };
  document.getElementById('allGreensDepth').addEventListener('change', (e) => onDepthChange(e.target.value));
  document.getElementById('inspectorGreenDepth').addEventListener('change', (e) => onDepthChange(e.target.value));

  document.querySelectorAll('#allGreensPinSeg .seg-btn, #inspectorPinSeg .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.pinPosition = btn.dataset.pin;
      persistAndRender();
    });
  });

  document.getElementById('showOutliersToggle').addEventListener('change', (e) => {
    state.settings.showOutliersOnGreen = e.target.checked;
    persistAndRender();
  });

  // Inspector club prev/next arrows
  document.getElementById('prevClubBtn').addEventListener('click', () => {
    const idx = state.clubs.findIndex((c) => c.id === selectedClubId);
    if (idx > 0) {
      selectedClubId = state.clubs[idx - 1].id;
      renderAll();
    }
  });
  document.getElementById('nextClubBtn').addEventListener('click', () => {
    const idx = state.clubs.findIndex((c) => c.id === selectedClubId);
    if (idx >= 0 && idx < state.clubs.length - 1) {
      selectedClubId = state.clubs[idx + 1].id;
      renderAll();
    }
  });

  // Bag actions
  document.getElementById('sortBagBtn').addEventListener('click', () => {
    state.clubs.sort((a, b) => {
      const sa = analyzeShots(a.shots, state.settings.outlierMode);
      const sb = analyzeShots(b.shots, state.settings.outlierMode);
      return (sb.avg ?? -1) - (sa.avg ?? -1);
    });
    persistAndRender();
    showToast('Bag sorted longest → shortest by Cleaned Avg Carry');
  });

  document.getElementById('blankBagBtn').addEventListener('click', () => {
    if (!confirm('Replace your current bag with a clean 13-club blank template? (You can export a backup first if needed.)')) {
      return;
    }
    state.clubs = JSON.parse(JSON.stringify(STARTER_BLANK_BAG));
    selectedClubId = state.clubs[0]?.id || null;
    activeRangePreset = 'all';
    persistAndRender();
    showToast('Loaded clean 13-club blank template');
  });

  document.getElementById('loadSampleBtn').addEventListener('click', () => {
    state.clubs = JSON.parse(JSON.stringify(DEFAULT_CLUBS));
    selectedClubId = state.clubs[7]?.id || state.clubs[0]?.id;
    activeRangePreset = 'all';
    persistAndRender();
    showToast('Restored baseline TrackMan sheet data (13 clubs · 92 shots)');
  });

  document.getElementById('clearShotsBtn').addEventListener('click', () => {
    if (!confirm('Clear all recorded carry shots across every club? (Your clubs will stay in the bag.)')) return;
    state.clubs.forEach((c) => (c.shots = []));
    persistAndRender();
    showToast('Cleared all shots');
  });

  // Shot editor (quick add + bulk textarea)
  document.getElementById('quickAddForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const club = getSelectedClub();
    const input = document.getElementById('quickShotInput');
    const val = parseFloat(input.value);
    if (!club || Number.isNaN(val) || val <= 5 || val >= 500) return;
    club.shots.push(Number(val.toFixed(1)));
    input.value = '';
    persistAndRender();
    showToast(`Added ${val.toFixed(1)} yds to ${club.shortName}`);
  });

  document.getElementById('bulkShotTextarea').addEventListener('input', (e) => {
    const club = getSelectedClub();
    if (!club) return;
    club.shots = parseShotString(e.target.value);
    persistAndRender({ skipTextareaSync: true });
  });

  document.getElementById('editSelectedClubBtn').addEventListener('click', () => {
    const club = getSelectedClub();
    if (club) openClubModal(club.id);
  });

  // Import modal wiring
  document.getElementById('openImportBtn').addEventListener('click', openImportModal);

  document.querySelectorAll('#importSourceSeg .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => setImportSource(btn.dataset.importSource));
  });

  // TrackMan Screenshot (AI) wiring
  document.getElementById('browseShotImgBtn').addEventListener('click', () => {
    document.getElementById('shotImgInput').click();
  });
  document.getElementById('shotImgInput').addEventListener('change', (e) => {
    if (e.target.files?.length) addShotImageFiles(e.target.files);
    e.target.value = '';
  });

  const imgDz = document.getElementById('shotImgDropzone');
  imgDz.addEventListener('dragover', (e) => {
    e.preventDefault();
    imgDz.classList.add('is-dragover');
  });
  imgDz.addEventListener('dragleave', () => imgDz.classList.remove('is-dragover'));
  imgDz.addEventListener('drop', (e) => {
    e.preventDefault();
    imgDz.classList.remove('is-dragover');
    if (e.dataTransfer?.files?.length) addShotImageFiles(e.dataTransfer.files);
  });

  document.getElementById('clearShotImgsBtn').addEventListener('click', () => {
    clearQueuedShotImages();
    renderScreenshotPreview();
  });
  document.getElementById('scanShotsBtn').addEventListener('click', runScreenshotScan);

  document.getElementById('shotTargetDateInput').addEventListener('change', (e) => {
    const val = (e.target.value || '').trim();
    if (!scannedShotData) return;
    selectedScanDates = new Set();
    if (!val) {
      scannedShotData.dates.forEach((d) => selectedScanDates.add(d.dateISO));
      setShotScanStatus('');
    } else if (scannedShotData.dates.some((d) => d.dateISO === val)) {
      selectedScanDates.add(val);
      setShotScanStatus(`Filtered to ${formatReadableDate(val)} only.`, 'info');
    } else {
      setShotScanStatus(`No shots found for ${formatReadableDate(val)} — pick from detected dates below.`, 'error');
    }
    renderDateFilterChips();
    renderScreenshotPreview();
  });

  document.getElementById('clearTargetDateBtn').addEventListener('click', () => {
    document.getElementById('shotTargetDateInput').value = '';
    if (!scannedShotData) return;
    selectedScanDates = new Set(scannedShotData.dates.map((d) => d.dateISO));
    setShotScanStatus('');
    renderDateFilterChips();
    renderScreenshotPreview();
  });

  document.getElementById('dateNewestBtn').addEventListener('click', () => {
    if (!scannedShotData || !scannedShotData.dates.length) return;
    const newest = scannedShotData.dates[0].dateISO;
    selectedScanDates = new Set([newest]);
    document.getElementById('shotTargetDateInput').value = newest !== 'undated' ? newest : '';
    setShotScanStatus('');
    renderDateFilterChips();
    renderScreenshotPreview();
  });

  document.getElementById('dateAllBtn').addEventListener('click', () => {
    if (!scannedShotData) return;
    selectedScanDates = new Set(scannedShotData.dates.map((d) => d.dateISO));
    document.getElementById('shotTargetDateInput').value = '';
    setShotScanStatus('');
    renderDateFilterChips();
    renderScreenshotPreview();
  });

  document.getElementById('shotSkipDupesChk').addEventListener('change', () => {
    renderScreenshotPreview();
  });

  // Spreadsheet / CSV / JSON wiring
  document.getElementById('browseFileBtn').addEventListener('click', () => {
    document.getElementById('importFileInput').click();
  });
  document.getElementById('importFileInput').addEventListener('change', (e) => {
    handleImportFile(e.target.files?.[0]);
  });

  const dz = document.getElementById('importDropzone');
  dz.addEventListener('dragover', (e) => {
    e.preventDefault();
    dz.classList.add('is-dragover');
  });
  dz.addEventListener('dragleave', () => dz.classList.remove('is-dragover'));
  dz.addEventListener('drop', (e) => {
    e.preventDefault();
    dz.classList.remove('is-dragover');
    handleImportFile(e.dataTransfer?.files?.[0]);
  });

  document.getElementById('importPasteArea').addEventListener('input', (e) => {
    updateImportPreview(e.target.value);
  });

  document.getElementById('confirmImportBtn').addEventListener('click', () => {
    if (!pendingImport) return;
    if (pendingImport.isJsonBackup) {
      state.clubs = pendingImport.rawJsonState.clubs;
      if (pendingImport.rawJsonState.settings) {
        state.settings = { ...state.settings, ...pendingImport.rawJsonState.settings };
      }
      selectedClubId = state.clubs[0]?.id || null;
      document.getElementById('importModal').classList.add('hidden');
      persistAndRender();
      showToast(`Restored backup with ${state.clubs.length} clubs`);
      return;
    }

    const mode = document.querySelector('input[name="importMode"]:checked')?.value || 'append-shots';
    const shotCount = pendingImport.entries.reduce((s, e) => s + e.shots.length, 0);
    const wasScreenshot = Boolean(pendingImport.isScreenshot);
    state.clubs = applyImportToBag(state.clubs, pendingImport.entries, mode);
    if (!state.clubs.some((c) => c.id === selectedClubId)) {
      selectedClubId = state.clubs[0]?.id || null;
    }
    document.getElementById('importModal').classList.add('hidden');
    clearQueuedShotImages();
    persistAndRender();
    showToast(
      wasScreenshot
        ? `Imported ${shotCount} carry shot${shotCount === 1 ? '' : 's'} across ${pendingImport.entries.length} club${pendingImport.entries.length === 1 ? '' : 's'} from TrackMan`
        : `Imported ${pendingImport.entries.length} clubs from spreadsheet`
    );
  });

  // Add/Edit Club modal wiring
  document.getElementById('openAddClubBtn').addEventListener('click', () => openClubModal(null));

  document.getElementById('clubFormName').addEventListener('input', (e) => {
    const id = document.getElementById('clubFormId').value;
    if (!id) {
      document.getElementById('clubFormShort').value = inferShortName(e.target.value);
      document.getElementById('clubFormCategory').value = inferCategory(e.target.value);
    }
  });

  document.getElementById('clubForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const id = document.getElementById('clubFormId').value;
    const name = document.getElementById('clubFormName').value.trim();
    const shortName = document.getElementById('clubFormShort').value.trim() || inferShortName(name);
    const category = document.getElementById('clubFormCategory').value;
    if (!name) return;

    if (id) {
      const existing = state.clubs.find((c) => c.id === id);
      if (existing) {
        existing.name = name;
        existing.shortName = shortName;
        existing.category = category;
        existing.color = selectedModalColor;
      }
      showToast(`Updated ${name}`);
    } else {
      const newClub = {
        id: makeClubId(name),
        name,
        shortName,
        category,
        color: selectedModalColor,
        visible: true,
        shots: [],
      };
      state.clubs.push(newClub);
      selectedClubId = newClub.id;
      showToast(`Added ${name} to bag`);
    }

    document.getElementById('clubModal').classList.add('hidden');
    persistAndRender();
  });

  document.getElementById('deleteClubBtn').addEventListener('click', () => {
    const id = document.getElementById('clubFormId').value;
    const club = state.clubs.find((c) => c.id === id);
    if (!club) return;
    if (!confirm(`Delete "${club.name}" and its ${club.shots.length} shots?`)) return;
    state.clubs = state.clubs.filter((c) => c.id !== id);
    if (selectedClubId === id) {
      selectedClubId = state.clubs[0]?.id || null;
    }
    document.getElementById('clubModal').classList.add('hidden');
    persistAndRender();
    showToast(`Removed ${club.name}`);
  });

  // Modal close buttons & backdrop clicks
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById(btn.dataset.closeModal).classList.add('hidden');
    });
  });

  document.querySelectorAll('.modal-backdrop').forEach((bd) => {
    bd.addEventListener('click', (e) => {
      if (e.target === bd) bd.classList.add('hidden');
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-backdrop').forEach((bd) => bd.classList.add('hidden'));
    }
  });

  wireCloudAndShareEvents();
}

/* ===========================
   CLOUD SYNC, AUTH & SHARE
   =========================== */
function openAuthModal() {
  const configured = isFirebaseConfigured();
  document.getElementById('firebaseSetupNotice').classList.toggle('hidden', configured);
  document.getElementById('authSignedOutPanel').classList.toggle('hidden', !configured || Boolean(currentUser));
  document.getElementById('authSignedInPanel').classList.toggle('hidden', !configured || !currentUser);
  document.getElementById('authErrorMsg').classList.add('hidden');

  if (currentUser) {
    const name = currentUser.displayName || currentUser.email?.split('@')[0] || 'Golfer';
    document.getElementById('accountAvatar').textContent = name.slice(0, 1).toUpperCase();
    document.getElementById('accountName').textContent = name;
    document.getElementById('accountEmail').textContent = currentUser.email || '';
    updateAccountButton();
  }
  document.getElementById('authModal').classList.remove('hidden');
}

function openShareModal() {
  const baseUrl = `${window.location.origin}${window.location.pathname}`;
  document.getElementById('shareAppUrlInput').value = baseUrl;

  const canPublish = isFirebaseConfigured() && Boolean(currentUser);
  document.getElementById('publishShareBtn').disabled = !canPublish;
  document.getElementById('shareNeedsAuthHint').classList.toggle('hidden', canPublish);
  document.getElementById('shareModal').classList.remove('hidden');
}

function setAuthError(msg) {
  const el = document.getElementById('authErrorMsg');
  if (!msg) {
    el.classList.add('hidden');
    el.textContent = '';
  } else {
    el.textContent = msg;
    el.classList.remove('hidden');
  }
}

async function copyInputText(inputId, successMsg) {
  const input = document.getElementById(inputId);
  if (!input) return;
  try {
    await navigator.clipboard.writeText(input.value);
  } catch {
    input.select();
    document.execCommand('copy');
  }
  showToast(successMsg);
}

function wireCloudAndShareEvents() {
  document.getElementById('accountBtn').addEventListener('click', openAuthModal);
  document.getElementById('openShareBtn').addEventListener('click', openShareModal);

  // Auth mode switch (Sign In vs Create Account)
  document.querySelectorAll('#authModeSeg .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      authMode = btn.dataset.authMode;
      document.querySelectorAll('#authModeSeg .seg-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.authMode === authMode);
      });
      document.getElementById('authNameRow').classList.toggle('hidden', authMode !== 'signup');
      document.getElementById('emailAuthSubmitBtn').textContent =
        authMode === 'signup' ? 'Create Account' : 'Sign In';
      document.getElementById('forgotPassBtn').classList.toggle('hidden', authMode === 'signup');
      setAuthError('');
    });
  });

  // Google Sign-In
  document.getElementById('googleSignInBtn').addEventListener('click', async () => {
    setAuthError('');
    try {
      await signInWithGoogle();
      document.getElementById('authModal').classList.add('hidden');
      showToast('Signed in with Google — syncing bag');
    } catch (err) {
      setAuthError(formatAuthError(err));
    }
  });

  // Email Sign-In / Sign-Up
  document.getElementById('emailAuthForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    setAuthError('');
    const email = document.getElementById('authEmailInput').value.trim();
    const pass = document.getElementById('authPassInput').value;
    const name = document.getElementById('authNameInput').value.trim();
    const submitBtn = document.getElementById('emailAuthSubmitBtn');
    submitBtn.disabled = true;

    try {
      if (authMode === 'signup') {
        await signUpWithEmail(email, pass, name);
        showToast('Account created — syncing your bag');
      } else {
        await signInWithEmail(email, pass);
        showToast('Signed in — syncing your bag');
      }
      document.getElementById('authModal').classList.add('hidden');
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      submitBtn.disabled = false;
    }
  });

  // Password Reset
  document.getElementById('forgotPassBtn').addEventListener('click', async () => {
    const email = document.getElementById('authEmailInput').value.trim();
    if (!email) {
      setAuthError('Enter your email address above first, then click Forgot password.');
      return;
    }
    setAuthError('');
    try {
      await sendPasswordReset(email);
      showToast(`Password reset email sent to ${email}`);
    } catch (err) {
      setAuthError(formatAuthError(err));
    }
  });

  // Account Modal actions
  document.getElementById('accountBlankBagBtn').addEventListener('click', () => {
    if (!confirm('Replace your current bag with a clean 13-club blank template?')) return;
    state.clubs = JSON.parse(JSON.stringify(STARTER_BLANK_BAG));
    selectedClubId = state.clubs[0]?.id || null;
    document.getElementById('authModal').classList.add('hidden');
    persistAndRender();
    showToast('Started blank 13-club bag');
  });

  document.getElementById('signOutBtn').addEventListener('click', async () => {
    await signOutUser();
    currentUser = null;
    setSyncStatus('local');
    document.getElementById('authModal').classList.add('hidden');
    showToast('Signed out (changes now save locally)');
  });

  // Share Modal actions
  document.getElementById('copyAppUrlBtn').addEventListener('click', () => {
    copyInputText('shareAppUrlInput', 'App link copied — friends can edit their own clubs!');
  });
  document.getElementById('copyBagUrlBtn').addEventListener('click', () => {
    copyInputText('shareBagUrlInput', 'Read-only bag link copied!');
  });
  document.getElementById('publishShareBtn').addEventListener('click', async () => {
    if (!currentUser) return;
    const btn = document.getElementById('publishShareBtn');
    btn.disabled = true;
    btn.textContent = 'Publishing…';
    try {
      const shareId = await publishSharedBag(currentUser, state);
      const url = `${window.location.origin}${window.location.pathname}?share=${encodeURIComponent(shareId)}`;
      document.getElementById('shareBagUrlInput').value = url;
      document.getElementById('sharedSnapshotRow').classList.remove('hidden');
      showToast('Published live read-only bag link!');
    } catch (err) {
      showToast(err?.message || 'Could not publish share link');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Publish / Update My Share Link';
    }
  });

  // Exit Shared Read-Only View
  document.getElementById('exitSharedBtn').addEventListener('click', () => {
    const cleanUrl = `${window.location.origin}${window.location.pathname}`;
    window.history.replaceState({}, '', cleanUrl);
    isViewingShared = false;
    document.getElementById('sharedBanner').classList.add('hidden');
    const local = loadState();
    state.clubs = local.clubs;
    state.settings = local.settings;
    selectedClubId = state.clubs[0]?.id || null;
    renderAll();
    showToast('Switched back to your own editable bag');
  });
}

async function bootstrapCloud() {
  updateAccountButton();
  if (!isFirebaseConfigured()) return;

  try {
    const res = await initCloud();
    if (!res.configured) return;
    cloudReady = true;

    // Check for ?share= read-only link first
    const params = new URLSearchParams(window.location.search);
    if (params.get('testAppCheck') === '1') {
      const banner = document.createElement('div');
      banner.style.cssText =
        'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:200;max-width:680px;width:calc(100% - 24px);padding:12px 14px;border-radius:10px;font-size:0.82rem;line-height:1.45;background:#0f172a;color:#e2e8f0;border:1px solid #38bdf8;box-shadow:0 12px 30px rgba(0,0,0,0.55);';
      banner.textContent = 'Testing Firebase App Check (Fraud Defense / reCAPTCHA Enterprise) token exchange…';
      document.body.appendChild(banner);
      testAppCheckToken().then((diag) => {
        if (diag.ok) {
          banner.style.borderColor = '#22c55e';
          banner.style.color = '#bbf7d0';
          banner.textContent = `✓ App Check token verified! (token length: ${diag.tokenLength}) — Ready to enable permanently.`;
        } else {
          banner.style.borderColor = '#f43f5e';
          banner.style.color = '#fecdd3';
          banner.textContent = `✗ App Check token failed [${diag.code}]: ${diag.message}`;
        }
      });
    }
    const shareId = params.get('share');
    if (shareId) {
      const shared = await fetchSharedBag(shareId);
      if (shared && Array.isArray(shared.clubs)) {
        isViewingShared = true;
        state.clubs = shared.clubs;
        if (shared.settings) state.settings = { ...state.settings, ...shared.settings };
        selectedClubId = state.clubs[0]?.id || null;
        document.getElementById('sharedBannerText').textContent = `Viewing ${shared.ownerName || 'Golfer'}'s Shared Bag (Read-Only)`;
        document.getElementById('sharedBanner').classList.remove('hidden');
        renderAll();
      } else {
        showToast('Shared bag link not found — showing your local bag.');
      }
    }

    onAuthChange((user) => {
      currentUser = user || null;
      if (!user) {
        stopBagSubscription();
        setSyncStatus('local');
        return;
      }

      setSyncStatus('syncing');
      if (isViewingShared) {
        updateAccountButton();
        return;
      }

      subscribeToUserBag(user.uid, {
        onRemoteData: (remote) => {
          isApplyingRemote = true;
          state.clubs = remote.clubs;
          if (remote.settings) {
            state.settings = { ...state.settings, ...remote.settings };
          }
          if (!state.clubs.some((c) => c.id === selectedClubId)) {
            selectedClubId = state.clubs[0]?.id || null;
          }
          saveState(state);
          renderAll();
          isApplyingRemote = false;
          setSyncStatus(remote.fromCache && remote.hasPendingWrites ? 'offline' : 'synced');
        },
        onFirstTimeEmpty: () => {
          // First sign-in on a brand-new account: save current bag to cloud so sync starts immediately
          queueSaveUserBag(user.uid, state, {
            onSaving: () => setSyncStatus('syncing'),
            onSaved: () => setSyncStatus('synced'),
            onError: () => setSyncStatus('offline'),
          });
        },
        onError: () => setSyncStatus('offline'),
      });
    });
  } catch (err) {
    console.warn('Cloud sync init skipped (running in Local Mode):', err);
    setSyncStatus('local');
  }
}

// Initialize
wireEvents();
renderAll();
bootstrapCloud();
