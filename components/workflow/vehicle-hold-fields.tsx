"use client"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { ShieldAlert } from "lucide-react"

export type HoldType = "gst_hold" | "traffic_hold"

export interface VehicleHoldFormData {
  holdDate: string
  releaseDate: string
  holdLocation: string
  haltingCharges: string
  penaltyAmount: string
  otherExpenses: string
  penaltyExpenseBorneByCompany: string
  penaltyExpenseBorneByTransporter: string
  penaltyExpenseBorneByCustomer: string
  stockLossAmount: string
  stockLossBorneByCompany: string
  stockLossBorneByTransporter: string
  stockLossBorneByCustomer: string
  paidByCompany: string
  paidByTransporter: string
  paidByEmployee: string
  paidByCustomer: string
  paidByNotes: string
  remarks: string
}

export const emptyHoldForm = (): VehicleHoldFormData => ({
  holdDate: new Date().toISOString().split("T")[0],
  releaseDate: "",
  holdLocation: "",
  haltingCharges: "",
  penaltyAmount: "",
  otherExpenses: "",
  penaltyExpenseBorneByCompany: "",
  penaltyExpenseBorneByTransporter: "",
  penaltyExpenseBorneByCustomer: "",
  stockLossAmount: "",
  stockLossBorneByCompany: "",
  stockLossBorneByTransporter: "",
  stockLossBorneByCustomer: "",
  paidByCompany: "",
  paidByTransporter: "",
  paidByEmployee: "",
  paidByCustomer: "",
  paidByNotes: "",
  remarks: "",
})

/**
 * Matches backend Gate In visibility rule for Cases IX & X:
 *  - Stock Transfer from depot other than Banari to Customer containing "Shri Shyam Oil Extractions ... Banari"
 *  - OR Sales Return to Banari depot
 */
export function isCaseIxXEligibleForGateIn(orderCategory: any, depotName: any, customerName: any): boolean {
  const cat = String(orderCategory ?? "").trim().toLowerCase()
  const dep = String(depotName ?? "").trim().toLowerCase()
  const cust = String(customerName ?? "").trim().toLowerCase()
  if (cat === "sales return" && dep === "banari") return true
  if (cat === "stock transfer" && dep !== "banari" && cust.includes("shri shyam oil extractions") && cust.includes("banari")) {
    return true
  }
  return false
}

export function serializeHoldPayload(mode: HoldType, v: VehicleHoldFormData) {
  const n = (s: string) => {
    const x = parseFloat(s)
    return Number.isFinite(x) ? x : 0
  }
  return {
    holdType: mode,
    holdDate: v.holdDate || null,
    releaseDate: v.releaseDate || null,
    holdLocation: v.holdLocation.trim() || null,
    haltingCharges: n(v.haltingCharges),
    penaltyAmount: n(v.penaltyAmount),
    otherExpenses: n(v.otherExpenses),
    penaltyExpenseBorneByCompany: n(v.penaltyExpenseBorneByCompany),
    penaltyExpenseBorneByTransporter: n(v.penaltyExpenseBorneByTransporter),
    penaltyExpenseBorneByCustomer: n(v.penaltyExpenseBorneByCustomer),
    stockLossAmount: n(v.stockLossAmount),
    stockLossBorneByCompany: n(v.stockLossBorneByCompany),
    stockLossBorneByTransporter: n(v.stockLossBorneByTransporter),
    stockLossBorneByCustomer: n(v.stockLossBorneByCustomer),
    paidByCompany: n(v.paidByCompany),
    paidByTransporter: n(v.paidByTransporter),
    paidByEmployee: n(v.paidByEmployee),
    paidByCustomer: n(v.paidByCustomer),
    paidByNotes: v.paidByNotes.trim() || null,
    remarks: v.remarks.trim() || null,
  }
}

