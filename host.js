/**
 * dsh-ctxirang-token-hub — Token Plan 个人版 / 企业版 provider hub.
 *
 * Registers both Token Plans as DSH model providers. The user only configures
 * an APP Key per plan plus an enabled toggle on the plugin's own settings page;
 * every other connection fact (endpoints, model catalog) is fixed here.
 *
 * Both plans expose the same gateway:
 *   OpenAI-compatible : https://ai.ctaigw.cn/coding/v1/chat/completions
 *   Anthropic-compatible: https://ai.ctaigw.cn/coding/v1/messages
 * Models are served over the OpenAI-compatible protocol (openai-completions);
 * the OpenAI SDK posts to `{base}/chat/completions`, so the model baseUrl is
 * `https://ai.ctaigw.cn/coding/v1`.
 */
import z from '@deepseek-ai/schemastery'

const PLUGIN_ID = 'dsh-ctxirang-token-hub'
const PERSONAL_ROUTE = 'ctxirang-personal'
const ENTERPRISE_ROUTE = 'ctxirang-enterprise'
const PLAN_KEYS = { [PERSONAL_ROUTE]: 'personal', [ENTERPRISE_ROUTE]: 'enterprise' }
const PLAN_LABELS = {
  [PERSONAL_ROUTE]: 'Token Plan 个人版',
  [ENTERPRISE_ROUTE]: 'Token Plan 企业版',
}

/** OpenAI SDK appends `/chat/completions` to this. */
const GATEWAY_BASE_URL = 'https://ai.ctaigw.cn/coding/v1'
const MODEL_CATALOG = [
  { id: 'deepseek-v4.1-flash-1017', name: 'DeepSeek V4.1 Flash (1017)' },
  { id: 'minimax-m3', name: 'MiniMax M3' },
  { id: 'kimi-k2.6', name: 'Kimi K2.6' },
  { id: 'glm-5.1', name: 'GLM 5.1' },
  { id: 'glm-5.2', name: 'GLM 5.2' },
  { id: 'deepseek-v4-flash-0731-new', name: 'DeepSeek V4 Flash (0731)' },
  { id: 'deepseek-v4-pro-0813', name: 'DeepSeek V4 Pro (0813)' },
  { id: 'glm-5.3', name: 'GLM 5.3' },
  { id: 'ctyun-smart-router', name: '天翼云智能路由 (ctyun-smart-router)' },
]
// Connectivity probe uses the smart router: cheapest sensible "real request" target.
const TEST_MODEL = 'ctyun-smart-router'
const CONTEXT_WINDOW = 131072
const MAX_TOKENS = 16384
const STREAM_IDLE_TIMEOUT_MS = 300000
/** Mirrors dsh-connect-workbuddy: omitting these made image budgets divide by undefined. */
const REQUEST_IMAGE_BUDGETS = {
  maxRequestImages: 1000000,
  imageOffloadCountQuantum: 1000000,
  maxRequestImageBytes: 20971520,
  requestImagePixelBudget: 4194304,
  requestImageMaxBytes: 1048576,
}

const asVolatile = (schema) => (typeof schema.volatile === 'function' ? schema.volatile() : schema)

const planConfig = (label) => asVolatile(z.object({
  enabled: z.boolean().default(false).description(`启用${label}（关闭后其模型从模型列表撤下）`),
  appKey: z.string().role('secret').default('').description(`${label} 的 APP Key`),
}).description(label))

export const Config = z.object({
  personal: planConfig('Token Plan 个人版'),
  enterprise: planConfig('Token Plan 企业版'),
}).description('星辰TokenHub 配置')

export const name = PLUGIN_ID
export const inject = ['llm']

/** Volatile fields resolve to `{ get(): T }` at runtime; unwrap defensively. */
const unwrapVolatile = (value) => (value !== null && typeof value === 'object' && typeof value.get === 'function' ? value.get() : value)

const normalizeAppKey = (value) => (typeof value === 'string' ? value.trim() : '')

const isValidAppKeyChars = (key) => key.length > 0 && !/[\x00-\x20\x7f-\uffff]/.test(key)

const isLoopbackAddress = (address) => {
  if (typeof address !== 'string' || address.length === 0) return false
  return /^127\./.test(address) || address === '::1' || /^::ffff:127\./i.test(address)
}

