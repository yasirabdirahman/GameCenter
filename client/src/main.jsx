import React, { useState, useRef, useEffect, useCallback, useLayoutEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, NavLink, Navigate, useLocation } from 'react-router-dom'
import {
  ListOrdered,
  UserCog,
  LayoutDashboard,
  Gamepad2,
  Users,
  ReceiptText,
  Trophy,
  ChartNoAxesCombined,
  Settings as Gear,
  Plus,
  Search,
  Bell,
  Menu,
  X,
  ChevronsUpDown,
  CheckCircle2,
  PanelLeft,
} from 'lucide-react'
import '@fontsource-variable/inter'
import './styles.css'
import './mobile.css'
import { initialize, api, login, requestReset, resetPassword, logout } from './api'
import { Center, Logo, Overview, Avatar, date, initials } from './ui'
import { Sessions, Customers, Cups, Settings, Reports, BillPage } from './pages'
import { Waiting, Employees } from './operations'
import { Dialog } from './dialogs'
/** @type {Record<string, [string, import('lucide-react').LucideIcon, React.ComponentType, string?, string?, boolean?]>} */
const pages = {
  '/': ['Dashboard', LayoutDashboard, Overview, 'New session', 'start'],
  '/sessions': ['Sessions', Gamepad2, Sessions, 'New session', 'start'],
  '/waiting': ['Waiting List', ListOrdered, Waiting],
  '/customers': ['Customers', Users, Customers, 'Add customer', 'newCustomer'],
  '/bills': ['Bills', ReceiptText, BillPage],
  '/cups': ['Cups', Trophy, Cups, 'Create Cup', 'cup', true],
  '/reports': ['Reports', ChartNoAxesCombined, Reports, 'Add expense', 'expense', true],
  '/employees': ['Employees', UserCog, Employees, 'Add employee', 'employee', true],
  '/settings': ['Settings', Gear, Settings, null, null, true],
}
function App() {
  const [mode, setMode] = useState('login'),
    [notice, setNotice] = useState('')
  const [brand, setBrand] = useState('Game Center')
  const { pathname } = useLocation()
  const [data, D] = useState(null),
    [phase, P] = useState('loading'),
    [error, E] = useState(''),
    [issue, I] = useState(''),
    [toast, T] = useState('')
  const [modal, M] = useState(null),
    [menu, N] = useState(false),
    [compact, K] = useState(false),
    [busy, B] = useState(false)
  const lock = useRef(false),
    retry = useRef(/** @type {{signature:string,key:string}|null} */ (null)),
    timer = useRef(/** @type {ReturnType<typeof setTimeout>|null} */ (null)),
    menuButton = useRef(null),
    menuClose = useRef(null),
    dialogOpener = useRef(/** @type {HTMLElement|null} */ (null)),
    generation = useRef(0)
  function open(kind, v = {}) {
    if (!document.querySelector('dialog[open]') && document.activeElement instanceof HTMLElement) {
      dialogOpener.current = document.activeElement
    }
    M({ kind, v })
    E('')
    N(false)
  }
  function close() {
    if (retry.current?.signature.includes('/employees')) retry.current = null
    M(null)
    E('')
  }
  function message(text) {
    clearTimeout(timer.current)
    T(text)
    timer.current = setTimeout(() => T(''), 2500)
  }
  const signedOut = useCallback(() => {
    generation.current++
    sessionStorage.removeItem('gc-employee-token')
    sessionStorage.removeItem('gc-token')
    setMode('login')
    setNotice('')
    D(null)
    close()
    I('')
    P('login')
    N(false)
    retry.current = null
    T('')
  }, [])
  const refresh = useCallback(async () => {
    const seq = ++generation.current
    try {
      const next = await api('/dashboard')
      if (seq === generation.current) {
        // Keep the current screen and forms untouched when a poll brings no changes.
        D((previous) =>
          previous && JSON.stringify(previous) === JSON.stringify(next) ? previous : next,
        )
        setBrand(next.settings.name)
        P('ready')
        I('')
      }
      return next
    } catch (e) {
      if (seq !== generation.current) return
      if (e.status === 401 || e.status === 403) {
        signedOut()
        E(e.message)
      } else {
        I(e.message)
        P((previous) => (previous === 'ready' ? previous : 'error'))
      }
    }
  }, [signedOut])
  const boot = useCallback(async () => {
    P('loading')
    try {
      const state = await initialize(setBrand)
      if (state === true) await refresh()
      else {
        if (location.search === '?password=updated') {
          setNotice('Password updated. Sign in with your new password.')
          history.replaceState(null, '', '/')
        }
        if (state === 'reset') setMode('reset')
        if (state === 'expired') {
          setMode('forgot')
          E('This link is invalid or expired. Request a new one.')
        }
        P('login')
      }
    } catch (e) {
      P('error')
      I(e.message)
    }
  }, [refresh])
  async function signOut() {
    try {
      await logout()
      signedOut()
    } catch (e) {
      E('Could not sign out. Retry when connected.')
    }
  }
  async function submit(path, payload, success, method = 'POST') {
    if (lock.current) return
    lock.current = true
    B(true)
    E('')
    const signature = JSON.stringify([method, path, payload])
    if (retry.current?.signature !== signature) retry.current = { signature, key: crypto.randomUUID() }
    try {
      const response = await api(path, method, payload, retry.current.key)
      const result = response.dashboard ? response.value : response
      if (path.endsWith('/matches') && method === 'POST') {
        generation.current++
        D((prev) => ({
          ...prev,
          matchCount:
            prev.matchCount +
            result.matches.length -
            (prev.sessions.find((s) => s.id === result.id)?.matches.length ?? 0),
          sessions: prev.sessions.map((s) => (s.id === result.id ? { ...s, ...result } : s)),
        }))
      } else if (response.dashboard) {
        generation.current++
        D(response.dashboard)
        setBrand(response.dashboard.settings.name)
        I('')
      } else if (!(await refresh())) {
        E('Saved. Refresh to load the latest records.')
        return
      }
      retry.current = null
      message(success)
      return result
    } catch (e) {
      if (e.status === 401) signedOut()
      if (e.status === 409) await refresh()
      E(e.status ? e.message : 'Network error. Retry the same action to check whether it was saved.')
    } finally {
      B(false)
      lock.current = false
    }
  }
  useEffect(() => {
    boot()
  }, [boot])
  useLayoutEffect(() => {
    if (modal || !dialogOpener.current) return
    const trigger = dialogOpener.current
    dialogOpener.current = null
    if (trigger.isConnected && getComputedStyle(trigger).visibility === 'visible') trigger.focus()
    else menuButton.current?.focus()
  }, [modal])
  useLayoutEffect(() => {
    const screen =
      phase === 'ready'
        ? pages[pathname]?.[0]
        : phase === 'login'
          ? 'Sign in'
          : phase === 'error'
            ? 'Unable to connect'
            : 'Loading'
    document.title = (screen || 'Dashboard') + ' · ' + brand
  }, [pathname, phase, brand])
  useLayoutEffect(() => {
    if (!menu) return
    menuClose.current?.focus()
    const trigger = menuButton.current
    const wide = window.matchMedia('(min-width: 901px)')
    const onResize = () => {
      if (wide.matches) N(false)
    }
    wide.addEventListener('change', onResize)
    return () => {
      wide.removeEventListener('change', onResize)
      queueMicrotask(() => {
        if (!document.querySelector('dialog[open]')) trigger?.focus()
      })
    }
  }, [menu])
  useEffect(() => {
    close()
    N(false)
    window.scrollTo(0, 0)
  }, [pathname])
  useEffect(() => {
    if (phase !== 'ready') return
    let pending = false
    const tick = async () => {
      if (document.hidden || lock.current || pending) return
      pending = true
      try {
        await refresh()
      } finally {
        pending = false
      }
    }
    const key = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault()
        if (!document.querySelector('dialog[open]')) open('search')
      }
      if (e.key === 'Escape') N(false)
    }
    const t = setInterval(tick, 10000)
    window.addEventListener('focus', tick)
    window.addEventListener('keydown', key)
    return () => {
      clearInterval(t)
      window.removeEventListener('focus', tick)
      window.removeEventListener('keydown', key)
    }
  }, [phase, refresh])
  if (phase === 'loading')
    return (
      <div className="center" role="status">
        <Logo name={brand} />
        <div className="spinner" />
        Loading workspace…
      </div>
    )
  if (phase === 'error')
    return (
      <div className="center">
        <Logo name={brand} />
        <p role="alert">{issue || 'Unable to load your workspace.'}</p>
        <button className="primary" onClick={boot}>
          Try again
        </button>
      </div>
    )
  if (phase === 'login') {
    const reset = mode === 'reset',
      forgot = mode === 'forgot'
    const changeMode = (next) => {
      setMode(next)
      E('')
      setNotice('')
    }
    return (
      <div className="center sign">
        <form
          key={mode}
          className="card stack"
          onSubmit={async (e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            E('')
            setNotice('')
            B(true)
            try {
              if (forgot) {
                await requestReset(f.get('email'))
                setNotice(
                  'If this is the admin email, check your inbox and spam folder for a password reset link.',
                )
              } else if (reset) {
                if (f.get('password') !== f.get('confirm')) throw Error('Passwords do not match.')
                await resetPassword(f.get('password'))
                location.replace('/?password=updated')
              } else {
                await login(f.get('email'), f.get('password'))
                await refresh()
              }
            } catch (err) {
              E(err.message)
            } finally {
              B(false)
            }
          }}
        >
          <Logo name={brand} />
          <h1>{reset ? 'Set a new password' : forgot ? 'Forgot password?' : 'Staff sign in'}</h1>
          <p>
            {forgot
              ? 'Enter the admin email. Employees can ask their admin to reset access.'
              : reset
                ? 'Use at least 12 characters.'
                : 'Admins and employees use the same sign-in form.'}
          </p>
          {!reset && (
            <label>
              Email
              <input type="email" name="email" autoComplete="username" maxLength={254} required />
            </label>
          )}
          {!forgot && (
            <label>
              {reset ? 'New password' : 'Password'}
              <input
                type="password"
                name="password"
                autoComplete={reset ? 'new-password' : 'current-password'}
                minLength={reset ? 12 : 1}
                maxLength={256}
                required
              />
            </label>
          )}
          {reset && (
            <label>
              Confirm password
              <input
                type="password"
                name="confirm"
                autoComplete="new-password"
                minLength={12}
                maxLength={256}
                required
              />
            </label>
          )}
          {error && (
            <div className="error" role="alert">
              {error}
            </div>
          )}
          {notice && <p role="status">{notice}</p>}
          <button className="primary" disabled={busy}>
            {busy ? 'Please wait…' : forgot ? 'Send reset link' : reset ? 'Save password' : 'Sign in'}
          </button>
          <button
            className="sub"
            type="button"
            disabled={busy}
            onClick={() => (reset ? location.replace('/') : changeMode(forgot ? 'login' : 'forgot'))}
          >
            {forgot || reset ? 'Back to sign in' : 'Forgot password?'}
          </button>
        </form>
      </div>
    )
  }
  const owner = data.user.role === 'owner',
    page = pages[pathname]
  if (!page || (page[5] && !owner)) return <Navigate to="/" replace />
  const [title, , Page, button, action] = page
  const live = data.sessions.filter((s) => s.state !== 'closed').length
  return (
    <Center.Provider value={{ data, open, close, submit, owner, busy, signOut }}>
      <div className={'shell ' + (menu ? 'show ' : '') + (compact ? 'compact' : '')}>
        {menu && (
          <button
            className="scrim"
            tabIndex={-1}
            aria-label="Close navigation"
            onClick={() => N(false)}
          />
        )}
        <aside id="navigation">
          <div className="brand">
            <Logo name={brand} />
            <button
              ref={menuClose}
              className="mobile icon"
              aria-label="Close menu"
              onClick={() => N(false)}
            >
              <X />
            </button>
          </div>
          <nav>
            <small>Workspace</small>
            {Object.entries(pages).map(([path, [label, Icon, , , , restricted]]) =>
              restricted && !owner ? null : (
                <React.Fragment key={path}>
                  {path === '/reports' && <small>Management</small>}
                  <NavLink title={label} to={path} onClick={() => N(false)}>
                    <Icon size={20} />
                    <span>{label}</span>
                    {path === '/waiting' && data.waiting?.length > 0 && <b>{data.waiting.length}</b>}
                    {path === '/sessions' && live > 0 && <b>{live}</b>}
                  </NavLink>
                </React.Fragment>
              ),
            )}
          </nav>
          <div className="sideBottom">
            <div className="online">
              <span />
              <div>
                <b>{data.settings.name}</b>
                <small>{issue ? 'Reconnecting' : 'System online'}</small>
              </div>
            </div>
            <button className="profile" onClick={() => open('account')} title="Account">
              <Avatar name={data.user.name} />
              <div className="grow">
                <b>{data.user.name}</b>
                <small>{data.user.role}</small>
              </div>
              <ChevronsUpDown size={17} />
            </button>
          </div>
        </aside>
        <main inert={menu}>
          <header>
            <div className="inline">
              <button
                ref={menuButton}
                className="mobile icon"
                aria-label="Open menu"
                aria-expanded={menu}
                aria-controls="navigation"
                onClick={() => N(true)}
              >
                <Menu />
              </button>
              <button className="desktop icon" aria-label="Toggle sidebar" onClick={() => K(!compact)}>
                <PanelLeft size={19} />
              </button>
              <span className="divider" />
              <span className="today">
                {date(Date.now(), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
              </span>
              <div className="mobile">
                <Logo name={brand} />
              </div>
            </div>
            <div className="inline tools">
              <button
                className="finder"
                aria-label="Search… Ctrl K"
                aria-keyshortcuts="Control+k Meta+k"
                onClick={() => open('search')}
              >
                <Search size={17} />
                <span>Search…</span>
                <kbd>Ctrl K</kbd>
              </button>
              <button className="icon bell" aria-label="Activity" onClick={() => open('alerts')}>
                <Bell size={20} />
                {data.bills.length > 0 && <i />}
              </button>
              <button
                className="mobile"
                aria-label={'Account · ' + initials(data.user.name)}
                onClick={() => open('account')}
              >
                <Avatar name={data.user.name} />
              </button>
            </div>
          </header>
          <div className="content">
            <div className="row heading">
              <h1>{title}</h1>
              {button && (
                <button className="primary" onClick={() => open(action)}>
                  <Plus />
                  {button}
                </button>
              )}
            </div>
            {issue && (
              <div className="error" role="alert">
                {issue} <button onClick={refresh}>Refresh</button>
              </div>
            )}
            {error && !modal && (
              <div role="alert" className="error">
                {error}
              </div>
            )}
            <Page />
          </div>
        </main>
        {modal && <Dialog key={modal.kind + (modal.v.id || '')} modal={modal} error={error} />}
        {toast && !modal && (
          <div className="toast" role="status">
            <CheckCircle2 size={18} />
            {toast}
          </div>
        )}
      </div>
    </Center.Provider>
  )
}
createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
)
