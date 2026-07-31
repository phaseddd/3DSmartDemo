# 当前状态入口

本文件只保留一屏动态状态和权威文档索引。历史运行日志、截图、原始 JSONL 和旧 SHA baseline 位于工作区外的 pre-Git 归档，不再成为当前动作的输入。

```yaml
active_phase: P2
active_gate: GATE-P2
baseline_commit: e9e7a402a955f57c3ae321d7e30ba73b538ac468
working_branch: main
implementer: codex
reviewer: grok
review_target_commit: b0bdebe3b1d870c225b0d7c0ec0a734666ac3114
review_status: FAIL_PRODUCT
user_gate: NOT_READY
next_action: wait for the user to explicitly start a P2 convergence Goal or authorize a repair round for P2-F-001 and P2-F-002
```

两个 commit 字段始终引用已经存在的历史提交，不引用包含本文件的提交；完整身份关系见 [`WORKFLOW.md`](WORKFLOW.md) 的“提交与审查绑定”。

## 恢复顺序

1. 读取本文件的 `next_action`。
2. 读取 [`WORKFLOW.md`](WORKFLOW.md) 了解角色、状态和停止条件。
3. 按需读取 [`PRODUCT.md`](PRODUCT.md)、[`ARCHITECTURE.md`](ARCHITECTURE.md) 和 [`ROADMAP.md`](ROADMAP.md)。
4. 当前审查结论只看 [`REVIEW.md`](REVIEW.md)。

STRUCTURE-V0 已收口并保留在 Git 历史中。当前 `P2 / GATE-P2` 已在不可变提交上完成全量独立审查并返回 `FAIL_PRODUCT`；具体结论只看 `REVIEW.md`。P3 仍未开始。

## 文档职责

| 文件 | 唯一职责 |
| --- | --- |
| `PRODUCT.md` | 用户、场景、视觉和交互结果 |
| `ARCHITECTURE.md` | Web/Blender/数据/资产边界与数据流 |
| `ROADMAP.md` | 阶段顺序与结果型 Gate |
| `WORKFLOW.md` | Codex/Grok 执行、独立审查和终止状态 |
| `DECISIONS.md` | 少量持久决策及理由 |
| `REVIEW.md` | 当前 Gate 的独立审查结果 |
| `ASSET_MANIFEST.csv` | 外部资产来源、许可证和公开边界 |

任何文档不得复制另一个文件的动态状态、完整产品 Must 或历史证据目录。
