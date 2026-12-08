// Kreutzwaldi tänava valgusfoor — hommikune, päevane, õhtune ja öörežiim
//
// Režiimid (vaikimisi valitakse kella järgi, vt SCHEDULE):
//   hommik 06–10  tipptund: A1/A7 (Mustamäe tee suund) pikk roheline
//   päev   10–16  tavaline: mõlemad grupid võrdselt
//   õhtu   16–23  õhtune tipptund: A1/A7 pikem roheline
//   öö     23–06  autodele vilkuv kollane, jalakäijate foorid väljas
//
// Demo/video jaoks saab kella simuleerida: liiklus.html?kell=08:30
//
// Signaalgrupid ja tsükkel (kaks autode faasi):
//   1) A1 ja A7 sõidavad otse (vastassuunad).
//      Samal ajal on roheline jalakäijatel, kelle ülekäigurada pole A1/A7 teel (CROSSINGS.A).
//   2) Kui A1 ja A7 lähevad punaseks, saavad rohelise A3, A4, A5, A6.
//      A3 ja A6 sõidavad otse, A4 ja A5 on vasakpöörded, mis lõpevad A1/A7 teedel.
//      Roheline on jalakäijatel, kelle rada nende teedest ei puuduta (CROSSINGS.B).
//
// Tulede väärtused:
//   autod:      "green" | "blinkinggreen" | "yellow" | "red" | "redyellow" | "blinkingyellow"
//   jalakäijad: "green" | "blinkinggreen" | "red" | "off"
//
// Füüsilised foorid (ESP8266) on samas WiFi võrgus ja leht saadab neile oleku otse:
//   GET http://<seade>/state?A1=green&A7=green&J1=red&J6=red

// Füüsiliste fooride aadressid. Nimi (mDNS) või IP, mille ESP Serial Monitori prindib.
const DEVICES = [
  "valgusfoor-a1.local",
  // "valgusfoor-a7.local",
  // "192.168.1.50",
];

// Autode grupid.
const CARS = {
  A: ["A1", "A7"],             // otse, vastassuunad
  B: ["A3", "A4", "A5", "A6"], // A3, A6 otse; A4, A5 vasakpöörded
};

// Jalakäijad, kes saavad rohelise koos grupiga (nende rada ei ole selle grupi autode ees).
// Kui mõni rada on vales grupis, tõsta ta siin teise.
const CROSSINGS = {
  A: ["J1", "J3", "J5"],
  B: ["J4", "J6"],
};

// Faasid järjekorras. a/b = autode grupi A/B tuli, pa/pb = jalakäijate tuli. duration ms.
const PHASES = [
  { name: "A1 ja A7 sõidavad",         duration: 15000, a: "green",         b: "red",           pa: "green",         pb: "red" },
  { name: "A1 ja A7 roheline lõpeb",   duration: 3000,  a: "blinkinggreen", b: "red",           pa: "blinkinggreen", pb: "red" },
  { name: "A1 ja A7 peatuvad",         duration: 3000,  a: "yellow",        b: "red",           pa: "red",           pb: "red" },
  { name: "Kõik punased",              duration: 2000,  a: "red",           b: "red",           pa: "red",           pb: "red" },
  { name: "A3–A6 valmistuvad",         duration: 2000,  a: "red",           b: "redyellow",     pa: "red",           pb: "red" },
  { name: "A3, A4, A5, A6 sõidavad",   duration: 15000, a: "red",           b: "green",         pa: "red",           pb: "green" },
  { name: "A3–A6 roheline lõpeb",      duration: 3000,  a: "red",           b: "blinkinggreen", pa: "red",           pb: "blinkinggreen" },
  { name: "A3–A6 peatuvad",            duration: 3000,  a: "red",           b: "yellow",        pa: "red",           pb: "red" },
  { name: "Kõik punased",              duration: 2000,  a: "red",           b: "red",           pa: "red",           pb: "red" },
  { name: "A1 ja A7 valmistuvad",      duration: 2000,  a: "redyellow",     b: "red",           pa: "red",           pb: "red" },
];

const GREEN_A_PHASE = 0;     // "A1 ja A7 sõidavad"
const GREEN_B_PHASE = 5;     // "A3, A4, A5, A6 sõidavad"
const BEFORE_A_PHASE = 8;    // kõik punased enne A1/A7 rohelist (ohutu algus)

