// One command starts the configured staging server and Vite. Keep credentials in the API process.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { createServer } from 'vite'
import { connect } from 'node:net'

function listening(port) {
  return new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1')
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', () => resolve(false))
  })
}

const file = join(
  process.env.LOCALAPPDATA || join(homedir(), '.config'),
  'GameCenter',
  'staging',
  '.env',
)
let child
if (!(await listening(3000))) {
  if (!existsSync(file)) throw Error('Start npm run local or configure staging before running Vite.')
  child = spawn(process.execPath, ['server/staging.js'], { stdio: 'inherit', windowsHide: true })
  process.once('exit', () => child.kill())
  child.once('exit', (code) => process.exit(code ?? 1))
}
if (!(await listening(5173))) {
  const vite = await createServer({ server: { host: '127.0.0.1', port: 5173, strictPort: true } })
  await vite.listen()
  vite.printUrls()
}
console.log('Open http://127.0.0.1:5173 when the API is ready. Keep this terminal open.')
