import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import test from 'node:test'

import { apply, Config } from '../index.js'

const CONNECTION_ROUTE = '/api/prompt-enhancer/v2'
const OPTIONS_ROUTE = '/api/prompt-enhancer/v2/options'

class MockResponse extends EventEmitter {
  constructor() {
    super()
    this.status = null
    this.headers = {}
    this.chunks = []
    this.headersSent = false
    this.writableEnded = false
    this.destroyed = false
    this.done = new Promise(resolve => { this.resolveDone = resolve })
  }

  writeHead(status, headers = {}) {
    this.status = status
    this.headers = headers
    this.headersSent = true
    return this
  }

  flushHeaders() {
    this.headersSent = true
  }

  write(chunk) {
    if (this.writableEnded || this.destroyed) return false
    this.chunks.push(Buffer.from(chunk))
    return true
  }

  end(chunk) {
    if (chunk !== undefined) this.chunks.push(Buffer.from(chunk))
    this.writableEnded = true
    this.resolveDone(this)
    return this
  }

  destroy() {
    this.destroyed = true
    this.resolveDone(this)
  }

  text() {
    return Buffer.concat(this.chunks).toString('utf8')
  }

  json() {
    return JSON.parse(this.text())
  }
}

function makeLlm(overrides = {}) {
  const calls = []
  return {
    calls,
    llm: {
      stream(options) {
        calls.push(options)
        return (async function* () {
          yield { type: 'text-delta', index: 0, text: 'Improved prompt' }
          yield { type: 'finish', reason: { kind: 'stop' } }
        })()
      },
      listProviders() {
        return [
          { id: 'p', name: 'Provider P', secret: 'hidden' },
          { id: 'p', name: 'Duplicate' },
          { id: '', name: 'Blank' },
          { id: 'q', name: 'q' },
        ]
      },
      async listModels(provider) {
        return [
          { id: 'm', name: 'Model M', raw: 'hidden' },
          { id: 'm', name: 'Duplicate' },
          { id: '', name: 'Blank' },
          { id: `${provider}-m2` },
        ]
      },
      async resolveModelInfo() {
        return {
          reasoning: {
            efforts: [
              { id: 'low', name: 'Low' },
              { id: 'high', name: 'High', description: 'Deep reasoning' },
            ],
            defaultEffort: 'high',
          },
        }
      },
      ...overrides,
    },
  }
}

function createHost({ config = {}, llm, selection = { provider: 'window-p', model: 'window-m' }, admit } = {}) {
  const routes = new Map()
  const injections = []
  const webServer = {
    register(route) {
      routes.set(route.path, route)
      return () => { routes.delete(route.path) }
    },
  }
  const services = {
    webServer,
    llm: llm === undefined ? makeLlm().llm : llm,
    agentDefaultModel: { currentSelection: () => selection },
  }
  const makeContext = (injectedNames = []) => {
    const injected = new Set(injectedNames)
    // 模拟 Cordis：admit() 在读取认证服务的 context 上解析 connection:authentication。
    const connection = {
      admit(request) {
        if (!injected.has('connection:authentication')) throw new Error('cannot get property "connection:authentication" without inject')
        return admit ? admit(request) : { peer: { id: 'test-peer' } }
      },
    }
    const localServices = { ...services, connection }
    const direct = {}
    for (const name of injectedNames) direct[name] = localServices[name]
    const context = {
      ...direct,
      get(name) { return localServices[name] },
      inject(names, callback) {
        injections.push([...names])
        if (names.some(name => name === 'connection:authentication' ? false : !(name in localServices))) return { dispose() {} }
        callback(makeContext(names))
        return { dispose() {} }
      },
      effect(factory) {
        const dispose = factory()
        return typeof dispose === 'function' ? dispose : () => {}
      },
    }
    return context
  }
  apply(makeContext(), config)
  return { routes, injections }
}

async function post(route, payload) {
  const req = Readable.from([Buffer.from(JSON.stringify(payload))])
  req.method = 'POST'
  req.headers = { host: '127.0.0.1:61084', 'content-type': 'application/json' }
  req.socket = { encrypted: false }
  req.url = route.path
  const res = new MockResponse()
  route.handler(req, res)
  await res.done
  return res
}

// 把 text/event-stream 响应解析成事件对象数组，便于断言单帧内容。
function parseSse(text) {
  return text.split('\n\n').filter(Boolean).map(frame => JSON.parse(frame.replace(/^data: /, '')))
}

