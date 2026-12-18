import assert from 'node:assert/strict'
import axe from 'axe-core'
import { chromium, firefox, webkit } from 'playwright'
import { startFixture } from './fixture.js'
import { createDeepSeek } from '../../hms_backend/node_modules/@ai-sdk/deepseek/dist/index.js'
import ChatBooking from '../../hms_backend/models/ChatBooking.js'

const browsers = {
  chrome: () => chromium.launch({ channel: 'chrome', ignoreDefaultArgs: ['--hide-scrollbars'] }),
  msedge: () => chromium.launch({ channel: 'msedge', ignoreDefaultArgs: ['--hide-scrollbars'] }),
  chromium: () => chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] }),
  firefox: () => firefox.launch(),
  webkit: () => webkit.launch(),
}
const targets = (process.env.HMS_BROWSERS || 'chrome').split(',').map(value => value.trim())
for (const target of targets) assert.ok(Object.hasOwn(browsers, target), `Unknown browser: ${target}`)

const date = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10)
const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
let chatBooking

const chatModel = createDeepSeek({ apiKey: 'browser-test-fixture-key', async fetch(_url, options) {
  const { messages } = JSON.parse(options.body)
  const count = messages.filter(message => message.role === 'tool').length
  const chunk = (delta, reason) => ({ id: 'browser-chat', object: 'chat.completion.chunk', created: 1760000000,
    model: 'deepseek-flash', choices: [{ index: 0, delta, finish_reason: reason }] })
  const { roomType, ...search } = chatBooking
  let output
  if (count < 2) {
    const name = count === 0 ? 'searchRooms' : 'prepareBooking'
    const args = count === 0 ? search : { ...search, roomType }
    output = [chunk({ role: 'assistant', tool_calls: [{ index: 0, id: 'test-' + name, type: 'function',
      function: { name, arguments: JSON.stringify(args) } }] }, null), chunk({}, 'tool_calls')]
  } else {
    output = [chunk({ role: 'assistant', content: 'Review your ' }, null),
      chunk({ content: 'booking preview.' }, null), chunk({}, 'stop')]
  }
  return new Response(output.map(value => `data: ${JSON.stringify(value)}\n\n`).join('') + 'data: [DONE]\n\n',
    { headers: { 'Content-Type': 'text/event-stream' } })
} })('deepseek-flash')

async function inspectAccessibility(page, screen) {
  await page.addScriptTag({ content: axe.source })
  const result = await page.evaluate(runOnly => window.axe.run({ runOnly }), tags)
  return result.violations.map(violation => ({
    screen, rule: violation.id, impact: violation.impact, nodes: violation.nodes.map(node => node.target.join(' ')),
  }))
}

