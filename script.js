const THEMES = {
  slate:    { name: "Slate Blue",    bg: "#0c0f14", color: "#6ea8e5", soft: "rgba(110, 168, 229, 0.12)", border: "#335070", text: "#a8ccf2" },
  titanium: { name: "Titanium",      bg: "#0b0c0e", color: "#d2d6dd", soft: "rgba(210, 214, 221, 0.1)",  border: "#484c56", text: "#e6e9ee" },
  amber:    { name: "Amber Signal",  bg: "#100e0b", color: "#d99b38", soft: "rgba(217, 155, 56, 0.12)",  border: "#5a4320", text: "#ecc681" },
  crimson:  { name: "Crimson Meter", bg: "#100b0c", color: "#d96060", soft: "rgba(217, 96, 96, 0.12)",   border: "#5c2e31", text: "#eda0a0" },
  emerald:  { name: "Emerald Cell",  bg: "#0a100e", color: "#4bb583", soft: "rgba(75, 181, 131, 0.12)",  border: "#295641", text: "#8ed4b2" }
};

const STATE_COLORS = {
  charging: { color: "#48b56d", soft: "rgba(72, 181, 109, 0.12)", border: "#285237", text: "#8cd6a4" },
  warn:     { color: "#d99b38", soft: "rgba(217, 155, 56, 0.12)", border: "#57411f", text: "#ecc681" },
  low:      { color: "#d96060", soft: "rgba(217, 96, 96, 0.12)",  border: "#592c2e", text: "#eda0a0" }
};

const DEFAULT_SETTINGS = {
  theme: "slate",
  autoColor: true,
  wakeLock: false,
  highAlert: false,
  highThreshold: 80,
  lowAlert: false,
  lowThreshold: 20
};

const RING_TICK_COUNT = 60;
const BAR_SEG_COUNT = 36;
const MAX_HISTORY_POINTS = 60;
const SETTINGS_KEY = "battery_slate_settings";
const HISTORY_KEY = "battery_slate_history";

let settings = loadSettings();
let history = loadHistory();
let batteryManager = null;
let sessionStart = null;
let wakeLockObj = null;
let audioCtx = null;
let highFired = false;
let lowFired = false;
let toastTimer = null;

const $ = (id) => document.getElementById(id);

const toastEl = $("toast");
const metaTheme = document.querySelector('meta[name="theme-color"]');
const statePill = $("state-pill");
const heroCard = $("hero-card");
const pctEl = $("pct");
const statusEl = $("status");
const ringTicksGroup = $("ring-ticks");
const tickBarEl = $("tick-bar");

const qaRefresh = $("qa-refresh");
const qaWake = $("qa-wake");
const qaHigh = $("qa-high");
const qaHighLabel = $("qa-high-label");
const qaLow = $("qa-low");
const qaLowLabel = $("qa-low-label");

const timeLabelEl = $("time-label");
const timeValEl = $("time-val");
const timeSourceEl = $("time-source");
const etaLabelEl = $("eta-label");
const etaValEl = $("eta-val");
const powerValEl = $("power-val");

const trendMetaEl = $("trend-meta");
const sparkIdleEl = $("spark-idle");
const sparkAreaEl = $("spark-area");
const sparkLineEl = $("spark-line");
const sparkDotEl = $("spark-dot");
const sparkHiEl = $("spark-hi");
const sparkLoEl = $("spark-lo");
const noteEl = $("note");

const backdrop = $("settings-backdrop");
const themeNameEl = $("theme-name");
const themeDots = document.querySelectorAll(".theme-dot");
const toggleAutoColor = $("toggle-auto-color");
const toggleWake = $("toggle-wake");
const toggleHigh = $("toggle-high");
const toggleLow = $("toggle-low");
const selectHigh = $("select-high");
const selectLow = $("select-low");

const ringTickEls = [];
const barSegEls = [];

