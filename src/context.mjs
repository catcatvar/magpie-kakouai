// 卡扣AI（kakouai）· Magpie 供应商插件 —— 常量与模型规格表
//
// 站点：https://api.kakouai.com
//   · 账号 / 密钥 / 用量：/api/v1/*（登录后拿 JWT）
//   · 模型调用：/v1/*（OpenAI Chat/Responses、Anthropic Messages）与 /v1beta/*（Gemini）
//
// 本文件不联网。模型规格（上下文、输出上限、是否收图、官方基准价）是 2026-12-21
// 对照各模型厂商公开文档整理的静态数据；站点没有提供这些字段的接口。
// 官方价格 × 分组 rate_multiplier = 实际每百万 token 美元价（实测 today_actual_cost
// ≈ today_cost × 0.2，与分组 43 的 rate_multiplier=0.2 一致）。

export const PROVIDER = "kakouai"
export const PROVIDER_NAME = "卡扣AI KAKOUAI"

/** 控制台域名（API Key 页面、图标等用；插件不向它发请求） */
export const SITE = "https://api.kakouai.com"

/**
 * API 入口。
 * 站点自己的公开设置 /api/v1/settings/public 里，api_base_url 就是 https://api.ccmax.lol，
 * 与 api.kakouai.com 同一套后端（/api/v1、/v1、/v1beta 都已实测）。
 * 之所以默认不用 api.kakouai.com：AI 服务器（192.168.2.12）的系统 DNS 把它污染成了
 * 31.13.87.9（连不通），而 api.ccmax.lol 正常解析到 23.106.156.157 等。可用环境变量
 * MAGPIE_KAKOUAI_HOST 覆盖（只改主机名，不带路径）。
 */
export const API_HOST = (() => {
  const override =
    typeof process !== "undefined" && process.env && typeof process.env.MAGPIE_KAKOUAI_HOST === "string"
      ? process.env.MAGPIE_KAKOUAI_HOST.trim().replace(/\/+$/, "")
      : ""
  return override || "https://api.ccmax.lol"
})()

export const API_BASE = `${API_HOST}/api/v1`
export const V1_BASE = `${API_HOST}/v1`
export const GEMINI_BASE = `${API_HOST}/v1beta`
/** 供应商卡片上“打开网站”的入口：走邀请注册链接 */
export const WEBSITE = "https://api.kakouai.com/register?aff=BUQRCKRMFY7H"
export const KEYS_URL = `${SITE}/keys`
export const ICON = `${API_HOST}/api/v1/settings/images/site_logo`

export const USER_AGENT = "magpie-kakouai/0.2.0"
export const MAX_CONCURRENCY = 20
export const REFRESH_LEAD_MS = 10 * 60 * 1000

/** 插件为每个 (账号, 分组) 创建 / 复用的 API Key 名字 */
export const PLUGIN_KEY_NAME = "magpie"

/** 账号密码登录后，站点签发的 access_token 有效期通常为 24h（响应 expires_in） */
export const DEFAULT_TOKEN_TTL_MS = 24 * 3600 * 1000

export const NPM = {
  openai: "@ai-sdk/openai-compatible", // Chat Completions
  openaiResponses: "@ai-sdk/openai", // Responses API（GPT 系列，站点推荐）
  anthropic: "@ai-sdk/anthropic", // Anthropic Messages
  gemini: "@ai-sdk/google", // Gemini native
}

/**
 * 每个模型的规格。
 *   context / output：token 上限
 *   image：站点帮助中心写「GLM 只选文本，其余可勾图片」，故 GLM 系列按站点说法设为 false，
 *          其余多模态模型设为 true
 *   price：官方基准价，美元 / token（未乘分组倍率）。0 表示站点没有公开该模型的基准价。
 * 键是 /v1/models 实际返回的 id（Claude 5.x 用连字符，例如 claude-sonnet-5-5）。
 */
