# 每日领取验证边界

验证时间：2026-12-15（Asia/Taipei）。

## 已验证

- `npx.cmd --yes bun@1.3.5 test`：266 个测试、1231 个断言全部通过。
- `node claim-worker.browser.smoke.mjs`：17 个隔离浏览器场景通过。覆盖 WAF 下继续领取、静默成功、滑块成功、过期重试、连续过期、SDK 初始化失败、关闭、断网、请求中止，以及手动小窗成功、同窗连续重试、按钮直开后的同窗重试、手动连续过期上限、启动故障有界重试、用户关闭、等待超时和禁用回退。
- `node points-page.browser.smoke.mjs`：2 个隔离趋势图场景通过。
- `npx.cmd --yes bun@1.3.5 test claim-worker.test.mjs`：17 个单元测试通过。覆盖普通浏览器 UA、旧响应与旧网络错误隔离、监听器释放、已领取、错误码、初始化等待、无感拒绝转手动、手动不拖滑块、回退触发边界、冻结错误包装、诊断 attempts 保留和附加条款暂停。
- `ClaimAttemptQueue` 按 Playwright 请求对象关联尝试；`dispose()` 移除三个页面事件监听器。滑块每次尝试前同步 SDK 回调序号。
- 滑块终点使用已实测网页的 `track.right + 8`，不以手柄理论最右位置代替。
- 验证码初始化后等待 2000–2499ms 再点击；外层失败诊断不再用空数组覆盖内层滑块 attempts。
- 今日已有 `daily_grant` 时，即使 `setting_info` 被 WAF 拒绝也不启动浏览器，双端首登奖励仍独立结算。
- 自动失败按账号退避 30 分钟、1 小时、2 小时、4 小时并封顶；连续三个不同账号验证码拒绝后全局暂停 30 分钟。并发生产路径测试确认第四个账号不会启动浏览器。
- 附加条款返回人工处理状态且不设置 `until`；普通网络错误不会触发验证码全局熔断，验证码成功会清除连续失败记录。
- 明确的滑块/验证码拒绝会重新启动一个约 `480×760` 的 headed 小窗，viewport 为 `420×640`；手动路径不调用 `dragSlider`，默认最长等待 10 分钟，成功后自动关闭。`RACCOON_MANUAL_CLAIM=0` 可关闭。
- 手动回退仍在生产领取串行队列内，同时最多一个账号窗口。用户关闭或超时也会保留最初验证码拒绝标记，避免逐账号连续弹窗而绕过全局熔断。
- 手动小窗收到 `1000201` 或 `CAPTCHA_CLIENT_REJECTED` 后不再关闭；用户点击「重试验证」会在同一 browser/page 重新 `prepare` 并取得新 claim token。隔离场景连续拒绝两次后第三次成功，全程复用一个手动浏览器；连续过期码只允许重新准备一次，不会快速无限循环。
- 卡片「手动验证领取」直接进入 `manualOnly` 有头小窗，不先执行自动滑块；显式点击绕过自动退避/熔断准入但仍走全局串行队列。按钮处理器使用 `currentAuth()` 返回的真实账号对象，成功后清除该账号的等待标记和退避。
- 手动浏览器已经启动、但页面尚未就绪时的初始化失败会等待 1 秒后有界重试一次；故障注入在首次 `context.addCookies` 前关闭浏览器，第二次启动成功。进入页面后的验证码、网络及业务错误不会被误判为启动故障重开。
- 测试只连接 `127.0.0.1`；mock SDK 不是线上风控验收。
- `kupa-raccoon-plugin@0.2.5` 已启用，原 51 个账号仍在，汇总及各账号积分进度条正常显示，单账号卡片显示实际积分消耗。
- Magpie 宿主定时器已把主账号从升级前的失败状态推进为 `done`，证明宿主后台签到入口闭环；不依赖前台点击。
- 已安装插件已对真实账号返回 `claimed`：包括每日积分 `+300`、手机端首登 `+3000`，以及二者合计 `+3300`。每日积分已领取的账号返回 `done`，没有虚构新增金额。
- 线上失败诊断确认：无头 Edge 默认 UA 含 `HeadlessChrome/159`，该账号的滑块领取被 `1000201` 拒绝；仅将 UA 标识改为同版本普通 `Chrome/159` 后，同一失败账号真实领取每日 `+300`。其他多个先前失败账号随后也领取成功。
- 每日领取失败但首登奖励成功时，返回值已改为可重试的 `failed`（保留首登积分与失败原因），不再用 `claimed` 让宿主当天停止重试。
- 2026-12-15 的批量失败诊断为 48 failed / 2 done / 1 claimed；其中 45 个为上游 `1000201`，不是账号密码失效。本轮已停止密集重试并补齐状态机，但这些离线修复不等于所有失败账号已恢复领取。

## 公开 SDK 核对

下载 URL：`https://o.alicdn.com/captcha-frontend/aliyunCaptcha/AliyunCaptcha.js`。

SHA-256：`714CE0B879F011007920BDEAF0B0469133E11201574D96A08C7F0EA57A145422`。

公开脚本的业务结果分支确认：

- `captchaResult: true` 且 `bizResult` 省略时，走 `onBizResultCallback(true)`。
- `captchaResult: true, bizResult: false` 时，走失败回调并重置验证。
- 服务端成功不依赖等待业务回调；插件最多等待回调 3 秒用于 SDK 收尾，不撤销已经收到的成功响应。

公开 SDK 的 SHA-256 可用于核对下载内容；本地研究缓存不属于发布包。

## UNVERIFIED

真实账号已经成功领取，但以下分支不能由少量线上样本或模拟测试完全替代：

- 所有账号、所有风险等级下的首次无感验证与滑块 DOM 重绘、回调时序。
- 真实 claim token 过期后的第二次 `prepare`；目前由隔离浏览器场景覆盖。
- 附加条款、长期断网、连续 SDK 失败等少见线上分支；插件会保留失败与手动入口，不伪造成功。
- `0.2.15` 的初始化等待、按账号退避、全局熔断、真实可见手动小窗、窗内重试和卡片直开尚未逐账号线上验收；旧版本的真实 `+300` 成功记录不能替代本版线上验证。离线浏览器测试会强制 headless，只核对 headed 配置、窗口尺寸和完整状态机，没有主动弹出真实账号窗口。本轮不再对 51 个账号批量发起验证码。

## 可复现实跑

只在已允许进行一次签到的账号上运行；当天已领取时不会打开浏览器。

```powershell
$env:RACCOON_ACCESS_TOKEN = '<current-access-token>'
$env:RACCOON_REFRESH_TOKEN = '<optional-refresh-token>'
$env:RACCOON_PLAYWRIGHT_MODULE = 'playwright-core'
$env:RACCOON_BROWSER_CHANNEL = 'msedge'
node claim-worker.mjs
```

验收至少保留脱敏后的 `prepare`/`daily-claim` 状态码、业务码、领取前后余额；不要保存 access token、refresh token、完整 `captcha_param`、手机号或 Cookie。
