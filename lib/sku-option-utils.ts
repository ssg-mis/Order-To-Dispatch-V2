import type { ComboboxOption } from "@/components/ui/combobox"

/** Returns only Active, non-rejected Finished Goods (SKUs). */
export function filterActiveApprovedSkus(skuOptions: any[] = []): any[] {
  return (skuOptions || []).filter(
    (s: any) =>
      String(s?.status || "").trim().toLowerCase() === "active" &&
      String(s?.approval_status || "approved").trim().toLowerCase() !== "rejected"
  )
}

/** Formats active Finished Goods as searchable Combobox options. */
export function toSkuComboboxOptions(skuOptions: any[] = []): ComboboxOption[] {
  return filterActiveApprovedSkus(skuOptions).map((s: any) => {
    const uom = String(s?.main_uom || "").trim()
    return {
      value: String(s.id),
      label: s.sku_name,
      subLabel: uom ? `UOM: ${uom}` : undefined,
      keywords: [s.sku_code, uom].filter(Boolean).join(" "),
    }
  })
}

/** Strips the embedded "(#123)" suffix added by backend history seeding. */
export function stripEmbeddedId(label: string): string {
  return String(label || "").replace(/\s*\(#\d+\)\s*$/, "").trim()
}

/** Resolves an SKU record from either a numeric ID or a "Price - <SKU Name> (#<id>)" history field label. */
export function findSkuFromOptions(skuOptions: any[] = [], skuIdOrFieldName: any): any | undefined {
  if (!skuIdOrFieldName) return undefined
  const raw = String(skuIdOrFieldName).trim()
  if (!raw) return undefined

  const byDirectId = (skuOptions || []).find((s: any) => String(s.id) === raw)
  if (byDirectId) return byDirectId

  const idMatch = raw.match(/\(#(\d+)\)/)
  if (idMatch) {
    const byEmbeddedId = (skuOptions || []).find((s: any) => String(s.id) === idMatch[1])
    if (byEmbeddedId) return byEmbeddedId
  }

  const normalizedName = stripEmbeddedId(raw.replace(/^Price\s*-\s*/i, "")).toLowerCase()
  if (!normalizedName) return undefined
  return (skuOptions || []).find((s: any) => String(s.sku_name || "").trim().toLowerCase() === normalizedName)
}

/** Returns a SKU's primary UOM (`main_uom`) trimmed, or empty string if unavailable. */
export function getSkuMainUom(skuOptions: any[] = [], skuIdOrFieldName: any): string {
  const sku = findSkuFromOptions(skuOptions, skuIdOrFieldName)
  return String(sku?.main_uom || "").trim()
}

/** Normalizes "Price - <SKU> (#id)" vs "Price - <SKU>" into one canonical column key. */
export function canonicalPriceFieldName(skuOptions: any[] = [], fieldName: string): string {
  if (!fieldName || !fieldName.startsWith("Price - ")) return fieldName
  const sku = findSkuFromOptions(skuOptions, fieldName)
  if (sku?.sku_name) return `Price - ${sku.sku_name}`
  return `Price - ${stripEmbeddedId(fieldName.replace(/^Price\s*-\s*/i, ""))}`
}
