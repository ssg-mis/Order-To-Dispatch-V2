"use client"

import { useState, useMemo, useEffect, useRef } from "react"
import { sortGroupsSystemFirst } from "@/lib/group-options-sort"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowLeft,
  Calendar,
  Clock,
  User,
  Loader2,
  Layers,
  Plus,
  Save,
  X,
  Trash2,
  Edit,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Combobox } from "@/components/ui/combobox"
import { masterHistoryApi, stockGroupApi } from "@/lib/api-service"
import { HistoryPendingBanner } from "@/components/masters/HistoryPendingBanner"
import { invalidateMasterHistoryAndLocks, submitHistoryVersion, submitHistoryVersionDelete, useHistoryLockStatus } from "@/lib/history-version-submit"
import { useDraftHistoryRows, computeMergedDraftMasterData } from "@/lib/draft-history-store"
import { useToast } from "@/hooks/use-toast"
import { fmtDate, fmtDateTime } from "@/lib/table-format"

// Display-only: render ISO date strings as dd/mm/yyyy (raw values are untouched elsewhere).
const displayVal = (v: any): any =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(v.trim()) ? fmtDate(v.trim()) : v

// This form has no natural sub-sections (Group Name / Under / Status are all
// one flat concern), so it's treated as one section - same pattern used for
// SKU Selling Price/Pricing and Ledger Group Master.
const DEDICATED_COLUMNS = ["Group Name", "Under (Parent Group)", "Status"]

const FIELD_LABEL_TO_KEY: Record<string, string> = {
  "Group Name": "group_name",
  "Under (Parent Group)": "parent_id",
  "Status": "status",
}

interface StockGroupEffectiveDatesModalViewProps {
  stockGroupId: number
  groupName: string
  stockGroupForm?: Record<string, any>
  stockGroupOptionsData?: any[]
  targetFieldName?: string
  onBack: () => void
  onStockGroupUpdated?: (data: any) => void
}

