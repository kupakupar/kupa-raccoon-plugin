import { expect, test } from "bun:test"
import { EventEmitter } from "node:events"
import { additionalTermsDocument, claimUserAgent, ClaimAttemptQueue, dismissBlockingNotices, dismissUpdateDialog, resultFromClaim } from "./claim-worker.mjs"

test("the headless claim browser keeps the installed browser's normal user agent", () => {
  expect(claimUserAgent("Mozilla/5.0 HeadlessChrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0"))
    .toBe("Mozilla/5.0 Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0")
  expect(claimUserAgent("Mozilla/5.0 Chrome/159.0.0.0 Safari/537.36"))
    .toBe("Mozilla/5.0 Chrome/159.0.0.0 Safari/537.36")
})

function queuePage() {
  const page = new EventEmitter()
  page.evaluate = async () => ({ ready: true, errorSeq: 0, closeSeq: 0, businessSeq: 0 })
  page.waitForTimeout = async () => {}
  return page
}

function claimRequest() {
  return { url: () => "https://fixture.invalid/api/web/points/v2/daily-claim", method: () => "POST" }
}

test("a late response or request failure cannot leak into the next slider attempt", async () => {
  const page = queuePage()
  const queue = new ClaimAttemptQueue(page)
  await queue.beginAttempt()
  const stale = claimRequest()
  page.emit("request", stale)
  await queue.beginAttempt()
  page.emit("response", { url: stale.url, request: () => stale })
  page.emit("requestfailed", stale)
  expect(queue.responses).toHaveLength(0)
  expect(queue.responseError).toBeNull()
  const current = claimRequest()
  page.emit("request", current)
  page.emit("response", {
    url: current.url,
    request: () => current,
    status: () => 200,
    text: async () => JSON.stringify({ code: 0, data: { status: "claimed", granted_points: 300 } }),
  })
  expect(await queue.next()).toMatchObject({ kind: "response", status: 200 })
  expect(queue.responses).toHaveLength(0)
  queue.dispose()
  expect(page.listenerCount("request")).toBe(0)
  expect(page.listenerCount("response")).toBe(0)
  expect(page.listenerCount("requestfailed")).toBe(0)
})

test("disposing a pending queue detaches every listener", async () => {
  const page = queuePage()
  const queue = new ClaimAttemptQueue(page)
  await queue.beginAttempt()
  queue.dispose()
  expect(page.eventNames()).toHaveLength(0)
})

test("an out-of-band daily-claim request cannot satisfy the active attempt", async () => {
  const page = queuePage()
  const queue = new ClaimAttemptQueue(page)
  await queue.beginAttempt()
  const request = claimRequest()
  page.emit("request", request)
  await queue.beginAttempt()
  const unrelated = claimRequest()
  expect(queue.requests.has(unrelated)).toBe(false)
  expect(queue.responses).toHaveLength(0)
  queue.dispose()
})

test("maps the verified claim response to a claimed result", () => {
  expect(resultFromClaim({
    code: 0,
    data: {
      status: "claimed",
      granted_points: 300,
      business_date: "2026-12-14",
      expire_at: "2026-12-20T23:59:59+08:00",
      available_points: 6299,
    },
  }, 200)).toMatchObject({ outcome: "claimed", grantedPoints: 300, availablePoints: 6299 })
})

test("maps already_claimed to done without claiming again", () => {
  expect(resultFromClaim({ code: 1000204, message: "already_claimed" }, 400)).toEqual({
    outcome: "done",
    message: "alreadyClaimed",
  })
})

test("keeps vendor claim error codes for retry handling", () => {
  expect(() => resultFromClaim({ code: 1000205, message: "processing" }, 409)).toThrow("processing")
  try {
    resultFromClaim({ code: 1000205, message: "processing" }, 409)
  } catch (error) {
    expect(error.code).toBe(1000205)
    expect(error.status).toBe(409)
  }
})

function updateDialogPage({ present = true } = {}) {
  const calls = []
  const timeoutError = Object.assign(new Error("not present"), { name: "TimeoutError" })
  const acknowledge = {
    async waitFor(options) {
      calls.push(["acknowledge.waitFor", options])
      if (!present) throw timeoutError
    },
    async click() {
      calls.push(["acknowledge.click"])
    },
  }
  const dialog = {
    getByRole(role, options) {
      calls.push(["dialog.getByRole", role, options])
      return acknowledge
    },
    async waitFor(options) {
      calls.push(["dialog.waitFor", options])
    },
  }
  const page = {
    getByRole(role, options) {
      calls.push(["page.getByRole", role, options])
      return dialog
    },
    async waitForFunction(fn, arg, options) {
      calls.push(["page.waitForFunction", fn, arg, options])
    },
  }
  return { page, calls }
}

test("dismisses the update dialog before creating CAPTCHA state", async () => {
  const { page, calls } = updateDialogPage()
  expect(await dismissUpdateDialog(page)).toBe(true)
  expect(calls[0]).toEqual(["page.getByRole", "dialog", { name: "最新更新", exact: true }])
  expect(calls[1]).toEqual(["dialog.getByRole", "button", { name: "我知道了", exact: true }])
  expect(calls.map(([name]) => name)).toEqual([
    "page.getByRole",
    "dialog.getByRole",
    "acknowledge.waitFor",
    "acknowledge.click",
    "dialog.waitFor",
    "page.waitForFunction",
  ])
})

test("continues without a claim delay when no update dialog appears", async () => {
  const { page, calls } = updateDialogPage({ present: false })
  expect(await dismissUpdateDialog(page)).toBe(false)
  expect(calls.map(([name]) => name)).not.toContain("acknowledge.click")
})

test("dismisses a delayed feature-tour notice as well as the update dialog", async () => {
  const calls = []
  let updateVisible = true
  let tourVisible = true
  const updateButton = {
    async waitFor() {},
    async click() {
      updateVisible = false
      calls.push("update.click")
    },
  }
  const dialog = {
    getByRole: () => updateButton,
    async waitFor() {},
  }
  const tourButton = {
    async isVisible() { return tourVisible },
    async click() {
      tourVisible = false
      calls.push("tour.click")
    },
    async waitFor() {},
  }
  const page = {
    getByRole(role) {
      if (role === "dialog") return dialog
      return {
        async count() { return tourVisible ? 1 : 0 },
        nth() { return tourButton },
      }
    },
    async waitForFunction() {},
    async waitForTimeout() {},
  }
  expect(await dismissBlockingNotices(page, 5)).toBe(true)
  expect(updateVisible).toBe(false)
  expect(tourVisible).toBe(false)
  expect(calls).toEqual(["update.click", "tour.click"])
})

test("only an additional-terms consent dialog pauses automatic claiming", () => {
  const documentLike = {
    querySelectorAll: () => [{ textContent: "附加服务条款：请阅读后选择是否同意" }],
  }
  expect(additionalTermsDocument(documentLike)).toBe(true)
  documentLike.querySelectorAll = () => [{ textContent: "最新更新：每日积分说明，点击我知道了" }]
  expect(additionalTermsDocument(documentLike)).toBe(false)
})
