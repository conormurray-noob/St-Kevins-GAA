// Runs the booking API on this computer, with its own throwaway storage and a
// stand-in for Stripe, so bookings can be tried without touching anything real.
//   npm run dev:bookings     then, in another window:  npm run dev
// The local admin passcode is  local-test-only
import { mkdtempSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlobsServer } from '@netlify/blobs/server'

// The local storage server checks "has this changed?" and saves as two separate
// steps, so simultaneous saves can both succeed. Netlify's real storage does it
// in one step; doing one save at a time here gives the same behaviour.
const put = BlobsServer.prototype.put
let queue = Promise.resolve()
BlobsServer.prototype.put = function (req) {
  const result = queue.then(() => put.call(this, req))
  queue = result.catch(() => {})
  return result
}

export async function startBookings({ port = 8899, sitePort = 5173, payments = true, log = console.log } = {}) {
  const blobs = new BlobsServer({ directory: mkdtempSync(join(tmpdir(), 'bookings-')), token: 'local', logger: () => {} })
  const { port: blobPort } = await blobs.start()
  const edge = `http://localhost:${blobPort}`
  process.env.NETLIFY_BLOBS_CONTEXT = Buffer.from(
    JSON.stringify({ siteID: 'local', token: 'local', edgeURL: edge, uncachedEdgeURL: edge }),
  ).toString('base64')
  process.env.BOOKINGS_ADMIN_PASSCODE = 'local-test-only'

  // Stand-in for Stripe: a page with "Pay" and "Cancel" buttons
  const sessions = new Map()
  const fakeStripe = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    let body = ''
    for await (const c of req) body += c
    const send = (data) => res.setHeader('Content-Type', 'application/json').end(JSON.stringify(data))
    const [, id, verb] = url.pathname.match(/^\/v1\/checkout\/sessions(?:\/([^/]+))?(?:\/(\w+))?$/) ?? []
    if (url.pathname === '/v1/checkout/sessions') {
      const p = new URLSearchParams(body)
      const s = {
        id: `cs_local_${sessions.size + 1}`,
        status: 'open',
        payment_status: 'unpaid',
        payment_intent: null,
        amount_total: Number(p.get('line_items[0][price_data][unit_amount]')),
        success: p.get('success_url'),
        cancel: p.get('cancel_url'),
      }
      s.url = `http://localhost:${fakeStripe.address().port}/pay/${s.id}`
      sessions.set(s.id, s)
      return send(s)
    }
    if (id && verb === 'expire') {
      const s = sessions.get(id)
      if (s.status === 'open') s.status = 'expired'
      return send(s)
    }
    if (id) return send(sessions.get(id))
    const pay = url.pathname.match(/^\/pay\/([^/]+)(\/done)?$/)
    const s = pay && sessions.get(pay[1])
    if (!s) return res.writeHead(404).end()
    if (pay[2]) {
      Object.assign(s, { status: 'complete', payment_status: 'paid', payment_intent: `pi_local_${s.id}` })
      return res.writeHead(303, { Location: s.success }).end()
    }
    res.setHeader('Content-Type', 'text/html').end(`<h1>Pretend card payment</h1><p>€${(s.amount_total / 100).toFixed(2)}</p>
      <p><a id="pay" href="/pay/${s.id}/done">Pay</a> · <a id="cancel" href="${s.cancel.replace(/"/g, '')}">Cancel</a></p>`)
  })
  await new Promise((r) => fakeStripe.listen(0, r))
  process.env.BOOKINGS_STRIPE_API = `http://localhost:${fakeStripe.address().port}`
  process.env.STRIPE_SECRET_KEY = payments ? 'local' : ''

  const { default: handler } = await import('../netlify/functions/bookings.ts')
  const api = http.createServer(async (req, res) => {
    let body = ''
    for await (const c of req) body += c
    const headers = new Headers(req.headers)
    const r = await handler(
      new Request(`http://localhost:${sitePort}${req.url}`, {
        method: req.method,
        headers,
        body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
      }),
      { ip: req.headers['x-test-ip'] ?? '127.0.0.1', deploy: { context: 'dev' } },
    )
    res.writeHead(r.status, Object.fromEntries(r.headers)).end(await r.text())
  })
  await new Promise((r) => api.listen(port, r))
  log(`Booking API on http://localhost:${api.address().port} (admin passcode: local-test-only)`)
  return {
    handler,
    sessions,
    stop: async () => {
      api.close()
      fakeStripe.close()
      await blobs.stop()
    },
  }
}

if (import.meta.filename === process.argv[1]) await startBookings()
