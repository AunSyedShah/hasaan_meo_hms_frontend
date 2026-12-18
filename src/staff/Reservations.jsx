import { useCallback, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import api, { getAll } from '../api'
import { useLiveRooms } from '../live'
import { displayDate, hotelDate, nextDate, price } from '../stay'
import { DirectoryOptions, Editor, heldDate, labels, Notice, PageTitle, roomLabel, Status, Table, useRecords } from './common'
import { prioritizeLinked } from './linkedRecords'
import { PortalCredentials } from './PortalCredentials'

const actions = {
  'check-in': 'Check in', 'check-out': 'Check out', cancel: 'Cancel reservation', 'no-show': 'Mark no-show',
}

function ReservationFields({ record, guests, types, rooms, hotel, initialGuest }) {
  const [typeId, setType] = useState(record?.roomType ?? '')
  const [guestId, setGuest] = useState(initialGuest ?? '')
  const [checkInDate, setCheckInDate] = useState(heldDate(record?.checkInDate) || hotelDate(hotel.timeZone))
  const [checkOutDate, setCheckOutDate] = useState(heldDate(record?.checkOutDate) || hotelDate(hotel.timeZone, 1))
  const [availability, setAvailability] = useState(null)
  const [checking, setChecking] = useState(false)
  const query = { hotel: hotel._id, roomType: typeId, checkInDate, checkOutDate, includeRooms: true,
    ...(record && { excludeReservation: record._id }) }
  const queryKey = new URLSearchParams(query).toString()
  const result = availability?.key === queryKey ? availability.result : null
  const matchingRooms = result?.rooms ?? rooms.filter(room => room.roomType === typeId && room.status !== 'maintenance')

  async function checkAvailability() {
    setChecking(true)
    try {
      const data = await api.get('/rooms/availability', { params: query })
      setAvailability({ key: queryKey, result: data })
    } catch (error) {
      setAvailability({ key: queryKey, error: error.message })
    } finally {
      setChecking(false)
    }
  }
  return (
    <>
      {!record && <>
        <label>Guest<select name="guest" required value={guestId} onChange={event => setGuest(event.target.value)}>
          <option value="">Choose a guest</option><DirectoryOptions records={guests} />
        </select></label>
        <label>Room type<select name="roomType" required value={typeId} onChange={event => setType(event.target.value)}>
          <option value="">Choose a room type</option><DirectoryOptions records={types} label={item => item.name} />
        </select></label>
      </>}
      <label>Check-in<input name="checkInDate" required type="date" min={hotelDate(hotel.timeZone)}
        value={checkInDate} onChange={event => setCheckInDate(event.target.value)} /></label>
      <label>Check-out<input name="checkOutDate" required type="date"
        min={checkInDate ? nextDate(checkInDate) : undefined} value={checkOutDate} onChange={event => setCheckOutDate(event.target.value)} /></label>
      <label>Guests<input name="guestCount" required type="number" min="1" defaultValue={record?.guestCount ?? 1} /></label>
      <label>Assigned room<select key={typeId + (result ? queryKey : '')} name="room" defaultValue={record?.room ?? ''}>
        <option value="">Assign later</option>
        <DirectoryOptions records={matchingRooms} label={room => room.number} />
      </select></label>
      <div className="editor-wide">
        <button className="button button-outline" type="button" disabled={checking || !typeId || !checkInDate || checkOutDate <= checkInDate}
          onClick={checkAvailability}>{checking ? 'Checking…' : 'Check availability'}</button>
        <Notice error={availability?.key === queryKey ? availability.error : undefined} />
        {result && <p role="status">{result.available} rooms available for these dates.</p>}
      </div>
    </>
  )
}

export function Reservations({ hotel, can, linkedRecord, refreshLinked }) {
  const [params] = useSearchParams()
  const [editor, setEditor] = useState(() => params.get('checkout') === '1' && linkedRecord?.status === 'checkedIn' ?
    { kind: 'check-out', record: linkedRecord } : null)
  const [checkoutBlock, setCheckoutBlock] = useState(null)
  const [walkIn, setWalkIn] = useState(null)
  const [portalOpen, setPortalOpen] = useState(false)
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(1)
  const limit = 25
  const [message, setMessage] = useState('')
  const load = useCallback(async signal => {
    const options = { signal, params: { hotel: hotel._id } }
    const [stays, guests, rooms, types] = await Promise.all([
      api.get('/reservations', { signal, params: { ...options.params, page, limit, ...(filter && { status: filter }) } }),
      getAll('/hotels/' + hotel._id + '/guest-directory', { signal }),
      getAll('/hotels/' + hotel._id + '/room-directory', { signal }),
      hotel.isActive ? getAll('/room-types', options) : Promise.resolve([]),
    ])
    return { stays, guests, rooms, types }
  }, [hotel._id, hotel.isActive, page, filter])
  const { records, error, reload } = useRecords(load)
  useLiveRooms(hotel._id, reload)
  const { stays = [], guests = [], rooms = [], types = [] } = records ?? {}
  const visibleStays = prioritizeLinked(stays, linkedRecord)

  function start(kind, record, initialGuest) {
    setMessage('')
    setCheckoutBlock(null)
    setWalkIn(null)
    setPortalOpen(false)
    setEditor({ kind, record, initialGuest })
  }

  async function save(form) {
    const { kind, record } = editor
    if (kind === 'guest') {
      const { offerPortal, ...profile } = form
      const guest = await api.post('/guests', { ...profile, hotel: hotel._id })
      reload()
      start('new', undefined, guest._id)
      setWalkIn({ guest, issued: false })
      setPortalOpen(Boolean(offerPortal))
      return
    }
    if (kind === 'new' || kind === 'edit') {
      const { room, ...values } = form
      const payload = { ...values, guestCount: Number(values.guestCount) }
      if (kind === 'new') await api.post('/reservations', { ...payload, hotel: hotel._id, ...(room && { room }) })
      else await api.patch('/reservations/' + record._id, { ...payload, room: room || null })
      setMessage(kind === 'new' ? 'Reservation created.' : 'Reservation updated.')
    } else {
      const payload = kind === 'check-in' ? { keysIssued: Number(form.keysIssued), ...(form.room && { room: form.room }) } : undefined
      setCheckoutBlock(null)
      let result
      try {
        result = await api.post('/reservations/' + record._id + '/' + kind, payload)
      } catch (failure) {
        const details = failure.cause?.response?.data?.details
        if (kind !== 'check-out' || details?.code !== 'outstanding_service_requests') throw failure
        setCheckoutBlock({ message: failure.message, requests: details.requests })
        return
      }
      const room = result.room && roomLabel(rooms, result.room)
      const messages = {
        'check-in': ['Guest checked in.', room && 'Room ' + room + '.', result.keysIssued > 0 && result.keysIssued +
          (result.keysIssued === 1 ? ' key issued' : ' keys issued') +
          (result.keyBatch?.reference ? ' (reference ' + result.keyBatch.reference + ')' : '') + '.'].filter(Boolean).join(' '),
        'check-out': result.invoice ? 'Guest checked out. Invoice total ' + price(result.invoice.totalMinor, result.invoice.currency) + '.' : 'Guest checked out.',
        cancel: 'Reservation cancelled.',
        'no-show': 'Reservation marked as no-show.',
      }
      setMessage(messages[kind])
    }
    setEditor(null)
    setWalkIn(null)
    setPortalOpen(false)
    reload()
    if (record && record._id === linkedRecord?._id) refreshLinked()
  }

  return (
    <section>
      <PageTitle action={hotel.isActive && <div className="button-row">
        {can('guests.manage') && <button className="button button-outline" type="button" onClick={() => start('guest')}>New guest</button>}
        <button className="button button-primary" type="button" disabled={!records || !guests.length || !types.length}
          onClick={() => start('new')}>New reservation</button>
      </div>}>Reservations</PageTitle>
      {message && <p className="message staff-success" role="status">{message}</p>}
      <Notice error={error} loading={!records} retry={reload} />
      {walkIn && portalOpen && <PortalCredentials guest={walkIn.guest} hotel={hotel} reissue={walkIn.issued}
        onClose={() => setPortalOpen(false)} onIssued={() => setWalkIn(previous => ({ ...previous, issued: true }))} />}
      {editor && <Editor key={editor.kind + (editor.record?._id ?? '')}
        autoFocus={!portalOpen}
        title={editor.kind === 'guest' ? 'New walk-in guest' : editor.kind === 'new' ? 'New reservation' :
          editor.kind === 'edit' ? 'Edit reservation' : actions[editor.kind]}
        submit={editor.kind === 'guest' ? 'Save guest' : actions[editor.kind]}
        onSave={save} onClose={() => { setEditor(null); setCheckoutBlock(null); setWalkIn(null); setPortalOpen(false) }}>
        {editor.kind === 'guest' && <>
          <label>Full name<input name="fullName" required /></label>
          <label>Email<input name="email" type="email" /></label>
          <label>Phone<input name="phone" type="tel" /></label>
          <label className="editor-wide"><input type="checkbox" name="offerPortal" /> Set up portal credentials after saving</label>
        </>}
        {editor.kind === 'new' && walkIn && !portalOpen && <div className="editor-wide">
          <button className="button button-outline" type="button" onClick={() => setPortalOpen(true)}>
            {walkIn.issued ? 'Reissue temporary credentials' : 'Print portal credentials'}
          </button>
        </div>}
        {['new', 'edit'].includes(editor.kind) && <ReservationFields record={editor.record} guests={guests}
          types={types} rooms={rooms} hotel={hotel} initialGuest={editor.initialGuest} />}
        {editor.kind === 'check-in' && <>
          <label>Room<select name="room" defaultValue="">
            <option value="">Use assigned room or allocate automatically</option>
            <DirectoryOptions records={rooms.filter(room => room.roomType === editor.record.roomType && room.status === 'available')}
              label={room => room.number} />
          </select></label>
          <label>Keys issued<input name="keysIssued" type="number" min="0" required defaultValue="1" /></label>
        </>}
        {editor.record && !['edit', 'check-in'].includes(editor.kind) && <p className="editor-wide">
          {actions[editor.kind]} for reservation <strong>{editor.record.confirmationCode}</strong>?
        </p>}
        {editor.kind === 'check-out' && checkoutBlock && <div className="editor-wide message error" role="alert">
          <p>{checkoutBlock.message}</p>
          <ul>{checkoutBlock.requests.map(request => <li key={request.id}>{request.name} ({labels[request.status] ?? request.status})</li>)}</ul>
          {can('services.manage') ? <Link className="text-link" to={'/staff/services?' + new URLSearchParams({
            hotel: hotel._id, reservation: editor.record._id, checkout: '1',
          })}>Open service requests</Link> : <p>Ask Guest Services to complete or cancel these requests, then retry checkout.</p>}
        </div>}
      </Editor>}
      {records && <>
        <label className="staff-filter">Filter by status<select value={filter} onChange={event => { setFilter(event.target.value); setPage(1) }}>
          <option value="">All statuses</option>
          {['pending', 'confirmed', 'checkedIn', 'checkedOut', 'cancelled', 'noShow'].map(value => <option key={value} value={value}>{labels[value]}</option>)}
        </select></label>
        <Table headings={['Guest', 'Stay', 'Room', 'Status', 'Actions']} empty="No reservations match this view.">
          {visibleStays.length > 0 && visibleStays.map(stay => (
            <tr key={stay._id}>
              <td><strong>{guests.find(guest => guest._id === stay.guest)?.fullName ?? 'Guest'}</strong><small>{stay.confirmationCode}</small>
                {stay._id === linkedRecord?._id && <small>Linked reservation</small>}</td>
              <td>{displayDate(stay.checkInDate)} – {displayDate(stay.checkOutDate)}<small>{stay.guestCount} {stay.guestCount === 1 ? 'guest' : 'guests'}</small></td>
              <td>{roomLabel(rooms, stay.room)}<small>{stay.roomTypeName ?? types.find(type => type._id === stay.roomType)?.name}</small></td>
              <td><Status value={stay.status} /></td>
              <td><div className="table-actions">
                {['pending', 'confirmed'].includes(stay.status) && <>
                  <button type="button" onClick={() => start('edit', stay)}>Edit</button>
                  <button type="button" onClick={() => start('cancel', stay)}>Cancel</button>
                </>}
                {stay.status === 'confirmed' && <>
                  {heldDate(stay.checkInDate) <= hotelDate(hotel.timeZone) && heldDate(stay.checkOutDate) > hotelDate(hotel.timeZone) &&
                    <button type="button" onClick={() => start('check-in', stay)}>Check in</button>}
                  {heldDate(stay.checkInDate) < hotelDate(hotel.timeZone) &&
                    <button type="button" onClick={() => start('no-show', stay)}>No-show</button>}
                </>}
                {stay.status === 'checkedIn' && <button type="button" onClick={() => start('check-out', stay)}>Check out</button>}
              </div></td>
            </tr>
          ))}
        </Table>
        {(page > 1 || stays.length === limit) && <div className="button-row staff-pagination">
          <button className="button button-outline" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page}</span>
          <button className="button button-outline" disabled={stays.length !== limit} onClick={() => setPage(page + 1)}>Next</button>
        </div>}
      </>}
    </section>
  )
}
