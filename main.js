// Kreutzwaldi tänava valgusfoor — hommikune, päevane, õhtune ja öörežiim
//
// Režiimid (vaikimisi valitakse kella järgi, vt SCHEDULE):
//   hommik 06–10  tipptund: autodele pikk roheline, jalakäijatele lühem
//   päev   10–16  tavaline: autod ja jalakäijad võrdselt
//   õhtu   16–23  õhtune tipptund: autodele pikem roheline, jalakäijatele keskmine
//   öö     23–06  autodele vilkuv kollane, jalakäijate foorid väljas
//
// Demo/video jaoks saab kella simuleerida: liiklus.html?kell=08:30
//
// Signaalgrupid:
//   A1 – autod otse (Mustamäe tee poolt)
//   A7 – autod otse vastassuunast (A1 paariline, alati sama tuli)
//   J1, J6 – jalakäijad (ületavad A1/A7 sõiduteed, seega vastupidi autodele)
//
// Tulede väärtused:
//   autod:      "green" | "blinkinggreen" | "yellow" | "red" | "redyellow"
//   jalakäijad: "green" | "blinkinggreen" | "red"
//
// Füüsilised foorid (ESP8266) on samas WiFi võrgus ja leht saadab neile oleku otse:
//   GET http://<seade>/state?A1=green&A7=green&J1=red&J6=red

// Füüsiliste fooride aadressid. Nimi (mDNS) või IP, mille ESP Serial Monitori prindib.
const DEVICES = [
  "valgusfoor-a1.local",
  // "valgusfoor-a7.local",
  // "192.168.1.50",
];

// Faasid järjekorras. duration on millisekundites.
const PHASES = [
  { name: "Autod sõidavad",             duration: 15000, car: "green",         person: "red" },
  { name: "Autode roheline lõpeb",      duration: 3000,  car: "blinkinggreen", person: "red" },
  { name: "Autod peatuvad",             duration: 3000,  car: "yellow",        person: "red" },
  { name: "Kõik punased",               duration: 2000,  car: "red",           person: "red" },
  { name: "Jalakäijad lähevad",         duration: 15000, car: "red",           person: "green" },
  { name: "Jalakäijate roheline lõpeb", duration: 4000,  car: "red",           person: "blinkinggreen" },
  { name: "Kõik punased",               duration: 2000,  car: "red",           person: "red" },
  { name: "Autod valmistuvad",          duration: 2000,  car: "redyellow",     person: "red" },
];

// Režiimide rohelise pikkused (ms). Muud faasid (kollane, kõik punased jne) ei muutu.
const MODES = {
  hommik: { name: "Hommikune režiim", carGreen: 25000, personGreen: 8000 },
  paev:   { name: "Päevane režiim",   carGreen: 15000, personGreen: 15000 },
  ohtu:   { name: "Õhtune režiim",    carGreen: 20000, personGreen: 12000 },
  oo:     { name: "Öörežiim",         night: true },
};

// Millal mis režiim automaatselt algab (tund 0–23).
const SCHEDULE = [
  { from: 6,  mode: "hommik" },
  { from: 10, mode: "paev" },
  { from: 16, mode: "ohtu" },
  { from: 23, mode: "oo" },
];

const CAR_GREEN_PHASE = 0;    // "Autod sõidavad"
const PERSON_GREEN_PHASE = 4; // "Jalakäijad lähevad"

const TICK_MS = 100;
const HEARTBEAT_MS = 2000;     // ESP läheb vilkuvale kollasele, kui 5 s jooksul olekut ei tule
const SEND_TIMEOUT_MS = 1500;
const BLINK_MS = 500;

let phaseIndex = 0;
let phaseEndsAt = 0;

let isNight = false;        // öörežiim: autodele vilkuv kollane, jalakäijate tuled väljas
let selectedMode = "auto";  // "auto" (kella järgi) või MODES võti
let activeMode = null;      // hetkel kehtiv MODES võti
let pedestrianWaiting = false; // keegi vajutas "Lase jalakäija läbi" ajal, kui autodel polnud rohelist

let lastPublishedKey = "";
let lastPublishAt = 0;
const inFlight = new Set();

// Praegune olek kõigi nelja signaali jaoks.
function currentState() {
  if (isNight) {
    return { A1: "blinkingyellow", A3: "blinkingyellow", A4: "blinkingyellow", A5 : "blinkingyellow", A6: "blinkingyellow", A7: "blinkingyellow", J1: "off", J3: "off", J4: "off", J5: "off", J6: "off" };
  }
  const phase = PHASES[phaseIndex];
  return {
    A1: phase.car,
    A3: phase.car,
    A4: phase.car,
    A5: phase.car,
    A6: phase.car,
    A7: phase.car,
    J1: phase.person,
    J3: phase.person,
    J4: phase.person,
    J5: phase.person,
    J6: phase.person,
  };
}

