// NodeMCU #1: three red/yellow/green signal modules, relayed through Google Apps Script.
// Change SIGNALS below so its IDs exactly match the lights physically attached.
#include <Arduino.h>
#include <ESP8266WiFi.h>
#include <ESP8266WiFiMulti.h>
#include <ESP8266HTTPClient.h>
#include <WiFiClientSecureBearSSL.h>
#include <ArduinoJson.h>
#include <memory>

#ifndef STASSID
#define STASSID "TLU" //change this when working in other network, otherwise doesnt update LEDs
#define STAPSK ""
#endif

// Public Apps Script Web App URL (intentionally no shared key is used).
const char *const SCRIPT_URL = "https://script.google.com/macros/s/AKfycbwtKHN4VQQ898tz2c3zlwF8FfqYG66ZFSj24Zy9UANi3Y8CuOxkUoYZq3iDe4PVF2JSpQ/exec";
const char *const DEVICE_ID = "node1";

// This module has separate red/green/yellow channels and a common MINUS pin.
// Connect MINUS to GND: common-cathode outputs turn on with HIGH.
const bool SIGNAL_COMMON_ANODE = false;

struct TrafficSignal {
  const char *id;
  uint8_t redPin;
  uint8_t yellowPin;
  uint8_t greenPin;
};

// Struct field order is red, yellow, green; A1 maps D0 red, D1 yellow, D2 green.
// D3/GPIO0, D4/GPIO2 and D8/GPIO15 are ESP8266 boot-strapping pins; see README.
const TrafficSignal SIGNALS[] = {
  {"A1", D0, D1, D2},
  {"A7", D3, D4, D5}, // A7's physical green and yellow leads are swapped
  {"A3", D6, D7, D8}
};
const size_t SIGNAL_COUNT = sizeof(SIGNALS) / sizeof(SIGNALS[0]);

ESP8266WiFiMulti wifiMulti;
String lightStates[SIGNAL_COUNT];
const unsigned long POLL_INTERVAL_MS = 750;
const unsigned long HTTP_TIMEOUT_MS = 1500;
const unsigned long LINK_TIMEOUT_MS = 4000;
const unsigned long BLINK_INTERVAL_MS = 500;
unsigned long lastPollAt = 0;
unsigned long lastValidReplyAt = 0;
unsigned long lastBlinkAt = 0;
bool blinkOn = true;
long appliedRevision = 0;

uint8_t outputLevel(bool on) {
  return (on != SIGNAL_COMMON_ANODE) ? HIGH : LOW;
}

void setTrafficSignal(uint8_t redPin, uint8_t greenPin, uint8_t yellowPin,
                      bool redOn, bool greenOn, bool yellowOn) {
  digitalWrite(redPin, outputLevel(redOn));
  digitalWrite(greenPin, outputLevel(greenOn));
  digitalWrite(yellowPin, outputLevel(yellowOn));
}

bool isAllowedState(const String &state, bool pedestrian) {
  if (state == "red" || state == "off") return true;
  if (state == "green" || state == "blinkinggreen") return true;
  if (!pedestrian && (state == "yellow" || state == "redyellow" || state == "blinkingyellow")) return true;
  return false;
}

void applyOneSignal(size_t index, bool blinkPhase) {
  const String &state = lightStates[index];
  bool pedestrian = SIGNALS[index].id[0] == 'J';
  bool red = false;
  bool green = false;
  bool yellow = false;

  if (state == "red") red = true;
  else if (state == "green") green = true;
  else if (state == "yellow") yellow = true;
  else if (state == "redyellow") { red = true; yellow = true; }
  else if (state == "blinkinggreen" && blinkPhase) green = true;
  else if (state == "blinkingyellow" && blinkPhase && !pedestrian) yellow = true;

  setTrafficSignal(SIGNALS[index].redPin, SIGNALS[index].greenPin,
                   SIGNALS[index].yellowPin, red, green, yellow);
}

void applyAllSignals() {
  unsigned long now = millis();
  if (now - lastBlinkAt >= BLINK_INTERVAL_MS) {
    lastBlinkAt = now;
    blinkOn = !blinkOn;
  }
  for (size_t i = 0; i < SIGNAL_COUNT; ++i) applyOneSignal(i, blinkOn);
}

void setAllRed() {
  for (size_t i = 0; i < SIGNAL_COUNT; ++i) lightStates[i] = "red";
  applyAllSignals();
}

bool validConfiguration() {
  return String(SCRIPT_URL).startsWith("https://script.google.com/macros/s/");
}

