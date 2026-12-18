import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, NavLink, useNavigate, useParams } from 'react-router-dom'
import api from '../api'
import { sendChatMessage } from '../chatStream'
import { displayDate, price } from '../stay'
import { Notice, useRecords } from '../staff/common'
import './guestChat.css'

const threadsPath = '/chat/threads'
const threadPath = id => threadsPath + '/' + encodeURIComponent(id)

export function GuestChat() {
  const { threadId } = useParams()
  const navigate = useNavigate()
  const load = useCallback(signal => api.get(threadsPath, { signal }), [])
  const { records: threads, error, reload } = useRecords(load)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState('')
  const [receipts, setReceipts] = useState({})

  async function create() {
    setCreating(true)
    setCreateError('')
    try {
      const thread = await api.post(threadsPath)
      navigate('/chat/' + thread._id)
      reload()
    } catch (failure) {
      setCreateError(failure.message)
    } finally {
      setCreating(false)
    }
  }

  return <section className="shell page guest-chat">
    <h1>Guest assistant</h1>
    <p className="section-copy">Find rooms, review a booking estimate, or check your stays and invoices.</p>
    <p className="muted chat-privacy">Your messages are processed by our AI provider. Keep payment card details and passwords out of the chat.</p>
    <div className="chat-layout">
      <aside className="paper chat-history" aria-label="Conversation history">
        <button type="button" className="button button-outline" onClick={create} disabled={creating}>
          {creating ? 'Starting…' : 'New conversation'}
        </button>
        <Notice error={createError || error} loading={!threads} retry={error ? reload : undefined} />
        {threads?.length ? <nav aria-label="Conversations">
          {threads.map(thread => <NavLink key={thread._id} to={'/chat/' + thread._id}>{thread.title}</NavLink>)}
        </nav> : threads && <p className="muted">No conversations yet.</p>}
      </aside>
      {threadId ? <Conversation key={threadId} id={threadId} receipts={receipts} refreshHistory={reload}
        onBooked={({ actionId, reservation }) => setReceipts(previous => ({ ...previous, [actionId]: reservation }))}
        onRemoved={() => { navigate('/chat', { replace: true }); reload() }} /> :
        <section className="paper chat-conversation">
          <h2>What can we help with?</h2>
          <p>Start a new conversation or pick one from your history.</p>
        </section>}
    </div>
  </section>
}