const isLoopbackRequest = (req) => isLoopbackAddress(req?.socket?.remoteAddress ?? '')

const parseAuthority = (authority, scheme = 'http:') => {
  try {
    return new URL(`${scheme}//${authority}`)
  } catch {
    return undefined
  }
}

const isLoopbackHostname = (hostname) => (
  hostname === 'localhost'
  || hostname.endsWith('.localhost')
  || /^127(?:\.\d{1,3}){3}$/.test(hostname)
  || hostname === '[::1]'
)

const isSafeLoopbackHeaders = (req) => {
  const headers = req?.headers ?? {}
  if (headers['sec-fetch-site'] === 'cross-site') return false
  const host = typeof headers.host === 'string' ? headers.host : undefined
  if (host === undefined) return false
  const hostUrl = parseAuthority(host)
  if (hostUrl === undefined || !isLoopbackHostname(hostUrl.hostname)) return false
  const origin = typeof headers.origin === 'string' ? headers.origin : undefined
  if (origin === undefined) return true
  let originUrl
  try {
    originUrl = new URL(origin)
  } catch {
    return false
  }
  if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') return false
  const expectedHost = parseAuthority(host, originUrl.protocol)
  return expectedHost !== undefined && originUrl.host === expectedHost.host
}

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const readJsonBody = async (req, limit = 65536) => {
  const contentType = typeof req?.headers?.['content-type'] === 'string' ? req.headers['content-type'].trim() : ''
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
    throw new HttpError(415, 'Content-Type must be application/json')
  }
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.byteLength
    if (size > limit) {
      req.resume?.()
      throw new HttpError(413, 'request body too large')
    }
    chunks.push(buffer)
  }
  let parsed
  try {
    parsed = JSON.parse(Buffer.concat(chunks, size).toString('utf8'))
  } catch (error) {
    throw new HttpError(400, `invalid JSON body: ${String(error?.message ?? error)}`)
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new HttpError(400, 'request body must be a JSON object')
  }
  return parsed
}

