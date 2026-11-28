# 推广准备

- **目标受众与核心切口**：面向准备从 ESLint 迁移到 Biome、或在 PR 中审查规则行为变化的前端开发者与工具链维护者。选取「规则名字对应但默认行为不同：`eqeqeq` 对 `x == null` 报错而 `noDoubleEquals` 默认放行；`one-var` 默认方向相反」作为首发切口，并对照展示配置对齐后仍存在的实现差异。
- **已核验可用素材**：
  - [工作台实测截图](docs/workbench-desktop.png)
  - [默认迁移基线 JSON](docs/baseline-default.json)
  - [中文 README](README.md)
  - [GitHub 仓库](https://github.com/FightJs/eslint-biome-regression)
  - [GitHub Pages 在线演示](https://fightjs.github.io/eslint-biome-regression/)
- **优先渠道计划（待授权，尚未发布）**：
  - **CSDN**：三段式实操文章，展示「默认迁移 8/16 行为不同 → 配置对齐降至 2/16 → 导出独立脚本本地复验」的完整过程与边界说明。
  - **X**：配 `docs/workbench-desktop.png` 截图，用一句话总结「规则名一致不代表行为一致，特别是 `one-var` 和 `eqeqeq` 的 `== null` 边界」，附可重跑仓库与 Pages 演示链接。
- **当前状态**：公开仓库、GitHub Pages 部署与双平台发帖需按会话授权推进；实际阅读、互动与 Star 增量未知。
