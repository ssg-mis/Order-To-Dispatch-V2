"use client"
import { useScrollRestoration } from "@/hooks/use-scroll-restoration"

import React, { useMemo } from "react"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Combobox } from "@/components/ui/combobox"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { FileText, Plus, X } from "lucide-react"
import { useToast } from "@/components/ui/use-toast"
import { STATUS_OPTIONS } from "../types"
import { PriceLevelSectionalHistoryTable } from "@/components/price-level-sectional-history-table"
import { findSkuFromOptions, getSkuMainUom, toSkuComboboxOptions } from "@/lib/sku-option-utils"

export interface PriceLevelFormProps {
  priceLevelForm: any
  setPriceLevelForm: React.Dispatch<React.SetStateAction<any>>
  skuOptions: any[]
  newPriceLevelItem: { sku_id: string; price: string }
  setNewPriceLevelItem: React.Dispatch<React.SetStateAction<{ sku_id: string; price: string }>>
  editingItem?: any | null
  handlePriceLevelFieldChangeAttempt?: (
    fieldName: string,
    applyChange: () => void
  ) => void
  setPriceLevelEffectiveDatesOpen?: (open: boolean) => void
}

export function PriceLevelForm({
  priceLevelForm,
  setPriceLevelForm,
  skuOptions,
  newPriceLevelItem,
  setNewPriceLevelItem,
  editingItem,
  handlePriceLevelFieldChangeAttempt,
  setPriceLevelEffectiveDatesOpen,
}: PriceLevelFormProps) {
  const handleOpenEffectiveDatesView = useScrollRestoration()
  const { toast } = useToast()

  const skuComboOptions = useMemo(() => toSkuComboboxOptions(skuOptions), [skuOptions])
  const draftUom = useMemo(
    () => getSkuMainUom(skuOptions, newPriceLevelItem.sku_id),
    [skuOptions, newPriceLevelItem.sku_id]
  )

  const attemptChange = (fieldName: string, applyChange: () => void) => {
    if (handlePriceLevelFieldChangeAttempt) {
      handlePriceLevelFieldChangeAttempt(fieldName, applyChange)
    } else {
      applyChange()
    }
  }

  return (
    <div className="space-y-4 py-2">
      {/* Unified Price Level Details Section (Header + Finished Goods Prices) */}
      <div className="space-y-4">
        <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
          <Label className="text-slate-900 font-bold text-base flex items-center gap-2">
            <FileText className="h-4.5 w-4.5 text-blue-600" />
            <span>Price Level Details</span>
          </Label>
          <PriceLevelSectionalHistoryTable
            priceLevelId={editingItem?.id}
            title="Price Level History"
            onOpenView={handleOpenEffectiveDatesView(() => setPriceLevelEffectiveDatesOpen?.(true))}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="price_level_code" className="text-xs font-semibold text-slate-800">Price Level Code *</Label>
            <Input
              id="price_level_code"
              value={priceLevelForm.price_level_code}
              readOnly
              className="bg-slate-100 font-mono text-xs cursor-not-allowed"
              placeholder="Auto-generated"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="effective_date" className="text-xs font-semibold text-slate-800">Effective Date *</Label>
            <Input
              id="effective_date"
              type="date"
              className="text-xs font-medium"
              value={priceLevelForm.effective_date?.split("T")[0] || ""}
              onChange={(e) => {
                const val = e.target.value
                attemptChange("Effective Date", () => setPriceLevelForm((prev: any) => ({ ...prev, effective_date: val })))
              }}
            />
          </div>
          <div className="space-y-1.5 min-w-0">
            <Label htmlFor="pl_status" className="text-xs font-semibold text-slate-800">Status</Label>
            <Select
              value={priceLevelForm.status}
              onValueChange={(val) =>
                attemptChange("Status", () => setPriceLevelForm((prev: any) => ({ ...prev, status: val })))
              }
            >
              <SelectTrigger className="w-full text-xs"><SelectValue placeholder="Select status" /></SelectTrigger>
              <SelectContent>
                {STATUS_OPTIONS.map((opt) => <SelectItem key={opt} value={opt}>{opt}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Finished Goods Prices inside a single card without a separate section heading */}
        <div className="rounded-lg border border-slate-200 p-3.5 bg-slate-50/50 space-y-3">
          <p className="text-xs font-semibold text-slate-700">Finished Goods Prices</p>

          {(priceLevelForm.items || []).length > 0 && (
            <div className="space-y-2">
              {(priceLevelForm.items || []).map((it: any, idx: number) => {
                const sku = findSkuFromOptions(skuOptions, it.sku_id)
                const skuName = sku?.sku_name || `SKU #${it.sku_id}`
                const skuUom = String(sku?.main_uom || "").trim()
                return (
                  <div key={idx} className="flex items-center gap-2 bg-white border border-slate-200 rounded-md px-3 py-2 text-xs">
                    <span className="flex-1 min-w-0 truncate text-slate-700 font-medium">{skuName}</span>
                    <span className="text-slate-500">₹</span>
                    <Input
                      type="number"
                      min={0}
                      step="any"
                      className="h-8 w-28 text-xs bg-white"
                      value={it.price}
                      onChange={(e) => {
                        const val = e.target.value
                        attemptChange(`Price - ${skuName}`, () =>
                          setPriceLevelForm((prev: any) => ({
                            ...prev,
                            items: prev.items.map((row: any, i: number) => (i === idx ? { ...row, price: val } : row)),
                          }))
                        )
                      }}
                    />
                    {skuUom && (
                      <span
                        title="Unit of Measurement"
                        className="inline-flex items-center px-2 h-8 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700 shrink-0"
                      >
                        {skuUom}
                      </span>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-destructive hover:bg-red-50 shrink-0"
                      onClick={() =>
                        attemptChange(`Price - ${skuName}`, () =>
                          setPriceLevelForm((prev: any) => ({
                            ...prev,
                            items: prev.items.filter((_: any, i: number) => i !== idx),
                          }))
                        )
                      }
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )
              })}
            </div>
          )}

          <div className="bg-white rounded-lg p-3.5 border border-slate-200 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5 min-w-0">
                <Label className="text-xs font-semibold text-slate-800">Finished Good</Label>
                <Combobox
                  options={skuComboOptions}
                  value={newPriceLevelItem.sku_id ? String(newPriceLevelItem.sku_id) : ""}
                  onValueChange={(val) => {
                    const current = newPriceLevelItem.sku_id ? String(newPriceLevelItem.sku_id) : ""
                    if (val === current) return
                    attemptChange("Finished Good", () =>
                      setNewPriceLevelItem((prev: any) => ({ ...prev, sku_id: val }))
                    )
                  }}
                  placeholder="Select Finished Good"
                  searchPlaceholder="Search active finished good..."
                  emptyText="No active finished good found."
                  className="h-9 text-xs bg-white"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-800">Price (₹)</Label>
                <div className="flex items-center gap-2">
                  <Input
                    type="number"
                    min={0}
                    step="any"
                    className="h-9 text-xs bg-white flex-1"
                    value={newPriceLevelItem.price}
                    onChange={(e) => {
                      const val = e.target.value
                      const draftSku = findSkuFromOptions(skuOptions, newPriceLevelItem.sku_id)
                      const fieldLabel = draftSku ? `Price - ${draftSku.sku_name}` : "Price"
                      attemptChange(fieldLabel, () => setNewPriceLevelItem((prev: any) => ({ ...prev, price: val })))
                    }}
                    placeholder="e.g. 120.50"
                  />
                  {draftUom && (
                    <span
                      title="Unit of Measurement"
                      className="inline-flex items-center px-2.5 h-9 rounded-md bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 shrink-0"
                    >
                      {draftUom}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                size="sm"
                className="text-xs"
                onClick={() => {
                  if (!newPriceLevelItem.sku_id || !newPriceLevelItem.price) {
                    toast({ title: "Error", description: "Select a Finished Good and enter a price", variant: "destructive" })
                    return
                  }
                  const addedSku = findSkuFromOptions(skuOptions, newPriceLevelItem.sku_id)
                  const addedSkuName = addedSku?.sku_name || `SKU #${newPriceLevelItem.sku_id}`
                  attemptChange(`Price - ${addedSkuName}`, () =>
                    setPriceLevelForm((prev: any) => ({
                      ...prev,
                      items: [...(prev.items || []), { sku_id: newPriceLevelItem.sku_id, price: newPriceLevelItem.price }],
                    }))
                  )
                  setNewPriceLevelItem({ sku_id: "", price: "" })
                }}
              >
                <Plus className="h-3.5 w-3.5 mr-1" /> Add Price
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
