import { expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { aggregateBalanceHistory, appendBalancePoint, balanceTrend, createBalanceTrendReader, recordBalancePoint } from "./points-trend.mjs"

const DAY = 86_400_000
const at = (now, days) => new Date(now + days * DAY).toISOString()

test("balance trend fits daily spend after the latest top-up", () => {
  const now = Date.parse("2026-12-14T00:00:00Z")
  const trend = balanceTrend([
    { at: at(now, -5), amount: 1000 },
    { at: at(now, -4), amount: 800 },
    { at: at(now, -3), amount: 2000 },
    { at: at(now, -2), amount: 1800 },
    { at: at(now, -1), amount: 1600 },
    { at: at(now, 0), amount: 1400 },
  ], now)
  expect(trend.points).toHaveLength(6)
  expect(trend.perDay).toBe(200)
  expect(Date.parse(trend.runsOut)).toBe(now + 7 * DAY)
})

test("aggregate history carries each account forward and selects one exactly", () => {
  const now = Date.parse("2026-12-14T00:00:00Z")
  const history = {
    "raccoon|a": [{ at: at(now, -2), amount: 100 }, { at: at(now, -1), amount: 80 }],
    "raccoon|b": [{ at: at(now, -2), amount: 50 }, { at: at(now, 0), amount: 40 }],
    "other|c": [{ at: at(now, 0), amount: 900 }],
  }
  expect(aggregateBalanceHistory(history, { now }).points.map((point) => point.amount)).toEqual([150, 130, 120])
  expect(aggregateBalanceHistory(history, { now, account: "A" }).points.map((point) => point.amount)).toEqual([100, 80])
  expect(aggregateBalanceHistory(history, { now }).accountNames).toEqual(["a", "b"])
})

test("aggregate history does not invent growth while accounts are initialized", () => {
  const now = Date.parse("2026-12-14T00:00:00Z")
  const history = {
    "raccoon|a": [{ at: at(now, -2), amount: 100 }, { at: at(now, 0), amount: 80 }],
    "raccoon|b": [{ at: at(now, -1), amount: 50 }, { at: at(now, 0), amount: 40 }],
  }
  expect(aggregateBalanceHistory(history, { now }).points).toEqual([
    { at: now - DAY, amount: 150 },
    { at: now, amount: 120 },
  ])
})

test("trend reader merges the host's existing balance history", () => {
  const dir = mkdtempSync(join(tmpdir(), "raccoon-trend-host-"))
  try {
    const file = join(dir, "raccoon-points-history.json")
    const hostFile = join(dir, "balance-history.json")
    const now = Date.now()
    writeFileSync(file, JSON.stringify({ "raccoon|a": [{ at: at(now, 0), amount: 80 }] }))
    writeFileSync(hostFile, JSON.stringify({ "raccoon|A": [{ at: at(now, -2), amount: 100 }, { at: at(now, -1), amount: 90 }] }))
    const result = createBalanceTrendReader(file, { hostFile })({ now })
    expect(result.points.map((point) => point.amount)).toEqual([100, 90, 80])
    expect(result.perDay).toBe(10)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test("trend reader exposes only local balance points, not credentials", () => {
  const dir = mkdtempSync(join(tmpdir(), "raccoon-trend-"))
  try {
    const file = join(dir, "balance-history.json")
    const now = Date.now()
    writeFileSync(file, JSON.stringify({ "raccoon|a": [{ at: at(now, -2), amount: 100 }, { at: at(now, -1), amount: 90 }] }))
    const read = createBalanceTrendReader(file)
    const result = read({ now })
    expect(result.points.at(-1).amount).toBe(90)
    expect(JSON.stringify(result)).not.toContain("access")
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test("a windowed account keeps its own decimal balance history", () => {
  const dir = mkdtempSync(join(tmpdir(), "raccoon-trend-write-"))
  try {
    const file = join(dir, "raccoon-points-history.json")
    const now = Date.now()
    expect(recordBalancePoint(file, "account-a", 100.25, now)).toBe(true)
    expect(recordBalancePoint(file, "account-a", 99.75, now + 60_000)).toBe(true)
    expect(recordBalancePoint(file, "account-a", 90.5, now + 10 * 60_000)).toBe(true)
    expect(recordBalancePoint(file, "account-b", 50, now + 10 * 60_000)).toBe(true)
    const history = JSON.parse(readFileSync(file, "utf8"))
    expect(history["raccoon|account-a"].map((point) => point.amount)).toEqual([99.75, 90.5])
    expect(aggregateBalanceHistory(history, { now: now + 10 * 60_000 }).points.at(-1).amount).toBe(140.5)
    expect(appendBalancePoint(history, "", 1)).toBe(history)
    expect(appendBalancePoint(history, "account-a", "not-a-number")).toBe(history)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
