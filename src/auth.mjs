// 卡扣AI · auth 钩子：登录、续期、loader、用量
//
// 一个 Magpie 账号 = 卡扣AI 的「邮箱 + 所选分组」：
//   · 登录时自动在所选分组下找 / 建一个叫 magpie 的 API Key（不改用户已有的 Key）
//   · API Key 用于模型请求（loader.apiKey）
//   · 站点的 JWT（access/refresh）用于用量读取，交给 magpie 自动续期
//   · 再用同一个邮箱登另一个分组 → 是另一个 Magpie 账号（uid 含 groupId）
//
// 站点实测（2026-12-21）：access_token 24h；refresh_token 一次性轮换 —— 用过的
// refresh_token 立刻返回 401 REFRESH_TOKEN_INVALID。所以必须让 magpie 管续期
// （auth.refresh + oauth 型账号），不能让多个地方各自刷新。

import {
  PROVIDER,
  API_BASE,
  PLUGIN_KEY_NAME,
  REFRESH_LEAD_MS,
  DEFAULT_TOKEN_TTL_MS,
  FALLBACK_GROUPS,
  shortGroupName,
  normalizeGroup,
  platformLabel,
  inferPlatform,
  apiBaseFor,
  isImageModel,
} from "./context.mjs"
import {
  KakouaiError,
  friendlyError,
  loginWithPassword,
  refreshTokens,
  getMe,
  getUsageDashboard,
  getCheckinReward,
  claimCheckin,
  listApiKeys,
  createApiKey,
  getModelPlaza,
  getV1Models,
} from "./kakouai.mjs"
import { deviceHeaders, deviceProfile } from "./device.mjs"

// ---------------------------------------------------------------------------
// 分组选项（登录时给 select 提问用）
// ---------------------------------------------------------------------------

let groupCache = null
const GROUP_TTL_MS = 10 * 60 * 1000

/**
 * 取可选分组：优先读公开的模型广场（分组增删能自动跟上），失败时退回内置的
 * FALLBACK_GROUPS。永不抛错，保证插件加载不被网络卡死。
 */
export async function loadGroupChoices({ force = false } = {}) {
  if (!force && groupCache && Date.now() - groupCache.at < GROUP_TTL_MS) return groupCache.groups
  try {
    const plaza = await getModelPlaza({ maxAgeMs: 0 })
    const groups = (Array.isArray(plaza?.groups) ? plaza.groups : [])
      .map(normalizeGroup)
      .filter((g) => Number.isFinite(g.id) && g.id > 0 && g.short)
    if (groups.length) {
      groupCache = { at: Date.now(), groups }
      return groups
    }
  } catch {
    /* 读不到就用兜底 */
  }
  return FALLBACK_GROUPS.map((g) => ({ ...g, name: g.name ?? g.short }))
}

function groupSelectOptions(groups) {
  return groups.map((g) => {
    const models = (g.models ?? []).filter((m) => !isImageModel(m))
    const hint = models.length
      ? `${models.slice(0, 4).join(", ")}${models.length > 4 ? ` 等 ${models.length} 个模型` : ""}`
      : ""
    return {
      label: `${g.short} · ${g.rate}× · ${platformLabel(g.platform)}`,
      value: String(g.id),
      hint,
    }
  })
}

async function resolveGroup(groupId) {
  let groups = await loadGroupChoices()
  let g = groups.find((x) => x.id === Number(groupId))
  if (g) return g
  groups = await loadGroupChoices({ force: true })
  g = groups.find((x) => x.id === Number(groupId))
  if (g) return g
  // 提示词选项可能是从缓存里拿的旧列表 —— 只要用户选的值还能在兜底表里找到就认
  if (groupId) return FALLBACK_GROUPS.find((x) => x.id === Number(groupId)) ?? null
  return groups[0] ?? null
}

// ---------------------------------------------------------------------------
// 账号密码登录（type: oauth：能拿到 magpie 的自动续期 + 账号显示名/uid）
// ---------------------------------------------------------------------------

/**
 * 登录完成后给 magpie 的结果：同时带 refresh/access/expires 和 API Key。
 * host 的 save() 看到 refresh → 存为 type:"oauth"，其余字段（key、accountId、uid、
 * metadata…）原样并入账号。
 */
