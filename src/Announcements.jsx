import { useCallback, useEffect, useState } from 'react'
import api, { getAll } from './api'
import { Editor, Notice, PageTitle, Table, useRecords } from './staff/common'

function dateLabel(value) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

export function AnnouncementBanner() {
  const [items, setItems] = useState([])
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const announcements = await getAll('/announcements', { signal: controller.signal })
        if (!controller.signal.aborted) setItems(announcements)
      } catch {
        if (!controller.signal.aborted) setItems(current => current.filter(item => Date.parse(item.endsAt) > Date.now()))
      }
    }
    void load()
    const timer = window.setInterval(load, 60000)
    window.addEventListener('focus', load)
    window.addEventListener('announcements-updated', load)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      window.removeEventListener('focus', load)
      window.removeEventListener('announcements-updated', load)
    }
  }, [])

  if (!items.length) return null
  return <aside className="announcement-banner" aria-label="Scheduled maintenance">
    <div className="shell">{items.map(item => <section key={item._id}>
      <h2>{item.title}</h2>
      <p>{item.message}</p>
      <p className="muted"><time dateTime={item.startsAt}>{dateLabel(item.startsAt)}</time> to <time dateTime={item.endsAt}>{dateLabel(item.endsAt)}</time> (your local time)</p>
    </section>)}</div>
  </aside>
}

export function Announcements() {
  const load = useCallback(signal => getAll('/announcements', { signal }), [])
  const { records, error, reload } = useRecords(load)
  const [editor, setEditor] = useState(null)
  const [message, setMessage] = useState('')

  async function save({ startsAt, endsAt, ...values }) {
    if (editor._id) {
      await api.delete('/announcements/' + editor._id)
      setMessage('Notice withdrawn.')
    } else {
      const start = new Date(startsAt)
      const end = new Date(endsAt)
      if (start <= new Date() || end <= start) throw new Error('Choose a future start and an end time after it.')
      await api.post('/announcements', { ...values, startsAt: start.toISOString(), endsAt: end.toISOString() })
      setMessage('Notice published.')
    }
    setEditor(null)
    reload()
    window.dispatchEvent(new Event('announcements-updated'))
  }

  return <section>
    <PageTitle action={<button className="button button-primary" onClick={() => setEditor({})}>Publish a notice</button>}>Maintenance notices</PageTitle>
    <Notice error={error} loading={!records} retry={reload} />
    {message && <p className="message" role="status">{message}</p>}
    {editor && <Editor title={editor._id ? 'Withdraw maintenance notice' : 'Publish maintenance notice'}
      submit={editor._id ? 'Withdraw notice' : 'Publish notice'} onSave={save} onClose={() => setEditor(null)}>
      {editor._id ? <p className="editor-wide">Withdraw {editor.title} from the public site?</p> : <>
        <label>Title<input name="title" required maxLength={120} /></label>
        <label className="editor-wide">Public message<textarea name="message" rows="3" required maxLength={2000} /></label>
        <label>Starts (your local time)<input type="datetime-local" name="startsAt" required /></label>
        <label>Ends (your local time)<input type="datetime-local" name="endsAt" required /></label>
      </>}
    </Editor>}
    {records && <Table headings={['Notice', 'Starts', 'Ends', 'Actions']} empty="No current or upcoming notices.">
      {records.length > 0 && records.map(item => <tr key={item._id}>
        <td>{item.title}<small>{item.message}</small></td><td>{dateLabel(item.startsAt)}</td><td>{dateLabel(item.endsAt)}</td>
        <td><div className="table-actions"><button onClick={() => setEditor(item)}>Withdraw {item.title}</button></div></td>
      </tr>)}
    </Table>}
  </section>
}