export async function apply(ctx, config) {
  const log = (message, error) => {
    try { error === undefined ? ctx.logger.info(`${PLUGIN_ID}: ${message}`) : ctx.logger.error(`${PLUGIN_ID}: ${message}`, error) } catch {}
  }

  let stopped = false
  const llmDisposers = []
  ctx.effect(() => () => {
    stopped = true
    while (llmDisposers.length > 0) {
      const dispose = llmDisposers.pop()
      try { dispose?.() } catch {}
    }
  })

  ctx.inject(['settings'], (sctx) => {
    try {
      sctx.effect(() => sctx.settings.configure({ auto: false }, ctx.fiber))
    } catch (error) {
      log('settings presentation configuration failed', error)
    }
  })

  const settingsNs = ctx.fiber?.entry?.options?.id ?? PLUGIN_ID
  const health = { deps: {}, registration: { ok: false, reason: 'initializing' } }

  const readPlan = (planKey) => {
    const raw = unwrapVolatile(unwrapVolatile(config)?.[planKey]) ?? {}
    return {
      enabled: raw.enabled === true,
      appKey: normalizeAppKey(raw.appKey),
    }
  }

  const describePlan = (planKey) => {
    const plan = readPlan(planKey)
    return { enabled: plan.enabled, hasKey: plan.appKey.length > 0 }
  }

  /** Set once LLM routes are up; lets __state prove end-to-end model resolution. */
  let adapterRef

  const sendJson = (res, status, body, extraHeaders) => {
    res.statusCode = status
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
    if (extraHeaders !== undefined) {
      for (const [key, value] of Object.entries(extraHeaders)) res.setHeader(key, value)
    }
    res.end(JSON.stringify(body))
  }

  const admitHttpRequest = (req, res, { allowLoopbackCurlGet = false } = {}) => {
    const connection = ctx.get('connection')
    if (typeof connection?.requestRejection === 'function') {
      const rejection = connection.requestRejection(req)
      if (rejection === undefined) return true
      if (rejection === 401 && allowLoopbackCurlGet && isLoopbackRequest(req) && isSafeLoopbackHeaders(req)) {
        return true
      }
      sendJson(res, rejection, { error: rejection === 401 ? 'unauthorized' : 'forbidden' })
      return false
    }
    if (isLoopbackRequest(req) && isSafeLoopbackHeaders(req)) return true
    sendJson(res, 403, { error: 'loopback only' })
    return false
  }

  // ---------------------------------------------------------------------------
  // Settings-card routes. Registered on optional `webServer` so non-web
  // profiles (CLI / Headless) still activate LLM routes cleanly.
  // ---------------------------------------------------------------------------
  ctx.inject(['webServer'], (webCtx) => {
    try {
      webCtx.effect(() => webCtx.webServer.register({
        kind: 'exact',
        path: `/plugins/${PLUGIN_ID}/__state`,
        handler: async (req, res) => {
          if (req.method !== 'GET' && req.method !== 'HEAD') {
            return sendJson(res, 405, { error: 'method not allowed' }, { allow: 'GET, HEAD' })
          }
          if (!admitHttpRequest(req, res, { allowLoopbackCurlGet: true })) return
          const routeModels = {}
          for (const route of [PERSONAL_ROUTE, ENTERPRISE_ROUTE]) {
            if (adapterRef === undefined) break
            try {
              const listed = await adapterRef.listModels(route)
              if (listed.length > 0) routeModels[route] = listed.map((model) => model.id)
            } catch {
              // Unresolved key / disabled route simply offers no models; plans below say why.
            }
          }
          sendJson(res, 200, {
            ns: settingsNs,
            models: MODEL_CATALOG.map((model) => model.id),
            baseUrl: GATEWAY_BASE_URL,
            deps: health.deps,
            registration: health.registration,
            routeModels,
            plans: {
              personal: describePlan('personal'),
              enterprise: describePlan('enterprise'),
            },
          })
        },
      }), `${PLUGIN_ID}: GET /__state`)

      webCtx.effect(() => webCtx.webServer.register({
        kind: 'exact',
        path: `/plugins/${PLUGIN_ID}/__test`,
        handler: async (req, res) => {
          if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' }, { allow: 'POST' })
          if (!admitHttpRequest(req, res)) return
          let body
          try {
            body = await readJsonBody(req)
          } catch (error) {
            return sendJson(res, error instanceof HttpError ? error.status : 400, { error: String(error?.message ?? error) })
          }
          const planKey = body?.plan
          if (planKey !== 'personal' && planKey !== 'enterprise') {
            return sendJson(res, 400, { error: 'body must be {plan: "personal" | "enterprise", appKey?: string}' })
          }
          if (body.appKey !== undefined && typeof body.appKey !== 'string') {
            return sendJson(res, 400, { error: 'appKey must be a string' })
          }
          const draftKey = body.appKey !== undefined ? normalizeAppKey(body.appKey) : ''
          const keyToTest = draftKey.length > 0 ? draftKey : readPlan(planKey).appKey
          if (keyToTest.length === 0) {
            return sendJson(res, 400, { error: `plan "${planKey}" has no APP Key configured` })
          }
          if (!isValidAppKeyChars(keyToTest)) {
            return sendJson(res, 400, { error: 'APP Key contains invalid characters (spaces, newlines, or non-ASCII)' })
          }
          const startedAt = Date.now()
          const controller = new AbortController()
          const timer = setTimeout(() => controller.abort(), 20000)
          try {
            // Real request against the gateway's OpenAI-compatible endpoint.
            // The key itself is never echoed back or logged.
            const upstream = await fetch(`${GATEWAY_BASE_URL}/chat/completions`, {
              method: 'POST',
              headers: {
                'content-type': 'application/json',
                authorization: `Bearer ${keyToTest}`,
              },
              body: JSON.stringify({
                model: TEST_MODEL,
                messages: [{ role: 'user', content: 'ping' }],
                max_tokens: 8,
                stream: false,
              }),
              signal: controller.signal,
            })
            const ms = Date.now() - startedAt
            const text = await upstream.text().catch(() => '')
            if (upstream.ok) {
              let reply = ''
              try {
                const parsed = JSON.parse(text)
                reply = String(parsed?.choices?.[0]?.message?.content ?? '').slice(0, 120)
              } catch { /* non-JSON 2xx body: still a success */ }
              sendJson(res, 200, { ok: true, status: upstream.status, ms, model: TEST_MODEL, reply })
            } else {
              sendJson(res, 200, { ok: false, status: upstream.status, ms, error: text.slice(0, 300) || `HTTP ${upstream.status}` })
            }
          } catch (error) {
            const ms = Date.now() - startedAt
            const reason = error?.name === 'AbortError' ? 'timeout after 20s' : String(error?.message ?? error)
            sendJson(res, 200, { ok: false, status: 0, ms, error: reason })
          } finally {
            clearTimeout(timer)
          }
        },
      }), `${PLUGIN_ID}: POST /__test`)

      webCtx.effect(() => webCtx.webServer.register({
        kind: 'exact',
        path: `/plugins/${PLUGIN_ID}/__save`,
        handler: async (req, res) => {
          if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' }, { allow: 'POST' })
          if (!admitHttpRequest(req, res)) return
          let body
          try {
            body = await readJsonBody(req)
          } catch (error) {
            return sendJson(res, error instanceof HttpError ? error.status : 400, { error: String(error?.message ?? error) })
          }
          const ops = Array.isArray(body?.ops) ? body.ops : undefined
          if (ops === undefined || ops.length === 0 || ops.length > 4) {
            return sendJson(res, 400, { error: 'body must be {ops: [{op:"set"|"unset", path:[...], value?}]}' })
          }
          const normalizedOps = []
          for (const op of ops) {
            const path = Array.isArray(op?.path) ? op.path : undefined
            if ((op?.op !== 'set' && op?.op !== 'unset') || path === undefined || path.length !== 2) {
              return sendJson(res, 400, { error: 'each op must be {op:"set"|"unset", path:[plan, field], value?}' })
            }
            if (!['personal', 'enterprise'].includes(path[0]) || !['enabled', 'appKey'].includes(path[1])) {
              return sendJson(res, 400, { error: `field not editable here: ${path.join('.')}` })
            }
            if (path[1] === 'enabled') {
              if (op.op !== 'set' || typeof op.value !== 'boolean') {
                return sendJson(res, 400, { error: 'enabled requires a boolean set value' })
              }
              normalizedOps.push({ op: 'set', path: [path[0], path[1]], value: op.value })
              continue
            }
            if (op.op === 'set') {
              if (typeof op.value !== 'string') {
                return sendJson(res, 400, { error: 'appKey requires a string value' })
              }
              const trimmed = normalizeAppKey(op.value)
              if (trimmed.length > 0 && !isValidAppKeyChars(trimmed)) {
                return sendJson(res, 400, { error: 'APP Key contains invalid characters (spaces, newlines, or non-ASCII)' })
              }
              normalizedOps.push(trimmed.length === 0
                ? { op: 'unset', path: [path[0], path[1]] }
                : { op: 'set', path: [path[0], path[1]], value: trimmed })
            } else {
              normalizedOps.push({ op: 'unset', path: [path[0], path[1]] })
            }
          }
          const settings = ctx.get('settings')
          if (settings === undefined) return sendJson(res, 500, { error: 'settings service unavailable' })

          for (const planKey of ['personal', 'enterprise']) {
            const initial = readPlan(planKey)
            let nextEnabled = initial.enabled
            let nextKey = initial.appKey
            let touched = false
            let clearsKey = false
            for (const op of normalizedOps) {
              if (op.path[0] !== planKey) continue
              touched = true
              if (op.path[1] === 'enabled') {
                nextEnabled = op.value === true
              } else if (op.path[1] === 'appKey') {
                if (op.op === 'unset') {
                  nextKey = ''
                  clearsKey = true
                } else {
                  nextKey = op.value
                  if (nextKey.length === 0) clearsKey = true
                }
              }
            }
            if (touched && nextEnabled && nextKey.length === 0) {
              if (clearsKey && initial.appKey.length > 0) {
                return sendJson(res, 400, { error: `plan "${planKey}" is enabled: update the APP Key instead of clearing it (disable the plan first to clear)` })
              }
              return sendJson(res, 400, { error: `plan "${planKey}" cannot be enabled without an APP Key` })
            }
          }

          const rows = settings.describe()
          const row = rows.find((entry) => entry.ns === settingsNs)
            ?? rows.find((entry) => String(entry.ns).includes(PLUGIN_ID))
          if (row === undefined) {
            return sendJson(res, 500, { error: `no configurable plugin entry for ${PLUGIN_ID}`, served: rows.map((entry) => entry.ns) })
          }
          try {
            await settings.mutate(row.ns, normalizedOps)
          } catch (error) {
            return sendJson(res, 500, { error: String(error?.message ?? error) })
          }
          sendJson(res, 200, { ok: true })
        },
      }), `${PLUGIN_ID}: POST /__save`)
    } catch (error) {
      log('web routes failed to register', error)
      health.routes = { ok: false, error: String(error?.message ?? error) }
    }
  })

  // ---------------------------------------------------------------------------
  // LLM side: dynamic imports so a missing peer cannot take the settings page
  // down with it; the failure stays visible through /__state instead.
  // ---------------------------------------------------------------------------
  const importHealthful = async (key, specifier) => {
    try {
      const mod = await import(specifier)
      health.deps[key] = { ok: true }
      return mod
    } catch (error) {
      health.deps[key] = { ok: false, error: String(error?.message ?? error) }
      return undefined
    }
  }

  const [piAi, piAiLazy, dshLlm, dshLlmPiAi] = await Promise.all([
    importHealthful('piAi', '@earendil-works/pi-ai'),
    importHealthful('piAiLazy', '@earendil-works/pi-ai/api/openai-completions.lazy'),
    importHealthful('dshLlm', '@deepseek-ai/dsh-llm'),
    importHealthful('dshLlmPiAi', '@deepseek-ai/dsh-llm-pi-ai'),
  ])

  if (stopped) return

  const missing = Object.entries(health.deps).filter(([, status]) => status.ok !== true)
  if (missing.length > 0 || piAi === undefined || piAiLazy === undefined || dshLlm === undefined || dshLlmPiAi === undefined) {
    health.registration = { ok: false, reason: `dependency import failed: ${missing.map(([key]) => key).join(', ')}` }
    log(`LLM routes not registered — ${health.registration.reason}; see /plugins/${PLUGIN_ID}/__state`)
    return
  }

  const registerLlmRoutes = () => {
    const { LlmError, resolveRetryPolicy, assertUsableApiKey } = dshLlm
    const { PiAiAdapter } = dshLlmPiAi
    const { createProvider: createPiProvider } = piAi
    const { openAICompletionsApi } = piAiLazy
    if (typeof createPiProvider !== 'function' || typeof openAICompletionsApi !== 'function' || typeof PiAiAdapter !== 'function' || typeof resolveRetryPolicy !== 'function') {
      throw new Error('host packages missing expected exports (createProvider / openAICompletionsApi / PiAiAdapter / resolveRetryPolicy)')
    }

    const buildModels = (route) => MODEL_CATALOG.map((model) => ({
      id: model.id,
      name: model.name,
      api: 'openai-completions',
      provider: route,
      baseUrl: GATEWAY_BASE_URL,
      input: ['text'],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      reasoning: false,
      contextWindow: CONTEXT_WINDOW,
      maxTokens: MAX_TOKENS,
      compat: { supportsStore: false, maxTokensField: 'max_tokens' },
    }))

    const planAuth = (route) => ({
      apiKey: {
        name: `${PLAN_LABELS[route]} APP Key`,
        async resolve({ credential }) {
          const apiKey = credential?.key
          return apiKey === undefined || apiKey.length === 0 ? undefined : { auth: { apiKey }, source: PLUGIN_ID }
        },
      },
    })

    const api = openAICompletionsApi()

    const buildProvider = (route) => createPiProvider({
      id: route,
      name: PLAN_LABELS[route],
      baseUrl: GATEWAY_BASE_URL,
      auth: planAuth(route),
      models: buildModels(route),
      api,
    })

    // Fresh Map reference per rebuild: PiAiAdapter.current() compares Map identity.
    let profiles = new Map()
    const rebuildProfiles = () => {
      const next = new Map()
      for (const route of [PERSONAL_ROUTE, ENTERPRISE_ROUTE]) {
        if (!readPlan(PLAN_KEYS[route]).enabled) continue
        next.set(route, {
          provider: route,
          displayName: PLAN_LABELS[route],
          streamIdleTimeoutMs: STREAM_IDLE_TIMEOUT_MS,
          retryPolicy: resolveRetryPolicy(undefined, `${PLUGIN_ID}: "${route}" retryPolicy`),
          configuredMaxTokens: new Map(),
          modelErrors: new Map(),
          ...REQUEST_IMAGE_BUDGETS,
          piProvider: buildProvider(route),
        })
      }
      profiles = next
    }

    // The adapter resolves the APP Key itself from plugin config, so pi-ai's
    // own credential lifecycle is inert (same approach as dsh-connect-workbuddy).
    const inertAuth = {
      credentials: {
        async read() {},
        async list() { return [] },
        async modify() { throw new Error(`${PLUGIN_ID}: no pi-ai credential lifecycle on this route`) },
        async delete() {},
      },
      authContext: { async env() {}, async fileExists() { return false } },
    }

    const adapter = new PiAiAdapter({
      profiles: () => profiles,
      auth: inertAuth,
      resolveApiKey: async (provider) => {
        const planKey = PLAN_KEYS[provider]
        if (planKey === undefined) throw new LlmError(`${PLUGIN_ID}: unknown provider route "${provider}"`, 'NO_ADAPTER')
        const plan = readPlan(planKey)
        if (!plan.enabled) throw new LlmError(`${PLUGIN_ID}: ${PLAN_LABELS[provider]} 已停用`, 'NO_ADAPTER')
        if (plan.appKey.length === 0) {
          throw new LlmError(`${PLUGIN_ID}: ${PLAN_LABELS[provider]} APP Key 未配置`, 'MISSING_CREDENTIAL')
        }
        return typeof assertUsableApiKey === 'function'
          ? assertUsableApiKey(plan.appKey, PLUGIN_ID, `${planKey}.appKey`)
          : plan.appKey
      },
    })

    const enabledRoutes = () => [PERSONAL_ROUTE, ENTERPRISE_ROUTE].filter((route) => readPlan(PLAN_KEYS[route]).enabled)
    const directoryEntries = () => [PERSONAL_ROUTE, ENTERPRISE_ROUTE].map((route) => ({
      provider: route,
      displayName: PLAN_LABELS[route],
      settingsNs,
      settingsPath: [],
      declared: false,
      defaultBaseURL: GATEWAY_BASE_URL,
    }))

    rebuildProfiles()
    adapterRef = adapter
    const initialRoutes = enabledRoutes()
    const adapterHandle = ctx.llm.registerAdapter(initialRoutes.length > 0 ? initialRoutes : [PERSONAL_ROUTE], adapter)
    llmDisposers.push(adapterHandle)
    const directoryHandle = ctx.llm.registerConfigurableProviders(directoryEntries())
    llmDisposers.push(directoryHandle)
    const discoveryDisposer = ctx.llm.registerModelDiscovery(settingsNs, async () => MODEL_CATALOG.map((model) => ({
      id: model.id,
      name: model.name,
      contextWindow: CONTEXT_WINDOW,
      maxTokens: MAX_TOKENS,
      inputModalities: ['text'],
    })))
    llmDisposers.push(discoveryDisposer)
    // Settle the true route set: `replace([])` is legal after initial registration.
    adapterHandle.replace(enabledRoutes())
    health.registration = {
      ok: true,
      routes: enabledRoutes(),
      directory: [PERSONAL_ROUTE, ENTERPRISE_ROUTE],
      settingsNs,
    }

    const sync = () => {
      rebuildProfiles()
      try { adapterHandle.replace(enabledRoutes()) } catch (error) { log('adapter route sync failed', error) }
      health.registration = { ...health.registration, ok: true, routes: enabledRoutes(), directory: [PERSONAL_ROUTE, ENTERPRISE_ROUTE], settingsNs }
    }
    const offVolatile = ctx.on('loader/volatile-update', sync)
    if (typeof offVolatile === 'function') llmDisposers.push(offVolatile)

    log(`LLM routes registered (enabled: ${enabledRoutes().join(', ') || 'none'}; settingsNs: ${settingsNs})`)
  }

  try {
    registerLlmRoutes()
  } catch (error) {
    while (llmDisposers.length > 0) {
      const dispose = llmDisposers.pop()
      try { dispose?.() } catch {}
    }
    adapterRef = undefined
    health.registration = { ok: false, reason: String(error?.message ?? error) }
    log('LLM registration failed', error)
  }
}
