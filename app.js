import {
  DEFAULT_CONFIG,
  canProduceNegativeAnswer,
  createProblemGenerator,
  formatConfigSummary,
  formatResultText,
  generateRandomSeed,
  getDailySeed,
  isDailySeedFormat,
  isDefaultConfig,
  isTodayDailySeed,
  normalizeConfig,
  parseStateFromParams,
  serializeStateToParams,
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
  seedHint: document.getElementById("seed-hint"),
  dailySeedBtn: document.getElementById("daily-seed-btn"),
  randomSeedBtn: document.getElementById("random-seed-btn"),
  resetDefaultsBtn: document.getElementById("reset-defaults-btn"),
  formError: document.getElementById("form-error"),

  gameView: document.getElementById("game-view"),
  timeLeft: document.getElementById("time-left"),
  liveSeedLabel: document.getElementById("live-seed-label"),
  liveSeed: document.getElementById("live-seed"),
  score: document.getElementById("score"),
  problemBanner: document.getElementById("problem-banner"),
  problemText: document.getElementById("problem-text"),
  answerInput: document.getElementById("answer-input"),

  resultPanel: document.getElementById("result-panel"),
  finalScore: document.getElementById("final-score"),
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
};

const state = {
  active: false,
  usingAutoDaily: false,
  config: { ...DEFAULT_CONFIG },
  seed: "",
  score: 0,
  currentProblem: null,
  nextProblem: null,
  endTimeMs: 0,
  timerId: null,
};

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

  const trimmedSeed = el.seedInput.value.trim();
  const isToday = isTodayDailySeed(trimmedSeed);
  el.dailySeedBtn.disabled = isToday;

  if (isToday) {
    el.seedHint.textContent = "Today\u2019s daily seed \u00b7 resets 00:00 UTC.";
  } else if (isDailySeedFormat(trimmedSeed)) {
    el.seedHint.textContent = `Daily seed for ${trimmedSeed} (UTC).`;
  } else {
    el.seedHint.textContent = "Same seed + settings = same problems.";
  }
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
  el.problemText.textContent = state.currentProblem.text;
  el.answerInput.value = "";
}

function tick() {
  const remainingMs = state.endTimeMs - Date.now();
  const remainingSec = Math.max(0, Math.ceil(remainingMs / 1000));
  el.timeLeft.textContent = String(remainingSec);

  if (remainingMs <= 0) {
    finishGame();
  }
}

function startGame(config, rawSeed) {
  stopTimer();

  const seed = rawSeed.trim() || generateRandomSeed();
  state.config = config;
  state.seed = seed;
  state.usingAutoDaily = isTodayDailySeed(seed);
  state.score = 0;
  state.active = true;
  state.nextProblem = createProblemGenerator(config, seed);
  state.endTimeMs = Date.now() + config.duration * 1000;

  writeForm(config, seed);
  updateAddressBar(config, seed);

  el.timeLeft.textContent = String(config.duration);
  el.score.textContent = "0";
  el.liveSeedLabel.textContent = isDailySeedFormat(seed) ? "Daily:" : "Seed:";
  el.liveSeed.textContent = seed;
  el.answerInput.setAttribute(
    "inputmode",
    canProduceNegativeAnswer(config) ? "text" : "numeric"
  );

  el.setupView.hidden = true;
  el.resultPanel.hidden = true;
  el.gameView.hidden = false;
  el.problemBanner.hidden = false;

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

  el.finalScore.textContent = String(state.score);
  el.finalSeedLabel.textContent = "Seed:";
  el.finalSeed.textContent = state.seed;
  el.dailyBadge.hidden = !isDailySeedFormat(state.seed);
  el.finalSummary.textContent = formatConfigSummary(state.config);
  el.resultPanel.hidden = false;
}

function showSetup() {
  stopTimer();
  state.active = false;
  el.gameView.hidden = true;
  el.setupView.hidden = false;
  syncSetupUi();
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

el.seedInput.addEventListener("input", () => {
  state.usingAutoDaily = isTodayDailySeed(el.seedInput.value.trim());
});

el.dailySeedBtn.addEventListener("click", () => {
  el.seedInput.value = getDailySeed();
  state.usingAutoDaily = true;
  syncSetupUi();
});

el.randomSeedBtn.addEventListener("click", () => {
  el.seedInput.value = generateRandomSeed();
  state.usingAutoDaily = false;
  syncSetupUi();
  el.seedInput.focus();
  el.seedInput.select();
});

el.resetDefaultsBtn.addEventListener("click", () => {
  writeForm(DEFAULT_CONFIG);
  setFormError("");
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
  startGame(state.config, state.seed);
});

el.newSeedBtn.addEventListener("click", () => {
  state.usingAutoDaily = false;
  startGame(state.config, generateRandomSeed());
});

el.changeSettingsBtn.addEventListener("click", () => {
  showSetup();
});

el.copySeedBtn.addEventListener("click", () => {
  copyText(state.seed, el.copySeedBtn);
});

el.copyLinkBtn.addEventListener("click", () => {
  copyText(buildShareUrl(state.config, state.seed), el.copyLinkBtn, "Link copied!");
});

el.copyResultBtn.addEventListener("click", () => {
  const text = formatResultText(state.score, state.seed, state.config);
  copyText(text, el.copyResultBtn, "Result copied!");
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  if (state.active || el.setupView.hidden) return;
  if (state.usingAutoDaily) {
    el.seedInput.value = getDailySeed();
  }
  syncSetupUi();
});

// Initialize from URL query parameters, defaulting to today's UTC daily seed
const initial = parseStateFromParams(window.location.search);
state.config = initial.config;
if (initial.seed) {
  state.seed = initial.seed;
  state.usingAutoDaily = isTodayDailySeed(initial.seed);
} else {
  state.seed = getDailySeed();
  state.usingAutoDaily = true;
}
writeForm(state.config, state.seed);
