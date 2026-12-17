import { createServer } from "node:http"
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { createBalanceTrendReader } from "./points-trend.mjs"

const pageHeaders = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'none'; img-src 'self' data:; base-uri 'none'; form-action 'none'",
}

export async function startPointsPage({ port, file, hostFile = "", host = "127.0.0.1", overview = () => ({}) } = {}) {
  const read = createBalanceTrendReader(file, { hostFile })
  const server = createServer((request, response) => {
    const url = new URL(request.url || "/", "http://127.0.0.1")
    const origin = request.headers.origin
    if (request.headers.host !== `${host}:${server.address()?.port}` || origin && origin !== "null" || !["GET", "HEAD"].includes(request.method || "")) {
      response.writeHead(403).end()
      return
    }
    if (url.pathname === "/api/trend" || url.pathname === "/trend.json") {
      const account = String(url.searchParams.get("account") || "").slice(0, 256)
      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" })
      response.end(request.method === "HEAD" ? undefined : JSON.stringify({ ...read({ account }), ...overview({ account }) }))
      return
    }
    if (url.pathname === "/trend.js") {
      const account = String(url.searchParams.get("account") || "").slice(0, 256)
      const trend = JSON.stringify({ ...read({ account }), ...overview({ account }) }).replace(/</g, "\\u003c")
      response.writeHead(200, { ...pageHeaders, "Content-Type": "text/javascript; charset=utf-8" })
      response.end(request.method === "HEAD" ? undefined : `globalThis.__raccoonTrend=${trend};\n`)
      return
    }
    if (url.pathname === "/chart.js") {
      response.writeHead(200, { ...pageHeaders, "Content-Type": "text/javascript; charset=utf-8" })
      response.end(request.method === "HEAD" ? undefined : readFileSync(new URL("./ui/chart.js", import.meta.url)))
      return
    }
    if (url.pathname === "/chart.css") {
      response.writeHead(200, { ...pageHeaders, "Content-Type": "text/css; charset=utf-8" })
      response.end(request.method === "HEAD" ? undefined : readFileSync(new URL("./ui/chart.css", import.meta.url)))
      return
    }
    if (url.pathname !== "/") {
      response.writeHead(404).end()
      return
    }
    response.writeHead(200, pageHeaders)
    response.end(request.method === "HEAD" ? undefined : readFileSync(new URL("./ui/chart.html", import.meta.url)))
  })
  const deadline = Date.now() + 20_000
  await new Promise((resolve, reject) => {
    let retryTimer
    const fail = (error) => {
      if (error?.code !== "EADDRINUSE" && !/Failed to start server\. Is port .* in use\?/.test(String(error?.message))) {
        server.off("listening", listening)
        reject(error)
        return
      }
      if (Date.now() >= deadline) {
        server.off("listening", listening)
        reject(error)
        return
      }
      retryTimer = setTimeout(() => server.listen(port, host), 250)
    }
    const listening = () => {
      clearTimeout(retryTimer)
      server.off("error", fail)
      resolve()
    }
    server.on("error", fail)
    server.once("listening", listening)
    server.listen(port, host)
  })
  server.on("error", () => {})
  return server
}

export function writePointsPanelSnapshot(historyFile, output = fileURLToPath(new URL("./ui/trend.js", import.meta.url)), hostFile = "", overview = () => ({})) {
  try {
    const trend = { ...createBalanceTrendReader(historyFile, { hostFile })(), ...overview() }
    mkdirSync(dirname(output), { recursive: true })
    const temporary = join(dirname(output), `.trend-${process.pid}.js.tmp`)
    writeFileSync(temporary, `globalThis.__raccoonTrend=${JSON.stringify(trend).replace(/</g, "\\u003c")};\n`)
    renameSync(temporary, output)
    return true
  } catch {
    return false
  }
}
