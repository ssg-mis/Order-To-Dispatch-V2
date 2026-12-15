/** Extracts a human-readable error message from API errors, validation arrays, or JS Error objects. */
export function extractErrorMessage(err: any, fallback = "Unexpected error"): string {
  if (!err) return fallback
  if (typeof err === "string") return err.trim() || fallback

  const payload = err?.response?.data ?? err
  const fieldErrors = Array.isArray(payload?.errors)
    ? payload.errors
        .map((e: any) => {
          if (typeof e === "string") return e
          if (e?.field && e?.message) return `${e.field}: ${e.message}`
          return e?.message || ""
        })
        .filter(Boolean)
        .join("; ")
    : ""

  const rawMsg =
    (typeof payload?.message === "string" && payload.message.trim()) ||
    (typeof err?.message === "string" && err.message.trim()) ||
    (typeof payload?.error === "string" && payload.error.trim()) ||
    ""

  if (fieldErrors && rawMsg && !rawMsg.toLowerCase().includes(fieldErrors.toLowerCase())) {
    return `${rawMsg} — ${fieldErrors}`
  }
  return fieldErrors || rawMsg || fallback
}

/** Builds a batch failure toast message including the unique underlying reason(s). */
export function formatBatchFailureMessage(
  count: number,
  itemLabel: string,
  reasons: Array<string | null | undefined>,
  fallback = "Request failed"
): string {
  const unique = Array.from(new Set(reasons.map((r) => (r || "").trim()).filter(Boolean)))
  const base = `${count} ${itemLabel} failed`
  if (unique.length === 0) return `${base}: ${fallback}`
  return `${base}: ${unique.join(" | ")}`
}
