# 从 ESLint 迁到 Biome，规则名字一样为什么结果变了？用 4 组原生 JS 语义回归对照说清边界

- GitHub 仓库：https://github.com/FightJs/eslint-biome-regression
- 在线审阅台：https://fightjs.github.io/eslint-biome-regression/ （已部署 GitHub Pages，可直接打开切换基线与对照）

把项目从 ESLint 迁到 Biome 时，配置跑通、总报错数减少，并不一定说明两边的检查规则等价。例如同时开启 `eqeqeq` 对应的 `noDoubleEquals`、`one-var` 对应的 `useSingleVarDeclarator` 时，同一段 JavaScript 在两个引擎下的报错与放行可能截然不同——有的源于默认选项不一样，有的则是两套引擎的覆盖范围本来就不同。

[ESLint → Biome 语义回归资产（eslint-biome-regression）](https://github.com/FightJs/eslint-biome-regression) 锁定 **ESLint 10.12.0** 与 **Biome 2.5.15**，围绕 4 组已知易错原生 JavaScript 规则构建了 16 个最小正反例、本地 Node 真实双引擎执行器与静态浏览器审阅台，用来把“配置没对齐”和“实现覆盖差异”拆开看清。

## 实测结果：默认迁移 8/16 行为不同，配置对齐后仍有 2/16 边界差异

打开[在线审阅台](https://fightjs.github.io/eslint-biome-regression/)，默认展示本地用真实 ESLint 10.12.0 与 Biome 2.5.15 跑出的迁移基线结果（完整 JSON 见仓库中的 [docs/baseline-default.json](https://github.com/FightJs/eslint-biome-regression/blob/main/docs/baseline-default.json)）：

![ESLint 10.12.0 与 Biome 2.5.15 语义回归审阅台实测界面：默认配置下 16 个用例有 8 项行为不同，右侧高亮显示 x == null 在第 2 行仅 ESLint 报错](workbench-desktop.png)

实测对照结果如下：

1. **默认迁移基线（`default` 预设）**：16 个原生 JS 用例中，**8 项** 判定为「行为不同」，4 项一致报错，4 项一致放行。
   - `eqeqeq` ↔ `suspicious/noDoubleEquals`：Biome 默认开启 `ignoreNull: true`，导致 `if (x == null) {}` 与 `if (x != null) {}` 在 Biome 中静默放行，而 ESLint 默认会报 `eqeqeq`。
   - `one-var` ↔ `style/useSingleVarDeclarator`：ESLint 默认 `"always"` 要求合并声明，Biome 要求拆开声明，4 个用例中有 3 项方向相反。
2. **配置对齐对照（`aligned` 预设）**：在审阅台详情底部点击「切到配置对齐对照查看此用例」（或切换顶部预设），将 ESLint 设为 `one-var: ["error", "never"]`、`no-return-assign: ["error", "always"]`，并在 Biome 为 `suspicious.noDoubleEquals` 显式设置 `options: { ignoreNull: false }` 后，行为差异从 8 项降至 **2 项**（9 项一致报错，5 项一致放行）。
3. **仅靠配置无法对齐的 2 项实现边界**：
   - `no-setter-return` ↔ `correctness/noSetterReturn`：`Object.defineProperty(target, "val", { set(v) { return v; } })` 仅 ESLint 报错，Biome 2.5.15 放行（而 `class` 与对象字面量的 setter 两边都会报错）。
   - `no-return-assign` ↔ `suspicious/noAssignInExpressions`：ESLint 设为 `"always"` 后可同步拦截 `return (a = 1);`，但 `if ((a = getVal()))` 属于条件表达式赋值，只有 Biome 会拦截，ESLint `no-return-assign` 只检查 `return` 语句。

## 四组规则实测对照清单

| 规则对照 | 上游来源（历史） | 默认差异数 | 对齐配置后差异数 | 迁移处理建议 |
| --- | --- | --- | --- | --- |
| `one-var` ↔ `style/useSingleVarDeclarator` | [biomejs/biome#12373](https://github.com/biomejs/biome/issues/12373) | 3 / 4 | 0 / 4 | 若团队希望拆开声明，ESLint 原侧需显式为 `"never"`；若坚持合并声明，Biome 无反向开关 |
| `eqeqeq` ↔ `suspicious/noDoubleEquals` | [biomejs/biome#12374](https://github.com/biomejs/biome/issues/12374) | 2 / 4 | 0 / 4 | 在 Biome 中显式配置 `options: { ignoreNull: false }` 即可对齐 `== null` / `!= null` 检查 |
| `no-setter-return` ↔ `correctness/noSetterReturn` | [biomejs/biome#12370](https://github.com/biomejs/biome/issues/12370) | 1 / 4 | 1 / 4 | 属性描述符 `Object.defineProperty` setter 属于实现覆盖差异，需要靠代码审查或测试补充 |
| `no-return-assign` ↔ `suspicious/noAssignInExpressions` | [biomejs/biome#12370](https://github.com/biomejs/biome/issues/12370) | 2 / 4 | 1 / 4 | ESLint 改 `"always"` 可对齐 `return (a = 1)`；Biome 还会拦截条件表达式中的赋值 |

> 注：表格中的上游 issue 链接仅记录病例来源，不代表上游当前仍未关闭或未调整。

## 可复现代码与本地验证

### 1. 一键复验仓库中的基线快照

需要 Node.js `>= 22.12.0`（本次在 `v22.23.1` 验证）：

```sh
git clone https://github.com/FightJs/eslint-biome-regression.git
cd eslint-biome-regression
npm ci
npm run verify -- docs/baseline-default.json
# Verified 16 cases against ESLint 10.12.0 and Biome 2.5.15 (preset: default).
```

也可以在[在线审阅台](https://fightjs.github.io/eslint-biome-regression/)右上点击「下载独立复验脚本」，得到单文件 `verify-regression.mjs`，放到任何已安装对应版本 `eslint` 和 `@biomejs/biome` 的目录直接运行 `node verify-regression.mjs`。

### 2. 用自己项目的配置文件跑同一套用例

浏览器端**不会执行**任意用户 JavaScript 配置，也不会自建 glob 解析器猜测忽略规则。要用自己仓库真实的 Flat Config 与 `biome.json` 验证时，请运行本地 CLI：

```sh
node runner.mjs custom \
  --eslint-config ./path/to/eslint.config.mjs \
  --biome-config ./path/to/biome.json \
  --paths src/app.js,dist/bundle.js \
  --out ./my-regression.json
```

生成 `my-regression.json` 后，点击页面上的「导入本地报告 JSON」（限制 `<= 5 MB`，执行完整 Schema 校验）即可对照查看，也可继续导出单文件离线 HTML 报告附在迁移 PR 中。

### 3. 本地开发与测试校验

```sh
npm run typecheck
npm test
npm run build
```

最近一次验证结果：`tsc --noEmit` 零错误、`npm test` 7 项自动化测试全部通过（含真实双引擎对比、`verify` 篡改与版本不匹配拒绝、`custom` 运行器、离线 HTML XSS 转义与导出脚本实跑）、Chromium 在 `1440×900`、`1280×800` 及 `390×844` 窄屏下零报错且无横向溢出。

## 使用边界与声明

- **仅覆盖 4 组原生 JavaScript 规则**：其余规则在报告中均属于未验证范围，本工具不提供也不代表“100% 兼容”。
- **「行为不同」不代表「Biome 错误」**：例如 `noAssignInExpressions` 覆盖条件表达式中的赋值，只是规则范围不同，是否符合预期需由维护者结合业务决定。
- **显式忽略路径边界**：基线中内置 `src/app.js`（两边均检查）、`dist/bundle.js`（两边均忽略）、`vendor/legacy.js`（仅 ESLint 忽略）3 条真实探针结果；`custom` 模式下若传入的路径不在 Biome 配置目录内或不是普通文件，工具不会创建临时文件也不会模拟 glob，保守记录为 `unknown`。
- **不涵盖场景与许可证**：不支持 TypeScript 类型感知规则、`*.vue`/`*.svelte` 文件解析与复杂 monorepo 自动发现；仓库当前许可证待确定（TBD），第三方依赖遵循各自随 npm 包提供的许可证。

如果这组对照用例能帮你在 ESLint 迁向 Biome 的评审里省下排查时间，欢迎 Star 仓库以便后续查找：https://github.com/FightJs/eslint-biome-regression
