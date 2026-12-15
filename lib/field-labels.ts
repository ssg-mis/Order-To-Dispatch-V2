// Screen names for field names that are stored in history as the old wording. The stored names stay as they are
// (existing history is matched on them); only what the user reads is renamed.
const DISPLAY_FIELD_LABELS: Record<string, string> = {
  "Tag for Reliance": "Tag for Commitment",
  "Main UOM": "Primary UOM",
  "Alternate UOM": "Additional UOM",
  "Main UOM Reference": "Primary UOM Reference",
  "Alternate UOM Reference": "Additional UOM Reference",
  "Nos per Main UOM": "No.s per Primary UOM",
  "Discount Rate (per Main UOM)": "Discount Rate (per Primary UOM)",
}

export function displayFieldLabel(name: string): string {
  return DISPLAY_FIELD_LABELS[name] ?? name
}

// Finished Goods only (Semi-Finished Goods keep their own wording): the two packing weights get clearly different names.
const SKU_DISPLAY_FIELD_LABELS: Record<string, string> = {
  "Packing Weight per Main Unit": "Packing Weight per Primary UOM",
  "Packing Weight": "Total Packing Weight",
}

export function displaySkuFieldLabel(name: string): string {
  return SKU_DISPLAY_FIELD_LABELS[name] ?? displayFieldLabel(name)
}
