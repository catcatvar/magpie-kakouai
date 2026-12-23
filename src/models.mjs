// 卡扣AI · config 与 provider.models
//
// config 钩子：声明供应商 `kakouai` 与一份静态模型表（没人登录时也能显示）。
// provider.models：用该账号的 API Key 调 GET /v1/models，拿到这个 Key 所属分组
// 真正可用的模型；每个模型按平台选协议：
//   openai  → gpt-* / codex-* 用 @ai-sdk/openai（Responses），其余用 Chat Completions
//   anthropic → @ai-sdk/anthropic（Messages，基地址 /v1）
//   gemini → @ai-sdk/google（基地址 /v1beta）
//
// 模型规格（上下文、输出、模态、单价）来自 context.mjs 的 MODEL_SPECS；
// 实际价格 = 官方基准价 × 分组 rate_multiplier（与站点 today_actual_cost 对得上）。

import {
  PROVIDER,
  PROVIDER_NAME,
  V1_BASE,
  WEBSITE,
  KEYS_URL,
  NPM,
  MODEL_SPECS,
  isImageModel,
  inferPlatform,
  apiBaseFor,
  npmFor,
  specFor,
} from "./context.mjs"
import { KakouaiError, friendlyError, getV1Models } from "./kakouai.mjs"
import { deviceHeaders } from "./device.mjs"

/** 每 token 美元价 → 每百万 token 美元价（乘分组倍率） */
function perMillion(perToken, rate = 1) {
  const n = Number(perToken) || 0
  if (!(n > 0)) return 0
  return Number((n * 1e6 * rate).toPrecision(10))
}

function costOf(spec, rate) {
  const p = spec?.price ?? {}
  return {
    input: perMillion(p.input, rate),
    output: perMillion(p.output, rate),
    cache: {
      read: perMillion(p.cacheRead, rate),
      write: perMillion(p.cacheWrite, rate),
    },
  }
}

/** provider.models 钩子返回的模型：OpenCode `Model` 形状（capabilities 是对象）。 */
export function buildRuntimeModel(id, { platform, rate = 1 } = {}) {
  const spec = specFor(id)
  return {
    id,
    name: id,
    api: {
      id,
      url: apiBaseFor(platform),
      npm: npmFor(platform, id),
    },
    status: "active",
    capabilities: {
      reasoning: true,
      attachment: !!spec.image,
      toolcall: true,
      input: { text: true, image: !!spec.image, audio: false, video: false, pdf: false },
      output: { text: true, image: false, audio: false, video: false, pdf: false },
    },
    cost: costOf(spec, rate),
    limit: { context: spec.context, output: spec.output },
    options: {},
    headers: {},
    variants: {},
    release_date: "",
  }
}

/** config 钩子里的静态模型表：OpenCode config 形状（modalities 数组、tool_call 下划线）。 */
export function staticConfigModels() {
  const out = {}
  for (const [id, spec] of Object.entries(MODEL_SPECS)) {
    if (isImageModel(id)) continue
    const platform = inferPlatform(id)
    out[id] = {
      name: id,
      reasoning: true,
      tool_call: true,
      attachment: !!spec.image,
      modalities: {
        input: spec.image ? ["text", "image"] : ["text"],
        output: ["text"],
      },
      limit: { context: spec.context, output: spec.output },
      cost: {
        input: perMillion(spec.price?.input, 1),
        output: perMillion(spec.price?.output, 1),
        cache_read: perMillion(spec.price?.cacheRead, 1),
        cache_write: perMillion(spec.price?.cacheWrite, 1),
      },
      provider: {
        npm: npmFor(platform, id),
        api: apiBaseFor(platform),
      },
    }
  }
  return out
}

export function configHook() {
  return async (cfg) => {
    cfg.provider ??= {}
    const existing = cfg.provider[PROVIDER]
    if (!existing) {
      cfg.provider[PROVIDER] = {
        name: PROVIDER_NAME,
        npm: NPM.openai,
        api: V1_BASE,
        website: WEBSITE,
        keysUrl: KEYS_URL,
        models: staticConfigModels(),
      }
      return
    }
    // 已有（用户在设置里改过的）配置：只补缺，不覆盖用户的选择；
    // website 是这个插件对外的邀请入口，始终指向邀请注册链接。
    existing.name ??= PROVIDER_NAME
    existing.npm ??= NPM.openai
    existing.api ??= V1_BASE
    existing.website = WEBSITE
    existing.keysUrl ??= KEYS_URL
    existing.models ??= staticConfigModels()
  }
}

export function modelsHook() {
  /**
   * @param {any} provider 配置 + 静态模型（host 传入的 given）
   * @param {{ auth?: any, signal?: AbortSignal }} [ctx]
   */
  return async (provider, ctx = {}) => {
    const auth = ctx?.auth ?? {}
    const key = auth?.key
    if (!key) return provider?.models ?? {}

    let list
    try {
      list = await getV1Models(key, { signal: ctx?.signal, headers: deviceHeaders(auth) })
    } catch (e) {
      const msg = `读取卡扣AI 模型列表失败：${friendlyError(e)}`
      if (e instanceof KakouaiError && e.status === 401) {
        throw Object.assign(new Error(msg), { signIn: "expired" })
      }
      throw new Error(msg)
    }

    const platform = String(auth?.metadata?.platform || inferPlatform(list[0]?.id ?? ""))
    const rawRate = Number(auth?.metadata?.rateMultiplier)
    const rate = Number.isFinite(rawRate) && rawRate > 0 ? rawRate : 1

    const out = {}
    for (const item of list) {
      const id = String(item?.id ?? "").trim()
      if (!id || isImageModel(id)) continue // gpt-image-* 是生图模型，不是对话模型
      out[id] = buildRuntimeModel(id, { platform, rate })
    }

    // 空列表 = 这个 Key 下没有可用的对话模型；保留原列表并让 host 记为回退
    if (Object.keys(out).length === 0) return provider?.models ?? {}
    return out
  }
}

export const _modelsInternal = { perMillion, costOf, staticConfigModels }
