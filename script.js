const THEMES = {
  emerald: { accent: "#30d158", glow: "rgba(48, 209, 88, 0.28)" },
  blue: { accent: "#0a84ff", glow: "rgba(10, 132, 255, 0.3)" },
  pink: { accent: "#ff375f", glow: "rgba(255, 55, 95, 0.3)" },
  amber: { accent: "#ff9f0a", glow: "rgba(255, 159, 10, 0.28)" },
  white: { accent: "#f5f5f7", glow: "rgba(245, 245, 247, 0.22)" }
};

const DEFAULT_SETTINGS = {
  theme: "emerald",
  animate: true,
  wakeLock: false,
  highAlert: false,
  highThreshold: 80,
  lowAlert: false,
  lowThreshold: 20
};

let settings = loadSettings();
let currentBattery = null;
let sessionStart = null;
let wakeLockObj = null;
let highFired = false;
let lowFired = false;
let toastTimer = null;

// Elements
const batteryHero = document.getElementById("battery-hero");
const batteryFill = document.getElementById("battery-fill");
const pctEl = document.getElementById("pct");
const statusEl = document.getElementById("status");
const timeLabelEl = document.getElementById("time-label");
const timeValEl = document.getElementById("time-val");
const powerValEl = document.getElementById("power-val");
const etaLabelEl = document.getElementById("eta-label");
const etaValEl = document.getElementById("eta-val");
const noteEl = document.getElementById("note");
const toastEl = document.getElementById("toast");

const chipWake = document.getElementById("chip-wake");
const chipHigh = document.getElementById("chip-high");
const chipLow = document.getElementById("chip-low");

const backdrop = document.getElementById("settings-backdrop");
const openSettingsBtn = document.getElementById("open-settings");
const closeSettingsBtn = document.getElementById("close-settings");
const themeDots = document.querySelectorAll(".theme-dot");
const toggleAnim = document.getElementById("toggle-anim");
const toggleWake = document.getElementById("toggle-wake");
const toggleHigh = document.getElementById("toggle-high");
const toggleLow = document.getElementById("toggle-low");
const selectHigh = document.getElementById("select-high");
const selectLow = document.getElementById("select-low");
const btnTestAlert = document.getElementById("btn-test-alert");
const btnReset = document.getElementById("btn-reset");

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem("battery_monitor_settings") || "{}");
    return { ...DEFAULT_SETTINGS, ...saved };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings() {
  localStorage.setItem("battery_monitor_settings", JSON.stringify(settings));
}

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2600);
}

function playChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + i * 0.11);
      gain.gain.setValueAtTime(0.001, now + i * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.14, now + i * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.11 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.11);
      osc.stop(now + i * 0.11 + 0.28);
    });
  } catch {}
  if ("vibrate" in navigator) {
    navigator.vibrate([120, 80, 120]);
  }
}

function syncSettingsUI() {
  const theme = THEMES[settings.theme] ? settings.theme : "emerald";
  settings.theme = theme;
  document.documentElement.style.setProperty("--accent", THEMES[theme].accent);
  document.documentElement.style.setProperty("--accent-glow", THEMES[theme].glow);

  themeDots.forEach((dot) => {
    dot.classList.toggle("active", dot.dataset.theme === theme);
  });

  batteryHero.classList.toggle("animate", settings.animate);
  toggleAnim.setAttribute("aria-checked", String(settings.animate));
  toggleWake.setAttribute("aria-checked", String(settings.wakeLock));
  toggleHigh.setAttribute("aria-checked", String(settings.highAlert));
  toggleLow.setAttribute("aria-checked", String(settings.lowAlert));
  selectHigh.value = String(settings.highThreshold);
  selectLow.value = String(settings.lowThreshold);

  chipWake.textContent = settings.wakeLock ? "Awake On" : "Awake Off";
  chipWake.classList.toggle("on", settings.wakeLock);

  chipHigh.textContent = settings.highAlert
    ? `High Alert ${settings.highThreshold}%`
    : "High Alert Off";
  chipHigh.classList.toggle("on", settings.highAlert);

  chipLow.textContent = settings.lowAlert
    ? `Low Alert ${settings.lowThreshold}%`
    : "Low Alert Off";
  chipLow.classList.toggle("on", settings.lowAlert);
}

// Wake Lock
async function applyWakeLock(enable) {
  if (!enable) {
    if (wakeLockObj) {
      await wakeLockObj.release().catch(() => {});
      wakeLockObj = null;
    }
    return true;
  }
  if (!("wakeLock" in navigator)) {
    showToast("Wake Lock not supported in this browser");
    return false;
  }
  try {
    wakeLockObj = await navigator.wakeLock.request("screen");
    wakeLockObj.addEventListener("release", () => {
      wakeLockObj = null;
    });
    return true;
  } catch {
    showToast("Couldn't enable Keep Screen Awake");
    return false;
  }
}

document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible" && settings.wakeLock && !wakeLockObj) {
    await applyWakeLock(true);
  }
});

// Settings Sheet Events
openSettingsBtn.addEventListener("click", () => {
  backdrop.classList.add("open");
  backdrop.setAttribute("aria-hidden", "false");
});

function closeSheet() {
  backdrop.classList.remove("open");
  backdrop.setAttribute("aria-hidden", "true");
}

closeSettingsBtn.addEventListener("click", closeSheet);
backdrop.addEventListener("click", (e) => {
  if (e.target === backdrop) closeSheet();
});

