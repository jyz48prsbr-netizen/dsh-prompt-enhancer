import assert from 'node:assert/strict'
import test from 'node:test'

import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'

let loaded
globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.window = {
  __ModuleLoader__: {
    load(definition) { loaded = definition },
  },
}
await import('../client.js')

const plugin = loaded.factory(name => {
  if (name === 'react') return React
  throw new Error(`Unexpected client dependency: ${name}`)
})

const PROVIDERS = [{ id: 'p', name: 'Provider P' }, { id: 'q', name: 'Provider Q' }]
const MODELS = {
  p: [{ id: 'm', name: 'Model M' }, { id: 'm2', name: 'Model M2' }],
  q: [{ id: 'q-m', name: 'Model Q' }],
}
const EFFORTS = {
  m: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }],
  m2: [{ id: 'medium', name: 'Medium' }],
  'q-m': [{ id: 'low', name: 'Low' }],
}

function catalog(payload) {
  if (!payload.provider) return { body: { success: true, providers: PROVIDERS } }
  if (!payload.model) return { body: { success: true, models: MODELS[payload.provider] ?? [] } }
  return { body: { success: true, efforts: EFFORTS[payload.model] ?? [], defaultEffort: 'high' } }
}

function makeFetch(handler) {
  const requests = []
  return {
    requests,
    fetch: async (url, init = {}) => {
      const payload = JSON.parse(init.body || '{}')
      requests.push({ url, method: init.method, payload })
      const reply = await handler(payload, requests)
      const status = reply.status ?? 200
      return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => reply.body,
      }
    },
  }
}

async function flush() {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
}

async function waitFor(check, message) {
  for (let index = 0; index < 30; index += 1) {
    if (check()) return
    await flush()
  }
  assert.fail(message)
}

async function mountSettings(value, mutate = async () => true) {
  let component
  let snapshot = { status: 'ready', writable: true, revision: 7, value: { mode: 'current', provider: '', model: '', reasoningEffort: '', ...value } }
  const mutations = []
  const listeners = new Set()
  const form = {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async mutate(ops, revision) {
      mutations.push({ ops, revision })
      return mutate(ops, revision)
    },
  }
  plugin.apply({
    slots: {
      inject(name, callback) { return callback() },
      register(meta, registered) {
        if (meta.name === 'plugins.bundle.config' && meta.key === 'dsh-prompt-enhancer-workbuddy') component = registered
        return () => {}
      },
    },
    configForms: {
      get(namespace) {
        assert.equal(namespace, 'prompt-enhancer')
        return form
      },
    },
  })
  let renderer
  await act(async () => { renderer = TestRenderer.create(React.createElement(component, { form })) })
  return { renderer, mutations, form, listeners, getSnapshot: () => snapshot }
}

function select(renderer, id) {
  return renderer.root.findByProps({ id })
}

function optionValues(renderer, id) {
  return select(renderer, id).findAllByType('option').map(option => option.props.value)
}

async function unmount(renderer) {
  await act(async () => { renderer.unmount() })
}

