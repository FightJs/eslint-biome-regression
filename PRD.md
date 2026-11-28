# PRD：ESLint → Biome 语义回归资产

## 产品定位与受众

面向正在从 ESLint 迁移到 Biome、或需要在团队 PR 与版本升级时复核 lint 行为是否保持一致的 JavaScript 前端工程师与工具链维护者。

很多迁移检查工具只对比规则名字是否映射或诊断总数增减，无法回答一个更实际的问题：**同一段代码在两边引擎的默认选项或给定配置下，到底谁报错、谁放行？** 本项目围绕 4 组已知容易产生悄然行为变化的规则，提供可重跑的最小 JS 正反例、本地 Node CLI 执行器、以及可离线导出的静态浏览器审阅台。

## 最小首版功能

1. **四组固定 JS 规则与 16 个最小正反例**：覆盖 `one-var` ↔ `style/useSingleVarDeclarator`、`eqeqeq` ↔ `suspicious/noDoubleEquals`、`no-setter-return` ↔ `correctness/noSetterReturn`、`no-return-assign` ↔ `suspicious/noAssignInExpressions`。
2. **本地真实引擎 Runner（`runner.mjs`）**：锁定 `eslint@10.12.0` 与 `@biomejs/biome@2.5.15`，生成「默认迁移基线」和「配置对齐对照」两份真实报告，也支持读取用户本地的 ESLint 与 Biome 配置文件运行同样的 16 个用例。
3. **显式相对路径忽略对照**：对用户显式提供的有限相对路径询问真实引擎，无法明确区分时标为 `unknown`。
4. **静态浏览器审阅工作台**：展示规则语义矩阵、正反例源码、双侧配置与原始诊断、忽略对照，并支持导入本地导出的报告 JSON。
5. **可留存、可复验的三种导出工件**：回归包 JSON、独立 Node 复验脚本 `verify-regression.mjs`、转义后的单文件离线 HTML 报告。

## 明确不做

- 不扩展为百规则自动迁移器或自动重写用户配置的 CLI。
- 不支持 TypeScript 类型感知规则、Vue/Svelte 框架文件或复杂 monorepo 自动发现。
- 不在浏览器中执行任意用户 JavaScript 配置，也不自建 glob 解析器模拟忽略行为。
- 不输出“100% 兼容”徽章，不把双侧行为不同自动判为目标引擎缺陷。

## 传播与复用假设

开发者通过具体规则差异搜索词（例如 `one-var` 迁移方向相反、`eqeqeq` 迁移后漏掉 `x == null`）进入在线工作台，快速看清“哪些可以通过配置对齐、哪些是实现覆盖差异”，并下载 `regression-pack.json` 或 `verify-regression.mjs` 放入迁移 PR 或后续升级检查中复用。

## 评审状态与事实边界

工作区独立审核第十五轮对本冻结范围给出五维 `8/8/8/8/8` 的可行性判断（[independent_review.md](../independent_review.md)）。该评分仅代表冻结方案研究判断，不构成实际使用量或 Star 增长保证；当前仓库实际采用与增长数据未知。
