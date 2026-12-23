// 每个账号的稳定设备指纹。
//
// 卡扣AI 的普通接口不认一个标准化的 device header，但插件仍把自己的客户端身份
// 分清：同一个账号每次请求用同一个指纹，不同账号用不同指纹。这个信息会出现在
// checkin / usage / refresh / /v1/models 以及 AI 模型请求的 header 里，方便排查和
// 让上游按账号识别客户端。

import { createHash } from "node:crypto"
import { USER_AGENT } from "./context.mjs"

export const DEVICE_FINGERPRINT_VERSION = "magpie-kakouai-device-v1"

function sha256Hex(value) {
  return createHash("sha256").update(String(value)).digest("hex")
}

/** 账号的稳定种子：优先邮箱；同邮箱不同分组仍是同一台设备。 */
export function deviceSeed(auth) {
  const m = auth?.metadata ?? {}
  const email = String(m.email ?? "").trim().toLowerCase()
  if (email && !email.startsWith("卡扣AI API Key")) return "email:" + email
  if (auth?.uid) return "uid:" + String(auth.uid)
  if (auth?.accountId) return "account:" + String(auth.accountId)
  if (auth?.key) return "key:" + String(auth.key)
  return "anonymous"
}

export function deviceProfile(auth) {
  const fingerprint = sha256Hex(`${DEVICE_FINGERPRINT_VERSION}|${deviceSeed(auth)}`)
  const id = "mkd_" + fingerprint.slice(0, 32)
  const n = Number.parseInt(fingerprint.slice(32, 36), 16)
  const platform = ["Win32", "MacIntel", "Linux x86_64"][n % 3]
  const acceptLanguage = ["zh-CN,zh;q=0.9,en;q=0.8", "zh-CN,zh;q=0.9", "en-US,en;q=0.9,zh-CN;q=0.8"][(n >> 4) % 3]
  return {
    id,
    fingerprint,
    platform,
    acceptLanguage,
    userAgent: `${USER_AGENT} (${platform}; device ${id})`,
  }
}

const BASE_HEADERS = [
  ["user-agent", (p) => p.userAgent],
  ["accept-language", (p) => p.acceptLanguage],
  ["x-device-id", (p) => p.id],
  ["x-device-fingerprint", (p) => p.fingerprint],
  ["x-client-device-id", (p) => p.id],
  ["x-client-device-platform", (p) => p.platform],
]

export function deviceHeaders(auth) {
  const p = deviceProfile(auth)
  const out = {}
  for (const [name, value] of BASE_HEADERS) out[name] = value(p)
  return out
}

export const _deviceInternal = { sha256Hex, deviceProfile }
