import {
  DEFAULT_CONFIG,
  RECENT_STATS_LIMIT,
  STATS_STORAGE_KEY,
  canProduceNegativeAnswer,
  createEmptyStats,
  createProblemGenerator,
  formatConfigSummary,
  formatProblemTime,
  formatResultText,
  generateRandomSeed,
  getDailyDateKey,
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

const el = {
  setupView: document.getElementById("setup-view"),
  setupForm: document.getElementById("setup-form"),
  opAdd: document.getElementById("op-add"),
  opSub: document.getElementById("op-sub"),
  opMul: document.getElementById("op-mul"),
  opDiv: document.getElementById("op-div"),
  addRangeRow: document.getElementById("add-range-row"),
  mulRangeRow: document.getElementById("mul-range-row"),
  addLeftMin: document.getElementById("add-left-min"),
  addLeftMax: document.getElementById("add-left-max"),
  addRightMin: document.getElementById("add-right-min"),
  addRightMax: document.getElementById("add-right-max"),
  mulLeftMin: document.getElementById("mul-left-min"),
  mulLeftMax: document.getElementById("mul-left-max"),
  mulRightMin: document.getElementById("mul-right-min"),
  mulRightMax: document.getElementById("mul-right-max"),
  durationSelect: document.getElementById("duration-select"),
  seedInput: document.getElementById("seed-input"),
  randomSeedBtn: document.getElementById("random-seed-btn"),
  dailyBtn: document.getElementById("daily-btn"),
  resetDefaultsBtn: document.getElementById("reset-defaults-btn"),
  formError: document.getElementById("form-error"),
  statsBar: document.getElementById("stats-bar"),
  statBest: document.getElementById("stat-best"),
  statAvgLabel: document.getElementById("stat-avg-label"),
  statAvg: document.getElementById("stat-avg"),
  statDaily: document.getElementById("stat-daily"),
  clearStatsBtn: document.getElementById("clear-stats-btn"),

  gameView: document.getElementById("game-view"),
  backToSetupBtn: document.getElementById("back-to-setup-btn"),
  timeLeft: document.getElementById("time-left"),
  liveSeedLabel: document.getElementById("live-seed-label"),
  liveSeed: document.getElementById("live-seed"),
  score: document.getElementById("score"),
  problemBanner: document.getElementById("problem-banner"),
  problemText: document.getElementById("problem-text"),
  answerInput: document.getElementById("answer-input"),

  resultPanel: document.getElementById("result-panel"),
  finalScore: document.getElementById("final-score"),
  newBestBadge: document.getElementById("new-best-badge"),
  finalSeedLabel: document.getElementById("final-seed-label"),
  finalSeed: document.getElementById("final-seed"),
  dailyBadge: document.getElementById("daily-badge"),
  finalSummary: document.getElementById("final-summary"),
  copySeedBtn: document.getElementById("copy-seed-btn"),
  tryAgainBtn: document.getElementById("try-again-btn"),
  newSeedBtn: document.getElementById("new-seed-btn"),
  changeSettingsBtn: document.getElementById("change-settings-btn"),
  copyLinkBtn: document.getElementById("copy-link-btn"),
  copyResultBtn: document.getElementById("copy-result-btn"),
  resultStats: document.getElementById("result-stats"),
  breakdownSection: document.getElementById("breakdown-section"),
  sortSlowestBtn: document.getElementById("sort-slowest-btn"),
  sortOrderBtn: document.getElementById("sort-order-btn"),
  breakdownList: document.getElementById("breakdown-list"),
};

const state = {
  active: false,
  isDaily: false,
  dailyDateKey: null,
  config: { ...DEFAULT_CONFIG },
  seed: "",
  score: 0,
  stats: createEmptyStats(),
  currentProblem: null,
  problemStartMs: 0,
  completedProblems: [],
  breakdownSort: "slowest",
  nextProblem: null,
  endTimeMs: 0,
  timerId: null,
};

function loadStats() {
  try {
    return parseStats(window.localStorage.getItem(STATS_STORAGE_KEY));
  } catch {
    return createEmptyStats();
  }
}

function saveStats(stats) {
  try {
    window.localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function formatAvgLabel(count) {
  if (count === 0 || count >= RECENT_STATS_LIMIT) {
    return `Avg (last ${RECENT_STATS_LIMIT})`;
  }
  return `Avg (${count})`;
}

function renderSetupStats() {
  const summary = getStatsSummary(state.stats);
  const hasAny = summary.best !== null || summary.dailyScore !== null;
  el.statsBar.hidden = !hasAny;
  if (!hasAny) return;

  el.statBest.textContent = summary.best === null ? "\u2014" : String(summary.best);
  el.statAvgLabel.textContent = formatAvgLabel(summary.recentCount);
  el.statAvg.textContent = summary.average === null ? "\u2014" : String(summary.average);
  el.statDaily.textContent =
    summary.dailyScore === null ? "\u2014" : String(summary.dailyScore);
}

function renderResultStats() {
  const summary = getStatsSummary(state.stats);
  const parts = [];
  if (summary.best !== null) parts.push(`Best: ${summary.best}`);
  if (summary.average !== null) {
    parts.push(`${formatAvgLabel(summary.recentCount)}: ${summary.average}`);
  }
  if (summary.dailyScore !== null) {
    parts.push(`Today\u2019s daily: ${summary.dailyScore}`);
  }

  if (parts.length === 0) {
    el.resultStats.textContent = "";
    el.resultStats.hidden = true;
  } else {
    el.resultStats.textContent = parts.join(" \u00b7 ");
    el.resultStats.hidden = false;
  }
}

function readFormRaw() {
  return {
    add: el.opAdd.checked,
    sub: el.opSub.checked,
    mul: el.opMul.checked,
    div: el.opDiv.checked,
    addLeftMin: el.addLeftMin.value,
    addLeftMax: el.addLeftMax.value,
    addRightMin: el.addRightMin.value,
    addRightMax: el.addRightMax.value,
    mulLeftMin: el.mulLeftMin.value,
    mulLeftMax: el.mulLeftMax.value,
    mulRightMin: el.mulRightMin.value,
    mulRightMax: el.mulRightMax.value,
    duration: el.durationSelect.value,
  };
}

function writeForm(config, seed) {
  el.opAdd.checked = config.add;
  el.opSub.checked = config.sub;
  el.opMul.checked = config.mul;
  el.opDiv.checked = config.div;
  el.addLeftMin.value = String(config.addLeftMin);
  el.addLeftMax.value = String(config.addLeftMax);
  el.addRightMin.value = String(config.addRightMin);
  el.addRightMax.value = String(config.addRightMax);
  el.mulLeftMin.value = String(config.mulLeftMin);
  el.mulLeftMax.value = String(config.mulLeftMax);
  el.mulRightMin.value = String(config.mulRightMin);
  el.mulRightMax.value = String(config.mulRightMax);
  el.durationSelect.value = String(config.duration);
  if (typeof seed === "string") {
    el.seedInput.value = seed;
  }
  syncSetupUi();
}

function syncSetupUi() {
  el.addRangeRow.classList.toggle("dimmed", !el.opAdd.checked && !el.opSub.checked);
  el.mulRangeRow.classList.toggle("dimmed", !el.opMul.checked && !el.opDiv.checked);

  const normalized = normalizeConfig(readFormRaw());
  const matchesDefaults = normalized.ok && isDefaultConfig(normalized.config);
  el.resetDefaultsBtn.hidden = matchesDefaults;
}

function setFormError(message) {
  if (!message) {
    el.formError.textContent = "";
    el.formError.hidden = true;
  } else {
    el.formError.textContent = message;
    el.formError.hidden = false;
  }
}

function buildShareUrl(config, seed) {
  const url = new URL(window.location.href);
  const params = serializeStateToParams(config, seed);
  url.search = params.toString();
  url.hash = "";
  return url.toString();
}

function updateAddressBar(config, seed) {
  const params = serializeStateToParams(config, seed);
  const query = params.toString();
  const nextUrl = query ? `${window.location.pathname}?${query}` : window.location.pathname;
  window.history.replaceState(null, "", nextUrl);
}

function stopTimer() {
  if (state.timerId !== null) {
    window.clearInterval(state.timerId);
    state.timerId = null;
  }
}

function showNextProblem() {
  state.currentProblem = state.nextProblem();
  state.problemStartMs = performance.now();
  el.problemText.textContent = state.currentProblem.text;
  el.answerInput.value = "";
}

function renderBreakdown() {
  const items = state.completedProblems;
  el.sortSlowestBtn.setAttribute("aria-pressed", String(state.breakdownSort === "slowest"));
  el.sortOrderBtn.setAttribute("aria-pressed", String(state.breakdownSort === "order"));

  if (items.length === 0) {
    el.breakdownList.textContent = "";
    el.breakdownSection.hidden = true;
    return;
  }

  const sorted = sortCompletedProblems(items, state.breakdownSort);
  const maxMs = items.reduce((max, item) => Math.max(max, item.durationMs), 0);
  const fragment = document.createDocumentFragment();

  for (const item of sorted) {
    const row = document.createElement("li");
    row.className = "breakdown-row";

    const indexEl = document.createElement("span");
    indexEl.className = "breakdown-index";
    indexEl.textContent = `#${item.index}`;

    const problemEl = document.createElement("span");
    problemEl.className = "breakdown-problem";
    problemEl.textContent = `${item.text} `;
    const answerEl = document.createElement("span");
    answerEl.className = "breakdown-answer";
    answerEl.textContent = `= ${item.answer}`;
    problemEl.appendChild(answerEl);

    const trackEl = document.createElement("div");
    trackEl.className = "breakdown-track";
    trackEl.setAttribute("aria-hidden", "true");
    const barEl = document.createElement("div");
    barEl.className = "breakdown-bar";
    const pct = maxMs > 0 ? Math.max(2, (item.durationMs / maxMs) * 100) : 0;
    barEl.style.width = `${pct.toFixed(1)}%`;
    trackEl.appendChild(barEl);

    const timeEl = document.createElement("span");
    timeEl.className = "breakdown-time";
    timeEl.textContent = formatProblemTime(item.durationMs);

    row.append(indexEl, problemEl, trackEl, timeEl);
    fragment.appendChild(row);
  }

  el.breakdownList.textContent = "";
  el.breakdownList.appendChild(fragment);
  el.breakdownSection.hidden = false;
}

function tick() {
  const remainingMs = state.endTimeMs - Date.now();
  const remainingSec = Math.max(0, Math.ceil(remainingMs / 1000));
  el.timeLeft.textContent = String(remainingSec);

  if (remainingMs <= 0) {
    finishGame();
  }
}

function startGame(config, rawSeed, { isDaily = null, dailyDateKey = null } = {}) {
  stopTimer();

  const seed = rawSeed.trim() || generateRandomSeed();
  state.config = config;
  state.seed = seed;
  state.isDaily = isDaily === null ? isTodayDailySeed(seed) : Boolean(isDaily);
  state.dailyDateKey = state.isDaily ? dailyDateKey || getDailyDateKey() : null;
  state.score = 0;
  state.completedProblems = [];
  state.active = true;
  state.nextProblem = createProblemGenerator(config, seed);
  state.endTimeMs = Date.now() + config.duration * 1000;

  writeForm(config, seed);
  updateAddressBar(config, seed);

  el.timeLeft.textContent = String(config.duration);
  el.score.textContent = "0";
  el.liveSeedLabel.textContent = state.isDaily ? "Daily:" : "Seed:";
  el.liveSeed.textContent = seed;
  el.answerInput.setAttribute(
    "inputmode",
    canProduceNegativeAnswer(config) ? "text" : "numeric"
  );

  el.setupView.hidden = true;
  el.resultPanel.hidden = true;
  el.gameView.hidden = false;
  el.problemBanner.hidden = false;
  window.scrollTo(0, 0);

  showNextProblem();
  el.answerInput.focus();

  state.timerId = window.setInterval(tick, 50);
}

function finishGame() {
  if (!state.active) return;
  state.active = false;
  stopTimer();

  el.answerInput.blur();
  el.timeLeft.textContent = "0";
  el.problemBanner.hidden = true;

  const recorded = recordAttempt(state.stats, {
    score: state.score,
    config: state.config,
    isDaily: state.isDaily,
    dailyDateKey: state.dailyDateKey,
  });
  state.stats = recorded.stats;
  saveStats(state.stats);

  el.finalScore.textContent = String(state.score);
  el.newBestBadge.hidden = !recorded.isNewBest;
  el.finalSeedLabel.textContent = "Seed:";
  el.finalSeed.textContent = state.seed;
  el.dailyBadge.hidden = !state.isDaily;
  el.finalSummary.textContent = formatConfigSummary(state.config);
  renderResultStats();
  renderBreakdown();
  el.resultPanel.hidden = false;
}

function showSetup() {
  stopTimer();
  state.active = false;
  el.answerInput.blur();
  el.gameView.hidden = true;
  el.setupView.hidden = false;
  syncSetupUi();
  renderSetupStats();
  setFormError("");
}

async function copyText(text, button, copiedLabel = "Copied!") {
  const original = button.dataset.label || button.textContent.trim();
  button.dataset.label = original;

  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
    } else {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    }
    button.textContent = copiedLabel;
    window.clearTimeout(Number(button.dataset.timeoutId));
    button.dataset.timeoutId = String(
      window.setTimeout(() => {
        button.textContent = original;
      }, 1400)
    );
  } catch {
    button.textContent = "Copy failed";
    window.clearTimeout(Number(button.dataset.timeoutId));
    button.dataset.timeoutId = String(
      window.setTimeout(() => {
        button.textContent = original;
      }, 1400)
    );
  }
}

// Event listeners

el.setupForm.addEventListener("input", () => {
  setFormError("");
  syncSetupUi();
});

el.setupForm.addEventListener("change", () => {
  setFormError("");
  syncSetupUi();
});

el.randomSeedBtn.addEventListener("click", () => {
  el.seedInput.value = generateRandomSeed();
  el.seedInput.focus();
  el.seedInput.select();
});

el.dailyBtn.addEventListener("click", () => {
  setFormError("");
  startGame({ ...DEFAULT_CONFIG }, getDailySeed(), { isDaily: true });
});

el.resetDefaultsBtn.addEventListener("click", () => {
  writeForm(DEFAULT_CONFIG);
  setFormError("");
});

el.clearStatsBtn.addEventListener("click", () => {
  if (!window.confirm("Clear your saved local stats?")) return;
  state.stats = createEmptyStats();
  try {
    window.localStorage.removeItem(STATS_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  renderSetupStats();
});

el.setupForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const normalized = normalizeConfig(readFormRaw());
  if (!normalized.ok) {
    setFormError(normalized.error);
    return;
  }
  setFormError("");
  startGame(normalized.config, el.seedInput.value);
});

el.answerInput.addEventListener("input", () => {
  if (!state.active || !state.currentProblem) return;
  if (el.answerInput.value.trim() === String(state.currentProblem.answer)) {
    const durationMs = Math.max(0, performance.now() - state.problemStartMs);
    state.completedProblems.push({
      index: state.completedProblems.length + 1,
      text: state.currentProblem.text,
      answer: state.currentProblem.answer,
      durationMs,
    });
    state.score += 1;
    el.score.textContent = String(state.score);
    showNextProblem();
  }
});

el.answerInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
  }
});

