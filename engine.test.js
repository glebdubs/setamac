import assert from "node:assert/strict";
import {
  DEFAULT_CONFIG,
  canProduceNegativeAnswer,
  createEmptyStats,
  createProblemGenerator,
  formatConfigSummary,
  formatProblemTime,
  formatResultText,
  generateRandomSeed,
  getDailySeed,
  getStatsSummary,
  isDefaultConfig,
  isTodayDailySeed,
  normalizeConfig,
  parseStateFromParams,
  parseStats,
  recordAttempt,
  serializeStateToParams,
  sortCompletedProblems,
} from "./engine.js";

function evalDisplayed(text) {
  const match = text.match(/^(-?\d+)\s+([+\u2013\u00d7\u00f7])\s+(-?\d+)$/);
  assert.ok(match, `Unexpected problem format: ${text}`);
  const left = Number(match[1]);
  const op = match[2];
  const right = Number(match[3]);
  if (op === "+") return left + right;
  if (op === "\u2013") return left - right;
  if (op === "\u00d7") return left * right;
  if (op === "\u00f7") {
    assert.notEqual(right, 0, "Division by zero generated");
    assert.equal(left % right === 0, true, "Non-integer division generated");
    return left / right || 0;
  }
  throw new Error(`Unknown operator: ${op}`);
}

// 1. Determinism for same seed + config
{
  const g1 = createProblemGenerator(DEFAULT_CONFIG, "match-42");
  const g2 = createProblemGenerator(DEFAULT_CONFIG, "match-42");
  const seq1 = Array.from({ length: 200 }, () => g1());
  const seq2 = Array.from({ length: 200 }, () => g2());
  assert.deepEqual(seq1, seq2);
}

// 2. Different seeds yield different sequences
{
  const g1 = createProblemGenerator(DEFAULT_CONFIG, "seed-a");
  const g2 = createProblemGenerator(DEFAULT_CONFIG, "seed-b");
  const seq1 = Array.from({ length: 50 }, () => g1().text);
  const seq2 = Array.from({ length: 50 }, () => g2().text);
  assert.notDeepEqual(seq1, seq2);
}

// 3. Similar short seeds diverge immediately
{
  const g1 = createProblemGenerator(DEFAULT_CONFIG, "1");
  const g2 = createProblemGenerator(DEFAULT_CONFIG, "2");
  const seq1 = Array.from({ length: 20 }, () => g1().text);
  const seq2 = Array.from({ length: 20 }, () => g2().text);
  assert.notDeepEqual(seq1, seq2);
}

// 4. Generated answers match displayed expression and respect Zetamac ranges
{
  const gen = createProblemGenerator(DEFAULT_CONFIG, "verify-bounds");
  const seenOps = new Set();
  for (let i = 0; i < 1000; i++) {
    const p = gen();
    seenOps.add(p.op);
    assert.equal(evalDisplayed(p.text), p.answer);
    const [, lStr, , rStr] = p.text.match(/^(-?\d+)\s+(.)\s+(-?\d+)$/);
    const l = Number(lStr);
    const r = Number(rStr);
    if (p.op === "add") {
      assert.ok(l >= 2 && l <= 100 && r >= 2 && r <= 100);
    } else if (p.op === "sub") {
      assert.ok(r >= 2 && r <= 100 && p.answer >= 2 && p.answer <= 100);
    } else if (p.op === "mul") {
      assert.ok(l >= 2 && l <= 12 && r >= 2 && r <= 100);
    } else if (p.op === "div") {
      assert.ok(r >= 2 && r <= 12 && p.answer >= 2 && p.answer <= 100);
    }
  }
  assert.deepEqual([...seenOps].sort(), ["add", "div", "mul", "sub"]);
}

// 5. Division skips 0 when range spans 0, and rejects 0..0
{
  const zeroOnly = normalizeConfig({
    ...DEFAULT_CONFIG,
    mulLeftMin: 0,
    mulLeftMax: 0,
    div: true,
  });
  assert.equal(zeroOnly.ok, false);

  const spanning = normalizeConfig({
    ...DEFAULT_CONFIG,
    add: false,
    sub: false,
    mul: false,
    div: true,
    mulLeftMin: -2,
    mulLeftMax: 2,
    mulRightMin: 1,
    mulRightMax: 5,
  });
  assert.equal(spanning.ok, true);
  const gen = createProblemGenerator(spanning.config, "no-zero-div");
  const divisors = new Set();
  for (let i = 0; i < 500; i++) {
    const p = gen();
    assert.equal(evalDisplayed(p.text), p.answer);
    const divisor = Number(p.text.split("\u00f7")[1].trim());
    assert.notEqual(divisor, 0);
    divisors.add(divisor);
  }
  assert.deepEqual([...divisors].sort((a, b) => a - b), [-2, -1, 1, 2]);
}

