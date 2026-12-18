import { authenticatedFetch } from './api'

export async function sendChatMessage(path, content, { signal, onText }) {
  const response = await authenticatedFetch(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify({ content }), signal,
  })
  if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
    throw new Error('The guest assistant returned an unexpected reply.')
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let pending = ''
  let proposal
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      pending += value
      let separator
      while ((separator = /\r?\n\r?\n/.exec(pending))) {
        const lines = pending.slice(0, separator.index).split(/\r?\n/)
        pending = pending.slice(separator.index + separator[0].length)
        const event = lines.find(line => line.startsWith('event:'))?.slice(6).trim()
        const body = lines.filter(line => line.startsWith('data:')).map(line => line.slice(5).replace(/^ /, '')).join('\n')
        if (!event || !body) continue
        const data = JSON.parse(body)
        if (event === 'text' && typeof data.delta === 'string') onText(data.delta)
        if (event === 'booking_proposal') proposal = data
        if (event === 'error') throw new Error(data.message)
        if (event === 'done') return { ...data.message, proposal: data.message.proposal ?? proposal }
      }
    }
    throw new Error('The reply was interrupted. Check the conversation before sending again.')
  } finally {
    await reader.cancel().catch(() => {})
  }
}