themeDots.forEach((dot) => {
  dot.addEventListener("click", () => {
    settings.theme = dot.dataset.theme;
    saveSettings();
    syncSettingsUI();
    if (currentBattery) updateUI(currentBattery);
  });
});

toggleAnim.addEventListener("click", () => {
  settings.animate = !settings.animate;
  saveSettings();
  syncSettingsUI();
});

toggleWake.addEventListener("click", async () => {
  const next = !settings.wakeLock;
  const ok = await applyWakeLock(next);
  settings.wakeLock = ok ? next : false;
  saveSettings();
  syncSettingsUI();
});

toggleHigh.addEventListener("click", () => {
  settings.highAlert = !settings.highAlert;
  highFired = false;
  saveSettings();
  syncSettingsUI();
  if (settings.highAlert) showToast(`Alert set for ${settings.highThreshold}% charge`);
});

toggleLow.addEventListener("click", () => {
  settings.lowAlert = !settings.lowAlert;
  lowFired = false;
  saveSettings();
  syncSettingsUI();
  if (settings.lowAlert) showToast(`Alert set for ${settings.lowThreshold}% battery`);
});

selectHigh.addEventListener("change", () => {
  settings.highThreshold = Number(selectHigh.value);
  highFired = false;
  saveSettings();
  syncSettingsUI();
});

selectLow.addEventListener("change", () => {
  settings.lowThreshold = Number(selectLow.value);
  lowFired = false;
  saveSettings();
  syncSettingsUI();
});

btnTestAlert.addEventListener("click", () => {
  playChime();
  showToast("Alert sound & vibration triggered");
});

btnReset.addEventListener("click", () => {
  sessionStart = null;
  highFired = false;
  lowFired = false;
  if (currentBattery) updateUI(currentBattery);
  showToast("Session timer reset");
});

// Formatting & UI
function formatDuration(seconds) {
  const totalMins = Math.max(1, Math.round(seconds / 60));
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hrs === 0) return `${mins}m`;
  return `${hrs}h ${mins}m`;
}

function formatClockETA(seconds) {
  const finish = new Date(Date.now() + seconds * 1000);
  return finish.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function getActiveColor(level, charging) {
  if (!charging && level <= 0.2) return "#ff453a";
  if (!charging && level <= 0.4) return "#ffd60a";
  return THEMES[settings.theme].accent;
}

function checkAlerts(pct, charging) {
  if (charging) {
    lowFired = false;
    if (settings.highAlert && !highFired && pct >= settings.highThreshold) {
      highFired = true;
      playChime();
      showToast(`Battery reached ${pct}%`);
    }
  } else {
    highFired = false;
    if (settings.lowAlert && !lowFired && pct <= settings.lowThreshold) {
      lowFired = true;
      playChime();
      showToast(`Low battery: ${pct}% remaining`);
    }
  }
}

function updateUI(battery) {
  currentBattery = battery;
  const level = battery.level;
  const pct = Math.round(level * 100);
  const charging = battery.charging;
  const activeColor = getActiveColor(level, charging);

  batteryHero.classList.toggle("charging", charging);
  document.documentElement.style.setProperty("--level-color", activeColor);
  batteryFill.style.width = `${pct}%`;

  pctEl.textContent = `${pct}%`;
  statusEl.textContent = charging ? "Charging" : "Discharging";
  powerValEl.textContent = charging ? "Plugged In" : "On Battery";
  timeLabelEl.textContent = charging ? "Until Full" : "Time Left";
  etaLabelEl.textContent = charging ? "Estimated Full At" : "Estimated Empty At";

  checkAlerts(pct, charging);

  if (!sessionStart || sessionStart.charging !== charging) {
    sessionStart = { level, charging, time: Date.now() };
  }

  const apiSecs = charging ? battery.chargingTime : battery.dischargingTime;

  if (Number.isFinite(apiSecs) && apiSecs > 0) {
    timeValEl.textContent = formatDuration(apiSecs);
    etaValEl.textContent = formatClockETA(apiSecs);
    noteEl.textContent = "Live estimate from Android Chrome.";
    return;
  }

  const elapsedSec = (Date.now() - sessionStart.time) / 1000;
  const delta = charging
    ? level - sessionStart.level
    : sessionStart.level - level;

  if (delta >= 0.01 && elapsedSec >= 30) {
    const ratePerSec = delta / elapsedSec;
    const remainingDelta = charging ? 1 - level : level;
    const estSecs = remainingDelta / ratePerSec;
    timeValEl.textContent = `~${formatDuration(estSecs)}`;
    etaValEl.textContent = `~${formatClockETA(estSecs)}`;
    noteEl.textContent = "Estimated from your live battery change in this session.";
  } else {
    timeValEl.textContent = "Calculating…";
    etaValEl.textContent = "Waiting for 1% shift";
    noteEl.textContent =
      "Browser didn't report exact time. Keep open until battery moves by 1%.";
  }
}

// Boot
syncSettingsUI();
if (settings.wakeLock) applyWakeLock(true);

if ("getBattery" in navigator) {
  navigator.getBattery().then((battery) => {
    updateUI(battery);
    ["levelchange", "chargingchange", "chargingtimechange", "dischargingtimechange"].forEach(
      (evt) => battery.addEventListener(evt, () => updateUI(battery))
    );
    setInterval(() => updateUI(battery), 30000);
  });
} else {
  statusEl.textContent = "Unsupported";
  timeValEl.textContent = "N/A";
  powerValEl.textContent = "N/A";
  etaValEl.textContent = "N/A";
  noteEl.textContent =
    "This browser doesn't support the Battery Status API. Open it in Chrome on Android.";
}