test('settings loads dropdowns from the plugin endpoint and saves reasoningEffort', async () => {
  const mock = makeFetch(catalog)
  globalThis.fetch = mock.fetch
  const { renderer, mutations } = await mountSettings({ mode: 'custom', provider: 'p', model: 'm' })
  try {
    await waitFor(() => {
      const provider = select(renderer, 'dsh-pe-provider')
      const model = select(renderer, 'dsh-pe-model')
      const reasoning = select(renderer, 'dsh-pe-reasoning')
      return !provider.props.disabled && !model.props.disabled && !reasoning.props.disabled
    }, 'settings dropdowns did not finish loading')
    assert.equal(mock.requests.length, 3)
    assert.ok(mock.requests.every(request => request.url === '/api/prompt-enhancer/v2/options' && request.method === 'POST'))
    assert.equal(select(renderer, 'dsh-pe-provider').props.value, 'p')
    assert.equal(select(renderer, 'dsh-pe-model').props.value, 'm')
    assert.equal(select(renderer, 'dsh-pe-reasoning').props.value, '')
    assert.deepEqual(optionValues(renderer, 'dsh-pe-provider'), ['', 'p', 'q'])
    assert.deepEqual(optionValues(renderer, 'dsh-pe-model'), ['', 'm', 'm2'])
    assert.deepEqual(optionValues(renderer, 'dsh-pe-reasoning'), ['', 'low', 'high'])
    assert.equal(renderer.root.findByProps({ className: 'dsh-pe-save' }).props.disabled, false)

    await act(async () => {
      select(renderer, 'dsh-pe-reasoning').props.onChange({ target: { value: 'high' } })
    })
    const save = renderer.root.findByProps({ className: 'dsh-pe-save' })
    assert.equal(save.props.disabled, false)
    await act(async () => { await save.props.onClick() })
    assert.deepEqual(mutations, [{
      ops: [
        { op: 'set', path: ['mode'], value: 'custom' },
        { op: 'set', path: ['provider'], value: 'p' },
        { op: 'set', path: ['model'], value: 'm' },
        { op: 'set', path: ['reasoningEffort'], value: 'high' },
      ],
      revision: 7,
    }])
  } finally {
    await unmount(renderer)
  }
})

test('changing provider or model clears dependent selections and reloads their options', async () => {
  const mock = makeFetch(catalog)
  globalThis.fetch = mock.fetch
  const { renderer } = await mountSettings({ mode: 'custom', provider: 'p', model: 'm', reasoningEffort: 'high' })
  try {
    await waitFor(() => !select(renderer, 'dsh-pe-reasoning').props.disabled, 'initial reasoning options did not load')
    await act(async () => {
      select(renderer, 'dsh-pe-provider').props.onChange({ target: { value: 'q' } })
    })
    assert.equal(select(renderer, 'dsh-pe-provider').props.value, 'q')
    assert.equal(select(renderer, 'dsh-pe-model').props.value, '')
    assert.equal(select(renderer, 'dsh-pe-reasoning').props.value, '')
    await waitFor(() => {
      const model = select(renderer, 'dsh-pe-model')
      return !model.props.disabled && optionValues(renderer, 'dsh-pe-model').includes('q-m')
    }, 'models for the new provider did not load')
    assert.deepEqual(optionValues(renderer, 'dsh-pe-model'), ['', 'q-m'])
    assert.equal(mock.requests.some(request => request.payload.provider === 'q' && request.payload.model), false)

    await act(async () => {
      select(renderer, 'dsh-pe-model').props.onChange({ target: { value: 'q-m' } })
    })
    await waitFor(() => {
      const reasoning = select(renderer, 'dsh-pe-reasoning')
      return !reasoning.props.disabled && optionValues(renderer, 'dsh-pe-reasoning').includes('low')
    }, 'reasoning options for the new model did not load')
    assert.equal(select(renderer, 'dsh-pe-model').props.value, 'q-m')
    assert.equal(select(renderer, 'dsh-pe-reasoning').props.value, '')
    assert.deepEqual(optionValues(renderer, 'dsh-pe-reasoning'), ['', 'low'])
  } finally {
    await unmount(renderer)
  }
})

test('legacy values not present in catalogs stay selected and can fall back to model default', async () => {
  const mock = makeFetch(catalog)
  globalThis.fetch = mock.fetch
  const { renderer, mutations } = await mountSettings({
    mode: 'custom', provider: 'legacy-p', model: 'legacy-m', reasoningEffort: 'legacy-high',
  })
  try {
    await waitFor(() => !select(renderer, 'dsh-pe-reasoning').props.disabled, 'legacy options did not finish loading')
    assert.equal(select(renderer, 'dsh-pe-provider').props.value, 'legacy-p')
    assert.equal(select(renderer, 'dsh-pe-model').props.value, 'legacy-m')
    assert.equal(select(renderer, 'dsh-pe-reasoning').props.value, 'legacy-high')
    assert.ok(optionValues(renderer, 'dsh-pe-provider').includes('legacy-p'))
    assert.ok(optionValues(renderer, 'dsh-pe-model').includes('legacy-m'))
    assert.ok(optionValues(renderer, 'dsh-pe-reasoning').includes('legacy-high'))
    assert.equal(renderer.root.findAll(node => node.props.role === 'alert' && String(node.props.className).includes('dsh-pe-settings-error')).length, 1)
    assert.equal(mutations.length, 0)

    await act(async () => {
      select(renderer, 'dsh-pe-reasoning').props.onChange({ target: { value: '' } })
    })
    assert.equal(select(renderer, 'dsh-pe-reasoning').props.value, '')
    assert.equal(renderer.root.findAll(node => node.props.role === 'alert' && String(node.props.className).includes('dsh-pe-settings-error')).length, 0)
    assert.equal(renderer.root.findByProps({ className: 'dsh-pe-save' }).props.disabled, false)
  } finally {
    await unmount(renderer)
  }
})

