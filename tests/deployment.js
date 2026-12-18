import assert from 'node:assert/strict'
import { Agent, request as httpsRequest } from 'node:https'
import mongoose from '../../hms_backend/node_modules/mongoose/index.js'
import { startFixture } from './fixture.js'

const fixture = await startFixture({ tls: true })
const agent = new Agent({ ca: fixture.certificate, keepAlive: true })
const date = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10)
const id = value => new mongoose.Types.ObjectId(value)

function open(path, token) {
  return new Promise((resolve, reject) => {
    const request = httpsRequest(new URL(path, fixture.secureOrigin), {
      agent, headers: token ? { Authorization: 'Bearer ' + token } : undefined,
    }, resolve)
    request.once('error', reject)
    request.setTimeout(10000, () => request.destroy(new Error('HTTPS request timed out.')))
    request.end()
  })
}

async function get(path, token) {
  const response = await open(path, token)
  const chunks = []
  for await (const chunk of response) chunks.push(chunk)
  return { status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks).toString() }
}

async function* events(response) {
  response.setEncoding('utf8')
  let pending = ''
  for await (const chunk of response) {
    pending += chunk
    let end
    while ((end = pending.indexOf('\n\n')) !== -1) {
      const frame = pending.slice(0, end).split('\n')
      pending = pending.slice(end + 2)
      const event = frame.find(line => line.startsWith('event: '))?.slice(7)
      const data = frame.find(line => line.startsWith('data: '))?.slice(6)
      if (event && data) yield { event, data: JSON.parse(data) }
    }
  }
}

async function load(routes, request) {
  const count = 400
  const concurrency = 200
  const timings = []
  const failureTypes = {}
  let cursor = 0
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (cursor < count) {
      const [path, key] = routes[cursor++ % routes.length]
      const started = performance.now()
      let failure
      try {
        const status = (await request(path, key)).status
        if (status !== 200) failure = `HTTP ${status}`
      } catch (error) {
        failure = error.name === 'TimeoutError' ? 'timeout' : error.code || error.message
      }
      if (failure) {
        const name = path.split('?')[0] + ' ' + failure
        failureTypes[name] = (failureTypes[name] ?? 0) + 1
      }
      timings.push(performance.now() - started)
    }
  }))
  timings.sort((a, b) => a - b)
  return { requests: count, concurrency,
    failures: Object.values(failureTypes).reduce((total, failures) => total + failures, 0),
    p95Ms: Math.round(timings[Math.ceil(count * 0.95) - 1]), failureTypes }
}

