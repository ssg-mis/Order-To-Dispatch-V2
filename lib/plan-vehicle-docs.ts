export const PLAN_VEHICLE_DOC_OPTIONS = [
  {
    key: "pv_doc_fitness",
    docKey: "fitness",
    label: "Fitness",
    description: "Vehicle fitness certificate & validity",
    defaultRequired: true,
  },
  {
    key: "pv_doc_insurance",
    docKey: "insurance",
    label: "Insurance",
    description: "Vehicle insurance policy & validity",
    defaultRequired: true,
  },
  {
    key: "pv_doc_tax_copy",
    docKey: "tax_copy",
    label: "Tax Copy",
    description: "Road / lifetime tax receipt & validity",
    defaultRequired: false,
  },
  {
    key: "pv_doc_pollution",
    docKey: "polution",
    label: "Pollution",
    description: "PUC certificate (N/A for Electric vehicles)",
    defaultRequired: false,
  },
  {
    key: "pv_doc_state_permit",
    docKey: "permit1",
    label: "State Permit",
    description: "State permit (applicable for GVW > 3,000 kg)",
    defaultRequired: true,
  },
  {
    key: "pv_doc_national_permit",
    docKey: "permit2_out_state",
    label: "National / Other State Permit",
    description: "Interstate permit (National route, GVW > 3,000 kg)",
    defaultRequired: true,
  },
] as const

export type PlanVehicleDocFeatureKey = (typeof PLAN_VEHICLE_DOC_OPTIONS)[number]["key"]

export function getDefaultPlanVehicleDocFeatures(): Record<PlanVehicleDocFeatureKey, boolean> {
  return {
    pv_doc_fitness: true,
    pv_doc_insurance: true,
    pv_doc_tax_copy: false,
    pv_doc_pollution: false,
    pv_doc_state_permit: true,
    pv_doc_national_permit: true,
  }
}

export function isPlanVehicleDocRequired(
  features: Record<string, any> | null | undefined,
  featureKey: PlanVehicleDocFeatureKey
): boolean {
  const raw = features?.[featureKey]
  if (typeof raw === "boolean") return raw
  if (raw === "true") return true
  if (raw === "false") return false
  const opt = PLAN_VEHICLE_DOC_OPTIONS.find((o) => o.key === featureKey)
  return opt ? opt.defaultRequired : true
}
