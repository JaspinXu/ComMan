import { defineConfig, globalIgnores } from "eslint/config";
import eslint from "@eslint/js";
import next from "@next/eslint-plugin-next";
import jsxA11y from "eslint-plugin-jsx-a11y";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";
import boundaries from "eslint-plugin-boundaries";

const eslintConfig = defineConfig([
  globalIgnores([
    ".venv/**",
    ".next/**",
    "dist/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "tests/contract/openapi.d.ts",
    "output/**",
  ]),
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  react.configs.flat.recommended,
  react.configs.flat["jsx-runtime"],
  reactHooks.configs.flat["recommended-latest"],
  jsxA11y.flatConfigs.recommended,
  next.configs["core-web-vitals"],
  {
    files: ["app/studio/**/*.{ts,tsx}"],
    plugins: { boundaries },
    settings: {
      "boundaries/elements": [
        { type: "contracts", pattern: "app/studio/contracts/**", partialMatch: false },
        { type: "config", pattern: "app/studio/config/**", partialMatch: false },
        { type: "api", pattern: "app/studio/lib/api/**", partialMatch: false },
        { type: "hooks", pattern: "app/studio/hooks/**", partialMatch: false },
        { type: "state", pattern: "app/studio/state/**", partialMatch: false },
        { type: "ui", pattern: "app/studio/components/**", partialMatch: false },
      ],
    },
    rules: {
      "boundaries/dependencies": ["error", {
        default: "allow",
        policies: [
          { from: { element: { type: "contracts" } }, disallow: { to: { element: { types: { anyOf: ["api", "hooks", "state", "ui"] } } } } },
          { from: { element: { type: "api" } }, disallow: { to: { element: { types: { anyOf: ["hooks", "state", "ui"] } } } } },
          { from: { element: { type: "hooks" } }, disallow: { to: { element: { types: { anyOf: ["state", "ui"] } } } } },
        ],
      }],
    },
  },
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
        ...globals.serviceworker,
      },
    },
    settings: {
      react: {
        version: "detect",
      },
    },
  },
]);

export default eslintConfig;
