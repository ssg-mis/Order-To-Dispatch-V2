/**
 * Shared helpers so every master's History button badge count on the main form
 * matches the exact number of version rows rendered in its Effective-Dates modal table.
 */

export function toHistoryVersionDateKey(rawDateStr: unknown): string {
  if (!rawDateStr) return "unknown"
  if (typeof rawDateStr === "string" && /^\d{4}-\d{2}-\d{2}/.test(rawDateStr)) {
    return rawDateStr.slice(0, 10)
  }
  const d = new Date(rawDateStr as string | number | Date)
  return !isNaN(d.getTime())
    ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
    : String(rawDateStr).slice(0, 10)
}

export function countHistoryVersionEntries(
  items: any[] | undefined | null,
  getRawDate: (item: any) => unknown = (h) => h.applicableFrom || h.wef_date || h.wefDate || h.createdAt
): number {
  if (!Array.isArray(items) || items.length === 0) return 0
  return new Set(items.map((h) => toHistoryVersionDateKey(getRawDate(h)))).size
}

/** Strict single-section DEDICATED_COLUMNS matching each master's effective-dates-modal-view. */
export const SINGLE_SECTION_HISTORY_COLUMNS = {
  cd_rules: [
    "W.E.F. Date",
    "Stock Category",
    "Discount Rate (per Main UOM)",
    "Payment Condition (Days)",
    "From Date",
    "To Date",
    "Status",
  ],
  conversion_formulas: ["Status", "Base/Parent Item", "Child Item", "Tolerance Rate for Pre Approval", "Formula Steps"],
  insurance_details: [
    "Insurance Company Name",
    "Short Name",
    "Policy Number",
    "Valid From",
    "Valid Upto",
    "Type of Policy",
    "Sum Insured",
    "Owner of Policy",
    "Status",
    "Policy Upload",
    "Linked Customers",
  ],
  ledger_groups: ["Group Name", "Under (Parent Group)", "Nature of Group", "Status"],
  ledgers: ["Ledger Name", "Ledger Group", "Status"],
  oil_tags: ["W.E.F. Date", "Tag Name", "Status"],
  sku_selling_price: [
    "Packing Material",
    "SKU Unit",
    "Oil Type",
    "SKU Weight",
    "Conversion Formula",
    "SKU Weight (gm)",
    "Packing Material Weight (gm)",
    "Packing Cost",
    "Var",
    "Margin",
    "Landing Cost",
    "Actual Margin",
    "Selling Cost",
    "Status",
  ],
  stock_groups: ["Group Name", "Under (Parent Group)", "Status"],
  tds_rules: [
    "W.E.F. Date",
    "Nature of Transaction",
    "Guiding Rule",
    "Threshold Limit",
    "Rate",
    "Applicable On",
    "Status",
  ],
  units: ["UOM", "Short Name", "Decimal Places", "UQC", "Status"],
} as const
