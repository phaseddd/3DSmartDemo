# Web

这是 Horizon Smart Industry Campus 的 React/TypeScript/Vite 前端边界。

## 开发

```powershell
npm ci
npm run dev
```

常用检查：

```powershell
npm run test
npm run typecheck
npm run lint
npx vite-node scripts/validate-p2-fixtures.mts
```

P2 运行时合同位于 `public/data/`，schema、几何和适配器位于 `src/data/`。验证器的报告默认写到仓库同级的 `<repo>.local/runs`，不会创建项目内 evidence 目录；可用 `THREEDSMART_RUN_ROOT` 指向其他外部 run store。

`public/models/` 是 Blender/Web 资产链的生成输出，当前为空，不要把 P1 测试 GLB 当作正式园区模型。
