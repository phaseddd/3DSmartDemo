# 执行与独立审查工作流

本文件是 Codex 和 Grok 共用的流程真源。它描述谁可以做什么、审查覆盖什么、何时停止；不复制产品规格、历史日志或运行输出。

## 角色

- `implementer`：在一个明确的 Git 工作分支或提交上实现用户授权的工作包。
- `reviewer`：从独立执行路径只读检查精确的 `review_target_commit`，不能修改产品、状态或审查结论。
- `coordinator`：负责选择执行路径、整理结果和写入 closeout 状态。
- `user`：最终 Gate owner，在 IDE 中 review diff、布局图和当前 `REVIEW.md`，只有用户 `PASS` 才能翻 Gate。

同一轮必须满足 `implementer != reviewer`。Codex 和 Grok 可以在不同轮次交换角色，但不能在同一轮自审。

Codex 直接按本文件执行。Grok 必须显式调用 `/workflow implement {...}` 或 `/workflow review {...}`，避免与同名内置 skill 混淆；两个 adapter 只执行单轮角色职责，不互相调用，也不拥有 Gate 翻板权。

## 当前状态

唯一动态入口是 `Plan/README.md`。状态字段为：

```yaml
active_phase: <phase>
active_gate: <gate>
baseline_commit: <last user-accepted or bootstrap commit sha | none before Git>
working_branch: <name | none>
implementer: codex | grok | none
reviewer: codex | grok | none
review_target_commit: <last completed independent review target sha | none>
review_status: NOT_RUN | CLEAN | FAIL_PRODUCT | INCONCLUSIVE | NEW_SCOPE | STALLED | CONTROL_FIX_REQUIRED
user_gate: NOT_READY | READY | PASS | RETURN
next_action: <one concrete sentence>
```

一次“继续”只执行 `next_action`，不会从聊天历史猜测阶段，也不会自己新建按日期、Agent 或轮次命名的长期目录。

## 收敛状态机

```text
IMPLEMENT
  -> FULL_PHASE_READ_ONLY_REVIEW
       -> CLEAN        -> USER_GATE_READY (stop)
       -> FAIL_PRODUCT -> IMPLEMENT (only inside an explicitly started Goal)
       -> INCONCLUSIVE -> stop and repair the review infrastructure
       -> NEW_SCOPE     -> stop and ask whether Roadmap changes
       -> STALLED       -> stop and ask for a new remedy or owner
```

一次明确启动的 convergence Goal 可以在 `FAIL_PRODUCT` 后自动继续。Agent 数量、调用次数、finding 数量、审查轮数和探索深度没有人为上限；循环只能由状态终点、用户暂停或实质停滞停止。以下条件直接终止当前自动运行：

- 必要工具、网络、上下文、工作树或审查路径不可用，无法形成可信证据：`INCONCLUSIVE`。
- 问题不属于当前 Gate：`NEW_SCOPE`。
- 修复没有改变受影响语义，或同一 blocker 被原样重现且没有新的可执行补救：`STALLED`。
- 审查清洁：`CLEAN`，随后等待用户 Gate，不自动进入下一阶段。

`INCONCLUSIVE` 永远不是产品 blocker，也不能用同一执行路径替代独立 reviewer 后强行通过。

`NOT_RUN` 和 `CONTROL_FIX_REQUIRED` 是 coordinator 写入的控制状态，不是 reviewer verdict；其余值与独立审查输出逐字一致。

## P2 全量审查范围

每次真实 P2 产品修复后，都重新覆盖整个 P2，而不是只检查上一条 finding：

- `Web/src/data/`、`Web/public/data/` 和所有 P2 schema、generator、validator、tests；
- `Blender/scripts/render_campus_layout.py` 与 `Blender/references/campus_layout.png`；
- fixture 与 Blender/Web 的坐标、导出、引用和生成链；
- 路线几何、建筑边界、site features、分区语义和 camera frustum/构图；
- 与 P2 直接相关的 `PRODUCT`、`ARCHITECTURE`、`ROADMAP`、`DECISIONS`；
- 实际设计成果、测试/build 结果和公开边界，而不是只看绿灯。