function start() {
  phaseIndex = 0;
  phaseEndsAt = performance.now() + PHASES[0].duration;

  document.getElementById("greenTimeBtn").addEventListener("click", changeGreenTime);
  document.getElementById("modeSelect").addEventListener("change", (e) => {
    selectedMode = e.target.value;
    updateMode(true);
  });
  document.getElementById("pedestrianBtn").addEventListener("click", letPedestrianThrough);

  updateMode(false);
  labelRoutes();

  setInterval(tick, TICK_MS);
  tick();
}

// Jäta faas vahele: alusta antud faasist kohe.
function jumpToPhase(index) {
  phaseIndex = index;
  phaseEndsAt = performance.now() + PHASES[index].duration;
}

function showHint(text) {
  document.getElementById("hint").textContent = text;
}

// ---------- Režiimid ----------

// Kellaaeg: päris kell või ?kell=HH:MM (simuleeritud kell jookseb sealt edasi).
const clockStartedAt = Date.now();
const simulatedStart = (() => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(new URLSearchParams(location.search).get("kell") || "");
  if (!m) return null;
  const d = new Date();
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  return d.getTime();
})();

function clockNow() {
  return simulatedStart === null ? new Date() : new Date(simulatedStart + (Date.now() - clockStartedAt));
}

function modeForHour(hour) {
  let mode = SCHEDULE[SCHEDULE.length - 1].mode; // enne esimest algust kehtib eelmise päeva viimane
  for (const entry of SCHEDULE) {
    if (hour >= entry.from) mode = entry.mode;
  }
  return mode;
}

// Vali kehtiv režiim (käsitsi valitud või kella järgi) ja rakenda, kui see muutus.
function updateMode(announce) {
  const key = selectedMode === "auto" ? modeForHour(clockNow().getHours()) : selectedMode;
  if (key === activeMode) return;
  const wasNight = isNight;
  activeMode = key;
  const mode = MODES[key];

  isNight = !!mode.night;
  document.getElementById("pedestrianBtn").disabled = isNight;

  if (!isNight) {
    PHASES[CAR_GREEN_PHASE].duration = mode.carGreen;
    PHASES[PERSON_GREEN_PHASE].duration = mode.personGreen;
    document.getElementById("greenTime").value = mode.carGreen / 1000;
    // Ohutu tagasitulek öörežiimist: kõik punased -> punane+kollane -> roheline.
    if (wasNight) jumpToPhase(6);
  }

  if (announce || selectedMode === "auto") {
    showHint(isNight
      ? `${mode.name}: autodele vilkuv kollane, jalakäijate foorid väljas.`
      : `${mode.name}: autode roheline ${mode.carGreen / 1000} s, jalakäijate ${mode.personGreen / 1000} s.`);
  }
}

// ---------- Nupud ----------

// Muuda praeguse režiimi autode rohelise pikkust (jalakäijate oma jääb režiimi järgi).
function changeGreenTime() {
  if (isNight) {
    showHint("Öörežiimis rohelist ei ole.");
    return;
  }
  const seconds = parseInt(document.getElementById("greenTime").value, 10);
  if (!Number.isFinite(seconds) || seconds < 5 || seconds > 120) {
    showHint("Rohelise aeg peab olema 5–120 sekundit.");
    return;
  }
  MODES[activeMode].carGreen = seconds * 1000;
  PHASES[CAR_GREEN_PHASE].duration = seconds * 1000;
  showHint(`${MODES[activeMode].name}: autode roheline on nüüd ${seconds} s (kehtib järgmisest rohelisest).`);
}

// Nõudenupp: kui autodel on parasjagu roheline, lõpeta see kohe ja lase jalakäijad läbi.
function letPedestrianThrough() {
  if (isNight) return;
  if (phaseIndex === 0) {
    jumpToPhase(1);
    showHint("Jalakäija nõue vastu võetud – autode roheline lõpeb.");
  } else if (phaseIndex >= 1 && phaseIndex <= 3) {
    showHint("Jalakäijad saavad varsti rohelise.");
  } else if (phaseIndex === 4 || phaseIndex === 5) {
    showHint("Jalakäijatel on juba roheline.");
  } else {
    showHint("Jalakäija nõue vastu võetud – autode roheline jääb lühikeseks.");
    pedestrianWaiting = true;
  }
}

// Kui jalakäija ootab, on järgmine autode roheline lühike.
const SHORT_GREEN_MS = 5000;

