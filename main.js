// Kreutzwaldi tänava valgusfoor — fooriprogramm (faasid, vaheajad, režiimid, ohutuskontroll)
//
// NB! Kaart (Liiklusprojekt_tanav.png, README link) on tegelikult Paldiski mnt × Endla × Mustamäe tee
// ristmik Tallinnas. Fooride nimed on meeskonna joonise järgi (Google Doc „Valgusfooride kaart“; A2 ei ole).
//
// LIIKLEJAD (nooled kaardil)
//   A1  Mustamäe tee → Paldiski mnt (kirdesse), otse
//   A7  Paldiski mnt (kirdest) → Mustamäe tee, otse
//   A3  Paldiski mnt (läänest) → Endla, otse
//   A6  Endla → Paldiski mnt (läände), otse
//   A4  Paldiski mnt (läänest) → Paldiski mnt (kirdesse), vasakpööre
//   A5  Endla → Mustamäe tee, vasakpööre
//   J1  jalakäijad üle parempöörde Mustamäe tee → Endla
//   J3  jalakäijad üle Paldiski mnt läände mineva sõidutee
//   J4  jalakäijad üle Endla vasakpöörde radade
//   J5  jalakäijad üle Endla läände mineva sõidutee
//   J6  jalakäijad üle Mustamäe tee
//
// FAASID (tsükkel kordub)
//   1) A1 + A7 otse            jalakäijad J4, J5
//   2) A3 + A6 otse            jalakäijad J1, J4, J6
//   3) A4 + A5 vasakule        jalakäijad J1, J3, J5
//   - Vasakpööre lõikab vastassuuna otsesõitu: A4 ei tohi sõita koos A6-ga ja A5 mitte koos A3-ga.
//     Seepärast on vasakpööretel oma faas.
//   - A4 ja A5 võivad sõita korraga: nende teed ei ristu (A4 läheb A5-st põhja poolt mööda).
//   - Vasakpöörded on pärast otsesõitu: nii saab J6 (pikk ülekäik üle Mustamäe tee) 4 s rohkem rohelist.
//   - Jalakäija saab rohelise igas faasis, kus ükski tema rada ületav auto ei sõida (arvutatakse ise).
//
// VAHEAEG = aeg ühe foori rohelise lõpust temaga ristuva foori rohelise alguseni (tabel INTERGREEN).
//   Auto:        roheline → vilkuv roheline 3 s → kollane 3 s → punane …  punane+kollane 2 s → roheline
//   Jalakäija:   roheline → vilkuv roheline 3 s → punane
//   Iga foori roheline algab alles siis, kui kõik temaga ristuvad liiklejad on konfliktikohast lahkunud.
//
// OHUTUS: plaan kontrollitakse enne kasutamist (verifyPlan) ja iga 100 ms järel (checkConflicts).
//   Kui kaks ristuvat foori saaksid korraga liikumisloa, lähevad kõik foorid vilkuvale kollasele.
//
// Režiimid (vaikimisi kella järgi, vt SCHEDULE): hommik, päev, õhtu, öö.
// Demo/video jaoks saab kella simuleerida: liiklus.html?kell=08:30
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

const SCRIPT_URL = "https://script.google.com/macros/s/AKfycbwtKHN4VQQ898tz2c3zlwF8FfqYG66ZFSj24Zy9UANi3Y8CuOxkUoYZq3iDe4PVF2JSpQ/exec";

// ---------- Ristmik ----------

const CAR_SIGNALS = ["A1", "A7", "A3", "A6", "A4", "A5"];
const PED_SIGNALS = ["J1", "J3", "J4", "J5", "J6"];
const ALL_SIGNALS = [...CAR_SIGNALS, ...PED_SIGNALS];

// Faasid järjekorras. key = režiimi rohelise aja nimi (MODES.*.green).
const STAGES = [
  { key: "A1A7", name: "A1 ja A7 sõidavad otse", cars: ["A1", "A7"] },
  { key: "A3A6", name: "A3 ja A6 sõidavad otse", cars: ["A3", "A6"] },
  { key: "A4A5", name: "A4 ja A5 pööravad vasakule", cars: ["A4", "A5"] },
];