test('provider catalog failure keeps the saved choice and supports retry', async () => {
  let providerCalls = 0
  const mock = makeFetch((payload) => {
    if (!payload.provider) {
      providerCalls += 1
      if (providerCalls === 1) return { status: 502, body: { success: false, code: 'options_error', error: 'catalog offline' } }
    }
    return catalog(payload)
  })
  globalThis.fetch = mock.fetch
  const { renderer } = await mountSettings({ mode: 'custom', provider: 'p', model: 'm', reasoningEffort: 'high' })
  try {
    await waitFor(() => renderer.root.findAllByProps({ className: 'dsh-pe-retry' }).length > 0, 'provider failure was not shown')
    assert.equal(select(renderer, 'dsh-pe-provider').props.value, 'p')
    assert.equal(select(renderer, 'dsh-pe-provider').props.disabled, true)
    assert.equal(select(renderer, 'dsh-pe-model').props.value, 'm')
    assert.equal(select(renderer, 'dsh-pe-reasoning').props.value, 'high')
    const retry = renderer.root.findByProps({ className: 'dsh-pe-retry' })
    await act(async () => { await retry.props.onClick() })
    await waitFor(() => !select(renderer, 'dsh-pe-provider').props.disabled, 'provider retry did not load options')
    assert.equal(select(renderer, 'dsh-pe-provider').props.value, 'p')
    assert.equal(select(renderer, 'dsh-pe-model').props.value, 'm')
    assert.equal(select(renderer, 'dsh-pe-reasoning').props.value, 'high')
    assert.equal(renderer.root.findAllByProps({ className: 'dsh-pe-retry' }).length, 0)
    assert.equal(providerCalls, 2)
  } finally {
    await unmount(renderer)
  }
})

test('current mode hides the dropdowns without requesting catalog options', async () => {
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    throw new Error('should not fetch')
  }
  const { renderer } = await mountSettings({ mode: 'current', provider: 'p', model: 'm', reasoningEffort: 'high' })
  try {
    await flush()
    assert.equal(calls, 0)
    assert.equal(renderer.root.findAllByProps({ id: 'dsh-pe-provider' }).length, 0)
    assert.equal(renderer.root.findAllByProps({ id: 'dsh-pe-model' }).length, 0)
    assert.equal(renderer.root.findAllByProps({ id: 'dsh-pe-reasoning' }).length, 0)
    assert.equal(renderer.root.findAllByProps({ className: 'dsh-pe-current' }).length, 1)
  } finally {
    await unmount(renderer)
  }
})