export function VehicleHoldFields({
  mode,
  value,
  onChange,
}: {
  mode: HoldType
  value: VehicleHoldFormData
  onChange: (next: VehicleHoldFormData) => void
}) {
  const set = (k: keyof VehicleHoldFormData, v: string) => onChange({ ...value, [k]: v })
  const isGst = mode === "gst_hold"

  return (
    <div className="space-y-5 rounded-xl border border-amber-200 bg-amber-50/40 p-4 sm:p-5">
      <div className="flex items-center gap-2 border-b border-amber-200 pb-2">
        <ShieldAlert className="h-4 w-4 text-amber-700" />
        <h4 className="text-sm font-bold text-slate-900">
          {isGst ? "Case IX: Vehicle Held by GST Officer" : "Case X: Vehicle Held by Traffic Police"}
        </h4>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label className="text-xs">Hold Date</Label>
          <Input type="date" className="h-9 bg-white" value={value.holdDate} onChange={(e) => set("holdDate", e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Release Date</Label>
          <Input type="date" className="h-9 bg-white" value={value.releaseDate} onChange={(e) => set("releaseDate", e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Location / Checkpost</Label>
          <Input className="h-9 bg-white" value={value.holdLocation} onChange={(e) => set("holdLocation", e.target.value)} placeholder="Where vehicle was held" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label className="text-xs">Halting Charges (₹) <span className="font-normal text-emerald-700">(+ Stage 20)</span></Label>
          <Input type="number" min={0} className="h-9 bg-white" value={value.haltingCharges} onChange={(e) => set("haltingCharges", e.target.value)} placeholder="0.00" />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">{isGst ? "Penalty Imposed by GST Officer (₹)" : "Penalty Imposed by Traffic Police (₹)"}</Label>
          <Input type="number" min={0} className="h-9 bg-white" value={value.penaltyAmount} onChange={(e) => set("penaltyAmount", e.target.value)} placeholder="0.00" />
        </div>
        {isGst && (
          <div className="space-y-1.5">
            <Label className="text-xs">Other Expenses (₹)</Label>
            <Input type="number" min={0} className="h-9 bg-white" value={value.otherExpenses} onChange={(e) => set("otherExpenses", e.target.value)} placeholder="0.00" />
          </div>
        )}
      </div>

      <div className="space-y-2 border-t border-amber-200/70 pt-3">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
          {isGst ? "Penalty & Other Expenses Borne By (₹)" : "Penalty Borne By (₹)"}
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label className="text-xs">Borne by Company (₹)</Label>
            <Input type="number" min={0} className="h-9 bg-white" value={value.penaltyExpenseBorneByCompany} onChange={(e) => set("penaltyExpenseBorneByCompany", e.target.value)} placeholder="0.00" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Borne by Transporter (₹) <span className="font-normal text-rose-700">(- Stage 20)</span></Label>
            <Input type="number" min={0} className="h-9 bg-white" value={value.penaltyExpenseBorneByTransporter} onChange={(e) => set("penaltyExpenseBorneByTransporter", e.target.value)} placeholder="0.00" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Borne by Customer (₹)</Label>
            <Input type="number" min={0} className="h-9 bg-white" value={value.penaltyExpenseBorneByCustomer} onChange={(e) => set("penaltyExpenseBorneByCustomer", e.target.value)} placeholder="0.00" />
          </div>
        </div>
      </div>

      <div className="space-y-2 border-t border-amber-200/70 pt-3">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-700">Loss of Stock (if any) &amp; Responsibility</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
          <div className="space-y-1.5">
            <Label className="text-xs">Total Stock Loss Value (₹)</Label>
            <Input type="number" min={0} className="h-9 bg-white" value={value.stockLossAmount} onChange={(e) => set("stockLossAmount", e.target.value)} placeholder="0.00" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Loss by Company (₹)</Label>
            <Input type="number" min={0} className="h-9 bg-white" value={value.stockLossBorneByCompany} onChange={(e) => set("stockLossBorneByCompany", e.target.value)} placeholder="0.00" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Loss by Transporter (₹) <span className="font-normal text-rose-700">(- Stage 20)</span></Label>
            <Input type="number" min={0} className="h-9 bg-white" value={value.stockLossBorneByTransporter} onChange={(e) => set("stockLossBorneByTransporter", e.target.value)} placeholder="0.00" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Loss by Customer (₹)</Label>
            <Input type="number" min={0} className="h-9 bg-white" value={value.stockLossBorneByCustomer} onChange={(e) => set("stockLossBorneByCustomer", e.target.value)} placeholder="0.00" />
          </div>
        </div>
      </div>

      <div className="space-y-2 border-t border-amber-200/70 pt-3">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
          Amount Paid on Behalf of Company (Who Paid Upfront)
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
          <div className="space-y-1.5">
            <Label className="text-xs">Paid by Transporter (₹) <span className="font-normal text-emerald-700">(+ Stage 20)</span></Label>
            <Input type="number" min={0} className="h-9 bg-white" value={value.paidByTransporter} onChange={(e) => set("paidByTransporter", e.target.value)} placeholder="0.00" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Paid by Company Direct (₹)</Label>
            <Input type="number" min={0} className="h-9 bg-white" value={value.paidByCompany} onChange={(e) => set("paidByCompany", e.target.value)} placeholder="0.00" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Paid by Employee (₹)</Label>
            <Input type="number" min={0} className="h-9 bg-white" value={value.paidByEmployee} onChange={(e) => set("paidByEmployee", e.target.value)} placeholder="0.00" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Paid by Customer (₹)</Label>
            <Input type="number" min={0} className="h-9 bg-white" value={value.paidByCustomer} onChange={(e) => set("paidByCustomer", e.target.value)} placeholder="0.00" />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label className="text-xs">Paid-By Reference / Person Name</Label>
            <Input className="h-9 bg-white" value={value.paidByNotes} onChange={(e) => set("paidByNotes", e.target.value)} placeholder="e.g., Driver paid ₹3000 cash at checkpost" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Hold Remarks</Label>
            <Textarea className="min-h-[36px] bg-white" value={value.remarks} onChange={(e) => set("remarks", e.target.value)} placeholder="Receipt no., officer/station notes..." />
          </div>
        </div>
      </div>
    </div>
  )
}
