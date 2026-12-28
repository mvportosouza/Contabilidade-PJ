import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.js'],
    environment: 'node',
    globals: false,
    clearMocks: true,
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      include: [
        'components/**/*.{js,jsx}',
        'lib/**/*.js',
        'pages/**/*.{js,jsx}',
      ],
      // These Pages Router shell files contain JSX in .js files; the V8
      // remapper cannot parse them as uncovered source. Their runtime path is
      // exercised by the production/Preview Playwright E2E suites.
      exclude: [
        'pages/_app.js',
        'pages/_document.js',
        'pages/index.js',
      ],
      thresholds: {
        statements: 50,
        branches: 35,
        functions: 40,
        lines: 55,
      },
      reporter: ['text-summary', 'json-summary', 'html'],
    },
  },
})