try {
  const health = await get('/api/health')
  assert.equal(health.status, 200)
  const reservationPage = await get('/staff/reservations')
  const script = reservationPage.body.match(/src="(\/assets\/[^" ]+\.js)"/)?.[1]
  assert.ok(script, 'The SPA fallback did not serve the production entry file.')
  assert.equal((await get(script)).status, 200)

  const { token } = await fixture.request('/auth/login', { method: 'POST',
    data: { email: 'admin@example.test', password: fixture.password } })
  const post = (path, data) => fixture.request(path, { method: 'POST', token, data })
  const patch = (path, data) => fixture.request(path, { method: 'PATCH', token, data })
  const hotel = await post('/hotels', { code: 'PROXY', name: 'Deployment test hotel', currency: 'PKR', timeZone: 'UTC',
    address: { line1: 'Test Avenue', city: 'Karachi', country: 'Pakistan' } })
  const type = await post('/room-types', { hotel: hotel._id, name: 'Deployment suite', capacity: 2, nightlyRateMinor: 75000 })
  const room = await post('/rooms', { hotel: hotel._id, roomType: type._id, number: 'SSE' })
  const streamPath = '/api/notifications/stream?hotel=' + hotel._id
  const stream = await open(streamPath, token)
  assert.equal(stream.statusCode, 200)
  assert.match(stream.headers['content-type'], /^text\/event-stream/)
  const live = events(stream)
  assert.deepEqual((await live.next()).value, { event: 'rooms.sync', data: { hotel: hotel._id } })
  await patch(`/rooms/${room._id}`, { status: 'cleaning' })
  const changed = (await live.next()).value
  assert.equal(changed.event, 'room.status')
  assert.equal(changed.data.room, room._id)
  assert.equal(changed.data.status, 'cleaning')
  console.log('HTTPS certificate validation, production assets, route fallback, and streamed room status passed.')

  stream.on('error', () => {})
  const closed = new Promise(resolve => stream.once('close', resolve))
  await fixture.restartApi()
  await closed
  assert.equal((await get('/api/health')).status, 200)
  assert.equal((await get('/api/auth/me', token)).status, 200)
  const reconnected = await open(streamPath, token)
  assert.deepEqual((await events(reconnected).next()).value, { event: 'rooms.sync', data: { hotel: hotel._id } })
  reconnected.destroy()
  console.log('API restart recovery, session continuity, and stream resynchronization passed.')

  const catalog = [type]
  for (let index = 1; index < 6; index++) {
    catalog.push(await post('/room-types', { hotel: hotel._id, name: `Room type ${index + 1}`, capacity: 2, nightlyRateMinor: 75000 }))
  }
  const rooms = Array.from({ length: 120 }, (_, index) => ({
    _id: id(), hotel: id(hotel._id), roomType: id(catalog[index % catalog.length]._id), number: String(index + 100), status: 'available',
  }))
  await fixture.db.collection('rooms').insertMany(rooms)
  const traveler = await fixture.request('/auth/register', { method: 'POST',
    data: { fullName: 'Load Guest', email: 'load-guest@example.test', password: fixture.password } })
  const stays = Array.from({ length: 1260 }, (_, index) => {
    const selected = rooms[index % rooms.length]
    const past = index < 1200
    const from = past ? -40 + Math.floor(index / rooms.length) * 3 : 2
    return {
      confirmationCode: `LOAD-${index}`, hotel: selected.hotel, hotelName: hotel.name, currency: hotel.currency,
      guest: id(traveler.guest._id), roomType: selected.roomType, roomTypeName: catalog[index % catalog.length].name,
      room: selected._id, source: 'online', status: past ? 'checkedOut' : 'confirmed',
      checkInDate: new Date(date(from)), checkOutDate: new Date(date(from + 2)), guestCount: 1, nightlyRateMinor: 75000,
      ...(past && { checkedInAt: new Date(date(from)), checkedOutAt: new Date(date(from + 2)) }), createdAt: new Date(),
    }
  })
  await fixture.db.collection('reservations').insertMany(stays)
  const routes = [
    ['/api/rooms/availability/summary?' + new URLSearchParams({ hotel: hotel._id, checkInDate: date(2), checkOutDate: date(4), guestCount: 2 })],
    [`/api/reservations?hotel=${hotel._id}&limit=25`, token],
    [`/api/reports?hotel=${hotel._id}&from=${date(-40)}&to=${date(14)}`, token],
  ]
  for (const [path, key] of routes) assert.equal((await get(path, key)).status, 200)
  const proxied = await load(routes, get)
  console.log(JSON.stringify({ target: 'HTTPS proxy', rooms: rooms.length + 1, stays: stays.length, ...proxied }))
  if (proxied.failures || proxied.p95Ms > 2000) {
    const direct = await load(routes, async (path, key) => {
      const response = await fetch(fixture.apiOrigin + path, { signal: AbortSignal.timeout(45000),
        headers: key ? { Authorization: 'Bearer ' + key } : undefined })
      await response.arrayBuffer()
      return response
    })
    console.log(JSON.stringify({ target: 'Direct HTTP API', ...direct }))
  }
  assert.equal(proxied.failures, 0)
  assert.ok(proxied.p95Ms <= 2000, `p95 ${proxied.p95Ms} ms exceeded the 2000 ms target.`)
} finally {
  agent.destroy()
  await fixture.stop()
}
