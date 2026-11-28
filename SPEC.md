# SPEC：ESLint → Biome 语义回归资产规格

## 固定依赖与运行环境

- Node.js：`>= 22.12.0`（本次开发与测试验证版本为 `v22.23.1`）
- `eslint`：`10.12.0`（精确锁定）
- `@biomejs/biome`：`2.5.15`（精确锁定）
- 前端构建与类型检查：`vite@7.3.8`、`typescript@5.9.3`

## 四组覆盖规则与来源

| 组别 | ESLint 规则 | Biome 规则 | 上游历史来源 | 默认配置常见差异 |
| --- | --- | --- | --- | --- |
| `one-var` | `one-var` | `style/useSingleVarDeclarator` | [biomejs/biome#12373](https://github.com/biomejs/biome/issues/12373) | 默认方向相反：ESLint 默认要求合并声明，Biome 要求拆开声明 |
| `eqeqeq` | `eqeqeq` | `suspicious/noDoubleEquals` | [biomejs/biome#12374](https://github.com/biomejs/biome/issues/12374) | Biome 默认 `ignoreNull: true`，对 `x == null` / `x != null` 放行 |
| `no-setter-return` | `no-setter-return` | `correctness/noSetterReturn` | [biomejs/biome#12370](https://github.com/biomejs/biome/issues/12370) | 实现覆盖范围差异：ESLint 捕获 `Object.defineProperty` setter 返回值，Biome 2.5.15 放行 |
| `no-return-assign` | `no-return-assign` | `suspicious/noAssignInExpressions` | [biomejs/biome#12370](https://github.com/biomejs/biome/issues/12370) | ESLint 默认 `except-parens` 放行 `return (a = 1)`；Biome 同时拦截括号内与条件中的赋值 |

每组包含 4 个原生 JS 用例，共 16 个用例。

## CLI 输入与输出

1. `node runner.mjs baseline [--preset default|aligned] [--out <path>]`
   - 在临时目录生成 `eslint.config.mjs`、`biome.json`、16 个 `.js` 片段及 3 个忽略探针文件（`src/app.js`、`dist/bundle.js`、`vendor/legacy.js`），分别调用真实 ESLint API 与 Biome CLI，输出 `schemaVersion: 1` 的 JSON 报告。
2. `node runner.mjs custom --eslint-config <path> --biome-config <path> [--paths p1,p2,...] [--out <path>]`
   - 在本机读取用户真实配置运行 16 个 JS 用例；`--paths` 传入显式相对路径列表时询问真实引擎是否忽略。
3. `node runner.mjs verify <report.json>`
   - 校对报告结构、核对当前安装引擎版本是否与 `report.engines` 一致，并在临时目录按报告记录的配置与片段重跑 16 个用例，任何状态或判定不符返回退出码 `1`。

## 错误与安全边界

- **报告导入校验**：浏览器导入 JSON 上限 `5 MB`，必须满足 `schemaVersion === 1` 与完整结构检查。
- **相对路径约束**：`sanitizePathList` 拒绝绝对路径、`..`、反斜杠、控制字符、超过 260 字符的路径以及超过 50 条的批量路径。
- **忽略探测保守边界**：在 `custom` 模式下，若显式路径不在用户 Biome 配置目录中或不是普通文件，不写临时文件也不模拟 glob，直接记为 `unknown`。
- **判定与展示边界**：`classifyComparison` 对跨引擎不同结果一律标注 `behavior-diff`（行为不同），不标记目标引擎错误；其余规则统称为未验证；离线 HTML 与工作台 DOM 对所有字符串执行完整 HTML 转义，离线 HTML 不含外部脚本或样式资源请求。

## 验收标准

1. `npm run typecheck` 通过（`tsc --noEmit` 零错误）。
2. `npm test` 全部通过，覆盖分类判定、路径校验、Schema 校验、真实双引擎 `default` 与 `aligned` 基线、`verify` 篡改失败检验、`custom` 运行器、离线 HTML XSS 转义及独立导出脚本执行。
3. `npm run build` 产出的 `dist/` 在真实 Chromium（`1440×900` 与 `390×844`）中无控制台错误、无失败网络请求、无横向溢出，预设切换、JSON 导入和三类导出下载及离线 HTML 打开均正常。

## 开发交接提示词

> 阅读 `PRD.md` 和 `SPEC.md`，只实现其中冻结的四组原生 JavaScript 规则与 16 个正反例闭环。优先锁定真实 `eslint@10.12.0` 与 `@biomejs/biome@2.5.15`，先实测 Biome v2 的配置格式、`--reporter=json` 与忽略行为，再完成 `runner.mjs`、共享校验/导出模块与静态浏览器工作台。确保浏览器不执行任意用户 JS、不模拟 glob、不显示 100% 兼容徽章。完成后执行类型检查、真实双引擎测试、静态构建和 Chromium 实测，并按总原则第 8 条撰写详细中文 `README.md`。
