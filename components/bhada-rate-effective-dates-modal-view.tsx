"use client"

import { useState, useMemo, useEffect, useRef } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowLeft,
  Calendar,
  Clock,
  User,
  Loader2,
  MapPin,
  Route,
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
import { masterHistoryApi, bhadaRateApi, depotApi, transportMasterApi } from "@/lib/api-service"
import { HistoryPendingBanner } from "@/components/masters/HistoryPendingBanner"
import { invalidateMasterHistoryAndLocks, submitHistoryVersion, submitHistoryVersionDelete, useHistoryLockStatus } from "@/lib/history-version-submit"
import { useDraftHistoryRows, computeMergedDraftMasterData } from "@/lib/draft-history-store"
import { MultiCombobox } from "@/components/ui/multi-combobox"
import { fmtDate, fmtDateTime, fmtHistoryAmount } from "@/lib/table-format"
import { useToast } from "@/hooks/use-toast"
import { STATUS_OPTIONS } from "@/components/masters/types"
import { useAddressMasters } from "@/hooks/use-address-masters"
import { RouteEndpointFields } from "@/components/masters/forms/RouteEndpointFields"
import type { BhadaRateSectionType } from "@/components/bhada-rate-sectional-history-table"

const DEDICATED_COLUMNS: Record<BhadaRateSectionType, string[]> = {
  details: [
    "W.E.F. Date",
    "Rate",
    "Fixed Bhada",
    "Destination",
    "From Depot",
    "Transporter",
    "Status",
  ],
  route: [
    "Bhada Route Name",
    "From City",
    "From Post",
    "From Pincode",
    "To City",
    "To Post",
    "To Pincode",
    "Approximate Distance (in KM)",
  ],
}

const FIELD_LABEL_TO_KEY: Record<string, string> = {
  "W.E.F. Date": "wef_date",
  "Rate": "rate",
  "Fixed Bhada": "fixed_bhada",
  "Destination": "destination",
  "From Depot": "depot_ids",
  "Transporter": "transporter_ids",
  "Status": "status",
  "Bhada Route Name": "name",
  "From City": "from_city_id",
  "From Post": "from_post_id",
  "From Pincode": "from_pincode",
  "To City": "to_city_id",
  "To Post": "to_post_id",
  "To Pincode": "to_pincode",
  "Approximate Distance (in KM)": "approx_distance_km",
}

// Column headers where they differ from the logged field name ("Rate" is the per-MT Bhada Rate)
const COLUMN_HEADER: Record<string, string> = {
  "Rate": "Bhada Rate (₹ per MT)",
  "Fixed Bhada": "Fixed Bhada (₹ per trip)",
}

