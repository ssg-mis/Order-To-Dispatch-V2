/**
 * Calculates the final freight rate from Rate Type, Fixed Bhada / Bhada Rate (Per MT),
 * and CD Amount (lump-sum for Fixed Bhada, Per MT for Bhada Rate):
 * - Fixed Bhada: Fixed Bhada Amount - CD Amount
 * - Bhada Rate:  Bhada Rate (Per MT) - CD Amount (Per MT)
 */
export function calculateFreightFinalRate({
  freightRateType,
  freightAmount,
  cdAmount,
}: {
  freightRateType?: string | null
  freightAmount?: string | number | null
  cdAmount?: string | number | null
  weightKg?: number | null
}): string {
  const rate = parseFloat(String(freightAmount ?? ""))
  if (
    (freightRateType !== "Fixed Bhada" && freightRateType !== "Bhada Rate") ||
    Number.isNaN(rate)
  ) {
    return ""
  }

  const parsedCd = parseFloat(String(cdAmount ?? ""))
  const cd = Number.isNaN(parsedCd) ? 0 : parsedCd
  return (rate - cd).toFixed(2)
}

/**
 * Calculates total trip freight (Bhada) from the computed Final Rate and load weight in KG:
 * - Fixed Bhada: Final Rate (already lump-sum)
 * - Bhada Rate:  (Final Rate (Per MT) * weightKg) / 1000
 */
export function calculateTotalBhada({
  freightRateType,
  finalRate,
  weightKg,
}: {
  freightRateType?: string | null
  finalRate?: string | number | null
  weightKg?: number | null
}): string {
  const rate = parseFloat(String(finalRate ?? ""))
  if (Number.isNaN(rate)) return ""

  if (freightRateType === "Fixed Bhada") {
    return rate.toFixed(2)
  }

  if (freightRateType === "Bhada Rate") {
    const kg = Number(weightKg) || 0
    if (kg <= 0) return ""
    return ((rate * kg) / 1000).toFixed(2)
  }

  return ""
}
