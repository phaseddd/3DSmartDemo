# Horizon Smart Industry Campus

Horizon Smart Industry Campus 是一个虚构综合产业园的本地离线数字孪生学习项目。它用 Blender 制作空间源文件，用 React/TypeScript/Three.js 展示一座可交互园区，并用确定性模拟数据演示运营、安防、能源、设备、交通、环境和应急场景。

本文件是稳定入口，不记录当前阶段、审查轮次或运行日志。当前状态、唯一下一步和 Gate 结论从 [`Plan/README.md`](Plan/README.md) 开始；职责边界见 [`Plan/WORKFLOW.md`](Plan/WORKFLOW.md)。

## 运行

```powershell
Set-Location Web
npm ci
npm run dev
```

运行时使用本地静态资源。形成 production build 后，离线验收要求浏览器只访问本机资源，不依赖第三方地图、字体、模型、解码器或业务后端。

## 目录

| 路径 | 职责 |
| --- | --- |
| `Web/` | 前端源码、P2 数据合同、生成器、测试和本地运行资源 |
| `Blender/` | Blender 场景源、布局参考图和可复现制作脚本 |
| `Plan/` | 产品、架构、路线图、工作流、决策和当前审查 |
| `.grok/` | Grok 的薄执行适配器；不复制产品规格 |

`Web/node_modules`、导出模型、渲染图和运行报告都是本地可再生内容，由 `.gitignore` 或工作区外 run store 管理，不属于产品源树。

资产来源、许可证和是否允许公开由 [`Plan/ASSET_MANIFEST.csv`](Plan/ASSET_MANIFEST.csv) 登记。公开可见不等于自动授予第三方资产的再分发权；首次公开仓库前必须完成来源和许可证审计。
