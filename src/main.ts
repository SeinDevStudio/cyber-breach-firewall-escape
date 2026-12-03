import "./style.css";
import { CyberBreachEngine, type GameMode, type HudSnapshot } from "./game/engine";

const BEST_TIME_KEY = "cyber_breach_best_sec";

function formatTime(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, "0")}:${rem.toFixed(1).padStart(4, "0")}`;
}

function getBestTime(): number | null {
  try {
    const raw = localStorage.getItem(BEST_TIME_KEY);
    if (!raw) return null;
    const val = Number(raw);
    return Number.isFinite(val) && val > 0 ? val : null;
  } catch {
    return null;
  }
}

function saveBestTime(sec: number): number {
  const prev = getBestTime();
  const best = prev === null ? sec : Math.min(prev, sec);
  try {
    localStorage.setItem(BEST_TIME_KEY, best.toFixed(2));
  } catch {
    // ignore storage errors
  }
  return best;
}

const canvas = document.getElementById("gameCanvas") as HTMLCanvasElement;
const hud = document.getElementById("hud")!;
const touchControls = document.getElementById("touchControls")!;

const overlayTitle = document.getElementById("overlayTitle")!;
const overlaySectorClear = document.getElementById("overlaySectorClear")!;
const overlayCaught = document.getElementById("overlayCaught")!;
const overlayPause = document.getElementById("overlayPause")!;
const overlayVictory = document.getElementById("overlayVictory")!;

const hudSectorLabel = document.getElementById("hudSectorLabel")!;
const hudSectorName = document.getElementById("hudSectorName")!;
const hudNodesStatus = document.getElementById("hudNodesStatus")!;
const hudTimer = document.getElementById("hudTimer")!;
const hudCountdownRow = document.getElementById("hudCountdownRow")!;
const hudCountdown = document.getElementById("hudCountdown")!;
const dashFill = document.getElementById("dashFill")!;
const hudPrompt = document.getElementById("hudPrompt")!;
const breachFill = document.getElementById("breachFill")!;

const titleBestTime = document.getElementById("titleBestTime")!;
const clearTitle = document.getElementById("clearTitle")!;
const caughtDesc = document.getElementById("caughtDesc")!;
const victoryTime = document.getElementById("victoryTime")!;
const victoryBest = document.getElementById("victoryBest")!;

const btnMute = document.getElementById("btnMute")!;
const btnFullscreen = document.getElementById("btnFullscreen")!;
const isTouchDevice = "ontouchstart" in window || navigator.maxTouchPoints > 0;

let lastMode: GameMode | null = null;

function syncBestOnTitle() {
  const best = getBestTime();
  titleBestTime.textContent = best ? `BEST RUN: ${formatTime(best)}` : "BEST RUN: --:--.-";
}
syncBestOnTitle();

function handleHudUpdate(snap: HudSnapshot) {
  if (snap.mode !== lastMode) {
    lastMode = snap.mode;
    overlayTitle.classList.toggle("hidden", snap.mode !== "title");
    overlaySectorClear.classList.toggle("hidden", snap.mode !== "sector_clear");
    overlayCaught.classList.toggle("hidden", snap.mode !== "caught");
    overlayPause.classList.toggle("hidden", snap.mode !== "paused");
    overlayVictory.classList.toggle("hidden", snap.mode !== "victory");

    const showHud = snap.mode !== "title";
    hud.classList.toggle("hidden", !showHud);
    touchControls.classList.toggle("hidden", !(isTouchDevice && snap.mode === "playing"));

    if (snap.mode === "sector_clear") {
      clearTitle.textContent = `${snap.sectorCode} CLEARED`;
    } else if (snap.mode === "caught") {
      caughtDesc.textContent = snap.reason ?? "Firewall sweep terminated your signal.";
    } else if (snap.mode === "victory") {
      const best = saveBestTime(snap.elapsedSec);
      victoryTime.textContent = formatTime(snap.elapsedSec);
      victoryBest.textContent = formatTime(best);
      syncBestOnTitle();
    }
  }

  hudSectorLabel.textContent = snap.sectorCode;
  hudSectorName.textContent = snap.sectorName;
  hudNodesStatus.textContent = snap.gateOpen
    ? "EXTRACTION GATE OPEN"
    : `${snap.nodesBreached} / ${snap.nodesTotal} DATA NODES`;
  hudNodesStatus.classList.toggle("text-emerald", snap.gateOpen);

  hudTimer.textContent = formatTime(snap.elapsedSec);

  if (snap.countdownSec !== null) {
    hudCountdownRow.classList.remove("hidden");
    hudCountdown.textContent = `${snap.countdownSec.toFixed(1)}s`;
  } else {
    hudCountdownRow.classList.add("hidden");
  }

  dashFill.style.transform = `scaleX(${snap.dashCharge.toFixed(3)})`;

  if (snap.breachProgress > 0 && snap.breachProgress < 1) {
    hudPrompt.classList.remove("hidden");
    breachFill.style.transform = `scaleX(${snap.breachProgress.toFixed(3)})`;
  } else {
    hudPrompt.classList.add("hidden");
  }
}

const engine = new CyberBreachEngine(canvas, handleHudUpdate);

document.getElementById("btnStart")!.addEventListener("click", () => engine.startNewRun());
document.getElementById("btnNextSector")!.addEventListener("click", () => engine.nextSector());
document.getElementById("btnRetrySector")!.addEventListener("click", () => engine.retrySector());
document.getElementById("btnBackTitle")!.addEventListener("click", () => engine.returnToTitle());
document.getElementById("btnPause")!.addEventListener("click", () => engine.togglePause());
document.getElementById("btnResume")!.addEventListener("click", () => engine.togglePause());
document.getElementById("btnRestartAll")!.addEventListener("click", () => engine.startNewRun());
document.getElementById("btnPlayAgain")!.addEventListener("click", () => engine.startNewRun());

btnMute.addEventListener("click", () => {
  const muted = engine.toggleMute();
  btnMute.textContent = muted ? "AUDIO: OFF" : "AUDIO: ON";
});

function syncFullscreenLabel() {
  const isFs = Boolean(document.fullscreenElement);
  btnFullscreen.textContent = isFs ? "EXIT FULL" : "FULL";
}

btnFullscreen.addEventListener("click", async () => {
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
    } else {
      await document.exitFullscreen();
    }
  } catch {
    // ignore if fullscreen is blocked by browser
  }
  syncFullscreenLabel();
});

document.addEventListener("fullscreenchange", syncFullscreenLabel);

// Touch D-Pad controls
const activeDirs = new Set<string>();
function updateTouchVec() {
  let x = 0;
  let z = 0;
  if (activeDirs.has("left")) x -= 1;
  if (activeDirs.has("right")) x += 1;
  if (activeDirs.has("up")) z -= 1;
  if (activeDirs.has("down")) z += 1;
  engine.setTouchVector(x, z);
}

document.querySelectorAll<HTMLButtonElement>(".dpad-btn").forEach((btn) => {
  const dir = btn.dataset.dir;
  if (!dir) return;
  btn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    activeDirs.add(dir);
    updateTouchVec();
  });
  const release = () => {
    activeDirs.delete(dir);
    updateTouchVec();
  };
  btn.addEventListener("pointerup", release);
  btn.addEventListener("pointercancel", release);
  btn.addEventListener("pointerleave", release);
});

document.getElementById("btnTouchDash")!.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  engine.triggerDash();
});