export const MODEL_SPECS = {
  "deepseek-v4.1-flash": {"context":1000000,"output":393216,"image":true,"price":{"input":2e-06,"output":8e-06,"cacheRead":4e-08,"cacheWrite":0}},
  "glm-5.3-flash": {"context":1048576,"output":131072,"image":false,"price":{"input":8e-07,"output":2.8e-06,"cacheRead":2.3e-07,"cacheWrite":0}},
  "glm-5.4": {"context":1048576,"output":131072,"image":false,"price":{"input":8e-06,"output":2.8e-05,"cacheRead":2e-06,"cacheWrite":0}},
  "minimax-m4": {"context":1000000,"output":262144,"image":true,"price":{"input":5e-06,"output":2e-05,"cacheRead":3e-07,"cacheWrite":0}},
  "gpt-5.6-sol": {"context":1050000,"output":128000,"image":true,"price":{"input":5e-06,"output":3e-05,"cacheRead":5e-07,"cacheWrite":6.25e-06}},
  "gpt-6-astra": {"context":1050000,"output":128000,"image":true,"price":{"input":1e-05,"output":5e-05,"cacheRead":1e-06,"cacheWrite":1.25e-05}},
  "gpt-6-sol": {"context":1050000,"output":128000,"image":true,"price":{"input":2e-06,"output":1e-05,"cacheRead":2e-07,"cacheWrite":2.5e-06}},
  "gpt-6.1-sol": {"context":1050000,"output":128000,"image":true,"price":{"input":2e-06,"output":1e-05,"cacheRead":1e-07,"cacheWrite":2.5e-06}},
  "gpt-6.1-terra": {"context":1050000,"output":128000,"image":true,"price":{"input":1e-06,"output":5e-06,"cacheRead":5e-08,"cacheWrite":1.25e-06}},
  "gpt-6.2-sol": {"context":1050000,"output":128000,"image":true,"price":{"input":2e-06,"output":1e-05,"cacheRead":1e-07,"cacheWrite":2.5e-06}},
  "gpt-6.2-astra": {"context":1050000,"output":128000,"image":true,"price":{"input":8e-06,"output":4e-05,"cacheRead":4e-07,"cacheWrite":1e-05}},
  "gpt-6.3-astra": {"context":1050000,"output":128000,"image":true,"price":{"input":8e-06,"output":4e-05,"cacheRead":4e-07,"cacheWrite":1e-05}},
  "gpt-5.6-terra": {"context":1050000,"output":128000,"image":true,"price":{"input":2e-06,"output":1.2e-05,"cacheRead":2e-07,"cacheWrite":2.5e-06}},
  "codex-auto-review": {"context":272000,"output":128000,"image":false,"price":{"input":0,"output":0,"cacheRead":0,"cacheWrite":0}},
  "gemini-4-argon": {"context":1048576,"output":65536,"image":true,"price":{"input":4e-06,"output":2e-05,"cacheRead":2e-07,"cacheWrite":0}},
  "gemini-4-carbon": {"context":1048576,"output":65536,"image":true,"price":{"input":4e-06,"output":2e-05,"cacheRead":2e-07,"cacheWrite":0}},
  "gemini-4-hydrogen": {"context":1048576,"output":65536,"image":true,"price":{"input":1.5e-06,"output":7.5e-06,"cacheRead":7.5e-08,"cacheWrite":1.5e-06}},
  "gemini-4-neon": {"context":1048576,"output":65536,"image":true,"price":{"input":3e-06,"output":1.5e-05,"cacheRead":1.5e-07,"cacheWrite":0}},
  "claude-fable-5": {"context":1000000,"output":128000,"image":true,"price":{"input":1e-05,"output":5e-05,"cacheRead":1e-06,"cacheWrite":1.25e-05}},
  "claude-fable-5-1": {"context":1000000,"output":128000,"image":true,"price":{"input":1e-05,"output":5e-05,"cacheRead":2.5e-07,"cacheWrite":1.25e-05}},
  "claude-fable-5-2": {"context":1000000,"output":128000,"image":true,"price":{"input":8e-06,"output":4e-05,"cacheRead":2e-07,"cacheWrite":1e-05}},
  "claude-opus-5": {"context":1000000,"output":128000,"image":true,"price":{"input":5e-06,"output":2.5e-05,"cacheRead":5e-07,"cacheWrite":6.25e-06}},
  "claude-opus-5-5": {"context":1000000,"output":128000,"image":true,"price":{"input":4e-06,"output":2e-05,"cacheRead":2e-07,"cacheWrite":5e-06}},
  "claude-sonnet-5": {"context":1000000,"output":128000,"image":true,"price":{"input":2e-06,"output":1e-05,"cacheRead":2e-07,"cacheWrite":2.5e-06}},
  "claude-sonnet-5-5": {"context":1000000,"output":128000,"image":true,"price":{"input":2e-06,"output":1e-05,"cacheRead":1e-07,"cacheWrite":2.5e-06}},
  "claude-opus-4-6": {"context":1000000,"output":128000,"image":true,"price":{"input":5e-06,"output":2.5e-05,"cacheRead":5e-07,"cacheWrite":6.25e-06}},
  "claude-opus-4-7": {"context":1000000,"output":128000,"image":true,"price":{"input":5e-06,"output":2.5e-05,"cacheRead":5e-07,"cacheWrite":6.25e-06}},
  "claude-opus-4-8": {"context":1000000,"output":128000,"image":true,"price":{"input":5e-06,"output":2.5e-05,"cacheRead":5e-07,"cacheWrite":6.25e-06}},
}

/**
 * 提示词里「选择分组」的兜底选项（联网读不到模型广场时用）。
 * 正常情况下 loadGroupChoices() 会从公开的 /api/v1/model-plaza 现取，分组增删自动跟上。
 */
