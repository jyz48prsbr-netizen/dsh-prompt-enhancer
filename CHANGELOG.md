# 更新记录 / Changelog

本文件记录 `dsh-prompt-enhancer-workbuddy` 的版本变更。

## 1.0.9 (2027-01-02)

**修复**

- 修正 `index.js` 中注入名拼写：`connection:authentication`（冒号）改为 DSH 正确的 `connection.authentication`（点号），消除 `cannot get property "connection:authentication" without inject` 准入告警，并恢复 1.0.8 的同源准入捕获逻辑。

## 1.0.8 (2026-12-28)

**修复**

- 修复 DSH 0.4.0 下同源准入误拒：改为在注入 `connection` 与 `connection.authentication` 的子作用域捕获 Host connection，再调用 `connection.admit()`，解决点击「增强提示词」报 `增强失败: request rejected` 的问题；旧版 DSH 的 `requestRejection` 回退保留。
- 拒绝响应现在回传真实状态码与原因（如 `request rejected (401)`），便于排查；正常请求不受影响。


## 1.0.7 (2026-12-28)

**变更**

- 将 `engines.dsh` 与 `dsh.compatibility.dsh` 下界对齐到当前 DSH 运行版本：`>=0.4.0-rc.1 <0.5.0-0`（`>=0.4.0-rc.1 <0.5.0-0`），明确支持 0.4.0-rc.1 及后续 0.4.x。
- 经 DSH 0.4.0-alpha.1~3 升级指引与 `evaluatePluginCompatibility` 核对，无破坏性 API 命中；功能代码无变更。


## 1.0.6 (2026-12-26)

**修复**

- 适配 DSH 0.4.0：input slot 重新提供 `useInput` / `inputActions`，客户端优先通过 `useInput(s => s.draft)` 读取草稿、`inputActions.setDraft()` 写回，解决升级 0.4.0 后按钮点击无反应或增强结果不回填的问题；0.3.x 保留 DOM 读取与写入回退。
- 后端 HTTP 路由的同源信任检查改为优先使用 `connection.admit()`（DSH 0.4.0 已移除 `connection.requestRejection`），保留旧版检查回退。
- 保留原有的取消、恢复原文、内容漂移保护与剪贴板兜底逻辑。


## 1.0.5 (2026-12-24)

**变更**

- 放宽 DSH 版本声明 `engines.dsh` 与 `dsh.compatibility.dsh` 上界至 `<0.5.0-0`（`>=0.2.0-rc.1 <0.5.0-0`），支持 DSH 0.4.x 预发布线及 `0.4.0-alpha.1`。
- 经官方 0.4.0-alpha.1 升级指引核对，无破坏性 API 命中；在隔离 profile 真机加载与 Web 页面渲染通过。
- 功能代码无变更；仅升级兼容性声明与版本号。


## 1.0.4 (2026-12-14)

**修复**

- 适配 DSH 0.3.0：新版 input slot 不再透传 `useInput` / `inputActions`，导致按钮点击后无法读取或写回草稿（表现为"点了没反应"）。
- 改为从真实输入框 DOM 读取草稿（`findComposer`：activeElement / `[data-composer-input]` / textarea / contenteditable），并用原生 value setter + `input` 事件写回，兼容 textarea 与 Lexical contenteditable。
- 用 400ms 轮询跟踪草稿变化，保留原有的"恢复原文"、取消、内容漂移保护与剪贴板兜底逻辑。

## 1.0.3 (2026-12-13)

**变更**

- 新增 DSH 版本声明 `engines.dsh` 与 `dsh.compatibility.dsh`：`>=0.2.0-rc.1 <0.4.0-0`，支持 DSH 0.3.x。
- 功能代码无变更；仅补齐兼容性声明以便版本管理。

## 1.0.2 (2026-12-06)

首个发布到 npm registry 的版本。

**包名变更**

原 npm 包名 `dsh-prompt-enhancer` 已被他人占用（`mcjf28`，2026-10-18 发布），且功能确实重叠。因此改用 `dsh-prompt-enhancer-workbuddy`，把本插件的真实差异点写进名字——提示词原文逐字取自 WorkBuddy 5.11.3 的 `server.js`。

**未受影响的部分**

- GitHub 仓库仍为 `dsh-prompt-enhancer`，URL 不变
- 插件内部标识 `export const name = 'prompt-enhancer'` 不变
- HTTP 路由 `/api/prompt-enhancer` 不变（前后端一致）
- UI 槽位 id `prompt-enhancer` 不变

**其他变更**

- 补齐包元数据：`author`、`homepage`、`bugs`、`publishConfig`
- `README.md` 与 `CHANGELOG.md` 纳入发布文件白名单

功能代码与 1.0.1 一致。

## 1.0.1

- 版本升级。

## 1.0.0

首个版本。

- 在输入框模型选择器左侧增加「✦ 增强提示词」按钮
- 支持一键恢复原文、取消、内容漂移保护
- 提示词原文逐字取自 WorkBuddy 5.11.3
