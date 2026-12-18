import { useCallback, useState } from 'react'
import api, { getAll } from '../api'
import { displayDate, hotelDate, price } from '../stay'
import { Editor, Notice, PageTitle, Table, useRecords } from './common'

export function Reports({ hotel }) {
  const [range, setRange] = useState(() => ({ from: hotelDate(hotel.timeZone, -29), to: hotelDate(hotel.timeZone, 1) }))
  const [validation, setValidation] = useState('')
  const load = useCallback(signal => api.get('/reports', { signal, params: { hotel: hotel._id, ...range } }), [hotel._id, range])
  const { records: report, error, reload } = useRecords(load)
  const money = amount => price(amount, hotel.currency)

  function run(event) {
    event.preventDefault()
    const { from, to } = Object.fromEntries(new FormData(event.currentTarget))
    if (to <= from || (Date.parse(to) - Date.parse(from)) / 86400000 > 366) {
      setValidation('Choose an end date after the start date, within 366 days.')
      return
    }
    setValidation('')
    setRange({ from, to })
  }

  return <section>
    <PageTitle>Reports</PageTitle>
    <form className="staff-editor button-row" onSubmit={run}>
      <label>From<input name="from" type="date" required defaultValue={range.from} /></label>
      <label>To (exclusive)<input name="to" type="date" required defaultValue={range.to} /></label>
      <button className="button button-primary">Run report</button>
    </form>
    <Notice error={validation || error} loading={!report} retry={error ? reload : undefined} />
    {report && <>
      <p>{displayDate(report.from)} to {displayDate(report.to)} (exclusive)</p>
      <dl className="facts">
        <div><dt>Occupancy</dt><dd>{report.occupancyPercent}% · {report.occupiedRoomNights} room nights</dd></div>
        <div><dt>Revenue</dt><dd>{money(report.revenueMinor)}</dd></div>
        <div><dt>Average guest rating</dt><dd>{report.averageRating ?? '—'} · {report.feedbackCount} reviews</dd></div>
        <div><dt>Room inventory</dt><dd>{report.rooms}</dd></div>
      </dl>
      <h2>Daily performance and forecast</h2>
      <Table headings={['Date', 'Occupied rooms', 'Future reservations', 'Demand forecast', 'Revenue']} empty="No days in this range.">
        {report.daily.map(day => <tr key={day.date}>
          <td>{displayDate(day.date)}</td><td>{day.occupiedRooms}</td><td>{day.reservedRooms}</td>
          <td>{day.estimatedDemand ?? '—'}</td><td>{money(day.revenueMinor)}</td>
        </tr>)}
      </Table>
      <h2>Service sales</h2>
      <Table headings={['Service', 'Quantity', 'Revenue']} empty="No service sales in this range.">
        {report.serviceSales.length > 0 && report.serviceSales.map(item => <tr key={item.name}>
          <td>{item.name}</td><td>{item.quantity}</td><td>{money(item.revenueMinor)}</td>
        </tr>)}
      </Table>
    </>}
  </section>
}

const reasons = {
  noBookableRooms: 'No bookable rooms', noDemandHistory: 'Insufficient demand history', recentApproval: 'Recent rate approval',
  highForecastDemand: 'High forecast demand', lowDemand: 'Low demand', rateLimit: 'Rate limit reached', balancedDemand: 'Balanced demand',
}

export function Pricing({ hotel, can }) {
  const [approval, setApproval] = useState(null)
  const [message, setMessage] = useState('')
  const [actionError, setActionError] = useState('')
  const load = useCallback(signal => hotel.isActive ?
    getAll('/pricing/recommendations', { signal, params: { hotel: hotel._id } }) : Promise.resolve([]), [hotel._id, hotel.isActive])
  const { records, error, reload } = useRecords(load)
  const money = value => price(value, hotel.currency)

  async function approve() {
    const { roomType, currentRateMinor, recommendedRateMinor } = approval
    try {
      await api.post('/pricing/recommendations/' + roomType + '/approve', { hotel: hotel._id, currentRateMinor, recommendedRateMinor })
      setApproval(null)
      setMessage('Rate approved for future bookings.')
      reload()
    } catch (failure) {
      if (failure.cause?.response?.status !== 409) throw failure
      setApproval(null)
      setActionError(failure.message)
      reload()
    }
  }

  return <section>
    <PageTitle action={<button className="button button-outline" disabled={!hotel.isActive} onClick={reload}>Refresh recommendations</button>}>Pricing recommendations</PageTitle>
    <Notice error={actionError || error} loading={!records} retry={error ? reload : undefined} />
    {message && <p className="message" role="status">{message}</p>}
    {approval && <Editor title={'Approve rate for ' + approval.name} submit="Approve rate" onSave={approve} onClose={() => setApproval(null)}>
      <p className="editor-wide">Change the nightly rate from {money(approval.currentRateMinor)} to {money(approval.recommendedRateMinor)} for future bookings?</p>
    </Editor>}
    {records && <Table headings={['Room type', 'Current rate', 'Recommended rate', 'Reason', 'Action']}
      empty={hotel.isActive ? 'No room types available for pricing.' : 'Pricing recommendations require an active hotel.'}>
      {records.length > 0 && records.map(item => <tr key={item.roomType}>
        <td>{item.name}</td><td>{money(item.currentRateMinor)}</td>
        <td>{money(item.recommendedRateMinor)}{item.changePercent !== 0 && <small>{item.changePercent > 0 ? '+' : ''}{item.changePercent}%</small>}</td>
        <td>{reasons[item.reason] ?? item.reason}</td>
        <td>{can('rooms.manage') && item.changePercent !== 0 && <div className="table-actions">
          <button onClick={() => { setApproval(item); setActionError(''); setMessage('') }}>Review rate</button>
        </div>}</td>
      </tr>)}
    </Table>}
  </section>
}

export function Feedback({ hotel }) {
  const load = useCallback(signal => getAll('/feedback', { params: { hotel: hotel._id }, signal }), [hotel._id])
  const { records, error, reload } = useRecords(load)
  return <section>
    <PageTitle>Guest feedback</PageTitle>
    <Notice error={error} loading={!records} retry={reload} />
    {records && <Table headings={['Submitted', 'Rating', 'Comments']} empty="No feedback has been submitted.">
      {records.length > 0 && records.map(item => <tr key={item._id}>
        <td>{displayDate(item.createdAt)}</td><td>{item.rating} out of 5</td><td>{item.comments || '—'}</td>
      </tr>)}
    </Table>}
  </section>
}

