# 持久决策

这里只保留跨模块、回退代价高且仍然有效的选择及其理由。字段级合同以 `Web/src/data/schemas.ts`、fixtures 和测试为准；历史运行事实由 Git 和外部归档承担。

## DEC-001 控制方式变更（superseded）

原决策把个人学习用途误解为永久禁止 Git，并用 append-only 日志、全树 SHA baseline 和无限 evidence 目录替代版本控制。该决策已被用户在 2026-07-31 明确撤销。清理完成后使用 Git 记录历史，并在公开前完成安全、许可证和个人信息审计；旧无 Git 代偿文件只作 pre-Git 历史。

## DEC-002 Google Earth 研究边界

GE-E/F/H/I/J/K/L 的已复核结论可以支撑路线选择和参考坐标；GE-A/B/C/D 保持开放研究。Google Earth 原始输入、截图、账号页面和第三方工具不是正式资产，不进入 `Web/public` 或公开仓库。任何未来资产都必须重新通过格式、坐标、模型、离线和来源 Gate。

## DEC-003 Blender 版本偏差

规划基线是 Blender 4.5.12 LTS；P0 空工程和 smoke 曾使用本机 5.2.0 LTS 作为临时替代。该替代不是永久产品结论，涉及 Blender API 或导出的 Gate 必须重新确认实际版本。

## DEC-004 P2 身份与空间变更必须迁移

园区身份、坐标和拓扑一旦成为 P2 合同，就不能靠原地改名或静默换坐标破坏下游引用；任何变更都必须作为显式 migration 并重新做完整 P2 审查。产品基线与意图归 `PRODUCT.md`，机器可执行字段与数值以 fixtures 和 schema 为准，技术解释归 `ARCHITECTURE.md`。

## DEC-005 连续几何证据

道路、建筑、分区和场地的空间正确性必须按完整几何与真实宽度证明，不能用稀疏采样点、文件存在或 schema 绿灯代替。具体算法和阈值归 `geometry.ts`、validator 与测试所有。

## DEC-006 相机覆盖与构图

建筑和园区目标必须通过真实 16:9 视锥覆盖检查，目标角点不能只“擦边入镜”。具体阈值和算法由 `geometry.ts`、validator 和当前 P2 review 共同证明；不能只检查 preset ID、near/far 或截图文件存在。

## DEC-007 唯一坐标适配器

fixture 到 Three/glTF 只允许一个显式、可逆且有锚点测试的转换入口，避免 Blender、Web 和数据各自形成一套坐标解释。当前变换公式与入口只在 `ARCHITECTURE.md` 和 `Web/src/data/coordinates.ts` 维护。