export const FALLBACK_GROUPS = [
  { id: 43, short: "国模-标准版", platform: "openai", rate: 0.2, models: ["deepseek-v4.1-flash", "glm-5.3-flash", "glm-5.4"] },
  { id: 17, short: "GPT-标准版", platform: "openai", rate: 0.35, models: ["gpt-6.2-sol", "gpt-6.1-terra", "gpt-6.3-astra", "gpt-6.2-astra"] },
  { id: 39, short: "GPT-旗舰版", platform: "openai", rate: 0.65, models: ["gpt-6.2-sol", "gpt-6.1-terra", "gpt-6.3-astra", "gpt-6.2-astra"] },
  { id: 77, short: "Gemini-标准版", platform: "gemini", rate: 0.7, models: ["gemini-4-carbon", "gemini-4-hydrogen", "gemini-4-neon"] },
  { id: 91, short: "国模-旗舰版", platform: "openai", rate: 0.7, models: ["deepseek-v4.1-flash", "glm-5.3-flash", "glm-5.4", "minimax-m4"] },
  { id: 33, short: "Claude-标准版", platform: "anthropic", rate: 1.5, models: ["claude-sonnet-5", "claude-opus-5", "claude-fable-5-2", "claude-sonnet-5-5"] },
  { id: 32, short: "Claude-旗舰版", platform: "anthropic", rate: 2.5, models: ["claude-sonnet-5", "claude-opus-5", "claude-fable-5-2", "claude-sonnet-5-5"] },
]

// ---------------------------------------------------------------------------
// 纯函数小工具
// ---------------------------------------------------------------------------

/** Claude 的 /v1/models 用连字符（claude-sonnet-5-5），模型广场却写点号。统一到 API 的写法。 */
export function normalizeModelId(name) {
  const s = String(name ?? "").trim()
  return s.toLowerCase().startsWith("claude-") ? s.replace(/\./g, "-") : s
}

/** 分组名去掉营销后缀：「国模-标准版-比官方省 80%（…）」→「国模-标准版」 */
export function shortGroupName(name) {
  const s = String(name ?? "").trim()
  const short = s.split(/-?比官方省|[（(]/)[0].trim()
  return short || s || "卡扣AI"
}

export function platformLabel(platform) {
  if (platform === "anthropic") return "Claude"
  if (platform === "gemini") return "Gemini"
  if (platform === "openai") return "OpenAI"
  return String(platform || "未知")
}

export function isImageModel(id) {
  return /^gpt-image/i.test(String(id ?? ""))
}

/** 按模型 id 猜它属于哪个平台（只在账号 metadata 里没记录时兜底）。 */
export function inferPlatform(id) {
  const s = String(id ?? "").toLowerCase()
  if (s.startsWith("claude")) return "anthropic"
  if (s.startsWith("gemini")) return "gemini"
  return "openai"
}

/** 该平台请求发到哪个基地址（loader 的 baseURL）。 */
export function apiBaseFor(platform) {
  return platform === "gemini" ? GEMINI_BASE : V1_BASE
}

/**
 * 模型用哪个 AI SDK 包（决定请求的 API 形态）。
 *   · Claude → Anthropic Messages
 *   · Gemini → Gemini native
 *   · gpt-* / codex-* → OpenAI Responses（帮助中心推荐 GPT 走 Responses）
 *   · 其它 openai 平台（DeepSeek / GLM / MiniMax）→ OpenAI Chat Completions
 */
export function npmFor(platform, id) {
  if (platform === "anthropic") return NPM.anthropic
  if (platform === "gemini") return NPM.gemini
  const s = String(id ?? "").toLowerCase()
  if (s.startsWith("gpt-") || s.startsWith("codex-")) return NPM.openaiResponses
  return NPM.openai
}

/** 未知模型按家族给保守默认值。 */
export function specFor(id) {
  const key = String(id ?? "").trim().toLowerCase()
  const exact = MODEL_SPECS[key] || MODEL_SPECS[normalizeModelId(key).toLowerCase()]
  if (exact) return exact
  const s = key.toLowerCase()
  if (s.startsWith("gpt-") || s.startsWith("codex-")) {
    return { context: 1050000, output: 128000, image: !s.startsWith("codex-"), price: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }
  }
  if (s.startsWith("claude-")) {
    return { context: 1000000, output: 128000, image: true, price: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }
  }
  if (s.startsWith("gemini-")) {
    return { context: 1048576, output: 65536, image: true, price: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }
  }
  if (s.startsWith("glm-")) {
    return { context: 1048576, output: 131072, image: false, price: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }
  }
  if (s.startsWith("deepseek-")) {
    return { context: 1000000, output: 393216, image: true, price: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }
  }
  if (s.startsWith("minimax-")) {
    return { context: 1000000, output: 262144, image: true, price: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }
  }
  return { context: 128000, output: 32000, image: false, price: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }
}

/** 把模型广场返回的分组（含冗长营销名）规整成提示词 / 兜底用的形状。 */
export function normalizeGroup(g) {
  return {
    id: Number(g?.id),
    name: String(g?.name ?? ""),
    short: shortGroupName(g?.name),
    platform: String(g?.platform ?? "openai"),
    rate: Number.isFinite(Number(g?.rate_multiplier)) ? Number(g.rate_multiplier) : 1,
    models: (Array.isArray(g?.models) ? g.models : [])
      .map((m) => normalizeModelId(typeof m === "string" ? m : m?.name))
      .filter((x) => x && !isImageModel(x)),
  }
}