function Conversation({ id, receipts, refreshHistory, onBooked, onRemoved }) {
  const path = threadPath(id)
  const load = useCallback(signal => api.get(path, { signal }), [path])
  const { records: thread, error, reload } = useRecords(load)
  const [draft, setDraft] = useState('')
  const [messages, setMessages] = useState(null)
  const [pending, setPending] = useState(null)
  const [replyError, setReplyError] = useState('')
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const request = useRef(null)
  const composer = useRef(null)
  const transcript = useRef(null)
  const followReply = useRef(true)
  const saved = messages ?? thread?.messages ?? []
  const currentProposal = saved.findLast(message => message.proposal)?.proposal.actionId

  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    if (followReply.current && transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight
  }, [pending, saved.length])

  async function send(event) {
    event.preventDefault()
    const content = draft.trim()
    if (!content || request.current) return
    const controller = new AbortController()
    request.current = controller
    followReply.current = true
    setReplyError('')
    setPending({ content, answer: '' })
    try {
      const reply = await sendChatMessage(path + '/messages', content, {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(35000)]),
        onText: delta => setPending(current => current ? { ...current, answer: current.answer + delta } : current),
      })
      if (!controller.signal.aborted) {
        setMessages([...saved, { role: 'user', content }, reply].slice(-30))
        setDraft('')
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        setReplyError(failure.name === 'TimeoutError' ? 'The reply took too long. Check the conversation before sending again.' :
          failure.message || 'The guest assistant could not reply.')
        setMessages(null)
        reload()
      }
    } finally {
      if (!controller.signal.aborted) {
        setPending(null)
        refreshHistory()
      }
      request.current = null
    }
  }

  function stop() {
    request.current?.abort()
    setPending(null)
    setMessages(null)
    setReplyError('Reply stopped. Check the conversation before sending again.')
    reload()
    refreshHistory()
  }

  async function remove() {
    setDeleting(true)
    setDeleteError('')
    try {
      await api.delete(path)
      onRemoved()
    } catch (failure) {
      setDeleteError(failure.message)
    } finally {
      setDeleting(false)
    }
  }

  function requestPreview(proposal) {
    setDraft(`Please check availability and prepare a new booking preview for ${proposal.roomTypeName} at ${proposal.hotelName}, ` +
      `from ${displayDate(proposal.checkInDate)} to ${displayDate(proposal.checkOutDate)} for ${proposal.guestCount} guests.`)
    composer.current?.focus()
  }

  return <section className="paper chat-conversation" aria-label="Guest conversation">
    <div className="page-heading">
      <h2>{thread?.title === 'New conversation' && saved.length ? saved[0].content.slice(0, 80) : thread?.title ?? 'Conversation'}</h2>
      {thread && !deleteOpen && <button type="button" className="text-link" disabled={Boolean(pending)}
        onClick={() => setDeleteOpen(true)}>Delete conversation</button>}
    </div>
    <Notice error={error} loading={!thread} retry={reload} />
    {deleteOpen && <div className="message">
      <p>Delete this conversation? Confirmed reservations stay in My stays.</p>
      <Notice error={deleteError} />
      <div className="button-row">
        <button type="button" className="button button-danger" disabled={deleting} onClick={remove}>{deleting ? 'Deleting…' : 'Delete'}</button>
        <button type="button" className="button button-outline" disabled={deleting} onClick={() => setDeleteOpen(false)}>Keep conversation</button>
      </div>
    </div>}
    {thread && <>
      <ol className="chat-transcript" aria-label="Messages" tabIndex={0} ref={transcript} onScroll={event => {
        const { scrollHeight, scrollTop, clientHeight } = event.currentTarget
        followReply.current = scrollHeight - scrollTop - clientHeight < 32
      }}>
        {saved.map((message, index) => <li key={message.proposal?.actionId ?? `${index}-${message.createdAt ?? ''}`}>
          <ChatMessage role={message.role} content={message.content} />
          {message.proposal && <BookingPreview path={path} proposal={message.proposal} receipt={receipts[message.proposal.actionId]}
            isCurrent={message.proposal.actionId === currentProposal} onBooked={onBooked}
            onRequestPreview={requestPreview} busy={Boolean(pending) || deleting} />}
        </li>)}
        {pending && <li>
          <ChatMessage role="user" content={pending.content} />
          <ChatMessage role="assistant" content={pending.answer || 'Preparing a reply…'} />
        </li>}
      </ol>
      {!saved.length && !pending && <p className="muted">Ask about a hotel, availability for your dates, or an upcoming stay.</p>}
      {pending && <span className="sr-only" role="status">The guest assistant is replying.</span>}
      <Notice error={replyError} />
      <form className="chat-composer" onSubmit={send}>
        <div>
          <label htmlFor="guest-chat-message">Message</label>
          <textarea id="guest-chat-message" ref={composer} rows={3} maxLength={2000} required
            disabled={Boolean(pending) || deleting} value={draft} onChange={event => setDraft(event.target.value)} />
        </div>
        <div className="button-row">
          {pending ? <button type="button" className="button button-outline" onClick={stop}>Stop reply</button> :
            <button type="submit" className="button button-primary" disabled={!draft.trim() || deleting}>Send</button>}
        </div>
      </form>
    </>}
  </section>
}

function ChatMessage({ role, content }) {
  return <div className={'chat-message chat-message-' + role}>
    <strong>{role === 'user' ? 'You' : 'Guest assistant'}</strong><p>{content}</p>
  </div>
}

