import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: { '/api': 'http://127.0.0.1:3000' },
    fs: {
      deny: [
        '.env',
        '.env.*',
        '**/*.env',
        '**/*accounts.json',
        '**/test-results/**',
        '**/preview/**',
        '**/*.md',
        '*.{crt,pem,key}',
        '**/.git/**',
        '**/.local/**',
        '**/server/**',
        '**/api/**',
        '**/.vercel/**',
        '**/tests/**',
        '**/supabase/**',
      ],
    },
  },
})
