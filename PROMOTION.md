# 推广准备

- **目标受众与核心切口**：面向准备从 ESLint 迁移到 Biome、或在 PR 中审查规则行为变化的前端开发者与工具链维护者。选取「规则名字对应但默认行为不同：`eqeqeq` 对 `x == null` 报错而 `noDoubleEquals` 默认放行；`one-var` 默认方向相反」作为首发切口，并对照展示配置对齐后仍存在的实现差异。
- **已核验可用素材**：
  - [工作台实测截图](docs/workbench-desktop.png)
  - [默认迁移基线 JSON](docs/baseline-default.json)
  - [中文 README](README.md)
  - [GitHub 公开仓库](https://github.com/FightJs/eslint-biome-regression)
  - [GitHub Pages 在线演示](https://fightjs.github.io/eslint-biome-regression/)
  - [GitHub Pages 部署记录](https://github.com/FightJs/eslint-biome-regression/actions/runs/46145712779)
- **发布与线上实测记录**：
  - 2026-11-28 已创建公开仓库并推送主分支（提交 `485b7e7` 完成 Terrazzo / Impeccable 界面改版与无头复审），GitHub Actions `Deploy GitHub Pages` 构建与部署成功。
  - 2026-11-28 Chromium 实测线上地址返回 HTTP 200、零控制台及网络错误、`390px` 窄屏无横向溢出：默认基线显示 `ESLint 10.12.0` / `Biome 2.5.15` 与 8 项行为差异，支持代码命中行高亮与原地跳转「配置对齐对照」（2 项差异），下载的回归 JSON 与 `docs/baseline-default.json` 摘要与规则数一致。
- **优先渠道计划（待授权，尚未发布）**：
  - **CSDN**：三段式实操文章，展示「默认迁移 8/16 行为不同 → 配置对齐降至 2/16 → 导出独立脚本本地复验」的完整过程与边界说明。
  - **X**：配 `docs/workbench-desktop.png` 截图，用一句话总结「规则名一致不代表行为一致，特别是 `one-var` 和 `eqeqeq` 的 `== null` 边界」，附可重跑仓库与 Pages 演示链接。
- **当前状态**：公开仓库与 GitHub Pages 演示已上线并实测通过；CSDN 与 X 文章/帖子待授权后撰写与发布，实际阅读、互动与 Star 增量未知。
