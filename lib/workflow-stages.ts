/**
 * The order-to-dispatch workflow stages with their stage numbers, in flow order. The numbers are the ones used
 * across the codebase ("Stage 3: Approval Of Order", "Stage 13: Reach Vehicle", ...) and match the sidebar order.
 * Stage 17 is Return (and its Credit Note).
 */
export const WORKFLOW_STAGES: { no: number; name: string }[] = [
  { no: 0, name: "Commitment Punch" },
  { no: 1, name: "Order Punch" },
  { no: 2, name: "Pre Approval" },
  { no: 3, name: "Approval of Order" },
  { no: 4, name: "Dispatch Planning" },
  { no: 5, name: "Plan Vehicle" },
  { no: 6, name: "Gate In" },
  { no: 7, name: "Actual Dispatch" },
  { no: 8, name: "Security Guard Approval" },
  { no: 9, name: "Make Invoice (Proforma)" },
  { no: 10, name: "Check Invoice" },
  { no: 11, name: "Make Final Invoice" },
  { no: 12, name: "Gate Out" },
  { no: 13, name: "Reach Vehicle" },
  { no: 14, name: "Unloading" },
  { no: 15, name: "Damage Adjustment" },
  { no: 16, name: "Collection" },
  { no: 17, name: "Return" },
  { no: 18, name: "Unload Returned Stock" },
  { no: 19, name: "Issue Documents Against Returned Stock" },
  { no: 20, name: "Transport Bills" },
  { no: 21, name: "Diesel Bills" },
]

/** "Stage 1 : Order Punch" */
export const stageLabel = (s: { no: number; name: string }) => `Stage ${s.no} : ${s.name}`

/** Stage number -> "Stage 1 : Order Punch" ("—" when none). */
export function stageNoToLabel(no: number | string | null | undefined): string {
  if (no === null || no === undefined || no === "") return "—"
  const st = WORKFLOW_STAGES.find((x) => x.no === Number(no))
  return st ? stageLabel(st) : "—"
}

/** Reverse of stageNoToLabel (used when an old history version is loaded back into the form). */
export function labelToStageNo(label: string | null | undefined): number | null {
  const m = (label || "").match(/Stage (\d+) :/)
  return m ? parseInt(m[1], 10) : null
}
