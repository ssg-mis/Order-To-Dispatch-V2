"use client"

import React from "react"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { sortDepotsBanariFirst } from "@/lib/depot-order"

type OpeningRow = { depot_id: number | string; opening_qty: number | string }

interface Props {
  form: any
  setForm: React.Dispatch<React.SetStateAction<any>>
  activeDepots: any[]
  attemptChange: (fieldName: string, section: any, applyChange: () => void) => void
}

/** Opening Stock by Depot body (W.E.F. date + one quantity per active depot) for Raw Material / Semi-Finished Good forms. */
export function OpeningStockByDepotFields({ form, setForm, activeDepots, attemptChange }: Props) {
  const depots = sortDepotsBanariFirst(activeDepots)
  const rows: OpeningRow[] = Array.isArray(form.opening_stocks) ? form.opening_stocks : []
  const qtyOf = (depotId: number | string) => {
    const r = rows.find((x) => String(x.depot_id) === String(depotId))
    return r ? String(r.opening_qty) : ""
  }
  const total = rows.reduce((sum, r) => sum + (Number(r.opening_qty) || 0), 0)

  const setQty = (depotId: number | string, val: string) =>
    setForm((prev: any) => {
      const list: OpeningRow[] = Array.isArray(prev.opening_stocks) ? prev.opening_stocks : []
      const others = list.filter((x) => String(x.depot_id) !== String(depotId))
      return { ...prev, opening_stocks: val === "" ? others : [...others, { depot_id: depotId, opening_qty: val }] }
    })

  if (depots.length === 0) {
    return <p className="text-xs text-slate-500">No active depots found in the Depot master.</p>
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="opening_stock_wef_date" className="text-xs font-semibold text-slate-800">W.E.F. Date</Label>
          <Input
            id="opening_stock_wef_date"
            type="date"
            className="text-xs font-medium w-44"
            value={form.opening_stock_wef_date || ""}
            onChange={(e) => {
              const val = e.target.value
              attemptChange("Opening Stock W.E.F.", "depots", () => setForm((prev: any) => ({ ...prev, opening_stock_wef_date: val })))
            }}
          />
        </div>
        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-blue-50/80 border border-blue-200/80">
          <span className="text-[11px] font-medium text-slate-600">Total Opening Qty:</span>
          <span className="text-xs font-bold text-blue-700">{total.toLocaleString()}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3.5 pt-1">
        {depots.map((depot: any) => (
          <div key={depot.id} className="space-y-1.5 min-w-0">
            <Label htmlFor={`opening_depot_${depot.id}`} className="text-xs font-semibold text-slate-800 truncate block">
              {depot.depot_name}
            </Label>
            <Input
              id={`opening_depot_${depot.id}`}
              type="number"
              min="0"
              className="text-xs font-medium"
              placeholder="0"
              value={qtyOf(depot.id)}
              onChange={(e) => {
                const val = e.target.value
                attemptChange("Opening Stock by Depot", "depots", () => setQty(depot.id, val))
              }}
            />
          </div>
        ))}
      </div>
    </div>
  )
}

/** Bare per-depot quantity inputs (used inside the effective-dates modals). */
export function OpeningStockQtyGrid({ rows, setRows, activeDepots, inputClassName }: {
  rows: OpeningRow[]
  setRows: (next: OpeningRow[]) => void
  activeDepots: any[]
  inputClassName?: string
}) {
  const depots = sortDepotsBanariFirst(activeDepots)
  const list = Array.isArray(rows) ? rows : []
  if (depots.length === 0) return <p className="text-xs text-slate-500">No active depots found in the Depot master.</p>
  return (
    <div className="grid grid-cols-1 gap-y-2.5">
      {depots.map((depot: any) => {
        const r = list.find((x) => String(x.depot_id) === String(depot.id))
        return (
          <div key={depot.id} className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-700 w-32 truncate shrink-0">{depot.depot_name}</span>
            <Input
              type="number"
              min="0"
              placeholder="0"
              className={inputClassName || "h-9 text-xs"}
              value={r ? String(r.opening_qty) : ""}
              onChange={(e) => {
                const val = e.target.value
                const others = list.filter((x) => String(x.depot_id) !== String(depot.id))
                setRows(val === "" ? others : [...others, { depot_id: depot.id, opening_qty: val }])
              }}
            />
          </div>
        )
      })}
    </div>
  )
}
