let auth, local, recovery
async function request(path, options = {}) {
  const response = await fetch('/api' + path, options)
  const data = await response.json().catch(() => ({
    error:
      process.env.NODE_ENV === 'development'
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
    auth = createClient(config.url, config.key, { auth: { detectSessionInUrl: false } }).auth
    const params = new URLSearchParams(location.hash.slice(1))
    if (location.pathname === '/reset-password' || params.get('type') === 'recovery') {
      history.replaceState(null, '', '/')
      if (
        params.get('type') !== 'recovery' ||
        !params.get('access_token') ||
        !params.get('refresh_token')
      )
        return 'expired'
      recovery = createClient(config.url, config.key, {
        auth: {
          detectSessionInUrl: false,
          persistSession: false,
          autoRefreshToken: false,
          storageKey: 'gc-recovery',
        },
      }).auth
      const { error } = await recovery.setSession({
        access_token: params.get('access_token'),
        refresh_token: params.get('refresh_token'),
      })
      return error ? 'expired' : 'reset'
    }
  }
  return !!(await token())
}
async function token() {
  const employee = sessionStorage.getItem('gc-employee-token')
  if (employee) return employee
  return local
    ? sessionStorage.getItem('gc-token')
    : (await auth.getSession()).data.session?.access_token
}
export async function login(email, password) {
  const result = await request('/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  sessionStorage.removeItem('gc-employee-token')
  if (result.token) {
    sessionStorage.setItem(
      result.token.startsWith('employee.') ? 'gc-employee-token' : 'gc-token',
      result.token,
    )
  } else {
    const { error } = await auth.setSession(result)
    if (error) throw error
  }
}
export async function requestReset(email) {
  return request('/forgot-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  })
}
export async function resetPassword(password) {
  if (!recovery) throw Error('Request a new password reset link.')
  const { error } = await recovery.updateUser({ password })
  if (error) throw error
  await recovery.signOut()
  recovery = null
  sessionStorage.removeItem('gc-employee-token')
  await auth.signOut({ scope: 'local' })
}
export async function logout() {
  if (local || sessionStorage.getItem('gc-employee-token')) {
    try {
      await api('/logout', 'POST', {})
    } finally {
      sessionStorage.removeItem('gc-token')
      sessionStorage.removeItem('gc-employee-token')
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
