import { useCallback, useState } from 'react'
import api, { getAll, useSession } from '../api'
import { Editor, Notice, PageTitle, Status, Table, useRecords } from './common'

const accountSections = {
  users: { title: 'Staff accounts', singular: 'account', related: 'roles' },
  roles: { title: 'Roles', singular: 'role', related: 'permissions' },
  permissions: { title: 'Permissions', singular: 'permission' },
}

export function AccessAdmin({ panel, hotels }) {
  const { title, singular, related } = accountSections[panel]
  const currentUser = useSession(state => state.user?._id)
  const [editor, setEditor] = useState(null)
  const [message, setMessage] = useState('')
  const load = useCallback(async signal => {
    const [items, options] = await Promise.all([
      getAll('/' + panel, { signal }),
      related ? getAll('/' + related, { signal }) : [],
    ])
    return { items, options }
  }, [panel, related])
  const { records, error, reload } = useRecords(load)
  const record = editor?.record
  const ownAccount = panel === 'users' && record?._id === currentUser

  async function save(values, form) {
    const path = '/' + panel + (record ? '/' + record._id : '')
    if (editor.remove) {
      await api.delete(path)
    } else {
      if (related && !ownAccount) values[related] = form.getAll(related)
      if (panel === 'users') {
        values.hotels = form.getAll('hotels')
        if (!ownAccount) values.isActive = values.isActive === 'true'
        if (!values.password) delete values.password
      }
      if (record) await api.patch(path, values)
      else await api.post(path, values)
    }
    setEditor(null)
    setMessage(editor.remove ? 'Record removed.' : 'Changes saved.')
    reload()
  }

  function open(next) {
    setMessage('')
    setEditor(next)
  }

  return <section>
    <PageTitle action={<button className="button button-primary" disabled={!records || (panel === 'users' && !hotels)} onClick={() => open({})}>New {singular}</button>}>
      {title}
    </PageTitle>
    <Notice error={error} loading={!records} retry={reload} />
    {message && <p className="message" role="status">{message}</p>}
    {editor && <Editor key={record?._id + String(editor.remove)} title={(editor.remove ? 'Remove ' : record ? 'Edit ' : 'New ') + singular}
      submit={editor.remove ? 'Remove' : 'Save'} onSave={save} onClose={() => setEditor(null)}>
      {editor.remove ? <p className="editor-wide">Remove {record.name}?</p> : panel === 'users' ? <>
        <label>Full name<input name="fullName" required defaultValue={record?.fullName} /></label>
        <label>Email<input name="email" type="email" required defaultValue={record?.email} /></label>
        <label>Phone<input name="phone" type="tel" defaultValue={record?.phone} /></label>
        <label>{record ? 'New password (optional)' : 'Password'}
          <input name="password" type="password" autoComplete="new-password" minLength={8} required={!record} /></label>
        {!ownAccount && <>
          <label>Status<select name="isActive" defaultValue={String(record?.isActive ?? true)}>
            <option value="true">Active</option><option value="false">Inactive</option>
          </select></label>
          <Choices label="Roles" name="roles" options={records.options} selected={record?.roles} />
        </>}
        <Choices label="Hotels" name="hotels" options={hotels ?? []} selected={record?.hotels} />
      </> : <>
        <label>Name<input name="name" required defaultValue={record?.name} /></label>
        {panel === 'permissions' && <label>Permission key<input name={record ? undefined : 'key'} readOnly={Boolean(record)}
          required={!record} defaultValue={record?.key} /></label>}
        <label className="editor-wide">Description<textarea name="description" rows="2" defaultValue={record?.description} /></label>
        {panel === 'roles' && <Choices label="Permissions" name="permissions" options={records.options} selected={record?.permissions} />}
      </>}
    </Editor>}
    {records && <Table headings={['Name', panel === 'users' ? 'Status' : 'Details', 'Actions']} empty={'No ' + title.toLowerCase() + ' to display.'}>
      {records.items.length > 0 && records.items.map(item => <tr key={item._id}>
        <td><strong>{item.fullName ?? item.name}</strong>{item.email && <small>{item.email}</small>}</td>
        <td>{panel === 'users' ? <Status value={item.isActive ? 'active' : 'inactive'} /> :
          item.key ?? item.permissions?.map(permission => permission.name).join(', ')}</td>
        <td><div className="table-actions">
          <button disabled={panel === 'users' && !hotels} onClick={() => open({ record: item })}>Edit {item.fullName ?? item.name}</button>
          {panel !== 'users' && <button onClick={() => open({ record: item, remove: true })}>Remove</button>}
        </div></td>
      </tr>)}
    </Table>}
  </section>
}

function Choices({ label, name, options, selected = [] }) {
  const ids = selected.map(item => typeof item === 'string' ? item : item._id)
  return <fieldset className="choice-group editor-wide"><legend>{label}</legend>
    {options.length ? options.map(item => <label key={item._id}>
      <input type="checkbox" name={name} value={item._id} defaultChecked={ids.includes(item._id)} />{item.name}
    </label>) : <p>None available.</p>}
  </fieldset>
}