void pollAppsScript() {
  std::unique_ptr<BearSSL::WiFiClientSecure> client(new BearSSL::WiFiClientSecure);
  // Google Apps Script redirects to a changing Google host. This is acceptable
  // only for a classroom demo; setInsecure() does not verify the TLS certificate.
  client->setInsecure();
  client->setTimeout(HTTP_TIMEOUT_MS);
  HTTPClient https;
  https.setTimeout(HTTP_TIMEOUT_MS);
  https.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);

  String url = String(SCRIPT_URL) + "?action=exchange&device=" + DEVICE_ID +
               "&uptime=" + String(millis()) +
               "&rssi=" + String(WiFi.RSSI()) +
               "&appliedRevision=" + String(appliedRevision);
  if (!https.begin(*client, url)) {
    Serial.println("[HTTPS] begin failed");
    return;
  }

  int httpCode = https.GET();
  if (httpCode == HTTP_CODE_OK) {
    String payload = https.getString();
    Serial.printf("[HTTPS] HTTP 200, body length=%u\n", payload.length());
    Serial.println(payload.substring(0, 700));

    StaticJsonDocument<1536> doc;
    DeserializationError error = deserializeJson(doc, payload);
    if (error) {
      Serial.printf("[JSON] parse failed: %s\n", error.c_str());
    } else if (!(doc["ok"] | false)) {
      const char *message = doc["error"] | "response has no ok=true";
      Serial.printf("[relay] API rejected request: %s\n", message);
    } else if (String((const char *)(doc["device"] | "")) != DEVICE_ID) {
      const char *receivedDevice = doc["device"] | "(missing)";
      Serial.printf("[relay] device mismatch: expected=%s received=%s\n", DEVICE_ID, receivedDevice);
    } else {
      JsonObject remoteSignals = doc["signals"].as<JsonObject>();
      JsonArray assignedSignals = doc["assignedSignals"].as<JsonArray>();
      String nextStates[SIGNAL_COUNT];
      bool valid = assignedSignals.size() == SIGNAL_COUNT;
      for (size_t i = 0; i < SIGNAL_COUNT; ++i) {
        bool assignedHere = false;
        for (JsonVariant assignedId : assignedSignals) {
          if (String(assignedId.as<const char *>()) == SIGNALS[i].id) assignedHere = true;
        }
        if (!assignedHere) valid = false;
        const char *received = remoteSignals[SIGNALS[i].id] | "";
        nextStates[i] = received;
        bool pedestrian = SIGNALS[i].id[0] == 'J';
        if (!isAllowedState(nextStates[i], pedestrian)) valid = false;
      }

      if (valid) {
        for (size_t i = 0; i < SIGNAL_COUNT; ++i) lightStates[i] = nextStates[i];
        appliedRevision = doc["revision"] | 0L;
        if (doc["stale"] | false) setAllRed();
        else applyAllSignals();
        lastValidReplyAt = millis();
        Serial.printf("[relay] revision=%ld stale=%s ", appliedRevision,
                      (doc["stale"] | false) ? "yes" : "no");
        for (size_t i = 0; i < SIGNAL_COUNT; ++i) {
          Serial.printf("%s=%s ", SIGNALS[i].id, lightStates[i].c_str());
        }
        Serial.println();
      } else {
        Serial.println("[relay] invalid/missing assigned signal or state value");
      }
    }
  } else {
    Serial.printf("[HTTPS] GET status: %d\n", httpCode);
  }
  https.end();
}

void setup() {
  Serial.begin(115200);
  delay(1500);
  Serial.println("SERIAL TEST START");
  for (size_t i = 0; i < SIGNAL_COUNT; ++i) {
    lightStates[i] = "red";
    // Set the inactive level before switching each GPIO to output mode.
    digitalWrite(SIGNALS[i].redPin, outputLevel(false));
    digitalWrite(SIGNALS[i].greenPin, outputLevel(false));
    digitalWrite(SIGNALS[i].yellowPin, outputLevel(false));
    pinMode(SIGNALS[i].redPin, OUTPUT);
    pinMode(SIGNALS[i].greenPin, OUTPUT);
    pinMode(SIGNALS[i].yellowPin, OUTPUT);
  }
  setAllRed(); // Safe display while Wi-Fi / relay comes up.

  WiFi.mode(WIFI_STA);
  wifiMulti.addAP(STASSID, STAPSK);
  lastPollAt = millis() - POLL_INTERVAL_MS;
  lastValidReplyAt = millis();
  Serial.printf("NodeMCU node1 started; signal polarity=%s, initial outputs are red.\n",
                SIGNAL_COMMON_ANODE ? "common-anode" : "common-cathode");
  if (!validConfiguration()) Serial.println("Check SCRIPT_URL before connecting.");
}

void loop() {
  unsigned long now = millis();
  if (wifiMulti.run() == WL_CONNECTED && validConfiguration() && now - lastPollAt >= POLL_INTERVAL_MS) {
    lastPollAt = now;
    pollAppsScript();
  }

  // HTTPS can block for a while; re-read millis() after the request so a fresh
  // reply isn't mistaken for a timeout due to an older timestamp snapshot.
  now = millis();
  if (now - lastValidReplyAt > LINK_TIMEOUT_MS) {
    setAllRed(); // Never hold a stale green indefinitely in this model.
  } else {
    applyAllSignals(); // Blink locally; network only carries the logical light state.
  }
  yield();
}
