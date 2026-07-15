"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { createMockServer } = require("./mock-device-server");

let server;
let baseUrl;

test.before(async () => {
  server = createMockServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = "http://127.0.0.1:" + server.address().port;
});
test.after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test("serves the configured sensor contract with CORS", async () => {
  const response = await fetch(baseUrl + "/sensors");
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.equal(data.system.safety_alert, "CLEAR");
  assert.equal(data.ultrasonic.center.valid, true);
  assert.equal(data.mq2.state, "NORMAL");
});

test("changes to an alert scenario for UI verification", async () => {
  const change = await fetch(baseUrl + "/mock/scenario/alert", { method: "POST" });
  assert.equal(change.status, 200);
  const response = await fetch(baseUrl + "/sensors");
  const data = await response.json();
  assert.equal(data.obstacle.level, "CRITICAL");
  assert.equal(data.mq2.state, "HIGH");
});

test("implements camera, command and playback endpoints", async () => {
  const status = await fetch(baseUrl + "/camera/status");
  assert.equal((await status.json()).camera, true);
  const capture = await fetch(baseUrl + "/camera/capture");
  assert.equal(capture.headers.get("content-type"), "image/jpeg");
  assert.ok((await capture.arrayBuffer()).byteLength > 100);
  const command = await fetch(baseUrl + "/command");
  assert.equal(command.headers.get("content-type"), "audio/wav");
  const emptyPlay = await fetch(baseUrl + "/play", { method: "POST" });
  assert.equal(emptyPlay.status, 400);
  const play = await fetch(baseUrl + "/play", { method: "POST", body: Buffer.from("wav") });
  assert.equal(play.status, 200);
});

test("configuration page contains every JavaScript-controlled element", () => {
  const root = __dirname;
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const script = fs.readFileSync(path.join(root, "app.js"), "utf8");
  const ids = [...script.matchAll(/byId\("([^"]+)"\)/g)].map((match) => match[1]);
  for (const id of ids) assert.match(html, new RegExp('id="' + id + '"'));
  for (const id of ["audioDeviceAddress", "cameraDeviceAddress", "saveDeviceConfigBtn", "testAudioConnectionBtn", "testCameraConnectionBtn", "devicePageLink", "sensorJsonLink"]) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  assert.match(script, /blindguide-device-config-v1/);
  assert.match(script, /cameraStatus/);
});
