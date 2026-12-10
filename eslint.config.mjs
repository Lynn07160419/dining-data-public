import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Next's default "build/**" ignore would hide this project's source scripts.
const withoutPresetIgnores = (configs) => configs.filter((config) => !("ignores" in config && Object.keys(config).length === 1));

const eslintConfig = defineConfig([
  ...withoutPresetIgnores(nextVitals),
  ...withoutPresetIgnores(nextTs),
  // Build scripts are source; only ignore generated output and local snapshots.
  globalIgnores([
    ".next/**",
    "out/**",
    "dist/**",
    "coverage/**",
    ".wrangler/**",
    ".vinext/**",
    "work/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
