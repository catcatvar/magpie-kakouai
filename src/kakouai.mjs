// 卡扣AI 的 HTTP 接口封装（只依赖标准 fetch，Bun 与 Node 22+ 都能跑）
//
// 实测于 2026-12-21，站点版本 0.2.30（/api/v1/settings/public 的 version）：
//   账号：POST /api/v1/auth/login      {email,password}          → {access_token,refresh_token,expires_in,user}
//   续期：POST /api/v1/auth/refresh    {refresh_token}            → 同上（无 user）；refresh_token 一次性轮换
//   资料：GET  /api/v1/auth/me                                  → balance, email, ...
//   用量：GET  /api/v1/usage/dashboard/stats                    → today_actual_cost, today_requests, ...
//   密钥：GET  /api/v1/keys?page=&page_size=  /  POST /api/v1/keys {name,group_id}  /  DELETE /api/v1/keys/<id>
//   广场：GET  /api/v1/model-plaza（公开，无 token）
//   模型：GET  /v1/models  Authorization: Bearer sk-…          → {data:[{id,…}]}
//
// 所有 /api/v1 响应外壳是 {code:0,message:"success",data}；非 0 或 HTTP 非 2xx 都抛 KakouaiError。

import { API_BASE, V1_BASE, USER_AGENT } from "./context.mjs"

export class KakouaiError extends Error {
  /**
   * @param {string} message
   * @param {{ status?: number, reason?: string, body?: unknown }} [extra]
   */
  constructor(message, extra = {}) {
    super(message)
    this.name = "KakouaiError"
    this.status = Number(extra.status) || 0
    this.reason = String(extra.reason ?? "")
    this.body = extra.body
  }
}

/** 把网络/HTTP 错误翻译成用户能读懂的短句（用于登录失败、用量读取失败的 error）。 */
export function friendlyError(e) {
  if (e instanceof KakouaiError) {
    if (e.reason === "INVALID_CREDENTIALS") return "邮箱或密码不正确"
    if (e.reason === "REFRESH_TOKEN_INVALID" || e.status === 401) return "登录已过期，请重新登录"
    if (e.status === 429) return "请求过于频繁，请稍后再试"
    return e.message || "请求失败"
  }
  return String(e?.message ?? e ?? "未知错误")
}

/**
 * 发一个 JSON 请求。返回解析后的 JSON（解析失败则返回文本）。
 * 非 2xx 抛 KakouaiError，带上服务端的 message / reason（reason 常是 INVALID_CREDENTIALS 之类）。
 */
export async function httpJson(url, opts = {}) {
  const { method = "GET", headers = {}, body, signal, timeoutMs = 25000 } = opts
  const ctl = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    ctl.abort(new Error("timeout"))
  }, timeoutMs)
  const onAbort = () => {
    try {
      ctl.abort(signal.reason)
    } catch {
      /* ignore */
    }
  }
  if (signal) {
    if (signal.aborted) onAbort()
    else signal.addEventListener("abort", onAbort, { once: true })
  }

  let res
  let text
  try {
    res = await fetch(url, {
      method,
      headers: {
        "user-agent": USER_AGENT,
        accept: "application/json",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: ctl.signal,
    })
    text = await res.text()
  } catch (e) {
    if (timedOut) {
      throw new KakouaiError(`请求卡扣AI超时（${Math.round(timeoutMs / 1000)} 秒）`, { status: 0 })
    }
    if (signal?.aborted) {
      throw new KakouaiError("请求已取消", { status: 0 })
    }
    throw new KakouaiError(`无法连接卡扣AI：${e?.message ?? e}`, { status: 0 })
  } finally {
    clearTimeout(timer)
    if (signal) signal.removeEventListener("abort", onAbort)
  }

  let json
  try {
    json = text ? JSON.parse(text) : undefined
  } catch {
    json = undefined
  }

  if (!res.ok) {
    const reason = String(json?.reason ?? json?.error?.code ?? json?.code ?? "")
    const msg = String(json?.message ?? json?.error?.message ?? text?.slice(0, 200) ?? "") || `HTTP ${res.status}`
    throw new KakouaiError(msg, { status: res.status, reason, body: json ?? text })
  }

  if (json && typeof json === "object" && !Array.isArray(json) && "code" in json && json.code !== 0) {
    throw new KakouaiError(String(json.message ?? `卡扣AI 接口错误 (${json.code})`), {
      status: Number(json.code) || 0,
      reason: String(json.reason ?? ""),
      body: json,
    })
  }

  return json ?? text
}

/** /api/v1 接口：解包 data。 */
async function apiData(path, opts = {}) {
  const { method = "GET", token, body, signal, timeoutMs, headers = {} } = opts
  const h = { ...headers }
  if (token) h.authorization = `Bearer ${token}`
  const json = await httpJson(`${API_BASE}${path}`, {
    method,
    headers: h,
    ...(body === undefined ? {} : { body }),
    signal,
    timeoutMs,
  })
  if (json && typeof json === "object" && "data" in json) return json.data
  return json
}

