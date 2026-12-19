export const DURATIONS = [30, 60, 120, 300, 600];

export const DEFAULT_CONFIG = Object.freeze({
  add: true,
  sub: true,
  mul: true,
  div: true,
  addLeftMin: 2,
  addLeftMax: 100,
  addRightMin: 2,
  addRightMax: 100,
  mulLeftMin: 2,
  mulLeftMax: 12,
  mulRightMin: 2,
  mulRightMax: 100,
  duration: 120,
});

export const MIN_BOUND = -1000000;
export const MAX_BOUND = 1000000;

const SEED_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const STATS_STORAGE_KEY = "setamac.stats.v1";
export const RECENT_STATS_LIMIT = 10;

/**
 * Returns the UTC calendar-day key (YYYY-MM-DD).
 */
export function getDailyDateKey(date = new Date()) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Returns a deterministic, obscured 6-character seed for the UTC calendar day.
 */
export function getDailySeed(date = new Date()) {
  const rng = createRng(`setamac-daily:${getDailyDateKey(date)}`);
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += SEED_ALPHABET[Math.floor(rng() * SEED_ALPHABET.length)];
  }
  return code;
}

export function isTodayDailySeed(seed, date = new Date()) {
  return seed === getDailySeed(date);
}

/**
 * Generates a short, readable, unambiguous random seed using Web Crypto
 * (with Math.random fallback for older non-crypto environments).
 */
export function generateRandomSeed(length = 6) {
  const bytes = new Uint8Array(length);
  if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  let out = "";
  for (let i = 0; i < length; i++) {
    out += SEED_ALPHABET[bytes[i] % SEED_ALPHABET.length];
  }
  return out;
}

/**
 * 128-bit string hash (cyrb128) producing four 32-bit unsigned seeds.
 */
function cyrb128(str) {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  return [(h1 ^ h2 ^ h3 ^ h4) >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0];
}

/**
 * Small Fast Counter (sfc32) deterministic PRNG returning floats in [0, 1).
 */