test('Config keeps old fields and defaults reasoningEffort to an empty string', () => {
  const previous = Config({ mode: 'custom', provider: 'p', model: 'm' })
  assert.equal(previous.mode.get(), 'custom')
  assert.equal(previous.provider.get(), 'p')
  assert.equal(previous.model.get(), 'm')
  assert.equal(previous.reasoningEffort.get(), '')

  const empty = Config({})
  assert.equal(empty.mode.get(), 'current')
  assert.equal(empty.provider.get(), '')
  assert.equal(empty.model.get(), '')
  assert.equal(empty.reasoningEffort.get(), '')

  const explicit = Config({ reasoningEffort: 'high' })
  assert.equal(explicit.reasoningEffort.get(), 'high')
})

test('custom JSON enhancement forwards a non-empty reasoningEffort', async () => {
  const { llm, calls } = makeLlm()
  const { routes } = createHost({
    llm,
    config: { mode: 'custom', provider: 'p', model: 'm', reasoningEffort: ' high ' },
  })
  const res = await post(routes.get(CONNECTION_ROUTE), { text: 'make this better' })
  assert.equal(res.status, 200)
  assert.deepEqual(res.json(), {
    success: true,
    text: 'Improved prompt',
    route: { provider: 'p', model: 'm', reasoningEffort: 'high' },
  })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].provider, 'p')
  assert.equal(calls[0].model, 'm')
  assert.equal(calls[0].reasoningEffort, 'high')
})

test('custom SSE enhancement forwards reasoningEffort', async () => {
  const { llm, calls } = makeLlm()
  const { routes } = createHost({
    llm,
    config: { mode: 'custom', provider: 'p', model: 'm', reasoningEffort: 'high' },
  })
  const res = await post(routes.get(CONNECTION_ROUTE), { text: 'make this better', stream: true })
  assert.equal(res.status, 200)
  assert.match(res.headers['content-type'], /text\/event-stream/)
  assert.match(res.text(), /"type":"done","text":"Improved prompt"/)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].reasoningEffort, 'high')
})

test('empty reasoningEffort is omitted and current mode keeps its existing behavior', async () => {
  const emptyEffort = makeLlm()
  const customHost = createHost({
    llm: emptyEffort.llm,
    config: { mode: 'custom', provider: 'p', model: 'm', reasoningEffort: '' },
  })
  await post(customHost.routes.get(CONNECTION_ROUTE), { text: 'hello' })
  assert.equal(Object.prototype.hasOwnProperty.call(emptyEffort.calls[0], 'reasoningEffort'), false)

  const currentEffort = makeLlm()
  const currentHost = createHost({
    llm: currentEffort.llm,
    config: { mode: 'current', provider: 'ignored-p', model: 'ignored-m', reasoningEffort: 'high' },
    selection: { provider: 'window-p', model: 'window-m', reasoningEffort: 'low' },
  })
  await post(currentHost.routes.get(CONNECTION_ROUTE), { text: 'hello' })
  assert.equal(currentEffort.calls[0].provider, 'window-p')
  assert.equal(currentEffort.calls[0].model, 'window-m')
  assert.equal(Object.prototype.hasOwnProperty.call(currentEffort.calls[0], 'reasoningEffort'), false)
})

test('enhancement responses echo the actual route used for confirmation', async () => {
  const customHost = createHost({
    config: { mode: 'custom', provider: 'p', model: 'm', reasoningEffort: 'high' },
  })
  const customJson = await post(customHost.routes.get(CONNECTION_ROUTE), { text: 'hello' })
  assert.deepEqual(customJson.json().route, { provider: 'p', model: 'm', reasoningEffort: 'high' })
  const customSse = await post(customHost.routes.get(CONNECTION_ROUTE), { text: 'hello', stream: true })
  const customDone = parseSse(customSse.text()).find(event => event.type === 'done')
  assert.deepEqual(customDone.route, { provider: 'p', model: 'm', reasoningEffort: 'high' })

  // current 模式不传思考等级，回显的 route 也不应包含它。
  const currentHost = createHost({
    config: { mode: 'current' },
    selection: { provider: 'window-p', model: 'window-m', reasoningEffort: 'low' },
  })
  const currentJson = await post(currentHost.routes.get(CONNECTION_ROUTE), { text: 'hello' })
  assert.deepEqual(currentJson.json().route, { provider: 'window-p', model: 'window-m' })
  const currentSse = await post(currentHost.routes.get(CONNECTION_ROUTE), { text: 'hello', stream: true })
  const currentDone = parseSse(currentSse.text()).find(event => event.type === 'done')
  assert.deepEqual(currentDone.route, { provider: 'window-p', model: 'window-m' })
})

