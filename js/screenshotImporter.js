// TrackMan App Screenshot Importer powered by Firebase AI Logic (Gemini Vision)
import {
  CDN_BASE,
  getAppCheckInitError,
  getFirebaseApp,
  getFirebaseAppCheck,
  initCloud,
  refreshAppCheckToken,
} from './cloud.js';
import { FIREBASE_CONFIG, isFirebaseConfigured } from './firebase-config.js';
import { canonicalClubKey } from './importer.js';

const AI_MODEL_CANDIDATES = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash'];
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

let aiSdk = null;
let aiInstance = null;

async function ensureAiClient() {
  if (!isFirebaseConfigured()) {
    throw new Error('Firebase is not configured yet.');
  }
  // Always await initCloud() so Firebase App Check finishes initializing before getAI()
  const res = await initCloud();
  if (!res.configured) throw new Error('Firebase is not configured yet.');
  const app = getFirebaseApp();
  if (!app) throw new Error('Firebase app failed to initialize.');
  if (!aiSdk) {
    aiSdk = await import(`${CDN_BASE}/firebase-ai.js`);
  }
  if (!aiInstance) {
    aiInstance = aiSdk.getAI(app, { backend: new aiSdk.GoogleAIBackend() });
  }
  if (getFirebaseAppCheck()) {
    try {
      await refreshAppCheckToken(false);
    } catch (err) {
      // Force-refresh once if the cached token in IndexedDB is stale
      await refreshAppCheckToken(true);
    }
  }
  return { aiSdk, ai: aiInstance };
}

async function fileToGenerativePart(file) {
  let blob = file;
  let mimeType = file.type || 'image/png';

  // Only downscale very large images (> 4MB) so TrackMan decimal digits stay razor sharp
  if (file.size > MAX_IMAGE_BYTES) {
    try {
      const bitmap = await createImageBitmap(file);
      const maxDim = 2200;
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const resized = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
      if (resized) {
        blob = resized;
        mimeType = 'image/jpeg';
      }
      bitmap.close();
    } catch {
      // Fall back to original file
    }
  }

  const base64 = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = () => reject(new Error(`Could not read image ${file.name}`));
    reader.readAsDataURL(blob);
  });

  return {
    inlineData: {
      data: base64,
      mimeType,
    },
  };
}

