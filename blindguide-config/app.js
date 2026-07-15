(function () {
  "use strict";

  var DEFAULT_AUDIO_URL = "http://192.168.137.105";
  var DEFAULT_CAMERA_URL = "http://192.168.137.106";
  var DEVICE_CONFIG_KEY = "blindguide-device-config-v1";
  var API = {};

  var toast = document.getElementById("toast");
  var themeToggle = document.getElementById("themeToggle");
  var themeToggleText = document.getElementById("themeToggleText");
  var statusCarousel = document.getElementById("statusCarousel");
  var statusPanelToggle = document.getElementById("statusPanelToggle");
  var statusPanel = document.getElementById("statusPanel");
  var statusPanelClose = document.getElementById("statusPanelClose");
  var toastTimer = null;
  var statusAutoTimer = null;
  var sensorPollTimer = null;
  var currentStatusIndex = 0;

  function byId(id) {
    return document.getElementById(id);
  }

  function normalizeBaseUrl(value, fallback) {
    var candidate = String(value || "").trim() || fallback;
    if (!/^https?:\/\//i.test(candidate)) candidate = "http://" + candidate;
    var url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("地址必须以 http:// 或 https:// 开头");
    return url.href.replace(/\/$/, "");
  }

  function updateApi(audioBaseUrl, cameraBaseUrl) {
    API.deviceBaseUrl = audioBaseUrl;
    API.sensors = audioBaseUrl + "/sensors";
    API.command = audioBaseUrl + "/command";
    API.cameraBaseUrl = cameraBaseUrl;
    API.cameraStatus = cameraBaseUrl + "/status";
    var devicePageLink = byId("devicePageLink");
    var sensorJsonLink = byId("sensorJsonLink");
    if (devicePageLink) devicePageLink.href = audioBaseUrl + "/";
    if (sensorJsonLink) sensorJsonLink.href = API.sensors;
  }

  function readDeviceConfig() {
    var saved = null;
    try {
      saved = JSON.parse(window.localStorage.getItem(DEVICE_CONFIG_KEY) || "null");
    } catch (error) {
      window.localStorage.removeItem(DEVICE_CONFIG_KEY);
    }
    return saved || {};
  }

  function applyDeviceConfig(config) {
    var audioUrl = normalizeBaseUrl(config.audioUrl, DEFAULT_AUDIO_URL);
    var cameraUrl = normalizeBaseUrl(config.cameraUrl, DEFAULT_CAMERA_URL);
    setValue("audioDeviceAddress", audioUrl);
    setValue("cameraDeviceAddress", cameraUrl);
    updateApi(audioUrl, cameraUrl);
  }

  function saveDeviceConfig(showMessage) {
    try {
      var config = {
        audioUrl: normalizeBaseUrl(byId("audioDeviceAddress").value, DEFAULT_AUDIO_URL),
        cameraUrl: normalizeBaseUrl(byId("cameraDeviceAddress").value, DEFAULT_CAMERA_URL)
      };
      window.localStorage.setItem(DEVICE_CONFIG_KEY, JSON.stringify(config));
      applyDeviceConfig(config);
      if (showMessage) showToast("设备地址已保存", "success");
      return true;
    } catch (error) {
      if (showMessage) showToast(error.message, "error");
      return false;
    }
  }

  function setText(id, value) {
    var element = byId(id);
    if (element) element.textContent = value;
  }

  function setValue(id, value) {
    var element = byId(id);
    if (element) element.value = value;
  }

  function setStatusDot(id, state) {
    var dot = byId(id);
    if (!dot) return;
    dot.classList.remove("normal", "error", "unknown");
    dot.classList.add(state || "unknown");
  }

  function setStatusItemState(id, state) {
    var item = byId(id);
    if (!item) return;
    item.classList.remove("state-normal", "state-error", "state-unknown");
    item.classList.add("state-" + (state || "unknown"));
  }

  function showToast(message, type) {
    if (!toast) return;
    window.clearTimeout(toastTimer);
    toast.textContent = message;
    toast.className = "toast show " + (type || "info");
    toastTimer = window.setTimeout(function () {
      toast.className = "toast";
    }, 3000);
  }

  function preferredTheme() {
    var saved = window.localStorage.getItem("blindguide-theme");
    if (saved === "dark" || saved === "light") return saved;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  function applyTheme(theme) {
    var nextTheme = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", nextTheme);
    document.documentElement.style.colorScheme = nextTheme;
    if (themeToggle) themeToggle.setAttribute("aria-pressed", nextTheme === "dark" ? "true" : "false");
    if (themeToggleText) themeToggleText.textContent = nextTheme === "dark" ? "深色" : "浅色";
  }

  function toggleTheme() {
    var current = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
    var nextTheme = current === "dark" ? "light" : "dark";
    window.localStorage.setItem("blindguide-theme", nextTheme);
    applyTheme(nextTheme);
  }

  function requestJson(url) {
    return fetch(url, { cache: "no-store" }).then(function (response) {
      if (!response.ok) throw new Error("HTTP " + response.status);
      return response.json();
    });
  }

  function numberOrNull(value) {
    var parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function formatDistance(value) {
    var distance = numberOrNull(value);
    return distance === null ? "--" : distance.toFixed(1) + " cm";
  }

  function obstacleLabel(level) {
    var labels = {
      CLEAR: "通行安全",
      FAR: "远距离提醒",
      MEDIUM: "中距离提醒",
      NEAR: "近距离告警",
      CRITICAL: "紧急障碍"
    };
    return labels[level] || "等待数据";
  }

  function safetyLabel(level) {
    var labels = {
      CLEAR: "安全",
      OBSTACLE_FAR: "远距离障碍",
      OBSTACLE_MEDIUM: "中距离障碍",
      OBSTACLE_NEAR: "近距离障碍",
      OBSTACLE_CRITICAL: "紧急障碍",
      DROP_SUSPECT: "疑似跌倒",
      GAS_ELEVATED: "气体浓度升高",
      GAS_HIGH: "气体高风险"
    };
    return labels[level] || "等待数据";
  }

  function imuLabel(state) {
    var labels = {
      CALIBRATING: "校准中",
      NORMAL: "正常",
      TILTED: "持续倾斜",
      DROP_SUSPECT: "疑似跌倒"
    };
    return labels[state] || "传感器未就绪";
  }

  function gasLabel(state, relativePercent, warmupSeconds) {
    if (state === "WARMUP") return "预热中（" + (numberOrNull(warmupSeconds) || 0) + " 秒）";
    if (state === "NORMAL") return "正常（" + (numberOrNull(relativePercent) || 0) + "%）";
    if (state === "ELEVATED") return "浓度升高（" + (numberOrNull(relativePercent) || 0) + "%）";
    if (state === "HIGH") return "高风险（" + (numberOrNull(relativePercent) || 0) + "%）";
    return "传感器未就绪";
  }

  function presenceLabel(presence) {
    if (!presence || !presence.valid) return "传感器未就绪";
    if (presence.out_present) {
      var distance = numberOrNull(presence.detection_distance_cm);
      return distance === null || distance === 0 ? "检测到人体" : "检测到人体（" + distance + " cm）";
    }
    return "未检测到人体";
  }

  function statusState(kind, value) {
    if (kind === "obstacle") return value === "CLEAR" ? "normal" : value ? "error" : "unknown";
    if (kind === "safety") return value === "CLEAR" ? "normal" : value ? "error" : "unknown";
    if (kind === "gas") return value === "NORMAL" ? "normal" : value === "ELEVATED" || value === "HIGH" ? "error" : "unknown";
    if (kind === "presence") return value ? "normal" : "unknown";
    return "unknown";
  }

  function directionLabel(direction) {
    var labels = { center: "前方", left: "左侧", right: "右侧", none: "无" };
    return labels[direction] || "无";
  }

  function applySensors(data) {
    var system = data.system || {};
    var obstacle = data.obstacle || {};
    var ultrasonic = data.ultrasonic || {};
    var imu = data.imu || {};
    var presence = data.presence || {};
    var gas = data.mq2 || {};
    var obstacleState = statusState("obstacle", obstacle.level);
    var safetyState = statusState("safety", system.safety_alert);
    var gasState = statusState("gas", gas.state);
    var presenceState = statusState("presence", presence.valid);
    var nearestDistance = formatDistance(obstacle.nearest_distance_cm);
    var obstacleText = obstacleLabel(obstacle.level);
    var safetyText = safetyLabel(system.safety_alert);
    var gasText = gasLabel(gas.state, gas.relative_percent, gas.warmup_remaining_s);
    var personText = presenceLabel(presence);

    setText("obstacleValue", nearestDistance);
    setText("obstacleMeta", directionLabel(obstacle.nearest_direction) + " · " + obstacleText);
    setText("wifiStatus", "已连接（" + API.deviceBaseUrl + "）");
    setText("safetyValue", safetyText);
    setText("safetyMeta", "姿态：" + imuLabel(imu.safety_state));
    setText("gasValue", gasText);
    setText("gasMeta", gas.valid ? "MQ-2 已就绪" : "MQ-2 未就绪");
    setText("presenceValue", personText);
    setText("presenceMeta", presence.valid ? "HLK-LD2410C" : "等待模块数据");
    setText("detailObstacleValue", nearestDistance + " · " + obstacleText);
    setText("detailWifiStatus", "已连接（" + API.deviceBaseUrl + "）");
    setText("detailSafetyValue", safetyText);
    setText("detailGasStatus", gasText);
    setText("detailPresenceStatus", personText);
    setText("sceneScanLabel", "环境数据已更新");
    setText("sceneObstacleLabel", directionLabel(obstacle.nearest_direction) + "障碍 " + nearestDistance);
    setText("sceneSafeLabel", safetyText);

    setValue("networkDetail", "已从 " + API.sensors + " 读取实时数据");
    setValue("centerDistance", ultrasonic.center && ultrasonic.center.valid ? formatDistance(ultrasonic.center.distance_cm) : "传感器未就绪");
    setValue("leftDistance", ultrasonic.left && ultrasonic.left.valid ? formatDistance(ultrasonic.left.distance_cm) : "传感器未就绪");
    setValue("rightDistance", ultrasonic.right && ultrasonic.right.valid ? formatDistance(ultrasonic.right.distance_cm) : "传感器未就绪");
    setValue("obstacleLevel", obstacleText);
    setValue("vibrationState", system.vibration ? "告警输出中" : "未触发");
    setValue("buzzerState", system.buzzer ? "告警输出中" : "未触发");
    setValue("imuSafetyState", imuLabel(imu.safety_state));
    setValue("presenceState", personText);
    setValue("gasState", gasText);
    setValue("imuAngle", imu.valid ? "横滚 " + imu.roll_deg + "° · 俯仰 " + imu.pitch_deg + "°" : "传感器未就绪");

    setStatusDot("wifiDot", "normal");
    setStatusDot("detailWifiDot", "normal");
    setStatusDot("gasDot", gasState);
    setStatusDot("detailGasDot", gasState);
    setStatusDot("presenceDot", presenceState);
    setStatusDot("detailPresenceDot", presenceState);
    setStatusItemState("obstacleStatusItem", obstacleState);
    setStatusItemState("wifiStatusItem", "normal");
    setStatusItemState("safetyStatusItem", safetyState);
    setStatusItemState("gasStatusItem", gasState);
    setStatusItemState("presenceStatusItem", presenceState);
  }

  function applyUnavailable() {
    var waiting = "等待设备连接";
    ["obstacleValue", "safetyValue", "gasValue", "presenceValue", "detailObstacleValue", "detailSafetyValue", "detailGasStatus", "detailPresenceStatus"].forEach(function (id) {
      setText(id, waiting);
    });
    setText("wifiStatus", "未连接");
    setText("detailWifiStatus", "未连接");
    setText("sceneScanLabel", "等待设备数据");
    setText("sceneObstacleLabel", "最近障碍 --");
    setText("sceneSafeLabel", "请检查网络连接");
    setValue("networkDetail", "无法访问 " + API.sensors);
    ["centerDistance", "leftDistance", "rightDistance", "obstacleLevel", "vibrationState", "buzzerState", "imuSafetyState", "presenceState", "gasState", "imuAngle"].forEach(function (id) {
      setValue(id, waiting);
    });
    ["wifiDot", "detailWifiDot"].forEach(function (id) { setStatusDot(id, "error"); });
    ["gasDot", "detailGasDot", "presenceDot", "detailPresenceDot"].forEach(function (id) { setStatusDot(id, "unknown"); });
    ["obstacleStatusItem", "wifiStatusItem", "safetyStatusItem", "gasStatusItem", "presenceStatusItem"].forEach(function (id) {
      setStatusItemState(id, "unknown");
    });
  }

  function loadSensors(showMessage) {
    return requestJson(API.sensors)
      .then(function (data) {
        applySensors(data);
        if (showMessage) showToast("实时数据已刷新", "success");
      })
      .catch(function () {
        applyUnavailable();
        if (showMessage) showToast("无法连接 ESP32，请检查设备 IP 与网络", "error");
      });
  }

  function testAudioConnection() {
    if (!saveDeviceConfig(false)) return;
    loadSensors(true);
  }

  function testCameraConnection() {
    if (!saveDeviceConfig(false)) return;
    requestJson(API.cameraStatus)
      .then(function (data) {
        var state = data.camera === false ? "摄像头未就绪" : "摄像头已响应";
        showToast(state + "：" + API.cameraStatus, data.camera === false ? "error" : "success");
      })
      .catch(function () {
        showToast("无法访问摄像头：" + API.cameraStatus, "error");
      });
  }

  function downloadCommand() {
    showToast("正在请求最新语音指令；若设备尚未录到指令，将不会下载文件", "info");
    window.open(API.command, "_blank", "noopener");
  }

  function statusSlides() {
    if (!statusCarousel) return [];
    return Array.prototype.slice.call(statusCarousel.querySelectorAll(".status-item"));
  }

  function updateStatusPager(index) {
    document.querySelectorAll("[data-status-slide]").forEach(function (dot, dotIndex) {
      dot.classList.toggle("active", dotIndex === index);
    });
  }

  function setStatusSlide(index, smooth) {
    var slides = statusSlides();
    if (!slides.length) return;
    currentStatusIndex = (index + slides.length) % slides.length;
    statusCarousel.scrollTo({ left: slides[currentStatusIndex].offsetLeft, behavior: smooth === false ? "auto" : "smooth" });
    updateStatusPager(currentStatusIndex);
  }

  function startStatusAuto() {
    if (!statusCarousel || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    window.clearInterval(statusAutoTimer);
    statusAutoTimer = window.setInterval(function () {
      setStatusSlide(currentStatusIndex + 1, true);
    }, 3600);
  }

  function bindStatusCarousel() {
    document.querySelectorAll("[data-status-slide]").forEach(function (dot) {
      dot.addEventListener("click", function () {
        window.clearInterval(statusAutoTimer);
        setStatusSlide(Number(dot.getAttribute("data-status-slide")), true);
        startStatusAuto();
      });
    });
    if (!statusCarousel) return;
    statusCarousel.addEventListener("scroll", function () {
      var width = statusCarousel.clientWidth || 1;
      currentStatusIndex = Math.round(statusCarousel.scrollLeft / width);
      updateStatusPager(currentStatusIndex);
    });
  }

  function openStatusPanel() {
    if (!statusPanel || !statusPanelToggle) return;
    statusPanel.hidden = false;
    statusPanelToggle.setAttribute("aria-expanded", "true");
    if (statusPanelClose) statusPanelClose.focus();
  }

  function closeStatusPanel() {
    if (!statusPanel || !statusPanelToggle) return;
    statusPanel.hidden = true;
    statusPanelToggle.setAttribute("aria-expanded", "false");
    statusPanelToggle.focus();
  }

  function bindStatusPanel() {
    if (statusPanelToggle) statusPanelToggle.addEventListener("click", openStatusPanel);
    if (statusPanelClose) statusPanelClose.addEventListener("click", closeStatusPanel);
    if (statusPanel) {
      statusPanel.addEventListener("click", function (event) {
        if (event.target && event.target.hasAttribute("data-close-status-panel")) closeStatusPanel();
      });
    }
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && statusPanel && !statusPanel.hidden) closeStatusPanel();
    });
  }

  function init() {
    applyDeviceConfig(readDeviceConfig());
    applyTheme(preferredTheme());
    if (themeToggle) themeToggle.addEventListener("click", toggleTheme);
    byId("refreshStatusBtn").addEventListener("click", function () { loadSensors(true); });
    byId("refreshNowBtn").addEventListener("click", function () { loadSensors(true); });
    byId("downloadCommandBtn").addEventListener("click", downloadCommand);
    byId("saveDeviceConfigBtn").addEventListener("click", function () { saveDeviceConfig(true); });
    byId("testAudioConnectionBtn").addEventListener("click", testAudioConnection);
    byId("testCameraConnectionBtn").addEventListener("click", testCameraConnection);
    bindStatusCarousel();
    bindStatusPanel();
    applyUnavailable();
    setStatusSlide(0, false);
    startStatusAuto();
    loadSensors(false);
    sensorPollTimer = window.setInterval(function () { loadSensors(false); }, 5000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
}());
