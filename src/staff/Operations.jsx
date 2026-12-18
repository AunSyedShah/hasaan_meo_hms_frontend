import { useCallback, useState } from 'react'
import api, { getAll } from '../api'
import { useLiveRooms } from '../live'
import { localDateTimeInput } from '../stay'
import { DirectoryOptions, Editor, labels, locationTime, Notice, PageTitle, roomLabel, Status, Table, useRecords } from './common'
import { prioritizeLinked } from './linkedRecords'

const housekeeping = {
  title: 'Housekeeping', create: 'Schedule cleaning', singular: 'cleaning task',
  states: { scheduled: ['inProgress', 'completed', 'cancelled'], inProgress: ['completed', 'cancelled'] },
}
const maintenance = {
  title: 'Maintenance', create: 'Report an issue', singular: 'maintenance request',
  states: { open: ['inProgress', 'resolved', 'cancelled'], inProgress: ['resolved', 'cancelled'] },
}

export function Operations({ hotel, panel, linkedRecord, refreshLinked }) {
  const cleaning = panel === 'housekeeping'
  const config = cleaning ? housekeeping : maintenance
  const path = '/' + panel
  const [editor, setEditor] = useState(null)
  const [issueTask, setIssueTask] = useState(null)
  const [message, setMessage] = useState('')
  const load = useCallback(async signal => {
    const directory = '/hotels/' + hotel._id
    const [items, rooms, staff] = await Promise.all([
      getAll(path, { signal, params: { hotel: hotel._id } }),
      getAll(directory + '/room-directory', { signal }),
      getAll(directory + '/staff-directory', { signal }),
    ])
    return { items, rooms, staff }
  }, [hotel._id, path])
  const { records, error, reload } = useRecords(load)
  useLiveRooms(hotel._id, reload)
  const { items = [], rooms = [], staff = [] } = records ?? {}
  const visibleItems = prioritizeLinked(items, linkedRecord)
  const record = editor?.record

  function edit(item) {
    setMessage('')
    setEditor({ record: item })
  }

  async function save({ scheduledFor, assignedTo, ...values }) {
    const input = {
      ...values,
      ...(scheduledFor && { scheduledFor: new Date(scheduledFor).toISOString() }),
      ...(assignedTo !== undefined && assignedTo !== (record?.assignedTo ?? '') && { assignedTo: assignedTo || null }),
    }
    if (record) await api.patch(path + '/' + record._id, input)
    else await api.post(path, input)
    setEditor(null)
    setMessage(cleaning ? 'Cleaning task saved.' : 'Maintenance request saved.')
    reload()
    if (record && record._id === linkedRecord?._id) refreshLinked()
  }

  return (
    <section>
      <PageTitle action={<button className="button button-primary" type="button" disabled={!rooms.length} onClick={() => edit()}>{config.create}</button>}>{config.title}</PageTitle>
      {message && <p className="message staff-success" role="status">{message}</p>}
      <Notice loading={!records} error={error} retry={reload} />
      {issueTask && <Editor key={issueTask._id} title={'Report an issue for room ' + roomLabel(rooms, issueTask.room)}
        onClose={() => setIssueTask(null)} onSave={async values => {
          await api.post('/maintenance', { ...values, room: issueTask.room, housekeepingTask: issueTask._id })
          setIssueTask(null)
          setMessage('Maintenance issue reported.')
        }}>
        <label>Issue title<input name="title" required /></label>
        <label>Description<textarea name="description" required rows="3" /></label>
      </Editor>}
      {editor && <Editor key={record?._id ?? 'new'} title={record ? 'Edit ' + config.singular : config.create}
        onSave={save} onClose={() => setEditor(null)}>
        {!record && <label>Room<select name="room" required defaultValue="">
          <option value="">Choose a room</option><DirectoryOptions records={rooms} label={room => room.number} />
        </select></label>}
        {(!record && !cleaning) && <>
          <label>Issue title<input name="title" required /></label>
          <label className="editor-wide">Description<textarea name="description" rows="3" required /></label>
        </>}
        {cleaning && <>
          <label>Scheduled for (your local time)<input type="datetime-local" name="scheduledFor" required defaultValue={localDateTimeInput(record?.scheduledFor)} /></label>
          <label>Notes<textarea name="notes" rows="2" defaultValue={record?.notes} /></label>
        </>}
        {(cleaning || record) && <label>Assigned to<select name="assignedTo" defaultValue={record?.assignedTo ?? ''}>
          <option value="">Unassigned</option>
          {record?.assignedTo && !staff.some(person => person._id === record.assignedTo) && <option value={record.assignedTo}>Previous assignee</option>}
          <DirectoryOptions records={staff} />
        </select></label>}
        {record && <>
          <label>Status<select name="status" defaultValue={record.status}>
            {[record.status, ...(config.states[record.status] ?? [])].map(value => <option key={value} value={value}>{labels[value]}</option>)}
          </select></label>
          {!cleaning && <label className="editor-wide">Resolution notes<textarea name="resolutionNotes" rows="3" defaultValue={record.resolutionNotes} /></label>}
        </>}
      </Editor>}
      {records && <Table headings={cleaning ? ['Room', 'Scheduled for', 'Assigned to', 'Status', 'Actions'] :
        ['Issue', 'Room', 'Assigned to', 'Status', 'Actions']} empty={cleaning ? 'No cleaning tasks have been scheduled.' : 'No maintenance requests have been reported.'}>
        {visibleItems.length > 0 && visibleItems.map(item => <tr key={item._id}>
          {cleaning ? <>
            <td><strong>{roomLabel(rooms, item.room)}</strong>
              {rooms.find(room => room._id === item.room)?.status && <div><Status value={rooms.find(room => room._id === item.room).status} /></div>}
              {item.notes && <small>{item.notes}</small>}</td>
            <td>{locationTime(item.scheduledFor, hotel.timeZone)}</td>
          </> : <>
            <td><strong>{item.title}</strong><small>{item.description}</small>
              {item._id === linkedRecord?._id && <small>Linked maintenance request</small>}</td><td>{roomLabel(rooms, item.room)}</td>
          </>}
          <td>{staff.find(person => person._id === item.assignedTo)?.fullName ?? (item.assignedTo ? 'Previous assignee' : 'Unassigned')}</td>
          <td><Status value={item.status} /></td>
          <td><div className="table-actions">
            <button type="button" onClick={() => { setIssueTask(null); edit(item) }}>{cleaning ? 'Edit task' : 'Edit request'}</button>
            {cleaning && <button type="button" onClick={() => { setEditor(null); setMessage(''); setIssueTask(item) }}>Report issue</button>}
          </div></td>
        </tr>)}
      </Table>}
    </section>
  )
}
