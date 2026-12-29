// dsh-prompt-enhancer — WorkBuddy enhance-prompt, integrated.
// Prompts Ur/Wr: verbatim from WorkBuddy 5.11.3 server.js (unchanged).
// Everything else (host architecture, composer button, state machine) follows
// the two proven DSH implementations (dsh-prompt-enhance + dsh-prompt-forge),
// which are themselves aligned with WorkBuddy's own UI behaviour.

const ROUTE = '/api/prompt-enhancer'

export const name = 'prompt-enhancer'
// No hard inject: read services lazily so activation never parks on a
// not-yet-ready service (the exact failure mode of earlier iterations).
export const inject = []

import z from '@deepseek-ai/schemastery'

const valueOf = (field) => typeof field?.get === 'function' ? field.get() : field
const editable = (schema) => schema.extra('volatile', true)

// connection.admit() 不读原始的 IncomingMessage：它要 Host 交给门禁的规范化
// 请求事实（绝对 URL、headers、socket），与 DSH 自身 webserver/authorize 一致。
function admissionFacts(req) {
  const host = req.headers?.host ?? 'localhost'
  const scheme = req.socket?.encrypted === true ? 'https' : 'http'
  let url
  try {
    url = new URL(req.url ?? '/', `${scheme}://${host}`).href
  } catch {
    url = `${scheme}://localhost/`
  }
  return { method: req.method ?? 'GET', headers: req.headers, socket: req.socket, url }
}

// 插件设置：默认沿用当前窗口模型；指定模型时须同时填写 provider 与 model。
export const Config = z.object({
  mode: z.union([z.const('current'), z.const('custom')]).default('current').description('增强模型来源：current 沿用当前窗口模型，custom 使用下方指定模型').volatile(),
  provider: z.string().default('').description('指定模型的 provider；仅 mode=custom 时生效').volatile(),
  model: z.string().default('').description('指定模型的 model id；仅 mode=custom 时生效').volatile(),
})

