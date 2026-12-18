import { useCallback, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import api, { getAll, useSession } from '../api'
import { Editor, Notice, PageTitle, Table, useRecords } from '../staff/common'
import { PortalCredentials } from '../staff/PortalCredentials'

function ProfileFields({ profile }) {
  return <>
    <label>Full name<input name="fullName" required defaultValue={profile?.fullName} /></label>
    <label>Email<input name="email" type="email" defaultValue={profile?.email} /></label>
    <label>Phone<input name="phone" type="tel" defaultValue={profile?.phone} /></label>
    <label>Address<input name="address" defaultValue={profile?.address} /></label>
    <label className="editor-wide">Preferences (one per line)
      <textarea name="preferences" rows="3" defaultValue={profile?.preferences?.join('\n')} />
    </label>
  </>
}

function profileInput({ preferences, ...values }) {
  return { ...values, preferences: preferences.split('\n').map(value => value.trim()).filter(Boolean) }
}

export function Profile() {
  const navigate = useNavigate()
  const signOut = useSession(state => state.signOut)
  const load = useCallback(signal => getAll('/guests', { signal }), [])
  const { records, error, reload } = useRecords(load)
  const profile = records?.[0]
  const [message, setMessage] = useState('')
  const [exportError, setExportError] = useState('')
  const [exporting, setExporting] = useState(false)
  const [confirm, setConfirm] = useState(false)

  async function download() {
    setExporting(true)
    setExportError('')
    try {
      const data = await api.get('/guests/me/export')
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = 'luxurystay-personal-data.json'
      anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (failure) {
      setExportError(failure.message)
    } finally {
      setExporting(false)
    }
  }

  return <section className="shell narrow page">
    <Link className="text-link" to="/stays">My stays</Link>
    <h1>My profile</h1>
    <Notice error={error} loading={!records} retry={reload} />
    {records?.length === 0 && <p className="message">This account has no guest profile.</p>}
    {profile && <>
      {message && <p className="message" role="status">{message}</p>}
      <Editor title="Contact and preferences" autoFocus={false} onSave={async values => {
        const { processing, sharing, ...details } = values
        await api.patch('/guests/' + profile._id, { ...profileInput(details),
          dataProcessingConsent: processing === 'on', dataSharingConsent: sharing === 'on' })
        setMessage('Profile saved.')
      }}>
        <ProfileFields profile={profile} />
        <fieldset className="choice-group editor-wide"><legend>Privacy choices</legend>
          <p>LuxuryStay uses essential contact and stay details to manage your reservations and issue invoices. These choices record your consent for optional processing and sharing. You can change them here.</p>
          <label><input type="checkbox" name="processing" defaultChecked={Boolean(profile.dataProcessingConsentAt)} /> Allow optional processing of my profile and preferences</label>
          <label><input type="checkbox" name="sharing" defaultChecked={Boolean(profile.dataSharingConsentAt)} /> Allow optional sharing of my profile information</label>
        </fieldset>
      </Editor>
      <section className="paper profile-actions">
        <h2>Personal data</h2>
        <Notice error={exportError} />
        <div className="button-row">
          <button className="button button-outline" disabled={exporting} onClick={download}>{exporting ? 'Preparing…' : 'Download my data'}</button>
          <button className="button button-outline" onClick={() => setConfirm(true)}>Anonymize my account</button>
        </div>
        {confirm && <Editor title="Confirm account anonymization" submit="Anonymize account" onClose={() => setConfirm(false)}
          onSave={async () => {
            await api.post('/guests/me/anonymize', { confirm: true })
            signOut()
            navigate('/', { replace: true })
          }}>
          <p className="editor-wide">This permanently removes your contact details and closes your account. Completed reservation and invoice records are retained. Settle or cancel any open stays first.</p>
          <label className="editor-wide"><input type="checkbox" required /> I understand this action is permanent</label>
        </Editor>}
      </section>
    </>}
  </section>
}

export function GuestDirectory({ hotel, can }) {
  const [editor, setEditor] = useState(null)
  const [portalGuest, setPortalGuest] = useState(null)
  const [message, setMessage] = useState('')
  const [query, setQuery] = useState('')
  const load = useCallback(signal => getAll('/guests', { params: { hotel: hotel._id }, signal }), [hotel._id])
  const { records, error, reload } = useRecords(load)
  const record = editor?.record
  const visible = records?.filter(item => [item.fullName, item.email, item.phone]
    .some(value => value?.toLowerCase().includes(query.trim().toLowerCase())))

  async function save({ offerPortal, ...values }) {
    if (editor.anonymize) await api.post('/guests/' + record._id + '/anonymize', { confirm: true })
    else if (record) await api.patch('/guests/' + record._id, profileInput(values))
    else {
      const guest = await api.post('/guests', { ...profileInput(values), hotel: hotel._id })
      if (offerPortal) setPortalGuest(guest)
    }
    setMessage(editor.anonymize ? 'Guest anonymized.' : 'Guest saved.')
    setEditor(null)
    reload()
  }

  function editGuest(value) {
    setPortalGuest(null)
    setEditor(value)
  }

  return <section>
    <PageTitle action={hotel.isActive && <button className="button button-primary" onClick={() => editGuest({})}>New walk-in guest</button>}>Guests</PageTitle>
    <Notice error={error} loading={!records} retry={reload} />
    {message && <p className="message" role="status">{message}</p>}
    {portalGuest && <PortalCredentials key={portalGuest._id} guest={portalGuest} hotel={hotel} reissue={Boolean(portalGuest.user)}
      onIssued={reload} onClose={() => { setPortalGuest(null); reload() }} />}
    {editor && <Editor key={record?._id + String(editor.anonymize)} title={editor.anonymize ? 'Anonymize guest' : record ? 'Edit guest' : 'New walk-in guest'}
      onClose={() => setEditor(null)} onSave={save} submit={editor.anonymize ? 'Anonymize guest' : 'Save'}>
      {editor.anonymize ? <label className="editor-wide"><input type="checkbox" required /> Permanently anonymize {record.fullName}</label> :
        <>
          <ProfileFields profile={record} />
          {!record && <label className="editor-wide"><input type="checkbox" name="offerPortal" /> Set up portal credentials after saving</label>}
        </>}
    </Editor>}
    {records && <>
      <label className="staff-filter">Search guests<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <Table headings={['Guest', 'Contact', 'Preferences', 'Actions']} empty="No guests match this view.">
        {visible.length > 0 && visible.map(guest => <tr key={guest._id}>
          <td>{guest.fullName}</td><td>{guest.email || '—'}{guest.phone && <small>{guest.phone}</small>}</td>
          <td>{guest.preferences?.join(', ') || '—'}</td>
          <td><div className="table-actions">
            <button onClick={() => editGuest({ record: guest })}>Edit {guest.fullName}</button>
            <button onClick={() => { setEditor(null); setPortalGuest(guest) }}
              aria-label={(guest.user ? 'Reissue temporary credentials for ' : 'Print portal credentials for ') + guest.fullName}>
              {guest.user ? 'Reissue temporary credentials' : 'Print portal credentials'}
            </button>
            {can('system.admin') && !guest.user && <button onClick={() => editGuest({ record: guest, anonymize: true })}>Anonymize</button>}
          </div></td>
        </tr>)}
      </Table>
    </>}
  </section>
}
