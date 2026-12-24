import globals from "globals";
export default [
  { ignores: ["node_modules/**", "test-results/**", "**/.wrangler/**"] },
  { files: ["public/**/*.js", "functions/**/*.js"], languageOptions: { ecmaVersion: "latest", sourceType: "module", globals: { ...globals.browser, ...globals.serviceworker, KNOWLEDGE_BASE: "readonly" } }, rules: { "no-undef": "error", "no-unreachable": "error", "no-dupe-keys": "error", "no-dupe-args": "error", "valid-typeof": "error" } },
  { files: ["scripts/**/*.{js,mjs}", "tests/**/*.{js,mjs}", "tools/**/*.cjs", "eslint.config.js"], languageOptions: { globals: globals.node }, rules: { "no-undef": "error" } },
  { files: ["tests/app.test.js", "tests/browser/*.js"], languageOptions: { globals: globals.browser } },
  { files: ["workers/**/*.js"], languageOptions: { ecmaVersion: "latest", sourceType: "module", globals: globals.serviceworker }, rules: { "no-undef": "error", "no-unreachable": "error" } }
];