function buildMeters() {
  const ns = "http://www.w3.org/2000/svg";
  const cx = 110;
  const cy = 110;

  for (let i = 0; i < RING_TICK_COUNT; i++) {
    const isMajor = i % 15 === 0;
    const r1 = isMajor ? 82 : 86;
    const r2 = isMajor ? 101 : 100;
    const rad = ((-90 + i * (360 / RING_TICK_COUNT)) * Math.PI) / 180;

    const line = document.createElementNS(ns, "line");
    line.setAttribute("x1", (cx + r1 * Math.cos(rad)).toFixed(2));
    line.setAttribute("y1", (cy + r1 * Math.sin(rad)).toFixed(2));
    line.setAttribute("x2", (cx + r2 * Math.cos(rad)).toFixed(2));
    line.setAttribute("y2", (cy + r2 * Math.sin(rad)).toFixed(2));
    line.setAttribute("class", isMajor ? "ring-tick major" : "ring-tick");
    ringTicksGroup.appendChild(line);
    ringTickEls.push(line);
  }

  for (let i = 0; i < BAR_SEG_COUNT; i++) {
    const seg = document.createElement("span");
    seg.className = "bar-seg";
    tickBarEl.appendChild(seg);
    barSegEls.push(seg);
  }
}

function setMeterLevel(pct) {
  const ringLit = pct === null ? 0 : Math.round((pct / 100) * RING_TICK_COUNT);
  const barLit = pct === null ? 0 : Math.round((pct / 100) * BAR_SEG_COUNT);

  ringTickEls.forEach((el, i) => el.classList.toggle("lit", i < ringLit));
  barSegEls.forEach((el, i) => el.classList.toggle("lit", i < barLit));
}

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
    const merged = { ...DEFAULT_SETTINGS, ...saved };
    if (!THEMES[merged.theme]) merged.theme = "slate";
    return merged;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

function loadHistory() {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(HISTORY_KEY) || "null");
    if (parsed && Array.isArray(parsed.points)) return parsed;
  } catch {}
  return { charging: null, points: [] };
}

function saveHistory() {
  try {
    sessionStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  } catch {}
}

function showToast(msg, tone = "") {
  toastEl.textContent = msg;
  toastEl.className = tone ? `toast show ${tone}` : "toast show";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2300);
}

function unlockAudio() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!audioCtx) audioCtx = new AudioCtx();
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
  } catch {}
}

function playChime() {
  try {
    unlockAudio();
    if (audioCtx) {
      const now = audioCtx.currentTime;
      [523.25, 659.25, 783.99].forEach((freq, i) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + i * 0.11);
        gain.gain.setValueAtTime(0.001, now + i * 0.11);
        gain.gain.exponentialRampToValueAtTime(0.14, now + i * 0.11 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.11 + 0.25);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + i * 0.11);
        osc.stop(now + i * 0.11 + 0.28);
      });
    }
  } catch {}
  if (typeof navigator.vibrate === "function") {
    navigator.vibrate([120, 70, 120]);
  }
}

function setMeterVars(c) {
  const r = document.documentElement.style;
  r.setProperty("--meter", c.color);
  r.setProperty("--meter-soft", c.soft);
  r.setProperty("--meter-border", c.border);
  r.setProperty("--meter-text", c.text);
}

function applyColors(level, charging) {
  const t = THEMES[settings.theme] || THEMES.slate;
  let active = t;

  if (level !== null && settings.autoColor) {
    if (charging) active = STATE_COLORS.charging;
    else if (level <= 0.2) active = STATE_COLORS.low;
    else if (level <= 0.4) active = STATE_COLORS.warn;
  } else if (charging) {
    active = STATE_COLORS.charging;
  }

  setMeterVars(active);
}

function syncUI() {
  const t = THEMES[settings.theme] || THEMES.slate;
  document.body.dataset.theme = settings.theme;
  if (metaTheme) metaTheme.setAttribute("content", t.bg);
  themeNameEl.textContent = t.name;

  themeDots.forEach((dot) => dot.classList.toggle("active", dot.dataset.theme === settings.theme));
  toggleAutoColor.setAttribute("aria-checked", String(settings.autoColor));
  toggleWake.setAttribute("aria-checked", String(settings.wakeLock));
  toggleHigh.setAttribute("aria-checked", String(settings.highAlert));
  toggleLow.setAttribute("aria-checked", String(settings.lowAlert));
  selectHigh.value = String(settings.highThreshold);
  selectLow.value = String(settings.lowThreshold);

  qaWake.setAttribute("aria-pressed", String(settings.wakeLock));
  qaHigh.setAttribute("aria-pressed", String(settings.highAlert));
  qaHighLabel.textContent = `${settings.highThreshold}% Alert`;
  qaLow.setAttribute("aria-pressed", String(settings.lowAlert));
  qaLowLabel.textContent = `${settings.lowThreshold}% Alert`;

  if (batteryManager) {
    applyColors(batteryManager.level, batteryManager.charging);
  } else {
    applyColors(null, false);
  }
}