async function runBrowser(target, fixture) {
  const violations = []
  const errors = []
  const login = (email, password) => fixture.request('/auth/login', { method: 'POST', data: { email, password } })
  const { token } = await login('admin@example.test', fixture.password)
  const post = (path, data, key = token) => fixture.request(path, { method: 'POST', token: key, data })
  const patch = (path, data) => fixture.request(path, { method: 'PATCH', token, data })
  const hotel = await post('/hotels', { code: target, name: `LuxuryStay ${target} test`, currency: 'PKR', timeZone: 'UTC',
    address: { line1: 'Test Avenue', city: 'Karachi', country: 'Pakistan' } })
  const type = await post('/room-types', { hotel: hotel._id, name: 'Garden suite', capacity: 2, nightlyRateMinor: 50000 })
  const room = await post('/rooms', { hotel: hotel._id, roomType: type._id, number: '101' })
  const laundry = await post('/services', { hotel: hotel._id, name: 'Laundry', priceMinor: 1000 })
  const guest = await post('/auth/register', { fullName: 'Test Guest', email: `${target}-guest@example.test`, password: fixture.password })
  const permissions = await fixture.request('/permissions?limit=100', { token })
  const role = await post('/roles', { name: `${target} Manager`, permissions: permissions
    .filter(item => ['reservations.manage', 'guests.manage', 'services.manage', 'rooms.view'].includes(item.key)).map(item => item._id) })
  const staff = await post('/users', { fullName: 'Test Manager', email: `${target}-staff@example.test`, password: fixture.password,
    roles: [role._id], hotels: [hotel._id] })
  await fixture.request(`/hotels/${hotel._id}/settings`, { method: 'PUT', token,
    data: { taxes: [{ name: 'Test tax', ratePercent: 10 }] } })

  const browser = await browsers[target]()
  try {
    const context = await browser.newContext({ viewport: { width: 1100, height: 820 }, timezoneId: 'UTC' })
    await context.addInitScript(() => { window.print = () => {} })
    const traveler = await context.newPage()
    traveler.setDefaultTimeout(12000)
    traveler.on('pageerror', error => errors.push(error.message))
    const goto = (page, path) => page.goto(fixture.origin + path)
    const button = (page, name) => page.getByRole('button', { name, exact: true })
    const heading = (page, name) => page.getByRole('heading', { name, exact: true }).waitFor()
    const text = (page, value) => page.getByText(value, { exact: true }).first().waitFor()
    async function signIn(page, identifier, password = fixture.password) {
      await page.getByLabel('Email address or portal ID', { exact: true }).fill(identifier)
      await page.getByLabel('Password', { exact: true }).fill(password)
      await button(page, 'Sign in').press('Enter')
    }

    const headerPosition = () => traveler.evaluate(() => ({
      brand: document.querySelector('.brand').getBoundingClientRect().left,
      nav: document.querySelector('.site-header nav').getBoundingClientRect().right,
    }))

    await goto(traveler, '/')
    await heading(traveler, 'Our hotels')
    await traveler.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Find a room', exact: true }).waitFor()
    assert.equal(await traveler.getByRole('link', { name: 'My stays', exact: true }).count(), 0)
    const before = await headerPosition()
    await traveler.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Sign in' }).click()
    await heading(traveler, 'Welcome back')
    assert.deepEqual(await headerPosition(), before, 'Header shifted from hotel search to sign-in')
    await traveler.getByRole('link', { name: 'LuxuryStay', exact: true }).click()
    await heading(traveler, 'Our hotels')
    assert.deepEqual(await headerPosition(), before, 'Header shifted when returning to hotel search')
    await traveler.getByRole('combobox', { name: 'Hotel' }).selectOption(hotel._id)
    await traveler.keyboard.press('Tab')
    await traveler.getByRole('link', { name: 'Skip to content' }).press('Enter')
    assert.equal(await traveler.evaluate(() => document.activeElement.id), 'main-content')
    violations.push(...await inspectAccessibility(traveler, 'Hotel search'))
    assert.equal(await traveler.getByLabel('Check-in', { exact: true }).inputValue(), date(0))
    assert.equal(await traveler.getByLabel('Check-out', { exact: true }).inputValue(), date(1))
    await button(traveler, 'Check availability').press('Enter')
    await traveler.getByRole('link', { name: 'Book Garden suite' }).press('Enter')
    await heading(traveler, 'Welcome back')
    violations.push(...await inspectAccessibility(traveler, 'Sign-in'))
    await signIn(traveler, guest.user.email ?? `${target}-guest@example.test`)
    await text(traveler, 'Estimated stay total')
    const customerNav = traveler.getByRole('navigation', { name: 'Main navigation' })
    await customerNav.getByRole('link', { name: 'My stays', exact: true }).waitFor()
    await customerNav.getByRole('link', { name: 'Find a room', exact: true }).waitFor()
    await text(traveler, 'Test tax (10%)')
    violations.push(...await inspectAccessibility(traveler, 'Booking review'))
    await button(traveler, 'Confirm booking').press('Enter')
    await heading(traveler, 'Booking confirmed')
    const reservation = new URL(traveler.url()).pathname.split('/').at(-1)
    const stay = await fixture.request(`/reservations/${reservation}`, { token: guest.token })

    const reception = await context.newPage()
    reception.setDefaultTimeout(12000)
    reception.on('pageerror', error => errors.push(error.message))
    await goto(reception, '/sign-in')
    await signIn(reception, staff.email ?? `${target}-staff@example.test`)
    await heading(reception, 'Reservations')
    await reception.getByRole('row').filter({ hasText: stay.confirmationCode }).waitFor()
    assert.equal(await reception.getByRole('link', { name: 'My stays', exact: true }).count(), 0)
    assert.equal(await reception.getByRole('link', { name: 'Find a room', exact: true }).count(), 0)
    assert.equal(await reception.getByRole('link', { name: 'Guest assistant', exact: true }).count(), 0)
    assert.equal(await reception.getByRole('link', { name: 'LuxuryStay', exact: true }).getAttribute('href'), '/staff')
    await goto(reception, '/stays')
    await heading(reception, 'Reservations')
    await reception.waitForURL(/\/staff\/reservations/)
    await reception.setViewportSize({ width: 640, height: 700 })
    await reception.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: /Notifications/ }).waitFor()
    const reflow = await reception.evaluate(() => ({
      viewport: innerWidth,
      document: document.documentElement.scrollWidth,
      navigation: Math.ceil(document.querySelector('.header-inner nav').getBoundingClientRect().right),
    }))
    if (reflow.document > reflow.viewport) {
      violations.push({ screen: 'Staff reservations at 640 CSS pixels', rule: 'horizontal-page-overflow',
        impact: 'serious', nodes: [JSON.stringify(reflow)] })
    }
    violations.push(...await inspectAccessibility(reception, 'Staff reservations at 640 CSS pixels'))
    const row = reception.getByRole('row').filter({ hasText: stay.confirmationCode })
    await button(row, 'Check in').press('Enter')
    const checkIn = reception.getByRole('region', { name: 'Check in', exact: true })
    assert.equal(await reception.evaluate(() => document.activeElement.textContent), 'Check in')
    await button(checkIn, 'Close').press('Enter')
    assert.equal(await reception.evaluate(() => document.activeElement.textContent), 'Check in')
    await button(row, 'Check in').press('Enter')
    await button(checkIn, 'Check in').press('Enter')
    await button(traveler, 'Report a room issue').waitFor()

    await button(traveler, 'Request a service').click()
    await traveler.getByRole('combobox', { name: 'Service' }).selectOption(laundry._id)
    await traveler.locator('input[name=requestedFor]').fill(`${date(1)}T07:00`)
    await button(traveler, 'Save').click()
    await traveler.locator(`time[datetime^="${date(1)}T07:00"]`).waitFor()
    await button(row, 'Check out').press('Enter')
    const checkout = reception.getByRole('region', { name: 'Check out', exact: true })
    await button(checkout, 'Check out').press('Enter')
    const blocked = checkout.getByRole('alert').filter({ hasText: 'Laundry (Requested)' })
    await blocked.waitFor()
    violations.push(...await inspectAccessibility(reception, 'Blocked checkout'))
    await blocked.getByRole('link', { name: 'Open service requests' }).press('Enter')
    await heading(reception, 'Service requests')
    const request = reception.getByRole('row').filter({ hasText: 'Laundry' }).filter({ hasText: 'Requested' })
    await button(request, 'Edit service').press('Enter')
    await reception.locator('input[name=requestedFor]').fill(`${date(1)}T08:30`)
    await reception.locator('select[name=status]').selectOption('completed')
    await button(reception, 'Save').press('Enter')
    await traveler.locator(`time[datetime^="${date(1)}T08:30"]`).waitFor()
    await reception.getByRole('link', { name: 'Back to checkout' }).press('Enter')
    await button(checkout, 'Check out').press('Enter')
    await heading(traveler, 'Stay feedback')
    assert.equal((await fixture.request(`/invoices?reservation=${reservation}`, { token })).length, 1)
    violations.push(...await inspectAccessibility(traveler, 'Stay and invoice'))

    chatBooking = { hotel: hotel._id, roomType: type._id, checkInDate: date(5), checkOutDate: date(6), guestCount: 1 }
    const chatLink = traveler.getByRole('link', { name: 'Guest assistant', exact: true })
    await chatLink.click()
    await button(traveler, 'New conversation').click()
    await traveler.getByLabel('Message', { exact: true }).fill('Find a room and prepare a booking preview.')
    await button(traveler, 'Send').click()
    await text(traveler, 'Review your booking preview.')
    await heading(traveler, 'Booking preview')
    await text(traveler, 'Test tax (10%)')
    violations.push(...await inspectAccessibility(traveler, 'Guest assistant booking preview'))
    assert.equal(await traveler.getByRole('link', { name: 'Open My stays' }).count(), 0)
    await patch(`/room-types/${type._id}`, { nightlyRateMinor: 55000 })
    await button(traveler, 'Confirm booking').click()
    await text(traveler, 'The quote changed. Request a new preview to review the updated price.')
    await button(traveler, 'Request a new preview').click()
    assert.match(await traveler.getByLabel('Message', { exact: true }).inputValue(), /Garden suite/)
    await button(traveler, 'Send').click()
    await traveler.getByRole('heading', { name: 'Booking preview', exact: true }).nth(1).waitFor()
    await traveler.reload()
    await traveler.getByRole('heading', { name: 'Booking preview', exact: true }).nth(1).waitFor()
    assert.equal(await traveler.getByRole('link', { name: 'Open My stays' }).count(), 0)
    const threadId = new URL(traveler.url()).pathname.split('/').at(-1)
    const chatProposals = traveler.getByRole('heading', { name: 'Booking preview', exact: true })
    const chatThread = await fixture.request('/chat/threads/' + threadId, { token: guest.token })
    const expiring = chatThread.messages.at(-1).proposal
    await ChatBooking.updateOne({ _id: expiring.actionId }, { expiresAt: new Date(Date.now() - 1000) })
    await button(traveler, 'Confirm booking').click()
    await text(traveler, 'This booking preview expired. Request a new preview.')
    await button(traveler, 'Request a new preview').click()
    await button(traveler, 'Send').click()
    await chatProposals.nth(2).waitFor()
    const currentRoom = await fixture.request(`/rooms/${room._id}`, { token })
    await patch(`/rooms/${room._id}`, { status: 'maintenance' })
    await button(traveler, 'Confirm booking').click()
    await text(traveler, 'No matching room is available for these dates.')
    assert.equal(await traveler.getByRole('link', { name: 'Open My stays' }).count(), 0)
    await patch(`/rooms/${room._id}`, { status: currentRoom.status })
    await button(traveler, 'Request a new preview').click()
    await button(traveler, 'Send').click()
    await chatProposals.nth(3).waitFor()
    await button(traveler, 'Confirm booking').click()
    await heading(traveler, 'Booking confirmed')
    const chatStays = await fixture.request('/reservations', { token: guest.token })
    const chatStay = chatStays.find(item => item.checkInDate.startsWith(chatBooking.checkInDate))
    assert.equal(chatStay?.nightlyRateMinor, 55000)
    await text(traveler, chatStay.confirmationCode)
    await traveler.getByRole('link', { name: 'Open My stays' }).click()
    await heading(traveler, 'My stays')
    await traveler.locator(`a[href="/stays/${chatStay._id}"]`).click()
    await text(traveler, chatStay.confirmationCode)
    await chatLink.click()
    await traveler.getByRole('link', { name: 'Find a room and prepare a booking preview.' }).click()
    await button(traveler, 'Delete conversation').click()
    await button(traveler, 'Delete').click()
    await traveler.getByText('No conversations yet.').waitFor()
    assert.equal((await fixture.request(`/reservations/${chatStay._id}`, { token: guest.token })).status, 'confirmed')

    await goto(reception, `/staff/guests?hotel=${hotel._id}`)
    await button(reception, 'New walk-in guest').click()
    await reception.getByLabel('Full name', { exact: true }).fill('Walk-in Portal Guest')
    await reception.getByRole('checkbox', { name: 'Set up portal credentials after saving' }).check()
    await button(reception, 'Save').click()
    await heading(reception, 'Set up guest portal access')
    const profiles = await fixture.request(`/guests?hotel=${hotel._id}`, { token })
    const walkIn = profiles.find(profile => profile.fullName === 'Walk-in Portal Guest')
    const walkInStay = await post('/reservations', { hotel: hotel._id, roomType: type._id, guest: walkIn._id,
      checkInDate: date(2), checkOutDate: date(3), guestCount: 1 })
    await button(reception, 'Generate credentials').click()
    const handout = reception.getByRole('region', { name: 'Guest portal printout' })
    await handout.waitFor()
    const identifier = await handout.locator('code').nth(0).textContent()
    const originalPassword = await handout.locator('code').nth(1).textContent()
    const [printout] = await Promise.all([
      reception.waitForEvent('popup'), button(handout, 'Print credentials').click(),
    ])
    await heading(printout, 'LuxuryStay guest portal')
    await text(printout, identifier)
    await printout.close()
    await button(handout, 'Done').click()
    await button(reception, 'Reissue temporary credentials for Walk-in Portal Guest').click()
    await button(reception, 'Generate replacement').click()
    await handout.waitFor()
    assert.equal(await handout.locator('code').nth(0).textContent(), identifier)
    const temporaryPassword = await handout.locator('code').nth(1).textContent()
    assert.notEqual(temporaryPassword, originalPassword)
    await button(handout, 'Done').click()
    const portal = await context.newPage()
    portal.setDefaultTimeout(12000)
    await goto(portal, '/sign-in')
    await signIn(portal, identifier, temporaryPassword)
    await heading(portal, 'Set your portal password')
    assert.equal(await portal.getByRole('link', { name: 'My stays', exact: true }).count(), 0)
    assert.equal(await portal.getByRole('link', { name: 'Guest assistant', exact: true }).count(), 0)
    await goto(portal, '/chat')
    await heading(portal, 'Set your portal password')
    await portal.reload()
    await heading(portal, 'Set your portal password')
    await portal.getByLabel('New password', { exact: true }).fill('New-walk-in-test-password')
    await portal.getByLabel('Confirm new password', { exact: true }).fill('New-walk-in-test-password')
    await button(portal, 'Set password').click()
    await heading(portal, 'My stays')
    await portal.getByRole('link', { name: 'Guest assistant', exact: true }).waitFor()
    await portal.getByRole('link', { name: 'View reservation' }).click()
    await text(portal, walkInStay.confirmationCode)
    await button(portal, 'Request a service').click()
    await portal.getByRole('combobox', { name: 'Service' }).selectOption(laundry._id)
    await button(portal, 'Save').click()
    await text(portal, 'Service requested.')
    await portal.close()

    await button(reception, 'Reissue temporary credentials for Walk-in Portal Guest').click()
    await button(reception, 'Generate replacement').click()
    await reception.getByRole('alert').filter({ hasText: 'Credentials can only be reissued before the portal password is changed.' }).waitFor()
    await button(reception, 'Close').click()

    await goto(reception, `/staff/reservations?hotel=${hotel._id}`)
    await button(reception, 'New guest').click()
    await reception.getByLabel('Full name', { exact: true }).fill('Front desk walk-in')
    await reception.getByRole('checkbox', { name: 'Set up portal credentials after saving' }).check()
    await button(reception, 'Save guest').click()
    await heading(reception, 'Set up guest portal access')
    assert.equal(await reception.evaluate(() => document.activeElement.textContent), 'Set up guest portal access')
    await button(reception, 'Generate credentials').click()
    await handout.waitFor()
    await button(handout, 'Done').click()
    const selectedGuest = reception.getByRole('combobox', { name: 'Guest', exact: true }).locator('option:checked')
    assert.equal(await selectedGuest.textContent(), 'Front desk walk-in')

    await goto(reception, `/staff/rooms?hotel=${hotel._id}`)
    await heading(reception, 'Room inventory')
    await reception.getByRole('row').filter({ hasText: '101' }).waitFor()
    await patch(`/users/${staff._id}`, { hotels: [] })
    await reception.bringToFront()
    await reception.getByText('No hotels are assigned to this account.', { exact: true }).waitFor({ timeout: 22000 })
    assert.equal(await reception.getByRole('row').filter({ hasText: room.number }).count(), 0)
    assert.deepEqual(errors, [])
    return violations
  } catch (error) {
    error.accessibility = violations
    throw error
  } finally {
    await browser.close()
  }
}

const fixture = await startFixture({ chatModel })
let failed = false
try {
  for (const target of targets) {
    try {
      const violations = await runBrowser(target, fixture)
      console.log(`${target}: passed booking, guest chat, keyboard controls, live updates, checkout recovery, walk-in portal access, and access revocation.`)
      if (violations.length) {
        failed = true
        console.error(`${target}: accessibility violations\n${JSON.stringify(violations, null, 2)}`)
      } else {
        console.log(`${target}: axe found no violations on the seven checked screens.`)
      }
    } catch (error) {
      failed = true
      console.error(`${target}: ${error.stack}`)
      if (error.accessibility?.length) console.error(`${target}: accessibility violations before the failure\n${JSON.stringify(error.accessibility, null, 2)}`)
    }
  }
} finally {
  await fixture.stop()
}
process.exit(failed ? 1 : 0)
