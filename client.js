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

    const API = '/api/prompt-enhancer'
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
        settingsDescription: '选择增强提示词时使用的模型。保存后下一次增强立即生效，无需重启。',
        modeLegend: '模型来源',
        modeCurrent: '沿用当前窗口模型',
        modeCurrentHint: '每次增强都使用当前会话窗口里选中的模型。',
        modeCustom: '指定模型',
        modeCustomHint: '始终使用下面填写的 Provider 与模型 ID。',
        providerLabel: 'Provider',
        providerPlaceholder: '例如 work2api',
        modelLabel: '模型 ID',
        modelPlaceholder: '例如 cn:deepseek-v4.1-flash',
        save: '保存设置',
        saving: '保存中…',
        saved: '已保存，下一次增强即生效',
        saveFailed: '保存失败，请重试',
        invalidCustom: '指定模型时，请填写 Provider 和模型 ID',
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
        settingsDescription: 'Choose which model rewrites your prompt. Saved changes apply to the next enhancement without a restart.',
        modeLegend: 'Model source',
        modeCurrent: 'Follow the current window model',
        modeCurrentHint: 'Each enhancement uses the model selected in the current session window.',
        modeCustom: 'Use a specific model',
        modeCustomHint: 'Always use the provider and model ID below.',
        providerLabel: 'Provider',
        providerPlaceholder: 'e.g. work2api',
        modelLabel: 'Model ID',
        modelPlaceholder: 'e.g. cn:deepseek-v4.1-flash',
        save: 'Save settings',
        saving: 'Saving…',
        saved: 'Saved. Applies to your next enhancement.',
        saveFailed: 'Save failed. Try again.',
        invalidCustom: 'Enter both a provider and a model ID when using a specific model.',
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
      '.dsh-pe-notice { position: absolute; left: 0; bottom: calc(100% + 8px); z-index: 30; width: max-content; max-width: 260px; padding: 5px 10px; border-radius: 8px; background: var(--dsw-alias-tooltip-bg, var(--dsw-alias-toast-bg, #2c2c2e)); color: #fff; font-size: 12px; line-height: 1.4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; box-shadow: 0 6px 18px rgba(0, 0, 0, .18); pointer-events: none; animation: dsh-pe-notice-in .18s ease-out; }',
      '.dsh-pe-notice[data-tone="error"] { border-left: 3px solid var(--dsw-alias-state-error-primary, #ec1313); white-space: normal; overflow-wrap: anywhere; text-overflow: clip; width: max-content; max-width: 300px; }',
      '.dsh-pe-notice[data-tone="success"] { border-left: 3px solid var(--dsw-alias-state-success-primary, #22c55e); }',
      '.dsh-pe-sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }',
      '@media (prefers-reduced-motion: reduce) { .dsh-pe-btn { transition: none; } .dsh-pe-btn:active { transform: none; } .dsh-pe-orbit, .dsh-pe-core, .dsh-pe-dust, .dsh-pe-sheen::after, .dsh-pe-pop, .dsh-pe-ripple, .dsh-pe-spark, .dsh-pe-pulse, .dsh-pe-notice, .dsh-pe-idle-core, .dsh-pe-hover-orbit, .dsh-pe-hover-dust { animation: none !important; } .dsh-pe-dust, .dsh-pe-sheen, .dsh-pe-aura { display: none; } .dsh-pe-ripple, .dsh-pe-spark, .dsh-pe-pulse { opacity: 0; } }',
    ].join('\n')

    // 插件设置面板样式：沿用宿主主题 token，与 DSH 设置页保持一致的视觉语言。
    const SETTINGS_CSS = [
      '.dsh-pe-settings { --pe-accent: var(--dsw-alias-brand-primary, #4d70ff); display: grid; gap: 14px; max-width: 760px; color: var(--dsw-alias-label-primary, inherit); font-size: 13px; line-height: 1.5; }',
      '.dsh-pe-settings-head { display: grid; gap: 4px; }',
      '.dsh-pe-settings-title { margin: 0; font-size: 14px; font-weight: 600; color: var(--dsw-alias-label-primary, inherit); }',
      '.dsh-pe-settings-desc { margin: 0; color: var(--dsw-alias-label-secondary, rgba(127, 127, 127, .95)); }',
      '.dsh-pe-modes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; min-width: 0; margin: 0; padding: 0; border: 0; }',
      '.dsh-pe-mode { position: relative; display: flex; align-items: flex-start; gap: 9px; min-width: 0; margin: 0; padding: 11px 12px; border: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, .25)); border-radius: 10px; background: var(--dsw-alias-bg-layer-1, transparent); cursor: pointer; transition: border-color .15s ease, background-color .15s ease; }',
      '.dsh-pe-mode:hover { border-color: var(--dsw-alias-border-l2, rgba(127, 127, 127, .45)); }',
      '.dsh-pe-mode:has(input:checked) { border-color: var(--pe-accent); background: color-mix(in srgb, var(--pe-accent) 8%, transparent); }',
      '.dsh-pe-mode:has(input:focus-visible) { outline: 2px solid var(--pe-accent); outline-offset: 2px; }',
      '.dsh-pe-mode:has(input:disabled) { cursor: not-allowed; opacity: .62; }',
      '.dsh-pe-mode input { flex: none; margin: 3px 0 0; accent-color: var(--pe-accent); }',
      '.dsh-pe-mode-copy { display: grid; gap: 2px; min-width: 0; }',
      '.dsh-pe-mode-title { font-weight: 600; color: var(--dsw-alias-label-primary, inherit); }',
      '.dsh-pe-mode-hint { font-size: 12px; line-height: 1.45; color: var(--dsw-alias-label-secondary, rgba(127, 127, 127, .95)); }',
      '.dsh-pe-fields { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr); gap: 10px; transition: opacity .15s ease; }',
      '.dsh-pe-fields[data-disabled="true"] { opacity: .6; }',
      '.dsh-pe-field { display: grid; gap: 5px; min-width: 0; }',
      '.dsh-pe-field label { font-weight: 500; color: var(--dsw-alias-label-primary, inherit); }',
      '.dsh-pe-input { box-sizing: border-box; width: 100%; height: 34px; padding: 0 10px; border: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, .3)); border-radius: 8px; background: var(--dsw-alias-bg-base, transparent); color: var(--dsw-alias-label-primary, inherit); font: inherit; outline: none; transition: border-color .15s ease, box-shadow .15s ease; }',
      '.dsh-pe-input::placeholder { color: var(--dsw-alias-label-secondary, rgba(127, 127, 127, .8)); opacity: .75; }',
      '.dsh-pe-input:hover:not(:disabled) { border-color: var(--dsw-alias-border-l2, rgba(127, 127, 127, .5)); }',
      '.dsh-pe-input:focus-visible { border-color: var(--pe-accent); box-shadow: 0 0 0 2px color-mix(in srgb, var(--pe-accent) 22%, transparent); }',
      '.dsh-pe-input:disabled { cursor: not-allowed; }',
      '.dsh-pe-settings-note { margin: 0; font-size: 12px; color: var(--dsw-alias-label-secondary, rgba(127, 127, 127, .95)); }',
      '.dsh-pe-settings-error { color: var(--dsw-alias-state-error-primary, #ec1313); }',
      '.dsh-pe-settings-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }',
      '.dsh-pe-save { height: 32px; padding: 0 16px; border: 0; border-radius: 8px; background: var(--pe-accent); color: #fff; font: inherit; font-weight: 600; cursor: pointer; transition: filter .15s ease, opacity .15s ease; }',
      '.dsh-pe-save:hover:not(:disabled) { filter: brightness(1.08); }',
      '.dsh-pe-save:focus-visible { outline: 2px solid var(--pe-accent); outline-offset: 2px; }',
      '.dsh-pe-save:disabled { cursor: not-allowed; opacity: .45; }',
      '.dsh-pe-status { font-size: 12px; color: var(--dsw-alias-label-secondary, rgba(127, 127, 127, .95)); }',
      '.dsh-pe-status[data-tone="success"] { color: var(--dsw-alias-state-success-primary, #22c55e); }',
      '.dsh-pe-status[data-tone="error"] { color: var(--dsw-alias-state-error-primary, #ec1313); }',
      '@media (max-width: 640px) { .dsh-pe-modes, .dsh-pe-fields { grid-template-columns: 1fr; } }',
      '@media (prefers-reduced-motion: reduce) { .dsh-pe-mode, .dsh-pe-input, .dsh-pe-fields, .dsh-pe-save { transition: none; } }',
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
          type: 'button', className: 'dsh-pe-btn', 'aria-label': label, 'aria-busy': busy, title, 'data-state': state,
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

    // 插件配置面板：沿用当前窗口模型，或使用固定 provider/model 路由。
    function EnhancerSettings(props) {
      const t = DICT[lang()]
      const form = props?.form
      const snapshot = useSettingsSnapshot(form)
      const hostValue = snapshot?.value
      const hostMode = hostValue?.mode === 'custom' ? 'custom' : 'current'
      const hostProvider = typeof hostValue?.provider === 'string' ? hostValue.provider : ''
      const hostModel = typeof hostValue?.model === 'string' ? hostValue.model : ''
      const [draft, setDraft] = useState({ mode: hostMode, provider: hostProvider, model: hostModel })
      const [dirty, setDirty] = useState(false)
      const [saving, setSaving] = useState(false)
      const [message, setMessage] = useState(null)
      const revision = snapshot?.revision

      // 外部配置更新时同步草稿，但保留尚未保存的本地编辑。
      useEffect(() => {
        if (snapshot?.status !== 'ready' || dirty) return
        setDraft(prev => (prev.mode === hostMode && prev.provider === hostProvider && prev.model === hostModel)
          ? prev
          : { mode: hostMode, provider: hostProvider, model: hostModel })
      }, [snapshot?.status, revision, hostMode, hostProvider, hostModel, dirty])

      const custom = draft.mode === 'custom'
      const trimmedProvider = draft.provider.trim()
      const trimmedModel = draft.model.trim()
      const invalid = custom && (!trimmedProvider || !trimmedModel)
      const readOnly = snapshot?.writable === false
      const editable = snapshot?.status === 'ready' && !!form && !readOnly

      const edit = (patch) => {
        setDraft(prev => ({ ...prev, ...patch }))
        setDirty(true)
        setMessage(null)
      }

      const onSave = useCallback(async () => {
        if (!editable || invalid || saving || !dirty) return
        setSaving(true)
        setMessage(null)
        try {
          const accepted = await form.mutate([
            { op: 'set', path: ['mode'], value: draft.mode },
            { op: 'set', path: ['provider'], value: trimmedProvider },
            { op: 'set', path: ['model'], value: trimmedModel },
          ], snapshot.revision)
          if (accepted) {
            setDirty(false)
            setMessage({ tone: 'success', text: t.saved })
          } else {
            setMessage({ tone: 'error', text: t.saveFailed })
          }
        } catch {
          setMessage({ tone: 'error', text: t.saveFailed })
        } finally {
          setSaving(false)
        }
      }, [editable, invalid, saving, dirty, form, draft.mode, trimmedProvider, trimmedModel, snapshot?.revision, t])

      if (snapshot?.status === 'loading') {
        return h('div', { className: 'dsh-pe-settings' },
          h('style', null, SETTINGS_CSS),
          h('p', { className: 'dsh-pe-settings-note', role: 'status' }, t.loadingSettings))
      }
      if (snapshot?.status !== 'ready') {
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
        h('div', { className: 'dsh-pe-fields', 'data-disabled': custom ? 'false' : 'true' },
          h('div', { className: 'dsh-pe-field' },
            h('label', { htmlFor: 'dsh-pe-provider' }, t.providerLabel),
            h('input', {
              id: 'dsh-pe-provider', className: 'dsh-pe-input', type: 'text', value: draft.provider,
              placeholder: t.providerPlaceholder, disabled: !editable || saving || !custom,
              spellCheck: false, autoComplete: 'off', onChange: event => edit({ provider: event.target.value }),
            })
          ),
          h('div', { className: 'dsh-pe-field' },
            h('label', { htmlFor: 'dsh-pe-model' }, t.modelLabel),
            h('input', {
              id: 'dsh-pe-model', className: 'dsh-pe-input', type: 'text', value: draft.model,
              placeholder: t.modelPlaceholder, disabled: !editable || saving || !custom,
              spellCheck: false, autoComplete: 'off', onChange: event => edit({ model: event.target.value }),
            })
          )
        ),
        invalid ? h('p', { className: 'dsh-pe-settings-note dsh-pe-settings-error', role: 'alert' }, t.invalidCustom) : null,
        h('div', { className: 'dsh-pe-settings-foot' },
          h('button', {
            type: 'button', className: 'dsh-pe-save', disabled: !editable || saving || !dirty || invalid, onClick: onSave,
          }, saving ? t.saving : t.save),
          readOnly ? h('span', { className: 'dsh-pe-status' }, t.readOnlySettings) : null,
          message ? h('span', {
            className: 'dsh-pe-status', 'data-tone': message.tone, role: 'status', 'aria-live': 'polite',
          }, message.text) : null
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
