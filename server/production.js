import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { readHosted } from './hosted.js'

export const runtime = readHosted('production')

if (import.meta.main) {
  const dev = process.argv.includes('--dev')
  const bin = createRequire(import.meta.url).resolve('next/dist/bin/next')
  console.log('Game Center uses the live Supabase database. Changes are real.')
  const child = spawn(
    process.execPath,
    [
      bin,
      ...(dev ? ['dev', '--webpack'] : ['start']),
      '--hostname',
      '127.0.0.1',
      '--port',
      dev || process.argv.includes('--desktop') ? '5173' : '3000',
    ],
    { stdio: 'inherit', env: { ...process.env, ...runtime } },
  )
  child.once('exit', (code) => {
    process.exitCode = code ?? 1
  })
}
