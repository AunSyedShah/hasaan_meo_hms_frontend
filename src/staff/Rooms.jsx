import { useCallback, useState } from 'react'
import api, { getAll } from '../api'
import { useLiveRooms } from '../live'
import { price } from '../stay'
import { DirectoryOptions, Editor, labels, minorAmount, MoneyField, Notice, PageTitle, Status, Table, useRecords } from './common'

const RoomFields = ({ record, types, currency }) => (
  <>
    <label>Room number<input name="number" required defaultValue={record?.number} /></label>
    <label>Floor<input name="floor" defaultValue={record?.floor} /></label>
    <label>Room type<select name="roomType" required defaultValue={record?.roomType ?? ''}>
      <option value="">Choose a room type</option>
      <DirectoryOptions records={types.filter(type => type.isActive || type._id === record?.roomType)} label={type => type.name} />
    </select></label>
    <MoneyField label="Rate override" name="nightlyRateOverrideMinor" currency={currency} amount={record?.nightlyRateOverrideMinor} />
    {record && <label>Status<select name="status" defaultValue={record.status}>
      {(record.status === 'occupied' ? ['occupied'] : ['available', 'cleaning', 'maintenance']).map(value => <option key={value} value={value}>{labels[value]}</option>)}
    </select></label>}
  </>
)

const TypeFields = ({ record, currency }) => (
  <>
    <label>Name<input name="name" required defaultValue={record?.name} /></label>
    <label>Capacity<input name="capacity" required type="number" min="1" defaultValue={record?.capacity} /></label>
    <MoneyField label="Nightly rate" name="nightlyRateMinor" currency={currency} amount={record?.nightlyRateMinor} required />
    <label>Availability<select name="isActive" defaultValue={String(record?.isActive ?? true)}>
      <option value="true">Active</option><option value="false">Inactive</option>
    </select></label>
    <label className="editor-wide">Description<textarea name="description" rows="2" defaultValue={record?.description} /></label>
  </>
)

export function Rooms({ hotel, can }) {
  const [editor, setEditor] = useState(null)
  const [message, setMessage] = useState('')
  const editable = can('rooms.manage')
  const load = useCallback(async signal => {
    const options = { signal, params: { hotel: hotel._id } }
    const [rooms, types] = await Promise.all([
      getAll('/rooms', options),
      getAll('/room-types/manage', options),
    ])
    return { rooms, types }
  }, [hotel._id])
  const { records, error, reload } = useRecords(load)
  useLiveRooms(hotel._id, reload)
  const { rooms = [], types = [] } = records ?? {}
  const selected = editor?.record

  function edit(kind, record) {
    setMessage('')
    setEditor({ kind, record })
  }

  async function save(input) {
    const type = editor.kind === 'type'
    const path = type ? '/room-types' : '/rooms'
    const { nightlyRateOverrideMinor, ...roomFields } = input
    const fields = type ? {
      ...input, capacity: Number(input.capacity), nightlyRateMinor: minorAmount(input.nightlyRateMinor, hotel.currency), isActive: input.isActive === 'true',
    } : {
      ...roomFields,
      ...(nightlyRateOverrideMinor !== '' && { nightlyRateOverrideMinor: minorAmount(nightlyRateOverrideMinor, hotel.currency) }),
      ...(nightlyRateOverrideMinor === '' && selected?.nightlyRateOverrideMinor != null && { nightlyRateOverrideMinor: null }),
    }
    if (selected) await api.patch(path + '/' + selected._id, fields)
    else await api.post(path, { ...fields, hotel: hotel._id })
    setEditor(null)
    setMessage(type ? 'Room type saved.' : 'Room saved.')
    reload()
  }

  return (
    <section>
      <PageTitle action={editable && hotel.isActive && <div className="button-row">
        <button className="button button-outline" type="button" onClick={() => edit('type')}>New room type</button>
        <button className="button button-primary" type="button" disabled={!types.some(type => type.isActive)} onClick={() => edit('room')}>New room</button>
      </div>}>Room inventory</PageTitle>
      {message && <p className="message staff-success" role="status">{message}</p>}
      <Notice error={error} loading={!records} retry={reload} />
      {editor && <Editor key={editor.kind + (selected?._id ?? '')}
        title={(selected ? 'Edit ' : 'New ') + (editor.kind === 'type' ? 'room type' : 'room')}
        onSave={save} onClose={() => setEditor(null)}>
        {editor.kind === 'type' ? <TypeFields record={selected} currency={hotel.currency} /> :
          <RoomFields record={selected} types={types} currency={hotel.currency} />}
      </Editor>}
      {records && <>
        <Table headings={['Room', 'Type', 'Floor', 'Nightly rate', 'Status', ...(editable ? ['Actions'] : [])]} empty="No rooms have been added.">
          {rooms.length > 0 && rooms.map(room => {
            const type = types.find(item => item._id === room.roomType)
            const rate = room.nightlyRateOverrideMinor ?? type?.nightlyRateMinor
            return <tr key={room._id}>
              <td><strong>{room.number}</strong></td><td>{type?.name ?? '—'}</td><td>{room.floor || '—'}</td>
              <td>{rate === undefined ? '—' : price(rate, hotel.currency)}</td><td><Status value={room.status} /></td>
              {editable && <td><div className="table-actions"><button type="button" onClick={() => edit('room', room)}>Edit room</button></div></td>}
            </tr>
          })}
        </Table>
        {(editable || types.length > 0) && <>
          <h2 className="staff-subtitle">Room types</h2>
          <Table headings={['Type', 'Capacity', 'Nightly rate', 'Availability', ...(editable ? ['Actions'] : [])]} empty="No room types have been added.">
            {types.length > 0 && types.map(type => <tr key={type._id}>
              <td><strong>{type.name}</strong></td><td>{type.capacity}</td><td>{price(type.nightlyRateMinor, hotel.currency)}</td>
              <td><Status value={type.isActive ? 'active' : 'inactive'} /></td>
              {editable && <td><div className="table-actions"><button type="button" onClick={() => edit('type', type)}>Edit type</button></div></td>}
            </tr>)}
          </Table>
        </>}
      </>}
    </section>
  )
}
