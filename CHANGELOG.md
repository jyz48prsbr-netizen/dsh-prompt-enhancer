# 更新记录 / Changelog

本文件记录 `dsh-prompt-enhancer-workbuddy` 的版本变更。

## 1.0.14 (2026-12-30)

**新增**

- 增强接口响应回显实际路由 `route`（实际传给 `llm.stream` 的 `provider`、`model`，以及非空时传入的 `reasoningEffort`）：一次性 JSON 的成功与失败响应、SSE 的 `done` 与 `error` 事件都会携带，便于确认增强请求实际走了哪个模型（`mode=current` 时不传思考等级，回显中也不含它）。选项接口保持不变。

## 1.0.13 (2026-12-30)

**修复**

- 修复真实页面中增强提示词仍报 `connection:authentication without inject` 的问题：将路由注册、`connection.admit()` 调用与认证依赖声明收进同一个 Cordis 子作用域，使其随插件一起激活和卸载，不再在可变闭包中保留失效上下文。
- 增强接口迁移至 `POST /api/prompt-enhancer/v2`（选项接口为 `POST /api/prompt-enhancer/v2/options`），避开旧版热重载遗留的同路径路由；路由注册改为由 `effect` 管理生命周期，避免后续重载继续堆积失效处理器。

**界面**

- 沿用当前窗口模型时隐藏 Provider、模型与思考等级下拉，改为显示简洁的“自动跟随当前窗口”说明。
- 重做设置页视觉层级：统一卡片圆角、描边与表面色，补齐选中、悬停、焦点和禁用状态；窄屏下自动改为单列布局。
- 修复保存按钮文字不可见：改用宿主主按钮背景、前景与悬停 token，并在保存中保留可读对比度和进度指示。
- 优化表单反馈：保存按钮不再因未修改或校验未通过而预先禁用；点击后校验并聚焦缺失项，无改动时提示“当前没有未保存的更改”，保存结果在页脚持续播报。

## 1.0.12 (2026-12-30)

**改进**

- 插件设置中的 Provider 与模型 ID 改为下拉选择：Provider 来自 `llm.listProviders()`，模型来自所选 Provider 的 `llm.listModels()`；旧配置值不在当前目录时仍保留展示，不会被静默清空。
- 新增“思考等级”下拉，选项来自所选模型的 `llm.resolveModelInfo()`；选择“模型默认”时不向 `llm.stream()` 传入 `reasoningEffort`，普通响应与 SSE 两条路径均使用显式选中的档位。
- 三个下拉按 Provider → 模型 → 思考等级联动加载，提供加载、空列表、失败重试与失效档位提示；加载失败或请求竞态不会覆盖已有配置。
- 保持原有 `mode` / `provider` / `model` 配置及 `current` 模式行为不变；新增的 `reasoningEffort` 缺省为空字符串，旧配置无需迁移。

## 1.0.11 (2026-12-29)

**修复**

- 修复插件页不显示模型配置项的问题：DSH 0.4 的插件设置面板由插件自行贡献，现已在客户端注册 `plugins.bundle.config` 槽位（key 为包名 `dsh-prompt-enhancer-workbuddy`），并渲染「增强模型」设置表单。
- Host 配置字段改为 `volatile` 可热更新字段，保存后立即生效，无需重启插件。

**新增**

- 插件设置支持两种模式：沿用当前窗口模型，或指定 `provider` / `model`；表单会校验指定模型的必填项并显示保存结果。
- 指定模型模式下只使用完整的固定路由，不再与当前窗口模型混用；配置不完整时提示未选择模型。

## 1.0.10 (2026-12-29)

**修复**

- 修复 DSH 0.4.0-rc.1 下的 `增强失败: request rejected (admission error: cannot get property "connection:authentication" without inject)`：同源门禁现在整体在注入 `connection` 与 `connection.authentication` 的子作用域中执行，不再把连接对象带回外层插件 context 调用 `admit()`；传给 `admit()` 的请求也改为 Host 使用的规范化事实对象。

**新增**

- 增加插件配置界面（设置 → 插件 → 增强提示词按钮）：可切换「沿用当前窗口模型」或「指定模型」，后者可填写 `provider` 与 `model`。配置即时生效，不重启插件。
- 包作者信息改为 `Garnerye`。

## 1.0.9 (2026-12-29)

**增强**

- 输入框按钮交互反馈重做（对照设计稿核对，见 `docs/design/before-after.webp`）：
  - 按钮只保留图标、去掉文案与胶囊边界，四态均为 26×26（宽度恒定，切换不抖动）；状态靠图标形态、动效、颜色与 `aria-label` / `title` 传达
  - 悬停：圆形底色 + 星芒呼吸 + 环绕发光粒子 + 星尘闪烁 + 流光（未悬停时动画暂停，淡入 180ms）
  - 按压：缩放 0.86 + 涟漪环 + 4 颗四角星点（pointerdown 即触发，键盘激活同样触发）
  - 增强中：暗轨 + 三段渐亮彗星尾迹 + 发光光点 + 星芒呼吸 + 星尘粒子 + 流光，点击可取消
  - 成功：绿色勾选 + 外扩脉冲；展示的 1.5 秒内不响应点击（防误触），随后切为居中的撤回箭头（undo，替代易被误读为刷新的环形箭头）
  - 提示：按钮上方浮层 chip，左边缘固定随文案向右展开；成功/错误带色条，2.4 秒自动消失（错误 4.2 秒、长错误换行）；相同提示可重播；常驻 `role=status` 区域播报
  - 主题与可访问性：`--dsw-alias-*` 宿主 token（缺失回退内置色），亮/暗自适应；focus 环改用宿主品牌色；`prefers-reduced-motion` 关闭全部动效并跳过流式
- 增强结果改为**流式写入输入框**：Host 在请求体带 `stream: true` 时以 SSE 推送累计可显示文本（`previewText` 增量清理外层围栏 / 包裹引号 / 标签前缀，结束再按 `finalize` 定稿），Client 读取 SSE 并逐帧平滑显示（每帧追赶剩余量的 20%，至少 1 字），写完最后一个字才进入成功态；中途取消保留已写入部分并可撤回原文；中途手动编辑立即停写并保留当前内容；写入失败时还原原文。不带 `stream` 的请求仍返回原 JSON。
- 取消竞态：响应已返回但用户已点取消时不再写入草稿；取消增强时新增「已取消」提示。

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
