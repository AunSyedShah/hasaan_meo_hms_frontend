import { useEffect, useRef, useState } from 'react'
import api from '../api'
import { Editor, Notice } from './common'

export function PortalCredentials({ guest, hotel, reissue, onClose, onIssued }) {
  const [credentials, setCredentials] = useState(null)
  const [printError, setPrintError] = useState('')
  const heading = useRef(null)
  const expiry = credentials && new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium', timeStyle: 'short', timeZone: hotel.timeZone,
  }).format(new Date(credentials.expiresAt))
  const signInUrl = new URL('/sign-in', window.location.origin).href

  useEffect(() => {
    if (credentials) heading.current?.focus()
  }, [credentials])

  async function generate() {
    const path = '/guests/' + encodeURIComponent(guest._id) + '/portal-credentials'
    const fresh = await api.post(path + (reissue ? '/reissue' : ''), { hotel: hotel._id })
    setCredentials(fresh)
    onIssued()
  }

  function print() {
    setPrintError('')
    const printout = window.open('', '_blank', 'popup,width=600,height=560')
    if (!printout) {
      setPrintError('Allow pop-ups for this site, then try printing again.')
      return
    }
    printout.opener = null
    const doc = printout.document
    doc.title = 'LuxuryStay guest portal credentials'
    doc.documentElement.lang = 'en'
    doc.body.style.cssText = 'max-width: 42rem; margin: 3rem auto; padding: 0 1.5rem; font: 17px/1.55 system-ui, sans-serif; overflow-wrap: anywhere;'
    function line(tag, value, parent = doc.body) {
      const node = doc.createElement(tag)
      node.textContent = value
      parent.append(node)
    }
    line('h1', 'LuxuryStay guest portal')
    line('p', hotel.name + ' · ' + guest.fullName)
    line('p', 'Sign in at ' + signInUrl)
    const fields = doc.createElement('dl')
    doc.body.append(fields)
    line('dt', 'Portal ID', fields)
    line('dd', credentials.identifier, fields)
    line('dt', 'Temporary password', fields)
    line('dd', credentials.temporaryPassword, fields)
    line('dt', 'Expires (' + hotel.timeZone + ')', fields)
    line('dd', expiry, fields)
    line('p', 'Use these details to sign in, then choose a new password to open your stay.')
    printout.focus()
    printout.print()
  }

  if (!credentials) return <Editor title={reissue ? 'Reissue temporary credentials' : 'Set up guest portal access'}
    submit={reissue ? 'Generate replacement' : 'Generate credentials'} onClose={onClose} onSave={generate}>
    <p className="editor-wide">{reissue ?
      'Generate a replacement for ' + guest.fullName + '. This invalidates the previous printout and works until the guest sets their own password.' :
      'Generate a portal ID and temporary password for ' + guest.fullName + '. The guest can sign in without an email address.'}</p>
  </Editor>

  return <section className="staff-editor" aria-label="Guest portal printout">
    <h2 tabIndex={-1} ref={heading}>Portal credentials for {guest.fullName}</h2>
    <dl className="facts portal-credential-facts">
      <div><dt>Portal ID</dt><dd><code>{credentials.identifier}</code></dd></div>
      <div><dt>Temporary password</dt><dd><code>{credentials.temporaryPassword}</code></dd></div>
      <div><dt>Expires ({hotel.timeZone})</dt><dd><time dateTime={credentials.expiresAt}>{expiry}</time></dd></div>
    </dl>
    <p>Print this now and give it to the guest. The guest must set a new password when they first sign in.</p>
    <Notice error={printError} />
    <div className="button-row">
      <button className="button button-primary" type="button" onClick={print}>Print credentials</button>
      <button className="button button-outline" type="button" onClick={onClose}>Done</button>
    </div>
  </section>
}
