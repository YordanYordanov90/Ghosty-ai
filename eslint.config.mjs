import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["app/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}", "trigger/**/*.ts", "components/**/*.{ts,tsx}"],
    ignores: ["lib/db-access.ts"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{
          group: ["**/db", "**/db.ts"],
          message: "Use the transaction-scoped roles in lib/db-access.ts.",
        }],
      }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