export function StockGroupEffectiveDatesModalView({
  stockGroupId,
  groupName,
  stockGroupForm = {},
  stockGroupOptionsData = [],
  targetFieldName,
  onBack,
  onStockGroupUpdated,
}: StockGroupEffectiveDatesModalViewProps) {

  // Scroll to top on mount for history view
  useEffect(() => {
    const container = document.querySelector('[data-slot="dialog-content"]') || document.querySelector('.overflow-y-auto');
    if (container) {
      setTimeout(() => { container.scrollTop = 0; }, 10);
    }
  }, []);

  const queryClient = useQueryClient()
  const { toast } = useToast()

  const getTodayStr = () => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
  }

  const isSystemRow = !!stockGroupForm.is_system
  const [isAdding, setIsAdding] = useState(!isSystemRow)
  const [isSaving, setIsSaving] = useState(false)
  // Tracks the version currently loaded via "Edit" (its row ids + original
  // W.E.F date) so that saving under a CHANGED date can delete the original
  // rows instead of leaving a stale duplicate version behind at the old date.
  const [editingVersion, setEditingVersion] = useState<{ ids: number[]; wefDate: string } | null>(null)
  const wefDateInputRef = useRef<HTMLInputElement | null>(null)

  const getInitialFormState = () => ({
    wefDate: getTodayStr(),
    group_name: stockGroupForm.group_name || "",
    parent_id: stockGroupForm.parent_id ? String(stockGroupForm.parent_id) : "",
    status: stockGroupForm.status || "Active",
  })

  const [newVersionForm, setNewVersionForm] = useState<Record<string, any>>(getInitialFormState())

  useEffect(() => {
    setNewVersionForm(getInitialFormState())
  }, [stockGroupForm])

  useEffect(() => {
    if (isAdding && wefDateInputRef.current) {
      setTimeout(() => wefDateInputRef.current?.focus(), 100)
    }
  }, [isAdding])

  const { data: historyData, isLoading, refetch } = useQuery({
    queryKey: ["stock-group-history-modal", stockGroupId],
    queryFn: async () => {
      if (!stockGroupId) return []
      const res = await masterHistoryApi.getHistory("stock_groups", stockGroupId)
      if (res?.success && Array.isArray(res.data)) {
        return res.data.map((item: any) => ({
          ...item,
          wefDate: item.applicableFrom || item.wef_date || item.createdAt,
        }))
      }
      return []
    },
    enabled: !!stockGroupId,
    staleTime: 0,
    refetchOnMount: "always",
  })

  // "Under (Parent Group)" is a reference field - logged as "Readable Label
  // (#id)" so a historical version can restore the exact original selection
  // instead of re-matching by name (same trick used for Vehicle/Driver/Transport/Ledger Group).
  const getParentGroupLabel = (id: any) => {
    if (!id) return "—"
    const found = stockGroupOptionsData.find((g: any) => String(g.id) === String(id))
    return found ? `${found.group_name} (#${found.id})` : id
  }

  const parseIdFromLabel = (label: string): string | null => {
    if (!label) return null
    const match = label.match(/\(#(\d+)\)/)
    return match ? match[1] : null
  }

  const getSnapshotValue = (version: any, fieldName: string): string => {
    const raw = version.snapshot?.[fieldName] ?? "—"
    return displayVal(typeof raw === "string" ? raw.replace(/\s*\(#\d+\)/g, "") : raw)
  }

  const draftRows = useDraftHistoryRows("stock_groups", "default")
  const rawItems = (stockGroupId ? (historyData || []) : draftRows).filter((item: any) => DEDICATED_COLUMNS.includes(item.fieldName))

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
        dateMap.set(key, { wefDate: key, changedByName: item.changedByName || "—", approvedByName: item.approvedByName || null, approvedAt: item.approvedAt || null, changedAt: item.createdAt || item.updatedAt || item.changedAt, changes: [], ids: [] })
      }

      const entry = dateMap.get(key)
      if (item.id && !entry.ids.includes(item.id)) entry.ids.push(item.id)
      if (item.fieldName) {
        entry.changes.push({ id: item.id, fieldName: item.fieldName, oldValue: item.oldValue, newValue: item.newValue })
        if (item.changedByName) entry.changedByName = item.changedByName
        if (item.approvedByName) { entry.approvedByName = item.approvedByName; entry.approvedAt = item.approvedAt }
        { const ts = item.createdAt || item.updatedAt || item.changedAt; if (ts) entry.changedAt = ts }
      }
    }

    const rows = Array.from(dateMap.values())
    const fieldSnapshot: Record<string, string> = {}
    for (const row of rows) {
      for (const change of row.changes) fieldSnapshot[change.fieldName] = change.newValue || "—"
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

  const { lockState, isLocked } = useHistoryLockStatus("stock_groups", stockGroupId)

  const handleSaveNewVersion = async () => {
    if (!newVersionForm.wefDate) {
      toast({ title: "Validation Error", description: "Applicable From Date (W.E.F.) is required", variant: "destructive" })
      return
    }
    if (!newVersionForm.group_name?.trim()) {
      toast({ title: "Validation Error", description: "Group Name is required", variant: "destructive" })
      return
    }

    try {
      setIsSaving(true)

      const logEntries = DEDICATED_COLUMNS.map((label) => {
        const key = FIELD_LABEL_TO_KEY[label]
        const isRef = key === "parent_id"
        const oldValue = isRef ? getParentGroupLabel(stockGroupForm[key]) : (stockGroupForm[key] ?? "—")
        const newValue = isRef ? getParentGroupLabel(newVersionForm[key]) : (newVersionForm[key] || "—")
        return { fieldName: label, oldValue: String(oldValue), newValue: String(newValue) }
      })

      const todayStr = getTodayStr()
      const masterUpdatePayload: Record<string, any> | undefined =
        Boolean(newVersionForm.wefDate)
          ? {
              group_name: newVersionForm.group_name,
              parent_id: newVersionForm.parent_id ? parseInt(newVersionForm.parent_id, 10) : null,
              status: newVersionForm.status,
            }
          : undefined

      const deleteOldIds =
        editingVersion && editingVersion.wefDate !== newVersionForm.wefDate && editingVersion.ids.length > 0
          ? editingVersion.ids
          : undefined

      const saveRes = await submitHistoryVersion({
        masterType: "stock_groups",
        recordId: stockGroupId,
        applicableFrom: newVersionForm.wefDate,
        entries: logEntries,
        deleteOldIds,
        masterUpdatePayload,
        syncToMaster: Boolean(masterUpdatePayload),
      })

      if (!saveRes?.pending) {
        if (stockGroupId && masterUpdatePayload) {
          const updated = await stockGroupApi.getById(String(stockGroupId))
          if (updated?.success && updated.data && onStockGroupUpdated) {
            onStockGroupUpdated(updated.data)
          }
        }
        if (!stockGroupId && onStockGroupUpdated) {
          onStockGroupUpdated(computeMergedDraftMasterData("stock_groups", stockGroupForm))
        }
        toast({
          title: saveRes?.draft ? "Draft Version Added" : "Effective Version Saved",
          description: `New Stock Group version logged with W.E.F. date ${newVersionForm.wefDate}`,
        })
      }

      setEditingVersion(null)
      setIsAdding(false)
      if (stockGroupId) {
        await invalidateMasterHistoryAndLocks(queryClient, "stock_groups", stockGroupId, [
        ["master-stock-groups"],
        ["stock-group-history-modal", stockGroupId],
        ["stock-group-sectional-history"],
      ])
        await refetch()
      }
    } catch (err: any) {
      await invalidateMasterHistoryAndLocks(queryClient, "stock_groups", stockGroupId)
      toast({ title: "Failed to Save Version", description: err.message || "Something went wrong", variant: "destructive" })
    } finally {
      setIsSaving(false)
    }
  }

  const handleEditVersion = (version: any) => {
    const base = getInitialFormState()
    const overrides: Record<string, any> = {}
    const snap = version.snapshot || {}

    DEDICATED_COLUMNS.forEach((label) => {
      const key = FIELD_LABEL_TO_KEY[label]
      const loggedValue = snap[label]
      if (loggedValue === undefined || loggedValue === "—") return

      if (key === "parent_id") {
        const id = parseIdFromLabel(loggedValue)
        if (id) overrides[key] = id
      } else {
        overrides[key] = loggedValue
      }
    })

    setNewVersionForm({ ...base, ...overrides, wefDate: version.wefDate })
    setEditingVersion({ ids: version.ids || [], wefDate: version.wefDate })
    setIsAdding(true)
    toast({ title: "Editing Version", description: `Loaded the ${version.wefDate} version into the form.` })
  }

  const handleDeleteVersion = async (ids: number[], wefDate?: string) => {
    if (!confirm("Delete this version? This action cannot be undone.")) return
    if (ids.length === 0) {
      toast({ title: "Removed", description: "Version removed." })
      await refetch()
      return
    }
    try {
      const res = await submitHistoryVersionDelete({
        masterType: "stock_groups",
        recordId: stockGroupId,
        ids,
        applicableFrom: wefDate,
      })
      if (!res?.pending) {
        if (!stockGroupId && onStockGroupUpdated) {
          onStockGroupUpdated(computeMergedDraftMasterData("stock_groups", stockGroupForm))
        }
        toast({ title: "Success", description: "Version deleted successfully." })
      }
      if (stockGroupId) {
        await invalidateMasterHistoryAndLocks(queryClient, "stock_groups", stockGroupId, [
        ["master-stock-groups"],
        ["stock-group-history-modal", stockGroupId],
        ["stock-group-sectional-history"],
      ])
        await refetch()
      }
    } catch (err: any) {
      await invalidateMasterHistoryAndLocks(queryClient, "stock_groups", stockGroupId)
      toast({ title: "Error", description: err.message || "Failed to delete version.", variant: "destructive" })
    }
  }

  return (
    <div className="w-full min-w-0 max-w-full pb-8 space-y-4 text-slate-800">
      <div className="sticky -top-6 z-10 -mx-6 -mt-6 space-y-4 border-b border-slate-200 bg-background px-6 pb-4 pt-2">
        <div className="flex items-center justify-between [&>button]:bg-white [&>button]:shadow-sm">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onBack}
            className="h-8 px-2.5 text-xs font-semibold bg-white border-slate-200 hover:bg-slate-100 text-slate-600 hover:text-slate-900 flex items-center gap-1.5 shadow-2xs rounded-md"
          >
            <ArrowLeft className="h-4 w-4" /> Back to Stock Group Form
          </Button>
        </div>

        <div className="border-b pb-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Clock className="h-4 w-4 text-blue-600" />
            Stock Group Effective-Dated Versions & History
          </h2>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            Group: <span className="font-bold text-slate-800">{groupName || `#${stockGroupId}`}</span>
          </p>
        </div>
      </div>

      <div className="mb-4 flex items-center justify-between bg-slate-50 p-2.5 rounded-lg border border-slate-200">
        <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5 uppercase tracking-wider">
          <Layers className="h-3.5 w-3.5 text-blue-600" />
          Stock Group History Table
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-[10px] bg-white text-slate-700 border-slate-300">
            {groupedVersions.length} {groupedVersions.length === 1 ? "Version" : "Versions"}
          </Badge>
          {isSystemRow ? (
            <span className="text-[11px] font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2 py-1">
              Primary is system-protected — no new versions can be logged
            </span>
          ) : (
            <Button
              type="button"
              size="sm"
              disabled={Boolean(stockGroupId) && isLocked && !isAdding}
              className={`h-7 px-2.5 text-xs font-semibold shadow-xs flex items-center gap-1 border-none ${isAdding ? "bg-slate-600 hover:bg-slate-700 text-white" : "bg-emerald-600 hover:bg-emerald-700 text-white"
                }`}
              onClick={() => {
                if (!isAdding) {
                  // Opening a fresh blank form (not via Edit) - clear any stale edit-tracking state.
                  setEditingVersion(null)
                  setNewVersionForm(getInitialFormState())
                }
                setIsAdding(!isAdding)
              }}
            >
              {isAdding ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              {isAdding ? "Cancel Form" : "Add Effective Date Version"}
            </Button>
          )}
        </div>
      </div>

      <HistoryPendingBanner
        masterType="stock_groups"
        recordId={stockGroupId}
        lockState={lockState}
        extraInvalidateKeys={[["master-stock-groups"], ["stock-group-history-modal", stockGroupId], ["stock-group-sectional-history"]]}
      />

      {isAdding && !isSystemRow && (
        <div className="p-4 bg-gradient-to-br from-emerald-50 to-white rounded-2xl border border-emerald-200 shadow-sm space-y-4 animate-in fade-in-50">
          <div className="flex items-center gap-2 border-b border-emerald-200/80 pb-3">
            <span className="flex items-center justify-center h-6 w-6 rounded-full bg-emerald-100 shrink-0">
              <Calendar className="h-3.5 w-3.5 text-emerald-700" />
            </span>
            <span className="text-xs font-bold text-emerald-900 tracking-wide">
              Log New STOCK GROUP Version (Applicable From Date)
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-5 gap-y-4 text-xs items-start">
            <div className="space-y-1.5">
              <Label className="text-[11px] font-bold text-emerald-700 uppercase tracking-wide">Applicable From (W.E.F Date) *</Label>
              <Input
                ref={wefDateInputRef}
                type="date"
                autoFocus
                className="h-9 text-xs font-semibold rounded-lg border-emerald-300 shadow-xs bg-white focus-visible:ring-2 focus-visible:ring-emerald-500/30"
                value={newVersionForm.wefDate || ""}
                onChange={(e) => setNewVersionForm(prev => ({ ...prev, wefDate: e.target.value }))}
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Group Name</Label>
              <Input
                className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
                value={newVersionForm.group_name ?? ""}
                onChange={(e) => setNewVersionForm(prev => ({ ...prev, group_name: e.target.value }))}
                placeholder="Enter stock group name"
              />
            </div>

            <div className="space-y-1.5 min-w-0">
              <Label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Under (Parent Group)</Label>
              <Combobox
                options={sortGroupsSystemFirst(stockGroupOptionsData.filter((g: any) => g.id !== stockGroupId)).map((g: any) => ({ value: String(g.id), label: g.group_name }))}
                value={newVersionForm.parent_id}
                onValueChange={(val: string) => setNewVersionForm(prev => ({ ...prev, parent_id: val }))}
                placeholder="Select parent group"
                searchPlaceholder="Search groups..."
                className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Status</Label>
              <Select clearable={false} value={newVersionForm.status || "Active"} onValueChange={(val) => setNewVersionForm(prev => ({ ...prev, status: val }))}>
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

          <div className="flex justify-end gap-2 pt-3 border-t border-emerald-200/80">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 text-xs font-semibold rounded-lg bg-white border-slate-200 text-slate-700 hover:bg-slate-50 shadow-xs"
              onClick={() => { setIsAdding(false); setEditingVersion(null) }}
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
                {DEDICATED_COLUMNS.map((label) => (
                  <th key={label} className="py-2.5 px-3 border-r border-slate-300 whitespace-nowrap">{label}</th>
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
                const formattedWef = version.wefDate
                  ? fmtDate(version.wefDate)
                  : "—"

                return (
                  <tr
                    key={version.wefDate}
                    className={`transition-colors ${isActive ? "bg-emerald-50/40 font-medium" : isFuture ? "bg-amber-50/30" : vIdx % 2 === 0 ? "bg-white" : "bg-slate-50/50"
                      } hover:bg-slate-100/80`}
                  >
                    <td className="py-2 px-3 font-bold text-slate-900 bg-amber-50/50 border-r border-slate-300 whitespace-nowrap text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Calendar className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                        <span className="font-mono text-[11px]">{formattedWef}</span>


                      </div>
                    </td>

                    {DEDICATED_COLUMNS.map((label) => (
                      <td key={label} className="py-2.5 px-3 border-r border-slate-200 text-slate-700 font-medium">
                        {getSnapshotValue(version, label)}
                      </td>
                    ))}

                    <td className="py-2.5 px-3 text-left border-r border-slate-200 whitespace-nowrap text-[11px] text-slate-600">
                      <div className="flex items-center justify-start gap-1 font-medium">
                        <User className="h-3 w-3 text-slate-400 shrink-0" />
                        <div className="flex flex-col leading-tight">
                          <span>{version.changedByName}</span>
                          <span className="text-[10px] font-normal text-slate-400">{fmtDateTime(version.changedAt)}</span>
                        </div>
                      </div>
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
                              {new Date(version.approvedAt).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(",", "")}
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
