import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import mongoose from '../../hms_backend/node_modules/mongoose/index.js'
import { connectDB, createApp } from '../../hms_backend/server.js'

const frontend = fileURLToPath(new URL('../', import.meta.url))
const backend = fileURLToPath(new URL('../../hms_backend/', import.meta.url))
const host = '127.0.0.1'
const secret = 'isolated-local-browser-regression-secret'
const password = 'isolated-browser-test-password'

async function availablePort() {
  const socket = createServer().listen(0, host)
  await once(socket, 'listening')
  const { port } = socket.address()
  await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve()))
  return port
}

async function waitFor(action, label, timeout = 25000) {
  const deadline = Date.now() + timeout
  let failure
  while (Date.now() < deadline) {
    try {
      if (await action()) return
    } catch (error) {
      failure = error
    }
    await Bun.sleep(200)
  }
  throw new Error(`Timed out waiting for ${label}.`, { cause: failure })
}

async function run(command, options) {
  const result = Bun.spawn(command, { ...options, stdout: 'pipe', stderr: 'pipe' })
  const [code, output, error] = await Promise.all([result.exited, new Response(result.stdout).text(), new Response(result.stderr).text()])
  if (code !== 0) throw new Error(`${command[0]} failed (${code}).\n${output}${error}`)
}

export async function startFixture({ tls = false, chatModel } = {}) {
  const folder = await mkdtemp(join(tmpdir(), 'hms-browser-test-'))
  const dist = join(folder, 'dist')
  const db = join(folder, 'db')
  await Bun.write(join(db, '.fixture'), '')
  let mongo, apiServer, proxy, secureProxy

  async function closeApi() {
    if (!apiServer?.listening) return
    const closing = new Promise(resolve => apiServer.close(resolve))
    apiServer.closeAllConnections()
    await closing
  }

  async function stop() {
    if (proxy) await proxy.stop(true)
    if (secureProxy) await secureProxy.stop(true)
    await closeApi()
    await mongoose.disconnect()
    if (mongo && mongo.exitCode === null) {
      mongo.kill()
      await mongo.exited
    }
    if (dirname(resolve(folder)) === resolve(tmpdir())) await rm(folder, { recursive: true, force: true, maxRetries: 3 })
  }

  try {
    const mongoPort = await availablePort()
    const mongoHost = `${host}:${mongoPort}`
    const connection = `mongodb://${mongoHost}`
    mongo = Bun.spawn([process.env.MONGOD_BIN ?? 'mongod', '--dbpath', db, '--port', String(mongoPort),
      '--bind_ip', host, '--replSet', 'hmsBrowserTest', '--logpath', join(folder, 'mongod.log')],
    { stdout: 'ignore', stderr: 'ignore' })
    const adminUri = `${connection}/admin?directConnection=true&serverSelectionTimeoutMS=1000`
    await waitFor(async () => {
      if (mongo.exitCode !== null) throw new Error('MongoDB exited before the replica set could start.')
      await run([process.env.MONGOSH_BIN ?? 'mongosh', adminUri, '--quiet', '--norc', '--eval',
        `rs.initiate({_id: 'hmsBrowserTest', members: [{_id: 0, host: '${mongoHost}'}]})`])
      return true
    }, 'MongoDB initialization')
    const client = new mongoose.mongo.MongoClient(adminUri)
    try {
      await waitFor(async () => (await client.db().command({ hello: 1 })).isWritablePrimary, 'MongoDB primary election')
    } finally {
      await client.close()
    }
    const uri = `${connection}/hms_browser_test?replicaSet=hmsBrowserTest`
    await connectDB(uri)
    await run([process.execPath, 'run', 'seedAdmin.js'], { cwd: backend,
      env: { ...process.env, MONGODB_URI: uri, ADMIN_EMAIL: 'admin@example.test', ADMIN_PASSWORD: password } })
    await run([process.execPath, 'run', 'build', '--outDir', dist], { cwd: frontend,
      env: { ...process.env, VITE_API_URL: '/api' } })
    const port = await availablePort()
    async function listen() {
      const app = createApp(secret)
      if (chatModel) app.locals.chatModel = chatModel
      apiServer = app.listen(port, host)
      await once(apiServer, 'listening')
    }
    await listen()
    const apiOrigin = `http://${host}:${port}`

    async function proxyRequest(request, server) {
      const url = new URL(request.url)
      if (url.pathname.startsWith('/api/')) {
        const headers = new Headers(request.headers)
        headers.delete('host')
        const streaming = url.pathname === '/api/notifications/stream' || /^\/api\/chat\/threads\/[^/]+\/messages$/.test(url.pathname)
        if (streaming) server.timeout(request, 0)
        try {
          const upstream = await fetch(apiOrigin + url.pathname + url.search, {
            method: request.method, headers, body: request.body, redirect: 'manual', signal: request.signal,
          })
          const options = { status: upstream.status, headers: upstream.headers }
          if (!streaming || !upstream.ok) return new Response(upstream.body, options)
          const reader = upstream.body.getReader()
          const stream = new ReadableStream({
            async pull(controller) {
              try {
                const { value, done } = await reader.read()
                if (done) controller.close()
                else controller.enqueue(value)
              } catch {
                controller.close()
              }
            },
            cancel: () => reader.cancel().catch(() => {}),
          })
          return new Response(stream, options)
        } catch {
          return Response.json({ message: 'The API is restarting.' }, { status: 502 })
        }
      }
      const publicPath = /^\/(?:assets\/)?[-\w.]+\.[a-z\d]+$/i.test(url.pathname) ? url.pathname.slice(1) : 'index.html'
      const file = Bun.file(join(dist, publicPath))
      return await file.exists() ? new Response(file) : new Response('Not found', { status: 404 })
    }

    proxy = Bun.serve({ hostname: host, port: 0, fetch: proxyRequest })
    let certificate
    if (tls) {
      const key = join(folder, 'loopback-key.pem')
      const cert = join(folder, 'loopback-cert.pem')
      await run([process.env.OPENSSL_BIN ?? 'openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-sha256', '-nodes',
        '-days', '1', '-subj', '/CN=localhost', '-addext', `subjectAltName=DNS:localhost,IP:${host}`,
        '-keyout', key, '-out', cert])
      certificate = await Bun.file(cert).text()
      secureProxy = Bun.serve({ hostname: host, port: 0, fetch: proxyRequest,
        tls: { key: Bun.file(key), cert: Bun.file(cert) } })
    }

    async function request(path, { method = 'GET', token, data, status } = {}) {
      const response = await fetch(proxy.url.origin + '/api' + path, { method, headers: {
        ...(token && { Authorization: 'Bearer ' + token }), ...(data && { 'Content-Type': 'application/json' }),
      }, body: data ? JSON.stringify(data) : undefined })
      const body = await response.json()
      if (status === undefined ? !response.ok : response.status !== status) {
        throw new Error(`${method} ${path} returned ${response.status}. ${body.message}`)
      }
      return body.message
    }

    return { origin: proxy.url.origin, apiOrigin, secureOrigin: secureProxy?.url.origin, certificate, password, request, stop,
      db: mongoose.connection.db, async restartApi() { await closeApi(); await listen() } }
  } catch (error) {
    await stop()
    throw error
  }
}