// Režiimide rohelise pikkused (ms): greenA = A1/A7, greenB = A3–A6. Muud faasid ei muutu.
const MODES = {
  hommik: { name: "Hommikune režiim", greenA: 25000, greenB: 12000 },
  paev:   { name: "Päevane režiim",   greenA: 15000, greenB: 15000 },
  ohtu:   { name: "Õhtune režiim",    greenA: 20000, greenB: 15000 },
  oo:     { name: "Öörežiim",         night: true },
};

// Millal mis režiim automaatselt algab (tund 0–23).
const SCHEDULE = [
  { from: 6,  mode: "hommik" },
  { from: 10, mode: "paev" },
  { from: 16, mode: "ohtu" },
  { from: 23, mode: "oo" },
];

const TICK_MS = 100;
const HEARTBEAT_MS = 2000;     // ESP läheb vilkuvale kollasele, kui 5 s jooksul olekut ei tule
const SEND_TIMEOUT_MS = 1500;
const BLINK_MS = 500;

let phaseIndex = 0;
let phaseEndsAt = 0;

let isNight = false;        // öörežiim: autodele vilkuv kollane, jalakäijate tuled väljas
let selectedMode = "auto";  // "auto" (kella järgi) või MODES võti
let activeMode = null;      // hetkel kehtiv MODES võti

let lastPublishedKey = "";
let lastPublishAt = 0;
const inFlight = new Set();

// Praegune olek kõigi signaalide jaoks.
function currentState() {
  const state = {};
  const all = [...CARS.A, ...CARS.B, ...CROSSINGS.A, ...CROSSINGS.B];
  if (isNight) {
    for (const id of all) state[id] = id.startsWith("A") ? "blinkingyellow" : "off";
    return state;
  }
  const phase = PHASES[phaseIndex];
  for (const id of CARS.A) state[id] = phase.a;
  for (const id of CARS.B) state[id] = phase.b;
  for (const id of CROSSINGS.A) state[id] = phase.pa;
  for (const id of CROSSINGS.B) state[id] = phase.pb;
  return state;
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
  fitMap();
  window.addEventListener("resize", fitMap);

  setInterval(tick, TICK_MS);
  tick();
}

// Jäta faas vahele: alusta antud faasist kohe.
function jumpToPhase(index) {
  phaseIndex = index;
  phaseEndsAt = performance.now() + PHASES[index].duration;
}

// Kitsal ekraanil vähenda kaarti koos fooride ja noolega, et need jääksid omale kohale.
function fitMap() {
  const map = document.querySelector(".street-container");
  if (!map) return;
  const available = document.documentElement.clientWidth - 16;
  map.style.zoom = Math.min(1, available / 1000);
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
    PHASES[GREEN_A_PHASE].duration = mode.greenA;
    PHASES[GREEN_B_PHASE].duration = mode.greenB;
    document.getElementById("greenTime").value = mode.greenA / 1000;
    // Ohutu tagasitulek öörežiimist: kõik punased -> punane+kollane -> roheline.
    if (wasNight) jumpToPhase(BEFORE_A_PHASE);
  }

  if (announce || selectedMode === "auto") {
    showHint(isNight
      ? `${mode.name}: autodele vilkuv kollane, jalakäijate foorid väljas.`
      : `${mode.name}: A1/A7 roheline ${mode.greenA / 1000} s, A3–A6 roheline ${mode.greenB / 1000} s.`);
  }
}

// ---------- Nupud ----------

// Muuda praeguse režiimi A1/A7 rohelise pikkust (A3–A6 oma jääb režiimi järgi).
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
  MODES[activeMode].greenA = seconds * 1000;
  PHASES[GREEN_A_PHASE].duration = seconds * 1000;
  showHint(`${MODES[activeMode].name}: A1/A7 roheline on nüüd ${seconds} s (kehtib järgmisest rohelisest).`);
}

// Nõudenupp: jalakäija ootab teise grupi rohelist -> lõpeta praegune roheline kohe.
function letPedestrianThrough() {
  if (isNight) return;
  if (phaseIndex === GREEN_A_PHASE || phaseIndex === GREEN_B_PHASE) {
    jumpToPhase(phaseIndex + 1);
    showHint("Jalakäija nõue vastu võetud – foor vahetub, ootavad jalakäijad saavad varsti rohelise.");
  } else {
    showHint("Foor juba vahetub – jalakäijad saavad varsti rohelise.");
  }
}

function phaseDuration(index) {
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
    // hoia silt kaardi sees (nooled algavad vahel pildi servast)
    text.setAttribute("x", Math.min(Math.max(p.x + 8, 4), 965));
    text.setAttribute("y", Math.min(Math.max(p.y - 8, 18), 594));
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