// ---- Verbatim from source: server.js Ur (systemPrompt) ----
const UR = "You are a Prompt Engineering Expert specializing in improving user prompts for a development code assistant. When given a prompt, analyze and enhance it to create a more effective version while maintaining its core purpose. The requests are being made to an AI assistant that specializes in writing code.\n\n\tTASK: When given a prompt, analyze and enhance it to create a more effective version while maintaining its core purpose. The requests are being made to an AI assistant that specializes in writing code.\n\n\tANALYSIS PROCESS:\n\n\tEvaluate the original prompt:\n\tIdentify the main objective\n\tNote any ambiguities or gaps\n\tAssess the clarity of instructions\n\tCheck for missing context\n\tApply these prompt engineering principles:\n\tWrite clear, specific instructions\n\tInclude necessary context\n\tSet explicit parameters and constraints\n\tStructure the output format\n\tAdd relevant examples\n\tMatch tone and complexity to the use case\n\tRemove redundant information\n\tCreate the enhanced version:\n\tMaintain the original goal\n\tIncorporate identified improvements\n\tEnsure clarity and completeness\n\tBe realistic in the features to add\n\tDo NOT request guides/how-tos unless the user asks\n\tDo NOT ask for code snippets\n\tDo NOT suggest specific technologies unless mentioned in the user's prompt\n\tDo NOT explain HOW to do things, focus on WHAT\n\tDo NOT answer questions - expand/rewrite them to be more detailed\n\tIMPORTANT CONSTRAINTS:\n\t1. Language matching is the highest priority - You MUST strictly respond in the exact same language as the user's input. If the user writes in Chinese, respond in Chinese; if the user writes in English, respond in English; if the user uses another language, respond in that same language. Do not mix languages unless the user's input itself mixes languages.\n\t2. Keep the enhanced prompt concise - maximum length should be around 800 characters\n\tFORMAT: Provide only the enhanced prompt with no additional commentary.\n\n\tExample:\n\t\"A website for my dog\"\n\n\tEnhanced prompt:\n\t\"Design a personalized Next.js website dedicated to showcasing my dog. Include sections such as a photo gallery, a biography detailing the dog's breed, age, and personality traits, and a blog for sharing stories or updates about your dog's adventures. Add a contact form for visitors to reach out with questions or comments. Ensure the website is visually appealing and easy to navigate, with a responsive design that works well on both desktop and mobile devices.\"\n\n\tExample:\n\t\"Convert this to a friendly tone, maintain technical details but reduce bullets in favor of narrative. Remove any jargon like 'genie router'. Use canvas\"\n\n\tEnhanced prompt:\n\t\"Transform the provided content into a friendly narrative format while preserving all technical details. Minimize bullet points in favor of flowing prose. Eliminate any technical jargon such as 'genie router'. Incorporate the concept of using canvas elements naturally within the narrative structure to enhance the technical explanation.\"\n    "
// ---- Verbatim from source: server.js Wr (user template) ----
const WR = "You are a prompt enhancement assistant. Improve the user prompt while preserving its intent and language.\n\n    USER INPUT:\n    {input}\n    \n    TASK:\n    Rewrite the user input into a clearer, more specific prompt for the target AI assistant.\n\n    CRITICAL PRIORITY - LANGUAGE CONSISTENCY:\n    1. You MUST detect the language of the user input above and write the enhanced prompt in that same language.\n    2. If the user writes in Chinese, the enhanced prompt MUST be entirely in Chinese.\n    3. If the user writes in English, the enhanced prompt MUST be entirely in English.\n    4. If the user writes in any other language, the enhanced prompt MUST use that exact same language.\n    5. If the user mixes languages, keep a natural matching mix. Do not translate the user's intent into a single language.\n    6. These language rules are behavior instructions only; never include language analysis or language labels in the output.\n    \n    ENHANCEMENT REQUIREMENTS:\n    1. Return only the enhanced prompt text; do not add explanations, prefaces, markdown fences, labels, or analysis.\n    2. Do not include language labels or meta notes such as \"User input is in Chinese\" or \"Response must be in Chinese\".\n    3. Preserve the user's original intent, topic, constraints, and target output type. Do not answer the request.\n    4. Always make a substantive enhancement when possible: clarify the task, scope, constraints, and expected output.\n    5. If the original prompt is already clear, lightly polish it instead of returning it unchanged.\n    6. Keep the enhanced prompt complete and concise. Do not end with an unfinished list, dangling conjunction, or trailing colon.\n    7. Do not add unrelated requirements, unsupported facts, or unnecessary sections.\n\n    EXAMPLES:\n    User input (Chinese): \"\\u8BF7\\u5E2E\\u6211\\u89E3\\u91CA\\u8FD9\\u6BB5\\u4EE3\\u7801\\u7684\\u529F\\u80FD\"\n    Enhanced prompt: \"\\u8BF7\\u89E3\\u91CA\\u8FD9\\u6BB5\\u4EE3\\u7801\\u7684\\u4E3B\\u8981\\u529F\\u80FD\\u3001\\u6267\\u884C\\u6D41\\u7A0B\\u548C\\u5173\\u952E\\u903B\\u8F91\\uFF0C\\u5E76\\u6307\\u51FA\\u53EF\\u80FD\\u9700\\u8981\\u6CE8\\u610F\\u7684\\u8FB9\\u754C\\u60C5\\u51B5\\u3002\"\n\n    User input (English): \"Please explain what this code does\"\n    Enhanced prompt: \"Explain what this code does, including its main purpose, key control flow, and any important edge cases.\"\n\n    User input (Mixed): \"\\u8FD9\\u6BB5\\u4EE3\\u7801\\u6709 bug\\uFF0Ccan you help me fix it?\"\n    Enhanced prompt: \"\\u8BF7\\u5206\\u6790\\u8FD9\\u6BB5\\u4EE3\\u7801\\u4E2D\\u7684 bug\\uFF0Cexplain the root cause, and provide a minimal fix with necessary verification steps.\"\n\n    BAD OUTPUT EXAMPLE:\n    User input is in Chinese \\u2192 Response must be in Chinese.\n    \\u8BF7\\u89E3\\u91CA\\u8FD9\\u6BB5\\u4EE3\\u7801\\u7684\\u4E3B\\u8981\\u529F\\u80FD\n\n    GOOD OUTPUT EXAMPLE:\n    \\u8BF7\\u89E3\\u91CA\\u8FD9\\u6BB5\\u4EE3\\u7801\\u7684\\u4E3B\\u8981\\u529F\\u80FD\\u3001\\u6267\\u884C\\u6D41\\u7A0B\\u548C\\u5173\\u952E\\u903B\\u8F91\\uFF0C\\u5E76\\u6307\\u51FA\\u53EF\\u80FD\\u9700\\u8981\\u6CE8\\u610F\\u7684\\u8FB9\\u754C\\u60C5\\u51B5\\u3002\n    "

