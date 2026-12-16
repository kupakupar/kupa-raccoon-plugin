# 小浣熊每日领取：协议与风控边界

本文只记录公开网页、公开阿里云 SDK 和本机脱敏诊断能证明的行为。小浣熊服务端的自定义风险策略、阈值和阿里云最终 `VerifyCode` 不返回给浏览器，不能从通用 `1000201` 反推出唯一原因。

## 协议与状态机

每日领取使用：

1. `POST /api/web/points/v2/daily-claim/prepare` 取得 `claim_token`。
2. 网页初始化阿里云 CAPTCHA V2，`SceneId=1pkmy0x3`、`prefix=hk1r5l`。
3. `captchaVerifyCallback` 将 SDK 给出的 `captcha_param` 和同一 `claim_token` 提交到 `POST /api/web/points/v2/daily-claim`。
4. SDK 加载、初始化与触发验证之间至少等待 2 秒；插件采用 2.0–2.5 秒。

| 业务码 | 官网含义 | 正确动作 |
| --- | --- | --- |
| `0` | 领取成功 | 结算，不再提交 |
| `1000201` | 验证码验签未通过 | 保持 `verifying`，保留 CAPTCHA 实例和 claim token；让 SDK 重初始化并等待二次挑战 |
| `1000202` | 验证码不可用 | 终止本轮，后续有界重试 |
| `1000203` / `1000207` | 令牌或流程过期 | 清除令牌，最多重新 `prepare` 一次 |
| `1000204` | 今日已领取 | 按完成处理，不重复提交 |
| `1000205` | 处理中、结果未知 | 查询领取状态或账单，不把未知结果当成功 |
| `1000206` | 业务领取失败，但 CAPTCHA 已接受 | `captchaResult:true`、`bizResult:false`，与验签失败区分 |

公开 SDK 在 `captchaResult:false` 时调用 `reInitCaptcha()`。因此 `1000201` 不是流程终点，也不是“IP 限流”的同义词。插件现在给二次挑战 20 秒总窗口，最多再接受两次静默 `1000201`；出现滑块后沿用既有三次有界拖动。二次等待只容忍该阶段预期的失败回调，不放宽真正滑块的失败判断。

后续滑块收到服务端 `1000201` 时，同样由 SDK 自己重初始化，插件不再额外点击刷新按钮，避免在 SDK 重建挑战时再次重置它。若 SDK 没有服务端结果、直接显示刷新按钮表示客户端拒绝，插件仍会点击该按钮取得新挑战；两条路径分开处理。

## 三层控制不能混为一谈

## 出口与中继

- 账号代理按稳定 UID 派生独立 sticky `sid`；它只在设置的时长内保持会话，并不保证永久固定 IP。
- 接口请求通过现有代理客户端访问认证 SOCKS5。Chromium 本身不支持带用户名密码的 SOCKS5，因此签到浏览器使用仅绑定 `127.0.0.1` 随机端口的临时 HTTP 中继，将网页 HTTP 请求和 HTTPS `CONNECT` 转到同一账号会话。
- 中继不解析或记录应用层认证信息，首包限制为 64 KiB；认证或隧道失败不向浏览器返回伪造成功，也不回退直连。浏览器结束后关闭监听及连接。
- 公网 `CONNECT 200` 只证明出口、认证和中继链路可用。小浣熊仍可独立拒绝验证码，代理不能视为 `1000201` 的已验证修复。

### 小浣熊业务层

浏览器只能看到上述通用业务码。真实阿里云验签发生在小浣熊服务端，网页响应没有公开具体 `Fxxx` 风险码，所以不能把每次 `1000201` 都标记成 `F010`、`F011` 或 `F024`。

### 阿里云 CAPTCHA

公开文档列出的风险码包括：

