// dsh-prompt-enhancer — browser half.
// Mirrors WorkBuddy's enhance-prompt control: idle -> running -> done(revert)
// with cancel, content-drift guard, and a one-click restore of the original.
// Sits in conversation.input.right (renders immediately before the model picker),
// matching the WorkBuddy composer layout.
// DSH 0.4.0 passes useInput/inputActions to session-scope slots again; 0.3.x
// did not, so DOM reading/writing remains as a fallback for older hosts.
// 交互增强（1.0.9）：按压回弹、涟漪/星点、增强中彗星环 + 流光、成功勾选脉冲、
// 恢复原文胶囊按钮与浮层提示；颜色走宿主主题 token，并支持 reduced-motion。
window.__ModuleLoader__.load({
  id: 'dsh-prompt-enhancer-workbuddy',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useCallback, useRef, useEffect } = React

    const API = '/api/prompt-enhancer'
    const SLOT = 'conversation.input.right'

    const DICT = {
      zh: {
        enhance: '增强提示词',
        busy: '增强中…（点此取消）',
        busyShort: '增强中…',
        enhancedShort: '已增强',
        cancelled: '已取消',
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
      },
      en: {
        enhance: 'Enhance prompt',
        busy: 'Enhancing… (click to cancel)',
        busyShort: 'Enhancing…',
        enhancedShort: 'Enhanced',
        cancelled: 'Cancelled',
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
      },
    }

    function lang() {
      try { return (navigator.language || 'en').toLowerCase().startsWith('zh') ? 'zh' : 'en' } catch { return 'en' }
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
        el.focus()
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
    const CSS = [
      '@keyframes dsh-pe-spin { to { transform: rotate(360deg); } }',
      '@keyframes dsh-pe-ripple { 0% { transform: scale(.45); opacity: .55; } 100% { transform: scale(2.15); opacity: 0; } }',
      '@keyframes dsh-pe-spark { 0% { opacity: 0; transform: translate(-50%, -50%) scale(.4); } 25% { opacity: 1; } 100% { opacity: 0; transform: translate(calc(-50% + var(--pe-dx, 0px)), calc(-50% + var(--pe-dy, 0px))) scale(.3); } }',
      '@keyframes dsh-pe-pop { 0% { transform: scale(.3); opacity: 0; } 60% { transform: scale(1.18); opacity: 1; } 100% { transform: scale(1); opacity: 1; } }',
      '@keyframes dsh-pe-pulse { 0% { transform: scale(.8); opacity: .55; } 100% { transform: scale(2.1); opacity: 0; } }',
      '@keyframes dsh-pe-shimmer { 0% { transform: translateX(-130%); } 100% { transform: translateX(260%); } }',
      '@keyframes dsh-pe-breathe { 0%, 100% { transform: scale(.86); opacity: .65; } 50% { transform: scale(1.06); opacity: 1; } }',
      '@keyframes dsh-pe-notice-in { from { opacity: 0; transform: translateY(4px) scale(.96); } to { opacity: 1; transform: none; } }',
      '.dsh-pe-root { --pe-accent: #b8862b; position: relative; display: inline-flex; align-items: center; }',
      'body[data-ds-dark-theme] .dsh-pe-root { --pe-accent: #e8c56a; }',
      '.dsh-pe-btn { position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 0; height: 26px; min-width: 26px; padding: 0 4px; border: 1px solid transparent; border-radius: 999px; background: transparent; color: inherit; font: inherit; font-size: 12px; line-height: 1; cursor: pointer; opacity: .78; overflow: hidden; transition: background-color .16s ease, border-color .16s ease, opacity .16s ease, transform .12s ease; -webkit-tap-highlight-color: transparent; }',
      '.dsh-pe-btn:hover { opacity: 1; background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, .14)); }',
      '.dsh-pe-btn:active { transform: scale(.86); background: var(--dsw-alias-interactive-bg-active, rgba(127, 127, 127, .22)); transition-duration: .06s; }',
      '.dsh-pe-btn:focus-visible { opacity: 1; outline: 2px solid var(--dsw-alias-brand-primary, currentColor); outline-offset: 1px; }',
      '.dsh-pe-btn[data-state="busy"], .dsh-pe-btn[data-state="success"], .dsh-pe-btn[data-state="revert"] { opacity: 1; padding: 0 9px 0 6px; }',
      '.dsh-pe-btn[data-state="busy"] { background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, .14)); border-color: color-mix(in srgb, var(--pe-accent) 42%, transparent); }',
      '.dsh-pe-btn[data-state="busy"]:hover { background: color-mix(in srgb, var(--pe-accent) 14%, transparent); }',
      '.dsh-pe-btn[data-state="success"] { background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 12%, transparent); border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 55%, transparent); cursor: default; }',
      '.dsh-pe-btn[data-state="revert"] { background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, .14)); border-color: var(--dsw-alias-border-l2, rgba(127, 127, 127, .3)); }',
      '.dsh-pe-btn[data-state="revert"]:hover { background: var(--dsw-alias-interactive-bg-active, rgba(127, 127, 127, .22)); }',
      '.dsh-pe-glyph { position: relative; z-index: 1; display: inline-flex; align-items: center; justify-content: center; width: 15px; height: 15px; flex: none; }',
      '.dsh-pe-label { position: relative; z-index: 1; max-width: 0; margin-left: 0; opacity: 0; overflow: hidden; white-space: nowrap; font-weight: 500; letter-spacing: .01em; transition: max-width .2s ease, margin-left .2s ease, opacity .15s ease; }',
      '.dsh-pe-btn[data-state="busy"] .dsh-pe-label, .dsh-pe-btn[data-state="success"] .dsh-pe-label, .dsh-pe-btn[data-state="revert"] .dsh-pe-label { max-width: 96px; margin-left: 6px; opacity: 1; }',
      '.dsh-pe-shimmer { position: absolute; z-index: 0; top: 0; bottom: 0; left: 0; width: 45%; pointer-events: none; opacity: 0; background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--pe-accent) 30%, transparent), transparent); }',
      '.dsh-pe-btn[data-state="busy"] .dsh-pe-shimmer { opacity: 1; animation: dsh-pe-shimmer 1.25s ease-in-out infinite; }',
      '.dsh-pe-spin { animation: dsh-pe-spin .9s linear infinite; }',
      '.dsh-pe-breathe { display: inline-flex; animation: dsh-pe-breathe 1.2s ease-in-out infinite; }',
      '.dsh-pe-pop { animation: dsh-pe-pop .42s cubic-bezier(.2, 1.5, .4, 1); transform-origin: center; }',
      '.dsh-pe-fx { position: absolute; inset: 0; z-index: 1; pointer-events: none; }',
      '.dsh-pe-ripple { position: absolute; inset: 0; border-radius: 999px; border: 1.5px solid var(--pe-accent); animation: dsh-pe-ripple .42s ease-out forwards; }',
      '.dsh-pe-spark { position: absolute; left: 50%; top: 50%; width: 5px; height: 5px; background: var(--pe-accent); clip-path: polygon(50% 0, 62% 38%, 100% 50%, 62% 62%, 50% 100%, 38% 62%, 0 50%, 38% 38%); opacity: 0; animation: dsh-pe-spark .46s ease-out forwards; }',
      '.dsh-pe-pulse { position: absolute; inset: 0; border-radius: 999px; border: 1.5px solid var(--dsw-alias-state-success-primary, #22c55e); animation: dsh-pe-pulse .7s ease-out forwards; }',
      '.dsh-pe-notice { position: absolute; right: 0; bottom: calc(100% + 8px); z-index: 30; width: max-content; max-width: 260px; padding: 5px 10px; border-radius: 8px; background: var(--dsw-alias-tooltip-bg, var(--dsw-alias-toast-bg, #2c2c2e)); color: #fff; font-size: 12px; line-height: 1.4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; box-shadow: 0 6px 18px rgba(0, 0, 0, .18); pointer-events: none; animation: dsh-pe-notice-in .18s ease-out; }',
      '.dsh-pe-notice[data-tone="error"] { border-left: 3px solid var(--dsw-alias-state-error-primary, #ec1313); }',
      '.dsh-pe-notice[data-tone="error"] { white-space: normal; overflow-wrap: anywhere; text-overflow: clip; width: max-content; max-width: 300px; }',
      '.dsh-pe-notice[data-tone="success"] { border-left: 3px solid var(--dsw-alias-state-success-primary, #22c55e); }',
      '.dsh-pe-sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }',
      '@media (prefers-reduced-motion: reduce) { .dsh-pe-btn, .dsh-pe-label { transition: none; } .dsh-pe-btn:active { transform: none; } .dsh-pe-spin, .dsh-pe-breathe, .dsh-pe-pop, .dsh-pe-ripple, .dsh-pe-spark, .dsh-pe-pulse, .dsh-pe-shimmer, .dsh-pe-notice { animation: none !important; } .dsh-pe-shimmer { display: none; } .dsh-pe-ripple, .dsh-pe-spark, .dsh-pe-pulse { opacity: 0; } }',
    ].join('\n')

    function SparkIcon() {
      return h('svg', { viewBox: '0 0 16 16', width: 15, height: 15, fill: 'none', stroke: 'currentColor', strokeWidth: 1.25, strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M8 1.5C8.6 5.4 10.6 7.4 14.5 8 10.6 8.6 8.6 10.6 8 14.5 7.4 10.6 5.4 8.6 1.5 8 5.4 7.4 7.4 5.4 8 1.5Z' })
      )
    }
    function RevertIcon() {
      return h('svg', { viewBox: '0 0 16 16', width: 15, height: 15, fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M3 8h7a3 3 0 0 1 0 6H7' }),
        h('path', { d: 'M5.5 5.5 3 8l2.5 2.5' })
      )
    }
    function CheckIcon() {
      return h('svg', { viewBox: '0 0 16 16', width: 16, height: 16, className: 'dsh-pe-pop', 'aria-hidden': true },
        h('circle', { cx: 8, cy: 8, r: 7, fill: 'var(--dsw-alias-state-success-primary, #22c55e)' }),
        h('path', { d: 'M4.9 8.2 7.1 10.4 11.2 5.9', fill: 'none', stroke: '#fff', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' })
      )
    }
    function SpinnerIcon() {
      return h('span', { className: 'dsh-pe-glyph' },
        h('svg', { viewBox: '0 0 16 16', width: 19, height: 19, fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', 'aria-hidden': true, className: 'dsh-pe-spin', style: { position: 'absolute', left: -2, top: -2 } },
          h('circle', { cx: 8, cy: 8, r: 6.2, strokeOpacity: .22 }),
          h('path', { d: 'M8 1.8a6.2 6.2 0 0 1 6.2 6.2' })
        ),
        h('span', { className: 'dsh-pe-breathe' }, h(SparkIcon))
      )
    }

    function EnhanceButton(props) {
      const t = DICT[lang()]
      const [busy, setBusy] = useState(false)
      const [notice, setNotice] = useState(null)     // { text, tone } 浮层提示
      const [backup, setBackup] = useState(null)     // original text
      const [result, setResult] = useState(null)     // enhanced text we wrote
      const [justEnhanced, setJustEnhanced] = useState(false) // 成功勾选短暂展示
      const [pressed, setPressed] = useState(0)      // 递增 key，重放按压涟漪
      const [domDraft, setDomDraft] = useState('')   // fallback composer text (0.3.x)
      const storeDraft = typeof props?.useInput === 'function' ? props.useInput(selectDraft) : undefined
      const hasStore = storeDraft !== undefined
      const draft = hasStore ? storeDraft : domDraft
      const abortRef = useRef(null)
      const draftRef = useRef('')
      const noticeId = useRef(0)
      draftRef.current = draft
      const readCurrent = useCallback(() => (
        hasStore ? draftRef.current : readComposer()
      ), [hasStore])
      // 每次提示都带递增 id：相同文案连续出现时也能重播动画与读屏播报
      const notify = useCallback((text, tone = 'info') => setNotice({ text, tone, id: ++noticeId.current }), [])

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
      // 成功勾选短暂展示后切到「恢复原文」胶囊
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
        if (showSuccess) return // 成功徽标只做完成反馈，1.5s 后才变成可点击的「恢复原文」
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
        try {
          const res = await fetch(API, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ text: before }),
            signal: controller.signal,
          })
          const data = await res.json().catch(() => ({}))
          if (controller.signal.aborted) return // 取消窗口竞态：已解析的响应不再写回
          if (!res.ok) throw new Error(data.error || data.code || ('HTTP ' + res.status))
          if (!data.success || !data.text) throw new Error(data.error || 'enhance failed')
          // content-drift guard: if user typed during the call, discard result.
          if (readCurrent() !== before) { notify(t.draftChanged, 'info'); return }
          try {
            if (!writeDraft(props, data.text)) throw new Error('write failed')
            setDomDraft(data.text); draftRef.current = data.text
            setBackup(before); setResult(data.text); setJustEnhanced(true)
          } catch {
            copyText(data.text); notify(t.failCopy, 'error')
          }
        } catch (error) {
          if (error && error.name === 'AbortError') { notify(t.cancelled, 'info'); return }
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
      const labelText = busy ? t.busyShort : showSuccess ? t.enhancedShort : canRevert ? t.revert : ''
      const glyph = busy ? h(SpinnerIcon) : showSuccess ? h(CheckIcon) : canRevert ? h(RevertIcon) : h(SparkIcon)
      const sparks = [[14, -11, 0], [-14, -8, 30], [11, 12, 20], [-10, 11, 45]]

      return h('span', { className: 'dsh-pe-root' },
        h('style', null, CSS),
        h('button', {
          type: 'button', className: 'dsh-pe-btn', 'aria-label': label, 'aria-busy': busy, title, 'data-state': state,
          onPointerDown, onClick,
        },
          h('span', { className: 'dsh-pe-glyph' }, glyph),
          h('span', { className: 'dsh-pe-label' }, labelText),
          h('span', { className: 'dsh-pe-shimmer', 'aria-hidden': true })
        ),
        pressed > 0 ? h('span', { key: pressed, className: 'dsh-pe-fx', 'aria-hidden': true },
          h('span', { className: 'dsh-pe-ripple' }),
          sparks.map(([dx, dy, delay], i) => h('i', { key: i, className: 'dsh-pe-spark', style: { '--pe-dx': dx + 'px', '--pe-dy': dy + 'px', animationDelay: delay + 'ms' } }))
        ) : null,
        showSuccess ? h('span', { className: 'dsh-pe-fx', 'aria-hidden': true }, h('span', { className: 'dsh-pe-pulse' })) : null,
        h('span', { className: 'dsh-pe-sr', role: 'status', 'aria-live': 'polite' }, notice ? notice.text : busy ? t.busy : showSuccess ? t.enhanced : canRevert ? t.revert : ''),
        notice ? h('span', { key: notice.id, className: 'dsh-pe-notice', 'data-tone': notice.tone, 'aria-hidden': true }, notice.text) : null
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject(SLOT, () => ctx.slots.register({ name: SLOT, id: 'prompt-enhancer', order: 20 }, EnhanceButton))
      },
    }
  },
})
