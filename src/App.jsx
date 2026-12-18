import { useEffect } from 'react'
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useLocation, useParams } from 'react-router-dom'
import api, { useSession } from './api'
import { Home } from './pages/Home'
import { Account, ChangePassword } from './pages/Account'
import { Profile } from './pages/Profile'
import { MaintenanceNotice, NotificationLink, Notifications } from './pages/Notifications'
import { AnnouncementBanner } from './Announcements'
import { Booking, MyStays, Stay } from './pages/Stays'
import { GuestChat } from './pages/GuestChat'
import { hasWorkspace, Workspace } from './staff/Workspace'
import './App.css'

function Shell() {
  const user = useSession(state => state.user)
  const token = useSession(state => state.token)
  const permissions = useSession(state => state.permissions)
  const isCustomer = useSession(state => state.isCustomer)
  const mustChangePassword = useSession(state => state.mustChangePassword)
  const setAccess = useSession(state => state.setAccess)
  const signOut = useSession(state => state.signOut)
  const { pathname } = useLocation()
  const homePath = mustChangePassword ? '/change-password' : !token || isCustomer === true ? '/' :
    isCustomer === false ? '/staff' : '/account-home'

  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    function refresh() {
      api.get('/auth/me', { signal: controller.signal }).then(({ permissions, isCustomer, mustChangePassword }) => {
        if (!controller.signal.aborted && useSession.getState().token === token) {
          setAccess({ permissions, isCustomer: isCustomer === true, mustChangePassword: mustChangePassword === true })
        }
      }).catch(error => {
        if (!controller.signal.aborted && useSession.getState().token === token) setAccess({ accessError: error.message })
      })
    }
    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      controller.abort()
      window.removeEventListener('focus', refresh)
    }
  }, [token, setAccess])

  async function logOut() {
    try {
      await api.post('/auth/logout')
    } finally {
      signOut()
    }
  }

  return (
    <div className="site">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <header className="site-header">
        <div className="shell header-inner">
          <Link className="brand" to={homePath}><span className="brand-mark" aria-hidden="true">L</span><span>LuxuryStay</span></Link>
          <nav aria-label="Main navigation">
            {(!token || (isCustomer && !mustChangePassword)) && <Link to="/">Find a room</Link>}
            {user ? (
              <>
                {mustChangePassword === false && <>
                  {isCustomer && <><Link to="/stays">My stays</Link><Link to="/chat">Guest assistant</Link><Link to="/profile">My profile</Link></>}
                  <NotificationLink key={user._id} />
                  {hasWorkspace(permissions) && <Link to="/staff">Staff workspace</Link>}
                </>}
                <button className="button button-outline" type="button" onClick={() => void logOut().catch(() => {})}>Sign out</button>
              </>
            ) : <Link className="button button-outline" to="/sign-in">Sign in</Link>}
          </nav>
        </div>
      </header>
      <AnnouncementBanner />
      <main id="main-content" tabIndex={-1}>
        {token && mustChangePassword === null ? <AccountLoading /> :
          mustChangePassword && pathname.toLowerCase() !== '/change-password' ? <Navigate replace to="/change-password" /> : <Outlet />}
      </main>
      <footer className="site-footer"><div className="shell footer-inner"><Link to={homePath}>LuxuryStay Hospitality</Link>
        {isCustomer && !mustChangePassword && <Link to="/stays">My stays</Link>}
      </div></footer>
    </div>
  )
}

function RequireSession() {
  const token = useSession(state => state.token)
  const { pathname, search } = useLocation()
  if (token) return <Outlet />
  return <Navigate replace to={'/sign-in?' + new URLSearchParams({ next: pathname + search })} />
}

function MaintenanceDetail() {
  const { id } = useParams()
  return <section className="shell narrow page"><h1>Room issue</h1>
    <MaintenanceNotice id={id} key={id} />
  </section>
}

function AccountHome() {
  const isCustomer = useSession(state => state.isCustomer)
  return isCustomer === null ? <AccountLoading /> : <Navigate replace to={isCustomer ? '/stays' : '/staff'} />
}

function CustomerArea() {
  const token = useSession(state => state.token)
  const isCustomer = useSession(state => state.isCustomer)
  if (!token || isCustomer === true) return <Outlet />
  return isCustomer === null ? <AccountLoading /> : <Navigate replace to="/staff" />
}

function AccountLoading() {
  const error = useSession(state => state.accessError)
  return <section className="shell narrow page">
    {error ? <div className="message error" role="alert">{error}{' '}
      <button className="text-link" onClick={() => window.location.reload()}>Retry</button>
    </div> : <p className="message" role="status">Opening your account…</p>}
  </section>
}

function NotFound() {
  const isCustomer = useSession(state => state.isCustomer)
  const token = useSession(state => state.token)
  const showFindRoom = !token || isCustomer === true
  return <section className="shell narrow page"><h1>Page not found</h1>
    <Link className="text-link" to={showFindRoom ? '/' : '/account-home'}>{showFindRoom ? 'Find a room' : 'Back to your account'}</Link>
  </section>
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Shell />}>
          <Route element={<CustomerArea />}>
            <Route index element={<Home />} />
            <Route element={<RequireSession />}>
              <Route path="book" element={<Booking />} />
              <Route path="stays" element={<MyStays />} />
              <Route path="stays/:id" element={<Stay />} />
              <Route path="profile" element={<Profile />} />
              <Route path="chat/:threadId?" element={<GuestChat />} />
            </Route>
          </Route>
          <Route path="sign-in" element={<Account key="sign-in" />} />
          <Route path="register" element={<Account key="register" register />} />
          <Route element={<RequireSession />}>
            <Route path="account-home" element={<AccountHome />} />
            <Route path="change-password" element={<ChangePassword />} />
            <Route path="notifications" element={<Notifications />} />
            <Route path="maintenance/:id" element={<MaintenanceDetail />} />
            <Route path="staff/:panel?" element={<Workspace />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

export default App
