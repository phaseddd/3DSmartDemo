# 当前独立审查

```yaml
review_status: FAIL_PRODUCT
review_target_commit: b0bdebe3b1d870c225b0d7c0ec0a734666ac3114
reviewer: grok
scope: complete P2 product and design review on the new Git baseline
user_gate: NOT_READY
```

本文件只记录当前一次审查的结果，不保存原始命令输出、事件 JSONL、重复截图或按日期增长的证据目录。历史 P0/P1/P2 run 已进入工作区外 pre-Git 归档。

## 当前结论

独立 Grok reviewer 已对不可变目标 `b0bdebe3b1d870c225b0d7c0ec0a734666ac3114` 完成整个 P2 审查，终态为 `FAIL_PRODUCT`。启动和结束时均确认：

- `HEAD` 精确等于审查目标；
- bootstrap baseline `e9e7a402a955f57c3ae321d7e30ba73b538ac468` 是目标祖先；
- detached worktree 没有 tracked 改动；
- reviewer 没有写入项目，也没有使用 Playwright。

数据合同、完整路线几何、相机视锥与构图、布局图、生成器、validator、测试和 build 均形成了当前证据；但是运行中的唯一 Web 产品面仍停留在失败的 P1 compatibility spike，因此 `GATE-P2` 不能交给用户验收。

## P2-F-001 - Critical

**缺失的 P1 GLB 被 Vite 回退为 HTML，导致 Canvas 必然进入错误遮罩。**

证据：

- `Web/src/scene/loaders/decoderPaths.ts:26` 把模型 URL 固定为 `/models/p1/test_building.glb`；`Web/src/scene/CampusCanvas.tsx:397` 直接使用它。
- `Web/public/models` 不存在，且 `.gitignore:10` 排除了 `Web/public/models/`。
- Chrome DevTools 在 desktop 和 `390x844` mobile viewport 均看到 `Model load failed`；Retry 会再次请求同一路径并保持相同错误。
- Network 中 `GET /models/p1/test_building.glb` 返回 `304`，但响应体是包含 `<!doctype html>`、Vite client 和 `src/main.tsx` 的 `index.html`，不是 GLB。
- Console 记录 `[CampusCanvas] GLB load failed` 和 `Unexpected token '<'`。

违反的合同：运行中的产品面必须取得真实的本地模型资源，或停止声明一个可工作的 Canvas；SPA HTML fallback 不能冒充 GLB。

必须达到的结果：配置的模型 URL 返回可由 `GLTFLoader` 解析的真实本地 GLB，或产品不再硬加载不存在的路径；Canvas 能进入 ready，Retry 不再命中 HTML fallback。任何进入活跃树的正式模型仍须完成来源、许可和资产身份登记。

受影响路径：

- `Web/src/scene/loaders/decoderPaths.ts`
- `Web/src/scene/CampusCanvas.tsx`
- `Web/public/models/`
- `.gitignore`

## P2-F-002 - High

**运行中的唯一界面仍呈现 `GATE-P1 / P1 compatibility spike`，没有成为当前 P2 产品面。**

证据：

- `Web/src/App.tsx:5-24` 仍把自身定义为 `GATE-P1 spike shell`，显示 `P1 compatibility spike` 和 `GATE-P1`。
- Chrome DevTools 在 desktop 和 mobile 均复现相同文案；页面主体只剩 P1 模型失败遮罩。
- 当前运行链没有把 `Web/public/data/*.json` 接入 App/scene；P2 fixtures 只被测试、validator 和布局生成器消费。
- `Plan/README.md` 的活跃状态是 `P2 / GATE-P2`，与唯一浏览器产品面公开宣称的阶段不一致。

违反的合同：当前 Gate 的实际产品面不能把一个失败的 P1 spike 当作 P2 验收入口；P2 数据、布局和相机合同不能只存在于离线验证链而与当前演示面完全脱节。

必须达到的结果：运行界面不再把失败的 P1 spike 冒充当前产品；至少移除致命模型错误和错误的 Gate 身份，并让当前验收入口与 P2 数据、布局、相机合同的实际阶段一致。若 P2 被明确设计为非运行时 Gate，也必须在产品与 Gate 合同中形成一致、无误导的验收入口，而不能继续暴露当前失败页面。

受影响路径：

- `Web/src/App.tsx`
- `Web/src/scene/CampusCanvas.tsx`
- `Web/src/scene/loaders/decoderPaths.ts`

## 已通过的审查范围

- Vitest：`9 files / 165 tests passed`；typecheck、lint、production build 均通过。
- P2 validator：`68 passed / 0 failed`。
- 路线检查覆盖完整 polyline segment、真实半路宽、建筑与 hard-site clearance、转角、自交、消防闭环和疏散/消防共享走廊，不再依赖旧的稀疏点采样。
- 相机检查覆盖真实 `16:9` 视锥、目标 AABB `8/8` 角点、NDC margin 和最小画面占比，而不只是 preset ID 或 near/far。
- 坐标适配器、锚点、generator 确定性和 11 栋建筑/5 个分区的身份合同通过。
- `Blender/references/campus_layout.png` 已被独立视觉检查：分区、建筑、宽度成比例的路线、应急虚线、门、场地设施、图例、指北针和比例尺可读；中心标签密度偏高但未构成 P2 blocker。
- 当前公开边界与 decoder 许可没有产生新的 P2 finding。

## 停止条件

当前没有活跃 convergence Goal，因此 closeout 后停止，不自动修改产品。只有用户明确启动 P2 convergence Goal 或授权单次整改，implementer 才处理上述 findings；整改产生新的 candidate commit 后，必须由不同执行路径重新覆盖整个 P2，而不是只回归这两条 finding。

## 审查写入规则

审查者只读检查 `review_target_commit`。协调者在审查结束后通过后续独立 control commit 更新本文件和 `Plan/README.md`，这两个 closeout 写入不会递归触发对自身的审查；若控制面确有错误，另开 `CONTROL_FIX_REQUIRED` 状态。
