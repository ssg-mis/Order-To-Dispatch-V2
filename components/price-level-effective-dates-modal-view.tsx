"use client"

import { useState, useMemo, useEffect, useRef } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowLeft,
  Calendar,
  Clock,
  User,
  Loader2,
  FileText,
  Plus,
  Save,
  X,
  Trash2,
  Edit,
  Lock,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Combobox } from "@/components/ui/combobox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { masterHistoryApi, priceLevelApi } from "@/lib/api-service"
import { HistoryPendingBanner } from "@/components/masters/HistoryPendingBanner"
import {
  invalidateMasterHistoryAndLocks,
  submitHistoryVersion,
  submitHistoryVersionDelete,
  useHistoryLockStatus,
} from "@/lib/history-version-submit"
import { useDraftHistoryRows, computeMergedDraftMasterData } from "@/lib/draft-history-store"
import { useToast } from "@/hooks/use-toast"
import { fmtDate, fmtDateTime, fmtHistoryAmount } from "@/lib/table-format"
import {
  canonicalPriceFieldName,
  findSkuFromOptions,
  getSkuMainUom,
  toSkuComboboxOptions,
} from "@/lib/sku-option-utils"

const HEADER_COLUMNS = ["Price Level Code", "Effective Date", "Status"] as const
const HEADER_SET = new Set<string>(HEADER_COLUMNS)
const TABLE_COLUMNS = [...HEADER_COLUMNS, "Finished Goods Prices"] as const
const PREVIEW_ITEM_LIMIT = 4

// Display-only: ISO dates (yyyy-mm-dd[...]) shown as dd/mm/yyyy; other text untouched.
const dispVal = (v: any): any =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/.test(v.trim()) ? fmtDate(v.trim().slice(0, 10)) : v
const isDateLabel = (l: string) => /(valid|upto|w\.e\.f|effective date|expiry)/i.test(l)

interface PriceLevelEffectiveDatesModalViewProps {
  priceLevelId: number
  priceLevelCode: string
  priceLevelForm?: Record<string, any>
  targetFieldName?: string
  skuOptions?: any[]
  onBack: () => void
  onPriceLevelUpdated?: (data: any) => void
}

