# 技术与数据架构

## 总体边界

系统由一个 React/TypeScript/Vite 前端、一个 Blender 源场景和一组可复查的 JSON/TypeScript 数据合同组成。核心场景是有限边界的虚构园区，不引入全球 GIS 引擎作为产品前提；Google Earth 研究只能作为隔离的研究/参考输入，不能直接成为发布资产。

技术选型为 React + TypeScript + Vite + React Three Fiber + Three.js，图表使用 ECharts，运行时合同使用 Zod，图标使用本地打包的 Lucide React。精确版本以 `Web/package-lock.json` 为准；文档不再复制一份会漂移的版本表。

## 模块边界

```text
Web/
  src/
    app/     启动流程、路由态、错误边界
    data/    schema、fixture 读取、几何和坐标适配器
    scene/   唯一持久化 Canvas、加载器、相机和图层系统
    styles/  token、reset、响应式和可访问性
  scripts/   生成和验证入口
  public/    运行时数据和本地第三方解码器
Blender/
  campus_master.blend       当前场景源
  references/               需要人工 review 的稳定视觉参考
  scripts/                  可复现布局/资产脚本
```

业务模块不能直接遍历 Three.js 场景；选择、聚焦、图层和高亮通过 `scene` 系统与应用状态发布。Three.js Object3D、材质和纹理对象不能放进 Zustand 并触发 React 序列化。

### 前端逻辑所有权

以下是实现边界，不要求提前创建空目录：

- app/shell 负责启动、业务导航、全局布局、错误边界和持续存在的 Canvas 容器；
- 七个业务 feature 各自拥有面板、查询和业务派生，不跨 feature 直接引用内部实现；
- shared components 只封装无业务所有权的控件、图表生命周期和可访问性行为；
- simulation 只负责固定种子、时间轴和场景事件，不直接操作 DOM 或 Three.js 对象；
- serializable stores 分离 app、scene、selection 和 simulation 状态，图表 hover 等局部交互留在组件内；
- scene systems 接收 twinId、选择、聚焦、图层和时间状态，不反向依赖业务 feature。

运行数据按 `本地 fixture -> Zod/DataRepository -> simulation -> serializable state -> UI/ECharts + scene systems` 流动。未来 REST/WebSocket 只能替换 DataRepository adapter，不能改变 feature、simulation 和 scene 的依赖方向；本项目不实现远程 adapter。

## P2 数据合同

当前运行时数据位于 `Web/public/data/`，包含 `campus.json`、`buildings.json`、`devices.json`、`routes.json`、`camera-presets.json`、`scenario.json`、`vehicles.json`、`alarms.json` 和 `energy.json`。它们是浏览器运行时和测试直接读取的产品合同，不按普通日志或临时生成物处理。

`Web/src/data/schemas.ts` 是 JSON shape 和字段语义的 Zod SSOT；`geometry.ts`、`fixtures.integrity.test.ts` 和 `Web/scripts/validate-p2-fixtures.mts` 负责引用、空间和负例校验。`generate-p2-content.mjs` 只生成明确标记为派生的四份内容，生成前后的确定性由测试证明，不能让手写输入和派生输出各自成为另一份真源。

P2 必须冻结：园区 bounds、五个 zone、11 个建筑 twinId、site features、道路宽度和拓扑、四个出入口、镜头 preset、设备/车辆/告警/能源/场景引用关系，以及布局图的真实构图。路线必须用完整线段与道路宽度做几何安全检查；镜头必须对目标体积做真实视锥覆盖；仅有 schema 通过或采样点通过不等于空间合同成立。

## 坐标与导出

fixture 唯一使用园区局部 Z-up 坐标 `[x, northY, upZ]`，原点为西南角，单位为米。唯一适配器是 `Web/src/data/coordinates.ts` 的 `campusZUp_to_threeYUp_v1`：

```text
campus [x, y, z] -> Three (x, z, -y)
Three  (x, y, z) -> campus [x, -z, y]
```

Blender/glTF 导出必须显式使用 `export_yup=True`；fixture 不得静默改写为 Y-up。坐标锚点测试和布局渲染都必须引用同一适配器与数据合同。

## 生成与运行产物

- `Web/public/data` 是可 review 的运行输入；生成器只在显式命令中运行。
- `Blender/references/campus_layout.png` 是当前 P2 视觉合同，虽然可生成，但需要人工检查，因此保留。
- `Web/public/models` 只由显式 publish 命令生成并保持 ignored；Blender 导出、渲染和浏览器截图默认写入外部 run store。
- 原始命令输出、JSONL、报告和视频写入仓库同级的 `<repo>.local/runs`，或由 `THREEDSMART_RUN_ROOT` 指定的外部目录；脚本不得在产品树内创建 evidence 历史库。
- 资产源文件只有在来源、许可证、身份和用途登记到 `ASSET_MANIFEST.csv` 后才可进入活跃树。

## 离线边界

生产演示只访问本地静态资源；模型、纹理、字体、图标和解码器不能从 CDN 或第三方域名加载。`Web/public/decoders` 与锁定的 Three 包逐字节一致，许可证和来源保存在同一目录；升级依赖版本时必须重新核对文件身份与许可。