function BookingPreview({ path, proposal, receipt, isCurrent, onBooked, onRequestPreview, busy }) {
  const [confirming, setConfirming] = useState(false)
  const [failure, setFailure] = useState(null)
  const [expired, setExpired] = useState(() => Date.parse(proposal.expiresAt) <= Date.now())
  const { hotelName, roomTypeName, checkInDate, checkOutDate, guestCount, nights, currency } = proposal
  const expiration = new Date(proposal.expiresAt)
  const money = amount => price(amount, currency)

  useEffect(() => {
    const timer = window.setTimeout(() => setExpired(true), Math.max(0, Date.parse(proposal.expiresAt) - Date.now()))
    return () => window.clearTimeout(timer)
  }, [proposal.expiresAt])

  async function confirm() {
    setConfirming(true)
    setFailure(null)
    try {
      onBooked(await api.post(path + '/actions/' + encodeURIComponent(proposal.actionId) + '/confirm', { confirm: true }))
    } catch (error) {
      const response = error.cause?.response
      const code = response?.data?.details?.code
      const needsPreview = response?.status === 409
      const message = code === 'QUOTE_CHANGED' ? 'The quote changed. Request a new preview to review the updated price.' :
        code === 'BOOKING_PREVIEW_EXPIRED' ? 'This booking preview expired. Request a new preview.' : error.message
      setFailure({ message, needsPreview })
    } finally {
      setConfirming(false)
    }
  }

  return <section className="chat-preview">
    <h3>{receipt ? 'Booking confirmed' : 'Booking preview'}</h3>
    <dl className="facts">
      <div><dt>Hotel</dt><dd>{hotelName}</dd></div>
      <div><dt>Room type</dt><dd>{roomTypeName}</dd></div>
      <div><dt>Check-in</dt><dd>{displayDate(checkInDate)}</dd></div>
      <div><dt>Check-out</dt><dd>{displayDate(checkOutDate)}</dd></div>
      <div><dt>Guests</dt><dd>{guestCount}</dd></div>
      <div><dt>Nightly rate ({currency})</dt><dd>{money(proposal.nightlyRateMinor)}</dd></div>
      <div><dt>Room charges ({nights} {nights === 1 ? 'night' : 'nights'})</dt><dd>{money(proposal.subtotalMinor)}</dd></div>
      {proposal.taxes.map((tax, index) => <div key={index}>
        <dt>{tax.name} ({tax.ratePercent}%)</dt><dd>{money(tax.amountMinor)}</dd>
      </div>)}
      {!proposal.taxes.length && <div><dt>Taxes</dt><dd>{money(0)}</dd></div>}
      <div><dt>Estimated total</dt><dd>{money(proposal.totalMinor)}</dd></div>
      {!receipt && <div><dt>Preview expires (your local time)</dt><dd><time dateTime={proposal.expiresAt}>{expiration.toLocaleString()}</time></dd></div>}
    </dl>
    {receipt ? <div>
      <p role="status">Confirmation code <strong>{receipt.confirmationCode}</strong></p>
      <Link className="text-link" to="/stays">Open My stays</Link>
    </div> : !isCurrent ? <p className="muted">A newer booking preview is available below.</p> : <>
      <p className="muted">This estimate includes room charges and taxes. Rooms remain available to others until you confirm.</p>
      <Notice error={failure?.message || (expired ? 'This booking preview expired. Request a new preview.' : '')} />
      <div className="button-row">
        {expired || failure?.needsPreview ? <button type="button" className="button button-outline" disabled={busy || confirming}
          onClick={() => onRequestPreview(proposal)}>Request a new preview</button> :
          <button type="button" className="button button-primary" disabled={busy || confirming} onClick={confirm}>
            {confirming ? 'Confirming…' : 'Confirm booking'}
          </button>}
      </div>
    </>}
  </section>
}