el.tryAgainBtn.addEventListener("click", () => {
  startGame(state.config, state.seed, {
    isDaily: state.isDaily,
    dailyDateKey: state.dailyDateKey,
  });
});

el.newSeedBtn.addEventListener("click", () => {
  startGame(state.config, generateRandomSeed(), { isDaily: false });
});

el.backToSetupBtn.addEventListener("click", () => {
  showSetup();
});

el.changeSettingsBtn.addEventListener("click", () => {
  showSetup();
});

el.sortSlowestBtn.addEventListener("click", () => {
  state.breakdownSort = "slowest";
  renderBreakdown();
});

el.sortOrderBtn.addEventListener("click", () => {
  state.breakdownSort = "order";
  renderBreakdown();
});

el.copySeedBtn.addEventListener("click", () => {
  copyText(state.seed, el.copySeedBtn);
});

el.copyLinkBtn.addEventListener("click", () => {
  copyText(buildShareUrl(state.config, state.seed), el.copyLinkBtn, "Link copied!");
});

el.copyResultBtn.addEventListener("click", () => {
  const text = formatResultText(state.score, state.seed, state.config, {
    isDaily: state.isDaily,
  });
  copyText(text, el.copyResultBtn, "Result copied!");
});

// Initialize saved stats and URL query parameters (defaulting to a random seed)
state.stats = loadStats();
const initial = parseStateFromParams(window.location.search);
state.config = initial.config;
state.seed = initial.seed || generateRandomSeed();
writeForm(state.config, state.seed);
renderSetupStats();
