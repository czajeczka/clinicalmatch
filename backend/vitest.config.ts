import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Use an in-memory database in tests so the singleton never touches a real
    // file. Individual tests can still open their own via openDatabase(':memory:').
    env: {
      NODE_ENV: 'test',
      DB_PATH: ':memory:',
      // Force the AI provider "unconfigured" in tests, independent of the
      // developer's real .env, so the suite is hermetic and never makes a live
      // OpenAI call. Route tests mock the `llm` layer; the real-layer
      // integration test relies on this blank key to exercise the calm-502 path.
      OPENAI_API_KEY: '',
    },
  },
})