test('failed enhancement responses still report the attempted route', async () => {
  const failing = makeLlm({
    stream() {
      return (async function* () {
        throw new Error('provider offline')
      })()
    },
  })
  const host = createHost({
    llm: failing.llm,
    config: { mode: 'custom', provider: 'p', model: 'm', reasoningEffort: 'high' },
  })
  const json = await post(host.routes.get(CONNECTION_ROUTE), { text: 'hello' })
  assert.equal(json.json().success, false)
  assert.deepEqual(json.json().route, { provider: 'p', model: 'm', reasoningEffort: 'high' })

  const sse = await post(host.routes.get(CONNECTION_ROUTE), { text: 'hello', stream: true })
  const error = parseSse(sse.text()).find(event => event.type === 'error')
  assert.match(error.error, /provider offline/)
  assert.deepEqual(error.route, { provider: 'p', model: 'm', reasoningEffort: 'high' })
})

test('options endpoint exposes sanitized providers, models, and reasoning efforts', async () => {
  const { routes } = createHost()
  const route = routes.get(OPTIONS_ROUTE)
  assert.ok(route)

  const providers = await post(route, {})
  assert.equal(providers.status, 200)
  assert.deepEqual(providers.json(), {
    success: true,
    providers: [{ id: 'p', name: 'Provider P' }, { id: 'q', name: 'q' }],
  })

  const models = await post(route, { provider: 'p' })
  assert.equal(models.status, 200)
  assert.deepEqual(models.json(), {
    success: true,
    models: [{ id: 'm', name: 'Model M' }, { id: 'p-m2', name: 'p-m2' }],
  })

  const efforts = await post(route, { provider: 'p', model: 'm' })
  assert.equal(efforts.status, 200)
  assert.deepEqual(efforts.json(), {
    success: true,
    efforts: [
      { id: 'low', name: 'Low' },
      { id: 'high', name: 'High', description: 'Deep reasoning' },
    ],
    defaultEffort: 'high',
  })
})

test('options endpoint uses the same admission gate and POST-only contract', async () => {
  const rejected = createHost({ admit: () => ({ rejection: 401 }) })
  const denied = await post(rejected.routes.get(OPTIONS_ROUTE), {})
  assert.equal(denied.status, 401)
  assert.equal(denied.json().code, 'forbidden')

  const normal = createHost()
  const req = Readable.from([])
  req.method = 'GET'
  req.headers = { host: '127.0.0.1:61084' }
  req.socket = { encrypted: false }
  req.url = OPTIONS_ROUTE
  const res = new MockResponse()
  normal.routes.get(OPTIONS_ROUTE).handler(req, res)
  await res.done
  assert.equal(res.status, 405)
})

test('routes mount and authorize inside one scope that injects authentication', async () => {
  const host = createHost()
  assert.ok(host.injections.some(names =>
    names.includes('connection')
    && names.includes('connection:authentication')
    && names.includes('webServer'),
  ))
  const res = await post(host.routes.get(CONNECTION_ROUTE), { text: 'hello' })
  assert.equal(res.status, 200)
  assert.equal(res.json().success, true)
})

test('options endpoint reports unavailable and failing catalogs without crashing', async () => {
  const missing = createHost({ llm: null })
  const missingRes = await post(missing.routes.get(OPTIONS_ROUTE), {})
  assert.equal(missingRes.status, 503)
  assert.equal(missingRes.json().code, 'llm_unavailable')

  const incomplete = createHost({ llm: { stream() {} } })
  const incompleteRes = await post(incomplete.routes.get(OPTIONS_ROUTE), {})
  assert.equal(incompleteRes.status, 503)
  assert.equal(incompleteRes.json().code, 'catalog_unavailable')

  const failing = makeLlm({ listProviders() { throw new Error('provider offline') } })
  const failingHost = createHost({ llm: failing.llm })
  const failed = await post(failingHost.routes.get(OPTIONS_ROUTE), {})
  assert.equal(failed.status, 502)
  assert.equal(failed.json().code, 'options_error')
  assert.match(failed.json().error, /provider offline/)
})
