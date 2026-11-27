// HMR-MARKER-v3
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
  { id: 'minimax-m3', name: 'MiniMax M3' },
  { id: 'kimi-k2.6', name: 'Kimi K2.6' },
  { id: 'glm-5.1', name: 'GLM 5.1' },
  { id: 'glm-5.2', name: 'GLM 5.2' },
  { id: 'deepseek-v4-flash-0731-new', name: 'DeepSeek V4 Flash (0731)' },
  { id: 'deepseek-v4-pro-0813', name: 'DeepSeek V4 Pro (0813)' },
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
export const inject = ['llm', 'settings', 'webServer']

/** Volatile fields resolve to `{ get(): T }` at runtime; unwrap defensively. */
const unwrapVolatile = (value) => (value !== null && typeof value === 'object' && typeof value.get === 'function' ? value.get() : value)

const isLoopbackRequest = (req) => {
  const address = req?.socket?.remoteAddress ?? ''
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

const readJsonBody = async (req, limit = 65536) => {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new Error('request body too large')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

export function apply(ctx, config) {
  const log = (message, error) => {
    try { error === undefined ? ctx.logger.info(`${PLUGIN_ID}: ${message}`) : ctx.logger.error(`${PLUGIN_ID}: ${message}`, error) } catch {}
  }

  const settingsNs = ctx.fiber?.entry?.options?.id ?? PLUGIN_ID
  const health = { deps: {}, registration: { ok: false, reason: 'initializing' } }

  const readPlan = (planKey) => {
    const raw = unwrapVolatile(unwrapVolatile(config)?.[planKey]) ?? {}
    return {
      enabled: raw.enabled === true,
      appKey: typeof raw.appKey === 'string' ? raw.appKey : '',
    }
  }

  const describePlan = (planKey) => {
    const plan = readPlan(planKey)
    return { enabled: plan.enabled, hasKey: plan.appKey.length > 0 }
  }

  /** Set once LLM routes are up; lets __state prove end-to-end model resolution. */
  let adapterRef

  const sendJson = (res, status, body) => {
    res.statusCode = status
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.end(JSON.stringify(body))
  }

  // ---------------------------------------------------------------------------
  // Settings-card routes. Registered unconditionally so the settings page works
  // (and reports diagnostics) even when the LLM side failed to come up.
  // ---------------------------------------------------------------------------
  try {
    ctx.webServer.register({
      kind: 'exact',
      path: `/plugins/${PLUGIN_ID}/__state`,
      handler: async (req, res) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: 'method not allowed' })
        if (!isLoopbackRequest(req)) return sendJson(res, 403, { error: 'loopback only' })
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
    })

    ctx.webServer.register({
      kind: 'exact',
      path: `/plugins/${PLUGIN_ID}/__test`,
      handler: async (req, res) => {
        if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' })
        if (!isLoopbackRequest(req)) return sendJson(res, 403, { error: 'loopback only' })
        let body
        try { body = await readJsonBody(req) } catch (error) { return sendJson(res, 400, { error: `invalid JSON body: ${String(error?.message ?? error)}` }) }
        const planKey = body?.plan
        if (planKey !== 'personal' && planKey !== 'enterprise') {
          return sendJson(res, 400, { error: 'body must be {plan: "personal" | "enterprise"}' })
        }
        const plan = readPlan(planKey)
        if (plan.appKey.length === 0) {
          return sendJson(res, 400, { error: `plan "${planKey}" has no APP Key configured` })
        }
        const startedAt = Date.now()
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 20000)
        try {
          // Real request against the gateway's OpenAI-compatible endpoint using
          // the stored key. The key itself is never echoed back.
          const upstream = await fetch(`${GATEWAY_BASE_URL}/chat/completions`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${plan.appKey}`,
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
    })

    ctx.webServer.register({
      kind: 'exact',
      path: `/plugins/${PLUGIN_ID}/__save`,
      handler: async (req, res) => {
        if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' })
        if (!isLoopbackRequest(req)) return sendJson(res, 403, { error: 'loopback only' })
        let body
        try { body = await readJsonBody(req) } catch (error) { return sendJson(res, 400, { error: `invalid JSON body: ${String(error?.message ?? error)}` }) }
        const ops = Array.isArray(body?.ops) ? body.ops : undefined
        if (ops === undefined || ops.length === 0 || ops.length > 4) {
          return sendJson(res, 400, { error: 'body must be {ops: [{op:"set", path:[...], value}]}' })
        }
        for (const op of ops) {
          const path = Array.isArray(op?.path) ? op.path : undefined
          if ((op?.op !== 'set' && op?.op !== 'unset') || path === undefined || path.length !== 2) {
            return sendJson(res, 400, { error: 'each op must be {op:"set"|"unset", path:[plan, field], value?}' })
          }
          if (!['personal', 'enterprise'].includes(path[0]) || !['enabled', 'appKey'].includes(path[1])) {
            return sendJson(res, 400, { error: `field not editable here: ${path.join('.')}` })
          }
          if (path[1] === 'enabled' && typeof op.value !== 'boolean') {
            return sendJson(res, 400, { error: 'enabled requires a boolean value' })
          }
          if (path[1] === 'appKey' && op.op === 'set' && typeof op.value !== 'string') {
            return sendJson(res, 400, { error: 'appKey requires a string value' })
          }
        }
        const settings = ctx.get('settings')
        if (settings === undefined) return sendJson(res, 500, { error: 'settings service unavailable' })
        for (const planKey of ['personal', 'enterprise']) {
          const wantsEnable = ops.some((op) => op?.op === 'set' && op?.path?.[0] === planKey && op?.path?.[1] === 'enabled' && op.value === true)
          if (!wantsEnable) continue
          const keyInBatch = ops.some((op) => op?.op === 'set' && op?.path?.[0] === planKey && op?.path?.[1] === 'appKey' && typeof op.value === 'string' && op.value.length > 0)
          if (keyInBatch) continue
          if (readPlan(planKey).appKey.length === 0) {
            return sendJson(res, 400, { error: `plan "${planKey}" cannot be enabled without an APP Key` })
          }
        }
        for (const planKey of ['personal', 'enterprise']) {
          const clearsKey = ops.some((op) => op?.path?.[0] === planKey && op?.path?.[1] === 'appKey' && (op?.op === 'unset' || (op?.op === 'set' && op.value === '')))
          if (!clearsKey) continue
          const enableOp = ops.find((op) => op?.path?.[0] === planKey && op?.path?.[1] === 'enabled')
          const nextEnabled = enableOp ? enableOp.value === true : readPlan(planKey).enabled
          if (nextEnabled) {
            return sendJson(res, 400, { error: `plan "${planKey}" is enabled: update the APP Key instead of clearing it (disable the plan first to clear)` })
          }
        }
        const rows = settings.describe()
        const row = rows.find((entry) => entry.ns === settingsNs)
          ?? rows.find((entry) => String(entry.ns).includes(PLUGIN_ID))
        if (row === undefined) {
          return sendJson(res, 500, { error: `no configurable plugin entry for ${PLUGIN_ID}`, served: rows.map((entry) => entry.ns) })
        }
        try {
          await settings.mutate(row.ns, ops)
        } catch (error) {
          return sendJson(res, 500, { error: String(error?.message ?? error) })
        }
        sendJson(res, 200, { ok: true })
      },
    })
  } catch (error) {
    log('web routes failed to register', error)
    health.routes = { ok: false, error: String(error?.message ?? error) }
  }

  // ---------------------------------------------------------------------------
  // LLM side: dynamic imports so a missing peer cannot take the settings page
  // down with it; the failure stays visible through /__state instead.
  // ---------------------------------------------------------------------------
  const importHealthful = async (key, specifier) => {
    try {
      health.deps[key] = { ok: true }
      return await import(specifier)
    } catch (error) {
      health.deps[key] = { ok: false, error: String(error?.message ?? error) }
      return undefined
    }
  }

  void Promise.all([
    importHealthful('piAi', '@earendil-works/pi-ai'),
    importHealthful('piAiLazy', '@earendil-works/pi-ai/api/openai-completions.lazy'),
    importHealthful('dshLlm', '@deepseek-ai/dsh-llm'),
    importHealthful('dshLlmPiAi', '@deepseek-ai/dsh-llm-pi-ai'),
  ]).then(([piAi, piAiLazy, dshLlm, dshLlmPiAi]) => {
    const missing = Object.entries(health.deps).filter(([, status]) => status.ok !== true)
    if (missing.length > 0 || piAi === undefined || piAiLazy === undefined || dshLlm === undefined || dshLlmPiAi === undefined) {
      health.registration = { ok: false, reason: `dependency import failed: ${missing.map(([key]) => key).join(', ')}` }
      log(`LLM routes not registered — ${health.registration.reason}; see /plugins/${PLUGIN_ID}/__state`)
      return
    }
    try {
      registerLlmRoutes({ piAi, piAiLazy, dshLlm, dshLlmPiAi })
    } catch (error) {
      health.registration = { ok: false, reason: String(error?.message ?? error) }
      log('LLM registration failed', error)
    }
  })

  const registerLlmRoutes = ({ piAi, piAiLazy, dshLlm, dshLlmPiAi }) => {
    const { LlmError, resolveRetryPolicy } = dshLlm
    const { PiAiAdapter } = dshLlmPiAi
    const { createProvider: createPiProvider } = piAi
    const { openAICompletionsApi } = piAiLazy
    if (typeof createPiProvider !== 'function' || typeof openAICompletionsApi !== 'function' || typeof PiAiAdapter !== 'function' || typeof resolveRetryPolicy !== 'function') {
      throw new Error('host packages missing expected exports (createProvider / openAICompletionsApi / PiAiAdapter / resolveRetryPolicy)')
    }

    const buildModels = () => MODEL_CATALOG.map((model) => ({
      id: model.id,
      name: model.name,
      api: 'openai-completions',
      provider: PLUGIN_ID,
      baseUrl: GATEWAY_BASE_URL,
      input: ['text'],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      reasoning: false,
      contextWindow: CONTEXT_WINDOW,
      maxTokens: MAX_TOKENS,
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
      models: buildModels(),
      api,
    })

    const profiles = new Map()
    const rebuildProfiles = () => {
      profiles.clear()
      for (const route of [PERSONAL_ROUTE, ENTERPRISE_ROUTE]) {
        if (!readPlan(PLAN_KEYS[route]).enabled) continue
        profiles.set(route, {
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
        return plan.appKey
      },
    })

    const enabledRoutes = () => [PERSONAL_ROUTE, ENTERPRISE_ROUTE].filter((route) => readPlan(PLAN_KEYS[route]).enabled)
    const directoryEntries = () => [PERSONAL_ROUTE, ENTERPRISE_ROUTE].map((route) => ({
      provider: route,
      displayName: PLAN_LABELS[route],
      settingsNs,
      settingsPath: [PLAN_KEYS[route]],
      declared: true,
    }))

    rebuildProfiles()
    adapterRef = adapter
    const initialRoutes = enabledRoutes()
    const adapterHandle = ctx.llm.registerAdapter(initialRoutes.length > 0 ? initialRoutes : [PERSONAL_ROUTE], adapter)
    const directoryHandle = ctx.llm.registerConfigurableProviders(directoryEntries())
    const discoveryDisposer = ctx.llm.registerModelDiscovery(settingsNs, async () => MODEL_CATALOG.map((model) => ({
      id: model.id,
      name: model.name,
      contextWindow: CONTEXT_WINDOW,
      maxTokens: MAX_TOKENS,
      inputModalities: ['text'],
    })))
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
    ctx.on('loader/volatile-update', sync)

    log(`LLM routes registered (enabled: ${enabledRoutes().join(', ') || 'none'}; settingsNs: ${settingsNs})`)
  }
}
