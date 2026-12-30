// dsh-prompt-enhancer — browser half.
// Mirrors WorkBuddy's enhance-prompt control: idle -> running -> done(revert)
// with cancel, content-drift guard, and a one-click restore of the original.
// Sits in conversation.input.right (renders immediately before the model picker),
// matching the WorkBuddy composer layout.
// DSH 0.4.0 passes useInput/inputActions to session-scope slots again; 0.3.x
// did not, so DOM reading/writing remains as a fallback for older hosts.
// 交互增强（1.0.9，定稿）：仅图标按钮（无文案、无胶囊边界），状态靠图标形态 + 动效 + aria 传达：
//   idle 悬停：星芒呼吸 + 环绕发光粒子 + 星尘闪烁 + 流光；按压：缩放 + 涟漪 + 星点
//   busy：暗轨 + 三段彗星尾迹 + 发光光点 + 星芒呼吸 + 星尘粒子 + 流光
//   success：绿色勾选 + 脉冲（1.5s 内不响应点击）→ revert：居中撤回箭头
//   强化结果通过 SSE 流式写回输入框；取消保留部分结果可撤回；手动编辑立即停写
window.__ModuleLoader__.load({
  id: 'dsh-prompt-enhancer-workbuddy',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useCallback, useRef, useEffect } = React

    const API = '/api/prompt-enhancer/v2'
    const OPTIONS_API = API + '/options'
    const SLOT = 'conversation.input.right'
    const SETTINGS_SLOT = 'plugins.bundle.config'
    const SETTINGS_KEY = 'dsh-prompt-enhancer-workbuddy'
    const SETTINGS_NS = 'prompt-enhancer'

    const DICT = {
      zh: {
        enhance: '增强提示词',
        busy: '增强中…（点此取消）',
        enhancedShort: '已增强',
        cancelled: '已取消',
        draftStopped: '草稿已改动，已停止写入',
        revert: '恢复原文',
        reverted: '已恢复原文',
        revertFailed: '恢复失败',
        enhanced: '已增强（可恢复原文）',
        needDraft: '请先输入一点内容',
        noSetDraft: '当前界面不支持写入输入框',
        noUseInput: '读不到输入框内容',
        draftChanged: '草稿已改动，未覆盖',
        failCopy: '写入失败，结果已复制',
        failed: '增强失败',
        hint: '增强提示词：把草稿改写为更清晰具体的提示词',
        settingsTitle: '增强模型',
        settingsDescription: '选择增强提示词使用的模型与思考等级。选项来自当前运行时，保存后立即生效。',
        modeLegend: '模型来源',
        modeCurrent: '沿用当前窗口模型',
        modeCurrentHint: '跟随当前窗口模型，自动同步。',
        modeCustom: '指定模型',
        modeCustomHint: '固定使用一组 Provider、模型与思考等级。',
        currentPanelTitle: '自动跟随当前窗口',
        currentPanelDescription: '增强会复用当前窗口正在使用的模型。切换窗口模型后，下一次增强自动同步，无需回到这里修改。',
        providerLabel: 'Provider',
        modelLabel: '模型',
        reasoningLabel: '思考等级',
        reasoningDefault: '模型默认',
        reasoningHint: '思考等级影响生成深度与耗时；“模型默认”由模型自行决定。',
        selectProvider: '请选择 Provider',
        selectModel: '请选择模型',
        loadingProviders: '正在读取 Provider…',
        loadingModels: '正在读取模型…',
        loadingEfforts: '正在读取思考等级…',
        noProviders: '当前没有可用的 Provider',
        noModels: '该 Provider 没有可用模型',
        noEfforts: '该模型未提供思考等级',
        optionsFailed: '选项读取失败',
        retry: '重试',
        currentOption: '当前配置值',
        unlistedCurrent: '当前配置不在可用列表中，仍会保留原值',
        invalidReasoning: '当前思考等级不受所选模型支持，请重新选择',
        save: '保存设置',
        saving: '保存中…',
        saved: '已保存，下一次增强即生效',
        saveUnchanged: '当前没有未保存的更改',
        saveFailed: '保存失败，请重试',
        invalidCustom: '请先选择 Provider 和模型',
        loadingSettings: '正在读取设置…',
        unavailableSettings: '当前窗口暂时无法编辑插件设置，请稍后重试或重启 DSH。',
        readOnlySettings: '当前设置为只读。',
      },
      en: {
        enhance: 'Enhance prompt',
        busy: 'Enhancing… (click to cancel)',
        enhancedShort: 'Enhanced',
        cancelled: 'Cancelled',
        draftStopped: 'Draft changed — streaming stopped',
        revert: 'Restore original',
        reverted: 'Original restored',
        revertFailed: 'Restore failed',
        enhanced: 'Enhanced (can restore)',
        needDraft: 'Type something first',
        noSetDraft: 'This view cannot write to the composer',
        noUseInput: 'Cannot read the composer',
        draftChanged: 'Draft changed — result discarded',
        failCopy: 'Write failed, result copied',
        failed: 'Enhance failed',
        hint: 'Enhance prompt: rewrite the draft into a clearer, more specific prompt',
        settingsTitle: 'Enhancement model',
        settingsDescription: 'Choose the model and thinking level used to enhance your prompt. Options come from the current runtime; saved changes apply immediately.',
        modeLegend: 'Model source',
        modeCurrent: 'Follow the current window model',
        modeCurrentHint: "Follows this window's model.",
        modeCustom: 'Use a specific model',
        modeCustomHint: 'Always use one fixed provider, model, and thinking level.',
        currentPanelTitle: 'Automatically follows this window',
        currentPanelDescription: 'Enhancements reuse the model selected in this window. When you switch models, the next enhancement follows automatically — no need to update this page.',
        providerLabel: 'Provider',
        modelLabel: 'Model',
        reasoningLabel: 'Thinking level',
        reasoningDefault: 'Model default',
        reasoningHint: 'Thinking level affects depth and latency. “Model default” lets the model decide.',
        selectProvider: 'Select a provider',
        selectModel: 'Select a model',
        loadingProviders: 'Loading providers…',
        loadingModels: 'Loading models…',
        loadingEfforts: 'Loading thinking levels…',
        noProviders: 'No providers are available',
        noModels: 'This provider has no available models',
        noEfforts: 'This model offers no thinking levels',
        optionsFailed: 'Could not load options',
        retry: 'Retry',
        currentOption: 'current value',
        unlistedCurrent: 'The current value is not in the available list; it will be kept',
        invalidReasoning: 'The selected thinking level is not supported by this model. Choose another level.',
        save: 'Save settings',
        saving: 'Saving…',
        saved: 'Saved. Applies to your next enhancement.',
        saveUnchanged: 'There are no unsaved changes',
        saveFailed: 'Save failed. Try again.',
        invalidCustom: 'Select a provider and a model first.',
        loadingSettings: 'Loading settings…',
        unavailableSettings: 'Plugin settings are not editable in this window. Try again or restart DSH.',
        readOnlySettings: 'Settings are read-only.',
      },
    }

    function lang() {
      try { return (navigator.language || 'en').toLowerCase().startsWith('zh') ? 'zh' : 'en' } catch { return 'en' }
    }
    function prefersReducedMotion() {
      try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) } catch { return false }
    }
    function readDraft(state) {
      if (state == null) return ''
      if (typeof state === 'string') return state
      if (typeof state !== 'object') return ''
      for (const k of ['draft', 'text', 'value', 'content']) if (typeof state[k] === 'string') return state[k]
      return ''
    }

    // Selector for the standard InputState supplied by DSH 0.2.x / 0.4.x slots.
    const selectDraft = state => {
      if (typeof state === 'string') return state
      return state && typeof state === 'object' && typeof state.draft === 'string' ? state.draft : ''
    }
    // Fallback for DSH 0.3.x, where input slots did not receive useInput/inputActions:
    // find [data-composer-input] or an enabled textarea/contenteditable, then
    // read/write via native setters + input events.
    function findComposer() {
      const active = document.activeElement
      if (active && (active.tagName === 'TEXTAREA' || (active.isContentEditable && active.getAttribute('data-lexical-editor')))) return active
      const byData = document.querySelector('[data-composer-input]')
      if (byData && (byData.tagName === 'TEXTAREA' || byData.isContentEditable)) return byData
      const tas = document.querySelectorAll('textarea')
      for (const ta of tas) if (!ta.disabled) return ta
      const eds = document.querySelectorAll('[contenteditable="true"]')
      for (const ed of eds) return ed
      return null
    }
    function textOf(el) {
      if (!el) return ''
      if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) return el.value || ''
      return (el.innerText || el.textContent || '').replace(/\n$/, '')
    }
    function readComposer() { return textOf(findComposer()) }
    function writeComposer(text) {
      const el = findComposer()
      if (!el) return false
      if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
        const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
        if (setter) setter.call(el, text); else el.value = text
        el.dispatchEvent(new Event('input', { bubbles: true }))
        el.focus()
        return true
      }
      if (el.isContentEditable) {
        try {
          const sel = window.getSelection()
          const range = document.createRange()
          range.selectNodeContents(el)
          sel?.removeAllRanges()
          sel?.addRange(range)
          if (document.execCommand) document.execCommand('insertText', false, text)
          else el.innerText = text
          el.dispatchEvent(new Event('input', { bubbles: true }))
          return true
        } catch { return false }
      }
      return false
    }
    function writeDraft(props, text) {
      const actions = props?.inputActions
      if (actions && typeof actions.setDraft === 'function') {
        try { actions.setDraft(text); return true } catch {}
      }
      return writeComposer(text)
    }

    // 对话框边框效果：只给宿主 [data-composer-card] 加类与脉冲环，不改按钮与输入框内容
    const COMPOSER_GLOW = 'dsh-pe-composer-glow'
    const COMPOSER_SUCCESS = 'dsh-pe-composer-success'
    const COMPOSER_RING = 'dsh-pe-composer-ring'
    function findComposerCard(anchor) {
      try {
        if (typeof document === 'undefined') return null
        const fromButton = anchor && typeof anchor.closest === 'function' ? anchor.closest('[data-composer-card]') : null
        if (fromButton) return fromButton
        const input = findComposer()
        const fromInput = input && typeof input.closest === 'function' ? input.closest('[data-composer-card]') : null
        return fromInput || document.querySelector('[data-composer-card]')
      } catch { return null }
    }
    // 清理边框状态类与脉冲环，保证取消/失败/撤回/卸载后不留残留动画
    function clearComposerFx(card) {
      if (!card) return
      try {
        card.classList.remove(COMPOSER_GLOW, COMPOSER_SUCCESS)
        const rings = card.querySelectorAll('.' + COMPOSER_RING)
        for (const ring of rings) ring.remove()
      } catch {}
    }
    function setComposerFx(card, phase) {
      if (!card) return
      clearComposerFx(card)
      if (phase === 'glow') { card.classList.add(COMPOSER_GLOW); return }
      if (phase !== 'success') return
      card.classList.add(COMPOSER_SUCCESS)
      // 两圈错峰 140ms 的绿色脉冲环；每次进入成功态重建节点以重播动画
      for (let i = 0; i < 2; i++) {
        const ring = document.createElement('span')
        ring.className = i === 0 ? COMPOSER_RING : COMPOSER_RING + ' ' + COMPOSER_RING + '--delay'
        ring.setAttribute('aria-hidden', 'true')
        card.appendChild(ring)
      }
    }
    function copyText(text) {
      try {
        if (navigator.clipboard?.writeText) { navigator.clipboard.writeText(text); return }
      } catch {}
      try {
        const ta = document.createElement('textarea')
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'
        document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove()
      } catch {}
    }

    // 交互样式：随组件挂载/卸载；统一 dsh-pe- 前缀避免污染宿主页面。
    // 颜色走宿主主题 token（缺失时回退内置色），强调色按 body[data-ds-dark-theme] 切换。
    const CSS = [
      '@keyframes dsh-pe-orbit { to { transform: rotate(360deg); } }',
      '@keyframes dsh-pe-twinkle { 0%, 100% { opacity: 0; transform: scale(.35); } 38%, 58% { opacity: .95; transform: scale(1); } }',
      '@keyframes dsh-pe-sheen { 0% { transform: translateX(-160%) rotate(18deg); opacity: 0; } 35% { opacity: .5; } 100% { transform: translateX(340%) rotate(18deg); opacity: 0; } }',
      '@keyframes dsh-pe-ripple { 0% { transform: scale(.45); opacity: .55; } 100% { transform: scale(2.15); opacity: 0; } }',
      '@keyframes dsh-pe-spark { 0% { opacity: 0; transform: translate(-50%, -50%) scale(.4); } 25% { opacity: 1; } 100% { opacity: 0; transform: translate(calc(-50% + var(--pe-dx, 0px)), calc(-50% + var(--pe-dy, 0px))) scale(.3); } }',
      '@keyframes dsh-pe-pop { 0% { transform: scale(.3); opacity: 0; } 60% { transform: scale(1.18); opacity: 1; } 100% { transform: scale(1); opacity: 1; } }',
      '@keyframes dsh-pe-pulse { 0% { transform: scale(.8); opacity: .55; } 100% { transform: scale(2.1); opacity: 0; } }',
      '@keyframes dsh-pe-breathe { 0%, 100% { transform: scale(.86); opacity: .65; } 50% { transform: scale(1.06); opacity: 1; } }',
      '@keyframes dsh-pe-notice-in { from { opacity: 0; transform: translateY(4px) scale(.96); } to { opacity: 1; transform: none; } }',
      '.dsh-pe-root { --pe-accent: #b8862b; position: relative; display: inline-flex; align-items: center; }',
      'body[data-ds-dark-theme] .dsh-pe-root { --pe-accent: #e8c56a; }',
      '.dsh-pe-btn { position: relative; display: inline-flex; align-items: center; justify-content: center; height: 26px; min-width: 26px; padding: 0 4px; border: 0; border-radius: 999px; background: transparent; color: inherit; font: inherit; font-size: 12px; line-height: 1; cursor: pointer; opacity: .78; overflow: visible; transition: background-color .16s ease, opacity .16s ease, transform .12s ease; -webkit-tap-highlight-color: transparent; }',
      '.dsh-pe-btn:hover { opacity: 1; background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, .14)); }',
      '.dsh-pe-btn:active { transform: scale(.86); background: var(--dsw-alias-interactive-bg-active, rgba(127, 127, 127, .22)); transition-duration: .06s; }',
      '.dsh-pe-btn:focus-visible { opacity: 1; outline: 2px solid var(--dsw-alias-brand-primary, currentColor); outline-offset: 1px; }',
      '.dsh-pe-btn[data-state="busy"], .dsh-pe-btn[data-state="success"], .dsh-pe-btn[data-state="revert"] { opacity: 1; }',
      '.dsh-pe-btn[data-state="success"] { cursor: default; }',
      '.dsh-pe-btn[data-state="busy"] { padding: 0; }',
      '.dsh-pe-glyph { position: relative; z-index: 1; display: inline-flex; align-items: center; justify-content: center; width: 15px; height: 15px; flex: none; }',
      '.dsh-pe-glyph--busy { width: 24px; height: 24px; }',
      '.dsh-pe-orbit { transform-origin: 12px 12px; transform-box: view-box; animation: dsh-pe-orbit .9s linear infinite; filter: drop-shadow(0 0 1.5px color-mix(in srgb, var(--pe-accent) 45%, transparent)); }',
      '.dsh-pe-comet { filter: drop-shadow(0 0 1.5px var(--pe-accent)) drop-shadow(0 0 4px color-mix(in srgb, var(--pe-accent) 55%, transparent)); }',
      '.dsh-pe-core { transform-origin: 12px 12px; transform-box: view-box; animation: dsh-pe-breathe 1.2s ease-in-out infinite; }',
      '.dsh-pe-dust { fill: var(--pe-accent); opacity: 0; transform-origin: 0 0; animation: dsh-pe-twinkle 1.8s ease-in-out infinite; }',
      '.dsh-pe-sheen { position: absolute; inset: 0; border-radius: 50%; overflow: hidden; pointer-events: none; }',
      '.dsh-pe-sheen::after { content: \'\'; position: absolute; top: -35%; bottom: -35%; left: 0; width: 26%; background: linear-gradient(105deg, transparent, color-mix(in srgb, var(--pe-accent) 40%, transparent) 50%, transparent); filter: blur(1px); opacity: 0; animation: dsh-pe-sheen 1.25s ease-in-out infinite; }',
      // idle 悬停光晕：星芒呼吸 + 环绕发光粒子 + 星尘闪烁 + 流光；未悬停时全部暂停
      '.dsh-pe-aura { position: absolute; inset: 1px; z-index: 0; pointer-events: none; opacity: 0; transition: opacity .18s ease; }',
      '.dsh-pe-btn[data-state="idle"]:hover .dsh-pe-aura, .dsh-pe-btn[data-state="idle"]:focus-visible .dsh-pe-aura { opacity: 1; }',
      '.dsh-pe-hover-orbit { transform-origin: 12px 12px; transform-box: view-box; animation: dsh-pe-orbit 2.4s linear infinite; animation-play-state: paused; }',
      '.dsh-pe-hover-particle { fill: var(--pe-accent); filter: drop-shadow(0 0 1.2px var(--pe-accent)) drop-shadow(0 0 3px color-mix(in srgb, var(--pe-accent) 50%, transparent)); }',
      '.dsh-pe-hover-dust { fill: var(--pe-accent); transform-origin: 0 0; animation: dsh-pe-twinkle 1.8s ease-in-out infinite; animation-play-state: paused; }',
      '.dsh-pe-aura .dsh-pe-sheen::after { animation-play-state: paused; }',
      '.dsh-pe-btn[data-state="idle"]:hover .dsh-pe-hover-orbit, .dsh-pe-btn[data-state="idle"]:focus-visible .dsh-pe-hover-orbit, .dsh-pe-btn[data-state="idle"]:hover .dsh-pe-hover-dust, .dsh-pe-btn[data-state="idle"]:focus-visible .dsh-pe-hover-dust, .dsh-pe-btn[data-state="idle"]:hover .dsh-pe-sheen::after, .dsh-pe-btn[data-state="idle"]:focus-visible .dsh-pe-sheen::after { animation-play-state: running; }',
      '.dsh-pe-idle-core { display: inline-flex; }',
      '.dsh-pe-btn[data-state="idle"]:hover .dsh-pe-idle-core, .dsh-pe-btn[data-state="idle"]:focus-visible .dsh-pe-idle-core { animation: dsh-pe-breathe 1.4s ease-in-out infinite; }',
      '.dsh-pe-pop { animation: dsh-pe-pop .42s cubic-bezier(.2, 1.5, .4, 1); transform-origin: center; }',
      '.dsh-pe-fx { position: absolute; inset: 0; z-index: 1; pointer-events: none; }',
      '.dsh-pe-ripple { position: absolute; inset: 0; border-radius: 999px; border: 1.5px solid var(--pe-accent); animation: dsh-pe-ripple .42s ease-out forwards; }',
      '.dsh-pe-spark { position: absolute; left: 50%; top: 50%; width: 5px; height: 5px; background: var(--pe-accent); clip-path: polygon(50% 0, 62% 38%, 100% 50%, 62% 62%, 50% 100%, 38% 62%, 0 50%, 38% 38%); opacity: 0; animation: dsh-pe-spark .46s ease-out forwards; }',
      '.dsh-pe-pulse { position: absolute; inset: 0; border-radius: 999px; border: 1.5px solid var(--dsw-alias-state-success-primary, #22c55e); animation: dsh-pe-pulse .7s ease-out forwards; }',
      // 对话框边框效果：沿用宿主 elevation 阴影与圆角，避免覆盖宿主既有描边
      '@keyframes dsh-pe-composer-glow { 0%, 100% { box-shadow: var(--dsw-elevation-soft, none), 0 0 0 1px color-mix(in srgb, var(--pe-accent) 16%, transparent); } 50% { box-shadow: var(--dsw-elevation-soft, none), 0 0 0 1px color-mix(in srgb, var(--pe-accent) 42%, transparent), 0 0 16px color-mix(in srgb, var(--pe-accent) 24%, transparent); } }',
      '@keyframes dsh-pe-composer-success { 0% { box-shadow: var(--dsw-elevation-soft, none), 0 0 0 1px color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 55%, transparent), 0 0 18px color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 30%, transparent); } 55% { box-shadow: var(--dsw-elevation-soft, none), 0 0 0 1px color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 34%, transparent), 0 0 12px color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 16%, transparent); } 100% { box-shadow: var(--dsw-elevation-soft, none); } }',
      '@keyframes dsh-pe-composer-ring { 0% { opacity: .85; transform: scale(.985); } 70% { opacity: .28; } 100% { opacity: 0; transform: scale(1.035); } }',
      '.dsh-pe-composer-glow, .dsh-pe-composer-success { --pe-accent: #b8862b; position: relative; }',
      'body[data-ds-dark-theme] .dsh-pe-composer-glow, body[data-ds-dark-theme] .dsh-pe-composer-success { --pe-accent: #e8c56a; }',
      '.dsh-pe-composer-glow { --dsw-elevation-stroke-color: color-mix(in srgb, var(--pe-accent) 55%, var(--dsw-alias-border-l2, transparent)); animation: dsh-pe-composer-glow 1.6s ease-in-out infinite; }',
      '.dsh-pe-composer-success { --dsw-elevation-stroke-color: var(--dsw-alias-state-success-primary, #22c55e); border-color: var(--dsw-alias-state-success-primary, #22c55e); animation: dsh-pe-composer-success 1.4s ease-out forwards; }',
      '.dsh-pe-composer-ring { position: absolute; inset: -1px; z-index: 0; border-radius: inherit; border: 1.5px solid var(--dsw-alias-state-success-primary, #22c55e); opacity: 0; pointer-events: none; transform-origin: center; animation: dsh-pe-composer-ring .95s cubic-bezier(.22, .61, .36, 1) forwards; }',
      '.dsh-pe-composer-ring--delay { animation-delay: .14s; }',
      '.dsh-pe-notice { position: absolute; left: 0; bottom: calc(100% + 8px); z-index: 30; width: max-content; max-width: 260px; padding: 5px 10px; border-radius: 8px; background: var(--dsw-alias-tooltip-bg, var(--dsw-alias-toast-bg, #2c2c2e)); color: #fff; font-size: 12px; line-height: 1.4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; box-shadow: 0 6px 18px rgba(0, 0, 0, .18); pointer-events: none; animation: dsh-pe-notice-in .18s ease-out; }',
      '.dsh-pe-notice[data-tone="error"] { border-left: 3px solid var(--dsw-alias-state-error-primary, #ec1313); white-space: normal; overflow-wrap: anywhere; text-overflow: clip; width: max-content; max-width: 300px; }',
      '.dsh-pe-notice[data-tone="success"] { border-left: 3px solid var(--dsw-alias-state-success-primary, #22c55e); }',
      '.dsh-pe-sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }',
      '@media (prefers-reduced-motion: reduce) { .dsh-pe-btn { transition: none; } .dsh-pe-btn:active { transform: none; } .dsh-pe-orbit, .dsh-pe-core, .dsh-pe-dust, .dsh-pe-sheen::after, .dsh-pe-pop, .dsh-pe-ripple, .dsh-pe-spark, .dsh-pe-pulse, .dsh-pe-notice, .dsh-pe-idle-core, .dsh-pe-hover-orbit, .dsh-pe-hover-dust, .dsh-pe-composer-glow, .dsh-pe-composer-success, .dsh-pe-composer-ring { animation: none !important; } .dsh-pe-dust, .dsh-pe-sheen, .dsh-pe-aura { display: none; } .dsh-pe-ripple, .dsh-pe-spark, .dsh-pe-pulse, .dsh-pe-composer-ring { opacity: 0; } .dsh-pe-composer-glow { --dsw-elevation-stroke-color: color-mix(in srgb, var(--pe-accent) 55%, var(--dsw-alias-border-l2, transparent)); } .dsh-pe-composer-success { box-shadow: var(--dsw-elevation-soft, none), 0 0 0 1px color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 40%, transparent); } }',
    ].join('\n')

    // 插件设置面板样式：沿用宿主主题 token，与 DSH 设置页保持一致的视觉语言。
    const SETTINGS_CSS = [
      '.dsh-pe-settings { --pe-accent: var(--dsw-alias-brand-primary, #4d70ff); --pe-on-accent: var(--dsw-alias-label-primary-foreground, #fff); --pe-surface: var(--dsw-alias-card-fill, rgba(127, 127, 127, .08)); --pe-border: var(--dsw-alias-border-l2, rgba(127, 127, 127, .3)); --pe-muted: var(--dsw-alias-label-secondary, rgba(127, 127, 127, .95)); display: grid; gap: 16px; width: 100%; max-width: 760px; min-width: 0; color: var(--dsw-alias-label-primary, inherit); font-size: 13px; line-height: 1.5; }',
      '.dsh-pe-settings *, .dsh-pe-settings *::before, .dsh-pe-settings *::after { box-sizing: border-box; }',
      '.dsh-pe-settings-head { display: grid; gap: 5px; }',
      '.dsh-pe-settings-title { margin: 0; font-size: 15px; line-height: 1.4; font-weight: 600; letter-spacing: -.01em; color: var(--dsw-alias-label-primary, inherit); }',
      '.dsh-pe-settings-desc { max-width: 64ch; margin: 0; color: var(--pe-muted); font-size: 12.5px; line-height: 1.6; }',
      '.dsh-pe-settings-note { margin: 0; color: var(--pe-muted); font-size: 12.5px; line-height: 1.6; }',
      '.dsh-pe-modes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; min-width: 0; margin: 0; padding: 0; border: 0; }',
      '.dsh-pe-mode { position: relative; display: flex; align-items: flex-start; gap: 10px; min-width: 0; min-height: 74px; margin: 0; padding: 12px 13px; border: 1px solid var(--pe-border); border-radius: 12px; background: var(--pe-surface); cursor: pointer; transition: border-color .16s ease, background-color .16s ease, box-shadow .16s ease; }',
      '.dsh-pe-mode:hover { border-color: var(--dsw-alias-border-l2, rgba(160, 160, 160, .55)); }',
      '.dsh-pe-mode:has(input:checked) { border-color: var(--pe-accent); background: color-mix(in srgb, var(--pe-accent) 7%, var(--pe-surface)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--pe-accent) 38%, transparent); }',
      '.dsh-pe-mode:has(input:focus-visible) { outline: 2px solid var(--pe-accent); outline-offset: 2px; }',
      '.dsh-pe-mode:has(input:disabled) { cursor: not-allowed; opacity: .58; }',
      '.dsh-pe-mode input { flex: none; width: 16px; height: 16px; margin: 1px 0 0; accent-color: var(--pe-accent); cursor: inherit; }',
      '.dsh-pe-mode-copy { display: grid; gap: 3px; min-width: 0; }',
      '.dsh-pe-mode-title { font-size: 13px; font-weight: 600; line-height: 1.45; color: var(--dsw-alias-label-primary, inherit); }',
      '.dsh-pe-mode-hint { font-size: 12px; line-height: 1.5; color: var(--pe-muted); }',
      '.dsh-pe-current { display: flex; align-items: flex-start; gap: 12px; padding: 14px 16px; border: 1px solid var(--pe-border); border-radius: 12px; background: var(--pe-surface); }',
      '.dsh-pe-current-icon { flex: none; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 8px; background: color-mix(in srgb, var(--pe-accent) 10%, transparent); color: var(--dsw-alias-label-primary, inherit); }',
      '.dsh-pe-current-copy { display: grid; gap: 3px; min-width: 0; }',
      '.dsh-pe-current-title { margin: 0; font-weight: 600; line-height: 1.5; color: var(--dsw-alias-label-primary, inherit); }',
      '.dsh-pe-current-desc { margin: 0; color: var(--pe-muted); font-size: 12px; line-height: 1.6; }',
      '.dsh-pe-panel { display: grid; gap: 14px; min-width: 0; padding: 16px; border: 1px solid var(--pe-border); border-radius: 12px; background: var(--pe-surface); }',
      '.dsh-pe-fields { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr); gap: 10px 14px; min-width: 0; }',
      '.dsh-pe-field { display: grid; align-content: start; gap: 6px; min-width: 0; }',
      '.dsh-pe-field label { font-size: 12px; line-height: 1.4; font-weight: 600; color: var(--dsw-alias-label-primary, inherit); }',
      '.dsh-pe-input { width: 100%; height: 38px; margin: 0; padding: 0 11px; border: 1px solid var(--pe-border); border-radius: 9px; background: var(--dsw-alias-bg-base, #1b1b1b); color: var(--dsw-alias-label-primary, inherit); font: inherit; font-size: 13px; line-height: 1.4; outline: none; transition: border-color .16s ease, box-shadow .16s ease, opacity .16s ease; }',
      '.dsh-pe-input::placeholder { color: var(--pe-muted); opacity: .8; }',
      '.dsh-pe-input:hover:not(:disabled) { border-color: var(--dsw-alias-border-l2, rgba(160, 160, 160, .55)); }',
      '.dsh-pe-input:focus-visible { border-color: var(--pe-accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--pe-accent) 20%, transparent); }',
      '.dsh-pe-input:disabled { cursor: not-allowed; opacity: .62; }',
      '.dsh-pe-select { cursor: pointer; }',
      '.dsh-pe-select:disabled { cursor: not-allowed; }',
      '.dsh-pe-field--reasoning { grid-column: 1 / -1; max-width: 340px; }',
      '.dsh-pe-field-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 7px; min-height: 18px; font-size: 12px; line-height: 1.5; color: var(--pe-muted); }',
      '.dsh-pe-field-note { margin: 0; }',
      '.dsh-pe-field-note[data-tone="error"] { color: var(--dsw-alias-state-error-primary, #ec1313); }',
      '.dsh-pe-retry { min-height: 24px; margin: -3px -4px; padding: 3px 4px; border: 0; border-radius: 4px; background: transparent; color: var(--pe-accent); font: inherit; font-size: 12px; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }',
      '.dsh-pe-retry:hover:not(:disabled) { background: color-mix(in srgb, var(--pe-accent) 8%, transparent); }',
      '.dsh-pe-retry:focus-visible { outline: 2px solid var(--pe-accent); outline-offset: 2px; }',
      '.dsh-pe-retry:disabled { cursor: not-allowed; opacity: .5; }',
      '.dsh-pe-helper { margin: 0; color: var(--pe-muted); font-size: 12px; line-height: 1.55; }',
      '.dsh-pe-settings-error { margin: 0; color: var(--dsw-alias-state-error-primary, #ec1313); font-size: 12px; line-height: 1.5; }',
      '.dsh-pe-settings-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; padding-top: 14px; border-top: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, .18)); }',
      '.dsh-pe-status { display: inline-flex; align-items: center; gap: 6px; min-height: 20px; margin: 0; color: var(--pe-muted); font-size: 12px; line-height: 1.5; }',
      '.dsh-pe-status::before { content: ""; flex: none; width: 6px; height: 6px; border-radius: 50%; background: currentColor; opacity: .8; }',
      '.dsh-pe-status[data-tone="success"] { color: var(--dsw-alias-state-success-primary, #22c55e); }',
      '.dsh-pe-status[data-tone="error"] { color: var(--dsw-alias-state-error-primary, #ec1313); }',
      '.dsh-pe-settings .dsh-pe-save { display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-width: 112px; height: 36px; margin: 0 0 0 auto; padding: 0 18px; border: 1px solid transparent; border-radius: 9px; background: var(--dsw-alias-button-primary-fill, var(--pe-accent)); color: var(--pe-on-accent); font: inherit; font-size: 13px; font-weight: 600; line-height: 1; white-space: nowrap; cursor: pointer; transition: background-color .16s ease, transform .12s ease, opacity .16s ease; }',
      '.dsh-pe-settings .dsh-pe-save:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover, var(--pe-accent)); }',
      '.dsh-pe-settings .dsh-pe-save:active:not(:disabled) { transform: translateY(1px); }',
      '.dsh-pe-settings .dsh-pe-save:focus-visible { outline: 2px solid var(--pe-accent); outline-offset: 3px; }',
      '.dsh-pe-settings .dsh-pe-save:disabled { background: var(--dsw-alias-button-primary-fill, var(--pe-accent)); color: var(--pe-on-accent); cursor: progress; opacity: .82; }',
      '.dsh-pe-spinner { width: 13px; height: 13px; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: dsh-pe-settings-spin .7s linear infinite; }',
      '@keyframes dsh-pe-settings-spin { to { transform: rotate(360deg); } }',
      '@media (max-width: 640px) { .dsh-pe-modes, .dsh-pe-fields { grid-template-columns: 1fr; } .dsh-pe-field--reasoning { max-width: none; } .dsh-pe-settings-foot { align-items: stretch; } .dsh-pe-settings .dsh-pe-save { width: 100%; } }',
      '@media (prefers-reduced-motion: reduce) { .dsh-pe-mode, .dsh-pe-input, .dsh-pe-save { transition: none; } .dsh-pe-spinner { animation-duration: 1.8s; } }',
    ].join('\n')

    const DUST_STAR = 'M0 -1.6L.45 -.45 1.6 0 .45 .45 0 1.6 -.45 .45 -1.6 0 -.45 -.45Z'

    function SparkIcon() {
      return h('svg', { viewBox: '0 0 16 16', width: 15, height: 15, fill: 'none', stroke: 'currentColor', strokeWidth: 1.25, strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M8 1.5C8.6 5.4 10.6 7.4 14.5 8 10.6 8.6 8.6 10.6 8 14.5 7.4 10.6 5.4 8.6 1.5 8 5.4 7.4 7.4 5.4 8 1.5Z' })
      )
    }
    // 撤回箭头（undo）：左向箭头 + 右侧 U 形回弯，避免和「刷新」混淆
    function UndoIcon() {
      return h('svg', { viewBox: '0 0 16 16', width: 15, height: 15, fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M5.9 2.7 2.5 6l3.4 3.3' }),
        h('path', { d: 'M2.5 6h7.4a3.6 3.6 0 0 1 0 7.2H7.5' })
      )
    }
    function CheckIcon() {
      return h('svg', { viewBox: '0 0 16 16', width: 16, height: 16, className: 'dsh-pe-pop', 'aria-hidden': true },
        h('circle', { cx: 8, cy: 8, r: 7, fill: 'var(--dsw-alias-state-success-primary, #22c55e)' }),
        h('path', { d: 'M4.9 8.2 7.1 10.4 11.2 5.9', fill: 'none', stroke: '#fff', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' })
      )
    }
    // busy：暗轨 + 三段渐亮彗星尾迹 + 发光光点 + 星芒呼吸 + 4 颗星尘粒子 + 流光
    function BusyIcon() {
      return h('span', { className: 'dsh-pe-glyph dsh-pe-glyph--busy' },
        h('svg', { viewBox: '0 0 24 24', width: 24, height: 24, fill: 'none', 'aria-hidden': true },
          h('circle', { cx: 12, cy: 12, r: 7.6, stroke: 'currentColor', strokeOpacity: .16, strokeWidth: 1.2 }),
          h('g', { className: 'dsh-pe-orbit' },
            h('path', { d: 'M6.63 17.37A7.6 7.6 0 0 1 4.52 10.68', stroke: 'var(--pe-accent)', strokeOpacity: .22, strokeWidth: 1.2, strokeLinecap: 'round' }),
            h('path', { d: 'M4.52 10.68A7.6 7.6 0 0 1 8.79 5.11', stroke: 'var(--pe-accent)', strokeOpacity: .5, strokeWidth: 1.35, strokeLinecap: 'round' }),
            h('path', { d: 'M8.79 5.11A7.6 7.6 0 0 1 15.8 5.42', stroke: 'var(--pe-accent)', strokeWidth: 1.55, strokeLinecap: 'round' }),
            h('circle', { className: 'dsh-pe-comet', cx: 15.8, cy: 5.42, r: 1.55, fill: 'var(--pe-accent)' }),
            h('circle', { cx: 15.8, cy: 5.42, r: .62, fill: '#fff', fillOpacity: .9 })
          ),
          h('g', { transform: 'translate(19.21 4.79)' }, h('path', { className: 'dsh-pe-dust', style: { animationDelay: '-.2s' }, d: DUST_STAR })),
          h('g', { transform: 'translate(14.64 21.85)' }, h('path', { className: 'dsh-pe-dust', style: { animationDelay: '-.65s' }, d: DUST_STAR })),
          h('g', { transform: 'translate(2.15 14.64)' }, h('path', { className: 'dsh-pe-dust', style: { animationDelay: '-1.1s' }, d: DUST_STAR })),
          h('g', { transform: 'translate(9.36 2.15)' }, h('path', { className: 'dsh-pe-dust', style: { animationDelay: '-1.55s' }, d: DUST_STAR })),
          h('path', { className: 'dsh-pe-core', d: 'M12 7.97C12.37 10.39 13.61 11.63 16.03 12 13.61 12.37 12.37 13.61 12 16.03 11.63 13.61 10.39 12.37 7.97 12 10.39 11.63 11.63 10.39 12 7.97Z', stroke: 'var(--pe-accent)', strokeWidth: 1.25, strokeLinejoin: 'round' })
        ),
        h('span', { className: 'dsh-pe-sheen', 'aria-hidden': true })
      )
    }
    // idle 悬停光晕层：环绕发光粒子 + 3 颗星尘 + 流光；星芒本体由 .dsh-pe-idle-core 呼吸
    function HoverAura() {
      return h('span', { className: 'dsh-pe-aura', 'aria-hidden': true },
        h('svg', { viewBox: '0 0 24 24', width: 24, height: 24, fill: 'none', 'aria-hidden': true },
          h('g', { className: 'dsh-pe-hover-orbit' }, h('circle', { className: 'dsh-pe-hover-particle', cx: 12, cy: 2.6, r: 1.25 })),
          h('g', { transform: 'translate(20.4 7.4)' }, h('path', { className: 'dsh-pe-hover-dust', style: { animationDelay: '-.1s' }, d: DUST_STAR })),
          h('g', { transform: 'translate(3.4 16.2)' }, h('path', { className: 'dsh-pe-hover-dust', style: { animationDelay: '-.7s' }, d: DUST_STAR })),
          h('g', { transform: 'translate(16.9 19.4)' }, h('path', { className: 'dsh-pe-hover-dust', style: { animationDelay: '-1.25s' }, d: DUST_STAR }))
        ),
        h('span', { className: 'dsh-pe-sheen', 'aria-hidden': true })
      )
    }

    const PRESS_SPARKS = [[14, -11, 0], [-14, -8, 30], [11, 12, 20], [-10, 11, 45]]

    function EnhanceButton(props) {
      const t = DICT[lang()]
      const [busy, setBusy] = useState(false)
      const [notice, setNotice] = useState(null)       // { text, tone, id } 浮层提示
      const [backup, setBackup] = useState(null)       // original text
      const [result, setResult] = useState(null)       // enhanced text written to the composer
      const [justEnhanced, setJustEnhanced] = useState(false) // 成功勾选短暂展示
      const [pressed, setPressed] = useState(0)        // 递增 key，重放按压涟漪
      const [domDraft, setDomDraft] = useState('')     // fallback composer text (0.3.x)
      const storeDraft = typeof props?.useInput === 'function' ? props.useInput(selectDraft) : undefined
      const hasStore = storeDraft !== undefined
      const draft = hasStore ? storeDraft : domDraft
      const abortRef = useRef(null)
      const draftRef = useRef('')
      const btnRef = useRef(null)
      const noticeSeq = useRef(0)
      draftRef.current = draft
      const readCurrent = useCallback(() => (
        hasStore ? draftRef.current : readComposer()
      ), [hasStore])
      // 每次提示带自增 id：相同文案连点也能重播动画与读屏播报
      const notify = useCallback((text, tone = 'info') => setNotice({ text, tone, id: ++noticeSeq.current }), [])

      // Poll the DOM only on hosts without useInput.
      useEffect(() => {
        if (hasStore) return
        const tick = () => { const v = readComposer(); setDomDraft(prev => prev === v ? prev : v) }
        tick()
        const id = setInterval(tick, 400)
        return () => clearInterval(id)
      }, [hasStore])
      useEffect(() => () => { const a = abortRef.current; if (a) a.abort() }, [])
      // 提示浮层自动消失：错误多停留一会儿
      useEffect(() => {
        if (!notice) return
        const id = setTimeout(() => setNotice(null), notice.tone === 'error' ? 4200 : 2400)
        return () => clearTimeout(id)
      }, [notice])
      // 成功勾选短暂展示后切到撤回箭头
      useEffect(() => {
        if (!justEnhanced) return
        const id = setTimeout(() => setJustEnhanced(false), 1500)
        return () => clearTimeout(id)
      }, [justEnhanced])
      const canRevert = backup !== null && result !== null && draft === result
      const showSuccess = justEnhanced && canRevert
      const state = busy ? 'busy' : showSuccess ? 'success' : canRevert ? 'revert' : 'idle'

      // 对话框边框随增强状态切换：busy 微光、success 绿色脉冲环，其余状态及卸载时清理
      useEffect(() => {
        const card = findComposerCard(btnRef.current)
        if (!card) return undefined
        if (state === 'busy') setComposerFx(card, 'glow')
        else if (state === 'success') setComposerFx(card, 'success')
        else clearComposerFx(card)
        return () => clearComposerFx(card)
      }, [state])

      const onClick = useCallback(async (event) => {
        if (event && event.detail === 0) setPressed(p => p + 1) // 键盘触发也给涟漪反馈
        if (busy) { const a = abortRef.current; if (a) a.abort(); return }
        if (showSuccess) return // 成功徽标只做完成反馈，1.5s 后才变为可点击的「恢复原文」
        if (canRevert) {
          try {
            if (!writeDraft(props, backup)) throw new Error('write failed')
            setBackup(null); setResult(null); setJustEnhanced(false); notify(t.reverted, 'success')
          } catch { notify(t.revertFailed, 'error') }
          return
        }
        const before = readCurrent()
        if (!before || before.trim() === '') { notify(t.needDraft, 'info'); return }
        const controller = new AbortController()
        abortRef.current = controller
        setBusy(true); setNotice(null); setJustEnhanced(false)
        const useStream = !prefersReducedMotion() // 减少动态效果：一次性写入，不做流式
        let written = null      // 已写入草稿的文本（null 表示还没写入过）
        let shown = ''          // 已浮现的文本（流式时逐帧追赶目标，保证顺滑）
        let finalText = null
        let drift = false
        const nextFrame = () => new Promise(resolve => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => resolve()) : setTimeout(resolve, 16)))
        // 平滑显示：每帧按剩余量的 20% 追赶（至少 1 字），把网络分块的跳跃摊平成连续浮现
        const revealTo = async (target) => {
          let next = shown
          while (next.length < target.length) {
            const advance = Math.max(1, Math.ceil((target.length - next.length) * 0.2))
            next = target.slice(0, Math.min(target.length, next.length + advance))
            await nextFrame()
            if (drift || controller.signal.aborted) return
            // 内容漂移保护：草稿必须仍是我们上一次写入的内容（首次写入前仍是原文）
            if (readCurrent() !== (written === null ? before : written)) { drift = true; controller.abort(); return }
            if (!writeDraft(props, next)) throw new Error('write failed')
            shown = next; written = next; draftRef.current = next
          }
        }
        // 流式途中取消：保留已写入的部分，并允许一键撤回原文
        const finishCancelled = () => {
          if (written !== null && readCurrent() === written) { setBackup(before); setResult(written) }
          notify(t.cancelled, 'info')
        }
        try {
          const res = await fetch(API, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
            body: JSON.stringify(useStream ? { text: before, stream: true } : { text: before }),
            signal: controller.signal,
          })
          const ctype = (res.headers.get('content-type') || '').toLowerCase()
          if (ctype.includes('text/event-stream') && res.body && typeof res.body.getReader === 'function') {
            const reader = res.body.getReader()
            const decoder = new TextDecoder()
            let buffer = ''
            let failure = null
            for (;;) {
              const { done, value } = await reader.read()
              if (done) break
              buffer += decoder.decode(value, { stream: true })
              let sep
              while ((sep = buffer.indexOf('\n\n')) >= 0) {
                const frame = buffer.slice(0, sep)
                buffer = buffer.slice(sep + 2)
                const line = frame.split('\n').find(l => l.startsWith('data:'))
                if (!line) continue
                let evt
                try { evt = JSON.parse(line.slice(5).trim()) } catch { continue }
                if (!evt || typeof evt !== 'object') continue
                if (evt.type === 'text' && typeof evt.text === 'string') {
                  await revealTo(evt.text)
                  if (drift || controller.signal.aborted) break
                } else if (evt.type === 'done') {
                  if (typeof evt.text === 'string') finalText = evt.text
                } else if (evt.type === 'error') {
                  failure = evt.error || 'enhance failed'
                }
              }
              if (drift || controller.signal.aborted) break
            }
            if (failure) throw new Error(failure)
          } else {
            // 兼容旧版后端：一次性 JSON 响应
            const data = await res.json().catch(() => ({}))
            if (!res.ok) throw new Error(data.error || data.code || ('HTTP ' + res.status))
            if (!data.success || !data.text) throw new Error(data.error || 'enhance failed')
            finalText = data.text
          }
          if (drift) { setBackup(null); setResult(null); notify(t.draftStopped, 'info'); return }
          if (controller.signal.aborted) { finishCancelled(); return }
          const out = finalText !== null ? finalText : written
          if (!out) throw new Error('Enhanced result is empty')
          if (out !== (written === null ? before : written)) {
            if (useStream) await revealTo(out)
            if (drift) { setBackup(null); setResult(null); notify(t.draftStopped, 'info'); return }
            if (controller.signal.aborted) { finishCancelled(); return }
            if (readCurrent() !== (written === null ? before : written)) { notify(t.draftChanged, 'info'); return }
            if (!writeDraft(props, out)) throw new Error('write failed')
            written = out; shown = out; draftRef.current = out
          }
          setBackup(before); setResult(out); setJustEnhanced(true)
        } catch (error) {
          if (error && error.name === 'AbortError') {
            finishCancelled()
            return
          }
          // 失败不留半截草稿：已流式写入的部分还原为原文
          if (written !== null && readCurrent() === written) {
            try { if (writeDraft(props, before)) draftRef.current = before } catch {}
          }
          notify(t.failed + (error?.message ? ': ' + error.message : ''), 'error')
        } finally {
          if (abortRef.current === controller) abortRef.current = null
          setBusy(false)
        }
      }, [busy, canRevert, showSuccess, t, props, readCurrent, backup, notify])

      // 按下即给反馈：涟漪 + 星点（键盘激活在 onClick 里补一次）
      const onPointerDown = useCallback((event) => {
        if (event.button === 0) setPressed(p => p + 1)
      }, [])

      const label = showSuccess ? t.enhancedShort : busy ? t.busy : canRevert ? t.revert : t.enhance
      const title = notice?.text || (busy ? t.busy : showSuccess || canRevert ? t.enhanced : t.hint)
      const srText = notice ? notice.text : busy ? t.busy : showSuccess ? t.enhanced : canRevert ? t.revert : ''
      let glyph
      if (state === 'busy') glyph = h(BusyIcon)
      else if (state === 'success') glyph = h(CheckIcon)
      else if (state === 'revert') glyph = h(UndoIcon)
      else glyph = [h('span', { key: 'core', className: 'dsh-pe-glyph' }, h('span', { className: 'dsh-pe-idle-core' }, h(SparkIcon))), h(HoverAura, { key: 'aura' })]

      return h('span', { className: 'dsh-pe-root' },
        h('style', null, CSS),
        h('button', {
          type: 'button', ref: btnRef, className: 'dsh-pe-btn', 'aria-label': label, 'aria-busy': busy, title, 'data-state': state,
          onPointerDown, onClick,
        }, glyph),
        pressed > 0 ? h('span', { key: 'press-' + pressed, className: 'dsh-pe-fx', 'aria-hidden': true },
          h('span', { className: 'dsh-pe-ripple' }),
          PRESS_SPARKS.map(([dx, dy, delay], i) => h('i', { key: i, className: 'dsh-pe-spark', style: { '--pe-dx': dx + 'px', '--pe-dy': dy + 'px', animationDelay: delay + 'ms' } }))
        ) : null,
        showSuccess ? h('span', { className: 'dsh-pe-fx', 'aria-hidden': true }, h('span', { className: 'dsh-pe-pulse' })) : null,
        h('span', { className: 'dsh-pe-sr', role: 'status', 'aria-live': 'polite' }, srText),
        notice ? h('span', { key: notice.id, className: 'dsh-pe-notice', 'data-tone': notice.tone, 'aria-hidden': true }, notice.text) : null
      )
    }

    // 订阅 Host 配置表单；未就绪时返回只读占位，避免表单闪出默认值。
    function useSettingsSnapshot(form) {
      const [snapshot, setSnapshot] = useState(() => form?.getSnapshot?.() ?? { status: 'unavailable', writable: false })
      useEffect(() => {
        if (!form || typeof form.getSnapshot !== 'function' || typeof form.subscribe !== 'function') return undefined
        const update = () => setSnapshot(form.getSnapshot())
        update()
        return form.subscribe(update)
      }, [form])
      return snapshot
    }

    // 设置页的选项接口只返回展示元数据；失败时保留当前配置，不能把空列表当成用户选择。
    async function fetchOptions(payload, signal) {
      const response = await fetch(OPTIONS_API, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
        signal,
      })
      let data
      try { data = await response.json() } catch {}
      if (!response.ok || !data || data.success === false) {
        throw new Error(data && typeof data.error === 'string' && data.error ? data.error : 'HTTP ' + response.status)
      }
      return data
    }

    function normalizedOptions(items) {
      if (!Array.isArray(items)) return []
      const seen = new Set()
      const result = []
      for (const item of items) {
        const id = typeof item?.id === 'string' ? item.id.trim() : ''
        if (!id || seen.has(id)) continue
        seen.add(id)
        result.push({
          id,
          name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : id,
          description: typeof item.description === 'string' ? item.description : '',
        })
      }
      return result
    }

    // 旧配置值若不在当前目录中，仍作为只读候选项展示，保存时不会主动覆盖它。
    function withCurrentOption(items, current) {
      const result = items.slice()
      if (current && !result.some(item => item.id === current)) result.push({ id: current, name: current, description: '', currentOnly: true })
      return result
    }

    function optionLabel(item, t) {
      if (!item.id) return item.name
      if (item.currentOnly) return item.id + ' — ' + t.currentOption
      return item.name && item.name !== item.id ? item.name + ' (' + item.id + ')' : item.id
    }

    function optionNote(state, current, loadingText, emptyText, t) {
      if (state.status === 'loading') return { tone: 'info', text: loadingText }
      if (state.status === 'error') return { tone: 'error', text: t.optionsFailed + (state.error ? ': ' + state.error : '') }
      if (state.status !== 'ready') return null
      if (current && !state.items.some(item => item.id === current)) return { tone: 'info', text: t.unlistedCurrent }
      if (state.items.length === 0) return { tone: 'info', text: emptyText }
      return null
    }

    // 插件配置面板：沿用当前窗口模型，或使用固定 provider/model/reasoningEffort 路由。
    function EnhancerSettings(props) {
      const t = DICT[lang()]
      const form = props?.form
      const snapshot = useSettingsSnapshot(form)
      const hostValue = snapshot?.value
      const hostMode = hostValue?.mode === 'custom' ? 'custom' : 'current'
      const hostProvider = typeof hostValue?.provider === 'string' ? hostValue.provider.trim() : ''
      const hostModel = typeof hostValue?.model === 'string' ? hostValue.model.trim() : ''
      const hostReasoningEffort = typeof hostValue?.reasoningEffort === 'string' ? hostValue.reasoningEffort.trim() : ''
      const [draft, setDraft] = useState({ mode: hostMode, provider: hostProvider, model: hostModel, reasoningEffort: hostReasoningEffort })
      const [dirty, setDirty] = useState(false)
      const [saving, setSaving] = useState(false)
      const [message, setMessage] = useState(null)
      const [validationAttempted, setValidationAttempted] = useState(false)
      const providerRef = useRef(null)
      const modelRef = useRef(null)
      const [providers, setProviders] = useState({ status: 'idle', items: [], error: '' })
      const [models, setModels] = useState({ status: 'idle', provider: '', items: [], error: '' })
      const [efforts, setEfforts] = useState({ status: 'idle', provider: '', model: '', items: [], defaultEffort: '', error: '' })
      const [providerAttempt, setProviderAttempt] = useState(0)
      const [modelAttempt, setModelAttempt] = useState(0)
      const [effortAttempt, setEffortAttempt] = useState(0)
      const revision = snapshot?.revision
      const snapshotReady = snapshot?.status === 'ready'
      const custom = draft.mode === 'custom'
      const trimmedProvider = draft.provider.trim()
      const trimmedModel = draft.model.trim()
      const trimmedReasoningEffort = draft.reasoningEffort.trim()

      // 外部配置更新时同步草稿，但保留尚未保存的本地编辑。
      useEffect(() => {
        if (snapshot?.status !== 'ready' || dirty) return
        setDraft(prev => (prev.mode === hostMode && prev.provider === hostProvider && prev.model === hostModel && prev.reasoningEffort === hostReasoningEffort)
          ? prev
          : { mode: hostMode, provider: hostProvider, model: hostModel, reasoningEffort: hostReasoningEffort })
      }, [snapshot?.status, revision, hostMode, hostProvider, hostModel, hostReasoningEffort, dirty])

      // 三个目录分阶段加载；每次回调都核对当前选择，旧响应不会覆盖后来的选择。
      useEffect(() => {
        if (!custom || !snapshotReady) return undefined
        const controller = new AbortController()
        let active = true
        setProviders({ status: 'loading', items: [], error: '' })
        fetchOptions({}, controller.signal).then(data => {
          if (active) setProviders({ status: 'ready', items: normalizedOptions(data.providers), error: '' })
        }).catch(error => {
          if (active) setProviders({ status: 'error', items: [], error: error instanceof Error ? error.message : String(error) })
        })
        return () => {
          active = false
          controller.abort()
        }
      }, [custom, snapshotReady, providerAttempt])

      useEffect(() => {
        if (!custom || !snapshotReady || !trimmedProvider) {
          setModels(prev => (prev.status === 'idle' && prev.provider === trimmedProvider) ? prev : { status: 'idle', provider: trimmedProvider, items: [], error: '' })
          return undefined
        }
        const controller = new AbortController()
        let active = true
        setModels({ status: 'loading', provider: trimmedProvider, items: [], error: '' })
        fetchOptions({ provider: trimmedProvider }, controller.signal).then(data => {
          if (active) setModels({ status: 'ready', provider: trimmedProvider, items: normalizedOptions(data.models), error: '' })
        }).catch(error => {
          if (active) setModels({ status: 'error', provider: trimmedProvider, items: [], error: error instanceof Error ? error.message : String(error) })
        })
        return () => {
          active = false
          controller.abort()
        }
      }, [custom, snapshotReady, trimmedProvider, modelAttempt])

      useEffect(() => {
        if (!custom || !snapshotReady || !trimmedProvider || !trimmedModel) {
          setEfforts(prev => (prev.status === 'idle' && prev.provider === trimmedProvider && prev.model === trimmedModel)
            ? prev
            : { status: 'idle', provider: trimmedProvider, model: trimmedModel, items: [], defaultEffort: '', error: '' })
          return undefined
        }
        const controller = new AbortController()
        let active = true
        setEfforts({ status: 'loading', provider: trimmedProvider, model: trimmedModel, items: [], defaultEffort: '', error: '' })
        fetchOptions({ provider: trimmedProvider, model: trimmedModel }, controller.signal).then(data => {
          if (active) {
            setEfforts({
              status: 'ready', provider: trimmedProvider, model: trimmedModel,
              items: normalizedOptions(data.efforts), defaultEffort: typeof data.defaultEffort === 'string' ? data.defaultEffort : '', error: '',
            })
          }
        }).catch(error => {
          if (active) {
            setEfforts({
              status: 'error', provider: trimmedProvider, model: trimmedModel, items: [], defaultEffort: '',
              error: error instanceof Error ? error.message : String(error),
            })
          }
        })
        return () => {
          active = false
          controller.abort()
        }
      }, [custom, snapshotReady, trimmedProvider, trimmedModel, effortAttempt])

      const readOnly = snapshot?.writable === false
      const editable = snapshotReady && !!form && !readOnly
      const activeProviders = custom && snapshotReady && providers.status === 'idle' ? { ...providers, status: 'loading' } : providers
      const activeModels = custom && snapshotReady && trimmedProvider
        ? (models.provider === trimmedProvider && models.status !== 'idle' ? models : { status: 'loading', provider: trimmedProvider, items: [], error: '' })
        : { status: 'idle', provider: trimmedProvider, items: [], error: '' }
      const activeEfforts = custom && snapshotReady && trimmedProvider && trimmedModel
        ? (efforts.provider === trimmedProvider && efforts.model === trimmedModel && efforts.status !== 'idle'
          ? efforts
          : { status: 'loading', provider: trimmedProvider, model: trimmedModel, items: [], defaultEffort: '', error: '' })
        : { status: 'idle', provider: trimmedProvider, model: trimmedModel, items: [], defaultEffort: '', error: '' }
      const providerChoices = withCurrentOption(activeProviders.items, draft.provider)
      const modelChoices = withCurrentOption(activeModels.items, draft.model)
      const defaultEffortName = activeEfforts.defaultEffort
        ? (activeEfforts.items.find(item => item.id === activeEfforts.defaultEffort)?.name || activeEfforts.defaultEffort)
        : ''
      const reasoningDefaultLabel = defaultEffortName ? t.reasoningDefault + ' (' + defaultEffortName + ')' : t.reasoningDefault
      const reasoningChoices = withCurrentOption([{ id: '', name: reasoningDefaultLabel, description: t.reasoningHint }, ...activeEfforts.items], draft.reasoningEffort)
      const missingSelection = custom && (!trimmedProvider || !trimmedModel)
      const invalidReasoning = custom && !!trimmedReasoningEffort && activeEfforts.status === 'ready' && !activeEfforts.items.some(item => item.id === trimmedReasoningEffort)
      const showMissingSelection = validationAttempted && missingSelection
      const fieldsDisabled = !editable || saving
      const providerNote = optionNote(activeProviders, draft.provider, t.loadingProviders, t.noProviders, t)
      const modelNote = optionNote(activeModels, draft.model, t.loadingModels, t.noModels, t)
      const effortNote = optionNote(activeEfforts, '', t.loadingEfforts, t.noEfforts, t)
      // 始终保留说明行高度，异步出现加载或错误提示时不会推动后续表单。
      const fieldFoot = (note, onRetry, label) => h('div', { className: 'dsh-pe-field-foot' },
        note ? h('span', { className: 'dsh-pe-field-note', 'data-tone': note.tone, role: note.tone === 'error' ? 'alert' : 'status' }, note.text) : null,
        note?.tone === 'error' ? h('button', {
          type: 'button', className: 'dsh-pe-retry', disabled: !editable || saving, onClick: onRetry,
          'aria-label': t.retry + ' ' + label,
        }, t.retry) : null
      )

      const edit = (patch) => {
        setDraft(prev => ({ ...prev, ...patch }))
        setDirty(true)
        setMessage(null)
        if (Object.prototype.hasOwnProperty.call(patch, 'mode')) setValidationAttempted(false)
      }

      const onSave = useCallback(async () => {
        if (!editable || saving) return
        if (missingSelection || invalidReasoning) {
          setValidationAttempted(true)
          setMessage({ tone: 'error', text: missingSelection ? t.invalidCustom : t.invalidReasoning })
          if (missingSelection) {
            const target = !trimmedProvider ? providerRef.current : modelRef.current
            if (target && typeof target.focus === 'function') target.focus()
          }
          return
        }
        if (!dirty) {
          setMessage({ tone: 'info', text: t.saveUnchanged })
          return
        }
        setSaving(true)
        setMessage(null)
        try {
          const accepted = await form.mutate([
            { op: 'set', path: ['mode'], value: draft.mode },
            { op: 'set', path: ['provider'], value: trimmedProvider },
            { op: 'set', path: ['model'], value: trimmedModel },
            { op: 'set', path: ['reasoningEffort'], value: trimmedReasoningEffort },
          ], snapshot.revision)
          if (accepted) {
            setDirty(false)
            setValidationAttempted(false)
            setMessage({ tone: 'success', text: t.saved })
          } else {
            setMessage({ tone: 'error', text: t.saveFailed })
          }
        } catch {
          setMessage({ tone: 'error', text: t.saveFailed })
        } finally {
          setSaving(false)
        }
      }, [editable, missingSelection, invalidReasoning, saving, dirty, form, draft.mode, trimmedProvider, trimmedModel, trimmedReasoningEffort, snapshot?.revision, t])

      if (snapshot?.status === 'loading') {
        return h('div', { className: 'dsh-pe-settings' },
          h('style', null, SETTINGS_CSS),
          h('p', { className: 'dsh-pe-settings-note', role: 'status' }, t.loadingSettings))
      }
      if (!snapshotReady) {
        return h('div', { className: 'dsh-pe-settings' },
          h('style', null, SETTINGS_CSS),
          h('p', { className: 'dsh-pe-settings-note', role: 'status' }, t.unavailableSettings))
      }

      const options = [
        ['current', t.modeCurrent, t.modeCurrentHint],
        ['custom', t.modeCustom, t.modeCustomHint],
      ]

      return h('div', { className: 'dsh-pe-settings' },
        h('style', null, SETTINGS_CSS),
        h('header', { className: 'dsh-pe-settings-head' },
          h('h3', { className: 'dsh-pe-settings-title' }, t.settingsTitle),
          h('p', { className: 'dsh-pe-settings-desc' }, t.settingsDescription)
        ),
        h('fieldset', { className: 'dsh-pe-modes', 'aria-label': t.modeLegend },
          options.map(([value, title, hint]) => h('label', { key: value, className: 'dsh-pe-mode' },
            h('input', {
              type: 'radio', name: 'dsh-pe-model-source', value, checked: draft.mode === value,
              disabled: !editable || saving, onChange: () => edit({ mode: value }),
            }),
            h('span', { className: 'dsh-pe-mode-copy' },
              h('span', { className: 'dsh-pe-mode-title' }, title),
              h('span', { className: 'dsh-pe-mode-hint' }, hint)
            )
          ))
        ),
        custom
          ? h('section', { className: 'dsh-pe-panel', 'aria-label': t.modeCustom },
            h('div', { className: 'dsh-pe-fields' },
              h('div', { className: 'dsh-pe-field' },
                h('label', { htmlFor: 'dsh-pe-provider' }, t.providerLabel),
                h('select', {
                  id: 'dsh-pe-provider', ref: providerRef, className: 'dsh-pe-input dsh-pe-select', value: draft.provider,
                  'aria-required': true,
                  'aria-invalid': showMissingSelection && !trimmedProvider ? 'true' : undefined,
                  disabled: fieldsDisabled || activeProviders.status !== 'ready' || activeProviders.items.length === 0,
                  onChange: event => edit({ provider: event.target.value, model: '', reasoningEffort: '' }),
                },
                  h('option', { value: '', disabled: true }, t.selectProvider),
                  providerChoices.map(item => h('option', { key: item.id, value: item.id, title: item.description || undefined }, optionLabel(item, t)))
                ),
                fieldFoot(providerNote, () => setProviderAttempt(count => count + 1), t.providerLabel)
              ),
              h('div', { className: 'dsh-pe-field' },
                h('label', { htmlFor: 'dsh-pe-model' }, t.modelLabel),
                h('select', {
                  id: 'dsh-pe-model', ref: modelRef, className: 'dsh-pe-input dsh-pe-select', value: draft.model,
                  'aria-required': true,
                  'aria-invalid': showMissingSelection && !trimmedModel ? 'true' : undefined,
                  disabled: fieldsDisabled || !trimmedProvider || activeModels.status !== 'ready' || activeModels.items.length === 0,
                  onChange: event => edit({ model: event.target.value, reasoningEffort: '' }),
                },
                  h('option', { value: '', disabled: true }, t.selectModel),
                  modelChoices.map(item => h('option', { key: item.id, value: item.id, title: item.description || undefined }, optionLabel(item, t)))
                ),
                fieldFoot(modelNote, () => setModelAttempt(count => count + 1), t.modelLabel)
              ),
              h('div', { className: 'dsh-pe-field dsh-pe-field--reasoning' },
                h('label', { htmlFor: 'dsh-pe-reasoning' }, t.reasoningLabel),
                h('select', {
                  id: 'dsh-pe-reasoning', className: 'dsh-pe-input dsh-pe-select', value: draft.reasoningEffort,
                  'aria-invalid': invalidReasoning ? 'true' : undefined,
                  disabled: fieldsDisabled || !trimmedProvider || !trimmedModel || activeEfforts.status !== 'ready'
                    || (activeEfforts.items.length === 0 && !trimmedReasoningEffort),
                  onChange: event => edit({ reasoningEffort: event.target.value }),
                },
                  reasoningChoices.map(item => h('option', { key: item.id || '__default__', value: item.id, title: item.description || undefined }, optionLabel(item, t)))
                ),
                fieldFoot(effortNote, () => setEffortAttempt(count => count + 1), t.reasoningLabel)
              )
            ),
            h('p', { className: 'dsh-pe-helper' }, t.reasoningHint),
            showMissingSelection ? h('p', { className: 'dsh-pe-settings-error', role: 'alert' }, t.invalidCustom) : null,
            invalidReasoning ? h('p', { className: 'dsh-pe-settings-error', role: 'alert' }, t.invalidReasoning) : null
          )
          : h('div', { className: 'dsh-pe-current' },
            h('span', { className: 'dsh-pe-current-icon', 'aria-hidden': true }, h(SparkIcon)),
            h('div', { className: 'dsh-pe-current-copy' },
              h('p', { className: 'dsh-pe-current-title' }, t.currentPanelTitle),
              h('p', { className: 'dsh-pe-current-desc' }, t.currentPanelDescription)
            )
          ),
        h('div', { className: 'dsh-pe-settings-foot' },
          message ? h('span', {
            className: 'dsh-pe-status', 'data-tone': message.tone, role: 'status', 'aria-live': 'polite',
          }, message.text) : readOnly ? h('span', { className: 'dsh-pe-status' }, t.readOnlySettings) : null,
          readOnly ? null : h('button', {
            type: 'button', className: 'dsh-pe-save', disabled: saving, 'aria-busy': saving ? 'true' : undefined, onClick: onSave,
          }, saving ? h('span', { className: 'dsh-pe-spinner', 'aria-hidden': true }) : null, saving ? t.saving : t.save)
        )
      )
    }

    return {
      inject: ['slots', 'configForms'],
      apply(ctx) {
        ctx.slots.inject(SLOT, () => ctx.slots.register({ name: SLOT, id: 'prompt-enhancer', order: 20 }, EnhanceButton))
        const form = ctx.configForms.get(SETTINGS_NS)
        ctx.slots.inject(SETTINGS_SLOT, () => ctx.slots.register({
          name: SETTINGS_SLOT, key: SETTINGS_KEY, order: 20,
          inject: () => ({ form }),
        }, EnhancerSettings))
      },
    }
  },
})