function recordPoint(pct, charging) {
  const now = Date.now();
  if (history.charging !== charging) {
    history = { charging, points: [{ t: now, p: pct }] };
    saveHistory();
    return;
  }

  const last = history.points[history.points.length - 1];
  if (!last || last.p !== pct || now - last.t >= 300000) {
    history.points.push({ t: now, p: pct });
    if (history.points.length > MAX_HISTORY_POINTS) {
      history.points = history.points.slice(-MAX_HISTORY_POINTS);
    }
    saveHistory();
  }
}

function formatDuration(seconds) {
  const totalMins = Math.max(0, Math.round(seconds / 60));
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return hrs === 0 ? `${mins}m` : `${hrs}h ${mins}m`;
}

function formatClockETA(seconds) {
  return new Date(Date.now() + seconds * 1000).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit"
  });
}

function renderSparkline() {
  const pts = history.points;
  if (!pts.length) {
    sparkIdleEl.style.display = "block";
    sparkAreaEl.setAttribute("points", "");
    sparkLineEl.setAttribute("points", "");
    sparkDotEl.setAttribute("cx", "-10");
    sparkDotEl.setAttribute("cy", "-10");
    sparkHiEl.textContent = "";
    sparkLoEl.textContent = "";
    trendMetaEl.textContent = "No data";
    return;
  }

  const first = pts[0];
  const last = pts[pts.length - 1];
  const delta = last.p - first.p;
  const elapsedSec = Math.max(0, (last.t - first.t) / 1000);

  if (pts.length === 1) {
    sparkIdleEl.style.display = "block";
    sparkAreaEl.setAttribute("points", "");
    sparkLineEl.setAttribute("points", "");
    sparkDotEl.setAttribute("cx", "16");
    sparkDotEl.setAttribute("cy", "28");
    sparkHiEl.textContent = `${last.p}%`;
    sparkLoEl.textContent = "";
    trendMetaEl.textContent = "Waiting for shift";
    return;
  }

  sparkIdleEl.style.display = "none";

  let minP = Math.min(...pts.map((d) => d.p));
  let maxP = Math.max(...pts.map((d) => d.p));
  let lo = Math.max(0, Math.floor((minP - 5) / 5) * 5);
  let hi = Math.min(100, Math.ceil((maxP + 5) / 5) * 5);
  if (hi - lo < 10) {
    lo = Math.max(0, hi - 10);
    if (hi - lo < 10) hi = Math.min(100, lo + 10);
  }

  const tMin = first.t;
  const tSpan = Math.max(1, last.t - tMin);
  const coords = pts.map((pt) => {
    const x = 6 + ((pt.t - tMin) / tSpan) * 308;
    const y = 48 - ((pt.p - lo) / (hi - lo)) * 40;
    return [Number(x.toFixed(1)), Number(y.toFixed(1))];
  });

  const lineStr = coords.map((c) => `${c[0]},${c[1]}`).join(" ");
  const lastPt = coords[coords.length - 1];
  const firstPt = coords[0];
  const areaStr = `${firstPt[0]},50 ${lineStr} ${lastPt[0]},50`;

  sparkLineEl.setAttribute("points", lineStr);
  sparkAreaEl.setAttribute("points", areaStr);
  sparkDotEl.setAttribute("cx", String(lastPt[0]));
  sparkDotEl.setAttribute("cy", String(lastPt[1]));
  sparkHiEl.textContent = `${hi}%`;
  sparkLoEl.textContent = `${lo}%`;

  const deltaLabel = delta > 0 ? `+${delta}%` : `${delta}%`;
  trendMetaEl.textContent = `${deltaLabel} · ${formatDuration(elapsedSec)}`;
}

async function applyWakeLock(enable, silent = false) {
  if (!enable) {
    if (wakeLockObj) {
      await wakeLockObj.release().catch(() => {});
      wakeLockObj = null;
    }
    return true;
  }
  if (!("wakeLock" in navigator)) {
    if (!silent) showToast("Wake Lock unsupported here", "bad");
    return false;
  }
  try {
    wakeLockObj = await navigator.wakeLock.request("screen");
    wakeLockObj.addEventListener("release", () => {
      wakeLockObj = null;
    });
    return true;
  } catch {
    if (!silent) showToast("Could not enable Wake Lock", "bad");
    return false;
  }
}

