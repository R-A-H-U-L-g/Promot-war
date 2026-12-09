/**
 * ESLint flat config — development only.
 *
 * The site itself has ZERO dependencies (three plain <script> files, no
 * bundler, no framework). ESLint and jsdom appear in package.json only as
 * devDependencies so `npm test` and `npm run lint` work after `npm install`;
 * nothing here is shipped to the browser or to Vercel.
 *
 *   npx eslint js tests
 */
export default [
  {
    files: ["js/**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "script",
      globals: {
        // browser host objects used by these classic scripts
        window: "readonly",
        document: "readonly",
        navigator: "readonly",
        localStorage: "readonly",
        fetch: "readonly",
        AbortController: "readonly",
        URL: "readonly",
        Blob: "readonly",
        Intl: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
        setInterval: "readonly",
        clearInterval: "readonly",
        // cross-file application globals (agents.js -> ai.js -> app.js)
        AgentTrio: "readonly",
        LiveAI: "readonly",
      },
    },
    rules: {
      "no-unused-vars": ["warn", { args: "none", caughtErrors: "none" }],
      "no-undef": "error",
      "no-empty": ["error", { allowEmptyCatch: true }],
      "no-fallthrough": "error",
      "no-dupe-keys": "error",
      "no-dupe-args": "error",
      "no-unreachable": "error",
      "no-constant-condition": "warn",
      "no-cond-assign": ["error", "always"],
      "no-self-assign": "error",
      "no-unsafe-negation": "error",
      "no-useless-catch": "error",
      "no-shadow": ["warn", { allow: ["esc", "pct", "num"] }],
      eqeqeq: ["error", "smart"],
      "use-isnan": "error",
      "valid-typeof": "error",
      "require-await": "warn",
      "no-await-in-loop": "off",
    },
  },
  {
    files: ["tests/**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "commonjs",
      globals: {
        require: "readonly", module: "writable", process: "readonly", console: "readonly",
        __dirname: "readonly", setTimeout: "readonly", clearTimeout: "readonly", setInterval: "readonly",
        // Node 18+ ships the WHATWG network classes. The acceptance suite builds a
        // real Request / runs a loopback HTTP server so that malformed fetch
        // options cannot hide behind a test double (see the LIV group).
        fetch: "readonly", Request: "readonly", Response: "readonly", Headers: "readonly",
        AbortController: "readonly", AbortSignal: "readonly", URL: "readonly",
      },
    },
    rules: {
      "no-undef": "error",
      "no-unused-vars": ["warn", { args: "none", caughtErrors: "none" }],
      "no-empty": ["error", { allowEmptyCatch: true }],
    },
  },
  {
    // dev-only measurement scripts (Node, CommonJS) — never shipped
    files: ["tools/**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "commonjs",
      globals: {
        require: "readonly", module: "writable", process: "readonly", console: "readonly",
        __dirname: "readonly", setTimeout: "readonly", setInterval: "readonly",
        clearInterval: "readonly",
        // same reason as tests/**: tools/demo.js boots the page and uses real fetch
        fetch: "readonly", Request: "readonly", Response: "readonly", Headers: "readonly",
        AbortController: "readonly", AbortSignal: "readonly", URL: "readonly",
      },
    },
    rules: {
      "no-undef": "error",
      "no-unused-vars": ["warn", { args: "none", caughtErrors: "none" }],
      "no-empty": ["error", { allowEmptyCatch: true }],
    },
  },
  { ignores: ["node_modules/**", "screenshots/**", "mockups/**", ".vercel/**"] },
];