export async function completeAccountSignIn(inputs) {
  const email = String(inputs?.email ?? "").trim()
  const password = String(inputs?.password ?? "")
  const groupId = Number(inputs?.group)

  if (!email || !password) throw new KakouaiError("缺少卡扣AI 邮箱或密码", { status: 0 })

  const dh = deviceHeaders({ metadata: { email } })
  const login = await loginWithPassword(email, password, { headers: dh })
  const user = login.user ?? {}

  const group = await resolveGroup(groupId)
  if (!group) throw new KakouaiError(`找不到所选分组（${inputs?.group ?? "未选"}），请重新登录并重选分组`, { status: 0 })

  // 复用该分组下已有的、由本插件创建的 Key；没有才新建。绝不改动用户其它 Key。
  const keys = await listApiKeys(login.access_token, { headers: dh })
  let key = keys.find(
    (k) =>
      Number(k.group_id) === group.id &&
      k.status === "active" &&
      String(k.name ?? "").trim().toLowerCase() === PLUGIN_KEY_NAME,
  )
  let created = false
  if (!key) {
    key = await createApiKey(login.access_token, { name: PLUGIN_KEY_NAME, groupId: group.id, headers: dh })
    created = true
  }
  if (!key?.key) throw new KakouaiError("没有得到可用的卡扣AI API Key", { status: 0 })

  const expiresInSec = Number(login.expires_in)
  const expires = Date.now() + (Number.isFinite(expiresInSec) && expiresInSec > 0 ? expiresInSec * 1000 : DEFAULT_TOKEN_TTL_MS)

  return {
    type: "success",
    // JWT：magpie 会在到期前续期（auth.refresh）
    refresh: login.refresh_token,
    access: login.access_token,
    expires,
    // 模型请求用这把 API Key
    key: key.key,
    // 账号显示名、唯一标识（换分组 = 另一个 uid → 另一个 Magpie 账号）
    accountId: `${email} · ${group.short}`,
    uid: `kakouai:${user.id ?? email}:${group.id}`,
    metadata: {
      email,
      userId: String(user.id ?? ""),
      groupId: group.id,
      groupName: group.short,
      groupFullName: group.name ?? "",
      platform: group.platform,
      rateMultiplier: group.rate,
      keyId: key.id,
      keyName: String(key.name ?? PLUGIN_KEY_NAME),
      keyCreated: created,
      deviceId: deviceProfile({ metadata: { email } }).id,
    },
  }
}

/** 「卡扣AI 账号登录」：邮箱 → 密码 → 选分组，然后立刻完成。 */
export function accountMethod(groups) {
  const options = groupSelectOptions(groups)
  return {
    type: "oauth", // 借 oauth 账号的自动续期；流程全在 prompts + 立刻完成的 callback 里
    label: "卡扣AI 账号登录（邮箱 + 密码）",
    prompts: [
      {
        type: "text",
        key: "email",
        message: "卡扣AI 账号邮箱",
        placeholder: "you@example.com",
        validate(v) {
          const s = String(v ?? "").trim()
          if (!s) return "请输入卡扣AI 账号邮箱"
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return "邮箱格式不正确"
          return undefined
        },
      },
      { type: "password", key: "password", message: "卡扣AI 账号密码" },
      {
        type: "select",
        key: "group",
        message: "要接入哪个模型分组？（每个分组会在卡扣AI 里自动使用 / 创建一个叫 magpie 的 API Key）",
        options,
      },
    ],
    async authorize(inputs) {
      return {
        instructions: "正在登录卡扣AI 并准备所选分组的 API Key…",
        method: "auto",
        async callback() {
          try {
            return await completeAccountSignIn(inputs)
          } catch (e) {
            return { type: "failed", error: `卡扣AI 登录失败：${friendlyError(e)}` }
          }
        },
      }
    },
  }
}

/** 兜底：「卡扣AI API Key」直接粘贴 sk-…（开了 2FA 或只想用现成 Key 时用）。 */
export function apiKeyMethod() {
  return {
    type: "api",
    label: "卡扣AI API Key",
    prompts: [
      {
        type: "password",
        key: "apiKey",
        message: "卡扣AI API Key（在控制台「API 密钥」页复制）",
        placeholder: "sk-…",
      },
    ],
    async authorize(inputs) {
      const apiKey = String(inputs?.apiKey ?? "").trim()
      if (!apiKey) return { type: "failed", error: "请输入卡扣AI API Key" }
      try {
        const models = await getV1Models(apiKey, { headers: deviceHeaders({ key: apiKey }) })
        if (!models.length) return { type: "failed", error: "这个 API Key 下列不出任何模型，请确认 Key 属于可用分组" }
        const platform = inferPlatform(models[0].id)
        const tail = apiKey.slice(-6)
        return {
          type: "success",
          key: apiKey,
          metadata: {
            // api 型账号的显示名取自 metadata.email（magpie 的 whoOf）
            email: `卡扣AI API Key · …${tail}`,
            platform,
            rateMultiplier: 1,
            keyTail: tail,
          },
        }
      } catch (e) {
        return { type: "failed", error: `卡扣AI API Key 校验失败：${friendlyError(e)}` }
      }
    },
  }
}