// Vaheajad (s). "i>j" = pärast foori i rohelise lõppu peab mööduma vähemalt nii palju aega,
// enne kui foor j saab rohelise. Kui paari tabelis pole, siis nende teed ei ristu.
// Arvutatud RiLSA (Saksa fooride juhend) valemiga ristmiku päris mõõtudest (OpenStreetMap):
//   auto lahkub:       t = 3 s + (s_r + 6 m) / v_r − s_e / 11,1 m/s
//   jalakäija lahkub:  t = raja pikkus / 1,2 m/s − s_e / 11,1 m/s   (alates vilkumise algusest)
//   s_r = lahkuja stoppjoonest konfliktikohani, s_e = tulija stoppjoonest konfliktikohani,
//   v_r = 10 m/s otse, 7 m/s pöörded. Ümardatud üles 0,5 s kaupa.
// J1 rada ületab parempöörde Mustamäe tee → Endla (oma foori A2 pole, see sõidab koos A1-ga).
// J3 rada ületab parempöörde Paldiski mnt (kirdest) → Paldiski mnt (läände), mis sõidab koos A7-ga.
const INTERGREEN = {
  // autod omavahel
  "A1>A3": 3.0, "A1>A4": 4.5, "A1>A5": 6.0, "A1>A6": 7.5,
  "A7>A3": 9.5, "A7>A4": 7.0, "A7>A5": 6.5, "A7>A6": 4.5,
  "A3>A1": 6.5, "A3>A5": 2.0, "A3>A7": 0.5,
  "A6>A1": 2.0, "A6>A4": 1.5, "A6>A7": 5.5,
  "A4>A1": 8.5, "A4>A6": 11.0, "A4>A7": 4.0,
  "A5>A1": 4.5, "A5>A3": 10.0, "A5>A7": 6.0,
  // autod ja jalakäijad
  "A1>J1": 5.5, "J1>A1": 7.5,
  "A6>J3": 11.0, "J3>A6": 3.5, "A7>J3": 12.5, "J3>A7": 4.5,
  "A5>J4": 5.0, "J4>A5": 7.0,
  "A6>J5": 5.0, "J5>A6": 9.5,
  "A1>J6": 4.5, "J6>A1": 21.0, "A5>J6": 12.5, "J6>A5": 16.0, "A7>J6": 11.5, "J6>A7": 14.5,
};

const BLINK = 3;          // roheline vilgub enne lõppu (s)
const YELLOW = 3;         // kollane (s)
const REDYELLOW = 2;      // punane + kollane enne rohelist (s)
const MIN_ALLRED = 1;     // faaside vahel vähemalt nii kaua kõik punased (s)
const MIN_GREEN = 5;      // autode lühim püsiv roheline (s)
const MIN_PED_GREEN = 5;  // jalakäijate lühim püsiv roheline (s)