document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible" && settings.wakeLock && !wakeLockObj) {
    const ok = await applyWakeLock(true, true);
    if (!ok) {
      settings.wakeLock = false;
      saveSettings();
      syncUI();
    }
  }
});

async function handleToggleWake() {
  unlockAudio();
  const next = !settings.wakeLock;
  const ok = await applyWakeLock(next);
  settings.wakeLock = ok ? next : false;
  saveSettings();
  syncUI();
  if (ok) showToast(settings.wakeLock ? "Screen Wake Lock on" : "Screen Wake Lock off", "info");
}

function handleToggleHigh() {
  unlockAudio();
  settings.highAlert = !settings.highAlert;
  highFired = false;
  saveSettings();
  syncUI();
  showToast(
    settings.highAlert ? `Charge alert: ${settings.highThreshold}%` : "Charge alert off",
    settings.highAlert ? "warn" : ""
  );
  if (batteryManager && settings.highAlert) {
    checkAlerts(Math.round(batteryManager.level * 100), batteryManager.charging);
  }
}

function handleToggleLow() {
  unlockAudio();
  settings.lowAlert = !settings.lowAlert;
  lowFired = false;
  saveSettings();
  syncUI();
  showToast(
    settings.lowAlert ? `Low alert: ${settings.lowThreshold}%` : "Low alert off",
    settings.lowAlert ? "bad" : ""
  );
  if (batteryManager && settings.lowAlert) {
    checkAlerts(Math.round(batteryManager.level * 100), batteryManager.charging);
  }
}

async function handleRefresh() {
  unlockAudio();
  if (!("getBattery" in navigator)) {
    showToast("Battery API unavailable here", "bad");
    return;
  }
  try {
    batteryManager = await navigator.getBattery();
    updateUI(batteryManager);
    showToast("Refreshed", "ok");
  } catch {
    showToast("Refresh failed", "bad");
  }
}

function checkAlerts(pct, charging) {
  if (charging) {
    lowFired = false;
    if (settings.highAlert && !highFired && pct >= settings.highThreshold) {
      highFired = true;
      playChime();
      showToast(`Reached ${pct}% — unplug`, "warn");
    }
  } else {
    highFired = false;
    if (settings.lowAlert && !lowFired && pct <= settings.lowThreshold) {
      lowFired = true;
      playChime();
      showToast(`Low battery: ${pct}%`, "bad");
    }
  }
}

function updateUI(battery) {
  batteryManager = battery;
  const level = Math.max(0, Math.min(1, battery.level));
  const pct = Math.round(level * 100);
  const charging = battery.charging;
  const isFull = charging && pct >= 100;

  heroCard.classList.toggle("charging", charging);
  setMeterLevel(pct);
  applyColors(level, charging);

  pctEl.textContent = `${pct}%`;
  statusEl.textContent = isFull ? "Full" : charging ? "Charging" : "On Battery";
  statePill.textContent = isFull ? "Charged" : charging ? "Charging" : level <= 20 ? "Low" : "Battery";
  powerValEl.textContent = isFull ? "Fully Charged" : charging ? "Plugged In" : "Discharging";
  timeLabelEl.textContent = charging ? "Until Full" : "Time Left";
  etaLabelEl.textContent = charging ? "Full At" : "Empty At";

  recordPoint(pct, charging);
  renderSparkline();
  checkAlerts(pct, charging);

  if (!sessionStart || sessionStart.charging !== charging) {
    sessionStart = { level, charging, time: Date.now() };
  }

  if (isFull) {
    timeValEl.textContent = "Full";
    timeSourceEl.textContent = "Connected to power";
    etaValEl.textContent = "100%";
    noteEl.textContent = "Battery is fully charged.";
    return;
  }

  const apiSecs = charging ? battery.chargingTime : battery.dischargingTime;
  if (Number.isFinite(apiSecs) && apiSecs > 0) {
    timeValEl.textContent = formatDuration(apiSecs);
    timeSourceEl.textContent = "Browser estimate";
    etaValEl.textContent = formatClockETA(apiSecs);
    noteEl.textContent = "Live reading from Chrome Battery API.";
    return;
  }

  const elapsedSec = (Date.now() - sessionStart.time) / 1000;
  const delta = charging ? level - sessionStart.level : sessionStart.level - level;

  if (delta >= 0.01 && elapsedSec >= 30) {
    const remaining = charging ? 1 - level : level;
    const estSecs = remaining / (delta / elapsedSec);
    timeValEl.textContent = `~${formatDuration(estSecs)}`;
    timeSourceEl.textContent = "Live session rate";
    etaValEl.textContent = `~${formatClockETA(estSecs)}`;
    noteEl.textContent = "Estimated from battery change since opening.";
  } else {
    timeValEl.textContent = "Calculating…";
    timeSourceEl.textContent = "Waiting for 1% shift";
    etaValEl.textContent = "--";
    noteEl.textContent = "Keep open until battery shifts by 1%.";
  }
}