// 6. Normalization swaps reversed ranges and validates operations/duration
{
  const swapped = normalizeConfig({
    ...DEFAULT_CONFIG,
    addLeftMin: "50",
    addLeftMax: "10",
    duration: "60",
  });
  assert.equal(swapped.ok, true);
  assert.equal(swapped.config.addLeftMin, 10);
  assert.equal(swapped.config.addLeftMax, 50);
  assert.equal(swapped.config.duration, 60);

  assert.equal(
    normalizeConfig({ ...DEFAULT_CONFIG, add: false, sub: false, mul: false, div: false }).ok,
    false
  );
  assert.equal(normalizeConfig({ ...DEFAULT_CONFIG, duration: 999 }).ok, false);
  assert.equal(normalizeConfig({ ...DEFAULT_CONFIG, addLeftMin: "abc" }).ok, false);
  assert.equal(normalizeConfig({ ...DEFAULT_CONFIG, addLeftMin: "1.5" }).ok, false);
}

// 7. Negative answer detection
{
  assert.equal(canProduceNegativeAnswer(DEFAULT_CONFIG), false);
  assert.equal(
    canProduceNegativeAnswer({ ...DEFAULT_CONFIG, addRightMin: -5 }),
    true
  );
  assert.equal(
    canProduceNegativeAnswer({ ...DEFAULT_CONFIG, mulLeftMin: -3 }),
    true
  );
}

// 8. URL serialization only includes seed + non-default params, and round-trips
{
  const defaultParams = serializeStateToParams(DEFAULT_CONFIG, "abc123");
  assert.equal(defaultParams.toString(), "seed=abc123");
  assert.equal(isDefaultConfig(DEFAULT_CONFIG), true);

  const custom = {
    ...DEFAULT_CONFIG,
    sub: false,
    mulLeftMax: 20,
    duration: 60,
  };
  const customParams = serializeStateToParams(custom, "friday-night");
  assert.equal(customParams.get("seed"), "friday-night");
  assert.equal(customParams.get("sub"), "0");
  assert.equal(customParams.get("ml1"), "20");
  assert.equal(customParams.get("d"), "60");
  assert.equal(customParams.has("add"), false);

  const parsed = parseStateFromParams(`?${customParams.toString()}`);
  assert.equal(parsed.seed, "friday-night");
  assert.deepEqual(parsed.config, custom);

  // Invalid query falls back safely to defaults
  const fallback = parseStateFromParams("?seed=ok&d=9999");
  assert.equal(fallback.seed, "ok");
  assert.deepEqual(fallback.config, DEFAULT_CONFIG);
}

// 9. Random seed format & summary formatting
{
  const seed = generateRandomSeed();
  assert.match(seed, /^[a-z0-9]{6}$/);
  assert.equal(formatConfigSummary(DEFAULT_CONFIG), "120 seconds \u00b7 Default settings");
  assert.ok(
    formatConfigSummary({ ...DEFAULT_CONFIG, duration: 60, sub: false, div: false }).includes("60s")
  );
}

// 10. Obscured daily seed generation, UTC rollover, and result formatting
{
  const morning = new Date("2026-12-17T01:00:00.000Z");
  const beforeMidnight = new Date("2026-12-17T23:59:59.999Z");
  const afterMidnight = new Date("2026-12-18T00:00:00.000Z");

  const day1a = getDailySeed(morning);
  const day1b = getDailySeed(beforeMidnight);
  const day2 = getDailySeed(afterMidnight);

  assert.equal(day1a, day1b);
  assert.notEqual(day1a, day2);
  assert.match(day1a, /^[a-z0-9]{6}$/);
  assert.match(day2, /^[a-z0-9]{6}$/);
  assert.ok(!day1a.includes("2026") && !day1a.includes("1217"));

  assert.equal(isTodayDailySeed(day1a, beforeMidnight), true);
  assert.equal(isTodayDailySeed(day1a, afterMidnight), false);

  const g1 = createProblemGenerator(DEFAULT_CONFIG, day1a);
  const g2 = createProblemGenerator(DEFAULT_CONFIG, day2);
  assert.notDeepEqual(
    Array.from({ length: 20 }, () => g1().text),
    Array.from({ length: 20 }, () => g2().text)
  );

  assert.equal(
    formatResultText(54, day1a, DEFAULT_CONFIG, { isDaily: true }),
    `Setamac Daily: 54 | seed: ${day1a}`
  );
  assert.equal(
    formatResultText(40, day1a, { ...DEFAULT_CONFIG, duration: 60 }, { isDaily: true }),
    `Setamac Daily: 40 | seed: ${day1a} | 60s \u00b7 + \u2013 \u00d7 \u00f7`
  );
  assert.equal(
    formatResultText(54, "k7m2p9", DEFAULT_CONFIG),
    "Setamac: 54 | seed: k7m2p9 | 120s"
  );
}

