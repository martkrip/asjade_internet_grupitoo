/**
 * Google Apps Script relay for the Tallinn traffic-light classroom prototype.
 *
 * GET actions only are intentional: the standalone HTML page can send a simple
 * no-cors GET without triggering a browser CORS preflight. NodeMCUs use the same
 * /exec URL for polling and posting their latest health report.
 *
 * No API key is used: anyone who can access the public Web App URL can read or
 * publish states. This is an isolated classroom demo, not a secure controller.
 */
const SIGNAL_IDS = ["A1", "A3", "A4", "A5", "A6", "A7", "J1", "J3", "J4", "J5", "J6"];
const CAR_STATES = ["red", "yellow", "redyellow", "green", "blinkinggreen", "blinkingyellow", "off"];
const PERSON_STATES = ["red", "green", "blinkinggreen", "off"];
const STATE_TTL_MS = 5000; // UI heartbeat is every 2 seconds; older commands become all-red.
const STATE_KEY = "TRAFFIC_STATE_JSON"; 
const REVISION_KEY = "TRAFFIC_STATE_REVISION";
const UPDATED_KEY = "TRAFFIC_STATE_UPDATED_AT";
const CLIENT_ISSUED_AT_KEY = "TRAFFIC_CLIENT_ISSUED_AT";
const CLIENT_SEQUENCE_KEY = "TRAFFIC_CLIENT_SEQUENCE";
const DEVICES = {
  node1: ["A1", "A7", "A3"],
  node2: ["A6", "A4", "A5"]
};

/** Handle browser publishes, health checks, and NodeMCU exchange polls. */
function doGet(e) {
  const params = (e && e.parameter) || {};
  const action = String(params.action || "read");

  try {
    if (action === "publish") return publish_(params.state, params.issuedAt, params.sequence);
    if (action === "exchange") return exchange_(params);
    if (action === "health") return health_();
    if (action === "read") return readState_();
    return json_({ ok: false, error: "unknown action" });
  } catch (err) {
    console.error(err && err.stack ? err.stack : err);
    return json_({ ok: false, error: "request failed" });
  }
}

function publish_(encodedState, issuedAtValue, sequenceValue) {
  if (!encodedState || String(encodedState).length > 3000) {
    return json_({ ok: false, error: "missing or oversized state" });
  }
  let state;
  try {
    state = JSON.parse(String(encodedState));
  } catch (_err) {
    return json_({ ok: false, error: "invalid JSON state" });
  }
  if (!validState_(state)) return json_({ ok: false, error: "invalid signal state" });

  const issuedAt = Number(issuedAtValue);
  const sequence = Number(sequenceValue);
  const receivedAt = Date.now();
  // Reject malformed/far-future timestamps; the client clock is used only to
  // order its own requests, never to determine the server-side stale timeout.
  if (!Number.isSafeInteger(issuedAt) || !Number.isSafeInteger(sequence) || sequence < 1 ||
      issuedAt < 1 || issuedAt > receivedAt + 30000) {
    return json_({ ok: false, error: "invalid request sequence" });
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const props = PropertiesService.getScriptProperties();
    const previousIssuedAt = Number(props.getProperty(CLIENT_ISSUED_AT_KEY) || 0);
    const previousSequence = Number(props.getProperty(CLIENT_SEQUENCE_KEY) || 0);
    // A timed-out browser request may still finish on the server. Keep the
    // newest (issuedAt, sequence) pair so a late older request cannot restore
    // an obsolete phase after a more recent phase has already been accepted.
    if (issuedAt < previousIssuedAt ||
        (issuedAt === previousIssuedAt && sequence <= previousSequence)) {
      return json_({ ok: true, accepted: false, error: "stale request ignored" });
    }

    const revision = Number(props.getProperty(REVISION_KEY) || 0) + 1;
    const updatedAt = Date.now();
    props.setProperties({
      [STATE_KEY]: JSON.stringify(state),
      [REVISION_KEY]: String(revision),
      [UPDATED_KEY]: String(updatedAt),
      [CLIENT_ISSUED_AT_KEY]: String(issuedAt),
      [CLIENT_SEQUENCE_KEY]: String(sequence)
    });
    return json_({ ok: true, accepted: true, revision: revision, updatedAt: updatedAt });
  } finally {
    lock.releaseLock();
  }
}

/** A NodeMCU sends its health report and gets its assigned signal states back. */
function exchange_(params) {
  const device = String(params.device || "");
  if (!Object.prototype.hasOwnProperty.call(DEVICES, device)) {
    return json_({ ok: false, error: "unknown device" });
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const props = PropertiesService.getScriptProperties();
    const snapshot = stateSnapshot_(props);
    const report = {
      at: Date.now(),
      uptimeMs: boundedNumber_(params.uptime, 0, 2147483647),
      rssiDbm: boundedNumber_(params.rssi, -127, 0),
      appliedRevision: boundedNumber_(params.appliedRevision, 0, 2147483647),
      stale: snapshot.stale
    };
    props.setProperty("REPORT_" + device, JSON.stringify(report));
    return json_({
      ok: true,
      device: device,
      revision: snapshot.revision,
      updatedAt: snapshot.updatedAt,
      stale: snapshot.stale,
      assignedSignals: DEVICES[device],
      signals: snapshot.state
    });
  } finally {
    lock.releaseLock();
  }
}

function readState_() {
  const snapshot = stateSnapshot_(PropertiesService.getScriptProperties());
  return json_({
    ok: true,
    revision: snapshot.revision,
    updatedAt: snapshot.updatedAt,
    stale: snapshot.stale,
    signals: snapshot.state
  });
}

function health_() {
  const props = PropertiesService.getScriptProperties();
  const reports = {};
  Object.keys(DEVICES).forEach(function(device) {
    const value = props.getProperty("REPORT_" + device);
    reports[device] = value ? JSON.parse(value) : null;
  });
  return json_({ ok: true, devices: reports });
}

function stateSnapshot_(props) {
  const updatedAt = Number(props.getProperty(UPDATED_KEY) || 0);
  const age = updatedAt ? Date.now() - updatedAt : Number.POSITIVE_INFINITY;
  const stale = age > STATE_TTL_MS;
  let state = {};
  if (!stale) {
    try {
      state = JSON.parse(props.getProperty(STATE_KEY) || "{}");
    } catch (_err) {
      state = {};
    }
  }
  if (stale || !validState_(state)) state = safeAllRed_();
  return {
    state: state,
    revision: Number(props.getProperty(REVISION_KEY) || 0),
    updatedAt: updatedAt,
    stale: stale
  };
}

function validState_(state) {
  if (!state || typeof state !== "object" || Array.isArray(state)) return false;
  return SIGNAL_IDS.every(function(id) {
    const value = state[id];
    const allowed = id.charAt(0) === "J" ? PERSON_STATES : CAR_STATES;
    return allowed.indexOf(value) !== -1;
  });
}

function safeAllRed_() {
  const state = {};
  SIGNAL_IDS.forEach(function(id) { state[id] = "red"; });
  return state;
}

function boundedNumber_(value, min, max) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : 0;
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
