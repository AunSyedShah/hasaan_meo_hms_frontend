import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import api, { useSession } from '../api'
import { useLiveEvents, useRoomSubscription } from '../live'
import { Notice, Status, useRecords } from '../staff/common'

export function NotificationLink() {
  const token = useSession(state => state.token)
  const hotel = useRoomSubscription(state => state.hotel)
  const [unread, setUnread] = useState(false)
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision(value => value + 1), [])
  const onEvent = useCallback((event, detail) => {
    if (event === 'notification') {
      refresh()
      window.dispatchEvent(new CustomEvent('notifications-changed', { detail }))
    }
    if (event === 'rooms.sync' || event === 'room.status') {
      window.dispatchEvent(new CustomEvent('hotel-rooms-changed', { detail }))
    }
  }, [refresh])
  const onConnect = useCallback(() => {
    refresh()
    window.dispatchEvent(new Event('notifications-changed'))
  }, [refresh])

  useLiveEvents({ enabled: Boolean(token), hotel, onConnect, onEvent })
  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    api.get('/notifications', { params: { unread: true, limit: 1 }, signal: controller.signal })
      .then(items => { if (!controller.signal.aborted) setUnread(items.length > 0) })
      .catch(() => {})
    window.addEventListener('notifications-read', refresh)
    return () => {
      controller.abort()
      window.removeEventListener('notifications-read', refresh)
    }
  }, [token, revision, refresh])

  return <Link to="/notifications">Notifications<span aria-hidden="true"
    className={'unread-indicator' + (unread ? '' : ' unread-indicator-hidden')} />
    {unread && <span className="sr-only"> (unread)</span>}</Link>
}

export function Notifications() {
  const permissions = useSession(state => state.permissions)
  const isCustomer = useSession(state => state.isCustomer)
  const [unread, setUnread] = useState(false)
  const [page, setPage] = useState(1)
  const [actionError, setActionError] = useState('')
  const [pending, setPending] = useState('')
  const limit = 25
  const load = useCallback(signal => api.get('/notifications', { params: { unread, page, limit }, signal }), [unread, page])
  const { records, error, reload } = useRecords(load)
  useEffect(() => {
    window.addEventListener('notifications-changed', reload)
    return () => window.removeEventListener('notifications-changed', reload)
  }, [reload])
  const can = permission => permissions?.includes(permission) || permissions?.includes('system.admin')

  async function markRead(item) {
    setPending(item._id)
    setActionError('')
    try {
      await api.patch('/notifications/' + item._id + '/read')
      window.dispatchEvent(new Event('notifications-read'))
      if (unread && records.length === 1 && page > 1) setPage(page - 1)
      else reload()
    } catch (failure) {
      setActionError(failure.message)
    } finally {
      setPending('')
    }
  }

  return <section className="shell narrow page">
    <div className="page-heading"><h1>Notifications</h1>
      <label><input type="checkbox" checked={unread} onChange={event => { setUnread(event.target.checked); setPage(1) }} /> Unread only</label>
    </div>
    <Notice loading={!records} error={actionError || error} retry={error ? reload : undefined} />
    {records?.length === 0 && <p className="message">No notifications on this page.</p>}
    <ul className="notification-list">
      {records?.map(item => <li className="paper" key={item._id}>
        <h2>{item.title}{!item.readAt && <span className="unread-indicator" aria-hidden="true" />}</h2>
        <p>{item.message}</p>
        <p className="muted"><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time></p>
        <div className="button-row">
          {item.reservation && (isCustomer || can('reservations.manage')) && <Link className="text-link" to={can('reservations.manage') ?
            '/staff/reservations?reservation=' + item.reservation : '/stays/' + item.reservation}>Open reservation</Link>}
          {item.maintenanceRequest && <Link className="text-link" to={can('maintenance.manage') ?
            '/staff/maintenance?issue=' + item.maintenanceRequest : '/maintenance/' + item.maintenanceRequest}>Open maintenance request</Link>}
          {!item.readAt && <button className="text-link" disabled={Boolean(pending)} onClick={() => markRead(item)}>Mark as read</button>}
        </div>
      </li>)}
    </ul>
    {(page > 1 || records?.length === limit) && <div className="button-row">
      <button className="button button-outline" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
      <span>Page {page}</span>
      <button className="button button-outline" disabled={records?.length !== limit} onClick={() => setPage(page + 1)}>Next</button>
    </div>}
  </section>
}

export function MaintenanceNotice({ id }) {
  const load = useCallback(signal => api.get('/maintenance/' + id, { signal }), [id])
  const { records, error, reload } = useRecords(load)
  return <section className="paper">
    <Notice loading={!records} error={error} retry={reload} />
    {records && <>
      <h2>{records.title}</h2><p>{records.description}</p>
      <p>Status: <Status value={records.status} /></p>
      {records.resolutionNotes && <p>{records.resolutionNotes}</p>}
    </>}
  </section>
}