test('save stays actionable and validates missing selections on click', async () => {
  const mock = makeFetch(catalog)
  globalThis.fetch = mock.fetch
  const { renderer, mutations } = await mountSettings({ mode: 'custom', provider: '', model: '', reasoningEffort: '' })
  try {
    await waitFor(() => !select(renderer, 'dsh-pe-provider').props.disabled, 'providers did not load')
    const save = renderer.root.findByProps({ className: 'dsh-pe-save' })
    assert.equal(save.props.disabled, false)
    assert.equal(renderer.root.findAllByProps({ className: 'dsh-pe-settings-error' }).length, 0)

    await act(async () => { await save.props.onClick() })
    assert.equal(mutations.length, 0)
    let errors = renderer.root.findAllByProps({ className: 'dsh-pe-settings-error' })
    assert.equal(errors.length, 1)
    assert.match(JSON.stringify(errors[0].props.children), /provider/i)
    assert.equal(select(renderer, 'dsh-pe-provider').props['aria-invalid'], 'true')

    await act(async () => {
      select(renderer, 'dsh-pe-provider').props.onChange({ target: { value: 'p' } })
    })
    await waitFor(() => !select(renderer, 'dsh-pe-model').props.disabled, 'models did not load')
    await act(async () => {
      select(renderer, 'dsh-pe-model').props.onChange({ target: { value: 'm' } })
    })
    await waitFor(() => !select(renderer, 'dsh-pe-reasoning').props.disabled, 'efforts did not load')
    errors = renderer.root.findAllByProps({ className: 'dsh-pe-settings-error' })
    assert.equal(errors.length, 0)

    await act(async () => {
      renderer.root.findByProps({ className: 'dsh-pe-save' }).props.onClick()
    })
    assert.equal(mutations.length, 1)
    assert.deepEqual(mutations[0].ops.map(op => op.path[0]), ['mode', 'provider', 'model', 'reasoningEffort'])
  } finally {
    await unmount(renderer)
  }
})

test('clicking save with no changes reports an up-to-date state without mutating', async () => {
  const { renderer, mutations } = await mountSettings({ mode: 'current' })
  try {
    await act(async () => { await renderer.root.findByProps({ className: 'dsh-pe-save' }).props.onClick() })
    assert.equal(mutations.length, 0)
    assert.match(JSON.stringify(renderer.root.findAllByProps({ role: 'status' }).map(node => node.props.children)), /no unsaved changes|没有未保存/)
  } finally {
    await unmount(renderer)
  }
})
// 对话框边框效果：用轻量 DOM 桩验证宿主 composer card 上的类与脉冲环生命周期。
function makeComposerCard() {
  const classes = new Set()
  const children = []
  return {
    classes,
    children,
    classList: {
      add: (...names) => names.forEach(name => classes.add(name)),
      remove: (...names) => names.forEach(name => classes.delete(name)),
      contains: name => classes.has(name),
    },
    appendChild(el) { el.parent = this; children.push(el); return el },
    removeChild(el) { const i = children.indexOf(el); if (i >= 0) children.splice(i, 1) },
    querySelectorAll(selector) {
      const cls = selector.replace(/^\./, '')
      return children.filter(el => String(el.className || '').split(' ').includes(cls))
    },
  }
}

function makeDocument(card) {
  return {
    activeElement: null,
    querySelector(selector) { return selector === '[data-composer-card]' ? card : null },
    querySelectorAll() { return [] },
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        className: '',
        attrs: {},
        parent: null,
        setAttribute(key, value) { this.attrs[key] = value },
        remove() { if (this.parent) this.parent.removeChild(this) },
      }
    },
  }
}

function makeGatedSseFetch(text) {
  let release
  const gate = new Promise(resolve => { release = resolve })
  const payload = 'data: ' + JSON.stringify({ type: 'text', text }) + '\n\n' +
    'data: ' + JSON.stringify({ type: 'done', text }) + '\n\n'
  const bytes = new TextEncoder().encode(payload)
  return {
    release,
    fetch: async () => ({
      ok: true,
      status: 200,
      headers: { get: key => key.toLowerCase() === 'content-type' ? 'text/event-stream' : '' },
      body: {
        getReader() {
          let sent = false
          return {
            async read() {
              await gate
              if (sent) return { done: true }
              sent = true
              return { done: false, value: bytes }
            },
          }
        },
      },
    }),
  }
}

async function mountEnhanceButton(card, initialDraft = 'make this better') {
  let component
  plugin.apply({
    slots: {
      inject(name, callback) { return callback() },
      register(meta, registered) {
        if (meta.name === 'conversation.input.right') component = registered
        return () => {}
      },
    },
    configForms: { get() { return null } },
  })
  const store = { draft: initialDraft }
  const renderer = await act(async () => TestRenderer.create(
    React.createElement(component, {
      useInput: selector => selector(store.draft),
      inputActions: { setDraft: value => { store.draft = value } },
    }),
    {
      createNodeMock: element => element.type === 'button'
        ? { closest: selector => selector === '[data-composer-card]' ? card : null }
        : null,
    }
  ))
  return renderer
}

