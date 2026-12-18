import { useCallback, useState } from 'react'
import api, { authenticatedFetch, getAll } from './api'
import { price, displayDate } from './stay'
import { Notice, PageTitle, Table, useRecords } from './staff/common'

export function InvoiceDetails({ invoice }) {
  const [action, setAction] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const money = amount => price(amount, invoice.currency)
  const path = '/invoices/' + invoice._id

  async function sendEmail() {
    setAction('email')
    setError('')
    setMessage('')
    try {
      setMessage(await api.post(path + '/email'))
    } catch (failure) {
      setError(failure.message)
    } finally {
      setAction('')
    }
  }

  async function print() {
    const tab = window.open('', '_blank')
    if (!tab) {
      setError('Allow pop-ups for this site to open the printable invoice.')
      return
    }
    tab.opener = null
    tab.document.title = 'Loading invoice'
    tab.document.body.textContent = 'Loading printable invoice…'
    setAction('print')
    setError('')
    try {
      const response = await authenticatedFetch(path + '/print', { signal: AbortSignal.timeout(15000) })
      const blob = await response.blob()
      if (!tab.closed) {
        const url = URL.createObjectURL(blob)
        tab.location.replace(url)
        // The new tab owns the document after it has loaded and can print it again.
        window.setTimeout(() => URL.revokeObjectURL(url), 60000)
      }
    } catch (failure) {
      if (!tab.closed) tab.close()
      setError(failure.message)
    } finally {
      setAction('')
    }
  }

  return <section className="paper stay-section">
    <h2>Invoice {invoice.invoiceNumber}</h2>
    <Table headings={['Charge', 'Quantity', 'Unit price', 'Amount']} empty="No charges">
      {invoice.lines.map((line, index) => <tr key={index}>
        <td>{line.description}</td><td>{line.quantity}</td><td>{money(line.unitPriceMinor)}</td>
        <td>{money(line.quantity * line.unitPriceMinor)}</td>
      </tr>)}
    </Table>
    <dl className="facts">
      <div><dt>Subtotal</dt><dd>{money(invoice.subtotalMinor)}</dd></div>
      {invoice.taxes.map((tax, index) => <div key={index}><dt>{tax.name} ({tax.ratePercent}%)</dt><dd>{money(tax.amountMinor)}</dd></div>)}
      <div><dt>Total</dt><dd><strong>{money(invoice.totalMinor)}</strong></dd></div>
    </dl>
    <Notice error={error} />
    {message && <p role="status">{message}</p>}
    <div className="button-row">
      <button className="button button-outline" disabled={Boolean(action)} onClick={print}>{action === 'print' ? 'Opening…' : 'Open printable invoice'}</button>
      <button className="button button-outline" disabled={Boolean(action)} onClick={sendEmail}>{action === 'email' ? 'Sending…' : 'Email invoice'}</button>
    </div>
  </section>
}

export function Invoices({ hotel, reservation }) {
  const [selection, setSelection] = useState('')
  const hotelId = hotel?._id
  const load = useCallback(signal => getAll('/invoices', { signal, params: reservation ? { reservation } : { hotel: hotelId } }),
    [hotelId, reservation])
  const { records, error, reload } = useRecords(load)
  const invoice = reservation ? records?.[0] : records?.find(item => item._id === selection)

  return <section className={reservation ? 'stay-section' : undefined}>
    {!reservation && <PageTitle>Invoices</PageTitle>}
    <Notice error={error} loading={!records} retry={reload} />
    {records?.length === 0 && <p className="message">No invoices available.</p>}
    {!reservation && records?.length > 0 && <Table headings={['Invoice', 'Issued', 'Total', 'Actions']} empty="No invoices">
      {records.map(item => <tr key={item._id}>
        <td>{item.invoiceNumber}</td><td>{displayDate(item.issuedAt)}</td><td>{price(item.totalMinor, item.currency)}</td>
        <td><div className="table-actions"><button onClick={() => setSelection(item._id)}>View {item.invoiceNumber}</button></div></td>
      </tr>)}
    </Table>}
    {invoice && <InvoiceDetails key={invoice._id} invoice={invoice} />}
  </section>
}

