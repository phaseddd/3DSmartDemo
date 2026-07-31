# Blender

这里保存园区场景源文件、需要人工检查的布局参考图和可复现制作脚本。

- `campus_master.blend` 是当前场景源，不是渲染输出。
- `references/campus_layout.png` 是由 `scripts/render_campus_layout.py` 根据 `Web/public/data` 生成的 P2 视觉合同，生成后必须人工检查。
- 生成的 GLB、渲染图、临时 checkpoint 和运行日志写入工作区外 run store，或被 `.gitignore` 忽略。
- Google Earth 的研究输入、派生产物、账号页面截图和第三方工具不属于这里的正式资产；它们在外部 pre-Git 归档中保留 provenance。

正式资产进入活跃树前，必须登记 `Plan/ASSET_MANIFEST.csv`，并完成来源、许可证、路径和可公开性检查。