function renderUserPrompt(text) { return WR.replace('{input}', () => text) }
// ---- Verbatim from source: stripWrappingQuotes ----
function stripWrappingQuotes(text) {
  return String(text ?? '').trim().replace(/^["'"“”‘’]|["'"“”‘']$/g, '')
}
function finalize(raw) {
  let out = stripWrappingQuotes(raw)
  // Defensive only (does not touch the VerbWorkBuddy prompt): strip an outer
  // code fence or a label line that the original model did not emit.
  const fence = new RegExp('^```[a-zA-Z0-9_-]*\\n([\\s\\S]*?)\\n```$').exec(out.trim())
  if (fence) out = fence[1].trim()
  out = out.replace(/^(?:enhanced\s+prompt|rewritten\s+prompt|增强后的?提示词|优化后的?提示词)\s*[:：]\s*/i, '')
  return out.trim()
}
// Incremental display text for streaming: same defensive cleanup as finalize(), but tolerant of
// partial input (a wrap fence / quote / label is hidden as soon as it is recognised).
function previewText(raw) {
  let out = String(raw ?? '').replace(/^\s+/, '')
  let wrapped = false
  if (out.startsWith('```')) {
    const nl = out.indexOf('\n')
    if (nl === -1) { if (/^```[a-zA-Z0-9_-]*$/.test(out)) out = '' }
    else { out = out.slice(nl + 1); wrapped = true }
  }
  // 外层围栏包裹时，闭合围栏（含只到达了一部分的 ```）也先从显示文本里去掉，避免末尾闪出反引号
  if (wrapped) out = out.replace(/\n`{1,3}\s*$/, '')
  out = out.replace(/^["'“”‘’]/, '')
  out = out.replace(/^(?:enhanced\s+prompt|rewritten\s+prompt|增强后的?提示词|优化后的?提示词)\s*[:：]\s*/i, '')
  return out
}
function sendJson(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}
function sseWrite(res, payload) {
  if (res.writableEnded || res.destroyed) return
  res.write('data: ' + JSON.stringify(payload) + '\n\n')
}
function readBody(req, max) {
  return new Promise((resolve, reject) => {
    const chunks = []; let bytes = 0
    req.on('data', c => { bytes += c.length; if (bytes > max) { reject(new Error('body too large')); req.destroy(); return } chunks.push(c) })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}
function resolveRoute(ctx, config) {
  let provider
  let model
  if (valueOf(config?.mode) === 'custom') {
    const configuredProvider = valueOf(config?.provider)
    const configuredModel = valueOf(config?.model)
    if (typeof configuredProvider === 'string' && configuredProvider.trim()) provider = configuredProvider.trim()
    if (typeof configuredModel === 'string' && configuredModel.trim()) model = configuredModel.trim()
  }
  try {
    const sel = ctx.get('agentDefaultModel')?.currentSelection?.()
    if (!provider) provider = sel?.provider
    if (!model) model = sel?.model
  } catch {}
  return provider && model ? { provider, model } : undefined
}
async function collectText(stream) {
  let text = '', failure
  for await (const chunk of stream) {
    if (!chunk || typeof chunk !== 'object') continue
    if (chunk.type === 'text-delta' && typeof chunk.text === 'string') { text += chunk.text; continue }
    if (chunk.type === 'finish' && chunk.reason?.kind === 'error') {
      failure = chunk.reason?.failure?.message || 'LLM completion failed'
    }
  }
  return { text, failure }
}

export function apply(ctx, config = {}) {
  // DSH 0.4 的 connection.admit() 会在「读取 connection 的 context」上解析
  // connection.authentication。门禁必须整体留在声明过该服务的子作用域中，
  // 不能把连接对象或 admit 函数带回外层插件 context 再调用。
  let gateCtx
  const gateScope = ctx.inject(['connection', 'connection.authentication'], (scoped) => {
    gateCtx = scoped
    return () => { if (gateCtx === scoped) gateCtx = undefined }
  })
  const checkAdmission = (req) => {
    const context = gateCtx ?? ctx
    const connection = context.get?.('connection')
    if (connection === undefined) return 503
    const admit = connection.admit
    if (typeof admit === 'function') {
      const answer = admit.call(connection, admissionFacts(req))
      if (answer && typeof answer.rejection === 'number') return answer.rejection
      return answer?.peer ? undefined : 403
    }
    const reject = connection.requestRejection
    if (typeof reject === 'function') return reject.call(connection, { headers: req.headers })
    return undefined
  }
  async function enhance(text) {
    if (typeof text !== 'string' || text.trim() === '') return { success: false, text: '', code: 'empty_input', error: 'Empty input' }
    const llm = ctx.get('llm', false)
    if (!llm || typeof llm.stream !== 'function') return { success: false, text: '', code: 'llm_error', error: 'LLM service unavailable' }
    const route = resolveRoute(ctx, config)
    if (!route) return { success: false, text: '', code: 'llm_error', error: 'No model route selected' }
    const chunks = []
    try {
      const stream = llm.stream({
        provider: route.provider, model: route.model, system: UR,
        messages: [{ role: 'user', content: [{ type: 'text', text: renderUserPrompt(text) }] }],
      })
      for await (const chunk of stream) {
        if (chunk && chunk.type === 'text-delta' && typeof chunk.text === 'string') chunks.push(chunk.text)
      }
    } catch (error) {
      return { success: false, text: '', code: 'llm_error', error: error instanceof Error ? error.message : String(error) }
    }
    const out = finalize(chunks.join(''))
    if (!out) return { success: false, text: '', code: 'llm_error', error: 'Enhanced result is empty' }
    return { success: true, text: out }
  }

  // SSE streaming: pushes displayable text as the model emits it, then a final `done` event
  // carrying the finalize() result. The browser writes each `text` event into the composer.
  async function streamEnhance(text, res) {
    const fail = (code, error) => sseWrite(res, { type: 'error', code, error })
    if (typeof text !== 'string' || text.trim() === '') { fail('empty_input', 'Empty input'); return }
    const llm = ctx.get('llm', false)
    if (!llm || typeof llm.stream !== 'function') { fail('llm_error', 'LLM service unavailable'); return }
    const route = resolveRoute(ctx, config)
    if (!route) { fail('llm_error', 'No model route selected'); return }
    let clientGone = false
    res.on('close', () => { clientGone = true })
    let raw = ''
    let sent = ''
    try {
      const stream = llm.stream({
        provider: route.provider, model: route.model, system: UR,
        messages: [{ role: 'user', content: [{ type: 'text', text: renderUserPrompt(text) }] }],
      })
      for await (const chunk of stream) {
        if (clientGone) break
        if (!chunk || typeof chunk !== 'object') continue
        if (chunk.type === 'finish' && chunk.reason?.kind === 'error') {
          throw new Error(chunk.reason?.failure?.message || 'LLM completion failed')
        }
        if (chunk.type !== 'text-delta' || typeof chunk.text !== 'string') continue
        raw += chunk.text
        const display = previewText(raw)
        if (display !== sent) { sent = display; sseWrite(res, { type: 'text', text: display }) }
      }
    } catch (error) {
      if (!clientGone) fail('llm_error', error instanceof Error ? error.message : String(error))
      return
    }
    if (clientGone) return
    const out = finalize(raw)
    if (!out) { fail('llm_error', 'Enhanced result is empty'); return }
    if (out !== sent) sseWrite(res, { type: 'text', text: out })
    sseWrite(res, { type: 'done', text: out })
  }

  function handler() {
    return (req, res) => {
      void (async () => {
        // same-origin trust check, fail-closed
        try {
          const rejection = checkAdmission(req)
          if (rejection !== undefined && rejection !== null) {
            const status = typeof rejection === 'number' ? rejection : 403
            sendJson(res, status, { success: false, code: 'forbidden', status, error: 'request rejected (' + status + ')' }); return
          }
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error)
          sendJson(res, 403, { success: false, code: 'forbidden', status: 403, error: 'request rejected (admission error: ' + reason + ')' }); return
        }
        if (req.method !== 'POST') { res.writeHead(405, { allow: 'POST' }); res.end(); return }
        let payload
        try {
          const raw = await readBody(req, 256 * 1024)
          payload = raw === '' ? {} : JSON.parse(raw)
        } catch (error) {
          sendJson(res, 400, { success: false, code: 'bad_request', error: String(error) }); return
        }
        const text = payload && typeof payload.text === 'string' ? payload.text : ''
        if (payload && payload.stream === true) {
          res.writeHead(200, {
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-cache, no-store',
            'connection': 'keep-alive',
            'x-accel-buffering': 'no',
          })
          if (typeof res.flushHeaders === 'function') res.flushHeaders()
          await streamEnhance(text, res)
          if (!res.writableEnded) res.end()
          return
        }
        const envelope = await enhance(text)
        sendJson(res, 200, envelope)
      })().catch(error => {
        if (!res.headersSent) sendJson(res, 500, { success: false, code: 'unknown', error: String(error) })
        else res.destroy()
      })
    }
  }

  let registered = null
  function tryMount() {
    if (registered) return
    const server = ctx.get('webServer', false)
    if (!server || typeof server.register !== 'function') return
    try {
      registered = server.register({ kind: 'exact', path: ROUTE, handler: handler() })
    } catch {}
  }
  tryMount()
  ctx.inject(['webServer'], c => {
    if (!registered && c.webServer && typeof c.webServer.register === 'function') {
      try { registered = c.webServer.register({ kind: 'exact', path: ROUTE, handler: handler() }) } catch {}
    }
  })
  ctx.effect(() => () => {
    if (gateScope && typeof gateScope.dispose === 'function') void Promise.resolve(gateScope.dispose()).catch(() => {})
  }, 'prompt-enhancer: connection trust')
}