function sfc32(a, b, c, d) {
  return function next() {
    a |= 0;
    b |= 0;
    c |= 0;
    d |= 0;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
}

/**
 * Creates a deterministic PRNG seeded by any string.
 */
export function createRng(seed) {
  const [a, b, c, d] = cyrb128(String(seed));
  const rng = sfc32(a, b, c, d);
  // Warm up state to avoid any initial correlation on short/similar seeds.
  for (let i = 0; i < 15; i++) rng();
  return rng;
}

function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

function randNonZeroInt(rng, min, max) {
  if (min > 0 || max < 0) {
    return randInt(rng, min, max);
  }
  const count = max - min; // excludes 0
  const pick = Math.floor(rng() * count);
  const value = min + pick;
  return value >= 0 ? value + 1 : value;
}

function parseStrictInt(value) {
  if (typeof value === "number") {
    return Number.isInteger(value) ? value : null;
  }
  const trimmed = String(value ?? "").trim();
  if (!/^-?\d+$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function clampBound(n) {
  return Math.max(MIN_BOUND, Math.min(MAX_BOUND, n));
}

/**
 * Validates and normalizes raw configuration fields.
 * Returns { ok: true, config } or { ok: false, error }.
 */
export function normalizeConfig(raw) {
  const add = Boolean(raw.add);
  const sub = Boolean(raw.sub);
  const mul = Boolean(raw.mul);
  const div = Boolean(raw.div);

  if (!add && !sub && !mul && !div) {
    return { ok: false, error: "Select at least one operation." };
  }

  const fields = [
    ["addLeftMin", raw.addLeftMin],
    ["addLeftMax", raw.addLeftMax],
    ["addRightMin", raw.addRightMin],
    ["addRightMax", raw.addRightMax],
    ["mulLeftMin", raw.mulLeftMin],
    ["mulLeftMax", raw.mulLeftMax],
    ["mulRightMin", raw.mulRightMin],
    ["mulRightMax", raw.mulRightMax],
  ];

  const nums = {};
  for (const [key, val] of fields) {
    const parsed = parseStrictInt(val);
    if (parsed === null) {
      return { ok: false, error: "All range bounds must be whole numbers." };
    }
    if (parsed < MIN_BOUND || parsed > MAX_BOUND) {
      return {
        ok: false,
        error: `Range bounds must be between ${MIN_BOUND.toLocaleString()} and ${MAX_BOUND.toLocaleString()}.`,
      };
    }
    nums[key] = clampBound(parsed);
  }

  const [addLeftMin, addLeftMax] =
    nums.addLeftMin <= nums.addLeftMax
      ? [nums.addLeftMin, nums.addLeftMax]
      : [nums.addLeftMax, nums.addLeftMin];
  const [addRightMin, addRightMax] =
    nums.addRightMin <= nums.addRightMax
      ? [nums.addRightMin, nums.addRightMax]
      : [nums.addRightMax, nums.addRightMin];
  const [mulLeftMin, mulLeftMax] =
    nums.mulLeftMin <= nums.mulLeftMax
      ? [nums.mulLeftMin, nums.mulLeftMax]
      : [nums.mulLeftMax, nums.mulLeftMin];
  const [mulRightMin, mulRightMax] =
    nums.mulRightMin <= nums.mulRightMax
      ? [nums.mulRightMin, nums.mulRightMax]
      : [nums.mulRightMax, nums.mulRightMin];

  if (div && mulLeftMin === 0 && mulLeftMax === 0) {
    return {
      ok: false,
      error: "Division requires a non-zero value in the first multiplication range.",
    };
  }

  const duration = parseStrictInt(raw.duration);
  if (!DURATIONS.includes(duration)) {
    return { ok: false, error: "Choose a valid duration." };
  }

  return {
    ok: true,
    config: {
      add,
      sub,
      mul,
      div,
      addLeftMin,
      addLeftMax,
      addRightMin,
      addRightMax,
      mulLeftMin,
      mulLeftMax,
      mulRightMin,
      mulRightMax,
      duration,
    },
  };
}

/**
 * Returns true if the configuration can generate negative answers.
 */
export function canProduceNegativeAnswer(config) {
  if (config.add && config.addLeftMin + config.addRightMin < 0) return true;
  if (config.sub && config.addRightMin < 0) return true;
  if (config.mul) {
    const products = [
      config.mulLeftMin * config.mulRightMin,
      config.mulLeftMin * config.mulRightMax,
      config.mulLeftMax * config.mulRightMin,
      config.mulLeftMax * config.mulRightMax,
    ];
    if (Math.min(...products) < 0) return true;
  }
  if (config.div && config.mulRightMin < 0) return true;
  return false;
}

/**
 * Creates a deterministic problem generator matching arithmetic.zetamac.com.
 * - Addition: a + b
 * - Subtraction: (a + b) - a = b (addition in reverse)
 * - Multiplication: a * b
 * - Division: (a * b) / a = b (multiplication in reverse, non-zero divisor)
 */
export function createProblemGenerator(config, seed) {
  const rng = createRng(seed);
  const ops = [];
  if (config.add) ops.push("add");
  if (config.sub) ops.push("sub");
  if (config.mul) ops.push("mul");
  if (config.div) ops.push("div");

  return function nextProblem() {
    const op = ops[Math.floor(rng() * ops.length)];

    if (op === "add") {
      const a = randInt(rng, config.addLeftMin, config.addLeftMax);
      const b = randInt(rng, config.addRightMin, config.addRightMax);
      return { op, text: `${a} + ${b}`, answer: a + b };
    }

    if (op === "sub") {
      const a = randInt(rng, config.addLeftMin, config.addLeftMax);
      const b = randInt(rng, config.addRightMin, config.addRightMax);
      return { op, text: `${a + b} \u2013 ${a}`, answer: b };
    }

    if (op === "mul") {
      const a = randInt(rng, config.mulLeftMin, config.mulLeftMax);
      const b = randInt(rng, config.mulRightMin, config.mulRightMax);
      const product = a * b || 0;
      return { op, text: `${a} \u00d7 ${b}`, answer: product };
    }

    const a = randNonZeroInt(rng, config.mulLeftMin, config.mulLeftMax);
    const b = randInt(rng, config.mulRightMin, config.mulRightMax);
    const dividend = a * b || 0;
    return { op, text: `${dividend} \u00f7 ${a}`, answer: b || 0 };
  };
}

export function isDefaultConfig(config) {
  return Object.keys(DEFAULT_CONFIG).every((key) => config[key] === DEFAULT_CONFIG[key]);
}

const PARAM_KEYS = {
  add: "add",
  sub: "sub",
  mul: "mul",
  div: "div",
  addLeftMin: "al0",
  addLeftMax: "al1",
  addRightMin: "ar0",
  addRightMax: "ar1",
  mulLeftMin: "ml0",
  mulLeftMax: "ml1",
  mulRightMin: "mr0",
  mulRightMax: "mr1",
  duration: "d",
};

/**
 * Serializes seed and any non-default config values into URLSearchParams.
 */
export function serializeStateToParams(config, seed) {
  const params = new URLSearchParams();
  if (seed) {
    params.set("seed", seed);
  }
  for (const [field, param] of Object.entries(PARAM_KEYS)) {
    if (config[field] !== DEFAULT_CONFIG[field]) {
      params.set(param, typeof config[field] === "boolean" ? (config[field] ? "1" : "0") : String(config[field]));
    }
  }
  return params;
}

/**
 * Parses seed and config overrides from URLSearchParams, falling back to defaults.
 */
export function parseStateFromParams(search) {
  const params = new URLSearchParams(search);
  const seed = (params.get("seed") || "").trim();
  const raw = { ...DEFAULT_CONFIG };

  for (const [field, param] of Object.entries(PARAM_KEYS)) {
    if (!params.has(param)) continue;
    const val = params.get(param);
    if (typeof DEFAULT_CONFIG[field] === "boolean") {
      raw[field] = val === "1" || val === "true";
    } else {
      raw[field] = val;
    }
  }

  const normalized = normalizeConfig(raw);
  return {
    seed,
    config: normalized.ok ? normalized.config : { ...DEFAULT_CONFIG },
  };
}

/**
 * Produces a concise summary string describing the attempt's configuration.
 */
export function formatConfigSummary(config) {
  if (isDefaultConfig(config)) {
    return `${config.duration} seconds \u00b7 Default settings`;
  }

  const ops = [];
  if (config.add) ops.push("+");
  if (config.sub) ops.push("\u2013");
  if (config.mul) ops.push("\u00d7");
  if (config.div) ops.push("\u00f7");

  const parts = [`${config.duration}s`, ops.join(" ")];
  const addChanged =
    config.addLeftMin !== DEFAULT_CONFIG.addLeftMin ||
    config.addLeftMax !== DEFAULT_CONFIG.addLeftMax ||
    config.addRightMin !== DEFAULT_CONFIG.addRightMin ||
    config.addRightMax !== DEFAULT_CONFIG.addRightMax;
  const mulChanged =
    config.mulLeftMin !== DEFAULT_CONFIG.mulLeftMin ||
    config.mulLeftMax !== DEFAULT_CONFIG.mulLeftMax ||
    config.mulRightMin !== DEFAULT_CONFIG.mulRightMin ||
    config.mulRightMax !== DEFAULT_CONFIG.mulRightMax;

  if ((config.add || config.sub) && addChanged) {
    parts.push(`(${config.addLeftMin}\u2013${config.addLeftMax})+(${config.addRightMin}\u2013${config.addRightMax})`);
  }
  if ((config.mul || config.div) && mulChanged) {
    parts.push(`(${config.mulLeftMin}\u2013${config.mulLeftMax})\u00d7(${config.mulRightMin}\u2013${config.mulRightMax})`);
  }

  return parts.join(" \u00b7 ");
}

/**
 * Formats a compact shareable result line for copying to chat.
 */
export function formatResultText(score, seed, config, { isDaily = false } = {}) {
  const isDefault = isDefaultConfig(config);
  if (isDaily) {
    return isDefault
      ? `Setamac Daily: ${score} | seed: ${seed}`
      : `Setamac Daily: ${score} | seed: ${seed} | ${formatConfigSummary(config)}`;
  }
  const suffix = isDefault ? `${config.duration}s` : formatConfigSummary(config);
  return `Setamac: ${score} | seed: ${seed} | ${suffix}`;
}

function isNonNegativeInt(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

export function createEmptyStats() {
  return { best: null, recent: [], daily: null };
}

/**
 * Safely parses and validates serialized stats JSON from localStorage.
 */
export function parseStats(raw) {
  if (!raw || typeof raw !== "string") return createEmptyStats();
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return createEmptyStats();

    const best = isNonNegativeInt(parsed.best) ? parsed.best : null;
    const recent = Array.isArray(parsed.recent)
      ? parsed.recent.filter(isNonNegativeInt).slice(-RECENT_STATS_LIMIT)
      : [];
    const daily =
      parsed.daily &&
      typeof parsed.daily === "object" &&
      typeof parsed.daily.date === "string" &&
      DATE_KEY_RE.test(parsed.daily.date) &&
      isNonNegativeInt(parsed.daily.score)
        ? { date: parsed.daily.date, score: parsed.daily.score }
        : null;

    return { best, recent, daily };
  } catch {
    return createEmptyStats();
  }
}

/**
 * Records a completed attempt. Only default-settings runs count toward
 * all-time best, the rolling 10-run average, and the first daily score.
 */
export function recordAttempt(stats, { score, config, isDaily = false, dailyDateKey = null }) {
  if (!isDefaultConfig(config) || !isNonNegativeInt(score)) {
    return { stats, isNewBest: false };
  }

  const recent = [...stats.recent, score].slice(-RECENT_STATS_LIMIT);
  const isNewBest = stats.best !== null && score > stats.best;
  const best = stats.best === null || score > stats.best ? score : stats.best;

  let daily = stats.daily;
  if (isDaily) {
    const dateKey = dailyDateKey || getDailyDateKey();
    if (!daily || daily.date !== dateKey) {
      daily = { date: dateKey, score };
    }
  }

  return {
    stats: { best, recent, daily },
    isNewBest,
  };
}

/**
 * Computes display values from saved stats for the given date (UTC).
 */
export function getStatsSummary(stats, date = new Date()) {
  const dateKey = getDailyDateKey(date);
  const recentCount = stats.recent.length;
  const average =
    recentCount > 0
      ? Number((stats.recent.reduce((sum, n) => sum + n, 0) / recentCount).toFixed(1))
      : null;
  const dailyScore =
    stats.daily && stats.daily.date === dateKey ? stats.daily.score : null;

  return {
    best: stats.best,
    average,
    recentCount,
    dailyScore,
  };
}

/**
 * Returns a sorted copy of completed question timing entries.
 * mode: "slowest" (longest time first, tie-broken by original order) or "order".
 */
export function sortCompletedProblems(items, mode = "slowest") {
  const copy = [...items];
  if (mode === "order") {
    return copy.sort((a, b) => a.index - b.index);
  }
  return copy.sort((a, b) => b.durationMs - a.durationMs || a.index - b.index);
}

/**
 * Formats a question duration in milliseconds as seconds (e.g. "1.42s").
 */
export function formatProblemTime(durationMs) {
  const seconds = Math.max(0, durationMs) / 1000;
  return `${seconds.toFixed(2)}s`;
}