// ---------------------------------------------------------------------------
// 账号
// ---------------------------------------------------------------------------

/**
 * 邮箱 + 密码登录。成功返回登录数据（access_token / refresh_token / expires_in / user）。
 * 两步验证：站点会回 requires_2fa（没有 access_token），这里抛出可读错误。
 */
export async function loginWithPassword(email, password, { signal, headers } = {}) {
  const data = await apiData("/auth/login", { method: "POST", body: { email, password }, signal, timeoutMs: 30000, headers })
  if (data && (data.requires_2fa === true || (!data.access_token && data.temp_token))) {
    throw new KakouaiError("这个账号开了两步验证（2FA）。请先用「卡扣AI API Key」方式登录，或关闭 2FA 后重试。", {
      status: 0,
      reason: "REQUIRES_2FA",
    })
  }
  if (!data?.access_token) throw new KakouaiError("登录响应里没有 access_token", { status: 0 })
  return data
}

/** 续期：旧 refresh_token 用一次就失效（实测），调用方必须用返回的新值替换。 */
export async function refreshTokens(refreshToken, { signal, headers } = {}) {
  const data = await apiData("/auth/refresh", { method: "POST", body: { refresh_token: refreshToken }, signal, timeoutMs: 30000, headers })
  if (!data?.access_token) throw new KakouaiError("续期响应里没有 access_token", { status: 0 })
  return data
}

export async function getMe(token, { signal, headers } = {}) {
  return apiData("/auth/me", { token, signal, headers })
}

export async function getUsageDashboard(token, { signal, headers } = {}) {
  return apiData("/usage/dashboard/stats", { token, signal, headers })
}

// ---------------------------------------------------------------------------
// 每日签到
// ---------------------------------------------------------------------------

/**
 * 签到奖励配置：{versionId, amount, default_amount, configured, checked_in_today}
 * 请求不带 body，只带账号 JWT。
 */
export async function getCheckinReward(token, { signal, headers } = {}) {
  return apiData("/client/checkin/reward?versionId=web&timezone=Asia%2FShanghai", { token, signal, headers })
}

/**
 * 提交签到。成功时 data 里通常有 amount / new_balance / next_checkin_at；
 * 今日已签会抛 HTTP 409 + reason CHECKIN_USER_ALREADY_CLAIMED。
 */
export async function claimCheckin(token, { signal, headers } = {}) {
  return apiData("/client/checkin", { method: "POST", token, body: {}, signal, headers })
}

// ---------------------------------------------------------------------------
// API Key 管理
// ---------------------------------------------------------------------------

/** 列出该账号名下的全部 API Key（逐页取完，最多 10 页）。 */
export async function listApiKeys(token, { signal, headers } = {}) {
  const items = []
  let page = 1
  let pages = 1
  do {
    const d = await apiData(`/keys?page=${page}&page_size=100`, { token, signal, headers })
    if (Array.isArray(d?.items)) items.push(...d.items)
    pages = Number(d?.pages) || 1
    page += 1
  } while (page <= pages && page <= 10)
  return items
}

/** 新建一个 API Key。返回的 data 里带完整 key（sk-…）。 */
export async function createApiKey(token, { name, groupId, signal, headers } = {}) {
  const data = await apiData("/keys", { method: "POST", token, body: { name, group_id: Number(groupId) }, signal, headers })
  if (!data?.key) throw new KakouaiError("创建 API Key 的响应里没有 key", { status: 0 })
  return data
}

// ---------------------------------------------------------------------------
// 公开模型广场与 /v1/models
// ---------------------------------------------------------------------------

let plazaCache = null
const PLAZA_TTL_MS = 10 * 60 * 1000

/**
 * 模型广场（公开）：{groups:[{id,name,platform,rate_multiplier,models:[{name,platform,price...}]}]}
 * 10 分钟进程内缓存；失败时抛错，由调用方决定是否退回 FALLBACK_GROUPS。
 */
export async function getModelPlaza({ signal, maxAgeMs = PLAZA_TTL_MS } = {}) {
  if (plazaCache && Date.now() - plazaCache.at < maxAgeMs) return plazaCache.value
  const value = await apiData("/model-plaza", { signal, timeoutMs: 8000 })
  plazaCache = { at: Date.now(), value }
  return value
}

/** 某个分组的模型列表（/v1/models 是权威：站点广场与实际可用的列表并不完全一致）。 */
export async function getV1Models(apiKey, { signal, headers } = {}) {
  const json = await httpJson(`${V1_BASE}/models`, {
    headers: { ...headers, authorization: `Bearer ${apiKey}` },
    signal,
    timeoutMs: 20000,
  })
  const list = Array.isArray(json) ? json : Array.isArray(json?.data) ? json.data : []
  return list.map((m) => (typeof m === "string" ? { id: m } : m)).filter((m) => m && typeof m.id === "string" && m.id)
}

/** 测试用：清空广场缓存。 */
export function _clearPlazaCache() {
  plazaCache = null
}
