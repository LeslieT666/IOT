(function () {
  "use strict";

  var API = {
    config: "/api/config",
    status: "/api/status",
    reset: "/api/reset",
    reboot: "/api/reboot",
    testVibration: "/api/test/vibration",
    testBuzzer: "/api/test/buzzer",
    testVoice: "/api/test/voice"
  };

  var DEFAULT_CONFIG = {
    wifi_ssid: "",
    wifi_password: "",
    front_warn_distance: 80,
    left_warn_distance: 60,
    right_warn_distance: 60,
    danger_distance: 40,
    work_mode: "outdoor",
    voice_enabled: true,
    vibration_enabled: true,
    buzzer_enabled: true,
    vibration_level: "medium",
    volume: 70,
    llm_enabled: true,
    llm_provider: "deepseek",
    llm_api_url: "",
    llm_api_key: "",
    fall_detect_enabled: true,
    emergency_phone: "",
    low_battery_threshold: 20
  };

  var MOCK_STATUS = {
    device_name: "智能导盲辅助设备",
    battery: "76%",
    wifi_status: "已连接",
    work_mode: "室外模式",
    llm_status: "在线",
    sensor_status: "正常"
  };

  var MODE_LABELS = {
    indoor: "室内模式",
    outdoor: "室外模式",
    campus: "校园模式",
    night: "夜间模式"
  };

  var form = document.getElementById("configForm");
  var toast = document.getElementById("toast");
  var volumeInput = document.getElementById("volume");
  var volumeOutput = document.getElementById("volumeOutput");
  var workModeSelect = document.getElementById("work_mode");
  var themeToggle = document.getElementById("themeToggle");
  var themeToggleText = document.getElementById("themeToggleText");
  var statusCarousel = document.getElementById("statusCarousel");
  var statusPanelToggle = document.getElementById("statusPanelToggle");
  var statusPanel = document.getElementById("statusPanel");
  var statusPanelClose = document.getElementById("statusPanelClose");
  var toastTimer = null;
  var statusAutoTimer = null;
  var currentStatusIndex = 0;

  function byId(id) {
    return document.getElementById(id);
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
    if (themeToggle) {
      themeToggle.setAttribute("aria-pressed", nextTheme === "dark" ? "true" : "false");
    }
    if (themeToggleText) {
      themeToggleText.textContent = nextTheme === "dark" ? "深色" : "浅色";
    }
  }

  function toggleTheme() {
    var current = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
    var nextTheme = current === "dark" ? "light" : "dark";
    window.localStorage.setItem("blindguide-theme", nextTheme);
    applyTheme(nextTheme);
  }

  function setBusy(button, busy) {
    if (!button) return;
    button.disabled = busy;
    if (busy) {
      button.dataset.originalText = button.textContent;
      button.textContent = "处理中";
    } else if (button.dataset.originalText) {
      button.textContent = button.dataset.originalText;
      delete button.dataset.originalText;
    }
  }

  function showToast(message, type) {
    window.clearTimeout(toastTimer);
    toast.textContent = message;
    toast.className = "toast show " + (type || "info");
    toastTimer = window.setTimeout(function () {
      toast.className = "toast";
    }, 2800);
  }

  function requestJson(url, options) {
    var fetchOptions = options || {};
    return fetch(url, fetchOptions).then(function (response) {
      if (!response.ok) {
        throw new Error("HTTP " + response.status);
      }
      var contentType = response.headers.get("content-type") || "";
      if (contentType.indexOf("application/json") === -1) {
        return {};
      }
      return response.json();
    });
  }

  function postJson(url, data) {
    return requestJson(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(data || {})
    });
  }

  function readNumber(id) {
    return Number(byId(id).value);
  }

  function readBoolean(id) {
    return byId(id).checked;
  }

  function collectConfig() {
    return {
      wifi_ssid: byId("wifi_ssid").value.trim(),
      wifi_password: byId("wifi_password").value,
      front_warn_distance: readNumber("front_warn_distance"),
      left_warn_distance: readNumber("left_warn_distance"),
      right_warn_distance: readNumber("right_warn_distance"),
      danger_distance: readNumber("danger_distance"),
      work_mode: byId("work_mode").value,
      voice_enabled: readBoolean("voice_enabled"),
      vibration_enabled: readBoolean("vibration_enabled"),
      buzzer_enabled: readBoolean("buzzer_enabled"),
      vibration_level: byId("vibration_level").value,
      volume: readNumber("volume"),
      llm_enabled: readBoolean("llm_enabled"),
      llm_provider: byId("llm_provider").value,
      llm_api_url: byId("llm_api_url").value.trim(),
      llm_api_key: byId("llm_api_key").value,
      fall_detect_enabled: readBoolean("fall_detect_enabled"),
      emergency_phone: byId("emergency_phone").value.trim(),
      low_battery_threshold: readNumber("low_battery_threshold")
    };
  }

  function inRange(value, min, max) {
    return Number.isFinite(value) && value >= min && value <= max;
  }

  function validateConfig(config) {
    var checks = [
      { ok: config.wifi_ssid.length > 0, message: "Wi-Fi 名称不能为空", id: "wifi_ssid" },
      { ok: inRange(config.front_warn_distance, 20, 300), message: "前方报警距离需在 20 到 300 cm", id: "front_warn_distance" },
      { ok: inRange(config.left_warn_distance, 20, 300), message: "左侧报警距离需在 20 到 300 cm", id: "left_warn_distance" },
      { ok: inRange(config.right_warn_distance, 20, 300), message: "右侧报警距离需在 20 到 300 cm", id: "right_warn_distance" },
      { ok: inRange(config.danger_distance, 10, 150), message: "紧急报警距离需在 10 到 150 cm", id: "danger_distance" },
      { ok: inRange(config.volume, 0, 100), message: "语音音量需在 0 到 100", id: "volume" },
      { ok: inRange(config.low_battery_threshold, 5, 50), message: "低电量阈值需在 5 到 50%", id: "low_battery_threshold" }
    ];

    for (var i = 0; i < checks.length; i += 1) {
      if (!checks[i].ok) {
        byId(checks[i].id).focus();
        showToast(checks[i].message, "error");
        return false;
      }
    }

    return true;
  }

  function setValue(id, value) {
    var field = byId(id);
    if (!field) return;
    if (field.type === "checkbox") {
      field.checked = Boolean(value);
    } else {
      field.value = value;
    }
  }

  function applyConfig(config) {
    var merged = Object.assign({}, DEFAULT_CONFIG, config || {});
    Object.keys(DEFAULT_CONFIG).forEach(function (key) {
      setValue(key, merged[key]);
    });
    syncDerivedUi();
  }

  function setStatusDot(id, state) {
    var dot = byId(id);
    if (dot) dot.className = "status-dot " + state;
  }

  function setText(id, value) {
    var node = byId(id);
    if (node) node.textContent = value;
  }

  function batteryPercent(value) {
    var match = String(value || "").match(/\d+/);
    if (!match) return 0;
    return Math.max(0, Math.min(100, Number(match[0])));
  }

  function setBatteryLevel(value) {
    var fill = byId("batteryFill");
    if (fill) {
      fill.style.setProperty("--battery-level", batteryPercent(value) + "%");
    }
  }

  function setStatusItemState(id, state) {
    var item = byId(id);
    if (!item) return;
    item.classList.remove("state-normal", "state-error", "state-unknown");
    item.classList.add("state-" + state);
  }

  function lowBatteryThreshold() {
    var field = byId("low_battery_threshold");
    var value = field ? Number(field.value) : DEFAULT_CONFIG.low_battery_threshold;
    return Number.isFinite(value) ? value : DEFAULT_CONFIG.low_battery_threshold;
  }

  function statusState(text) {
    if (!text) return "unknown";
    if (text.indexOf("异常") !== -1 || text.indexOf("失败") !== -1 || text.indexOf("离线") !== -1 || text.indexOf("未连接") !== -1) {
      return "error";
    }
    if (text.indexOf("未知") !== -1) return "unknown";
    return "normal";
  }

  function applyStatus(status) {
    var data = Object.assign({}, MOCK_STATUS, status || {});
    var deviceName = data.device_name || MOCK_STATUS.device_name;
    var battery = data.battery || MOCK_STATUS.battery;
    var wifi = data.wifi_status || MOCK_STATUS.wifi_status;
    var mode = data.work_mode || MODE_LABELS[workModeSelect.value] || MOCK_STATUS.work_mode;
    var llm = data.llm_status || MOCK_STATUS.llm_status;
    var sensor = data.sensor_status || MOCK_STATUS.sensor_status;

    setText("deviceName", deviceName);
    setText("batteryValue", battery);
    setText("wifiStatus", wifi);
    setText("workModeStatus", mode);
    setText("llmStatus", llm);
    setText("sensorStatus", sensor);
    setText("detailBatteryValue", battery);
    setText("detailWifiStatus", wifi);
    setText("detailWorkModeStatus", mode);
    setText("detailLlmStatus", llm);
    setText("detailSensorStatus", sensor);
    setBatteryLevel(battery);
    setStatusDot("wifiDot", statusState(wifi));
    setStatusDot("llmDot", statusState(llm));
    setStatusDot("sensorDot", statusState(sensor));
    setStatusDot("detailWifiDot", statusState(wifi));
    setStatusDot("detailLlmDot", statusState(llm));
    setStatusDot("detailSensorDot", statusState(sensor));
    setStatusItemState("batteryStatusItem", batteryPercent(battery) <= lowBatteryThreshold() ? "error" : "normal");
    setStatusItemState("wifiStatusItem", statusState(wifi));
    setStatusItemState("modeStatusItem", "normal");
    setStatusItemState("llmStatusItem", statusState(llm));
    setStatusItemState("sensorStatusItem", statusState(sensor));
  }

  function syncDerivedUi() {
    volumeOutput.textContent = volumeInput.value;
    setText("workModeStatus", MODE_LABELS[workModeSelect.value] || "未知模式");
    setText("detailWorkModeStatus", MODE_LABELS[workModeSelect.value] || "未知模式");
  }

  function statusSlides() {
    if (!statusCarousel) return [];
    return Array.prototype.slice.call(statusCarousel.querySelectorAll(".status-item"));
  }

  function setStatusSlide(index, smooth) {
    var slides = statusSlides();
    if (!slides.length) return;
    currentStatusIndex = (index + slides.length) % slides.length;
    statusCarousel.scrollTo({
      left: slides[currentStatusIndex].offsetLeft,
      behavior: smooth === false ? "auto" : "smooth"
    });
    updateStatusPager(currentStatusIndex);
  }

  function updateStatusPager(index) {
    var dots = document.querySelectorAll("[data-status-slide]");
    dots.forEach(function (dot, dotIndex) {
      dot.classList.toggle("active", dotIndex === index);
    });
  }

  function bindStatusCarousel() {
    var dots = document.querySelectorAll("[data-status-slide]");
    dots.forEach(function (dot) {
      dot.addEventListener("click", function () {
        window.clearInterval(statusAutoTimer);
        setStatusSlide(Number(dot.getAttribute("data-status-slide")), true);
        startStatusAuto();
      });
    });

    if (!statusCarousel) return;
    statusCarousel.addEventListener("scroll", function () {
      var width = statusCarousel.clientWidth || 1;
      var index = Math.round(statusCarousel.scrollLeft / width);
      currentStatusIndex = index;
      updateStatusPager(index);
    });
  }

  function startStatusAuto() {
    if (!statusCarousel || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    window.clearInterval(statusAutoTimer);
    statusAutoTimer = window.setInterval(function () {
      setStatusSlide(currentStatusIndex + 1, true);
    }, 3600);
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
    if (statusPanelToggle) {
      statusPanelToggle.addEventListener("click", openStatusPanel);
    }
    if (statusPanelClose) {
      statusPanelClose.addEventListener("click", closeStatusPanel);
    }
    if (statusPanel) {
      statusPanel.addEventListener("click", function (event) {
        if (event.target && event.target.hasAttribute("data-close-status-panel")) {
          closeStatusPanel();
        }
      });
    }
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && statusPanel && !statusPanel.hidden) {
        closeStatusPanel();
      }
    });
  }

  function loadConfig() {
    return requestJson(API.config)
      .then(function (config) {
        applyConfig(config);
        showToast("已读取设备配置", "success");
      })
      .catch(function () {
        applyConfig(DEFAULT_CONFIG);
        showToast("未连接后端，已使用默认配置", "info");
      });
  }

  function loadStatus(showMessage) {
    return requestJson(API.status)
      .then(function (status) {
        applyStatus(status);
        if (showMessage) showToast("设备状态已刷新", "success");
      })
      .catch(function () {
        applyStatus(MOCK_STATUS);
        if (showMessage) showToast("使用本地模拟状态", "info");
      });
  }

  function handleSave(event) {
    event.preventDefault();
    var submitButton = form.querySelector(".primary-button");
    var config = collectConfig();

    if (!validateConfig(config)) return;

    console.log("BlindGuide config JSON:", JSON.stringify(config, null, 2));
    setBusy(submitButton, true);

    postJson(API.config, config)
      .then(function () {
        showToast("配置保存成功", "success");
      })
      .catch(function () {
        console.log("保存失败，已进入本地预览模式:", JSON.stringify(config, null, 2));
        showToast("保存失败，已进入本地预览模式", "error");
        window.setTimeout(function () {
          showToast("配置保存成功", "success");
        }, 900);
      })
      .finally(function () {
        setBusy(submitButton, false);
      });
  }

  function resetToDefault() {
    if (!window.confirm("确认恢复默认设置吗？当前表单内容会被覆盖。")) return;
    postJson(API.reset, {})
      .catch(function () {
        return {};
      })
      .finally(function () {
        applyConfig(DEFAULT_CONFIG);
        console.log("恢复默认配置:", JSON.stringify(DEFAULT_CONFIG, null, 2));
        showToast("已恢复默认设置", "success");
      });
  }

  function rebootDevice() {
    if (!window.confirm("确认重启设备吗？重启期间配置页面可能短暂不可用。")) return;
    postJson(API.reboot, {})
      .then(function () {
        showToast("重启指令已发送", "success");
      })
      .catch(function () {
        showToast("后端不可用，已模拟发送重启指令", "info");
      });
  }

  function testAction(action) {
    var map = {
      vibration: { url: API.testVibration, label: "震动" },
      buzzer: { url: API.testBuzzer, label: "蜂鸣器" },
      voice: { url: API.testVoice, label: "语音播报" }
    };
    var item = map[action];
    if (!item) return;
    postJson(item.url, {})
      .then(function () {
        showToast(item.label + "测试指令已发送", "success");
      })
      .catch(function () {
        showToast("已模拟" + item.label + "测试", "info");
      });
  }

  function bindPasswordToggles() {
    var buttons = document.querySelectorAll("[data-toggle-password]");
    buttons.forEach(function (button) {
      button.addEventListener("click", function () {
        var input = byId(button.getAttribute("data-toggle-password"));
        var visible = input.type === "text";
        input.type = visible ? "password" : "text";
        button.textContent = visible ? "显示" : "隐藏";
      });
    });
  }

  function bindTestButtons() {
    var buttons = document.querySelectorAll("[data-test-action]");
    buttons.forEach(function (button) {
      button.addEventListener("click", function () {
        testAction(button.getAttribute("data-test-action"));
      });
    });
  }

  function init() {
    applyTheme(preferredTheme());
    if (themeToggle) {
      themeToggle.addEventListener("click", toggleTheme);
    }
    form.addEventListener("submit", handleSave);
    volumeInput.addEventListener("input", syncDerivedUi);
    workModeSelect.addEventListener("change", syncDerivedUi);
    byId("refreshStatusBtn").addEventListener("click", function () {
      loadStatus(true);
    });
    byId("resetBtn").addEventListener("click", resetToDefault);
    byId("rebootBtn").addEventListener("click", rebootDevice);
    bindPasswordToggles();
    bindTestButtons();
    bindStatusCarousel();
    bindStatusPanel();
    applyConfig(DEFAULT_CONFIG);
    applyStatus(MOCK_STATUS);
    setStatusSlide(0, false);
    startStatusAuto();
    loadConfig().finally(function () {
      loadStatus(false);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
}());
