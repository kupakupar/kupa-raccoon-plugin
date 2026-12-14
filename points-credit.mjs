export function requestPointCredit(bodyText) {
  if (typeof bodyText !== "string" || !bodyText.trim()) return null
  let body
  try {
    body = JSON.parse(bodyText)
  } catch {
    return null
  }
  if (!body || typeof body !== "object" || Array.isArray(body) || body.stream !== true) return null
  if (body.stream_options?.include_usage === true) return null
  return JSON.stringify({
    ...body,
    stream_options: { ...(body.stream_options && typeof body.stream_options === "object" && !Array.isArray(body.stream_options) ? body.stream_options : {}), include_usage: true },
  })
}
