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
- **独立审校通过的双平台草稿（2026-11-28）**：
  - **CSDN 中文文章**：[docs/csdn-article.md](docs/csdn-article.md)，SHA-256 `0d7ec28e7d982a470db72095b792ea710b4dc0545601f2520af20a572c22a7f7`，独立审校 `98/100`（`30/24/19/15/10`，`PASS`）。待上传截图 `docs/workbench-desktop.png` 并选择 AI 辅助创作声明后发布。
  - **X 英文推文**：[docs/x-post.txt](docs/x-post.txt)，SHA-256 `f897e0af05792a2d74803285400d4f88dea13ee0293c589e7376fe84bb0dc234`，加权长度 `260/280`，独立审校 `97/100`（`30/23/19/15/10`，`PASS`）。待附图 `docs/workbench-desktop.png`、填写英文 ALT 文本并勾选 Made with AI 披露后发布。
- **外置浏览器发布状态**：
  - 2026-11-28 尝试通过 `chrome-devtools` MCP 连接外置 Chrome（两次调用 `list_pages` 均在 60s 后报 `waiting for the browser connection to be established` 超时），尚未在 CSDN 或 X 上创建或发布内容。实际阅读、互动与 Star 增量未知。
