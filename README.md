# ESLint → Biome 语义回归资产

用四组真实易错规则的最小 JavaScript 正反例，核对 ESLint 与 Biome 在**相同输入与指定配置**下究竟谁报错、谁放行。提供本地 Node 真实双引擎运行器、静态浏览器审阅台，以及可随迁移 PR 或版本升级长期保留的复验工件。

适合正在把项目从 ESLint 迁移到 Biome、需要在 PR 中解释规则行为变化，或升级 lint 版本后重新核对语义边界的开发者。

[打开 GitHub Pages 在线审阅台](https://fightjs.github.io/eslint-biome-regression/) · [GitHub 仓库](https://github.com/FightJs/eslint-biome-regression)

![ESLint 到 Biome 语义回归审阅工作台](docs/workbench-desktop.png)

## 用 STAR 看一个实际案例

下面这组观测全部来自本次在本地用真实 **ESLint 10.12.0** 与 **Biome 2.5.15** 跑出的基线结果（完整数据见 [docs/baseline-default.json](docs/baseline-default.json)）：

- **S（情境）**：团队把一条看似直接对应的 ESLint 配置迁往 Biome，例如保留了 `one-var`、`eqeqeq`、`no-setter-return` 和 `no-return-assign`。配置都能跑通，但单看迁移后的“总报错数变多了还是变少了”，分不清到底是规则变严、规则漏检，还是某些路径被忽略了。
- **T（任务）**：把这 4 组规则的接受/拒绝边界变成一份确定性的回归资产，明确区分**哪些可通过配置对齐**、**哪些属于引擎实现覆盖差异**，并让团队成员能一键复验。
- **A（行动）**：运行 `node runner.mjs baseline` 对 16 个最小 JS 片段跑真实双引擎，再切到配置对齐预设（ESLint `one-var: ["error", "never"]`、`no-return-assign: ["error", "always"]`，Biome `noDoubleEquals.options.ignoreNull: false`）复测对照。
- **R（结果）**：默认迁移基线下，16 个用例中有 **8 项** 出现「行为不同」（4 项一致报错、4 项一致放行）；对齐规则选项后，差异降到 **2 项**——其余 2 项（`Object.defineProperty` 描述符内的 setter 返回值，以及 `if ((a = getVal()))` 条件中的赋值）属于两条规则当前实现范围本身的差异，无法仅靠开关对齐。

在仓库根目录直接复验这组默认基线结果：

```sh
npm run verify -- docs/baseline-default.json
# Verified 16 cases against ESLint 10.12.0 and Biome 2.5.15 (preset: default).
```

### 四组规则的实测对照汇总

| 规则对照 | 上游来源（历史） | 默认基线差异数（每组 4 例） | 对齐配置后差异数 | 实际边界说明 |
| --- | --- | --- | --- | --- |
| `one-var` ↔ `style/useSingleVarDeclarator` | [biomejs/biome#12373](https://github.com/biomejs/biome/issues/12373) | 3 / 4 | 0 / 4 | ESLint 默认 `always` 要求合并声明，Biome 要求拆开声明；ESLint 改为 `"never"` 后一致 |
| `eqeqeq` ↔ `suspicious/noDoubleEquals` | [biomejs/biome#12374](https://github.com/biomejs/biome/issues/12374) | 2 / 4 | 0 / 4 | Biome 默认 `ignoreNull: true` 会放行 `x == null` 与 `x != null`；显式设 `false` 后一致 |
| `no-setter-return` ↔ `correctness/noSetterReturn` | [biomejs/biome#12370](https://github.com/biomejs/biome/issues/12370) | 1 / 4 | 1 / 4 | class 与对象字面量 setter 一致；`Object.defineProperty` 描述符 setter 仅 ESLint 报错 |
| `no-return-assign` ↔ `suspicious/noAssignInExpressions` | [biomejs/biome#12370](https://github.com/biomejs/biome/issues/12370) | 2 / 4 | 1 / 4 | ESLint 设为 `"always"` 后可同步拦截 `return (a = 1)`；条件中的赋值仍只有 Biome 拦截 |

> 注：以上链接仅标注用例来源，用于说明问题背景，不代表上游 issue 当前仍未关闭或未调整。

## 快速开始

如果只想查看 16 个用例的源码、配置与逐条诊断，直接访问 [GitHub Pages 在线审阅台](https://fightjs.github.io/eslint-biome-regression/) 即可：

- **基线与对齐切换**：在顶部工作栏可一键切换「默认迁移基线」与「配置对齐对照」，或直接在可对齐差异用例详情底部点击「切到配置对齐对照查看此用例」，保持同一用例原地对比。
- **筛选、键盘导航与深链接**：支持按状态（全部 / 仅行为不同 / 仅行为一致）、规则组或代码关键词筛选；支持 `↑` / `↓` 方向键在可见用例间移动，并通过 URL 参数同步当前预设与选中用例。
- **代码行命中高亮**：右侧检查器对最小 JS 片段做语法高亮，并在 ESLint 或 Biome 实际报告诊断的行末标注命中引擎。

需要在本机重跑或检查自己项目的真实配置文件时，需要 **Node.js 22.12+**（本次使用 `v22.23.1` 验证）：

```sh
git clone https://github.com/FightJs/eslint-biome-regression.git
cd eslint-biome-regression
npm ci
npm run dev
```

打开终端输出的地址即可使用本地工作台。

## 用自己的配置文件运行

`runner.mjs` 会在临时目录写入固定的 16 个 JS 片段，分别调用你指定的本地 ESLint Flat Config 与 Biome 配置文件（浏览器端永远不会执行任意用户 JS）：

```sh
node runner.mjs custom \
  --eslint-config ./path/to/eslint.config.mjs \
  --biome-config ./path/to/biome.json \
  --paths src/app.js,dist/bundle.js \
  --out ./my-regression.json
```

运行完成后，可以在浏览器工作台点击「导入本地报告 JSON」载入 `my-regression.json`（限制 `<= 5 MB`，加载前执行完整 Schema 校验）。

## 显式相对路径忽略对照

工作台底部包含「显式相对路径忽略对照」表。它的原则很明确：**只记录真实引擎的回答，绝不自建 glob 解析器去猜测结果**：

- 基线预设中内置了 3 条探针路径（`src/app.js`、`dist/bundle.js`、`vendor/legacy.js`），其中两边都忽略 `dist/**`，仅 ESLint 忽略 `vendor/**`。ESLint 通过 `eslint.isPathIgnored()` 判定，Biome 通过真实执行结果的 `summary` 与忽略提示判定。
- 在 `custom` 模式下通过 `--paths` 传入相对路径时（最多 50 条，拒绝 `..`、绝对路径、反斜杠和控制字符），若目标路径不在 Biome 配置文件目录下或不是普通文件，工具不会在你的仓库创建临时文件，而是保守标记为 `unknown`。

## 导出三种可留存工件

在工作台右上工具栏可以导出当前视图下的三种工件：

1. **回归包 JSON（`eslint-biome-regression-*.json`）**：包含引擎版本、双侧配置全文、汇总统计、16 个用例代码、逐条原始诊断以及忽略对照结果，适合直接提交到迁移 PR。
2. **独立复验脚本（`verify-regression.mjs`）**：把配置、用例与预期判定打包进单个 Node ESM 文件。在任意已安装对应版本 `eslint` 和 `@biomejs/biome` 的目录执行即可复验：
   ```sh
   node verify-regression.mjs
   ```
3. **离线 HTML 报告（`eslint-biome-review-*.html`）**：零外部脚本与字体请求的单文件报告，全部文本均经过 HTML 转义，断网双击即可在浏览器中审阅。

## 边界与明确不做

- **仅覆盖 4 组原生 JS 规则**：其余规则在报告中均属于未验证范围，本工具不提供也不支持“100% 兼容”徽章。
- **「行为不同」不等于「Biome 错误」**：例如 `noAssignInExpressions` 同时拦截条件表达式中的赋值，只是规则覆盖范围更宽，是否符合项目期望需要维护者自己判断。
- **版本精确锁定**：本次内建基线绑定 `eslint@10.12.0` 与 `@biomejs/biome@2.5.15`。切换版本或执行 `npm run verify` 时若当前环境版本与报告不一致，工具会拒绝断言通过并报错退出。
- **不包含的类型与框架**：不涉及 TypeScript 类型感知规则、`*.vue` / `*.svelte` 等单文件组件解析，也不做复杂 monorepo 多工作区自动发现。

## 本地开发与验证

```sh
npm run typecheck
npm test
npm run build
npm run preview
```

最近一次验证实际观测结果：

- `npm run typecheck`：`tsc --noEmit` 零错误通过。
- `npm test`：7 项测试全部通过（覆盖判定分类、相对路径安全校验、Schema 与 5 MB 限制校验、真实双引擎 `default`/`aligned` 基线对比、`verify` 篡改与版本不匹配拒绝、`custom` 运行器、离线 HTML XSS 转义与独立脚本可执行性）。
- `npm run build`：Vite 构建成功，产出静态资源位于 `dist/`。
- `npm run verify -- docs/baseline-default.json` 与 `src/data/baseline-aligned.json`：16 个用例均逐一复验通过。
- Headless Chromium 实测：桌面端（`1440×900`、`1280×800`）与移动端（`390×844`，`scrollWidth === 390` 无横向溢出）零控制台报错、零失败网络请求；预设切换、用例对齐原地跳转、关键词筛选与重置、方向键切换、URL 同步、本地 JSON 导入、三类工件下载及 `file://` 打开离线 HTML 均正常。
- 设计规范检查：Impeccable `detect.mjs` 0 项警告；Hallmark `sloplint.mjs`（`--genre modern-minimal --scope app`）0 FAIL、0 REFLEX、0 WARN。

## 贡献与许可证

欢迎在 [GitHub Issues](https://github.com/FightJs/eslint-biome-regression/issues) 反馈新的规则选项边界或附带最小 JS 片段；新增规则对或用例时，只需编辑单一数据源 [shared/fixtures.mjs](shared/fixtures.mjs) 并运行 `npm run generate:baselines` 与 `npm test` 核验。

相关文档：[产品定位 PRD](PRD.md) · [技术规格 SPEC](SPEC.md) · [发布准备 PROMOTION](PROMOTION.md)

项目许可证待确定。第三方依赖适用各自随 npm 包提供的许可证。