function closeSheet() {
  backdrop.classList.remove("open");
  backdrop.setAttribute("aria-hidden", "true");
}

// Events
$("open-settings").addEventListener("click", () => {
  backdrop.classList.add("open");
  backdrop.setAttribute("aria-hidden", "false");
});
$("close-settings").addEventListener("click", closeSheet);
backdrop.addEventListener("click", (e) => {
  if (e.target === backdrop) closeSheet();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && backdrop.classList.contains("open")) closeSheet();
});

qaRefresh.addEventListener("click", handleRefresh);
qaWake.addEventListener("click", handleToggleWake);
qaHigh.addEventListener("click", handleToggleHigh);
qaLow.addEventListener("click", handleToggleLow);

themeDots.forEach((dot) => {
  dot.addEventListener("click", () => {
    settings.theme = dot.dataset.theme;
    saveSettings();
    syncUI();
    showToast(THEMES[settings.theme].name);
  });
});

toggleAutoColor.addEventListener("click", () => {
  settings.autoColor = !settings.autoColor;
  saveSettings();
  syncUI();
  showToast(settings.autoColor ? "Auto colors on" : "Auto colors off");
});

toggleWake.addEventListener("click", handleToggleWake);
toggleHigh.addEventListener("click", handleToggleHigh);
toggleLow.addEventListener("click", handleToggleLow);

selectHigh.addEventListener("change", () => {
  settings.highThreshold = Number(selectHigh.value);
  highFired = false;
  saveSettings();
  syncUI();
});

selectLow.addEventListener("change", () => {
  settings.lowThreshold = Number(selectLow.value);
  lowFired = false;
  saveSettings();
  syncUI();
});

$("btn-test-alert").addEventListener("click", () => {
  playChime();
  showToast("Chime & vibration sent", "indigo");
});

$("btn-reset").addEventListener("click", () => {
  sessionStart = null;
  highFired = false;
  lowFired = false;
  history = { charging: batteryManager ? batteryManager.charging : null, points: [] };
  saveHistory();
  if (batteryManager) updateUI(batteryManager);
  else renderSparkline();
  showToast("Session & trend reset", "bad");
});

// Boot
buildMeters();
syncUI();
renderSparkline();

if (settings.wakeLock) {
  applyWakeLock(true, true).then((ok) => {
    if (!ok) {
      settings.wakeLock = false;
      saveSettings();
      syncUI();
    }
  });
}

if ("getBattery" in navigator) {
  navigator.getBattery().then((battery) => {
    updateUI(battery);
    ["levelchange", "chargingchange", "chargingtimechange", "dischargingtimechange"].forEach(
      (evt) => battery.addEventListener(evt, () => updateUI(battery))
    );
    setInterval(() => updateUI(battery), 10000);
  }).catch(() => {
    setMeterLevel(null);
    statusEl.textContent = "Blocked";
    statePill.textContent = "Error";
    setMeterVars(STATE_COLORS.low);
    noteEl.textContent = "Browser blocked battery access.";
  });
} else {
  setMeterLevel(null);
  statePill.textContent = "Offline";
  statusEl.textContent = "Unsupported";
  setMeterVars(STATE_COLORS.low);
  timeValEl.textContent = "N/A";
  timeSourceEl.textContent = "Not supported";
  etaValEl.textContent = "N/A";
  powerValEl.textContent = "N/A";
  noteEl.textContent = "Open this HTTPS link in Chrome on Android.";
}
