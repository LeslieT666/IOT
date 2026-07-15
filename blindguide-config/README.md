# BlindGuide 远程联调工具

这个目录包含两个独立部分：可在浏览器中打开的配置网页，以及一个不依赖 ESP32 硬件的本地模拟设备。模拟接口覆盖目前固件的音频板和摄像头 HTTP 服务，便于在硬件不在身边时完成网页、告警和接口联调。

## 本地开发与演示

需要 Node.js 18 或更新版本，不需要执行 `npm install`。

```powershell
cd blindguide-config
npm run mock
```

浏览器打开 `http://127.0.0.1:8787/`。首次打开后，在“设备连接”区域填写并保存：

- 音频板地址：`http://127.0.0.1:8787`
- 摄像头地址：`http://127.0.0.1:8787/camera`

地址会保存到浏览器本地存储；实际设备联网后，只需替换成武汉团队提供的地址，无需修改网页代码。页面中的“测试音频板”和“测试摄像头”按钮会分别验证 `/sensors` 与 `/status`。

## 模拟接口

| 模块 | 接口 | 用途 |
| --- | --- | --- |
| 音频板 | `GET /sensors` | 返回三路超声波、IMU、人体存在、MQ-2 与告警状态 |
| 音频板 | `GET /command` | 返回一个可下载的模拟 WAV 指令 |
| 音频板 | `POST /play` | 接收 WAV 数据，返回接收字节数 |
| 摄像头 | `GET /camera/status` | 返回摄像头状态 |
| 摄像头 | `GET /camera/capture` | 返回模拟 JPEG 图片 |
| 摄像头 | `GET /camera/stream` | 返回单帧 MJPEG 响应 |

默认是正常场景。通过下面的请求切换到告警场景，网页会显示近距离障碍、蜂鸣器/振动输出与高气体风险：

```powershell
Invoke-WebRequest -Method Post http://127.0.0.1:8787/mock/scenario/alert
```

恢复正常场景：

```powershell
Invoke-WebRequest -Method Post http://127.0.0.1:8787/mock/scenario/normal
```

## 自动验证

```powershell
cd blindguide-config
npm test
```

测试会验证传感器数据结构与 CORS、正常/告警场景切换、摄像头状态和拍照、WAV 指令下载，以及播放接口的成功与失败行为。

## 武汉现场验收清单

硬件团队每次更新固件后，请提供以下可复验材料：

1. 上电后的串口完整日志，包含 Wi-Fi IP 与 `System ready`。
2. 音频板 `GET /sensors` 的原始 JSON。
3. 录音后 `GET /command` 的 WAV 文件，以及 `POST /play` 的播放结果。
4. 摄像头 `GET /status`、`GET /capture` 和 `GET /stream` 的访问截图或录屏。
5. 三路超声波、IMU、MQ-2、OLED、LD2410C 各自的实物测试视频。

目前日志中 OLED 初始化失败、LD2410C 无有效 UART 数据；它们在现场修复并按清单验证前，不应标记为整机可用。
