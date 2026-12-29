# dsh-prompt-enhancer

DeepSeek Harness 插件：在输入框**模型选择器左侧**增加「✦ 增强提示词」按钮，把草稿改写为更清晰具体的提示词并写回；支持一键恢复原文、取消、内容漂移保护。

## 在线演示（1.0.9）

- 可交互演示页（无需安装；可切换亮/暗主题、减少动态效果、模拟失败，含 1.0.8 对照）：<https://garnerye.github.io/dsh-prompt-enhancer/demo/>
- 演示页源码：[docs/demo/index.html](docs/demo/index.html)——与 `client.js` 1.0.9 同一套 `dsh-pe-*` 样式与状态机，用假模型模拟「首字延迟 → 流式写入」

![交互演示](docs/design/interactive-demo.gif)

## 与 WorkBuddy 的关系

- **提示词原文**：系统提示词 `Ur`、用户模板 `Wr` 逐字取自 WorkBuddy 5.11.3 的 `server.js`（2986 / 3010 字符，原样保留，含缩进与示例）。处理规则（`{input}` 替换、去首尾引号、空结果判定）同样原样保留。
- **其余部分**：Host 架构、按钮位置、交互状态机参考两个成熟的 MIT DSH 插件整合：
  - [sun04222/dsh-prompt-enhance](https://github.com/sun04222/dsh-prompt-enhance)
  - [2861292267/dsh-prompt-forge](https://github.com/2861292267/dsh-prompt-forge)

## 功能

- 输入框模型左侧的 ✦ 图标按钮，点击改写草稿；全程仅图标、无文案、无胶囊边界，宽度恒定
- 悬停：圆形底色 + 星芒呼吸 + 环绕发光粒子 + 星尘闪烁 + 流光；按压：缩放 + 涟漪环 + 4 颗四角星点
- 增强中：暗轨 + 三段彗星尾迹 + 发光光点 + 星芒呼吸 + 星尘粒子 + 流光，再次点击取消
- 增强结果**流式写入输入框**（SSE + 逐帧平滑显示），写完才切成功：绿色勾选脉冲，1.5 秒后变为居中的撤回箭头，一键回到改写前内容
- 提示：按钮上方浮层 chip（左边缘固定），成功/错误带色条并自动消失；空草稿、取消、错误都有即时反馈
- 适配亮/暗主题 token 与 `prefers-reduced-motion`（关闭动效并跳过流式）
- 流式期间若你手动编辑，立即停止写入并保留当前内容；等待阶段改稿则丢弃结果（内容漂移保护）
- 写入失败时把结果复制到剪贴板兜底
- 在「设置 → 插件 → 增强提示词按钮 → 设置」里选择沿用当前窗口模型，或指定固定 `provider` / `model`

## 安装

```sh
dsh plugin --profile desktop add github:jyz48prsbr-netizen/dsh-prompt-enhancer
```

安装后在 设置 → 插件 里确认已启用，并可配置增强模型。

## 说明

- 每次点击消耗一次模型请求额度。
- 原版提示词面向通用任务；个别通用模型可能在结果里带出额外文字，插件做了防御性清理（去外层代码块/标签行），不改动提示词本身。
- 第三方来源均为 MIT，署名与许可见本仓库。

## License

MIT
