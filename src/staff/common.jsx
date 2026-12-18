import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { currencyDigits } from '../stay'

export const labels = {
  pending: 'Pending', confirmed: 'Confirmed', checkedIn: 'Checked in', checkedOut: 'Checked out',
  cancelled: 'Cancelled', noShow: 'No-show', occupied: 'Occupied', cleaning: 'Cleaning',
  maintenance: 'Maintenance', available: 'Available', scheduled: 'Scheduled', completed: 'Completed',
  inProgress: 'In progress', open: 'Open', resolved: 'Resolved', requested: 'Requested',
  active: 'Active', inactive: 'Inactive',
}

export function useRecords(load) {
  const [records, setRecords] = useState(null)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const reload = useCallback(() => { setError(''); setRefresh(value => value + 1) }, [])
  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal).then(result => {
      if (!controller.signal.aborted) {
        setRecords(result)
        setError('')
      }
    }).catch(error => {
      if (!controller.signal.aborted) setError(error.message)
    })
    return () => controller.abort()
  }, [load, refresh])
  return { records, error, reload }
}

export function Notice({ error, loading, retry }) {
  if (error) return <div className="message error" role="alert">{error}{retry && <> <button type="button" className="text-link" onClick={retry}>Retry</button></>}</div>
  return loading && <p className="message" role="status">Loading…</p>
}

export function Status({ value }) {
  return <span className={'status status-' + value}>{labels[value] ?? value}</span>
}

export function PageTitle({ children, action }) {
  return <div className="staff-title"><h1>{children}</h1>{action}</div>
}

export function Table({ headings, children, empty }) {
  return (
    <div className="staff-table-box">
      <table className="staff-table">
        <thead><tr>{headings.map(heading => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
        <tbody>{children || <tr><td colSpan={headings.length} className="muted">{empty}</td></tr>}</tbody>
      </table>
    </div>
  )
}

export function Editor({ title, onClose, onSave, children, submit = 'Save', autoFocus = true }) {
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const heading = useRef(null)
  const titleId = useId()

  useEffect(() => {
    if (!autoFocus) return
    const trigger = document.activeElement
    heading.current.focus()
    return () => {
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus()
    }
  }, [autoFocus])

  async function handleSubmit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setError('')
    setSaving(true)
    try {
      await onSave(Object.fromEntries(form), form)
    } catch (error) {
      setError(error.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="staff-editor" aria-labelledby={titleId}>
      <h2 id={titleId} ref={heading} tabIndex={-1}>{title}</h2>
      <form onSubmit={handleSubmit}>
        <fieldset disabled={saving}>
          <div className="editor-grid">{children}</div>
          <Notice error={error} />
          <div className="button-row">
            <button className="button button-primary">{saving ? 'Saving…' : submit}</button>
            {onClose && <button className="button button-outline" type="button" onClick={onClose}>Close</button>}
          </div>
        </fieldset>
      </form>
    </section>
  )
}

export function DirectoryOptions({ records, label = item => item.fullName }) {
  return records.map(item => <option key={item._id} value={item._id}>{label(item)}</option>)
}

export function MoneyField({ label, name, currency, amount, required }) {
  const digits = currencyDigits(currency)
  const scale = 10 ** digits
  return <label>{label} ({currency})<input name={name} type="number" min="0" step={1 / scale}
    required={required} defaultValue={amount == null ? '' : (amount / scale).toFixed(digits)} /></label>
}

export function minorAmount(value, currency) {
  const amount = Math.round(Number(value) * 10 ** currencyDigits(currency))
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('Enter a valid amount for this currency.')
  return amount
}

export function heldDate(value) {
  return value?.slice(0, 10) ?? ''
}

export function locationTime(value, timeZone) {
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(value))
}

export function roomLabel(rooms, id) {
  if (!id) return 'Unassigned'
  return rooms.find(room => room._id === id)?.number ?? 'Room unavailable'
}

