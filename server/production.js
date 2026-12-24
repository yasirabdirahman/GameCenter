import { readHosted } from './hosted.js'

export const runtime = readHosted('production')

if (import.meta.main) {
  Object.assign(process.env, runtime, {
    NODE_ENV: 'production',
    HOST: '127.0.0.1',
    PORT: '3000',
    GAME_CENTER_RETRY_CONNECT: '1',
  })
  console.log('Game Center uses the live Supabase database. Changes are real.')
  await import('./index.js')
}
