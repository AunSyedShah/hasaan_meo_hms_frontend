import { useCallback, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import api, { getAll } from '../api'
import { displayDate, localDateTimeInput, price } from '../stay'
import { DirectoryOptions, Editor, labels, locationTime, minorAmount, MoneyField, Notice, PageTitle, Status, Table, useRecords } from './common'

const transitions = { requested: ['inProgress', 'completed', 'cancelled'], inProgress: ['completed', 'cancelled'] }

export function Services({ hotel, can }) {
  const [params, setParams] = useSearchParams()
  const selection = params.get('reservation')
  const [editor, setEditor] = useState(null)
  const [message, setMessage] = useState('')
  const load = useCallback(async signal => {
    const options = { signal, params: { hotel: hotel._id } }
    const [stays, services, staff] = await Promise.all([
      getAll('/reservations/service-stays', options),
      getAll('/services/manage', options),
      getAll('/hotels/' + hotel._id + '/staff-directory', { signal }),
    ])
    return { stays, services, staff }
  }, [hotel._id])
  const { records, error, reload } = useRecords(load)
  const stay = selection ? records?.stays.find(item => item._id === selection) : records?.stays[0]
  const returnToCheckout = selection && params.get('checkout') === '1' && can('reservations.manage')

  return (
    <section>
      <PageTitle action={hotel.isActive && <button className="button button-outline" type="button" onClick={() => { setEditor({}); setMessage('') }}>New service</button>}>Service requests</PageTitle>
      {returnToCheckout && <Link className="text-link" to={'/staff/reservations?' + new URLSearchParams({
        hotel: hotel._id, reservation: selection, checkout: '1',
      })}>Back to checkout</Link>}
      {message && <p className="message staff-success" role="status">{message}</p>}
      <Notice error={error} loading={!records} retry={reload} />
      {editor && <Editor key={editor._id ?? 'new'} title={editor._id ? 'Edit service' : 'New service'} onClose={() => setEditor(null)} onSave={async ({ isActive, ...values }) => {
        const input = { ...values, isActive: isActive === 'true', priceMinor: minorAmount(values.priceMinor, hotel.currency) }
        if (editor._id) await api.patch('/services/' + editor._id, input)
        else await api.post('/services', { ...input, hotel: hotel._id })
        reload()
        setEditor(null)
        setMessage('Service saved.')
      }}>
        <label>Name<input name="name" required defaultValue={editor.name} /></label>
        <MoneyField label="Price" name="priceMinor" currency={hotel.currency} amount={editor.priceMinor} required />
        <label>Status<select name="isActive" defaultValue={String(editor.isActive ?? true)}>
          <option value="true">Active</option><option value="false">Inactive</option>
        </select></label>
        <label className="editor-wide">Description<textarea name="description" rows="2" defaultValue={editor.description} /></label>
      </Editor>}
      {records && <>
        <label className="staff-filter">Reservation<select value={stay?._id ?? ''}
          onChange={event => setParams({ hotel: hotel._id, reservation: event.target.value })} disabled={!records.stays.length}>
          {!stay && <option value="">{records.stays.length ? 'Choose a reservation' : 'No reservations'}</option>}
          <DirectoryOptions records={records.stays} label={item =>
            item.confirmationCode + ' · ' + displayDate(item.checkInDate) + ' · ' + labels[item.status]} />
        </select></label>
        {stay && <RequestList key={stay._id} stay={stay} services={records.services} staff={records.staff} hotel={hotel} />}
        {!stay && <p className="message">{selection ? 'The linked reservation is unavailable in this hotel.' : 'Service requests can be added after a reservation is created.'}</p>}
        <h2>Service catalog</h2>
        <Table headings={['Service', 'Price', 'Status', 'Actions']} empty="No catalog services have been created.">
          {records.services.length > 0 && records.services.map(service => <tr key={service._id}>
            <td>{service.name}{service.description && <small>{service.description}</small>}</td>
            <td>{price(service.priceMinor, hotel.currency)}</td><td><Status value={service.isActive ? 'active' : 'inactive'} /></td>
            <td><div className="table-actions"><button onClick={() => { setEditor(service); setMessage('') }}>Edit {service.name}</button></div></td>
          </tr>)}
        </Table>
      </>}
    </section>
  )
}

function RequestList({ stay, services, staff, hotel }) {
  const [editor, setEditor] = useState(null)
  const [message, setMessage] = useState('')
  const load = useCallback(signal => getAll('/service-requests', { signal, params: { reservation: stay._id } }), [stay._id])
  const { records, error, reload } = useRecords(load)
  const record = editor?.record
  const requestedLocal = localDateTimeInput(record?.requestedFor)
  const active = ['pending', 'confirmed', 'checkedIn'].includes(stay.status)
  const availableServices = services.filter(item => item.isActive)

  async function save({ service, quantity, assignedTo, requestedFor, ...input }) {
    if (requestedFor !== requestedLocal) input.requestedFor = requestedFor ? new Date(requestedFor).toISOString() : null
    if (record) {
      await api.patch('/service-requests/' + record._id, {
        ...input, ...(assignedTo !== (record.assignedTo ?? '') && { assignedTo: assignedTo || null }),
      })
    } else {
      await api.post('/service-requests', { ...input, reservation: stay._id, service, quantity: Number(quantity) })
    }
    setEditor(null)
    setMessage('Service request saved.')
    reload()
  }

  return <>
    {active && <button type="button" className="button button-primary staff-add" disabled={!availableServices.length}
      onClick={() => { setEditor({}); setMessage('') }}>Add request</button>}
    {message && <p className="message staff-success" role="status">{message}</p>}
    <Notice loading={!records} error={error} retry={reload} />
    {editor && <Editor key={record?._id ?? 'new'} title={record ? 'Edit service request' : 'New service request'}
      onSave={save} onClose={() => setEditor(null)}>
      {!record && <>
        <label>Service<select name="service" required defaultValue="">
          <option value="">Choose a service</option><DirectoryOptions records={availableServices} label={item => item.name} />
        </select></label>
        <label>Quantity<input name="quantity" type="number" min="1" required defaultValue="1" /></label>
      </>}
      {record && <>
        <label>Status<select name="status" defaultValue={record.status}>
          {[record.status, ...(transitions[record.status] ?? [])].map(value => <option key={value} value={value}>{labels[value]}</option>)}
        </select></label>
        <label>Assigned to<select name="assignedTo" defaultValue={record.assignedTo ?? ''}>
          <option value="">Unassigned</option>
          {record.assignedTo && !staff.some(person => person._id === record.assignedTo) && <option value={record.assignedTo}>Previous assignee</option>}
          <DirectoryOptions records={staff} />
        </select></label>
      </>}
      <label>Requested for (your local time)<input type="datetime-local" name="requestedFor" defaultValue={requestedLocal} /></label>
      <label className="editor-wide">Notes<textarea name="notes" rows="2" defaultValue={record?.notes} /></label>
    </Editor>}
    {records && <Table headings={['Service', 'Quantity', 'Amount', 'Requested for (hotel time)', 'Status', ...(active ? ['Actions'] : [])]} empty="No services have been requested for this reservation.">
      {records.length > 0 && records.map(item => <tr key={item._id}>
        <td><strong>{item.serviceName ?? services.find(service => service._id === item.service)?.name ?? 'Service'}</strong>{item.notes && <small>{item.notes}</small>}</td>
        <td>{item.quantity}</td><td>{price(item.unitPriceMinor * item.quantity, hotel.currency)}</td>
        <td>{item.requestedFor ? <time dateTime={item.requestedFor}>{locationTime(item.requestedFor, hotel.timeZone)}</time> : '—'}</td>
        <td><Status value={item.status} /></td>
        {active && <td><div className="table-actions"><button type="button" onClick={() => { setEditor({ record: item }); setMessage('') }}>Edit service</button></div></td>}
      </tr>)}
    </Table>}
  </>
}
