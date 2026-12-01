import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/crush.tables.ts',
  out: './migrations/main',
})
