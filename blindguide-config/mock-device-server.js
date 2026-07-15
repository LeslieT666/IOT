"use strict";

const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { URL } = require("node:url");

const WEB_ROOT = __dirname;
const JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAH/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAEFAqf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/Aaf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/Aaf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAY/Aqf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/IV//2gAMAwEAAgADAAAAEP/EABQRAQAAAAAAAAAAAAAAAAAAABD/2gAIAQMBAT8QH//EABQRAQAAAAAAAAAAAAAAAAAAABD/2gAIAQIBAT8QH//EABQQAQAAAAAAAAAAAAAAAAAAABD/2gAIAQEAAT8QH//Z",
  "base64"
);

function createSilentWav() {
  const sampleRate = 16000;
  const samples = 160;
  const dataSize = samples * 2;
  const wav = Buffer.alloc(44 + dataSize);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + dataSize, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(dataSize, 40);
  return wav;
}

function sensorPayload(scenario) {
  const alert = scenario === "alert";
  const distance = alert ? 22.4 : 286.5;
  return {
    system: {
      safety_alert: alert ? "OBSTACLE_CRITICAL" : "CLEAR",
      vibration: alert,
      buzzer: alert
    },
    obstacle: {
      level: alert ? "CRITICAL" : "CLEAR",
      nearest_direction: "center",
      nearest_distance_cm: distance
    },
    ultrasonic: {
      center: { valid: true, distance_cm: distance, trig_gpio: 17, echo_gpio: 18, failures: 0 },
      left: { valid: true, distance_cm: alert ? 46.8 : 294.2, trig_gpio: 1, echo_gpio: 2, failures: 0 },
      right: { valid: true, distance_cm: alert ? 58.3 : 288.7, trig_gpio: 39, echo_gpio: 40, failures: 0 }
    },
    imu: {
      valid: true,
      model: "MPU-6500",
      address: 104,
      who_am_i: 112,
      accel_mg: [32, 8, 1002],
      gyro_mdps: [0, 0, 0],
      total_mg: 1003,
      roll_deg: 0.4,
      pitch_deg: -1.8,
      baseline_tilt_deg: 0.2,
      safety_state: "NORMAL",
      temperature_c: 25.4,
      failures: 0
    },
    presence: {
      valid: true,
      out_present: !alert,
      state: alert ? "CLEAR" : "STATIONARY",
      moving_distance_cm: 0,
      moving_energy: 0,
      stationary_distance_cm: alert ? 0 : 135,
      stationary_energy: alert ? 0 : 52,
      detection_distance_cm: alert ? 0 : 135,
      frames: 24
    },
    mq2: {
      valid: true,
      raw: alert ? 412 : 223,
      adc_mv: alert ? 313 : 169,
      module_mv: alert ? 939 : 507,
      baseline_raw: 219,
      relative_percent: alert ? 188 : 102,
      state: alert ? "HIGH" : "NORMAL",
      warmup_remaining_s: 0
    }
  };
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "no-store"
  });
  response.end(JSON.stringify(payload));
}

function sendStatic(response, pathname) {
  const relativePath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const target = path.resolve(WEB_ROOT, relativePath);
  if (!target.startsWith(WEB_ROOT + path.sep) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
    return;
  }
  const extension = path.extname(target);
  const mimeTypes = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml" };
  response.writeHead(200, { "Content-Type": mimeTypes[extension] || "application/octet-stream", "Cache-Control": "no-store" });
  fs.createReadStream(target).pipe(response);
}

function createMockServer() {
  let scenario = "normal";
  return http.createServer((request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    if (request.method === "OPTIONS") {
      response.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,POST,OPTIONS" });
      response.end();
      return;
    }
    if (request.method === "GET" && url.pathname === "/sensors") return sendJson(response, 200, sensorPayload(scenario));
    if (request.method === "GET" && url.pathname === "/mock/scenario") return sendJson(response, 200, { scenario });
    if (request.method === "POST" && url.pathname.startsWith("/mock/scenario/")) {
      const next = url.pathname.split("/").pop();
      if (!["normal", "alert"].includes(next)) return sendJson(response, 400, { error: "scenario must be normal or alert" });
      scenario = next;
      return sendJson(response, 200, { scenario });
    }
    if (request.method === "GET" && url.pathname === "/command") {
      const wav = createSilentWav();
      response.writeHead(200, { "Content-Type": "audio/wav", "Content-Length": wav.length, "Content-Disposition": "attachment; filename=command.wav", "Access-Control-Allow-Origin": "*" });
      response.end(wav);
      return;
    }
    if (request.method === "POST" && url.pathname === "/play") {
      let length = 0;
      request.on("data", (chunk) => { length += chunk.length; });
      request.on("end", () => sendJson(response, length ? 200 : 400, length ? { accepted_bytes: length, state: "playing" } : { error: "WAV body required" }));
      return;
    }
    if (request.method === "GET" && url.pathname === "/camera/status") return sendJson(response, 200, { device: "esp-camera-mock", camera: true, sensor_pid: 9655, ip: "127.0.0.1", psram_bytes: 8388608, flash_bytes: 8388608 });
    if (request.method === "GET" && url.pathname === "/camera/capture") {
      response.writeHead(200, { "Content-Type": "image/jpeg", "Content-Length": JPEG.length, "Access-Control-Allow-Origin": "*" });
      response.end(JPEG);
      return;
    }
    if (request.method === "GET" && url.pathname === "/camera/stream") {
      response.writeHead(200, { "Content-Type": "multipart/x-mixed-replace; boundary=mock-frame", "Access-Control-Allow-Origin": "*" });
      response.end(Buffer.concat([Buffer.from("--mock-frame\r\nContent-Type: image/jpeg\r\nContent-Length: " + JPEG.length + "\r\n\r\n"), JPEG, Buffer.from("\r\n--mock-frame--\r\n")]));
      return;
    }
    if (request.method === "GET") return sendStatic(response, url.pathname);
    sendJson(response, 405, { error: "method not allowed" });
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT || 8787);
  createMockServer().listen(port, "127.0.0.1", () => {
    console.log("BlindGuide mock device is running at http://127.0.0.1:" + port);
  });
}

module.exports = { createMockServer, sensorPayload };
