// Finished Goods keep their UOMs as free text (main_uom / alternate_uom / units) AND an optional Units Master id.
// The form now picks from the Units Master; these helpers find the unit for a stored id or, for older records that only
// have text, for the stored name (matched on formal name or short name, ignoring case).
type UnitLike = { id: number | string; unit_name?: string | null; short_name?: string | null }

export function resolveUnit<T extends UnitLike>(units: T[] = [], id?: unknown, text?: unknown): T | undefined {
  if (id !== undefined && id !== null && String(id) !== "") {
    const byId = units.find((u) => String(u.id) === String(id))
    if (byId) return byId
  }
  const t = String(text ?? "").trim().toLowerCase()
  if (!t) return undefined
  const exact = units.find((u) => String(u.unit_name ?? "").trim().toLowerCase() === t || String(u.short_name ?? "").trim().toLowerCase() === t)
  if (exact) return exact
  // Older free-text values are often plural / singular variants ("KGS" for KG, "Box" for Boxes) - compare without the plural ending.
  const base = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/(es|s)$/, "")
  const bt = base(t)
  return units.find((u) => base(u.unit_name) === bt || base(u.short_name) === bt)
}
