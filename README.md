# dsh-ctxirang-token-hub · 星辰TokenHub

将天翼云 **Token Plan 个人版 / 企业版** 接入为 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai) 的可选模型。在插件自己的设置页（设置 → **星辰TokenHub**）为每个套餐填入 **APP Key** 并控制是否**启用**，无需任何其他配置。

## 安装

操作步骤：

**1. 一句话安装插件** —— 在任意 DSH 会话里对 AI 说（助手会调用插件管理器 `install_bundle`，target 传 `github:atorber/dsh-ctxirang-token-hub`），安装完成后**重启 DSH** 生效：

```text
从 https://github.com/atorber/dsh-ctxirang-token-hub 安装这个插件
```

**2. 进入 设置 → 星辰TokenHub 配置 APP Key** —— 点击「获取 APP Key ↗」前往 [星辰 MaaS Coding Plan](https://ctxirang.ctyun.cn/maas/codingPlan) 开通并获取 APP Key，填入对应套餐（个人版 / 企业版；密文只写不回显）。

**3. 启用** —— 勾选「启用」→ 保存（未填 APP Key 时无法启用）；可选点击「测试连通性」确认网关可达，然后到 **设置 → 模型** 选择 `ctxirang-personal/*` 或 `ctxirang-enterprise/*` 下的模型即可使用。

也可以从本地目录安装：`plugin_manager` 的 `install_bundle`，target 传本仓库克隆后的目录路径。

若以 **pnpm link 方式** 安装（DSH 插件管理器对本地目录即采用 link），依赖不会被复制，需要自备 `@deepseek-ai/schemastery`：

```bash
mkdir -p node_modules/@deepseek-ai
ln -sfn "$DSH_HOME/profiles/<profile>/node_modules/@deepseek-ai/schemastery" \
  node_modules/@deepseek-ai/schemastery
```

其余运行时依赖（`@earendil-works/pi-ai`、`@deepseek-ai/dsh-llm`、`@deepseek-ai/dsh-llm-pi-ai` 等）由宿主在进程内解析，无需安装。

## 功能

- 独立设置页（设置 → 星辰TokenHub）：每个套餐一个区块，只有 **APP Key**（密文、只写不回显）和 **启用开关** 两项配置
- 没有填写 APP Key 时无法启用（前端锁定 + 后端双重校验）
- 未启用时支持**清除 / 覆盖更新** APP Key；已启用时支持**更新** APP Key（清除需先停用）
- 每个套餐内置「**测试连通性**」：用已保存的 APP Key 向网关发一次真实请求（`ctyun-smart-router`，`max_tokens: 8`），回显 HTTP 状态与真实延迟；密钥绝不回显、不入日志
- 诊断接口 `GET /plugins/dsh-ctxirang-token-hub/__state`：依赖加载、路由注册、套餐状态一目了然
- 停用套餐后模型即时从模型列表撤下，无需重启

## 接入方式

两个套餐共用同一个网关：

| 协议 | 地址 |
| --- | --- |
| OpenAI 兼容 | `https://ai.ctaigw.cn/coding/v1/chat/completions` |
| Anthropic 兼容 | `https://ai.ctaigw.cn/coding/v1/messages` |

DSH 经 OpenAI 兼容协议调用（openai-completions），模型 baseUrl 为 `https://ai.ctaigw.cn/coding/v1`。APP Key 在两种协议下通用（`Authorization: Bearer <APP Key>`）。

## 支持的模型

| 模型 | 说明 |
| --- | --- |
| `deepseek-v4.1-flash-1017` | DeepSeek V4.1 Flash (1017) |
| `minimax-m3` | MiniMax M3 |
| `kimi-k2.6` | Kimi K2.6 |
| `glm-5.1` | GLM 5.1 |
| `glm-5.2` | GLM 5.2 |
| `deepseek-v4-flash-0731-new` | DeepSeek V4 Flash (0731) |
| `deepseek-v4-pro-0813` | DeepSeek V4 Pro (0813) |
| `glm-5.3` | GLM 5.3 |
| `ctyun-smart-router` | 天翼云智能路由 |

个人版与企业版各暴露一份上述模型，模型 id 前缀分别为 `ctxirang-personal/*` 与 `ctxirang-enterprise/*`。

## 实现

- 宿主端通过 `ctx.llm.registerAdapter` + `registerConfigurableProviders` + `registerModelDiscovery` 注册自有模型路由（基于 `PiAiAdapter`），不侵入 `llm-pi-ai` 的配置
- 配置面为插件自身 settings 命名空间（volatile 字段），写回走 `settings.mutate` 路径级编辑，页面拿到的始终是脱敏视图
- 客户端通过 `settings.section` / `settings.section.icon` 插槽注册设置页卡片与图标

## License

MIT
