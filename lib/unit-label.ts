/** Dropdown text for a Units Master row: "Short name - Formal name", e.g. "MT - Metric Ton". */
export function formatUnitOption(u: { short_name?: string | null; unit_name?: string | null } | null | undefined): string {
  const short = String(u?.short_name ?? "").trim()
  const name = String(u?.unit_name ?? "").trim()
  if (short && name && short.toLowerCase() !== name.toLowerCase()) return `${short} - ${name}`
  return short || name
}
