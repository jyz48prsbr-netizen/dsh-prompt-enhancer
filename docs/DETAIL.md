# 增强提示词按钮（prompt-enhancer）

在输入框**模型选择器左侧**增加「✦ 增强提示词」按钮。点击把当前草稿改写为更清晰具体的提示词并写回；支持一键恢复原文、取消、内容漂移保护。

## 提示词（原版，逐字未改）

系统提示词 `Ur`（2986 字符）与用户模板 `Wr`（3010 字符）**逐字取自** WorkBuddy 5.11.3 的 `server.js`，含原始缩进、引号与全部中英文示例，一字未动。处理规则同样原样保留：`{input}` 替换、`stripWrappingQuotes` 去首尾引号、空结果判定。

## 其余部分（整合优化，对齐 WorkBuddy 行为）

参考两个成熟的 DSH 开源实现整合：

- [sun04222/dsh-prompt-enhance](https://github.com/sun04222/dsh-prompt-enhance)（MIT）
- [2861292267/dsh-prompt-forge](https://github.com/2861292267/dsh-prompt-forge)（MIT）

整合内容：

- **Host 架构**：`inject=[]` + 惰性取服务，避免服务未就绪导致插件永久挂起；通过 `webServer.register` 挂载同源路由，并有延迟挂载兜底
- **按钮位置**：`conversation.input.right`（渲染在模型选择器之前），对应 WorkBuddy 输入框布局
- **交互状态机**：空闲 → 增强中（可点取消）→ 已增强（显示「恢复原文」）→ 错误（可重试）
- **内容漂移保护**：增强期间若你继续输入，结果自动丢弃，绝不覆盖新内容
- **恢复原文**：仅在草稿仍是增强结果时可用；手动改动后自动失效
- **写入兜底**：写入失败时把结果复制到剪贴板
- **模型与思考等级**：在「设置 → 插件 → 增强提示词按钮 → 设置」中选择「沿用当前窗口模型」或「指定模型」。沿用当前模型时隐藏全部下拉，仅说明自动跟随规则；指定模型时通过下拉依次选择 Provider、模型与思考等级。Provider 与模型列表来自 `llm.listProviders()` / `llm.listModels()`，思考等级来自 `llm.resolveModelInfo()`，空值表示不覆盖模型默认档位。选项由插件同源接口按需读取，旧配置中不在当前列表内的 `provider` / `model` 以及后续可能失效的思考等级仍会保留展示，不会因目录变化被静默清空。设置通过插件自带的 `plugins.bundle.config` 面板提交，保存后立即生效
- **同源门禁**：`connection.admit()` 在声明了 `connection.authentication` 的子作用域内执行，避免 DSH 0.4 上出现 `cannot get property "connection:authentication" without inject`

## 交互反馈（1.0.9）

交互演示（录制自 [演示页](demo/index.html)，可在线体验：<https://garnerye.github.io/dsh-prompt-enhancer/demo/>）：

![交互演示](design/interactive-demo.gif)

改动前后对比：

![改动前后对比](design/before-after.webp)

- **仅图标**：不显示文案、不加胶囊边界；各状态均为 26×26 图标按钮，宽度恒定不抖动；状态靠图标形态 + 动效 + `aria-label` / `title` 传达
- **悬停（idle）**：圆形底色 + 星芒呼吸（1.4s）+ 环绕发光粒子（2.4s 匀速）+ 3 颗星尘交错闪烁（1.8s）+ 流光扫过（1.25s）；未悬停时全部暂停，悬停淡入 180ms
- **按压**：缩放到 0.86，出现涟漪环 + 4 颗四角星点（`pointerdown` 即触发，键盘激活同样触发）
- **增强中**：24px 图标——暗轨 + 三段渐亮彗星尾迹 + 发光光点（0.9s 匀速旋转）+ 星芒呼吸（1.2s）+ 4 颗星尘粒子（1.8s 交错）+ 流光（1.25s）；点击可取消
- **成功**：绿色勾选 + 外扩脉冲环（420ms 回弹 / 700ms 脉冲）；展示的 1.5 秒内不响应点击（避免误触），随后切为撤回箭头
- **恢复原文**：居中的撤回箭头（undo：左向箭头 + U 形回弯），不使用易被误读为刷新的环形箭头
- **提示**：按钮上方浮层 chip，左边缘与按钮左边缘对齐、随文案向右展开；成功/错误带色条，2.4 秒自动消失（错误 4.2 秒、长错误换行）；相同提示连点可重播；常驻 `role=status` 区域播报
- **主题与可访问性**：`--dsw-alias-*` 宿主 token（缺失时回退内置色），亮/暗主题自适应；`:focus-visible` 使用宿主品牌色；`prefers-reduced-motion: reduce` 下关闭全部动效并跳过流式，一次性写入完整结果

## 流式写入（1.0.9）

- **Host**：`POST /api/prompt-enhancer/v2` 请求体带 `stream: true` 时以 SSE（`text/event-stream`）返回。模型每吐出文本增量，服务端用 `previewText()` 做增量清理（外层代码围栏 / 包裹引号 / 标签前缀），推送 `{type:'text', text}`（累计可显示文本），结束时按 `finalize()` 定稿并推送 `{type:'done', text, route}`。不带 `stream` 的请求仍返回原一次性 JSON；设置页使用的同源选项接口为 `POST /api/prompt-enhancer/v2/options`
- **路由回显**：成功与失败响应都会带上 `route: { provider, model }`，实际传入了思考等级时再加 `reasoningEffort`，值与传给 `llm.stream()` 的完全一致，可直接确认增强请求打到了哪个 provider / 模型 / 思考等级（`mode=current` 不传思考等级，回显中也不含该字段）
- **Client**：读取 SSE 帧并逐帧平滑显示——每帧按剩余量的 20% 追赶（至少 1 字），把网络分块的跳跃摊平成连续浮现；写完最后一个字才进入成功态
- **中途取消**：保留已写入的部分结果，按钮切为撤回箭头，可一键还原原文
- **中途手动编辑**：立即停止写入并保留当前内容，提示「草稿已改动，已停止写入」
- **写入失败**：若已有部分结果写入，自动还原为原文并提示失败

## 说明

- 每次点击消耗一次模型请求额度。
- 原版提示词面向通用任务；个别通用模型可能在结果里带出额外文字，已加防御性清理（去外层代码块/标签行），不改动提示词本身。
- 第三方来源均为 MIT，保留署名与许可说明。
