import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Plain apostrophes in JSX text render correctly; escaping them only hurts readability.
      "react/no-unescaped-entities": "off",
    },
  },
  // Vendored Foundry design system: framework-neutral code, kept identical to its source.
  // Requests to fix these upstream are in docs/DESIGN_SYSTEM_REQUESTS.md.
  {
    files: ["design-system/**"],
    rules: { "@next/next/no-html-link-for-pages": "off", "react-hooks/set-state-in-effect": "off" },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "playwright-report/**",
    "test-results/**",
    "tests/e2e-static/artifacts/**",
    ".lighthouseci/**",
    "lib/api/schema.d.ts",
  ]),
]);

export default eslintConfig;