// 11. Local stats recording, rolling 10-run window, first daily lock, and parsing
{
  assert.deepEqual(parseStats(null), createEmptyStats());
  assert.deepEqual(parseStats("not-json"), createEmptyStats());
  assert.deepEqual(
    parseStats(JSON.stringify({ best: -5, recent: [10, "bad", 20], daily: { date: "nope", score: 5 } })),
    { best: null, recent: [10, 20], daily: null }
  );

  let s = createEmptyStats();

  // Custom-settings runs do not affect stats
  const custom = recordAttempt(s, {
    score: 99,
    config: { ...DEFAULT_CONFIG, duration: 60 },
    isDaily: true,
    dailyDateKey: "2026-12-17",
  });
  assert.equal(custom.isNewBest, false);
  assert.deepEqual(custom.stats, createEmptyStats());

  // First default run sets best without flagging isNewBest, and locks daily score
  const r1 = recordAttempt(s, {
    score: 40,
    config: DEFAULT_CONFIG,
    isDaily: true,
    dailyDateKey: "2026-12-17",
  });
  assert.equal(r1.isNewBest, false);
  s = r1.stats;
  assert.equal(s.best, 40);
  assert.deepEqual(s.daily, { date: "2026-12-17", score: 40 });

  // Second daily attempt on same day beats best/updates recent, keeps first daily score
  const r2 = recordAttempt(s, {
    score: 55,
    config: DEFAULT_CONFIG,
    isDaily: true,
    dailyDateKey: "2026-12-17",
  });
  assert.equal(r2.isNewBest, true);
  s = r2.stats;
  assert.equal(s.best, 55);
  assert.deepEqual(s.daily, { date: "2026-12-17", score: 40 });

  // Next day shows dailyScore as null until played
  const nextDaySummary = getStatsSummary(s, new Date("2026-12-18T00:00:00.000Z"));
  assert.equal(nextDaySummary.dailyScore, null);
  assert.equal(nextDaySummary.best, 55);
  assert.equal(nextDaySummary.average, 47.5);
  assert.equal(nextDaySummary.recentCount, 2);

  // Rolling window caps at 10 recent runs
  for (let i = 1; i <= 12; i++) {
    s = recordAttempt(s, { score: 10 + i, config: DEFAULT_CONFIG }).stats;
  }
  assert.equal(s.recent.length, 10);
  assert.deepEqual(s.recent, [13, 14, 15, 16, 17, 18, 19, 20, 21, 22]);
  assert.equal(s.best, 55);
  const summary = getStatsSummary(s, new Date("2026-12-17T12:00:00.000Z"));
  assert.equal(summary.average, 17.5);
  assert.equal(summary.dailyScore, 40);
}

// 12. Completed question sorting and time formatting
{
  const items = [
    { index: 1, text: "2 + 3", answer: 5, durationMs: 850 },
    { index: 2, text: "7 \u00d7 43", answer: 301, durationMs: 3420 },
    { index: 3, text: "90 \u00f7 9", answer: 10, durationMs: 850 },
  ];

  const bySlowest = sortCompletedProblems(items, "slowest");
  assert.deepEqual(
    bySlowest.map((i) => i.index),
    [2, 1, 3]
  );

  const byOrder = sortCompletedProblems(bySlowest, "order");
  assert.deepEqual(
    byOrder.map((i) => i.index),
    [1, 2, 3]
  );

  // Original array is not mutated
  assert.deepEqual(
    items.map((i) => i.index),
    [1, 2, 3]
  );

  assert.equal(formatProblemTime(0), "0.00s");
  assert.equal(formatProblemTime(850), "0.85s");
  assert.equal(formatProblemTime(3424), "3.42s");
}

console.log("All engine tests passed.");
