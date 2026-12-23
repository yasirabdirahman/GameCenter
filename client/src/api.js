let auth, local
async function request(path, options = {}) {
  const response = await fetch('/api' + path, options)
  const data = await response.json().catch(() => ({
    error: import.meta.env.DEV
      ? 'Cannot reach the local server. Run npm run dev in the project folder, then try again.'
      : 'Server unavailable. Check your connection and try again.',
  }))
  if (!response.ok)
    throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: response.status })
  return data
}
export async function initialize(setName) {
  const config = await request('/config')
  setName(config.name)
  local = !!config.local
  if (!local) {
    const { createClient } = await import('@supabase/supabase-js')
    auth = createClient(config.url, config.key).auth
  }
  return !!(await token())
}
async function token() {
  const pin = sessionStorage.getItem('gc-pin-token')
  if (pin) return pin
  return local
    ? sessionStorage.getItem('gc-token')
    : (await auth.getSession()).data.session?.access_token
}
export async function loginPin(pin) {
  const result = await request('/pin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin }),
  })
  sessionStorage.setItem('gc-pin-token', result.token)
}
export async function login(email, password) {
  if (local) {
    const result = await request('/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    })
    sessionStorage.setItem('gc-token', result.token)
  } else {
    const { error } = await auth.signInWithPassword({ email, password })
    if (error) throw error
  }
}
export async function logout() {
  if (local || sessionStorage.getItem('gc-pin-token')) {
    try {
      await api('/logout', 'POST', {})
    } finally {
      sessionStorage.removeItem('gc-token')
      sessionStorage.removeItem('gc-pin-token')
    }
  } else {
    const { error } = await auth.signOut({ scope: 'local' })
    if (error) throw error
  }
}
export async function api(path, method = 'GET', data, key) {
  const headers = { Authorization: 'Bearer ' + (await token()) }
  if (data) {
    if (key && !path.endsWith('/matches')) headers.Prefer = 'return=dashboard'
    headers['Content-Type'] = 'application/json'
    headers['Idempotency-Key'] = key || crypto.randomUUID()
  }
  return request(path, { method, headers, body: JSON.stringify(data) })
}
