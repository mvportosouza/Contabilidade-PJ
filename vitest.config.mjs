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
      reporter: ['text-summary', 'json-summary', 'html'],
    },
  },
})
