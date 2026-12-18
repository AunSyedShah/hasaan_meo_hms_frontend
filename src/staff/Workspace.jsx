import { useCallback, useEffect } from 'react'
import { Link, NavLink, Navigate, useParams, useSearchParams } from 'react-router-dom'
import api, { getAll, useSession } from '../api'
import { Reservations } from './Reservations'
import { Rooms } from './Rooms'
import { Operations } from './Operations'
import { Services } from './Services'
import { AccessAdmin, Hotels, HotelSettings } from './Admin'
import { GuestDirectory } from '../pages/Profile'
import { Invoices } from '../Invoices'
import { Feedback, Pricing, Reports } from './Insights'
import { Announcements } from '../Announcements'
import { Notice, useRecords } from './common'
import './staff.css'

const panels = [
  { path: 'reservations', name: 'Reservations', permissions: ['reservations.manage'], View: Reservations },
  { path: 'rooms', name: 'Rooms', permissions: ['rooms.view', 'rooms.manage'], View: Rooms },
  { path: 'housekeeping', name: 'Housekeeping', permissions: ['housekeeping.manage'], View: Operations },
  { path: 'maintenance', name: 'Maintenance', permissions: ['maintenance.manage'], View: Operations },
  { path: 'services', name: 'Service requests', permissions: ['services.manage'], View: Services },
  { path: 'guests', name: 'Guests', permissions: ['guests.manage'], View: GuestDirectory },
  { path: 'invoices', name: 'Invoices', permissions: ['billing.manage'], View: Invoices },
  { path: 'feedback', name: 'Guest feedback', permissions: ['feedback.manage'], View: Feedback },
  { path: 'reports', name: 'Reports', permissions: ['reports.view'], View: Reports },
  { path: 'pricing', name: 'Pricing', permissions: ['reports.view', 'rooms.manage'], View: Pricing },
  { path: 'hotels', name: 'Hotels', global: true, permissions: ['system.admin'], View: Hotels },
  { path: 'settings', name: 'Hotel settings', permissions: ['settings.manage'], View: HotelSettings },
  { path: 'users', name: 'Staff accounts', global: true, permissions: ['system.admin'], View: AccessAdmin },
  { path: 'roles', name: 'Roles', global: true, permissions: ['system.admin'], View: AccessAdmin },
  { path: 'permissions', name: 'Permissions', global: true, permissions: ['system.admin'], View: AccessAdmin },
  { path: 'announcements', name: 'Maintenance notices', global: true, permissions: ['system.admin'], View: Announcements },
]

function hasAccess(permissions, keys) {
  return permissions?.includes('system.admin') || keys.some(key => permissions?.includes(key))
}

export function hasWorkspace(permissions) {
  return panels.some(panel => hasAccess(permissions, panel.permissions))
}