// ---------------------------------------------------------------------------
// auth.refresh —— magpie 在到期前（默认 5 分钟，我们设 10 分钟）自动续期
// ---------------------------------------------------------------------------

/**
 * @param {any} authOrGetter 账号对象（magpie 传 auth；旧版可能传 getter，兼容两种）
 * @returns {Promise<Record<string, unknown>>}
 */
export function refreshHook() {
  return async (authOrGetter) => {
    const auth = typeof authOrGetter === "function" ? await authOrGetter() : authOrGetter
    const rt = String(auth?.refresh ?? "")
    if (!rt) return {}

    try {
      const d = await refreshTokens(rt, { headers: deviceHeaders(auth) })
      const expiresIn = Number(d.expires_in)
      return {
        access: d.access_token,
        // 实测 refresh_token 每次都换新；万一某次没给，保留旧的
        refresh: d.refresh_token || rt,
        expires: Date.now() + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn * 1000 : DEFAULT_TOKEN_TTL_MS),
      }
    } catch (e) {
      // 只有确实被拒绝才算登录失效（401 / invalid refresh token）。
      // 网络错误、5xx、429 抛出普通错误 → magpie 稍后重试，账号保持原样。
      const rejected =
        e instanceof KakouaiError &&
        (e.status === 401 || e.reason === "REFRESH_TOKEN_INVALID" || /invalid refresh/i.test(e.message))
      if (rejected) {
        throw Object.assign(new Error("卡扣AI 登录已过期，请重新登录"), { signIn: "expired" })
      }
      throw e
    }
  }
}

// ---------------------------------------------------------------------------
// auth.loader —— 每个账号一次，拿到这个账号的请求该带什么
// ---------------------------------------------------------------------------

export function loaderHook() {
  return async (getAuth) => {
    const auth = await getAuth()
    if (!auth?.key) return {}
    const platform = String(auth?.metadata?.platform || inferPlatform(auth.key))
    return {
      baseURL: apiBaseFor(platform),
      apiKey: auth.key,
      headers: deviceHeaders(auth),
    }
  }
}

// ---------------------------------------------------------------------------
// auth.usage —— 账号卡片上的额度窗口
// ---------------------------------------------------------------------------