export function PriceLevelEffectiveDatesModalView({
  priceLevelId,
  priceLevelCode,
  priceLevelForm = {},
  targetFieldName,
  skuOptions = [],
  onBack,
  onPriceLevelUpdated,
}: PriceLevelEffectiveDatesModalViewProps) {
  useEffect(() => {
    const container = document.querySelector('[data-slot="dialog-content"]') || document.querySelector(".overflow-y-auto")
    if (container) {
      setTimeout(() => {
        container.scrollTop = 0
      }, 10)
    }
  }, [])

  const queryClient = useQueryClient()
  const { toast } = useToast()

  const getTodayStr = () => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
  }

  const getSkuLabel = (skuId: any) => {
    if (!skuId) return "—"
    const found = findSkuFromOptions(skuOptions, skuId)
    return found ? found.sku_name || `SKU #${skuId}` : `SKU #${skuId}`
  }

  const [isAdding, setIsAdding] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [itemDraft, setItemDraft] = useState({ sku_id: "", price: "" })
  const [editingVersion, setEditingVersion] = useState<{ ids: number[]; wefDate: string } | null>(null)
  const [expandedVersions, setExpandedVersions] = useState<Record<string, boolean>>({})
  const wefDateInputRef = useRef<HTMLInputElement | null>(null)

  const getInitialFormState = () => ({
    wefDate: getTodayStr(),
    status: priceLevelForm.status || "Active",
    effective_date: priceLevelForm.effective_date?.split("T")[0] || "",
    items: (priceLevelForm.items || []).map((it: any) => ({ sku_id: String(it.sku_id), price: String(it.price ?? "") })),
  })

  const [newVersionForm, setNewVersionForm] = useState<Record<string, any>>(getInitialFormState)

  useEffect(() => {
    setNewVersionForm(getInitialFormState())
    setItemDraft({ sku_id: "", price: "" })
  }, [priceLevelForm])

  useEffect(() => {
    if (isAdding && wefDateInputRef.current) {
      setTimeout(() => {
        wefDateInputRef.current?.focus()
      }, 100)
    }
  }, [isAdding])

  const { data: historyData, isLoading, refetch } = useQuery({
    queryKey: ["price-level-history-modal", priceLevelId],
    queryFn: async () => {
      if (!priceLevelId) return []
      const res = await masterHistoryApi.getHistory("price_levels", priceLevelId)
      if (res?.success && Array.isArray(res.data)) {
        return res.data.map((item: any) => ({
          ...item,
          wefDate: item.applicableFrom || item.wef_date || item.createdAt,
        }))
      }
      return []
    },
    enabled: !!priceLevelId,
    staleTime: 0,
    refetchOnMount: "always",
  })

  const draftRows = useDraftHistoryRows("price_levels", "default")

  const rawItems = useMemo(() => {
    const source = priceLevelId ? historyData || [] : draftRows
    return source
      .filter(
        (item: any) =>
          typeof item.fieldName === "string" &&
          (HEADER_SET.has(item.fieldName) || item.fieldName.startsWith("Price - "))
      )
      .map((item: any) => ({
        ...item,
        canonicalFieldName: item.fieldName.startsWith("Price - ")
          ? canonicalPriceFieldName(skuOptions, item.fieldName)
          : item.fieldName,
      }))
  }, [priceLevelId, historyData, draftRows, skuOptions])

  // Build map from canonical "Price - <SKU Name>" -> resolved SKU record (preserves (#id) hits)
  const priceFieldSkuMap = useMemo(() => {
    const map = new Map<string, any>()
    for (const it of priceLevelForm.items || []) {
      const sku = findSkuFromOptions(skuOptions, it.sku_id)
      if (sku) map.set(`Price - ${sku.sku_name || `SKU #${it.sku_id}`}`, sku)
    }
    for (const item of rawItems) {
      if (typeof item.fieldName === "string" && item.fieldName.startsWith("Price - ")) {
        const sku = findSkuFromOptions(skuOptions, item.fieldName)
        if (sku && !map.has(item.canonicalFieldName)) {
          map.set(item.canonicalFieldName, sku)
        }
      }
    }
    return map
  }, [priceLevelForm.items, rawItems, skuOptions])

  // Resolves all active SKU price entries stored in a version snapshot into display rows.
  const getVersionPriceItems = (version: any) => {
    const out: Array<{ key: string; skuName: string; formattedPrice: string; uom: string }> = []
    for (const [key, val] of Object.entries(version.snapshot || {})) {
      if (!key.startsWith("Price - ") || !val || val === "—") continue
      const sku = priceFieldSkuMap.get(key) || findSkuFromOptions(skuOptions, key)
      const skuName = sku?.sku_name || key.replace(/^Price - /, "").replace(/\s*\(#\d+\)\s*$/, "")
      const formattedPrice = String(fmtHistoryAmount(key, val) ?? val)
      const uom = String(sku?.main_uom || getSkuMainUom(skuOptions, key) || "").trim()
      out.push({ key, skuName, formattedPrice, uom })
    }
    return out.sort((a, b) => a.skuName.localeCompare(b.skuName))
  }

  const getSnapshotValue = (version: any, fieldName: string): string => {
    return version.snapshot?.[fieldName] ?? "—"
  }

  const availableAddSkuOptions = useMemo(() => {
    const addedIds = new Set((newVersionForm.items || []).map((it: any) => String(it.sku_id)))
    return toSkuComboboxOptions(skuOptions).filter((opt) => !addedIds.has(opt.value))
  }, [skuOptions, newVersionForm.items])

  const draftUom = useMemo(() => getSkuMainUom(skuOptions, itemDraft.sku_id), [skuOptions, itemDraft.sku_id])

  const groupedVersions = useMemo(() => {
    if (rawItems.length === 0) return []

    const dateMap = new Map<string, any>()

    const sorted = [...rawItems].sort((a: any, b: any) => {
      const dateA = new Date(a.wefDate || 0).getTime()
      const dateB = new Date(b.wefDate || 0).getTime()
      if (dateA !== dateB) return dateA - dateB
      return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
    })

    for (const item of sorted) {
      const rawDateStr = item.wefDate
      let key = "unknown"
      if (rawDateStr) {
        if (typeof rawDateStr === "string" && /^\d{4}-\d{2}-\d{2}/.test(rawDateStr)) {
          key = rawDateStr.slice(0, 10)
        } else {
          const d = new Date(rawDateStr)
          key = !isNaN(d.getTime())
            ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
            : String(rawDateStr).slice(0, 10)
        }
      }

      if (!dateMap.has(key)) {
        dateMap.set(key, {
          wefDate: key,
          changedByName: item.changedByName || "—",
          approvedByName: item.approvedByName || null,
          approvedAt: item.approvedAt || null,
          changes: [],
          ids: [],
        })
      }

      const entry = dateMap.get(key)
      if (item.id && !entry.ids.includes(item.id)) {
        entry.ids.push(item.id)
      }
      if (item.canonicalFieldName) {
        entry.changes.push({
          id: item.id,
          fieldName: item.canonicalFieldName,
          oldValue: item.oldValue,
          newValue: item.newValue,
          changedByName: item.changedByName || "—",
          approvedByName: item.approvedByName || null,
          approvedAt: item.approvedAt || null,
        })
        if (item.changedByName) entry.changedByName = item.changedByName
        if (item.approvedByName) {
          entry.approvedByName = item.approvedByName
          entry.approvedAt = item.approvedAt
        }
        entry.changedAt = item.createdAt || item.updatedAt || item.changedAt || entry.changedAt
      }
    }

    const rows = Array.from(dateMap.values())
    const fieldSnapshot: Record<string, string> = {}
    for (const row of rows) {
      for (const change of row.changes) {
        fieldSnapshot[change.fieldName] = change.newValue || "—"
      }
      row.snapshot = { ...fieldSnapshot }
    }

    rows.sort((a: any, b: any) => new Date(b.wefDate).getTime() - new Date(a.wefDate).getTime())
    return rows
  }, [rawItems])

  const activeRecordId = useMemo(() => {
    if (!groupedVersions || groupedVersions.length === 0) return null
    const todayStr = getTodayStr()
    const activeItem = groupedVersions.find((item: any) => item.wefDate <= todayStr)
    return activeItem ? activeItem.wefDate : null
  }, [groupedVersions])

  const handleSaveNewVersion = async () => {
    if (!newVersionForm.wefDate) {
      toast({ title: "Validation Error", description: "Applicable From Date (W.E.F.) is required", variant: "destructive" })
      return
    }

    try {
      setIsSaving(true)

      const logEntries: Array<{ fieldName: string; oldValue: string; newValue: string }> = [
        {
          fieldName: "Price Level Code",
          oldValue: String(priceLevelForm.price_level_code || "—"),
          newValue: String(priceLevelForm.price_level_code || "—"),
        },
        {
          fieldName: "Status",
          oldValue: String(priceLevelForm.status || "Active"),
          newValue: String(newVersionForm.status || "—"),
        },
        {
          fieldName: "Effective Date",
          oldValue: String(priceLevelForm.effective_date?.split("T")[0] || "—"),
          newValue: String(newVersionForm.effective_date || "—"),
        },
      ]

      const newFieldSet = new Set<string>()
      for (const item of newVersionForm.items || []) {
        const fieldLabel = `Price - ${getSkuLabel(item.sku_id)}`
        newFieldSet.add(fieldLabel)
        const existing = (priceLevelForm.items || []).find((it: any) => String(it.sku_id) === String(item.sku_id))
        logEntries.push({
          fieldName: fieldLabel,
          oldValue: String(existing?.price ?? "—"),
          newValue: String(item.price || "—"),
        })
      }

      // If an SKU existed in previous items/history and was removed in this version, record "—" so snapshot updates accurately
      for (const [col, prevSku] of priceFieldSkuMap.entries()) {
        if (!newFieldSet.has(col)) {
          const existing = prevSku
            ? (priceLevelForm.items || []).find((it: any) => String(it.sku_id) === String(prevSku.id))
            : undefined
          logEntries.push({
            fieldName: col,
            oldValue: String(existing?.price ?? "—"),
            newValue: "—",
          })
        }
      }

      const masterUpdatePayload: Record<string, any> = {
        status: newVersionForm.status,
        effective_date: newVersionForm.effective_date,
        items: newVersionForm.items,
      }

      const deleteOldIds =
        editingVersion && editingVersion.wefDate !== newVersionForm.wefDate && editingVersion.ids.length > 0
          ? editingVersion.ids
          : undefined

      const saveRes = await submitHistoryVersion({
        masterType: "price_levels",
        recordId: priceLevelId,
        applicableFrom: newVersionForm.wefDate,
        entries: logEntries,
        deleteOldIds,
        masterUpdatePayload,
        syncToMaster: true,
      })

      if (!saveRes?.pending) {
        if (priceLevelId) {
          const updated = await priceLevelApi.getById(String(priceLevelId))
          if (updated?.success && updated.data && onPriceLevelUpdated) {
            onPriceLevelUpdated(updated.data)
          }
        } else if (onPriceLevelUpdated) {
          onPriceLevelUpdated(computeMergedDraftMasterData("price_levels", priceLevelForm))
        }
        toast({
          title: saveRes?.draft ? "Draft Version Added" : "Effective Version Saved",
          description: `New Price Level version logged with W.E.F. date ${newVersionForm.wefDate}`,
        })
      }

      setEditingVersion(null)
      setIsAdding(false)
      if (priceLevelId) {
        await invalidateMasterHistoryAndLocks(queryClient, "price_levels", priceLevelId, [
          ["master-price-levels"],
          ["price-level-history-modal", priceLevelId],
          ["price-level-sectional-history"],
        ])
        await refetch()
      }
    } catch (err: any) {
      await invalidateMasterHistoryAndLocks(queryClient, "price_levels", priceLevelId)
      toast({
        title: "Failed to Save Version",
        description: err.message || "Something went wrong",
        variant: "destructive",
      })
    } finally {
      setIsSaving(false)
    }
  }

  const handleEditVersion = (version: any) => {
    const base = getInitialFormState()
    const status = version.snapshot?.["Status"]
    const effectiveDate = version.snapshot?.["Effective Date"]

    const reconstructedItems: Array<{ sku_id: string; price: string }> = []
    const addedIds = new Set<string>()
    for (const [key, val] of Object.entries(version.snapshot || {})) {
      if (!key.startsWith("Price - ") || !val || val === "—") continue
      const sku = priceFieldSkuMap.get(key) || findSkuFromOptions(skuOptions, key)
      if (sku?.id && !addedIds.has(String(sku.id))) {
        addedIds.add(String(sku.id))
        reconstructedItems.push({ sku_id: String(sku.id), price: String(val) })
      }
    }

    // Fallback for legacy header-only rows that had no price entries yet
    const itemsToLoad =
      reconstructedItems.length > 0
        ? reconstructedItems
        : (priceLevelForm.items || []).map((it: any) => {
            const label = `Price - ${getSkuLabel(it.sku_id)}`
            const snapPrice = version.snapshot?.[label]
            return {
              sku_id: String(it.sku_id),
              price: snapPrice && snapPrice !== "—" ? snapPrice : String(it.price ?? ""),
            }
          })

    setNewVersionForm({
      ...base,
      status: status && status !== "—" ? status : base.status,
      effective_date: effectiveDate && effectiveDate !== "—" ? effectiveDate : base.effective_date,
      items: itemsToLoad,
      wefDate: version.wefDate,
    })

    setEditingVersion({ ids: version.ids || [], wefDate: version.wefDate })
    setIsAdding(true)
    toast({
      title: "Editing Version",
      description: `Loaded the ${version.wefDate} version into the form.`,
    })
  }

  const { lockState, isLocked } = useHistoryLockStatus("price_levels", priceLevelId)

  const handleDeleteVersion = async (ids: number[], wefDate?: string) => {
    if (!confirm("Delete this version? This action cannot be undone.")) return
    if (ids.length === 0) {
      toast({ title: "Removed", description: "Version removed." })
      await refetch()
      return
    }
    try {
      const res = await submitHistoryVersionDelete({
        masterType: "price_levels",
        recordId: priceLevelId,
        ids,
        applicableFrom: wefDate,
      })
      if (!res?.pending) {
        if (!priceLevelId && onPriceLevelUpdated) {
          onPriceLevelUpdated(computeMergedDraftMasterData("price_levels", priceLevelForm))
        }
        toast({ title: "Success", description: "Version deleted successfully." })
      }
      if (priceLevelId) {
        await invalidateMasterHistoryAndLocks(queryClient, "price_levels", priceLevelId, [
          ["master-price-levels"],
          ["price-level-history-modal", priceLevelId],
          ["price-level-sectional-history"],
        ])
        await refetch()
      }
    } catch (err: any) {
      await invalidateMasterHistoryAndLocks(queryClient, "price_levels", priceLevelId)
      toast({ title: "Error", description: err.message || "Failed to delete version.", variant: "destructive" })
    }
  }

  return (
    <div className="w-full min-w-0 max-w-full pb-8 space-y-4 text-slate-800">
      {/* Sticky Back Bar + Title */}
      <div className="sticky -top-6 z-10 -mx-6 -mt-6 space-y-4 border-b border-slate-200 bg-background px-6 pb-4 pt-2">
        <div className="flex items-center justify-between [&>button]:bg-white [&>button]:shadow-sm">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onBack}
            className="h-8 px-2.5 text-xs font-semibold bg-white border-slate-200 hover:bg-slate-100 text-slate-600 hover:text-slate-900 flex items-center gap-1.5 shadow-2xs rounded-md"
          >
            <ArrowLeft className="h-4 w-4" /> Back to Price Level Form
          </Button>
        </div>

        <div className="border-b pb-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Clock className="h-4 w-4 text-blue-600" />
            Price Level Effective-Dated Versions &amp; History
          </h2>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            Price Level: <span className="font-bold text-slate-800">{priceLevelCode || `#${priceLevelId}`}</span>
            {targetFieldName ? (
              <span className="ml-2 text-slate-400">• Focus: {targetFieldName}</span>
            ) : null}
          </p>
        </div>
      </div>

      {/* Action Bar */}
      <div className="mb-4 flex items-center justify-between bg-slate-50 p-2.5 rounded-lg border border-slate-200">
        <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5 uppercase tracking-wider">
          <FileText className="h-3.5 w-3.5 text-blue-600" />
          Price Level History Table
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-[10px] bg-white text-slate-700 border-slate-300">
            {groupedVersions.length} {groupedVersions.length === 1 ? "Version" : "Versions"}
          </Badge>
          <Button
            type="button"
            size="sm"
            disabled={Boolean(priceLevelId) && isLocked && !isAdding}
            className={`h-7 px-2.5 text-xs font-semibold shadow-xs flex items-center gap-1 border-none ${
              isAdding
                ? "bg-slate-600 hover:bg-slate-700 text-white"
                : "bg-emerald-600 hover:bg-emerald-700 text-white"
            }`}
            onClick={() => {
              if (!isAdding) {
                setEditingVersion(null)
                setNewVersionForm(getInitialFormState())
              }
              setIsAdding(!isAdding)
            }}
          >
            {isAdding ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {isAdding ? "Cancel Form" : "Add Effective Date Version"}
          </Button>
        </div>
      </div>

      <HistoryPendingBanner
        masterType="price_levels"
        recordId={priceLevelId}
        lockState={lockState}
        extraInvalidateKeys={[
          ["master-price-levels"],
          ["price-level-history-modal", priceLevelId],
          ["price-level-sectional-history"],
        ]}
      />

      {/* Add / Edit Merged Version Form Panel */}
      {isAdding && (
        <div className="p-4 bg-gradient-to-br from-emerald-50 to-white rounded-2xl border border-emerald-200 shadow-sm space-y-4 animate-in fade-in-50">
          <div className="flex items-center gap-2 border-b border-emerald-200/80 pb-3">
            <span className="flex items-center justify-center h-6 w-6 rounded-full bg-emerald-100 shrink-0">
              <Calendar className="h-3.5 w-3.5 text-emerald-700" />
            </span>
            <span className="text-xs font-bold text-emerald-900 tracking-wide">
              Log New Price Level Version (Applicable From Date)
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-3 text-xs items-start">
            <div className="space-y-1.5">
              <Label className="text-[11px] font-bold text-emerald-700 uppercase tracking-wide">
                Applicable From (W.E.F Date) *
              </Label>
              <Input
                ref={wefDateInputRef}
                type="date"
                autoFocus
                className="h-9 text-xs font-semibold rounded-lg border-emerald-300 shadow-xs bg-white focus-visible:ring-2 focus-visible:ring-emerald-500/30"
                value={newVersionForm.wefDate || ""}
                onChange={(e) => setNewVersionForm((prev) => ({ ...prev, wefDate: e.target.value }))}
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide flex items-center gap-1">
                <Lock className="h-3 w-3 text-slate-400 cursor-not-allowed" />
                Price Level Code
              </Label>
              <div className="cursor-not-allowed">
                <Input
                  readOnly
                  disabled
                  className="h-9 text-xs font-mono bg-slate-100 rounded-lg border-slate-200 pointer-events-none"
                  value={priceLevelForm.price_level_code || ""}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Effective Date</Label>
              <Input
                type="date"
                className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
                value={newVersionForm.effective_date || ""}
                onChange={(e) => setNewVersionForm((prev) => ({ ...prev, effective_date: e.target.value }))}
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Status</Label>
              <Select
                value={newVersionForm.status || "Active"}
                onValueChange={(val) => setNewVersionForm((prev) => ({ ...prev, status: val }))}
              >
                <SelectTrigger className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors">
                  <SelectValue placeholder="Select Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Active">Active</SelectItem>
                  <SelectItem value="Inactive">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/90 p-3.5 bg-slate-50/60 space-y-3 text-xs">
            <p className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">
              Finished Goods Prices
            </p>

            {(newVersionForm.items || []).length > 0 ? (
              <div className="space-y-2">
                {(newVersionForm.items || []).map((item: any, idx: number) => {
                  const uom = getSkuMainUom(skuOptions, item.sku_id)
                  return (
                    <div
                      key={`${item.sku_id}-${idx}`}
                      className="flex items-center gap-2.5 bg-white border border-slate-200 rounded-lg px-3 py-2 shadow-xs"
                    >
                      <span className="flex-1 min-w-0 text-xs font-semibold text-slate-700 truncate">
                        {getSkuLabel(item.sku_id)}
                      </span>
                      <span className="text-xs text-slate-400 shrink-0">₹</span>
                      <Input
                        type="number"
                        step="any"
                        min={0}
                        className="h-8 w-28 text-xs bg-slate-50 rounded-lg border-slate-200 hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors shrink-0"
                        value={item.price}
                        onChange={(e) => {
                          const val = e.target.value
                          setNewVersionForm((prev) => ({
                            ...prev,
                            items: prev.items.map((it: any, i: number) => (i === idx ? { ...it, price: val } : it)),
                          }))
                        }}
                        placeholder="0.00"
                      />
                      {uom && (
                        <span
                          title="Unit of Measurement"
                          className="inline-flex items-center px-2 h-8 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700 shrink-0"
                        >
                          {uom}
                        </span>
                      )}
                      <button
                        type="button"
                        className="h-6 w-6 shrink-0 rounded-full flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                        onClick={() =>
                          setNewVersionForm((prev) => ({
                            ...prev,
                            items: prev.items.filter((_: any, i: number) => i !== idx),
                          }))
                        }
                        title="Remove this SKU from the version"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )
                })}
              </div>
            ) : (
              <p className="text-[11px] text-slate-400 italic">
                No price items in this version yet - add one below.
              </p>
            )}

            <div className="space-y-1.5">
              <Label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
                Add SKU Price to this Version
              </Label>
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <div className="flex-1 min-w-[220px]">
                  <Combobox
                    options={availableAddSkuOptions}
                    value={itemDraft.sku_id}
                    onValueChange={(val) => setItemDraft((prev) => ({ ...prev, sku_id: val }))}
                    placeholder="Select Finished Good"
                    searchPlaceholder="Search active finished good..."
                    emptyText="No active finished good found."
                    className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300"
                  />
                </div>
                <Input
                  type="number"
                  step="any"
                  min={0}
                  className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs w-28 shrink-0 hover:border-emerald-300"
                  placeholder="Price"
                  value={itemDraft.price}
                  onChange={(e) => setItemDraft((prev) => ({ ...prev, price: e.target.value }))}
                />
                {draftUom && (
                  <span
                    title="Unit of Measurement"
                    className="inline-flex items-center px-2.5 h-9 rounded-md bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 shrink-0"
                  >
                    {draftUom}
                  </span>
                )}
                <Button
                  type="button"
                  size="icon"
                  className="h-9 w-9 shrink-0 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
                  onClick={() => {
                    if (!itemDraft.sku_id || !itemDraft.price) {
                      toast({
                        title: "Error",
                        description: "Select a Finished Good and enter a price",
                        variant: "destructive",
                      })
                      return
                    }
                    setNewVersionForm((prev) => ({
                      ...prev,
                      items: [...(prev.items || []), { sku_id: itemDraft.sku_id, price: itemDraft.price }],
                    }))
                    setItemDraft({ sku_id: "", price: "" })
                  }}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-emerald-200/80">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 text-xs font-semibold rounded-lg bg-white border-slate-200 text-slate-700 hover:bg-slate-50 shadow-xs"
              onClick={() => {
                setIsAdding(false)
                setEditingVersion(null)
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={isSaving || isLocked}
              className="h-8 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 shadow-sm transition-colors"
              onClick={handleSaveNewVersion}
            >
              {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              <span>{isSaving ? "Saving..." : "Save Effective Version"}</span>
            </Button>
          </div>
        </div>
      )}

      {/* Unified History Table */}
      {isLoading ? (
        <div className="flex items-center justify-center min-h-[280px] text-xs text-slate-400 gap-2 bg-white rounded-lg border border-slate-200">
          <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
          <span>Loading history versions...</span>
        </div>
      ) : groupedVersions.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 p-8 text-center text-xs text-slate-400 bg-white min-h-[280px] flex items-center justify-center">
          <div>
            No effective-dated versions recorded yet. Click{" "}
            <strong className="text-emerald-700">Add Effective Date Version</strong> above to create one.
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-slate-200 overflow-x-auto shadow-2xs bg-white min-h-[280px]">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-slate-100/90 text-slate-800 font-semibold border-b border-slate-300 text-xs text-center">
                <th className="py-2.5 px-3 whitespace-nowrap bg-amber-50/80 text-slate-900 text-right border-r border-slate-300 w-36 font-bold">
                  Applicable From (W.E.F)
                </th>

                {TABLE_COLUMNS.map((fieldName) => (
                  <th
                    key={fieldName}
                    className={`py-2.5 px-3 border-r border-slate-300 whitespace-nowrap ${
                      isDateLabel(fieldName) ? "text-right" : fieldName === "Finished Goods Prices" ? "text-left min-w-[280px]" : ""
                    }`}
                  >
                    {fieldName === "Price Level Code" ? (
                      <span className="flex items-center justify-center gap-1">
                        <Lock className="h-3 w-3 text-slate-400 shrink-0" />
                        {fieldName}
                      </span>
                    ) : (
                      fieldName
                    )}
                  </th>
                ))}

                <th className="py-2.5 px-3 text-left whitespace-nowrap border-r border-slate-300 w-36">Updated By</th>
                <th className="py-2.5 px-3 text-left whitespace-nowrap border-r border-slate-300 w-36">Approved By</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap w-24">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {groupedVersions.map((version: any, vIdx: number) => {
                const todayStr = getTodayStr()
                const isFuture = version.wefDate > todayStr
                const isActive = version.wefDate === activeRecordId
                const formattedWef = version.wefDate ? fmtDate(version.wefDate) : "—"

                return (
                  <tr
                    key={version.wefDate}
                    className={`transition-colors ${
                      isActive
                        ? "bg-emerald-50/40 font-medium"
                        : isFuture
                        ? "bg-amber-50/30"
                        : vIdx % 2 === 0
                        ? "bg-white"
                        : "bg-slate-50/50"
                    } hover:bg-slate-100/80`}
                  >
                    <td className="py-2 px-3 font-bold text-slate-900 bg-amber-50/50 border-r border-slate-300 whitespace-nowrap text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Calendar className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                        <span className="font-mono text-[11px]">{formattedWef}</span>
                      </div>
                    </td>

                    {TABLE_COLUMNS.map((fieldName) => {
                      if (fieldName === "Finished Goods Prices") {
                        const priceItems = getVersionPriceItems(version)
                        const isExpanded = Boolean(expandedVersions[version.wefDate])
                        const visibleItems = isExpanded ? priceItems : priceItems.slice(0, PREVIEW_ITEM_LIMIT)
                        const hiddenCount = priceItems.length - visibleItems.length

                        return (
                          <td key={fieldName} className="py-2 px-3 border-r border-slate-200 align-top">
                            {priceItems.length === 0 ? (
                              <span className="text-slate-400">—</span>
                            ) : (
                              <div className="space-y-1 min-w-[260px]">
                                {visibleItems.map((it) => (
                                  <div
                                    key={it.key}
                                    className="flex items-center justify-between gap-3 rounded border border-slate-200/80 bg-slate-50/70 px-2 py-1 text-[11px]"
                                  >
                                    <span className="font-medium text-slate-700 truncate">{it.skuName}</span>
                                    <span className="inline-flex items-center gap-1.5 shrink-0 font-semibold text-slate-900">
                                      <span>₹{it.formattedPrice}</span>
                                      {it.uom && (
                                        <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-semibold text-slate-600">
                                          {it.uom}
                                        </span>
                                      )}
                                    </span>
                                  </div>
                                ))}
                                {(hiddenCount > 0 || isExpanded) && priceItems.length > PREVIEW_ITEM_LIMIT && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedVersions((prev) => ({
                                        ...prev,
                                        [version.wefDate]: !isExpanded,
                                      }))
                                    }
                                    className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 hover:underline pt-0.5"
                                  >
                                    {isExpanded ? "Show less" : `+ ${hiddenCount} more SKUs`}
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        )
                      }

                      const rawSnap = getSnapshotValue(version, fieldName)
                      const formatted = dispVal(fmtHistoryAmount(fieldName, rawSnap) ?? rawSnap)

                      return (
                        <td
                          key={fieldName}
                          className={`py-2.5 px-3 border-r border-slate-200 text-slate-700 font-medium whitespace-nowrap ${
                            isDateLabel(fieldName) ? "text-right" : ""
                          }`}
                        >
                          {fieldName === "Price Level Code" ? (
                            <span className="flex items-center gap-1.5">
                              <Lock className="h-3 w-3 text-slate-400 shrink-0" />
                              <span className="font-mono text-[11px] text-slate-600">{formatted}</span>
                            </span>
                          ) : (
                            formatted
                          )}
                        </td>
                      )
                    })}

                    <td className="py-2.5 px-3 text-left border-r border-slate-200 whitespace-nowrap text-[11px] text-slate-600">
                      <div className="flex items-center justify-start gap-1 font-medium">
                        <User className="h-3 w-3 text-slate-400" />
                        <span>{version.changedByName}</span>
                      </div>
                      <div className="pl-4 text-[10px] text-slate-400 font-normal">{fmtDateTime(version.changedAt)}</div>
                    </td>

                    <td className="py-2.5 px-3 text-left border-r border-slate-200 whitespace-nowrap text-[11px] text-slate-600">
                      {version.approvedByName ? (
                        <>
                          <div className="flex items-center justify-start gap-1 font-medium">
                            <User className="h-3 w-3 text-slate-400" />
                            <span>{version.approvedByName}</span>
                          </div>
                          {version.approvedAt && (
                            <div className="text-[10px] text-slate-400 font-normal pl-4">
                              {new Date(version.approvedAt)
                                .toLocaleString("en-IN", {
                                  day: "numeric",
                                  month: "short",
                                  year: "numeric",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })
                                .replace(",", "")}
                            </div>
                          )}
                        </>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

                    <td className="py-2.5 px-3 text-center whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={isLocked}
                          className="h-7 w-7 text-slate-600 hover:text-blue-600 hover:bg-blue-50"
                          onClick={() => handleEditVersion(version)}
                          title="Edit this version"
                        >
                          <Edit className="h-3.5 w-3.5" />
                        </Button>
                        {version.ids && version.ids.length > 0 ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={isLocked}
                            className="h-7 w-7 text-slate-600 hover:text-rose-600 hover:bg-rose-50"
                            onClick={() => handleDeleteVersion(version.ids, version.wefDate)}
                            title="Delete this version"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        ) : (
                          <span className="text-slate-400 text-[11px]">—</span>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
