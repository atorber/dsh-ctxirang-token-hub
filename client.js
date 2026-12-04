/**
 * dsh-ctxirang-token-hub — client settings page.
 *
 * Registers a `settings.section` card with two plan blocks (个人版 / 企业版):
 * an enabled toggle and a write-only APP Key field each. Values persist through
 * the Host route `/plugins/dsh-ctxirang-token-hub/__save`, which performs a
 * validated `settings.mutate` — so the redacted APP Key never has to travel
 * back to the client.
 */
window.__ModuleLoader__.load({
  id: 'dsh-ctxirang-token-hub',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const PLUGIN_ID = 'dsh-ctxirang-token-hub'
    const SECTION_ID = 'ctxirang-token-hub'
    const NAMESPACE = 'settings.ctxirang-token-hub'
    const STATE_PATH = 'plugins/dsh-ctxirang-token-hub/__state'
    const SAVE_PATH = 'plugins/dsh-ctxirang-token-hub/__save'
    const TEST_PATH = 'plugins/dsh-ctxirang-token-hub/__test'
    const GET_KEY_URL = 'https://ctxirang.ctyun.cn/maas/codingPlan'

    /** Resolve against document.baseURI so reverse-proxy sub-paths keep working. */
    const routeUrl = (path) => {
      try { return new URL(path, document.baseURI).href } catch { return '/' + path }
    }

    const zh = {
      'nav.label': '星辰TokenHub',
      'card.title': '天翼云 Token Plan',
      'card.hint': '为 DSH 提供 Token Plan 个人版 / 企业版模型。两个套餐共用网关 https://ai.ctaigw.cn/coding/v1（OpenAI 兼容协议），模型经 OpenAI 兼容接口调用。保存后到「设置 → 模型」即可选择对应模型。',
      'plan.personal.title': 'Token Plan 个人版',
      'plan.enterprise.title': 'Token Plan 企业版',
      'plan.enabled': '启用此套餐',
      'plan.appKey': 'APP Key',
      'plan.appKey.configured': '已配置（输入新值可更换）',
      'plan.appKey.empty': '尚未配置 APP Key',
      'plan.getKey': '获取 APP Key ↗',
      'plan.clearKey': '清除',
      'plan.clearKey.confirm': '确定清除已配置的 APP Key？',
      'plan.test': '测试连通性',
      'plan.testing': '测试中…',
      'test.ok': '✓ 连通正常',
      'test.okUnsaved': '✓ 连通正常（草稿 Key 尚未保存）',
      'test.failed': '✗ 连通失败：',
      'plan.needKey': '请先填写 APP Key 才能启用',
      'plan.needKeyToEnable': '保存已跳过：请先填写 APP Key 才能启用',
      'plan.models': '提供模型：deepseek-v4.1-flash-1017、minimax-m3、kimi-k2.6、glm-5.1、glm-5.2、deepseek-v4-flash-0731-new、deepseek-v4-pro-0813、glm-5.3、ctyun-smart-router',
      'save': '保存',
      'saving': '保存中…',
      'saved': '已保存',
      'nothingToSave': '没有需要保存的修改',
      'saveFailed': '保存失败：',
      'loadFailed': '无法读取配置：',
      'depsWarning': '模型注册未完成：',
      'status.on': '已启用',
      'status.off': '未启用',
    }
    const en = {
      'nav.label': 'XingChen TokenHub',
      'card.title': 'CTYun Token Plan',
      'card.hint': 'Provides Token Plan Personal / Enterprise models to DSH. Both plans share the gateway https://ai.ctaigw.cn/coding/v1 (OpenAI-compatible protocol); models are served through that endpoint. After saving, pick the models under Settings → Models.',
      'plan.personal.title': 'Token Plan Personal',
      'plan.enterprise.title': 'Token Plan Enterprise',
      'plan.enabled': 'Enable this plan',
      'plan.appKey': 'APP Key',
      'plan.appKey.configured': 'Configured (type a new value to replace)',
      'plan.appKey.empty': 'No APP Key configured yet',
      'plan.getKey': 'Get an APP Key ↗',
      'plan.clearKey': 'Clear',
      'plan.clearKey.confirm': 'Remove the configured APP Key?',
      'plan.test': 'Test connection',
      'plan.testing': 'Testing…',
      'test.ok': '✓ Connected',
      'test.okUnsaved': '✓ Connected (draft key not saved yet)',
      'test.failed': '✗ Connection failed: ',
      'plan.needKey': 'Enter an APP Key before enabling',
      'plan.needKeyToEnable': 'Save skipped: enter an APP Key before enabling',
      'plan.models': 'Models: deepseek-v4.1-flash-1017, minimax-m3, kimi-k2.6, glm-5.1, glm-5.2, deepseek-v4-flash-0731-new, deepseek-v4-pro-0813, glm-5.3, ctyun-smart-router',
      'save': 'Save',
      'saving': 'Saving…',
      'saved': 'Saved',
      'nothingToSave': 'Nothing to save',
      'saveFailed': 'Save failed: ',
      'loadFailed': 'Failed to load configuration: ',
      'depsWarning': 'Model registration incomplete: ',
      'status.on': 'Enabled',
      'status.off': 'Disabled',
    }

    // Square icon variant of the user logo: mark centered on a tinted rounded tile (48.5x48.5, mark 44.5x27).
    const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -10.75 48.5 48.5" style="width:100%;height:100%" fill="none"><rect x="-2" y="-10.75" width="48.5" height="48.5" rx="10" fill="#DF0428" fill-opacity="0.07"/><path fill-rule="evenodd" clip-rule="evenodd" d="M28.7839 3.64091C32.2717 2.94263 35.7942 4.79299 37.1173 8.03647V8.03716C41.3866 9.09313 44.5455 12.8721 44.5436 17.3745C44.5415 22.6914 40.1318 27.0021 34.6858 27C30.5795 26.9984 27.0626 24.5436 25.586 21.0552C25.1315 19.9955 24.871 18.8362 24.846 17.6218L22.3531 17.6208C22.1803 17.6208 22.0938 17.4165 22.216 17.2972L27.2889 12.3435C27.3837 12.251 27.537 12.251 27.6318 12.3435L32.7054 17.3008C32.8276 17.4202 32.7409 17.6245 32.5681 17.6245L29.935 17.6236C30.0215 18.2321 30.2151 18.8359 30.5361 19.4064C31.9729 21.9589 35.2897 22.8599 37.876 21.3686C40.1348 20.0663 41.0898 17.2444 40.0594 14.8878C38.9809 12.4213 36.2483 11.2585 33.776 11.9182C34.2894 10.31 33.6031 8.51607 32.0392 7.6596C30.4753 6.80313 28.5512 7.16813 27.4157 8.43549L27.4148 8.43529L27.4139 8.43526C26.1544 5.50313 23.0296 3.60963 19.6364 4.00066C15.9742 4.4225 13.2496 7.36833 13.0433 10.8451C11.2169 9.88478 8.90896 9.85807 6.95847 11.088C4.7877 12.4567 3.762 15.1206 4.47843 17.5462C5.26119 20.1966 7.6784 21.7852 10.2187 21.7868L23.4958 21.7918C23.597 21.7918 23.6874 21.8514 23.7271 21.9424C24.3478 23.3621 25.2471 24.6372 26.3592 25.7009C26.458 25.7952 26.3931 25.9566 26.255 25.9566L10.2255 25.9504L10.2192 25.9506L10.2129 25.9509C4.57256 25.9488 -0.00210088 21.4745 7.23818e-07 15.9629C0.00210378 10.4461 4.5805 5.98045 10.2208 5.98273H10.2362C12.1398 2.42537 15.9555 -0.00159631 20.348 7.87775e-07C23.6923 0.0013712 26.6986 1.4066 28.7839 3.64091Z" fill="#DF0428"/></svg>`

    const PluginIcon = (props) => {
      const size = typeof props?.size === 'number' ? props.size : 16
      return h('span', {
        style: {
          display: 'inline-block',
          width: `${size}px`,
          height: `${size}px`,
          borderRadius: '4px',
          opacity: props?.active === false ? 0.72 : 1,
        },
        dangerouslySetInnerHTML: { __html: LOGO_SVG },
      })
    }

    const planTitle = (t, planKey) => (planKey === 'personal' ? t('plan.personal.title') : t('plan.enterprise.title'))

    function PlanBlock({ t, planKey, server, draft, onDraft, busy, message, onSave, onClearKey, onTest, testing }) {
      const serverEnabled = server?.enabled === true
      const enabled = typeof draft?.enabled === 'boolean' ? draft.enabled : serverEnabled
      const hasKey = server?.hasKey === true
      const keyDraft = typeof draft?.key === 'string' ? draft.key : ''
      const trimmedKey = keyDraft.trim()
      const canEnable = hasKey || trimmedKey.length > 0
      const canClear = hasKey && !serverEnabled
      const canTest = hasKey || trimmedKey.length > 0
      const dirty = (typeof draft?.enabled === 'boolean' && draft.enabled !== serverEnabled) || trimmedKey.length > 0
      const checkboxDisabled = busy || (!canEnable && !enabled)
      const saveDisabled = busy || !dirty
      const testDisabled = busy || testing || !canTest
      return h('div', { style: styles.block },
        h('div', { style: styles.blockHead },
          h('div', { style: styles.blockTitle }, planTitle(t, planKey),
            h('span', { style: { ...styles.badge, ...(enabled ? styles.badgeOn : {}) } }, enabled ? t('status.on') : t('status.off'))),
          h('label', { style: { ...styles.toggle, cursor: checkboxDisabled ? 'not-allowed' : 'pointer', opacity: checkboxDisabled ? 0.6 : 1 } },
            h('input', {
              type: 'checkbox',
              checked: enabled,
              disabled: checkboxDisabled,
              onChange: (event) => onDraft({ enabled: event.target.checked }),
              style: { ...styles.checkbox, cursor: checkboxDisabled ? 'not-allowed' : 'pointer' },
            }),
            h('span', null, t('plan.enabled')))),
        !canEnable ? h('div', { style: styles.needKey }, t('plan.needKey')) : null,
        h('label', { style: styles.field },
          h('span', { style: styles.fieldLabelRow },
            h('span', { style: styles.fieldLabel }, t('plan.appKey')),
            h('a', { href: GET_KEY_URL, target: '_blank', rel: 'noreferrer', style: styles.link }, t('plan.getKey'))),
          h('input', {
            type: 'password',
            value: keyDraft,
            autoComplete: 'new-password',
            placeholder: hasKey ? t('plan.appKey.configured') : t('plan.appKey.empty'),
            onChange: (event) => onDraft({ key: event.target.value }),
            style: styles.input,
          })),
        h('div', { style: styles.modelsNote }, t('plan.models')),
        h('div', { style: styles.blockFoot },
          h('button', {
            type: 'button',
            onClick: onSave,
            disabled: saveDisabled,
            style: { ...styles.button, ...(dirty && !busy ? styles.buttonActive : {}), ...(saveDisabled ? styles.buttonDisabled : {}) },
          }, busy ? t('saving') : t('save')),
          canClear ? h('button', {
            type: 'button',
            onClick: onClearKey,
            disabled: busy,
            style: { ...styles.buttonGhost, ...(busy ? styles.buttonDisabled : {}) },
          }, t('plan.clearKey')) : null,
          h('button', {
            type: 'button',
            onClick: onTest,
            disabled: testDisabled,
            title: canTest ? undefined : t('plan.appKey.empty'),
            style: { ...styles.buttonGhost, ...(testDisabled ? styles.buttonDisabled : {}) },
          }, testing ? t('plan.testing') : t('plan.test')),
          message === undefined ? null : h('span', { style: message.ok ? styles.msgOk : styles.msgBad }, message.text)))
    }

    function HubCard({ t }) {
      const [state, setState] = React.useState(undefined)
      const [loadError, setLoadError] = React.useState(undefined)
      const [drafts, setDrafts] = React.useState({})
      const [busy, setBusy] = React.useState({})
      const [testBusy, setTestBusy] = React.useState({})
      const [messages, setMessages] = React.useState({})

      const refresh = React.useCallback(async () => {
        try {
          const res = await fetch(routeUrl(STATE_PATH), { headers: { accept: 'application/json' } })
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          const data = await res.json()
          setState(data)
          setLoadError(undefined)
        } catch (error) {
          setLoadError(String(error?.message ?? error))
        }
      }, [])

      React.useEffect(() => { void refresh() }, [refresh])

      const setDraft = (planKey, patch) => setDrafts((prev) => ({ ...prev, [planKey]: { ...prev[planKey], ...patch } }))

      const savePlan = async (planKey) => {
        const draft = drafts[planKey] ?? {}
        const server = state?.plans?.[planKey] ?? { enabled: false, hasKey: false }
        const serverEnabled = server.enabled === true
        const nextEnabled = typeof draft.enabled === 'boolean' ? draft.enabled : serverEnabled
        const trimmedKey = typeof draft.key === 'string' ? draft.key.trim() : ''
        if (nextEnabled && server.hasKey !== true && trimmedKey.length === 0) {
          setMessages((prev) => ({ ...prev, [planKey]: { ok: false, text: t('plan.needKeyToEnable') } }))
          return
        }
        const ops = []
        if (typeof draft.enabled === 'boolean' && draft.enabled !== serverEnabled) {
          ops.push({ op: 'set', path: [planKey, 'enabled'], value: draft.enabled })
        }
        if (trimmedKey.length > 0) {
          ops.push({ op: 'set', path: [planKey, 'appKey'], value: trimmedKey })
        }
        if (ops.length === 0) {
          setMessages((prev) => ({ ...prev, [planKey]: { ok: true, text: t('nothingToSave') } }))
          return
        }
        setBusy((prev) => ({ ...prev, [planKey]: true }))
        try {
          const res = await fetch(routeUrl(SAVE_PATH), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ops }),
          })
          const data = await res.json().catch(() => ({}))
          if (!res.ok) throw new Error(String(data?.error ?? `HTTP ${res.status}`))
          setMessages((prev) => ({ ...prev, [planKey]: { ok: true, text: t('saved') } }))
          setDrafts((prev) => ({ ...prev, [planKey]: { ...prev[planKey], key: undefined, enabled: undefined } }))
          await refresh()
        } catch (error) {
          setMessages((prev) => ({ ...prev, [planKey]: { ok: false, text: t('saveFailed') + String(error?.message ?? error) } }))
        } finally {
          setBusy((prev) => ({ ...prev, [planKey]: false }))
        }
      }

      const clearKey = async (planKey) => {
        if (!window.confirm(t('plan.clearKey.confirm'))) return
        setBusy((prev) => ({ ...prev, [planKey]: true }))
        try {
          const res = await fetch(routeUrl(SAVE_PATH), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ops: [{ op: 'unset', path: [planKey, 'appKey'] }] }),
          })
          const data = await res.json().catch(() => ({}))
          if (!res.ok) throw new Error(String(data?.error ?? `HTTP ${res.status}`))
          setMessages((prev) => ({ ...prev, [planKey]: { ok: true, text: t('saved') } }))
          setDrafts((prev) => ({ ...prev, [planKey]: undefined }))
          await refresh()
        } catch (error) {
          setMessages((prev) => ({ ...prev, [planKey]: { ok: false, text: t('saveFailed') + String(error?.message ?? error) } }))
        } finally {
          setBusy((prev) => ({ ...prev, [planKey]: false }))
        }
      }

      const testPlan = async (planKey) => {
        const draftKey = typeof drafts[planKey]?.key === 'string' ? drafts[planKey].key.trim() : ''
        const payload = draftKey.length > 0 ? { plan: planKey, appKey: draftKey } : { plan: planKey }
        setTestBusy((prev) => ({ ...prev, [planKey]: true }))
        try {
          const res = await fetch(routeUrl(TEST_PATH), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          })
          const data = await res.json().catch(() => ({}))
          if (!res.ok) throw new Error(String(data?.error ?? `HTTP ${res.status}`))
          setMessages((prev) => ({ ...prev, [planKey]: data?.ok === true
            ? { ok: true, text: `${draftKey.length > 0 ? t('test.okUnsaved') : t('test.ok')} · ${data.ms}ms` }
            : { ok: false, text: `${t('test.failed')}${data?.status ? `HTTP ${data.status} · ` : ''}${String(data?.error ?? '')}` } }))
        } catch (error) {
          setMessages((prev) => ({ ...prev, [planKey]: { ok: false, text: `${t('test.failed')}${String(error?.message ?? error)}` } }))
        } finally {
          setTestBusy((prev) => ({ ...prev, [planKey]: false }))
        }
      }

      const plans = state?.plans
      const registration = state?.registration
      const depsBroken = registration?.ok !== true && registration?.reason !== undefined && registration.reason !== 'initializing'

      return h('div', { style: styles.card },
        h('div', { style: styles.title }, t('card.title')),
        h('div', { style: styles.hint }, t('card.hint')),
        loadError !== undefined && h('div', { style: styles.msgBad }, t('loadFailed') + loadError),
        depsBroken && h('div', { style: styles.msgBad }, t('depsWarning') + String(registration.reason ?? '')),
        ['personal', 'enterprise'].map((planKey) => h(PlanBlock, {
          key: planKey,
          t,
          planKey,
          server: plans?.[planKey] ?? { enabled: false, hasKey: false },
          draft: drafts[planKey],
          onDraft: (patch) => setDraft(planKey, patch),
          busy: busy[planKey] === true,
          message: messages[planKey],
          onSave: () => void savePlan(planKey),
          onClearKey: () => void clearKey(planKey),
          onTest: () => void testPlan(planKey),
          testing: testBusy[planKey] === true,
        })))
    }

    const styles = {
      card: { display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 660, fontSize: 13, lineHeight: 1.5 },
      title: { fontSize: 14, fontWeight: 600 },
      hint: { opacity: 0.72 },
      block: {
        display: 'flex', flexDirection: 'column', gap: 10,
        border: '1px solid var(--dsw-alias-border-def, rgba(128,128,128,0.28))', borderRadius: 10,
        padding: '12px 14px', background: 'var(--dsw-alias-bg-layer-2, rgba(128,128,128,0.06))',
      },
      blockHead: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
      blockTitle: { display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 },
      badge: {
        fontSize: 11, padding: '1px 8px', borderRadius: 999,
        border: '1px solid var(--dsw-alias-border-def, rgba(128,128,128,0.35))', opacity: 0.75,
      },
      badgeOn: { borderColor: 'rgba(34,160,94,0.55)', color: '#22a05e', opacity: 1 },
      toggle: { display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontWeight: 400 },
      checkbox: { width: 15, height: 15, accentColor: '#3b6ff5', cursor: 'pointer' },
      needKey: { fontSize: 12, color: '#b45309' },
      field: { display: 'flex', flexDirection: 'column', gap: 5 },
      fieldLabel: { opacity: 0.75 },
      fieldLabelRow: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
      link: { fontSize: 12, color: '#3b6ff5', textDecoration: 'none' },
      input: {
        width: '100%', boxSizing: 'border-box', padding: '7px 10px',
        borderRadius: 8, border: '1px solid var(--dsw-alias-border-def, rgba(128,128,128,0.35))',
        background: 'transparent', color: 'inherit', fontSize: 13,
      },
      modelsNote: { fontSize: 12, opacity: 0.6 },
      blockFoot: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
      button: {
        padding: '6px 16px', borderRadius: 8, cursor: 'pointer',
        border: '1px solid var(--dsw-alias-border-def, rgba(128,128,128,0.35))', background: 'transparent', color: 'inherit', fontSize: 13,
      },
      buttonActive: { background: '#3b6ff5', borderColor: '#3b6ff5', color: '#fff' },
      buttonGhost: {
        padding: '6px 12px', borderRadius: 8, cursor: 'pointer',
        border: '1px solid var(--dsw-alias-border-def, rgba(128,128,128,0.35))', background: 'transparent', color: 'inherit', fontSize: 12, opacity: 0.85,
      },
      buttonDisabled: { cursor: 'not-allowed', opacity: 0.5 },
      msgOk: { color: '#22a05e', fontSize: 12 },
      msgBad: { color: '#d64545', fontSize: 12 },
    }

    return {
      name: PLUGIN_ID,
      inject: ['slots', 'locale'],
      apply(ctx) {
        try {
          ctx.effect(() => ctx.locale.register(NAMESPACE, { zh, en }), `${PLUGIN_ID}: settings copy`)
          const t = ctx.locale.bind(NAMESPACE)
          ctx.slots.inject('settings.section', () => {
            const disposers = []
            disposers.push(ctx.slots.register({
              name: 'settings.section',
              id: SECTION_ID,
              order: 60,
              label: () => t('nav.label'),
              locale: NAMESPACE,
              inject: () => ({ t, surface: 'settings' }),
            }, HubCard))
            try {
              const iconDisposer = ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
                name: 'settings.section.icon',
                id: SECTION_ID,
                locale: NAMESPACE,
              }, (iconProps) => h(PluginIcon, iconProps)))
              if (typeof iconDisposer === 'function') disposers.push(iconDisposer)
            } catch (error) {
              console.error(`[${PLUGIN_ID}] settings nav icon failed to register (page unaffected):`, error)
            }
            return () => {
              for (const dispose of disposers) { try { dispose() } catch {} }
            }
          })
        } catch (error) {
          console.error(`[${PLUGIN_ID}] settings section failed to register:`, error)
        }
      },
    }
  },
})
