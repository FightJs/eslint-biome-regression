export const PINNED_VERSIONS = {
  eslint: "10.12.0",
  biome: "2.5.15"
};

export const RULE_GROUPS = [
  {
    groupId: "one-var",
    eslintRule: "one-var",
    biomeRule: "style/useSingleVarDeclarator",
    sourceLabel: "biomejs/biome#12373",
    sourceUrl: "https://github.com/biomejs/biome/issues/12373",
    whyItMatters:
      "ESLint 默认启用 `one-var: \"error\"` 时要求把同作用域变量合并声明；Biome 的迁移目标 `style/useSingleVarDeclarator` 则要求把每个变量拆开声明。规则名字看似对应，默认方向完全相反。",
    configAlignmentNote:
      "可在 ESLint 侧显式配置 `\"one-var\": [\"error\", \"never\"]` 对齐“必须分开声明”的意图；若团队原本就希望合并声明，迁移后没有等价的反向开关。",
    cases: [
      {
        caseId: "one-var-separate-let",
        title: "两条独立 let 声明",
        code: "let a = 1;\nlet b = 2;\n",
        expectationNote:
          "ESLint 默认（always）会报错要求合并；Biome useSingleVarDeclarator 放行。"
      },
      {
        caseId: "one-var-combined-let",
        title: "合并 let 声明",
        code: "let a = 1, b = 2;\n",
        expectationNote:
          "ESLint 默认（always）放行；Biome useSingleVarDeclarator 报错要求拆分。"
      },
      {
        caseId: "one-var-combined-const",
        title: "合并 const 声明",
        code: "const x = 10, y = 20;\n",
        expectationNote:
          "与 let 相同，默认配置下在两条引擎上呈反向结果。"
      },
      {
        caseId: "one-var-single-const",
        title: "单条 const 声明（对照基线）",
        code: "const only = 1;\n",
        expectationNote:
          "只有一个声明时，两条引擎都应放行，用来确认规则加载正常。"
      }
    ]
  },
  {
    groupId: "eqeqeq",
    eslintRule: "eqeqeq",
    biomeRule: "suspicious/noDoubleEquals",
    sourceLabel: "biomejs/biome#12374",
    sourceUrl: "https://github.com/biomejs/biome/issues/12374",
    whyItMatters:
      "ESLint 的 `eqeqeq: \"error\"` 默认也会拦截 `x == null`；而 Biome `suspicious/noDoubleEquals` 默认带有 `ignoreNull: true`，迁移后所有 `== null` / `!= null` 检查会悄然放行。",
    configAlignmentNote:
      "在 Biome 配置中为 `suspicious.noDoubleEquals` 显式设置 `options: { ignoreNull: false }` 即可对齐 `eqeqeq` 默认行为。",
    cases: [
      {
        caseId: "eqeqeq-double-null",
        title: "松散相等比较 null（x == null）",
        code: "const x = null;\nif (x == null) {}\n",
        expectationNote:
          "ESLint 默认报错；Biome 默认（ignoreNull: true）放行。"
      },
      {
        caseId: "eqeqeq-not-null",
        title: "松散不等比较 null（x != null）",
        code: "const x = undefined;\nif (x != null) {}\n",
        expectationNote:
          "ESLint 默认报错；Biome 默认（ignoreNull: true）放行。"
      },
      {
        caseId: "eqeqeq-number",
        title: "非 null 字面量松散相等（x == 1）",
        code: "const x = 1;\nif (x == 1) {}\n",
        expectationNote:
          "两边都应报错，用来核对非 null 路径正常生效。"
      },
      {
        caseId: "eqeqeq-strict-null",
        title: "严格相等比较 null（x === null）",
        code: "const x = null;\nif (x === null) {}\n",
        expectationNote:
          "严格相等在两边都应放行。"
      }
    ]
  },
  {
    groupId: "no-setter-return",
    eslintRule: "no-setter-return",
    biomeRule: "correctness/noSetterReturn",
    sourceLabel: "biomejs/biome#12370",
    sourceUrl: "https://github.com/biomejs/biome/issues/12370",
    whyItMatters:
      "在类或对象字面量的 `set` 方法中返回值时，两边都会报错；但遇到 `Object.defineProperty` / `Reflect.defineProperty` 属性描述符里的 `set` 时，ESLint 仍能捕获，Biome 2.5.15 放行。",
    configAlignmentNote:
      "属于实现覆盖范围差异，无法通过 Biome 规则选项开启。迁移后若代码库大量使用属性描述符，需要保留专项测试或补充检查。",
    cases: [
      {
        caseId: "setter-define-property",
        title: "Object.defineProperty 描述符 setter 返回值",
        code: "const target = {};\nObject.defineProperty(target, \"val\", {\n  set(v) {\n    return v;\n  }\n});\n",
        expectationNote:
          "ESLint 报告 no-setter-return；Biome 2.5.15 漏报。"
      },
      {
        caseId: "setter-class",
        title: "class 语法 setter 返回值",
        code: "class Box {\n  set value(v) {\n    return v;\n  }\n}\n",
        expectationNote:
          "两边都会报错，确认核心 setter 路径一致。"
      },
      {
        caseId: "setter-object-literal",
        title: "对象字面量 setter 返回值",
        code: "const box = {\n  set value(v) {\n    return v;\n  }\n};\n",
        expectationNote:
          "两边都会报错。"
      },
      {
        caseId: "setter-valid-return",
        title: "无返回值的合法 setter（允许提前 return）",
        code: "class SafeBox {\n  set value(v) {\n    if (v === undefined) return;\n    this._v = v;\n  }\n}\n",
        expectationNote:
          "不带返回值的提前退出在两边都应放行。"
      }
    ]
  },
  {
    groupId: "no-return-assign",
    eslintRule: "no-return-assign",
    biomeRule: "suspicious/noAssignInExpressions",
    sourceLabel: "biomejs/biome#12370",
    sourceUrl: "https://github.com/biomejs/biome/issues/12370",
    whyItMatters:
      "ESLint `no-return-assign` 默认选项为 `except-parens`，允许 `return (a = 1);`；而 Biome `suspicious/noAssignInExpressions` 会直接拦截括号内的赋值表达式。",
    configAlignmentNote:
      "若想让 ESLint 也报错以匹配更严格风格，可将 ESLint 设为 `[\"error\", \"always\"]`；若想在 Biome 中保留 `return (a = 1)` 习惯，Biome 当前没有 `except-parens` 选项。",
    cases: [
      {
        caseId: "assign-return-parens",
        title: "带括号的 return 赋值（return (a = 1)）",
        code: "function update(a) {\n  return (a = 1);\n}\n",
        expectationNote:
          "ESLint 默认（except-parens）放行；Biome noAssignInExpressions 报错。"
      },
      {
        caseId: "assign-return-bare",
        title: "不带括号的 return 赋值（return a = 1）",
        code: "function update(a) {\n  return a = 1;\n}\n",
        expectationNote:
          "两边都应报错。"
      },
      {
        caseId: "assign-if-parens",
        title: "条件中的括号赋值（if ((a = getVal()))）",
        code: "function check(getVal) {\n  let a;\n  if ((a = getVal())) {\n    return a;\n  }\n  return 0;\n}\n",
        expectationNote:
          "ESLint no-return-assign 只检查 return 语句；Biome noAssignInExpressions 还会拦截条件表达式中的赋值。"
      },
      {
        caseId: "assign-separate-return",
        title: "先赋值再 return（对照基线）",
        code: "function update(a) {\n  a = 1;\n  return a;\n}\n",
        expectationNote:
          "两条引擎都应放行。"
      }
    ]
  }
];