- `F001`：疑似攻击或命中风险策略。
- `F008` / `F018`：验证数据重复提交。
- `F009`：虚拟设备。
- `F010`：同 IP 频率超限。
- `F011`：同设备频率超限。
- `F014`：无初始化记录，或初始化超过 20 分钟。
- `F015`：交互答案不正确。
- `F017`：协议或参数异常。
- `F024`：检测到自动化脚本模拟点击、滑动。
- `ThrottlingByStrategy`：初始化请求被策略限速。

阿里云平台的**默认**阈值是 IP 4,000 次/小时、10,000 次/天，设备 150 次/小时、400 次/天；租户默认 1,000 QPS 属于另一层容量控制。它们不是已确认的小浣熊配置，小浣熊可自定义更严格阈值。

公开 FAQ 还说明：不必要的重复初始化、模拟点击拉起验证、初始化后立刻验证、纯验证 Webview 缺乏真实业务操作，都可能提高拒绝概率。插件因此保持串行、有界退避，不让 51 个账号同时创建验证会话。

### 插件自身限速

这不是上游规则：

- 不同账号的验证码浏览器全局串行。
- 单账号失败后按 30 分钟、1 小时、2 小时、4 小时退避并封顶。
- 连续三个不同账号明确验证码拒绝后，全局暂停 30 分钟。
- 普通网络错误不触发验证码全局熔断；成功会清除连续失败记录。

处于熔断或退避的账号没有启动浏览器，其状态不能算作又一次上游拒绝。

## 本机证据与结论

- 旧实现收到首次 `1000201` 后立即检查滑块是否可见；不可见便退出。与官网“保留实例、继续 verifying”不一致，会在 SDK 尚未完成二次挑战时提前失败。
- 脱敏诊断同时存在约 200ms 的提前退出和 9–23 秒后的失败，说明失败不都在同一阶段，不能靠单一日志样本归因。
- 2026-12-16 的单账号实跑已进入二次滑块，三次拖动均收到 HTTP 400 / `1000201`。另一次最多一次滑块的脱敏诊断显示：TRACELESS 与 SLIDING 初始化均为 `Code=Success`、`Success=true`、`LimitFlow=false`，行为上传也为 `Success=true`。这排除了这两次初始化被限流，但不排除小浣熊服务端验签拒绝或后续风险策略。
- 浏览器可见响应仍未出现 `VerifyCode` 或 `F010/F011/F024`，所以当前不能断言是 IP、设备还是交互行为规则。公开页面上的不透明错误标识不等于这些服务端风险码。
- 当前 Edge 159 / Playwright Core 1.66 的离线探针显示 `navigator.webdriver=false`；UA、UA-CH 与 `sec-ch-ua` 均无 `HeadlessChrome`。增加 `ignoreDefaultArgs` 和 CDP UA metadata 后结果一致，因此本版不加入无收益的指纹补丁。
- 每次全新 browser/context 会丢失验证设备状态，但是否为当前失败主因尚未证实。本版不贸然持久化账号设备目录，避免同时改变多个变量。

## 来源

- [阿里云 CAPTCHA 自定义策略](https://help.aliyun.com/zh/captcha/captcha2-0/user-guide/custom-policy)
- [阿里云 CAPTCHA 客户端返回码](https://help.aliyun.com/zh/captcha/captcha2-0/user-guide/description-of-data-returned-by-the-client)
- [阿里云 CAPTCHA 初始化错误](https://help.aliyun.com/zh/captcha/captcha2-0/user-guide/client-initialization-error-description)
- [阿里云 CAPTCHA 客户端 FAQ](https://help.aliyun.com/zh/captcha/captcha2-0/user-guide/captcha-2-0-client-access-faq)
- [公开 CAPTCHA SDK](https://o.alicdn.com/captcha-frontend/aliyunCaptcha/AliyunCaptcha.js)

线上修复是否对某个账号有效，只能由该账号后续一次真实领取结果确认；本地 mock 通过不等于绕过所有风险策略。
