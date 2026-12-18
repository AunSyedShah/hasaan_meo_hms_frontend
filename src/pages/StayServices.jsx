import { useCallback, useState } from 'react'
import api, { getAll } from '../api'
import { useNotificationRefresh } from '../live'
import { price } from '../stay'
import { DirectoryOptions, Editor, locationTime, Notice, Status, Table, useRecords } from '../staff/common'

export function GuestServices({ stay, currency }) {
  const [editor, setEditor] = useState(false)
  const active = ['pending', 'confirmed', 'checkedIn'].includes(stay.status)
  const load = useCallback(async signal => {
    const [requests, services] = await Promise.all([
      getAll('/service-requests', { signal, params: { reservation: stay._id } }),
      active ? getAll('/services', { signal, params: { hotel: stay.hotel } }).catch(error => {
        if (error.cause?.response?.status === 404) return []
        throw error
      }) : [],
    ])
    return { requests, services }
  }, [stay._id, stay.hotel, active])
  const { records, error, reload } = useRecords(load)
  useNotificationRefresh(reload, { reservation: stay._id })
  const [message, setMessage] = useState('')

  return <section className="paper stay-section">
    <h2>Service requests</h2>
    <Notice error={error} loading={!records} retry={reload} />
    {message && <p role="status">{message}</p>}
    {active && Boolean(records?.services.length) && <button className="button button-outline" onClick={() => setEditor(true)}>Request a service</button>}
    {active && records?.services.length === 0 && <p>No services are available to request.</p>}
    {active && editor && <Editor title="Request a service" onClose={() => setEditor(false)} onSave={async ({ quantity, requestedFor, ...values }) => {
      await api.post('/service-requests', { ...values, reservation: stay._id, quantity: Number(quantity),
        ...(requestedFor && { requestedFor: new Date(requestedFor).toISOString() }) })
      setEditor(false)
      setMessage('Service requested.')
      reload()
    }}>
      <label>Service<select name="service" required defaultValue="">
        <option value="">Choose a service</option>
        <DirectoryOptions records={records.services} label={item => currency ? item.name + ' · ' + price(item.priceMinor, currency) : item.name} />
      </select></label>
      <label>Quantity<input name="quantity" type="number" min="1" defaultValue="1" required /></label>
      <label>Requested for (your local time)<input name="requestedFor" type="datetime-local" /></label>
      <label>Notes<textarea name="notes" rows="2" /></label>
    </Editor>}
    {records && <Table headings={['Service', 'Quantity', 'Requested for (your local time)', 'Status']} empty="No service requests for this stay.">
      {records.requests.length > 0 && records.requests.map(item => <tr key={item._id}>
        <td>{item.serviceName}</td><td>{item.quantity}</td>
        <td>{item.requestedFor ? <time dateTime={item.requestedFor}>{locationTime(item.requestedFor)}</time> : '—'}</td>
        <td><Status value={item.status} /></td>
      </tr>)}
    </Table>}
  </section>
}

export function GuestMaintenance({ stay }) {
  const [editor, setEditor] = useState(false)
  const [message, setMessage] = useState('')
  const load = useCallback(async signal => {
    const items = await getAll('/maintenance', { signal })
    // A room can be assigned to the same guest on a later visit.
    const start = Date.parse(stay.checkedInAt)
    const end = stay.checkedOutAt ? Date.parse(stay.checkedOutAt) : Infinity
    return items.filter(item => item.room === stay.room && Date.parse(item.createdAt) >= start && Date.parse(item.createdAt) <= end)
  }, [stay.room, stay.checkedInAt, stay.checkedOutAt])
  const { records, error, reload } = useRecords(load)
  useNotificationRefresh(reload, { maintenance: true })

  return <section className="paper stay-section">
    <h2>Room issues</h2>
    <Notice error={error} loading={!records} retry={reload} />
    {message && <p role="status">{message}</p>}
    {stay.status === 'checkedIn' && <button className="button button-outline" onClick={() => setEditor(true)}>Report a room issue</button>}
    {stay.status === 'checkedIn' && editor && <Editor title="Report a room issue" onClose={() => setEditor(false)} onSave={async values => {
      await api.post('/maintenance', { ...values, room: stay.room })
      setEditor(false)
      setMessage('Your issue was reported.')
      reload()
    }}>
      <label>Issue title<input name="title" required /></label>
      <label>Description<textarea name="description" required rows="3" /></label>
    </Editor>}
    {records && <Table headings={['Issue', 'Status']} empty="No room issues reported for this stay.">
      {records.length > 0 && records.map(item => <tr key={item._id}>
        <td>{item.title}<small>{item.resolutionNotes || item.description}</small></td><td><Status value={item.status} /></td>
      </tr>)}
    </Table>}
  </section>
}

export function GuestFeedback({ reservation }) {
  const load = useCallback(signal => getAll('/feedback', { signal, params: { reservation } }), [reservation])
  const { records, error, reload } = useRecords(load)
  const [submitted, setSubmitted] = useState(false)
  const review = records?.[0]

  return <section className="paper stay-section">
    <h2>Stay feedback</h2>
    <Notice error={error} loading={!records} retry={reload} />
    {submitted && <p role="status">Thank you for your feedback.</p>}
    {review && <><p>Rating {review.rating} out of 5</p>{review.comments && <p>{review.comments}</p>}</>}
    {records?.length === 0 && !submitted && <Editor title="Rate your stay" submit="Submit feedback" autoFocus={false} onSave={async ({ rating, comments }) => {
      await api.post('/feedback', { reservation, rating: Number(rating), comments })
      setSubmitted(true)
      reload()
    }}>
      <label>Rating<select name="rating" required defaultValue="">
        <option value="">Choose a rating</option>{[5, 4, 3, 2, 1].map(value => <option key={value} value={value}>{value} out of 5</option>)}
      </select></label>
      <label>Comments<textarea name="comments" rows="3" /></label>
    </Editor>}
  </section>
}

