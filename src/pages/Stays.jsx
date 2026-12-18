import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import api from '../api'
import { Invoices } from '../Invoices'
import { useNotificationRefresh } from '../live'
import { GuestFeedback, GuestMaintenance, GuestServices } from './StayServices'
import { displayDate, price, statusLabels } from '../stay'

function LoadStatus({ loading, error }) {
  if (error) return <p className="message error" role="alert">{error}</p>
  return loading && <p className="message" role="status">Loading…</p>
}

function StayFacts({ stay, hotel, roomType }) {
  return (
    <dl className="facts">
      <div><dt>Hotel</dt><dd>{stay.hotelName ?? hotel?.name ?? 'LuxuryStay hotel'}</dd></div>
      {(stay.roomTypeName || roomType) && <div><dt>Room type</dt><dd>{stay.roomTypeName ?? roomType.name}</dd></div>}
      <div><dt>Check-in</dt><dd>{displayDate(stay.checkInDate)}</dd></div>
      <div><dt>Check-out</dt><dd>{displayDate(stay.checkOutDate)}</dd></div>
      <div><dt>Guests</dt><dd>{stay.guestCount}</dd></div>
      {(stay.currency || hotel) && stay.nightlyRateMinor !== undefined &&
        <div><dt>Nightly rate</dt><dd>{price(stay.nightlyRateMinor, stay.currency ?? hotel.currency)}</dd></div>}
    </dl>
  )
}

export function Booking() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const hotelId = params.get('hotel')
  const roomTypeId = params.get('roomType')
  const checkInDate = params.get('checkInDate')
  const checkOutDate = params.get('checkOutDate')
  const guestCount = Number(params.get('guestCount'))
  const valid = hotelId && roomTypeId && /^\d{4}-\d{2}-\d{2}$/.test(checkInDate ?? '') &&
    /^\d{4}-\d{2}-\d{2}$/.test(checkOutDate ?? '') &&
    Number.isFinite(Date.parse(checkInDate)) && Number.isFinite(Date.parse(checkOutDate)) &&
    checkOutDate > checkInDate && Number.isSafeInteger(guestCount) && guestCount >= 1
  const [selection, setSelection] = useState(null)
  const [bookingFailure, setBookingFailure] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const quoteQuery = new URLSearchParams({ hotel: hotelId, roomType: roomTypeId, checkInDate, checkOutDate, guestCount }).toString()
  const quote = selection?.query === quoteQuery ? selection.quote : null
  const quoteError = selection?.query === quoteQuery ? selection.error : ''
  const bookingError = bookingFailure?.query === quoteQuery ? bookingFailure.error : ''

  useEffect(() => {
    if (!valid) return
    const controller = new AbortController()
    api.get('/rooms/availability/quote?' + quoteQuery, { signal: controller.signal }).then(quote => {
      if (!controller.signal.aborted) setSelection({ query: quoteQuery, quote })
    }).catch(error => {
      if (!controller.signal.aborted) setSelection({ query: quoteQuery, error: error.message })
    })
    return () => controller.abort()
  }, [valid, quoteQuery])

  async function book(event) {
    event.preventDefault()
    setSubmitting(true)
    setBookingFailure(null)
    try {
      const stay = await api.post('/reservations', { hotel: hotelId, roomType: roomTypeId, checkInDate, checkOutDate, guestCount })
      navigate('/stays/' + stay._id, { replace: true, state: { booked: true } })
    } catch (error) {
      setBookingFailure({ query: quoteQuery, error: error.message })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="shell narrow page">
      <Link className="text-link" to="/">Find a room</Link>
      <div className="paper">
        <h1>Review your stay</h1>
        <LoadStatus loading={valid && !quote} error={valid ? bookingError || quoteError : 'Start with an availability search to select a hotel, room, and dates.'} />
        {valid && quote && (
          <>
            <StayFacts stay={{ ...quote, checkInDate, checkOutDate, guestCount }} />
            <dl className="facts">
              <div><dt>Room subtotal ({quote.nights} {quote.nights === 1 ? 'night' : 'nights'})</dt><dd>{price(quote.subtotalMinor, quote.currency)}</dd></div>
              {quote.taxes.map((tax, index) => <div key={index}>
                <dt>{tax.name} ({tax.ratePercent}%)</dt><dd>{price(tax.amountMinor, quote.currency)}</dd>
              </div>)}
              <div><dt>Estimated stay total</dt><dd><strong>{price(quote.totalMinor, quote.currency)}</strong></dd></div>
            </dl>
            <p className="section-copy">This estimate includes room charges and current taxes for your selected dates. Additional services and changes to your stay can affect your final bill.</p>
            <form onSubmit={book}><button className="button button-primary" disabled={submitting}>{submitting ? 'Booking…' : 'Confirm booking'}</button></form>
          </>
        )}
      </div>
    </section>
  )
}