function normalizeDateISO(dateISO, dateLabel) {
  const cleanISO = String(dateISO || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleanISO)) return cleanISO;
  const label = String(dateLabel || '').trim();
  if (label && label.toLowerCase() !== 'undated') {
    const parsed = new Date(label);
    if (!Number.isNaN(parsed.getTime())) {
      const y = parsed.getFullYear();
      const m = String(parsed.getMonth() + 1).padStart(2, '0');
      const d = String(parsed.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }
  return 'undated';
}

export function formatReadableDate(dateISO, fallbackLabel = '') {
  if (!dateISO || dateISO === 'undated') return fallbackLabel || 'Undated';
  const parts = dateISO.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return fallbackLabel || dateISO;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  if (Number.isNaN(dt.getTime())) return fallbackLabel || dateISO;
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function buildTrackManPrompt() {
  return [
    'You are reading a TrackMan Golf app screenshot (such as Map My Bag or Shot History).',
    'Extract ONLY individual shot CARRY yardages and their dates.',
    'Strict rules:',
    '1. clubType: Read the standard club type from the subtitle under the club model name (for example "Driver • Callaway" -> "Driver", "8 Iron • TaylorMade" -> "8 Iron", "3 Wood • Callaway" -> "3 Wood", "Pitching Wedge" -> "PW", or loft like "56°"). Prefer standard club type over model name ("R9", "Paradym Ai Smoke").',
    '2. IGNORE the top "Averages" summary box (e.g. Carry average and Total average). Extract ONLY the individual shot rows listed under "Shots".',
    '3. On each TrackMan Map My Bag shot row (e.g. "248.7 yds • 277.9 yds" with "Nov 18, 2026" below it): extract ONLY the FIRST number before the dot separator ("•"), which is Carry. NEVER extract the second number (Total). Ignore ball speed, club speed, spin, and left/right dispersion.',
    '4. For each shot, extract the date shown directly under that shot (or the date group header above it) as YYYY-MM-DD in dateISO and the display string in dateLabel (e.g. "Nov 29, 2026"). If no date is shown, set dateISO to "" and dateLabel to "Undated".',
    '5. Preserve exact decimal values (e.g. 248.7, 144.5) and top-to-bottom order. Do not invent or round shots.',
  ].join('\n');
}

function buildResponseSchema(Schema) {
  return Schema.object({
    properties: {
      clubType: Schema.string({
        description: 'Standard club type like "Driver", "3 Wood", "8 Iron", "PW", "56°".',
      }),
      clubModel: Schema.string({
        description: 'Optional club model shown in title (e.g. "Paradym Ai Smoke", "R9"), or empty string.',
      }),
      shots: Schema.array({
        description: 'Individual shots from the Shots list ONLY (excluding Averages summary).',
        items: Schema.object({
          properties: {
            carry: Schema.number({
              description: 'Carry distance in yards ONLY (first number before the dot separator).',
            }),
            dateISO: Schema.string({
              description: 'Shot date in YYYY-MM-DD format, or empty string if none visible.',
            }),
            dateLabel: Schema.string({
              description: 'Shot date as shown on screen (e.g. "Nov 29, 2026"), or "Undated".',
            }),
          },
          required: ['carry', 'dateISO', 'dateLabel'],
        }),
      }),
    },
    required: ['clubType', 'shots'],
  });
}

function isModelUnavailableError(err) {
  const msg = String(err?.message || err?.code || '').toLowerCase();
  return (
    msg.includes('not found') ||
    msg.includes('404') ||
    msg.includes('not supported') ||
    msg.includes('deprecated') ||
    msg.includes('shutdown') ||
    msg.includes('invalid model')
  );
}

async function scanSingleScreenshot(file, aiSdkRef, aiRef) {
  const imagePart = await fileToGenerativePart(file);
  const prompt = buildTrackManPrompt();
  const responseSchema = buildResponseSchema(aiSdkRef.Schema);

  let lastErr = null;
  for (const modelName of AI_MODEL_CANDIDATES) {
    try {
      const model = aiSdkRef.getGenerativeModel(aiRef, {
        model: modelName,
        generationConfig: {
          temperature: 0,
          responseMimeType: 'application/json',
          responseSchema,
        },
      });
      let result;
      try {
        result = await model.generateContent([prompt, imagePart]);
      } catch (genErr) {
        const genMsg = String(genErr?.message || '').toLowerCase();
        if (
          getFirebaseAppCheck() &&
          (genMsg.includes('app check') || genMsg.includes('401') || genMsg.includes('unauthenticated'))
        ) {
          // Auto-recover from stale/expired cached App Check token on long-open tabs
          await refreshAppCheckToken(true);
          result = await model.generateContent([prompt, imagePart]);
        } else {
          throw genErr;
        }
      }
      const rawText = result.response.text();
      const parsed = JSON.parse(rawText);
      const clubType = String(parsed.clubType || parsed.clubModel || 'Unknown Club').trim();
      const clubModel = String(parsed.clubModel || '').trim();
      const shots = Array.isArray(parsed.shots)
        ? parsed.shots
            .map((s, idx) => {
              const carry = Number(s?.carry);
              if (Number.isNaN(carry) || carry <= 5 || carry >= 500) return null;
              const dateISO = normalizeDateISO(s?.dateISO, s?.dateLabel);
              const dateLabel = formatReadableDate(dateISO, s?.dateLabel);
              return {
                id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}_${idx}`,
                carry: Number(carry.toFixed(1)),
                dateISO,
                dateLabel,
                sourceFile: file.name,
              };
            })
            .filter(Boolean)
        : [];

      return {
        fileName: file.name,
        clubType,
        clubModel,
        modelUsed: modelName,
        shots,
      };
    } catch (err) {
      lastErr = err;
      if (isModelUnavailableError(err)) {
        continue;
      }
      throw err;
    }
  }

  throw lastErr || new Error('Could not reach a supported Gemini model.');
}

export function matchClubInBag(existingClubs, clubType, clubModel = '') {
  const candidates = [clubType, clubModel, `${clubModel} ${clubType}`].filter(Boolean);
  for (const name of candidates) {
    const key = canonicalClubKey(name);
    const match = existingClubs.find(
      (c) =>
        c.name.toLowerCase() === name.toLowerCase() ||
        c.shortName.toLowerCase() === name.toLowerCase() ||
        (key && (canonicalClubKey(c.name) === key || canonicalClubKey(c.shortName) === key))
    );
    if (match) return match;
  }
  return null;
}

/**
 * Scan 1 or more TrackMan screenshots via Firebase AI Logic and group shots by club.
 */
export async function scanTrackManScreenshots(files, existingClubs = [], onProgress = null) {
  const list = Array.from(files || []).filter((f) => f && f.type.startsWith('image/'));
  if (!list.length) {
    throw new Error('Please choose at least one TrackMan screenshot image.');
  }

  const { aiSdk: aiSdkRef, ai: aiRef } = await ensureAiClient();
  const groupMap = new Map();
  let modelUsed = '';

  for (let i = 0; i < list.length; i++) {
    const file = list[i];
    if (onProgress) onProgress(i + 1, list.length, file.name);
    const res = await scanSingleScreenshot(file, aiSdkRef, aiRef);
    modelUsed = res.modelUsed || modelUsed;

    const matchedClub = matchClubInBag(existingClubs, res.clubType, res.clubModel);
    const groupKey = matchedClub
      ? `club:${matchedClub.id}`
      : `new:${canonicalClubKey(res.clubType) || res.clubType.toLowerCase()}`;

    if (!groupMap.has(groupKey)) {
      groupMap.set(groupKey, {
        groupKey,
        detectedClubType: res.clubType,
        detectedClubModel: res.clubModel,
        targetClubId: matchedClub ? matchedClub.id : '__new__',
        newClubName: res.clubModel && !res.clubModel.toLowerCase().includes(res.clubType.toLowerCase())
          ? `${res.clubModel} ${res.clubType}`.trim()
          : res.clubType,
        shots: [],
      });
    }
    groupMap.get(groupKey).shots.push(...res.shots);
  }

  const groups = Array.from(groupMap.values());
  const dateCounts = new Map();
  groups.forEach((g) => {
    g.shots.forEach((s) => {
      if (!dateCounts.has(s.dateISO)) {
        dateCounts.set(s.dateISO, { dateISO: s.dateISO, dateLabel: s.dateLabel, count: 0 });
      }
      dateCounts.get(s.dateISO).count += 1;
    });
  });

  // Sort dates newest first, with 'undated' last
  const dates = Array.from(dateCounts.values()).sort((a, b) => {
    if (a.dateISO === 'undated') return 1;
    if (b.dateISO === 'undated') return -1;
    return b.dateISO.localeCompare(a.dateISO);
  });

  return {
    groups,
    dates,
    modelUsed,
    fileCount: list.length,
  };
}

export function formatAiScanError(err) {
  const msg = String(err?.message || err || '');
  const lower = msg.toLowerCase();
  const appCheckErr = getAppCheckInitError();
  const detail = msg ? ` (Details: ${msg.slice(0, 220)})` : '';

  if (
    lower.includes('app check') ||
    lower.includes('appcheck') ||
    lower.includes('recaptcha') ||
    lower.includes('attestation') ||
    lower.includes('unauthenticated') ||
    lower.includes('401') ||
    appCheckErr
  ) {
    const initNote = appCheckErr ? ` [App Check init: ${appCheckErr.message || appCheckErr}]` : '';
    return `Firebase App Check blocked this scan. Verify "${window.location.hostname}" is in your reCAPTCHA Enterprise key's domain list and App Check is registered — or temporarily Unenforce App Check on Firebase AI Logic.${initNote}${detail}`;
  }
  if (lower.includes('quota') || lower.includes('429') || lower.includes('resource_exhausted')) {
    return `Gemini API rate limit reached. Wait a few seconds and try scanning again.${detail}`;
  }
  if (
    lower.includes('permission_denied') ||
    lower.includes('api has not been used') ||
    lower.includes('403')
  ) {
    const pid = FIREBASE_CONFIG.projectId || 'your project';
    return `Permission denied (403) on "${pid}". If App Check is enforced on Firebase AI Logic, check App Check/reCAPTCHA setup or verify AI Logic is enabled.${detail}`;
  }
  return msg || 'Could not scan screenshot. Please try a clearer image.';
}