export function Hotels({ hotels, refreshHotels }) {
  const [editor, setEditor] = useState(null)
  const [message, setMessage] = useState('')
  const record = editor?.record

  async function save({ line1, city, country, isActive, ...values }) {
    const payload = { ...values, isActive: isActive === 'true', address: { line1, city, country } }
    if (record) await api.patch('/hotels/' + record._id, payload)
    else await api.post('/hotels', payload)
    setEditor(null)
    setMessage('Hotel saved.')
    refreshHotels()
  }

  return <section>
    <PageTitle action={<button className="button button-primary" onClick={() => setEditor({})}>New hotel</button>}>Hotels</PageTitle>
    {message && <p className="message" role="status">{message}</p>}
    {editor && <Editor key={record?._id ?? 'new'} title={record ? 'Edit hotel' : 'New hotel'} onSave={save} onClose={() => setEditor(null)}>
      <label>Name<input name="name" required defaultValue={record?.name} /></label>
      <label>Code<input name="code" required defaultValue={record?.code} /></label>
      <label>Street address<input name="line1" required defaultValue={record?.address.line1} /></label>
      <label>City<input name="city" required defaultValue={record?.address.city} /></label>
      <label>Country<input name="country" required defaultValue={record?.address.country} /></label>
      <label>Time zone<input name="timeZone" required placeholder="Asia/Karachi" defaultValue={record?.timeZone} /></label>
      <label>Currency<input name={record ? undefined : 'currency'} required={!record} readOnly={Boolean(record)}
        pattern="[A-Za-z]{3}" maxLength={3} placeholder="PKR" defaultValue={record?.currency} /></label>
      <label>Status<select name="isActive" defaultValue={String(record?.isActive ?? true)}>
        <option value="true">Active</option><option value="false">Inactive</option>
      </select></label>
    </Editor>}
    {hotels && <Table headings={['Hotel', 'Location', 'Status', 'Actions']} empty="Create a hotel to start managing inventory.">
      {hotels.length > 0 && hotels.map(hotel => <tr key={hotel._id}>
        <td>{hotel.name}<small>{hotel.code}</small></td><td>{hotel.address.city}, {hotel.address.country}</td>
        <td><Status value={hotel.isActive ? 'active' : 'inactive'} /></td>
        <td><div className="table-actions"><button onClick={() => setEditor({ record: hotel })}>Edit {hotel.name}</button></div></td>
      </tr>)}
    </Table>}
  </section>
}

export function HotelSettings({ hotel }) {
  const path = '/hotels/' + hotel._id + '/settings'
  const load = useCallback(signal => api.get(path, { signal }), [path])
  const { records, error, reload } = useRecords(load)
  const [saved, setSaved] = useState(false)
  const [taxes, setTaxes] = useState(null)
  const visibleTaxes = taxes ?? records?.taxes?.map((tax, index) => ({ ...tax, rowKey: index })) ?? []

  function changeTax(index, update) {
    setTaxes(visibleTaxes.map((tax, position) => position === index ? { ...tax, ...update } : tax))
  }

  async function save({ checkInTime, checkOutTime, booking, cancellation, checkIn }) {
    await api.put(path, { checkInTime, checkOutTime, policies: { booking, cancellation, checkIn },
      taxes: visibleTaxes.map(({ name, ratePercent, isActive }) => ({ name, ratePercent: Number(ratePercent), isActive })) })
    setSaved(true)
  }

  return <section>
    <PageTitle>Hotel settings</PageTitle>
    <Notice error={error} loading={!records} retry={reload} />
    {saved && <p className="message" role="status">Hotel settings saved.</p>}
    {records && <Editor title="Policies and taxes" onSave={save} submit="Save settings" autoFocus={false}>
      <label>Check-in time<input name="checkInTime" type="time" required defaultValue={records.checkInTime} /></label>
      <label>Checkout time<input name="checkOutTime" type="time" required defaultValue={records.checkOutTime} /></label>
      {['booking', 'cancellation', 'checkIn'].map((name, index) => <label key={name} className="editor-wide">
        {['Booking policy', 'Cancellation policy', 'Check-in policy'][index]}<textarea name={name} rows="2" defaultValue={records.policies?.[name]} />
      </label>)}
      <fieldset className="editor-wide"><legend>Taxes</legend>
        {visibleTaxes.map((tax, index) => <div className="editor-grid tax-row" key={tax.rowKey}>
          <label>Tax name<input value={tax.name} required onChange={event => changeTax(index, { name: event.target.value })} /></label>
          <label>Rate (%)<input value={tax.ratePercent} type="number" required min="0" max="100" step="any"
            onChange={event => changeTax(index, { ratePercent: event.target.value })} /></label>
          <label><input type="checkbox" checked={tax.isActive} onChange={event => changeTax(index, { isActive: event.target.checked })} /> Active</label>
          <button type="button" className="text-link" onClick={() => setTaxes(visibleTaxes.filter((_, position) => position !== index))}>Remove tax</button>
        </div>)}
        <button type="button" className="button button-outline" onClick={() => setTaxes([...visibleTaxes,
          { rowKey: crypto.randomUUID(), name: '', ratePercent: '', isActive: true }])}>Add tax</button>
      </fieldset>
    </Editor>}
  </section>
}
