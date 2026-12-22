// magpie-kakouai —— 卡扣AI（https://api.kakouai.com）的 Magpie 供应商插件
//
// 用卡扣AI 的账号（邮箱 + 密码）登录，选一个模型分组，就能在 Magpie 里像
// 其它供应商一样使用这个分组的模型：
//
//   · 插件在该分组下找 / 建一个叫 `magpie` 的 API Key（sk-…）专门给 Magpie 用
//   · 模型列表按这把 Key 的 GET /v1/models 实时给出（DeepSeek / GLM / GPT /
//     Claude / Gemini / MiniMax 各自用对应的 API 形态）
//   · 账号卡片：账户余额（USD）、今日消费、今日请求数、今日 token
//   · JWT 由 Magpie 在到期前自动续期（站点 refresh_token 一次性轮换）
//   · 也可以直接贴一个现成的 API Key（type:"api"）——不读余额，只列模型
//
// 入口只导出一个函数（KakouaiPlugin）+ 一个 _internal 对象（给测试用，不是钩子）。

import { PROVIDER, ICON, MAX_CONCURRENCY, REFRESH_LEAD_MS } from "./src/context.mjs"
import { accountMethod, apiKeyMethod, loaderHook, refreshHook, usageHook, checkinHook, loadGroupChoices } from "./src/auth.mjs"
import { configHook, modelsHook } from "./src/models.mjs"
import * as context from "./src/context.mjs"
import * as kakouai from "./src/kakouai.mjs"
import * as auth from "./src/auth.mjs"
import * as models from "./src/models.mjs"

/**
 * @param {any} _input  OpenCode PluginInput（magpie 给的：client、directory、magpie…）
 * @param {any} _options plugins.json 里这一项的 options
 */
export const KakouaiPlugin = async (_input, _options) => {
  // 登录时的「选分组」选项：读公开模型广场（带缓存 + 兜底，不会因网络失败阻止加载）
  const groups = await loadGroupChoices()

  return {
    config: configHook(),

    auth: {
      provider: PROVIDER,
      icon: ICON,
      maxConcurrency: MAX_CONCURRENCY,
      refreshLead: REFRESH_LEAD_MS,
      // 站点的 refresh_token 用一次就换新（实测旧值立刻 401）——告诉 magpie 别把
      // 登录态拿去同步/备份给另一台机器，否则两边会互相刷掉。
      rotating: true,
      methods: [accountMethod(groups), apiKeyMethod()],
      loader: loaderHook(),
      refresh: refreshHook(),
      usage: usageHook(),
      checkin: checkinHook(),
    },

    provider: {
      id: PROVIDER,
      models: modelsHook(),
    },
  }
}

// ⚠ 入口不要再导出其它函数（magpie 会把每个导出的函数都当插件调用）。
//    测试要用的东西全放进这个对象里。
export const _internal = {
  context,
  kakouai,
  auth,
  models,
}
