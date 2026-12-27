import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      "no-async-promise-executor": "error",
      "no-constant-binary-expression": "error",
      "no-unreachable-loop": "error",
      "no-unsafe-optional-chaining": "error",
      "no-restricted-syntax": ["error", {
        selector: "Identifier[name='NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY'], Literal[value='NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY']",
        message: "Use NEXT_PUBLIC_SUPABASE_ANON_KEY in the browser. Keep SUPABASE_SERVICE_ROLE_KEY on the server.",
      }],
    },
  },
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "@typescript-eslint/await-thenable": "error",
      "@typescript-eslint/no-floating-promises": ["error", {
        // The test runner owns the result of a registered test.
        allowForKnownSafeCalls: [{ from: "package", package: "node:test", name: ["test", "it"] }],
      }],
      "@typescript-eslint/no-misused-promises": ["error", {
        // Some existing React handlers and callback arguments intentionally return promises.
        checksVoidReturn: { arguments: false, attributes: false },
      }],
    },
  },
  {
    // Vendored SDK preserves media-specific progress in Asset while dropping it
    // from the transfer state shape; keep the copy byte-identical to upstream.
    files: ["lib/dextery-media/dextery-media.ts"],
    rules: { "@typescript-eslint/no-unused-vars": ["warn", { varsIgnorePattern: "^_progress$" }] },
  },
  globalIgnores([".next/**", ".local/**", "out/**", "next-env.d.ts"]),
]);
