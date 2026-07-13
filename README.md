# BlindGuide Control

智能导盲辅助设备的浏览器端配置中心。页面用于连接设备热点后的本地配置、状态查看、提醒方式测试和设备重启操作。

## 功能

- 设备状态轮播：电池、Wi-Fi、工作模式、大模型和避障传感器。
- 网络、导盲距离、提醒方式、大模型和安全策略配置。
- 震动、蜂鸣器、语音提示的单项测试。
- 深浅色主题与减少动态效果支持。
- 当后端接口不可用时，自动使用本地默认配置和模拟状态，便于界面预览。

## 快速开始

这是一个无构建步骤的原生 HTML、CSS、JavaScript 项目。

1. 克隆仓库。
2. 使用任意静态文件服务器打开 `blindguide-config/index.html`。
3. 将设备接口部署在同一域名下，或按实际环境调整 `blindguide-config/app.js` 中的 `API` 地址。

例如，使用 Python 启动本地静态服务器：

```bash
cd blindguide-config
python -m http.server 8000
```

随后访问 `http://localhost:8000`。

## 项目结构

```text
blindguide-config/
├── index.html                    # 配置中心页面结构
├── style.css                     # 响应式界面与动效
├── app.js                        # 表单、状态和接口调用逻辑
└── assets/person-white-cane.svg  # 顶部导盲场景人物资源
```

## 接口约定

前端默认请求以下同源接口：

| 方法 | 地址 | 说明 |
| --- | --- | --- |
| GET / PUT | `/api/config` | 读取或保存设备配置 |
| GET | `/api/status` | 读取设备状态 |
| POST | `/api/reset` | 恢复默认配置 |
| POST | `/api/reboot` | 重启设备 |
| POST | `/api/test/vibration` | 测试震动 |
| POST | `/api/test/buzzer` | 测试蜂鸣器 |
| POST | `/api/test/voice` | 测试语音播报 |

`/api/config` 的主要字段包括 Wi-Fi、各方向预警距离、工作模式、提醒开关、大模型服务参数、跌倒检测和低电量阈值。具体字段定义可参考 [app.js](blindguide-config/app.js)。

## 注意事项

- 请通过 HTTPS 或受信任的本地网络访问真实设备。
- 不要将实际 Wi-Fi 密码、API Key 或个人联系电话提交到仓库。
- 生产环境应由后端负责鉴权、参数校验和敏感信息存储。