const ALL_TRANSPORTERS = "All Transporter"
const ALL_DEPOTS = "All Depot"
const PINCODE_RE = /^[0-9]{6}$/
const stripIds = (v: string) => v.replace(/\s*\(#\d+\)/g, "")

interface BhadaRateEffectiveDatesModalViewProps {
  bhadaRateId: number
  bhadaRateCode?: string
  bhadaRateForm?: Record<string, any>
  initialSection?: BhadaRateSectionType
  targetFieldName?: string
  onBack: () => void
  onBhadaRateUpdated?: (data: any) => void
}

export function BhadaRateEffectiveDatesModalView({
  bhadaRateId,
  bhadaRateCode = "",
  bhadaRateForm = {},
  initialSection = "details",
  targetFieldName,
  onBack,
  onBhadaRateUpdated,
}: BhadaRateEffectiveDatesModalViewProps) {

  useEffect(() => {
    const container = document.querySelector('[data-slot="dialog-content"]') || document.querySelector('.overflow-y-auto')
    if (container) {
      setTimeout(() => { container.scrollTop = 0 }, 10)
    }
  }, [])

  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { cities, posts } = useAddressMasters()


  const getTodayStr = () => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
  }

  const [activeSection, setActiveSection] = useState<BhadaRateSectionType>(initialSection)
  const { lockState, isLocked } = useHistoryLockStatus("bhada_rates", bhadaRateId, activeSection)
  const [isAdding, setIsAdding] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [editingVersion, setEditingVersion] = useState<{ ids: number[]; wefDate: string } | null>(null)
  const wefDateInputRef = useRef<HTMLInputElement | null>(null)

  const { data: depots = [] } = useQuery({
    queryKey: ["bhada-form-depots"],
    queryFn: async () => {
      const res = await depotApi.getAll({ all: "true" })
      return res.success ? (res.data?.depots || []) : []
    },
  })
  const { data: transporters = [] } = useQuery({
    queryKey: ["bhada-form-transporters"],
    queryFn: async () => {
      const res = await transportMasterApi.getAll({ all: "true" })
      return res.success ? (res.data?.transporters || []) : []
    },
  })
  const transporterOptions = transporters.map((t: any) => ({ value: String(t.id), label: t.transporter_name || t.transporterName }))

  const depotIdsOf = (f: Record<string, any>): number[] | null =>
    Array.isArray(f.depot_ids) ? f.depot_ids.map(Number) : f.depot_id ? [Number(f.depot_id)] : null
  const depotOptionsFor = (selected: number[] | null) =>
    depots
      .filter((d: any) => d.status === "Active" || (selected ?? []).includes(Number(d.id)))
      .map((d: any) => ({ value: String(d.id), label: d.depot_name || d.depotName }))

  const transporterIdsOf = (f: Record<string, any>): number[] | null =>
    Array.isArray(f.transporter_ids) ? f.transporter_ids.map(Number) : f.transporter_id ? [Number(f.transporter_id)] : null

  const depotsText = (ids: number[] | null) => {
    if (!ids || ids.length === 0) return ALL_DEPOTS
    return ids.map((id) => {
      const d = depots.find((x: any) => Number(x.id) === id)
      return d ? `${d.depot_name || d.depotName} (#${id})` : `#${id}`
    }).join(", ")
  }
  const transportersText = (ids: number[] | null) => {
    if (!ids || ids.length === 0) return ALL_TRANSPORTERS
    return ids.map((id) => {
      const t = transporters.find((x: any) => Number(x.id) === id)
      return t ? `${t.transporter_name || t.transporterName} (#${id})` : `#${id}`
    }).join(", ")
  }
  const lookupNameWithId = (list: { id: number; name: string }[], id: any) => {
    if (id === undefined || id === null || id === "") return "—"
    const numId = Number(id)
    const found = list.find((item) => Number(item.id) === numId)
    return found ? `${found.name} (#${numId})` : `#${numId}`
  }

  const logValue = (key: string, form: Record<string, any>): string => {
    if (key === "depot_ids") return depotsText(depotIdsOf(form))
    if (key === "transporter_ids") return transportersText(transporterIdsOf(form))
    if (key === "from_city_id" || key === "to_city_id") return lookupNameWithId(cities, form[key])
    if (key === "from_post_id" || key === "to_post_id") return lookupNameWithId(posts, form[key])
    const v = form[key]
    return v === undefined || v === null || v === "" ? "—" : String(v)
  }

  const parseLogged = (key: string, text: string): Record<string, any> => {
    if (key === "depot_ids") {
      const ids = Array.from(text.matchAll(/\(#(\d+)\)/g)).map((m) => Number(m[1]))
      return { depot_ids: ids.length ? ids : null, depot_id: ids.length === 1 ? ids[0] : null }
    }
    if (key === "transporter_ids") {
      const ids = Array.from(text.matchAll(/\(#(\d+)\)/g)).map((m) => Number(m[1]))
      return { transporter_ids: ids.length ? ids : null, transporter_id: ids.length === 1 ? ids[0] : null }
    }
    if (key === "from_city_id" || key === "from_post_id" || key === "to_city_id" || key === "to_post_id") {
      const m = text.match(/#(\d+)/)
      return { [key]: m ? Number(m[1]) : null }
    }
    return { [key]: text }
  }

  const getInitialFormState = () => ({
    wefDate: getTodayStr(),
    wef_date: bhadaRateForm.wef_date?.split("T")[0] || "",
    name: bhadaRateForm.name || "",
    rate: bhadaRateForm.rate ?? "",
    fixed_bhada: bhadaRateForm.fixed_bhada ?? "",
    destination: bhadaRateForm.destination || "",
    depot_id: bhadaRateForm.depot_id ?? null,
    depot_ids: depotIdsOf(bhadaRateForm),
    transporter_ids: transporterIdsOf(bhadaRateForm),
    status: bhadaRateForm.status || "Active",
    from_city_id: bhadaRateForm.from_city_id ?? null,
    from_post_id: bhadaRateForm.from_post_id ?? null,
    from_pincode: bhadaRateForm.from_pincode || "",
    to_city_id: bhadaRateForm.to_city_id ?? null,
    to_post_id: bhadaRateForm.to_post_id ?? null,
    to_pincode: bhadaRateForm.to_pincode || "",
    approx_distance_km: bhadaRateForm.approx_distance_km ?? "",
  })

  const [newVersionForm, setNewVersionForm] = useState<Record<string, any>>(getInitialFormState())

  useEffect(() => {
    setNewVersionForm(getInitialFormState())
  }, [bhadaRateForm, activeSection])

  useEffect(() => {
    setActiveSection(initialSection)
    setIsAdding(true)
    setEditingVersion(null)
  }, [initialSection])

  useEffect(() => {
    if (isAdding && wefDateInputRef.current) {
      setTimeout(() => wefDateInputRef.current?.focus(), 100)
    }
  }, [isAdding, activeSection])

  const { data: historyData, isLoading, refetch } = useQuery({
    queryKey: ["bhada-rate-history-modal", bhadaRateId],
    queryFn: async () => {
      if (!bhadaRateId) return []
      const res = await masterHistoryApi.getHistory("bhada_rates", bhadaRateId)
      if (res?.success && Array.isArray(res.data)) {
        return res.data.map((item: any) => ({
          ...item,
          fieldName:
            item.fieldName === "Name" || item.fieldName === "Bhada Rate" || item.fieldName === "Bhada Rate Name"
              ? "Bhada Route Name"
              : item.fieldName,
          wefDate: item.applicableFrom || item.wef_date || item.createdAt,
        }))
      }
      return []
    },
    enabled: !!bhadaRateId,
    staleTime: 0,
    refetchOnMount: "always",
  })

  const getSnapshotValue = (version: any, fieldName: string): string => {
    const raw = version.snapshot?.[fieldName] ?? "—"
    return typeof raw === "string" ? raw : String(raw)
  }

  const draftRows = useDraftHistoryRows("bhada_rates", activeSection)
  const rawItems = (bhadaRateId ? (historyData || []) : draftRows).filter((item: any) =>
    DEDICATED_COLUMNS[activeSection].includes(item.fieldName)
  )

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
        dateMap.set(key, { wefDate: key, changedByName: item.changedByName || "—", approvedByName: item.approvedByName || null, approvedAt: item.approvedAt || null, changedAt: null, changes: [], ids: [] })
      }

      const entry = dateMap.get(key)
      entry.changedAt = item.createdAt || item.updatedAt || item.changedAt || entry.changedAt
      if (item.id && !entry.ids.includes(item.id)) entry.ids.push(item.id)
      if (item.fieldName) {
        entry.changes.push({ id: item.id, fieldName: item.fieldName, oldValue: item.oldValue, newValue: item.newValue })
        if (item.changedByName) entry.changedByName = item.changedByName
        if (item.approvedByName) { entry.approvedByName = item.approvedByName; entry.approvedAt = item.approvedAt }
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

  const handleSaveNewVersion = async () => {
    if (!newVersionForm.wefDate) {
      toast({ title: "Validation Error", description: "Applicable From Date (W.E.F.) is required", variant: "destructive" })
      return
    }
    if (activeSection === "route") {
      if (!newVersionForm.name || !String(newVersionForm.name).trim()) {
        toast({ title: "Validation Error", description: "Bhada Route Name is required", variant: "destructive" })
        return
      }
      if (!newVersionForm.from_city_id) {
        toast({ title: "Validation Error", description: "From (Source) City is required", variant: "destructive" })
        return
      }
      if (!newVersionForm.to_city_id) {
        toast({ title: "Validation Error", description: "To (Destination) City is required", variant: "destructive" })
        return
      }
      const fp = String(newVersionForm.from_pincode || "").trim()
      const tp = String(newVersionForm.to_pincode || "").trim()
      if (fp && !PINCODE_RE.test(fp)) {
        toast({ title: "Validation Error", description: "From (Source) PIN Code must be exactly 6 numeric digits", variant: "destructive" })
        return
      }
      if (tp && !PINCODE_RE.test(tp)) {
        toast({ title: "Validation Error", description: "To (Destination) PIN Code must be exactly 6 numeric digits", variant: "destructive" })
        return
      }
      if (newVersionForm.approx_distance_km !== "" && newVersionForm.approx_distance_km !== null && newVersionForm.approx_distance_km !== undefined) {
        const d = Number(newVersionForm.approx_distance_km)
        if (!Number.isFinite(d) || d < 0) {
          toast({ title: "Validation Error", description: "Approximate Distance (in KM) must be a valid non-negative number", variant: "destructive" })
          return
        }
      }
    }

    try {
      setIsSaving(true)

      const finalWefDate = newVersionForm.wef_date || newVersionForm.wefDate

      const logEntries = DEDICATED_COLUMNS[activeSection].map((label) => {
        const key = FIELD_LABEL_TO_KEY[label]
        const oldValue = logValue(key, bhadaRateForm)
        const newValue = key === "wef_date" ? finalWefDate : logValue(key, newVersionForm)
        return { fieldName: label, oldValue: String(oldValue), newValue: String(newValue) }
      })

      const todayStr = getTodayStr()
      const masterUpdatePayload: Record<string, any> | undefined =
        Boolean(newVersionForm.wefDate)
          ? activeSection === "details"
            ? {
                wef_date: finalWefDate,
                rate: newVersionForm.rate !== "" && newVersionForm.rate !== null && newVersionForm.rate !== undefined ? newVersionForm.rate : null,
                fixed_bhada: newVersionForm.fixed_bhada !== "" && newVersionForm.fixed_bhada !== null && newVersionForm.fixed_bhada !== undefined ? newVersionForm.fixed_bhada : null,
                rate_type: "Bhada Rate",
                destination: String(newVersionForm.destination || "").trim() || null,
                depot_ids: newVersionForm.depot_ids && newVersionForm.depot_ids.length ? newVersionForm.depot_ids : null,
                depot_id: newVersionForm.depot_ids && newVersionForm.depot_ids.length === 1 ? newVersionForm.depot_ids[0] : null,
                transporter_ids: newVersionForm.transporter_ids && newVersionForm.transporter_ids.length ? newVersionForm.transporter_ids : null,
                transporter_id: newVersionForm.transporter_ids && newVersionForm.transporter_ids.length === 1 ? newVersionForm.transporter_ids[0] : null,
                status: newVersionForm.status || "Active",
              }
            : {
                name: String(newVersionForm.name).trim(),
                from_city_id: newVersionForm.from_city_id ? Number(newVersionForm.from_city_id) : null,
                from_post_id: newVersionForm.from_post_id ? Number(newVersionForm.from_post_id) : null,
                from_pincode: String(newVersionForm.from_pincode || "").trim() || null,
                to_city_id: newVersionForm.to_city_id ? Number(newVersionForm.to_city_id) : null,
                to_post_id: newVersionForm.to_post_id ? Number(newVersionForm.to_post_id) : null,
                to_pincode: String(newVersionForm.to_pincode || "").trim() || null,
                approx_distance_km: newVersionForm.approx_distance_km !== "" && newVersionForm.approx_distance_km !== null && newVersionForm.approx_distance_km !== undefined ? newVersionForm.approx_distance_km : null,
              }
          : undefined

      const deleteOldIds =
        editingVersion && editingVersion.wefDate !== newVersionForm.wefDate && editingVersion.ids.length > 0
          ? editingVersion.ids
          : undefined

      const saveRes = await submitHistoryVersion({
        masterType: "bhada_rates",
        recordId: bhadaRateId,
        section: activeSection,
        applicableFrom: newVersionForm.wefDate,
        entries: logEntries,
        deleteOldIds,
        masterUpdatePayload,
        syncToMaster: Boolean(masterUpdatePayload),
      })

      if (!saveRes?.pending) {
        if (bhadaRateId && masterUpdatePayload) {
          const updated = await bhadaRateApi.getById(String(bhadaRateId))
          if (updated?.success && updated.data && onBhadaRateUpdated) {
            onBhadaRateUpdated(updated.data)
          }
        }
        if (!bhadaRateId && onBhadaRateUpdated) {
          onBhadaRateUpdated(computeMergedDraftMasterData("bhada_rates", bhadaRateForm))
        }
        toast({
          title: saveRes?.draft ? "Draft Version Added" : "Effective Version Saved",
          description: `New ${activeSection === "details" ? "Bhada Rate Details" : "Route Details"} version logged with W.E.F. date ${newVersionForm.wefDate}`,
        })
      }

      setEditingVersion(null)
      setIsAdding(false)
      if (bhadaRateId) {
        await invalidateMasterHistoryAndLocks(queryClient, "bhada_rates", bhadaRateId, [
        ["master-bhada-rates"],
        ["bhada-rate-history-modal", bhadaRateId],
        ["bhada-rate-sectional-history"],
      ])
        await refetch()
      }
    } catch (err: any) {
      await invalidateMasterHistoryAndLocks(queryClient, "bhada_rates", bhadaRateId)
      toast({ title: "Failed to Save Version", description: err.message || "Something went wrong", variant: "destructive" })
    } finally {
      setIsSaving(false)
    }
  }

  const handleEditVersion = (version: any) => {
    const base = getInitialFormState()
    const overrides: Record<string, any> = {}
    const snap = version.snapshot || {}

    DEDICATED_COLUMNS[activeSection].forEach((label) => {
      const key = FIELD_LABEL_TO_KEY[label]
      const loggedValue = snap[label]
      if (loggedValue === undefined || loggedValue === "—") return
      Object.assign(overrides, parseLogged(key, String(loggedValue)))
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
        masterType: "bhada_rates",
        recordId: bhadaRateId,
        section: activeSection,
        ids,
        applicableFrom: wefDate,
      })
      if (!res?.pending) {
        if (!bhadaRateId && onBhadaRateUpdated) {
          onBhadaRateUpdated(computeMergedDraftMasterData("bhada_rates", bhadaRateForm))
        }
        toast({ title: "Success", description: "Version deleted successfully." })
      }
      if (bhadaRateId) {
        await invalidateMasterHistoryAndLocks(queryClient, "bhada_rates", bhadaRateId, [
        ["master-bhada-rates"],
        ["bhada-rate-history-modal", bhadaRateId],
        ["bhada-rate-sectional-history"],
      ])
        await refetch()
      }
    } catch (err: any) {
      await invalidateMasterHistoryAndLocks(queryClient, "bhada_rates", bhadaRateId)
      toast({ title: "Error", description: err.message || "Failed to delete version.", variant: "destructive" })
    }
  }

  const sectionTitles: Record<BhadaRateSectionType, string> = {
    details: "Bhada Rate Details History Table",
    route: "Route Details History Table",
  }

  const SECTION_TABS: { key: BhadaRateSectionType; label: string; icon: any; activeClass: string }[] = [
    { key: "details", label: "Bhada Rate Details History", icon: Route, activeClass: "bg-slate-900" },
    { key: "route", label: "Route Details History", icon: MapPin, activeClass: "bg-blue-600" },
  ]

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
            <ArrowLeft className="h-4 w-4" /> Back to Bhada Rate Form
          </Button>
        </div>

        <div className="border-b pb-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Clock className="h-4 w-4 text-blue-600" />
            Bhada Rate Effective-Dated Versions &amp; History
          </h2>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            Bhada Rate: <span className="font-bold text-slate-800">{bhadaRateCode || `#${bhadaRateId}`}</span>
            {targetFieldName && <span className="ml-2 text-blue-600">({targetFieldName})</span>}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {SECTION_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => { setActiveSection(tab.key); setIsAdding(false); setEditingVersion(null) }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeSection === tab.key
                  ? `${tab.activeClass} text-white shadow-xs`
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200"
              }`}
            >
              <tab.icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <HistoryPendingBanner
        masterType="bhada_rates"
        recordId={bhadaRateId}
        lockState={lockState}
        extraInvalidateKeys={[["master-bhada-rates"], ["bhada-rate-history-modal", bhadaRateId], ["bhada-rate-sectional-history"]]}
      />

      <div className="mb-4 flex items-center justify-between bg-slate-50 p-2.5 rounded-lg border border-slate-200">
        <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5 uppercase tracking-wider">
          <Route className="h-3.5 w-3.5 text-blue-600" />
          {sectionTitles[activeSection]}
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-[10px] bg-white text-slate-700 border-slate-300">
            {groupedVersions.length} {groupedVersions.length === 1 ? "Version" : "Versions"}
          </Badge>
          <Button
            type="button"
            size="sm"
            disabled={Boolean(bhadaRateId) && isLocked && !isAdding}
            className={`h-7 px-2.5 text-xs font-semibold shadow-xs flex items-center gap-1 border-none ${
              isAdding ? "bg-slate-600 hover:bg-slate-700 text-white" : "bg-emerald-600 hover:bg-emerald-700 text-white"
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

      {isAdding && (
        <div className="p-4 bg-gradient-to-br from-emerald-50 to-white rounded-2xl border border-emerald-200 shadow-sm space-y-4 animate-in fade-in-50">
          <div className="flex items-center gap-2 border-b border-emerald-200/80 pb-3">
            <span className="flex items-center justify-center h-6 w-6 rounded-full bg-emerald-100 shrink-0">
              <Calendar className="h-3.5 w-3.5 text-emerald-700" />
            </span>
            <span className="text-xs font-bold text-emerald-900 tracking-wide">
              Log New {activeSection === "details" ? "BHADA RATE DETAILS" : "ROUTE DETAILS"} Version (Applicable From Date)
            </span>
          </div>

          {activeSection === "details" ? (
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
                <Label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">W.E.F. Date</Label>
                <Input
                  type="date"
                  className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
                  value={newVersionForm.wef_date || ""}
                  onChange={(e) => setNewVersionForm(prev => ({ ...prev, wef_date: e.target.value }))}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Bhada Rate (₹ per MT)</Label>
                <Input
                  type="number"
                  step="0.01"
                  className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
                  value={newVersionForm.rate ?? ""}
                  onChange={(e) => setNewVersionForm(prev => ({ ...prev, rate: e.target.value }))}
                  placeholder="1500.00"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Fixed Bhada (₹ per trip)</Label>
                <Input
                  type="number"
                  step="0.01"
                  className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
                  value={newVersionForm.fixed_bhada ?? ""}
                  onChange={(e) => setNewVersionForm(prev => ({ ...prev, fixed_bhada: e.target.value }))}
                  placeholder="25000.00"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Destination</Label>
                <Input
                  className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
                  value={newVersionForm.destination || ""}
                  onChange={(e) => setNewVersionForm(prev => ({ ...prev, destination: e.target.value }))}
                  placeholder="Town / district / state (optional)"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Status</Label>
                <Select
                  value={newVersionForm.status || "Active"}
                  onValueChange={(val) => setNewVersionForm(prev => ({ ...prev, status: val }))}
                >
                  <SelectTrigger className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors">
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUS_OPTIONS.map(opt => (
                      <SelectItem key={opt} value={opt}>{opt}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">From Depot</Label>
                <MultiCombobox
                  options={depotOptionsFor(newVersionForm.depot_ids ?? null)}
                  values={newVersionForm.depot_ids === null || newVersionForm.depot_ids === undefined ? depotOptionsFor(null).map((o: any) => o.value) : newVersionForm.depot_ids.map(String)}
                  onValuesChange={(vals) => {
                    const ids = vals.map(Number)
                    const opts = depotOptionsFor(newVersionForm.depot_ids ?? null)
                    const all = opts.length > 0 && ids.length === opts.length
                    setNewVersionForm(prev => ({ ...prev, depot_ids: all ? null : ids }))
                  }}
                  allLabel={ALL_DEPOTS}
                  placeholder="Select depots"
                  searchPlaceholder="Search depot..."
                  emptyText="No depot found."
                  className="h-9 text-xs"
                  showSelectedList={false}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Transporter</Label>
                <MultiCombobox
                  options={transporterOptions}
                  values={newVersionForm.transporter_ids === null || newVersionForm.transporter_ids === undefined ? transporterOptions.map((o: any) => o.value) : newVersionForm.transporter_ids.map(String)}
                  onValuesChange={(vals) => {
                    const ids = vals.map(Number)
                    const all = transporterOptions.length > 0 && ids.length === transporterOptions.length
                    setNewVersionForm(prev => ({ ...prev, transporter_ids: all ? null : ids }))
                  }}
                  allLabel={ALL_TRANSPORTERS}
                  placeholder="Select transporters"
                  searchPlaceholder="Search transporter..."
                  emptyText="No transporter found."
                  className="h-9 text-xs"
                  showSelectedList={false}
                />
              </div>
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4 items-start">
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
                  <Label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Bhada Route Name *</Label>
                  <Input
                    className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
                    value={newVersionForm.name || ""}
                    onChange={(e) => setNewVersionForm(prev => ({ ...prev, name: e.target.value }))}
                    placeholder="e.g. Raipur to Bilaspur Route"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                <RouteEndpointFields
                  title="From (Source)"
                  cityId={newVersionForm.from_city_id}
                  postId={newVersionForm.from_post_id}
                  pincode={newVersionForm.from_pincode}
                  cities={cities}
                  posts={posts}
                  fieldClassName="bg-white h-9"
                  labelClassName="text-[11px] font-bold text-slate-500 uppercase tracking-wide"
                  onCityChange={(nextCityId, shouldClearPost) =>
                    setNewVersionForm((prev) => ({
                      ...prev,
                      from_city_id: nextCityId,
                      ...(shouldClearPost ? { from_post_id: null } : {}),
                    }))
                  }
                  onPostChange={(nextPostId) => setNewVersionForm((prev) => ({ ...prev, from_post_id: nextPostId }))}
                  onPincodeChange={(nextPin) => setNewVersionForm((prev) => ({ ...prev, from_pincode: nextPin }))}
                />

                <RouteEndpointFields
                  title="To (Destination)"
                  cityId={newVersionForm.to_city_id}
                  postId={newVersionForm.to_post_id}
                  pincode={newVersionForm.to_pincode}
                  cities={cities}
                  posts={posts}
                  fieldClassName="bg-white h-9"
                  labelClassName="text-[11px] font-bold text-slate-500 uppercase tracking-wide"
                  onCityChange={(nextCityId, shouldClearPost) =>
                    setNewVersionForm((prev) => ({
                      ...prev,
                      to_city_id: nextCityId,
                      ...(shouldClearPost ? { to_post_id: null } : {}),
                    }))
                  }
                  onPostChange={(nextPostId) => setNewVersionForm((prev) => ({ ...prev, to_post_id: nextPostId }))}
                  onPincodeChange={(nextPin) => setNewVersionForm((prev) => ({ ...prev, to_pincode: nextPin }))}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Approximate Distance (in KM)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
                    value={newVersionForm.approx_distance_km ?? ""}
                    onChange={(e) => setNewVersionForm(prev => ({ ...prev, approx_distance_km: e.target.value }))}
                    placeholder="e.g. 120"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-emerald-100">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 text-xs font-semibold border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
              onClick={() => { setIsAdding(false); setEditingVersion(null) }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={isSaving || isLocked}
              onClick={handleSaveNewVersion}
              className="h-8 px-4 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm flex items-center gap-1.5"
            >
              {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              {isSaving ? "Saving..." : editingVersion ? "Update Effective Version" : "Save Effective Version"}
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
                {DEDICATED_COLUMNS[activeSection].map((label) => (
                  <th key={label} className="py-2.5 px-3 border-r border-slate-300 whitespace-nowrap">{COLUMN_HEADER[label] || label}</th>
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
                      isActive ? "bg-emerald-50/40 font-medium" : isFuture ? "bg-amber-50/30" : vIdx % 2 === 0 ? "bg-white" : "bg-slate-50/50"
                    } hover:bg-slate-100/80`}
                  >
                    <td className="py-2 px-3 font-bold text-slate-900 bg-amber-50/50 border-r border-slate-300 whitespace-nowrap text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Calendar className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                        <span className="font-mono text-[11px]">{formattedWef}</span>
                      </div>
                    </td>

                    {DEDICATED_COLUMNS[activeSection].map((label) => {
                      const raw = getSnapshotValue(version, label)
                      const formatted =
                        label === "W.E.F. Date" && raw !== "—"
                          ? fmtDate(raw)
                          : fmtHistoryAmount(label, raw) ?? raw
                      return (
                        <td
                          key={label}
                          className={`py-2.5 px-3 border-r border-slate-200 text-slate-700 font-medium ${
                            label === "Transporter" || label === "From Depot" ? "min-w-[160px] max-w-[260px] whitespace-normal" : "whitespace-nowrap"
                          }`}
                        >
                          {stripIds(formatted)}
                        </td>
                      )
                    })}

                    <td className="py-2.5 px-3 text-left border-r border-slate-200 whitespace-nowrap text-[11px] text-slate-600">
                      <div className="flex items-center justify-start gap-1 font-medium">
                        <User className="h-3 w-3 text-slate-400" />
                        <span>{version.changedByName}</span>
                      </div>
                      {version.changedAt && <div className="text-[10px] text-slate-400 font-normal pl-4">{fmtDateTime(version.changedAt)}</div>}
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
