const dayLength = 86400000

// ISO 4217 minor units that differ from the usual two decimal places.
const zeroDecimal = new Set('BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF'.split(' '))
const threeDecimal = new Set('BHD IQD JOD KWD LYD OMR TND'.split(' '))
const fourDecimal = new Set(['CLF', 'UYW'])

export function hotelDate(timeZone, offset = 0) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date())
  const today = ['year', 'month', 'day'].map(type => parts.find(part => part.type === type).value).join('-')
  return new Date(Date.parse(today) + offset * dayLength).toISOString().slice(0, 10)
}

export function nextDate(date) {
  return new Date(Date.parse(date) + dayLength).toISOString().slice(0, 10)
}

export function displayDate(date) {
  return new Intl.DateTimeFormat('en', {
    year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC',
  }).format(new Date(date))
}

export function localDateTimeInput(value) {
  if (!value) return ''
  const date = new Date(value)
  return new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

export function currencyDigits(currency) {
  return zeroDecimal.has(currency) ? 0 : threeDecimal.has(currency) ? 3 : fourDecimal.has(currency) ? 4 : 2
}

export function price(amount, currency) {
  const digits = currencyDigits(currency)
  const formatter = new Intl.NumberFormat('en', {
    style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits,
  })
  return formatter.format(amount / 10 ** digits)
}

export const statusLabels = {
  pending: 'Pending', confirmed: 'Confirmed', checkedIn: 'Checked in',
  checkedOut: 'Checked out', cancelled: 'Cancelled', noShow: 'No-show',
}