历史 evidence、旧 stdout、时间戳目录和上一轮 review 摘要不属于“当前产品 P2”，不会因为它们被归档而制造新的产品 finding。

## 提交与审查绑定

`baseline_commit` 是已经存在的 Gate/diff 基准祖先，不表示“包含本字段的 commit”。首次 Git commit 完成前它可以是 `none`，此时不得启动 implement/review adapter；首次 commit 之后，由后续 control commit 记录其 SHA。

启动实现前，coordinator 先解析 workspace 的真实绝对路径，捕获 `start_head = git rev-parse HEAD`，并验证工作树干净、分支符合本轮写入边界、`baseline_commit` 存在且是 `start_head` 的祖先。`start_head` 只保存在本轮外部 run 结果中，不写成试图引用自身的 tracked 字段。实现者随后提交一个可定位的 candidate commit；coordinator 验证 candidate 是 `start_head` 的后代且工作树重新干净。

启动审查前，coordinator 再独立捕获本轮 `review_target_commit`，验证它和 `baseline_commit` 都已存在、baseline 是 target 的祖先、角色来源正确且被审查树干净；adapter 的模型回显只是结果证据，不替代这次校验。审查者只读检查目标 commit，并使用隔离 worktree；隔离树必须满足 `HEAD == review_target_commit`。传给 adapter 的 workspace 与 `review_run_root` 必须是无 `.`/`..` 的绝对前斜杠路径，且后者由 coordinator 解析确认位于 workspace 外。审查结果先作为外部 run 结果保存，coordinator 再将当前结论写入固定 `Plan/REVIEW.md` 并更新 `Plan/README.md`。

`review_target_commit` 只在目标已存在且审查完成后，由后续 control commit 回填；因此它也不表示“包含本字段的 commit”。写入这两个 closeout 文件不递归触发同一轮产品审查，coordinator 的当前 `HEAD` 可以因此晚于 review target。`baseline_commit` 只在用户 `PASS` 后推进到已通过的 target；`FAIL_PRODUCT` 整改循环仍保留原 Gate baseline。若 closeout 本身有实质控制错误，标记 `CONTROL_FIX_REQUIRED`，修复后再启动一次全 P2 审查；不得把“记录审查结果”与“修改产品”混为一轮。

## 输出与清理

原始命令输出、截图、trace、JSONL、临时脚本和重复生成物写到仓库同级的 `<repo>.local/runs`，或由 `THREEDSMART_RUN_ROOT` 指定的外部目录。活跃项目只保留当前规格、当前状态、当前审查和需要人工 review 的稳定设计参考。

Git 负责历史、diff、回滚和提交身份；资产来源与发布二进制仍使用 manifest/checksum。Git 初始化必须在清理、许可证、个人信息、秘密和二进制审计之后。

## 浏览器验收工具

浏览器导航、交互、截图、Canvas 像素、Network 和 performance trace 统一使用 Chrome DevTools MCP；本项目不使用 Playwright MCP。Vitest 继续负责纯逻辑、schema 和 reducer 测试，两者不能互相冒充覆盖。

## 外部服务授权

Agent 不得自行创建外部账号或 API key，不得启用结算、付费服务或收费资源，也不得擅自开启会上传提示词、代码、模型、截图或运行记录的遥测。需要这类外部副作用时必须停下，由用户明确授权并提供合规凭据或账户边界；公开只读资料检索和用户已明确授权的 GitHub 发布不因此被禁止。

## 工作交接

交接只需要说明：当前 `Plan/README.md` 状态、目标 commit、实现者、审查者、`review_status`、一个 `next_action`、变更路径和验证命令。不要复制整份日志或创建新的交接目录。