const usd = (n) =>
  "$" + (Number.isFinite(Number(n)) ? Number(n) : 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function fmtTokens(n) {
  const v = Number(n) || 0
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}K`
  return String(v)
}

export function usageHook() {
  return async (getAuth, _provider, options = {}) => {
    const auth = await getAuth()
    const signal = options?.signal
    const meta = auth?.metadata ?? {}
    const token = auth?.access

    if (!token) {
      return { error: "API Key 账号没有余额与用量读数", windows: [] }
    }
    const dh = deviceHeaders(auth)

    let me
    try {
      me = await getMe(token, { signal, headers: dh })
    } catch (e) {
      if (e instanceof KakouaiError && e.status === 401) {
        return { error: "卡扣AI 登录已过期，请重新登录", signIn: "expired", windows: [] }
      }
      return { error: `读取卡扣AI 账户失败：${friendlyError(e)}`, windows: [] }
    }

    let stats = null
    try {
      stats = await getUsageDashboard(token, { signal, headers: dh })
    } catch (e) {
      if (e instanceof KakouaiError && e.status === 401) {
        return { error: "卡扣AI 登录已过期，请重新登录", signIn: "expired", windows: [] }
      }
      // 用量看板读不到不影响余额窗口
    }

    const rawBalance = Number(me.spendable_balance ?? me.balance ?? 0)
    const balance = Number.isFinite(rawBalance) ? Math.max(0, rawBalance) : 0

    const windows = [
      {
        name: "账户余额",
        // ? 预付钱包：balance 是数值（路由按它比较），balanceText 是卡片上的原样文字
        balance,
        balanceText: usd(balance),
        unit: "USD",
      },
    ]

    if (stats) {
      const cost = Number(stats.today_actual_cost ?? stats.today_cost ?? 0)
      const reqs = Number(stats.today_requests ?? 0)
      const toks = Number(stats.today_tokens ?? 0)
      windows.push({
        name: "今日消费",
        display: `${usd(cost)} · ${reqs} 次请求 · ${fmtTokens(toks)} tokens`,
        aside: true,
      })
    }

    return {
      kind: "balance",
      plan: String(meta.groupName ?? ""),
      user: String(me.email ?? meta.email ?? ""),
      balance: usd(balance),
      windows,
    }
  }
}

// ---------------------------------------------------------------------------
// auth.checkin —— 每日签到
//
// 站点接口（实测 2026-12-21）：
//   GET  /api/v1/client/checkin/reward?versionId=web&timezone=Asia%2FShanghai
//        → {code:0,data:{amount, default_amount, configured, checked_in_today}}
//   POST /api/v1/client/checkin  {}
//        → 200 {code:0,data:{amount,new_balance,next_checkin_at,...}}
//        → 409 {code:409,reason:"CHECKIN_USER_ALREADY_CLAIMED"}
//
// Magpie 每个北京日为每个「开着的」插件账号调用一次；返回值约定：
//   claimed / done / ineligible / inactive / captcha / action_required / failed
// 站点要求设备验证时不要尝试自动解，返回 captcha + 告诉用户去网页/客户端完成。

function nextBeijingMidnight(now = Date.now()) {
  const cn = new Date(now + 8 * 3600 * 1000)
  const next = Date.UTC(cn.getUTCFullYear(), cn.getUTCMonth(), cn.getUTCDate()) - 8 * 3600 * 1000 + 86_400_000
  return new Date(next).toISOString()
}

function untilOf(value) {
  const t = typeof value === "string" ? Date.parse(value) : typeof value === "number" ? value : NaN
  return Number.isFinite(t) && t > 0 ? new Date(t).toISOString() : ""
}

function checkinExpired() {
  return Object.assign(new Error("卡扣AI 登录已过期，请重新登录"), { signIn: "expired" })
}

export function checkinHook() {
  return async (getAuth, _provider) => {
    const auth = await getAuth()
    const token = auth?.access
    if (!token) {
      return { outcome: "ineligible", message: "API Key 账号不能自动签到，请用账号密码登录" }
    }
    const dh = deviceHeaders(auth)

    /** @type {any} */
    let reward = null
    try {
      reward = await getCheckinReward(token, { headers: dh })
    } catch (e) {
      if (e instanceof KakouaiError && e.status === 401) throw checkinExpired()
      // 读奖励失败不直接判死，继续尝试提交；站点可能只是这个只读接口暂时不可用
    }

    if (reward) {
      if (reward.configured === false) {
        return { outcome: "inactive", message: "卡扣AI 当前没有签到活动", until: nextBeijingMidnight() }
      }
      if (reward.checked_in_today === true) {
        return { outcome: "done", message: "今日已签到", until: nextBeijingMidnight() }
      }
    }

    try {
      const data = await claimCheckin(token, { headers: dh })
      const amount = Number(data?.amount ?? reward?.amount)
      const credit = Number.isFinite(amount) && amount > 0 ? amount : 0
      return {
        outcome: "claimed",
        credit,
        message: credit > 0 ? `签到成功，余额 +$${credit.toFixed(2)}` : "签到成功",
        until: untilOf(data?.next_checkin_at) || nextBeijingMidnight(),
      }
    } catch (e) {
      if (e instanceof KakouaiError && e.status === 401) throw checkinExpired()

      const s = `${e?.reason ?? ""} ${e?.message ?? e}`.toUpperCase()
      if (s.includes("USER_ALREADY_CLAIMED")) {
        return { outcome: "done", message: "今日已签到", until: nextBeijingMidnight() }
      }
      if (s.includes("CLIENT_ALREADY_CLAIMED")) {
        return {
          outcome: "ineligible",
          message: "这台设备今天已被其他账号签到，这个账号今天不能再领取（每个账号仍需要独立设备）",
          until: nextBeijingMidnight(),
        }
      }
      if (
        s.includes("DEVICE_VERIFICATION_REQUIRED") ||
        s.includes("INVALID_INSTALL_PROOF") ||
        s.includes("CLIENT_INSTALL_NOT_BOUND") ||
        s.includes("CAPTCHA")
      ) {
        return {
          outcome: "captcha",
          message: "卡扣AI 要求设备验证：请打开 https://api.kakouai.com/ 登录，在网页或客户端完成验证后，再点一次「立即签到」",
        }
      }
      if (s.includes("USER_INACTIVE")) {
        return { outcome: "ineligible", message: "卡扣AI 账号当前不可参与签到" }
      }
      if (s.includes("ACTIVITY_REWARD_EXCLUDED")) {
        return { outcome: "ineligible", message: "这个账号不在签到活动范围内" }
      }
      if (s.includes("RATE_LIMITED") || s.includes("RATE_LIMIT")) {
        return { outcome: "failed", message: "签到请求被限流，稍后会自动重试" }
      }
      return { outcome: "failed", message: `签到失败：${friendlyError(e)}` }
    }
  }
}

/** 测试/调试用：把内部用到的小常量暴露出来，不参与插件导出函数。 */
export const _authInternal = {
  groupSelectOptions,
  resolveGroup,
  usd,
  fmtTokens,
  checkinHook,
  nextBeijingMidnight,
  REFRESH_LEAD_MS,
  API_BASE,
}
