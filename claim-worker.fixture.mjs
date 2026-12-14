import { isAbsolute } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

export const chromium = {
  async launch(options) {
    const modulePath = process.env.RACCOON_TEST_PLAYWRIGHT_MODULE || "playwright-core"
    const { chromium: realChromium } = await import(isAbsolute(modulePath) ? pathToFileURL(modulePath).href : modulePath)
    const browser = await realChromium.launch(options)
    globalThis.__raccoonClaimFixtureBrowser = browser
    const newContext = browser.newContext.bind(browser)
    browser.newContext = async (contextOptions) => {
      const context = await newContext(contextOptions)
      await context.addInitScript({ content: globalThis.__raccoonClaimFixtureSdk })
      return context
    }
    return browser
  },
}

export function fakeCaptchaSdk({ mode = "silent", error = false, neverReady = false, close = false, abort = false } = {}) {
  return `window.initAliyunCaptcha = async (config) => {
    if (${JSON.stringify(error)}) {
      config.onError({ message: "fixture SDK initialization failure" })
      return
    }
    if (${JSON.stringify(neverReady)}) return
    config.getInstance({ destroyCaptcha() {} })
    const button = document.querySelector(config.button)
    const submit = async () => {
      if (${JSON.stringify(abort)}) {
        const originalFetch = window.fetch
        const controller = new AbortController()
        window.fetch = (input, init = {}) => originalFetch(input, { ...init, signal: controller.signal })
        controller.abort()
        try { await config.captchaVerifyCallback("fixture-proof") } finally { window.fetch = originalFetch }
        return
      }
      const result = await config.captchaVerifyCallback("fixture-proof")
      config.onBizResultCallback(result.bizResult)
    }
    button.onclick = async () => {
      if (${JSON.stringify(close)}) {
        config.onClose("userDismiss")
        return
      }
      if (${JSON.stringify(mode === "slider")}) {
        document.body.insertAdjacentHTML("beforeend", \`
          <div id="fixture-slider" style="position:fixed;left:50px;top:100px;width:320px;height:40px">
            <div id="aliyunCaptcha-sliding-text-box" style="width:320px;height:40px"></div>
            <div id="aliyunCaptcha-sliding-slider" style="position:absolute;left:0;top:0;width:40px;height:40px"></div>
            <button id="aliyunCaptcha-sliding-refresh" style="display:none"></button>
          </div>\`)
        const slider = document.querySelector("#aliyunCaptcha-sliding-slider")
        slider.addEventListener("mousedown", () => {
          document.addEventListener("mouseup", submit, { once: true })
        }, { once: true })
        return
      }
      await submit()
    }
  }`
}