function phaseDuration(index) {
  if (index === 0 && pedestrianWaiting) {
    pedestrianWaiting = false;
    return SHORT_GREEN_MS;
  }
  return PHASES[index].duration;
}

function tick() {
  const now = performance.now();
  updateMode(false);

  if (isNight) {
    render(now);
    publish(now);
    return;
  }

  // Liigu järgmisse faasi (while juhuks, kui vahekaart oli taustal ja aega läks rohkem).
  while (now >= phaseEndsAt) {
    phaseIndex = (phaseIndex + 1) % PHASES.length;
    phaseEndsAt += phaseDuration(phaseIndex);
  }

  render(now);
  publish(now);
}

// ---------- Ekraanil kuvamine ----------

// Millised lambid põlevad antud olekus (blinkOn = vilkumise "sees" pool).
function litLamps(state, blinkOn) {
  switch (state) {
    case "red":           return ["red"];
    case "yellow":        return ["yellow"];
    case "redyellow":     return ["red", "yellow"];
    case "green":         return ["green"];
    case "blinkinggreen":  return blinkOn ? ["green"] : [];
    case "blinkingyellow": return blinkOn ? ["yellow"] : [];
    default:               return []; // "off"
  }
}

function render(now) {
  const state = currentState();
  const blinkOn = Math.floor(now / BLINK_MS) % 2 === 0;

  for (const [id, value] of Object.entries(state)) {
    const el = document.getElementById(id);
    if (!el) continue;
    const on = litLamps(value, blinkOn);
    el.querySelectorAll(".lamp").forEach((lamp) => {
      lamp.classList.toggle("on", on.includes(lamp.dataset.color));
    });
    el.querySelector(".state").textContent = value;
  }

  renderRoutes(state, blinkOn);

  const clock = clockNow();
  document.getElementById("modeName").textContent = MODES[activeMode].name +
    (selectedMode === "auto" ? " (automaatne)" : "");
  document.getElementById("clock").textContent =
    String(clock.getHours()).padStart(2, "0") + ":" + String(clock.getMinutes()).padStart(2, "0");

  if (isNight) {
    document.getElementById("phaseName").textContent = "Vilkuv kollane";
    document.getElementById("timeLeft").textContent = "–";
    return;
  }
  const remaining = Math.max(0, phaseEndsAt - now);
  document.getElementById("phaseName").textContent = PHASES[phaseIndex].name;
  document.getElementById("timeLeft").textContent = (remaining / 1000).toFixed(1) + " s";
}

// Suunanoole värv foori oleku järgi: roheline = võib minna, kollane, punane = ootab.
function routeLight(value, blinkOn) {
  switch (value) {
    case "green":          return "green";
    case "blinkinggreen":  return blinkOn ? "green" : "yellow";
    case "yellow":
    case "redyellow":      return "yellow";
    case "blinkingyellow": return blinkOn ? "yellow" : "off";
    case "red":            return "red";
    default:               return "off";
  }
}

// Pane iga noole algusesse foori nimi (A1, J6 ...), et oleks näha, mis foori suund see on.
function labelRoutes() {
  const svg = document.querySelector(".routes");
  if (!svg) return;
  svg.querySelectorAll(".route").forEach((path) => {
    const p = path.getPointAtLength(0);
    const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
    text.setAttribute("class", "route-label");
    text.setAttribute("x", p.x + 8);
    text.setAttribute("y", p.y - 8);
    text.textContent = path.dataset.signal;
    svg.appendChild(text);
  });
}

function renderRoutes(state, blinkOn) {
  document.querySelectorAll(".routes .route").forEach((path) => {
    path.dataset.light = routeLight(state[path.dataset.signal], blinkOn);
  });
}

// ---------- Oleku saatmine füüsilistele fooridele (ESP8266, sama WiFi) ----------

function publish(now) {
  // Saada oleku muutusel kohe + iga HEARTBEAT_MS järel, et ESP teaks, et leht töötab.
  const query = new URLSearchParams(currentState()).toString();
  if (query === lastPublishedKey && now - lastPublishAt < HEARTBEAT_MS) return;

  lastPublishedKey = query;
  lastPublishAt = now;

  for (const host of DEVICES) {
    sendTo(host, query);
  }
}

async function sendTo(host, query) {
  // Kui eelmine päring samale seadmele veel käib, jäta vahele (järgmine heartbeat saadab uuesti).
  if (inFlight.has(host)) return;
  inFlight.add(host);
  try {
    await fetch(`http://${host}/state?${query}`, {
      mode: "no-cors",
      cache: "no-store",
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
  } catch (err) {
    console.warn(`Foor ${host} ei vasta:`, err.message);
  } finally {
    inFlight.delete(host);
  }
}

document.addEventListener("DOMContentLoaded", start);