// Režiimid: iga faasi püsiva rohelise pikkus (s). Vilkumine, kollane ja vaheajad tulevad juurde.
const MODES = {
  hommik: { name: "Hommikune režiim", green: { A1A7: 25, A3A6: 15, A4A5: 12 } },
  paev:   { name: "Päevane režiim",   green: { A1A7: 15, A3A6: 15, A4A5: 10 } },
  ohtu:   { name: "Õhtune režiim",    green: { A1A7: 20, A3A6: 15, A4A5: 15 } },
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
const SEND_TIMEOUT_MS = 5000;
const BLINK_MS = 500;

// Olekud, mis lubavad liikuda (konfliktikontrolli jaoks). Kollasega võib auto veel ristmikule sõita.
const GO = { green: true, blinkinggreen: true, yellow: true };

let plan = null;          // praegune fooriplaan (buildPlan)
let pendingPlan = null;   // uus plaan pärast režiimi/rohelise aja muutust, kehtib järgmise tsükli algusest
let cycleOrigin = 0;      // performance.now(), mil tsükkel algas (aeg 0 = faas 1 roheline)
let startup = null;       // käivitusjada (lehe avamine, öörežiimi lõpp)
let fault = null;         // ohutusviga -> kõik foorid vilkuvad kollaselt
let pedRequest = false;   // jalakäija nupp vajutatud
let planView = null;      // fooriplaani joonise mõõdud (kursori jaoks)

let isNight = false;        // öörežiim: autodele vilkuv kollane, jalakäijate tuled väljas
let selectedMode = "auto";  // "auto" (kella järgi) või MODES võti
let activeMode = null;      // hetkel kehtiv MODES võti

let lastPublishedKey = "";
let lastPublishAt = 0;

let publishSequence = 0;
let publishInFlight = false;
let queuedPublishState = null;

// ---------- Konfliktid ----------

function ig(a, b) {
  return INTERGREEN[`${a}>${b}`];
}

function conflict(a, b) {
  return ig(a, b) !== undefined || ig(b, a) !== undefined;
}

// Kõik ristuvad paarid üks kord: [["A1","A3"], ...]
const CONFLICT_PAIRS = Object.keys(INTERGREEN)
  .map((key) => key.split(">"))
  .filter(([a, b]) => a < b || ig(b, a) === undefined);

// Faasid (indeksid), kus jalakäija võib rohelise saada: ükski selle faasi auto ei ületa tema rada.
function pedStages(id) {
  return STAGES.flatMap((stage, k) => (stage.cars.some((car) => conflict(car, id)) ? [] : [k]));
}

// Järjestikused faasid üheks roheliseks (ringikujuliselt): nt [2, 0] = faasist 3 kuni järgmise tsükli faasini 1.
function runsOf(stageIndexes) {
  const n = STAGES.length;
  const set = new Set(stageIndexes);
  if (set.size === n) return [{ from: 0, to: n - 1 }];
  const runs = [];
  for (const k of stageIndexes) {
    if (set.has((k - 1 + n) % n)) continue; // pole rea algus
    let to = k;
    while (set.has((to + 1) % n)) to = (to + 1) % n;
    runs.push({ from: k, to });
  }
  return runs;
}

// Viimane rohelise lõpp enne aega t / esimene rohelise algus pärast aega t (tsükkel kordub).
function lastEnd(list, t, cycle) {
  let best = -Infinity;
  for (const iv of list) for (const shift of [-cycle, 0, cycle]) {
    const end = iv.end + shift;
    if (end <= t + 1e-9 && end > best) best = end;
  }
  return best;
}

function nextStart(list, t, cycle) {
  let best = Infinity;
  for (const iv of list) for (const shift of [-cycle, 0, cycle]) {
    const start = iv.start + shift;
    if (start >= t - 1e-9 && start < best) best = start;
  }
  return best;
}

// ---------- Fooriplaan ----------

// Koosta ühe tsükli plaan. greens = { A1A7: s, A3A6: s, A4A5: s } (püsiv roheline).
// Kui mõne jalakäija roheline jääks liiga lühikeseks, pikendatakse vastavat faasi ise.
function buildPlan(greens) {
  const g = STAGES.map((stage) => Math.max(MIN_GREEN, greens[stage.key]));
  for (let attempt = 0; attempt < 30; attempt++) {
    const result = tryPlan(g);
    if (result.extend) {
      g[result.extend.stage] += result.extend.by;
      continue;
    }
    verifyPlan(result);
    return result;
  }
  throw new Error("fooriplaani ei õnnestunud koostada");
}

function tryPlan(g) {
  const n = STAGES.length;
  // S[k] = faasi k autode rohelise algus, E[k] = rohelise (koos vilkumisega) lõpp.
  const S = [0];
  const E = [];
  for (let k = 0; k < n; k++) {
    E[k] = S[k] + g[k] + BLINK;
    const cur = STAGES[k].cars;
    const next = STAGES[(k + 1) % n].cars;
    let gap = YELLOW + MIN_ALLRED + REDYELLOW;
    for (const i of cur) {
      if (next.includes(i)) continue;
      for (const j of next) {
        if (!cur.includes(j) && ig(i, j) !== undefined) gap = Math.max(gap, ig(i, j));
      }
    }
    S[k + 1] = E[k] + gap;
  }
  const cycle = S[n];

  // Roheline aeg iga signaali kohta: [{ start, end }]. Autol end = vilkumise lõpp,
  // jalakäijal end = vilkumise algus (siis enam rajale ei astuta).
  const green = {};
  for (const id of CAR_SIGNALS) {
    const stages = STAGES.flatMap((stage, k) => (stage.cars.includes(id) ? [k] : []));
    green[id] = runsOf(stages).map((run) => ({
      start: S[run.from],
      end: run.to >= run.from ? E[run.to] : E[run.to] + cycle,
    }));
  }
  for (const id of PED_SIGNALS) {
    green[id] = [];
    for (const run of runsOf(pedStages(id))) {
      let start = S[run.from];
      let end = (run.to >= run.from ? E[run.to] : E[run.to] + cycle) - BLINK;
      for (const car of CAR_SIGNALS) {
        if (!conflict(car, id)) continue;
        start = Math.max(start, lastEnd(green[car], start, cycle) + (ig(car, id) ?? 0));
        end = Math.min(end, nextStart(green[car], end, cycle) - (ig(id, car) ?? 0));
      }
      if (end - start < MIN_PED_GREEN) {
        return { extend: { stage: run.to, by: Math.ceil(MIN_PED_GREEN - (end - start)) } };
      }
      green[id].push({ start, end });
    }
  }

  const segments = {};
  for (const id of ALL_SIGNALS) segments[id] = signalSegments(id, green[id], cycle);

  const labels = [];
  STAGES.forEach((stage, k) => {
    const next = STAGES[(k + 1) % n];
    labels.push({ from: S[k], to: E[k] - BLINK, name: `Faas ${k + 1}: ${stage.name}` });
    labels.push({ from: E[k] - BLINK, to: E[k], name: `Faas ${k + 1}: roheline lõpeb` });
    labels.push({ from: E[k], to: S[k + 1], name: `Vaheaeg: ristmik tühjeneb, järgmisena ${next.cars.join(" ja ")}` });
  });

  const greens = Object.fromEntries(STAGES.map((stage, k) => [stage.key, g[k]]));
  const result = { greens, S, E, cycle, green, segments, labels };
  Object.assign(result, startupFor(result));
  return result;
}

// Signaali olekud ühe tsükli jooksul: [{ from, to, state }], katab aja 0 … cycle.
function signalSegments(id, greens, cycle) {
  const isCar = CAR_SIGNALS.includes(id);
  const raw = [];
  for (const { start, end } of greens) {
    if (isCar) {
      raw.push({ from: start - REDYELLOW, to: start, state: "redyellow" });
      raw.push({ from: start, to: end - BLINK, state: "green" });
      raw.push({ from: end - BLINK, to: end, state: "blinkinggreen" });
      raw.push({ from: end, to: end + YELLOW, state: "yellow" });
    } else {
      raw.push({ from: start, to: end, state: "green" });
      raw.push({ from: end, to: end + BLINK, state: "blinkinggreen" });
    }
  }
  const parts = [];
  for (const seg of raw) {
    if (seg.to - seg.from < 1e-9) continue;
    const shift = Math.floor(seg.from / cycle) * cycle;
    const from = seg.from - shift;
    const to = seg.to - shift;
    if (to <= cycle + 1e-9) {
      parts.push({ from, to: Math.min(to, cycle), state: seg.state });
    } else {
      parts.push({ from, to: cycle, state: seg.state });
      parts.push({ from: 0, to: to - cycle, state: seg.state });
    }
  }
  parts.sort((a, b) => a.from - b.from);
  const out = [];
  let t = 0;
  for (const part of parts) {
    if (part.from < t - 1e-6) throw new Error(`${id}: olekud kattuvad (${part.from.toFixed(1)} s)`);
    if (part.from > t + 1e-9) out.push({ from: t, to: part.from, state: "red" });
    out.push(part);
    t = part.to;
  }
  if (t < cycle - 1e-9) out.push({ from: t, to: cycle, state: "red" });
  return out;
}

function stateAt(segments, t) {
  for (const seg of segments) if (t >= seg.from && t < seg.to) return seg.state;
  return segments[segments.length - 1].state;
}

// Käivitus (lehe avamine / öö lõpp): autodele kollane, kõik punased, siis alustatakse faasist,
// mida saab kõige kiiremini ohutult alustada (iga seal rohelise saav foor peab ootama oma vaheaja).
function startupFor(p) {
  let best = null;
  STAGES.forEach((stage, k) => {
    let need = YELLOW + MIN_ALLRED + REDYELLOW;
    for (const id of ALL_SIGNALS) {
      for (const iv of p.green[id]) {
        for (const shift of [-p.cycle, 0, p.cycle]) {
          const start = iv.start + shift;
          const end = iv.end + shift;
          if (end <= p.S[k] || start >= p.E[k]) continue; // pole selles faasis roheline
          const offset = Math.max(0, start - p.S[k]);
          for (const other of ALL_SIGNALS) {
            if (ig(other, id) !== undefined) need = Math.max(need, ig(other, id) - offset);
          }
        }
      }
    }
    if (!best || need < best.need) best = { need, stage: k };
  });
  return { startStage: best.stage, startAllRed: Math.max(MIN_ALLRED, best.need - YELLOW - REDYELLOW) };
}

// Kontrolli plaani enne kasutamist. Viga = plaani ei kasutata, foorid lähevad vilkuvale kollasele.
function verifyPlan(p) {
  // 1) Ristuvad signaalid ei saa kunagi korraga liikumisluba.
  const times = new Set([0, p.cycle]);
  for (const id of ALL_SIGNALS) for (const seg of p.segments[id]) times.add(seg.from);
  const sorted = [...times].sort((a, b) => a - b);
  for (let i = 0; i < sorted.length - 1; i++) {
    const t = (sorted[i] + sorted[i + 1]) / 2;
    for (const [a, b] of CONFLICT_PAIRS) {
      if (GO[stateAt(p.segments[a], t)] && GO[stateAt(p.segments[b], t)]) {
        throw new Error(`plaanis saavad ${a} ja ${b} korraga liikumisloa (${t.toFixed(1)} s)`);
      }
    }
  }
  // 2) Iga ristuv paar saab vähemalt oma vaheaja.
  for (const [key, need] of Object.entries(INTERGREEN)) {
    const [a, b] = key.split(">");
    for (const iv of p.green[b]) {
      const gap = iv.start - lastEnd(p.green[a], iv.start, p.cycle);
      if (gap < need - 1e-6) throw new Error(`vaheaeg ${a} → ${b} on ${gap.toFixed(1)} s, vaja ${need} s`);
    }
  }
  // 3) Rohelised ei ole lühemad kui lubatud.
  for (const id of ALL_SIGNALS) {
    const isCar = CAR_SIGNALS.includes(id);
    for (const iv of p.green[id]) {
      const steady = isCar ? iv.end - BLINK - iv.start : iv.end - iv.start;
      if (steady < (isCar ? MIN_GREEN : MIN_PED_GREEN) - 1e-6) throw new Error(`${id} roheline on liiga lühike`);
    }
  }
}

// ---------- Käivitus ja tsükkel ----------

function start() {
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

function startStartup(now) {
  const k = plan.startStage;
  const cars = STAGES[k].cars;
  const steps = [
    { name: "Käivitus: autodele kollane", duration: YELLOW, state: Object.fromEntries(CAR_SIGNALS.map((id) => [id, "yellow"])) },
    { name: "Käivitus: kõik punased", duration: plan.startAllRed, state: {} },
    { name: `Käivitus: ${cars.join(" ja ")} valmistuvad`, duration: REDYELLOW, state: Object.fromEntries(cars.map((id) => [id, "redyellow"])) },
  ];
  startup = { steps, index: 0, joinStage: k, endsAt: now + steps[0].duration * 1000 };
}

function advance(now) {
  if (startup) {
    while (startup && now >= startup.endsAt) {
      startup.index++;
      if (startup.index < startup.steps.length) {
        startup.endsAt += startup.steps[startup.index].duration * 1000;
      } else {
        // käivitus läbi: tsükkel jätkub faasi joinStage algusest
        cycleOrigin = startup.endsAt - plan.S[startup.joinStage] * 1000;
        startup = null;
      }
    }
    return;
  }
  // Tsükli lõpus võta kasutusele uus plaan (kõik plaanid algavad faasi 1 rohelisega).
  while (now - cycleOrigin >= plan.cycle * 1000) {
    cycleOrigin += plan.cycle * 1000;
    if (pendingPlan) {
      plan = pendingPlan;
      pendingPlan = null;
      drawPlan();
    }
  }
  if (pedRequest) servePedRequest(now);
}

function cycleTime(now) {
  return Math.min(plan.cycle - 1e-6, Math.max(0, (now - cycleOrigin) / 1000));
}

// Kitsal ekraanil vähenda kaarti koos fooride ja noolega, et need jääksid omale kohale.
function fitMap() {
  const map = document.querySelector(".street-container");
  if (!map) return;
  const available = document.documentElement.clientWidth - 16;
  map.style.zoom = Math.min(1, available / 1000);
}

function showHint(text, isFault = false) {
  const hint = document.getElementById("hint");
  hint.textContent = text;
  hint.classList.toggle("fault", isFault);
}

function setFault(message) {
  if (fault) return;
  fault = message;
  startup = null;
  console.error("Foori ohutusviga:", message);
  document.getElementById("pedestrianBtn").disabled = true;
  showHint(`OHUTUSVIGA: ${message}. Foorid vilguvad kollaselt (lae leht uuesti).`, true);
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

function describeMode(mode, p) {
  const g = p.greens;
  return `${mode.name}: roheline A1/A7 ${g.A1A7} s, A3/A6 ${g.A3A6} s, vasakpöörded ${g.A4A5} s (tsükkel ${p.cycle} s).`;
}

// Vali kehtiv režiim (käsitsi valitud või kella järgi) ja rakenda, kui see muutus.
function updateMode(announce) {
  const key = selectedMode === "auto" ? modeForHour(clockNow().getHours()) : selectedMode;
  if (key === activeMode || fault) return;
  const wasNight = isNight;
  activeMode = key;
  const mode = MODES[key];

  isNight = !!mode.night;
  document.getElementById("pedestrianBtn").disabled = isNight;

  let next = null;
  if (!isNight) {
    try {
      next = buildPlan(mode.green);
    } catch (err) {
      setFault(err.message);
      return;
    }
    document.getElementById("greenTime").value = mode.green.A1A7;
    if (!plan || wasNight) {
      // esimene käivitus või öörežiimi lõpp: ohutu käivitusjada
      plan = next;
      pendingPlan = null;
      drawPlan();
      startStartup(performance.now());
    } else {
      pendingPlan = next; // kehtib järgmise tsükli algusest
    }
  }

  if (announce || selectedMode === "auto") {
    showHint(isNight
      ? `${mode.name}: autodele vilkuv kollane, jalakäijate foorid väljas.`
      : describeMode(mode, next) + (pendingPlan ? " Kehtib järgmisest tsüklist." : ""));
  }
}

// ---------- Nupud ----------

// Muuda praeguse režiimi A1/A7 rohelise pikkust (teised faasid jäävad režiimi järgi).
function changeGreenTime() {
  if (isNight || fault) {
    showHint("Öörežiimis rohelist ei ole.");
    return;
  }
  const seconds = parseInt(document.getElementById("greenTime").value, 10);
  if (!Number.isFinite(seconds) || seconds < MIN_GREEN || seconds > 120) {
    showHint(`Rohelise aeg peab olema ${MIN_GREEN}–120 sekundit.`);
    return;
  }
  const mode = MODES[activeMode];
  mode.green.A1A7 = seconds;
  try {
    pendingPlan = buildPlan(mode.green);
  } catch (err) {
    setFault(err.message);
    return;
  }
  showHint(`${mode.name}: A1/A7 roheline on nüüd ${seconds} s, tsükkel ${pendingPlan.cycle} s (kehtib järgmisest tsüklist).`);
}

// Nõudenupp: jalakäijad ootavad -> lõpeta praegune faas nii vara, kui see on ohutu.
function letPedestrianThrough() {
  if (isNight || fault) return;
  pedRequest = true;
  showHint("Jalakäija nõue vastu võetud – praegune faas lõpeb niipea, kui see on ohutu.");
}

// Hüppa praeguse faasi lõpu algusesse (esimene vilkumine selles faasis). Lubatud ainult siis, kui
// kõik selle faasi rohelised on saanud oma lühima aja ja ükski roheline pole veel ootel —
// nii jäävad kõik vilkumised, kollased ja vaheajad täpselt plaanijärgseks.
function servePedRequest(now) {
  const t = cycleTime(now);
  const k = STAGES.findIndex((_, i) => t >= plan.S[i] && t < plan.E[i]);
  if (k < 0 || t >= plan.E[k] - BLINK) {
    pedRequest = false;
    showHint("Foor juba vahetub – jalakäijad saavad varsti rohelise.");
    return;
  }
  const lo = plan.S[k];
  const hi = plan.E[k];
  let target = hi - BLINK;
  const ivs = []; // selle faasi jooksul lõppevad / algavad jalakäijate rohelised
  for (const id of PED_SIGNALS) {
    for (const iv of plan.green[id]) {
      for (const shift of [-plan.cycle, 0, plan.cycle]) {
        const start = iv.start + shift;
        const end = iv.end + shift;
        if (end >= lo && end <= hi) target = Math.min(target, end);
        if (end > t && start < hi + 1e-9) ivs.push({ start, end });
      }
    }
  }
  if (t >= target) {
    pedRequest = false;
    showHint("Foor juba vahetub – jalakäijad saavad varsti rohelise.");
    return;
  }
  const skip = target - t;
  if (t - lo + (hi - BLINK - target) < MIN_GREEN) return; // autod pole veel lühimat rohelist saanud
  for (const iv of ivs) {
    if (iv.start > t && iv.start <= target) return;       // keegi ootab veel oma rohelist
    const left = iv.end - iv.start - (iv.end > target ? skip : iv.end - t);
    if (iv.start <= t && left < MIN_PED_GREEN) return;    // jalakäija pole lühimat rohelist saanud
  }
  cycleOrigin -= skip * 1000;
  pedRequest = false;
  showHint(`Jalakäija nõue: faas ${k + 1} lõpeb ${skip.toFixed(0)} s varem.`);
}

// ---------- Igal sammul ----------

// Kõigi signaalide olek praegusel hetkel.
function computeState(now) {
  const state = {};
  if (fault || isNight) {
    for (const id of CAR_SIGNALS) state[id] = "blinkingyellow";
    for (const id of PED_SIGNALS) state[id] = "off";
    return state;
  }
  if (startup) {
    const step = startup.steps[startup.index];
    for (const id of ALL_SIGNALS) state[id] = step.state[id] || "red";
    return state;
  }
  const t = cycleTime(now);
  for (const id of ALL_SIGNALS) state[id] = stateAt(plan.segments[id], t);
  return state;
}

// Konfliktivalvur (nagu päris fooride kontrolleris): ristuvad signaalid ei tohi korraga liikumisluba anda.
function checkConflicts(state) {
  for (const [a, b] of CONFLICT_PAIRS) {
    if (GO[state[a]] && GO[state[b]]) {
      setFault(`${a} ja ${b} said korraga liikumisloa`);
      return;
    }
  }
}

function tick() {
  const now = performance.now();
  updateMode(false);
  if (!fault && !isNight) advance(now);
  let state = computeState(now);
  // Käivitusel on kõigil autodel korraga kollane (vilkuvast kollasest punaseks) — see on lubatud.
  if (!fault && !isNight && !startup) {
    checkConflicts(state);
    if (fault) state = computeState(now);
  }
  render(now, state);
  publish(now, state);
}

// ---------- Ekraanil kuvamine ----------

// Millised lambid põlevad antud olekus (blinkOn = vilkumise "sees" pool).
function litLamps(state, blinkOn) {
  switch (state) {
    case "red":            return ["red"];
    case "yellow":         return ["yellow"];
    case "redyellow":      return ["red", "yellow"];
    case "green":          return ["green"];
    case "blinkinggreen":  return blinkOn ? ["green"] : [];
    case "blinkingyellow": return blinkOn ? ["yellow"] : [];
    default:               return []; // "off"
  }
}

function render(now, state) {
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

  const phaseName = document.getElementById("phaseName");
  const timeLeft = document.getElementById("timeLeft");
  if (fault || isNight) {
    phaseName.textContent = fault ? "Ohutusviga – vilkuv kollane" : "Vilkuv kollane";
    timeLeft.textContent = "–";
    moveCursor(null);
    return;
  }
  if (startup) {
    phaseName.textContent = startup.steps[startup.index].name;
    timeLeft.textContent = (Math.max(0, startup.endsAt - now) / 1000).toFixed(1) + " s";
    moveCursor(null);
    return;
  }
  const t = cycleTime(now);
  const label = plan.labels.find((l) => t >= l.from && t < l.to) || plan.labels[plan.labels.length - 1];
  phaseName.textContent = label.name;
  timeLeft.textContent = Math.max(0, label.to - t).toFixed(1) + " s";
  moveCursor(t);
}

// Fooriplaan: iga signaali rida ühe tsükli jooksul (roheline, vilkuv, kollane, punane).
function drawPlan() {
  const svg = document.getElementById("planSvg");
  if (!svg || !plan) return;
  const LEFT = 40;
  const TOP = 30;
  const ROW = 22;
  const WIDTH = 920;
  const scale = (WIDTH - LEFT - 12) / plan.cycle;
  const rowTop = (r) => TOP + r * ROW + (r >= CAR_SIGNALS.length ? 8 : 0);
  const height = rowTop(ALL_SIGNALS.length) + 26;
  svg.setAttribute("viewBox", `0 0 ${WIDTH} ${height}`);
  const x = (t) => (LEFT + t * scale).toFixed(1);
  let html = "";
  STAGES.forEach((stage, k) => {
    html += `<rect class="plan-stage" x="${x(plan.S[k])}" y="4" width="${((plan.E[k] - plan.S[k]) * scale).toFixed(1)}" height="20" rx="4"/>`;
    html += `<text class="plan-stage-label" x="${x((plan.S[k] + plan.E[k]) / 2)}" y="18">${k + 1}: ${stage.cars.join(" + ")}</text>`;
    html += `<text class="plan-gap-label" x="${x((plan.E[k] + plan.S[k + 1]) / 2)}" y="18">vaheaeg</text>`;
  });
  ALL_SIGNALS.forEach((id, r) => {
    const y = rowTop(r);
    html += `<text class="plan-id" x="${LEFT - 6}" y="${y + 15}">${id}</text>`;
    for (const seg of plan.segments[id]) {
      html += `<rect class="seg ${seg.state}" x="${x(seg.from)}" y="${y + 3}" width="${((seg.to - seg.from) * scale).toFixed(1)}" height="${ROW - 6}"/>`;
    }
  });
  for (let s = 0; s < plan.cycle - 4; s += 10) {
    html += `<text class="plan-tick" x="${x(s)}" y="${height - 6}">${s}</text>`;
  }
  html += `<text class="plan-tick end" x="${x(plan.cycle)}" y="${height - 6}">${plan.cycle} s</text>`;
  html += `<line id="planCursor" x1="${LEFT}" x2="${LEFT}" y1="${TOP - 2}" y2="${rowTop(ALL_SIGNALS.length)}"/>`;
  svg.innerHTML = html;
  planView = { LEFT, scale };
  const info = document.getElementById("planInfo");
  if (info) {
    info.textContent = STAGES.map((stage, k) =>
      `Faas ${k + 1}: ${stage.cars.join(" + ")} (jalakäijad ${PED_SIGNALS.filter((id) => pedStages(id).includes(k)).join(", ")})`,
    ).join(" · ");
  }
}

function moveCursor(t) {
  const cursor = document.getElementById("planCursor");
  if (!cursor || !planView) return;
  cursor.style.display = t === null ? "none" : "";
  if (t === null) return;
  const xPos = planView.LEFT + t * planView.scale;
  cursor.setAttribute("x1", xPos);
  cursor.setAttribute("x2", xPos);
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

function publish(now, state) {
  // Publish when the state changes, and send a heartbeat every 2 seconds.
  const stateJson = JSON.stringify(state);

  if (stateJson === lastPublishedKey && now - lastPublishAt < HEARTBEAT_MS) {
    return;
  }

  lastPublishedKey = stateJson;
  lastPublishAt = now;

  sendToAppsScript(stateJson);
}

async function sendToAppsScript(stateJson) {
  // Keep only the newest state while a previous request is still in flight.
  if (publishInFlight) {
    queuedPublishState = stateJson;
    return;
  }

  publishInFlight = true;

  const issuedAt = Date.now();
  const sequence = ++publishSequence;
  const params = new URLSearchParams({
    action: "publish",
    state: stateJson,
    issuedAt: String(issuedAt),
    sequence: String(sequence),
  });

  try {
    await fetch(`${SCRIPT_URL}?${params.toString()}`, {
      method: "GET",
      mode: "no-cors",
      cache: "no-store",
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
  } catch (err) {
    console.warn("Apps Script oleku saatmine ebaõnnestus:", err.message);
  } finally {
    publishInFlight = false;

    // Send the latest state queued during the previous request, if any.
    if (queuedPublishState !== null) {
      const nextState = queuedPublishState;
      queuedPublishState = null;
      void sendToAppsScript(nextState);
    }
  }
}

document.addEventListener("DOMContentLoaded", start);
