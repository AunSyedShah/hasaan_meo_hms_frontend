import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import api, { getAll } from '../api'
import { displayDate, hotelDate, nextDate, price } from '../stay'

export function Home() {
  const [hotels, setHotels] = useState(null)
  const [hotelId, setHotelId] = useState('')
  const [dates, setDates] = useState({ checkInDate: hotelDate(), checkOutDate: hotelDate(undefined, 1) })
  const [guestCount, setGuestCount] = useState(1)
  const [results, setResults] = useState(null)
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState('')
  const [hotelError, setHotelError] = useState('')
  const [hotelAttempts, setHotelAttempts] = useState(0)
  const searchRequest = useRef(null)
  const resultSection = useRef(null)
  const hotel = hotels?.find(item => item._id === hotelId)

  useEffect(() => {
    const controller = new AbortController()
    getAll('/hotels', { signal: controller.signal })
      .then(items => {
        setHotels(items)
        if (items[0]) {
          setHotelId(items[0]._id)
          setDates({ checkInDate: hotelDate(items[0].timeZone), checkOutDate: hotelDate(items[0].timeZone, 1) })
        }
      })
      .catch(error => {
        if (!controller.signal.aborted) setHotelError(error.message)
      })
    return () => {
      controller.abort()
      searchRequest.current?.abort()
    }
  }, [hotelAttempts])

  function clearSearch() {
    searchRequest.current?.abort()
    setSearching(false)
    setResults(null)
    setError('')
  }

  function selectHotel(id) {
    clearSearch()
    setHotelId(id)
    const selected = hotels.find(item => item._id === id)
    if (selected) {
      const today = hotelDate(selected.timeZone)
      setDates(previous => previous.checkInDate >= today ? previous : { checkInDate: today, checkOutDate: nextDate(today) })
    }
  }

  async function search(event) {
    event.preventDefault()
    if (!hotel) return
    clearSearch()
    const controller = new AbortController()
    searchRequest.current = controller
    setSearching(true)
    try {
      const rooms = await api.get('/rooms/availability/summary', {
        params: { hotel: hotel._id, ...dates, guestCount }, signal: controller.signal,
      })
      if (controller.signal.aborted) return
      setResults({ hotel, dates, guestCount, rooms })
      requestAnimationFrame(() => resultSection.current?.focus())
    } catch (error) {
      if (!controller.signal.aborted) setError(error.message)
    } finally {
      if (!controller.signal.aborted) setSearching(false)
    }
  }

  const today = hotelDate(hotel?.timeZone)
  return (
    <>
      <section className="hero" aria-labelledby="booking-title">
        <div className="shell hero-inner">
          <h1 id="booking-title">Find your<br />next stay.</h1>
          <p>Explore LuxuryStay hotels and book a room for your dates.</p>
        </div>
      </section>
      <div className="shell">
        <form className="booking-bar" id="room-search" onSubmit={search} aria-label="Find an available room">
          <label className="hotel-field">Hotel
            <select required value={hotelId} onChange={event => selectHotel(event.target.value)} disabled={!hotels?.length}>
              {!hotels?.length && <option value="">{hotelError ? 'Could not load hotels' : hotels ? 'No hotels available' : 'Loading hotels…'}</option>}
              {hotels?.map(item => <option key={item._id} value={item._id}>{item.name}</option>)}
            </select>
          </label>
          <label>Check-in
            <input required type="date" min={today} value={dates.checkInDate} onChange={event => {
              const value = event.target.value
              if (!value) return
              clearSearch()
              setDates(previous => ({ checkInDate: value, checkOutDate: previous.checkOutDate > value ? previous.checkOutDate : nextDate(value) }))
            }} />
          </label>
          <label>Check-out
            <input required type="date" min={nextDate(dates.checkInDate)} value={dates.checkOutDate} onChange={event => {
              clearSearch()
              setDates(previous => ({ ...previous, checkOutDate: event.target.value }))
            }} />
          </label>
          <label className="guest-field">Guests
            <input required type="number" min={1} value={guestCount} onChange={event => {
              clearSearch()
              setGuestCount(event.target.value === '' ? '' : Number(event.target.value))
            }} />
          </label>
          <button className="button button-primary" disabled={searching || !hotel}>{searching ? 'Searching…' : 'Check availability'}</button>
        </form>
        {hotelError && <div className="message error">
          <p role="alert">{hotelError}</p>
          <button className="text-link" type="button" onClick={() => {
            setHotelError('')
            setHotelAttempts(value => value + 1)
          }}>Try loading hotels again</button>
        </div>}
        {error && <p className="message error" role="alert">{error}</p>}
        <section className="results" tabIndex={-1} ref={resultSection} aria-live="polite">
          {results ? (
            <>
              <h2>Available rooms</h2>
              <p className="section-copy">{results.hotel.name} · {displayDate(results.dates.checkInDate)} – {displayDate(results.dates.checkOutDate)}</p>
              {results.rooms.length ? <div className="card-grid">
                {results.rooms.map(room => (
                  <article className="card room-card" key={room._id}>
                    <div>
                      <h3>{room.name}</h3>
                      <p className="muted">Up to {room.capacity} {room.capacity === 1 ? 'guest' : 'guests'}</p>
                      {room.description && <p>{room.description}</p>}
                    </div>
                    <div className="card-action">
                      <p><strong>{price(room.nightlyRateMinor, results.hotel.currency)}</strong><span className="muted"> / night</span></p>
                      <Link className="button button-primary" to={'/book?' + new URLSearchParams({
                        hotel: results.hotel._id, roomType: room._id, ...results.dates, guestCount: results.guestCount,
                      })}>Book {room.name}</Link>
                    </div>
                  </article>
                ))}
              </div> : <p className="message">No rooms match these dates and guest count. Try changing your search.</p>}
            </>
          ) : hotels?.length > 0 && (
            <>
              <h2>Our hotels</h2>
              <div className="card-grid hotel-grid">
                {hotels.map(item => (
                  <article className="card hotel-card" key={item._id}>
                    <p className="property-location">{item.address.city}, {item.address.country}</p>
                    <h3>{item.name}</h3>
                    <p className="muted">{item.address.line1}</p>
                    <a href="#room-search" className="text-link" onClick={() => selectHotel(item._id)}>Choose hotel</a>
                  </article>
                ))}
              </div>
            </>
          )}
          {hotels?.length === 0 && <p className="message">There are no active hotels accepting reservations yet.</p>}
        </section>
      </div>
    </>
  )
}