function button(renderer) {
  return renderer.root.findByProps({ className: 'dsh-pe-btn' })
}

function withComposerEnv(card, fn) {
  const saved = {
    document: globalThis.document,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    matchMedia: globalThis.window.matchMedia,
  }
  globalThis.document = makeDocument(card)
  globalThis.requestAnimationFrame = cb => setTimeout(cb, 0)
  globalThis.window.matchMedia = () => ({ matches: false })
  return Promise.resolve().then(fn).finally(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (key === 'matchMedia') globalThis.window.matchMedia = value
      else if (value === undefined) delete globalThis[key]
      else globalThis[key] = value
    }
  })
}

test('composer border glows while enhancing, pulses green on success, then clears', async () => {
  const card = makeComposerCard()
  await withComposerEnv(card, async () => {
    const { fetch: gatedFetch, release } = makeGatedSseFetch('Improved prompt')
    globalThis.fetch = gatedFetch
    const renderer = await mountEnhanceButton(card)
    try {
      assert.equal(button(renderer).props['data-state'], 'idle')
      assert.equal(card.classList.contains('dsh-pe-composer-glow'), false)
      assert.equal(card.children.length, 0)

      await act(async () => { button(renderer).props.onClick() })
      assert.equal(button(renderer).props['data-state'], 'busy')
      assert.equal(card.classList.contains('dsh-pe-composer-glow'), true)
      assert.equal(card.classList.contains('dsh-pe-composer-success'), false)
      assert.equal(card.children.length, 0)

      await act(async () => { release() })
      await waitFor(() => button(renderer).props['data-state'] === 'success', 'success state did not appear')
      assert.equal(card.classList.contains('dsh-pe-composer-glow'), false)
      assert.equal(card.classList.contains('dsh-pe-composer-success'), true)
      assert.deepEqual(card.children.map(el => el.className), [
        'dsh-pe-composer-ring',
        'dsh-pe-composer-ring dsh-pe-composer-ring--delay',
      ])
      assert.ok(card.children.every(el => el.attrs['aria-hidden'] === 'true'))
      // 原按钮层的成功反馈保持不变
      assert.equal(renderer.root.findAllByProps({ className: 'dsh-pe-pulse' }).length, 1)

      await act(async () => { await new Promise(resolve => setTimeout(resolve, 1600)) })
      assert.equal(button(renderer).props['data-state'], 'revert')
      assert.equal(card.classList.contains('dsh-pe-composer-glow'), false)
      assert.equal(card.classList.contains('dsh-pe-composer-success'), false)
      assert.equal(card.children.length, 0)
    } finally {
      await unmount(renderer)
    }
    assert.equal(card.classList.contains('dsh-pe-composer-glow'), false)
    assert.equal(card.children.length, 0)
  })
})

test('cancelling enhancement clears composer border effects', async () => {
  const card = makeComposerCard()
  await withComposerEnv(card, async () => {
    let rejectOnAbort
    globalThis.fetch = async (url, options = {}) => ({
      ok: true,
      status: 200,
      headers: { get: key => key.toLowerCase() === 'content-type' ? 'text/event-stream' : '' },
      body: {
        getReader() {
          return {
            read() {
              return new Promise((resolve, reject) => {
                const done = () => resolve({ done: true })
                if (options.signal?.aborted) { done(); return }
                options.signal?.addEventListener('abort', done, { once: true })
                rejectOnAbort = reject
              })
            },
          }
        },
      },
    })
    const renderer = await mountEnhanceButton(card)
    try {
      await act(async () => { button(renderer).props.onClick() })
      assert.equal(card.classList.contains('dsh-pe-composer-glow'), true)
      await act(async () => { await button(renderer).props.onClick() })
      assert.equal(card.classList.contains('dsh-pe-composer-glow'), false)
      assert.equal(card.classList.contains('dsh-pe-composer-success'), false)
      assert.equal(card.children.length, 0)
    } finally {
      await unmount(renderer)
      if (rejectOnAbort) rejectOnAbort(new Error('cleanup'))
    }
  })
})
