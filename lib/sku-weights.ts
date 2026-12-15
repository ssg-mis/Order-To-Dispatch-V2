import { getWeightDecimals } from "@/lib/weight-format"

// Finished Goods "Manufacturing & Weights" rules (also enforced server-side in skuDetailsService):
//   Weight Difference = Converted Kg - Packing Weight/Main Unit
//   SKU Weight        = Converted Kg x No.s per Primary UOM
//   Packing Weight    = Packing Weight/Main Unit x No.s per Primary UOM
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || String(v).trim() === "") return null
  const n = Number(v)
  return isNaN(n) ? null : n
}

export function withComputedSkuWeights<T extends Record<string, any>>(form: T): T {
  const d = getWeightDecimals()
  const conv = num(form.converted_kg)
  const pw = num(form.packing_weight_per_main_unit)
  const nos = num(form.nos_per_main_uom)
  return {
    ...form,
    weight_difference: conv !== null && pw !== null ? (conv - pw).toFixed(d) : "",
    sku_weight: conv !== null && nos !== null ? (conv * nos).toFixed(d) : "",
    packing_weight: pw !== null && nos !== null ? (pw * nos).toFixed(d) : "",
  }
}

/** Copies a Semi-Finished Good's oil filling / filling unit / converted kg / packing weight onto the Finished Good form. */
export function withSemiFinishedGood<T extends Record<string, any>>(form: T, sfg: any, units: any[]): T {
  const fillUnit = (units || []).find((u: any) => String(u.id) === String(sfg?.filling_unit_id))
  return withComputedSkuWeights({
    ...form,
    semi_finished_good_id: sfg ? Number(sfg.id) : null,
    oil_filling_per_unit: sfg?.oil_filling_per_unit ?? "",
    filling_units: fillUnit?.unit_name ?? "",
    converted_kg: sfg?.converted_kg ?? "",
    packing_weight_per_main_unit: sfg?.packing_weight_per_main_unit ?? "",
  })
}
