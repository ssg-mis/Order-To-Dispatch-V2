"use client"
import { resolveUnit } from "@/lib/unit-pick"
import { sortDepotsBanariFirst } from "@/lib/depot-order"
import { withComputedSkuWeights, withSemiFinishedGood } from "@/lib/sku-weights"
import { useScrollRestoration } from "@/hooks/use-scroll-restoration";
import { formatUnitOption } from "@/lib/unit-label"

import React from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Combobox } from "@/components/ui/combobox"
import { ReferenceLookupSelect } from "@/components/ui/reference-lookup-select"
import { Warehouse, Package, Scale, Receipt, Info, Landmark, Plus, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { useToast } from "@/components/ui/use-toast"
import { SkuSectionalHistoryTable } from "@/components/sku-sectional-history-table"
import { SkuDetail, STATUS_OPTIONS, RawMaterialAdditionalUom } from "@/components/masters/types"

export interface FinishedGoodsFormProps {
  editingItem: any | null
  skuDetailsForm: Partial<SkuDetail>
  setSkuDetailsForm: React.Dispatch<React.SetStateAction<Partial<SkuDetail>>>
  handleSkuFieldChangeAttempt: (
    fieldName: string,
    section: 'basic' | 'uom' | 'weights' | 'tax' | 'accounting' | 'depots',
    applyChange: () => void
  ) => void
  setSkuHistorySection: (section: 'basic' | 'uom' | 'weights' | 'tax' | 'accounting' | 'depots') => void
  setSkuHistoryModalOpen: (open: boolean) => void
  setSkuEffectiveDatesSection?: (section: 'basic' | 'uom' | 'weights' | 'tax' | 'accounting' | 'depots' | null) => void
  unitOptions: any[]
  semiFinishedGoodOptions: any[]
  oilTagsList: any[]
  activeStockCategories: any[]
  activeGstRates: any[]
  activeSacCodes: any[]
  activeHsnCodes: any[]
  activeUqcCodes: any[]
  ledgerOptions?: any[]
  openQuickAdd?: (type: 'unit' | 'hsn_code' | 'sac_code' | 'ledger', callback: (id: number) => void) => void
  activeDepots: any[]
  openingStockByDepot: Record<string, string>
  setOpeningStockByDepot: React.Dispatch<React.SetStateAction<Record<string, string>>>
  showAdditionalUomSection?: boolean
  setShowAdditionalUomSection?: (show: boolean) => void
  newAdditionalUom?: { uom_id: string; conversion_ratio: string }
  setNewAdditionalUom?: React.Dispatch<React.SetStateAction<{ uom_id: string; conversion_ratio: string }>>
}

function AutoBadge() {
  return (
    <span className="inline-flex items-center text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
      Auto-calculated
    </span>
  )
}

export function FinishedGoodsForm({
  editingItem,
  skuDetailsForm,
  setSkuDetailsForm,
  handleSkuFieldChangeAttempt,
  setSkuHistorySection,
  setSkuHistoryModalOpen,
  setSkuEffectiveDatesSection,
  unitOptions = [],
  semiFinishedGoodOptions = [],
  oilTagsList = [],
  activeStockCategories = [],
  activeGstRates = [],
  activeSacCodes = [],
  activeHsnCodes = [],
  activeUqcCodes = [],
  ledgerOptions = [],
  openQuickAdd,
  activeDepots = [],
  openingStockByDepot = {},
  setOpeningStockByDepot,
  showAdditionalUomSection: showAdditionalUomProp,
  setShowAdditionalUomSection: setShowAdditionalUomProp,
  newAdditionalUom: newAdditionalUomProp,
  setNewAdditionalUom: setNewAdditionalUomProp,
}: FinishedGoodsFormProps) {
  const { toast } = useToast()
  const [localShowAdditional, setLocalShowAdditional] = React.useState(false)
  const [localNewAdditional, setLocalNewAdditional] = React.useState({ uom_id: "", conversion_ratio: "" })
  const showAdditionalUomSection = showAdditionalUomProp ?? localShowAdditional
  const setShowAdditionalUomSection = setShowAdditionalUomProp ?? setLocalShowAdditional
  const newAdditionalUom = newAdditionalUomProp ?? localNewAdditional
  const setNewAdditionalUom = setNewAdditionalUomProp ?? setLocalNewAdditional

  const handleOpenEffectiveDatesView = useScrollRestoration();
  const primaryUnit = resolveUnit(unitOptions, skuDetailsForm.main_uom_id, skuDetailsForm.main_uom)
  const primaryUomName = primaryUnit?.short_name || primaryUnit?.unit_name || skuDetailsForm.main_uom || "Primary UOM"
  const additionalUoms: RawMaterialAdditionalUom[] = Array.isArray(skuDetailsForm.additional_uoms)
    ? skuDetailsForm.additional_uoms
    : []

  const syncAdditionalUoms = (nextRows: RawMaterialAdditionalUom[], prev: Partial<SkuDetail>) => {
    const first = nextRows[0]
    const firstUnit = first ? unitOptions.find((x: any) => String(x.id) === String(first.uom_id)) : null
    return {
      ...prev,
      additional_uoms: nextRows,
      alternate_uom_id: first ? String(first.uom_id) : null,
      alternate_uom: first ? (firstUnit?.unit_name || "") : "",
    }
  }
  // The Semi-Finished Good link only applies when one Primary UOM holds more than one piece.
  const showSfgLink = Number(skuDetailsForm.nos_per_main_uom) > 1
  const sfgLinked = showSfgLink && !!skuDetailsForm.semi_finished_good_id

  const openHistoryView = (section: 'basic' | 'uom' | 'weights' | 'tax' | 'accounting' | 'depots') => {
    if (setSkuEffectiveDatesSection) {
      setSkuEffectiveDatesSection(section)
    }
    setSkuHistorySection(section)
    setSkuHistoryModalOpen(true)
  }

  const totalOpeningQty = Object.values(openingStockByDepot).reduce(
    (sum, v) => sum + (parseFloat(v as string) || 0),
    0
  )

  return (
    <div className="space-y-5 py-2">
      {/* 1. Basic Details */}
      <div className="space-y-3">
        <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
          <Label className="text-slate-900 font-bold text-base flex items-center gap-2">
            <Package className="h-4.5 w-4.5 text-blue-600" />
            <span>Finished Goods Basic Details</span>
          </Label>
          <SkuSectionalHistoryTable
              section="basic"
              skuId={editingItem?.id}
              skuName={skuDetailsForm.sku_name}
              title="Basic Details History"
              onOpenView={handleOpenEffectiveDatesView(openHistoryView)}
            />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="sku_code" className="text-xs font-semibold text-slate-800">
              Finished Goods Code *
            </Label>
            <Input
              id="sku_code"
              value={skuDetailsForm.sku_code || ''}
              readOnly
              className="bg-slate-100 font-mono text-xs cursor-not-allowed"
              placeholder="Auto-generated"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sku_name" className="text-xs font-semibold text-slate-800">
              Finished Goods Name *
            </Label>
            <Input
              id="sku_name"
              className="text-xs font-medium"
              value={skuDetailsForm.sku_name || ''}
              onChange={(e) => {
                const val = e.target.value
                handleSkuFieldChangeAttempt("Finished Goods Name", "basic", () =>
                  setSkuDetailsForm((prev) => ({ ...prev, sku_name: val }))
                )
              }}
              placeholder="Enter finished goods name"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="tag_name" className="text-xs font-semibold text-slate-800">
              Tag for Commitment
            </Label>
            <Select
              value={skuDetailsForm.tag_name || ''}
              onValueChange={(val) =>
                handleSkuFieldChangeAttempt("Tag for Reliance", "basic", () =>
                  setSkuDetailsForm((prev) => ({ ...prev, tag_name: val }))
                )
              }
            >
              <SelectTrigger id="tag_name" className="w-full text-xs">
                <SelectValue placeholder="Select" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Yes">Yes</SelectItem>
                <SelectItem value="No">No</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {/* 2. UOM & Units */}
      <div className="border-t border-slate-200 pt-4 space-y-3">
        <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
          <Label className="text-slate-900 font-bold text-base flex items-center gap-2">
            <Scale className="h-4.5 w-4.5 text-blue-600" />
            <span>UOM & Units</span>
          </Label>
          <SkuSectionalHistoryTable
              section="uom"
              skuId={editingItem?.id}
              skuName={skuDetailsForm.sku_name}
              title="UOM & Units History"
              onOpenView={handleOpenEffectiveDatesView(openHistoryView)}
            />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5 min-w-0">
            <Label htmlFor="main_uom" className="text-xs font-semibold text-slate-800">
              Primary UOM
            </Label>
            <div className="flex items-center gap-2">
              <Select
                value={primaryUnit ? String(primaryUnit.id) : ''}
                onValueChange={(val) =>
                  handleSkuFieldChangeAttempt("Main UOM", "uom", () => {
                    const u = unitOptions.find((x: any) => String(x.id) === val)
                    setSkuDetailsForm((prev) => ({ ...prev, main_uom_id: val, main_uom: u?.unit_name || '' }))
                  })
                }
              >
                <SelectTrigger id="main_uom" className="w-full text-xs">
                  <SelectValue placeholder="Select Primary UOM" />
                </SelectTrigger>
                <SelectContent>
                  {unitOptions.map((u: any) => (
                    <SelectItem key={u.id} value={String(u.id)}>{formatUnitOption(u)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {openQuickAdd && (
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="shrink-0 h-9 w-9"
                  onClick={() =>
                    openQuickAdd('unit', (id: number) => {
                      const u = unitOptions.find((x: any) => String(x.id) === String(id))
                      setSkuDetailsForm((prev) => ({ ...prev, main_uom_id: String(id), main_uom: u?.unit_name || prev.main_uom || '' }))
                    })
                  }
                >
                  <Plus className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="nos_per_main_uom" className="text-xs font-semibold text-slate-800">
              No.s per Primary UOM
            </Label>
            <Input
              id="nos_per_main_uom"
              type="number"
              className="text-xs font-medium"
              value={skuDetailsForm.nos_per_main_uom || ''}
              onChange={(e) => {
                const val = e.target.value
                handleSkuFieldChangeAttempt("Nos per Main UOM", "uom", () =>
                  setSkuDetailsForm((prev) => {
                    const next: any = { ...prev, nos_per_main_uom: val }
                    if (!(Number(val) > 1)) next.semi_finished_good_id = null
                    return withComputedSkuWeights(next)
                  })
                )
              }}
              placeholder="0"
            />
          </div>
        </div>

        {(showAdditionalUomSection || additionalUoms.length > 0) ? (
          <div className="rounded-lg border border-slate-200 p-3.5 bg-slate-50/50 space-y-3.5">
            <p className="text-xs font-semibold text-slate-700">Additional UOM</p>
            {additionalUoms.length > 0 && (
              <div className="space-y-2">
                {additionalUoms.map((row: RawMaterialAdditionalUom, idx: number) => {
                  const uom = unitOptions.find((u: any) => String(u.id) === String(row.uom_id))
                  return (
                    <div key={idx} className="flex items-center justify-between gap-2 bg-white rounded-md px-3 py-2 text-xs border border-slate-200">
                      <span className="text-slate-700 font-medium">
                        1 {primaryUomName} = {row.conversion_ratio} {uom?.short_name || uom?.unit_name || `UOM #${row.uom_id}`}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-destructive hover:bg-red-50"
                        onClick={() =>
                          handleSkuFieldChangeAttempt("Alternate UOM", "uom", () =>
                            setSkuDetailsForm((prev) => syncAdditionalUoms((prev.additional_uoms || []).filter((_: any, i: number) => i !== idx), prev))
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
            {showAdditionalUomSection ? (
              <div className="bg-white rounded-lg p-3.5 border border-slate-200 space-y-3.5">
                <div className="space-y-1.5 min-w-0">
                  <Label htmlFor="fg_new_additional_uom_ratio" className="text-xs font-semibold text-slate-800">Additional UOM</Label>
                  <p className="text-[11px] text-slate-500">
                    Pick an Additional UOM and enter how much of it equals 1 <span className="font-semibold text-slate-700">{primaryUomName}</span> (the Primary UOM). Example: 1 {primaryUomName} = 1000 Kilograms.
                  </p>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-700 shrink-0 whitespace-nowrap">1 {primaryUomName}</span>
                    <span className="text-xs font-semibold text-slate-400 shrink-0">=</span>
                    <Input
                      id="fg_new_additional_uom_ratio"
                      type="number"
                      min={0}
                      className="text-xs w-28 shrink-0"
                      value={newAdditionalUom.conversion_ratio}
                      onChange={(e) => {
                        const val = e.target.value
                        handleSkuFieldChangeAttempt("Alternate UOM", "uom", () =>
                          setNewAdditionalUom((prev) => ({ ...prev, conversion_ratio: val }))
                        )
                      }}
                      placeholder="e.g. 1000"
                    />
                    <Select
                      value={newAdditionalUom.uom_id}
                      onValueChange={(val) =>
                        handleSkuFieldChangeAttempt("Alternate UOM", "uom", () =>
                          setNewAdditionalUom((prev) => ({ ...prev, uom_id: val }))
                        )
                      }
                    >
                      <SelectTrigger id="fg_new_additional_uom_id" className="w-full text-xs">
                        <SelectValue placeholder="Select Additional UOM" />
                      </SelectTrigger>
                      <SelectContent>
                        {unitOptions.map((u: any) => (
                          <SelectItem key={u.id} value={String(u.id)}>{formatUnitOption(u)}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {openQuickAdd && (
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="shrink-0 h-9 w-9"
                        onClick={() => openQuickAdd('unit', (id) => setNewAdditionalUom((prev) => ({ ...prev, uom_id: String(id) })))}
                      >
                        <Plus className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="text-xs"
                    onClick={() => {
                      setNewAdditionalUom({ uom_id: '', conversion_ratio: '' })
                      setShowAdditionalUomSection(false)
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="text-xs"
                    onClick={() => {
                      if (!newAdditionalUom.uom_id || !newAdditionalUom.conversion_ratio || Number(newAdditionalUom.conversion_ratio) <= 0) {
                        toast({ title: "Error", description: "Enter a positive quantity and select the Additional UOM", variant: "destructive" })
                        return
                      }
                      handleSkuFieldChangeAttempt("Alternate UOM", "uom", () =>
                        setSkuDetailsForm((prev) =>
                          syncAdditionalUoms(
                            [...(prev.additional_uoms || []), { uom_id: newAdditionalUom.uom_id, conversion_ratio: newAdditionalUom.conversion_ratio }],
                            prev
                          )
                        )
                      )
                      setNewAdditionalUom({ uom_id: '', conversion_ratio: '' })
                      setShowAdditionalUomSection(false)
                    }}
                  >
                    Add
                  </Button>
                </div>
              </div>
            ) : (
              <Button type="button" variant="outline" size="sm" className="w-fit text-xs" onClick={() => setShowAdditionalUomSection(true)}>
                <Plus className="h-3.5 w-3.5 mr-1" /> Add Another Additional UOM
              </Button>
            )}
          </div>
        ) : (
          <Button type="button" variant="outline" size="sm" className="w-fit text-xs" onClick={() => setShowAdditionalUomSection(true)}>
            <Plus className="h-3.5 w-3.5 mr-1" /> Add Additional UOM
          </Button>
        )}
      </div>

      {/* 3. Manufacturing & Weights */}
      <div className="border-t border-slate-200 pt-4 space-y-3">
        <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
          <Label className="text-slate-900 font-bold text-base flex items-center gap-2">
            <Scale className="h-4.5 w-4.5 text-blue-600" />
            <span>Manufacturing & Weights</span>
          </Label>
          <SkuSectionalHistoryTable
              section="weights"
              skuId={editingItem?.id}
              skuName={skuDetailsForm.sku_name}
              title="Weights & Filling History"
              onOpenView={handleOpenEffectiveDatesView(openHistoryView)}
            />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {showSfgLink && (
            <div className="space-y-1.5 min-w-0">
              <Label htmlFor="semi_finished_good_id" className="text-xs font-semibold text-slate-800">
                Semi-Finished Good (link)
              </Label>
              <Combobox
                options={semiFinishedGoodOptions.map((s: any) => ({ value: String(s.id), label: s.name }))}
                value={skuDetailsForm.semi_finished_good_id ? String(skuDetailsForm.semi_finished_good_id) : ""}
                onValueChange={(val) =>
                  handleSkuFieldChangeAttempt("Semi-Finished Good", "weights", () => {
                    const sfg = semiFinishedGoodOptions.find((s: any) => String(s.id) === String(val))
                    setSkuDetailsForm((prev) =>
                      sfg ? withSemiFinishedGood(prev, sfg, unitOptions) : { ...prev, semi_finished_good_id: null }
                    )
                  })
                }
                placeholder="Select Semi-Finished Good (optional)"
                searchPlaceholder="Search Semi-Finished Goods..."
              />
              <p className="text-[11px] text-slate-500 mt-1">
                When linked, Oil Filling, Filling Units, Converted Kg and Packing Weight per Primary UOM come from the Semi-Finished Good master. To change them, edit the Semi-Finished Good and select it again here.
              </p>
            </div>
          )}
          <div className="space-y-1.5 min-w-0">
            <Label htmlFor="oil_tag_id" className="text-xs font-semibold text-slate-800">
              Oil Tag
            </Label>
            <Select
              value={skuDetailsForm.oil_tag_id ? String(skuDetailsForm.oil_tag_id) : ''}
              onValueChange={(val) =>
                handleSkuFieldChangeAttempt("Oil Tag", "weights", () =>
                  setSkuDetailsForm((prev) => ({ ...prev, oil_tag_id: val }))
                )
              }
            >
              <SelectTrigger className="w-full text-xs">
                <SelectValue placeholder="Select oil tag" />
              </SelectTrigger>
              <SelectContent>
                {oilTagsList
                  .filter((t: any) => !t.status || t.status === "Active")
                  .map((r: any) => (
                    <SelectItem key={r.id} value={String(r.id)}>
                      {r.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5 min-w-0">
            <Label htmlFor="oil_type_id" className="text-xs font-semibold text-slate-800">
              Oil Type
            </Label>
            <ReferenceLookupSelect
              type="oil_type"
              valueKey="id"
              value={skuDetailsForm.oil_type_id ? String(skuDetailsForm.oil_type_id) : ""}
              onValueChange={(val) =>
                handleSkuFieldChangeAttempt("Oil Type", "weights", () =>
                  setSkuDetailsForm((prev) => ({ ...prev, oil_type_id: val || null }))
                )
              }
              placeholder="Select oil type..."
              searchPlaceholder="Search oil type..."
              emptyText="No oil types found."
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="oil_filling_per_unit" className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
              Oil Filling per Unit
            </Label>
            <Input
              id="oil_filling_per_unit"
              type="number"
              value={skuDetailsForm.oil_filling_per_unit || ''}
              onChange={(e) => {
                const val = e.target.value
                handleSkuFieldChangeAttempt("Oil Filling per Unit", "weights", () =>
                  setSkuDetailsForm((prev) => withComputedSkuWeights({ ...prev, oil_filling_per_unit: val }))
                )
              }}
              placeholder="0.00"
              readOnly={sfgLinked}
              className={`text-xs font-medium ${sfgLinked ? "bg-slate-100 text-slate-500 cursor-not-allowed" : ""}`}
            />
          </div>
          <div className="space-y-1.5 min-w-0">
            <Label htmlFor="filling_units" className="text-xs font-semibold text-slate-800">
              Filling Units
            </Label>
            <Select
              value={skuDetailsForm.filling_units || ''}
              disabled={sfgLinked}
              onValueChange={(val) =>
                handleSkuFieldChangeAttempt("Filling Units", "weights", () =>
                  setSkuDetailsForm((prev) => ({ ...prev, filling_units: val }))
                )
              }
            >
              <SelectTrigger id="filling_units" className={`w-full text-xs ${sfgLinked ? "bg-slate-100 text-slate-500 cursor-not-allowed" : ""}`}>
                <SelectValue placeholder="Select filling unit" />
              </SelectTrigger>
              <SelectContent>
                {unitOptions.map((u: any) => (
                  <SelectItem key={u.id} value={u.unit_name}>{formatUnitOption(u)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="converted_kg" className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
              Converted Kg
            </Label>
            <Input
              id="converted_kg"
              type="number"
              value={skuDetailsForm.converted_kg || ''}
              onChange={(e) => {
                const val = e.target.value
                handleSkuFieldChangeAttempt("Converted Kg", "weights", () =>
                  setSkuDetailsForm((prev) => withComputedSkuWeights({ ...prev, converted_kg: val }))
                )
              }}
              placeholder="0.00"
              readOnly={sfgLinked}
              className={`text-xs font-medium ${sfgLinked ? "bg-slate-100 text-slate-500 cursor-not-allowed" : ""}`}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="packing_weight_per_main_unit" className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
              Packing Weight per Primary UOM
            </Label>
            <Input
              id="packing_weight_per_main_unit"
              type="number"
              value={skuDetailsForm.packing_weight_per_main_unit || ''}
              onChange={(e) => {
                const val = e.target.value
                handleSkuFieldChangeAttempt("Packing Weight per Main Unit", "weights", () =>
                  setSkuDetailsForm((prev) => withComputedSkuWeights({ ...prev, packing_weight_per_main_unit: val }))
                )
              }}
              placeholder="0.00"
              readOnly={sfgLinked}
              className={`text-xs font-medium ${sfgLinked ? "bg-slate-100 text-slate-500 cursor-not-allowed" : ""}`}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="weight_difference" className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
              Weight Difference
              <AutoBadge />
            </Label>
            <Input
              id="weight_difference"
              type="number"
              value={skuDetailsForm.weight_difference || ''}
              onChange={() => {}}
              placeholder="0.00"
              readOnly={true}
              className={`text-xs font-medium ${true ? "bg-slate-100 text-slate-500 cursor-not-allowed" : ""}`}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sku_weight" className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
              SKU Weight
              <AutoBadge />
            </Label>
            <Input
              id="sku_weight"
              type="number"
              value={skuDetailsForm.sku_weight || ''}
              onChange={() => {}}
              placeholder="0.00"
              readOnly={true}
              className={`text-xs font-medium ${true ? "bg-slate-100 text-slate-500 cursor-not-allowed" : ""}`}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="packing_weight" className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
              Total Packing Weight
              <AutoBadge />
            </Label>
            <Input
              id="packing_weight"
              type="number"
              value={skuDetailsForm.packing_weight || ''}
              onChange={() => {}}
              placeholder="0.00"
              readOnly={true}
              className={`text-xs font-medium ${true ? "bg-slate-100 text-slate-500 cursor-not-allowed" : ""}`}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gross_weight" className="text-xs font-semibold text-slate-800">
              Gross Weight
            </Label>
            <Input
              id="gross_weight"
              type="number"
              className="text-xs font-medium"
              value={skuDetailsForm.gross_weight || ''}
              onChange={(e) =>
                handleSkuFieldChangeAttempt("Gross Weight", "weights", () =>
                  setSkuDetailsForm((prev) => ({ ...prev, gross_weight: e.target.value }))
                )
              }
              placeholder="0.00"
            />
          </div>
        </div>
        <p className="text-[11px] text-slate-500 flex items-center gap-1 -mt-1">
          <Info className="h-3 w-3 text-slate-400 shrink-0" />
          <span>Weight Difference = Converted Kg - Packing Weight per Primary UOM. SKU Weight = Converted Kg x No.s per Primary UOM. Total Packing Weight = Packing Weight per Primary UOM x No.s per Primary UOM. Gross Weight is entered manually.</span>
        </p>
      </div>

      {/* 4. Tax & Classification */}
      <div className="border-t border-slate-200 pt-4 space-y-3">
        <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
          <Label className="text-slate-900 font-bold text-base flex items-center gap-2">
            <Receipt className="h-4.5 w-4.5 text-blue-600" />
            <span>Tax & Classification</span>
          </Label>
          <SkuSectionalHistoryTable
              section="tax"
              skuId={editingItem?.id}
              skuName={skuDetailsForm.sku_name}
              title="Tax Details History"
              onOpenView={handleOpenEffectiveDatesView(openHistoryView)}
            />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5 min-w-0">
            <Label htmlFor="stock_category_id" className="text-xs font-semibold text-slate-800">
              Stock Category
            </Label>
            <ReferenceLookupSelect
              type="stock_category"
              valueKey="id"
              value={skuDetailsForm.stock_category_id ? String(skuDetailsForm.stock_category_id) : ''}
              onValueChange={(val) =>
                handleSkuFieldChangeAttempt("Stock Category", "tax", () =>
                  setSkuDetailsForm((prev) => ({ ...prev, stock_category_id: val }))
                )
              }
              placeholder="Select stock category"
            />
          </div>
          <div className="space-y-1.5 min-w-0">
            <Label htmlFor="type_of_supply" className="text-xs font-semibold text-slate-800">
              Type of Supply
            </Label>
            <Select
              value={skuDetailsForm.type_of_supply || ''}
              onValueChange={(val) =>
                handleSkuFieldChangeAttempt("Type of Supply", "tax", () =>
                  setSkuDetailsForm((prev) => ({ ...prev, type_of_supply: val }))
                )
              }
            >
              <SelectTrigger className="w-full text-xs">
                <SelectValue placeholder="Select type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Goods">Goods</SelectItem>
                <SelectItem value="Services">Services</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5 min-w-0">
            <Label htmlFor="gst_rate_id" className="text-xs font-semibold text-slate-800">
              GST Rate
            </Label>
            <ReferenceLookupSelect
              type="gst_rate"
              valueKey="id"
              value={skuDetailsForm.gst_rate_id ? String(skuDetailsForm.gst_rate_id) : ''}
              formatLabel={(r) => (r.rate != null ? `${r.rate}%` : r.name)}
              onValueChange={(val) =>
                handleSkuFieldChangeAttempt("GST Rate", "tax", () =>
                  setSkuDetailsForm((prev) => ({ ...prev, gst_rate_id: val }))
                )
              }
              placeholder="Select GST rate"
            />
          </div>

          {skuDetailsForm.type_of_supply === 'Services' ? (
            <div className="space-y-1.5 min-w-0">
              <Label htmlFor="sac_code_id" className="text-xs font-semibold text-slate-800">
                SAC Code
              </Label>
              <ReferenceLookupSelect
                type="sac_code"
                valueKey="id"
                value={skuDetailsForm.sac_code_id ? String(skuDetailsForm.sac_code_id) : ''}
                formatLabel={(r) => `${r.code} – ${r.description || r.name}`}
                onValueChange={(val) =>
                  handleSkuFieldChangeAttempt("SAC Code", "tax", () =>
                    setSkuDetailsForm((prev) => ({ ...prev, sac_code_id: val }))
                  )
                }
                placeholder="Select SAC code"
              />
            </div>
          ) : (
            <div className="space-y-1.5 min-w-0">
              <Label htmlFor="hsn_code_id" className="text-xs font-semibold text-slate-800">
                HSN Code
              </Label>
              <ReferenceLookupSelect
                type="hsn_code"
                valueKey="id"
                value={skuDetailsForm.hsn_code_id ? String(skuDetailsForm.hsn_code_id) : ''}
                formatLabel={(r) => `${r.code} – ${r.description || r.name}`}
                onValueChange={(val) =>
                  handleSkuFieldChangeAttempt("HSN Code", "tax", () =>
                    setSkuDetailsForm((prev) => ({ ...prev, hsn_code_id: val }))
                  )
                }
                placeholder="Select HSN code"
              />
            </div>
          )}
        </div>
      </div>

      {/* 5. Opening Stock by Depot */}
      {activeDepots.length > 0 && (
        <div className="border-t border-slate-200 pt-4 space-y-3">
          <div className="pb-2 border-b border-slate-200 space-y-1.5">
            {/* Top row: Heading + W.E.F on left, Depot History button on right (Exact same line & baseline) */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Label className="text-slate-900 font-bold text-base flex items-center gap-2 leading-none">
                  <Warehouse className="h-4.5 w-4.5 text-blue-600 shrink-0" />
                  <span>Opening Stock by Depot</span>
                </Label>
              </div>

              <SkuSectionalHistoryTable
                  section="depots"
                  skuId={editingItem?.id}
                  skuName={skuDetailsForm.sku_name}
                  title="Depot History"
                  onOpenView={handleOpenEffectiveDatesView(openHistoryView)}
                />
            </div>

            {/* Sub-row: Total Opening Qty positioned neatly underneath */}
            <div className="flex justify-end">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-blue-50/80 border border-blue-200/80">
                <span className="text-[11px] font-medium text-slate-600">Total Opening Qty:</span>
                <span className="text-xs font-bold text-blue-700">{totalOpeningQty.toLocaleString()}</span>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="opening_stock_wef_date" className="text-xs font-semibold text-slate-800">W.E.F. Date</Label>
            <Input
              id="opening_stock_wef_date"
              type="date"
              className="text-xs font-medium"
              value={(skuDetailsForm as any).opening_stock_wef_date ? String((skuDetailsForm as any).opening_stock_wef_date).slice(0, 10) : ""}
              onChange={(e) => setSkuDetailsForm((prev: any) => ({ ...prev, opening_stock_wef_date: e.target.value }))}
            />
          </div>

          <div className="grid grid-cols-1 gap-3.5 pt-1">
            {sortDepotsBanariFirst(activeDepots).map((depot: any) => {
              const qtyVal = openingStockByDepot[depot.depot_name] ?? ''

              return (
                <div key={depot.depot_id || depot.id} className="space-y-1.5 min-w-0">
                  <Label htmlFor={`depot_${depot.depot_id || depot.id}`} className="text-xs font-semibold text-slate-800 truncate block">
                    {depot.depot_name}
                  </Label>
                  <Input
                    id={`depot_${depot.depot_id || depot.id}`}
                    type="number"
                    className="text-xs font-medium"
                    placeholder="0"
                    min="0"
                    value={qtyVal}
                    onChange={(e) => {
                      const val = e.target.value
                      handleSkuFieldChangeAttempt(
                        `Opening Stock - ${depot.depot_name}`,
                        "depots",
                        () => setOpeningStockByDepot((prev) => ({ ...prev, [depot.depot_name]: val }))
                      )
                    }}
                  />
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* 6. Accounting & Settings */}
      <div className="border-t border-slate-200 pt-4 space-y-3">
        <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
          <Label className="text-slate-900 font-bold text-base flex items-center gap-2">
            <Landmark className="h-4.5 w-4.5 text-blue-600" />
            <span>Accounting & Settings</span>
          </Label>
          <SkuSectionalHistoryTable
              section="accounting"
              skuId={editingItem?.id}
              skuName={skuDetailsForm.sku_name}
              title="Accounting & Settings History"
              onOpenView={handleOpenEffectiveDatesView(openHistoryView)}
            />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div className="space-y-1.5 min-w-0">
          <Label htmlFor="sku_default_accounting_ledger_id" className="text-xs font-semibold text-slate-800">
            Default Accounting Ledger
          </Label>
          <div className="flex items-center gap-2">
            <Select
              value={skuDetailsForm.default_accounting_ledger_id ? String(skuDetailsForm.default_accounting_ledger_id) : ''}
              onValueChange={(val) =>
                handleSkuFieldChangeAttempt("Default Accounting Ledger", "accounting", () =>
                  setSkuDetailsForm((prev) => ({ ...prev, default_accounting_ledger_id: val }))
                )
              }
            >
              <SelectTrigger id="sku_default_accounting_ledger_id" className="w-full text-xs">
                <SelectValue placeholder="Select ledger" />
              </SelectTrigger>
              <SelectContent>
                {ledgerOptions.map((l: any) => (
                  <SelectItem key={l.id} value={String(l.id)}>{l.ledger_name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {openQuickAdd && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="shrink-0 h-9 w-9"
                onClick={() =>
                  openQuickAdd('ledger', (id) =>
                    setSkuDetailsForm((prev) => ({ ...prev, default_accounting_ledger_id: String(id) }))
                  )
                }
              >
                <Plus className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>

          <div className="space-y-1.5">
            <Label htmlFor="sku_status" className="text-xs font-semibold text-slate-800">
              Status
            </Label>
            <Select
              value={skuDetailsForm.status || 'Active'}
              onValueChange={(val) =>
                handleSkuFieldChangeAttempt("Status", "accounting", () =>
                  setSkuDetailsForm((prev) => ({ ...prev, status: val }))
                )
              }
            >
              <SelectTrigger className="w-full text-xs">
                <SelectValue placeholder="Select status" />
              </SelectTrigger>
              <SelectContent>
                {STATUS_OPTIONS.map((opt) => (
                  <SelectItem key={opt} value={opt}>
                    {opt}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Checkbox
            id="sku_batch_tracking_enabled"
            checked={!!skuDetailsForm.batch_tracking_enabled}
            onCheckedChange={(checked) =>
              handleSkuFieldChangeAttempt("Batch Tracking Enabled", "accounting", () =>
                setSkuDetailsForm((prev) => ({ ...prev, batch_tracking_enabled: checked === true }))
              )
            }
          />
          <Label htmlFor="sku_batch_tracking_enabled" className="cursor-pointer text-xs font-semibold text-slate-800">
            Enable batch tracking for this item
          </Label>
        </div>
      </div>
    </div>
  )
}