export function MyStays() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision(value => value + 1), [])
  const limit = 18

  useEffect(() => {
    const controller = new AbortController()
    api.get('/reservations', { params: { page, limit }, signal: controller.signal }).then(stays => {
      if (!controller.signal.aborted) {
        setData({ page, stays })
        setError('')
      }
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failure.message)
    })
    return () => controller.abort()
  }, [page, revision])
  useNotificationRefresh(refresh, { reservation: true })

  const stays = data?.page === page ? data.stays : null

  function changePage(next) {
    setError('')
    setPage(next)
  }

  return (
    <section className="shell page">
      <div className="page-heading"><h1>My stays</h1><div className="button-row">
        <Link className="button button-outline" to="/profile">My profile</Link>
        <Link className="button button-primary" to="/">Find a room</Link>
      </div></div>
      <LoadStatus loading={!stays} error={error} />
      {stays?.length === 0 && <p className="message">{page === 1 ? 'Your reservations will appear here after you book.' : 'No more reservations.'}</p>}
      <div className="card-grid">
        {stays?.map(stay => (
          <article className="card stay-card" key={stay._id}>
            <span className={'status status-' + stay.status}>{statusLabels[stay.status] ?? stay.status}</span>
            <h2>{stay.hotelName ?? 'LuxuryStay hotel'}</h2>
            <p>{displayDate(stay.checkInDate)} – {displayDate(stay.checkOutDate)}</p>
            <Link className="text-link" to={'/stays/' + stay._id}>View reservation</Link>
          </article>
        ))}
      </div>
      {(page > 1 || stays?.length === limit) && <div className="button-row staff-pagination">
        <button className="button button-outline" disabled={page === 1} onClick={() => changePage(page - 1)}>Previous</button>
        <span>Page {page}</span>
        <button className="button button-outline" disabled={stays?.length !== limit} onClick={() => changePage(page + 1)}>Next</button>
      </div>}
    </section>
  )
}

export function Stay() {
  const { id } = useParams()
  const { state } = useLocation()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [cancel, setCancel] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision(value => value + 1), [])

  useEffect(() => {
    const controller = new AbortController()
    const options = { signal: controller.signal }
    async function load() {
      const stay = await api.get('/reservations/' + encodeURIComponent(id), options)
      const [hotel, roomType] = await Promise.allSettled([
        stay.hotelName && stay.currency ? null : api.get('/hotels/' + stay.hotel, options),
        stay.roomTypeName ? null : api.get('/room-types/' + stay.roomType, options),
      ])
      if (!controller.signal.aborted) {
        setData({ stay, hotel: hotel.value, roomType: roomType.value })
        setError('')
      }
    }
    load().catch(error => {
      if (!controller.signal.aborted) setError(error.message)
    })
    return () => controller.abort()
  }, [id, revision])
  useNotificationRefresh(refresh, { reservation: id })

  async function cancelStay() {
    setSubmitting(true)
    setError('')
    try {
      const stay = await api.post('/reservations/' + encodeURIComponent(id) + '/cancel')
      setData(previous => ({ ...previous, stay }))
      setCancel(false)
    } catch (error) {
      setError(error.message)
    } finally {
      setSubmitting(false)
    }
  }

  const stay = data?.stay
  const currentStay = stay?._id === id ? stay : null
  return (
    <section className="shell narrow page">
      <Link className="text-link" to="/stays">My stays</Link>
      <div className="paper">
        <h1>{state?.booked && stay?.status === 'confirmed' ? 'Booking confirmed' : 'Reservation details'}</h1>
        <LoadStatus loading={!currentStay} error={error} />
        {currentStay && (
          <>
            <span role="status" className={'status status-' + stay.status}>{statusLabels[stay.status] ?? stay.status}</span>
            <p className="confirmation">Confirmation code <strong>{stay.confirmationCode}</strong></p>
            <StayFacts {...data} />
            {['confirmed', 'pending'].includes(stay.status) && (
              cancel ? (
                <div className="cancel-panel">
                  <p>Cancel this reservation?</p>
                  <div className="button-row">
                    <button className="button button-danger" type="button" disabled={submitting} onClick={cancelStay}>
                      {submitting ? 'Cancelling…' : 'Yes, cancel reservation'}
                    </button>
                    <button className="button button-outline" type="button" disabled={submitting} onClick={() => setCancel(false)}>Keep reservation</button>
                  </div>
                </div>
              ) : <button className="button button-outline" type="button" onClick={() => setCancel(true)}>Cancel reservation</button>
            )}
          </>
        )}
      </div>
      {currentStay && <div key={currentStay._id}>
        {currentStay.status !== 'cancelled' && currentStay.status !== 'noShow' && <GuestServices stay={currentStay} currency={currentStay.currency ?? data.hotel?.currency} />}
        {currentStay.room && currentStay.checkedInAt && <GuestMaintenance stay={currentStay} />}
        {currentStay.status === 'checkedOut' && <>
          <Invoices reservation={currentStay._id} />
          <GuestFeedback reservation={currentStay._id} />
        </>}
      </div>}
    </section>
  )
}