export const DEFAULT_IGNORE_PROBE_PATHS = [
  "src/app.js",
  "dist/bundle.js",
  "vendor/legacy.js"
];

export function buildPresetConfigs(preset) {
  const isAligned = preset === "aligned";

  const eslintRules = {
    "one-var": isAligned ? ["error", "never"] : "error",
    eqeqeq: "error",
    "no-setter-return": "error",
    "no-return-assign": isAligned ? ["error", "always"] : "error"
  };

  const eslintConfigText = `export default [
  {
    ignores: ["dist/**", "vendor/**"]
  },
  {
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: "module"
    },
    rules: ${JSON.stringify(eslintRules, null, 6).replace(/\n}$/, "\n    }")}
  }
];
`;

  const biomeConfigObj = {
    $schema: `https://biomejs.dev/schemas/${PINNED_VERSIONS.biome}/schema.json`,
    files: {
      includes: ["**", "!dist/**"]
    },
    linter: {
      enabled: true,
      rules: {
        recommended: false,
        style: {
          useSingleVarDeclarator: "error"
        },
        suspicious: {
          noDoubleEquals: isAligned
            ? { level: "error", options: { ignoreNull: false } }
            : "error",
          noAssignInExpressions: "error"
        },
        correctness: {
          noSetterReturn: "error"
        }
      }
    }
  };

  return {
    eslintRules,
    eslintConfigText,
    biomeConfigObj,
    biomeConfigText: JSON.stringify(biomeConfigObj, null, 2) + "\n"
  };
}