export function Workspace() {
  const permissions = useSession(state => state.permissions)
  const accessError = useSession(state => state.accessError)
  const { panel } = useParams()
  const [params, setParams] = useSearchParams()
  const allowed = panels.filter(item => hasAccess(permissions, item.permissions))
  const loadHotels = useCallback(signal => allowed.length ? getAll('/hotels/workspace', { signal }) : Promise.resolve([]), [allowed.length])
  const { records: hotels, error, reload } = useRecords(loadHotels)
  useEffect(() => {
    if (!allowed.length) return
    let scheduled
    function refresh() {
      if (scheduled !== undefined) return
      scheduled = window.setTimeout(() => {
        scheduled = undefined
        reload()
      }, 100)
    }
    function refreshVisible() {
      if (document.visibilityState === 'visible') refresh()
    }
    function onReconnect(event) {
      if (!event.detail) refresh()
    }
    const interval = window.setInterval(refreshVisible, 15000)
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    window.addEventListener('notifications-changed', onReconnect)
    window.addEventListener('workspace-access-denied', refresh)
    document.addEventListener('visibilitychange', refreshVisible)
    return () => {
      window.clearTimeout(scheduled)
      window.clearInterval(interval)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('online', refresh)
      window.removeEventListener('notifications-changed', onReconnect)
      window.removeEventListener('workspace-access-denied', refresh)
      document.removeEventListener('visibilitychange', refreshVisible)
    }
  }, [allowed.length, reload])
  const current = allowed.find(item => item.path === panel)
  const can = (...keys) => hasAccess(permissions, keys)
  const linkedId = current?.path === 'reservations' ? params.get('reservation') :
    current?.path === 'maintenance' ? params.get('issue') : null
  const linkedPath = linkedId ? '/' + current.path + '/' + encodeURIComponent(linkedId) : null
  const loadLinked = useCallback(async signal => {
    if (!linkedPath) return null
    try {
      return { path: linkedPath, record: await api.get(linkedPath, { signal }) }
    } catch (failure) {
      return { path: linkedPath, error: failure.message }
    }
  }, [linkedPath])
  const { records: linked, reload: refreshLinked } = useRecords(loadLinked)
  const linkedResult = linked?.path === linkedPath ? linked : null
  const linkedRecord = linkedResult?.record
  const requestedHotel = linkedPath ? linkedRecord?.hotel : params.get('hotel')
  const matchedHotel = hotels?.find(hotel => hotel._id === requestedHotel)
  const property = linkedPath || requestedHotel ? matchedHotel : hotels?.[0]
  const hotelRemoved = Boolean(!current?.global && requestedHotel && hotels && !matchedHotel)
  const linkError = linkedResult?.error || (linkedRecord && hotels && !matchedHotel ? 'This record belongs to a hotel outside your workspace.' : '')
  const workspacePath = '/staff/' + panel

  if (permissions === null) return <section className="shell page"><Notice error={accessError} loading={!accessError} retry={() => window.location.reload()} /></section>
  if (!allowed.length) return <section className="shell page"><h1>Staff workspace</h1><p className="message">Your account has no access to these staff screens.</p></section>
  if (!current) return <Navigate replace to={'/staff/' + allowed[0].path + (params.size ? '?' + params : '')} />
  if (!current.global && !linkedPath && !requestedHotel && property) {
    const next = new URLSearchParams(params)
    next.set('hotel', property._id)
    return <Navigate replace to={workspacePath + '?' + next} />
  }
  const { View } = current

  return (
    <div className="staff-workspace">
      <aside className="staff-sidebar">
        <div className="staff-sidebar-title">Staff workspace</div>
        <nav aria-label="Staff sections">
          {allowed.map(item => <NavLink className={({ isActive }) => isActive ? 'staff-active' : ''}
            key={item.path} to={'/staff/' + item.path + (property ? '?' + new URLSearchParams({ hotel: property._id }) : '')}>{item.name}</NavLink>)}
        </nav>
      </aside>
      <div className="staff-main">
        {!current.global && <div className="staff-property">
          <div><strong>{property?.name ?? 'Hotel operations'}</strong>{property && <span>{property.address.city}{!property.isActive && ' · Inactive'}</span>}</div>
          <label>Hotel
            <select aria-label="Workspace hotel" value={property?._id ?? ''} disabled={!hotels?.length}
              onChange={event => setParams({ hotel: event.target.value })}>
              {!property && <option value="">Select a hotel</option>}
              {hotels?.map(hotel => <option key={hotel._id} value={hotel._id}>{hotel.name}</option>)}
            </select>
          </label>
        </div>}
        <Notice error={error} loading={!hotels} retry={reload} />
        {hotelRemoved && !linkedPath && <Notice error="This hotel is no longer available in your workspace." />}
        {linkedPath && <>
          <Notice error={linkError} loading={!linkedResult} retry={linkedResult?.error ? refreshLinked : undefined} />
          {linkError && <Link className="text-link" to={workspacePath}>Open workspace without this record</Link>}
          {property && <Link className="text-link" to={workspacePath + '?' + new URLSearchParams({ hotel: property._id })}>Clear linked record</Link>}
        </>}
        {!current.global && hotels?.length === 0 && <p className="message">No hotels are assigned to this account.</p>}
        {(current.global || property) && <View key={(current.global ? '' : property._id) + current.path + (linkedId ?? '')} hotel={property}
          hotels={hotels} refreshHotels={reload} panel={current.path} can={can} linkedRecord={linkedRecord} refreshLinked={refreshLinked} />}
      </div>
    </div>
  )
}
