"use client"

import { useState, useMemo, useEffect, useRef } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowLeft,
  Calendar,
  Clock,
  User,
  Loader2,
  Truck,
  Scale,
  ShieldCheck,
  FileText,
  Satellite,
  Image as ImageIcon,
  Plus,
  Save,
  X,
  Trash2,
  Edit,
  Lock,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { RtoCodeSelect, useActiveRtoCodes } from "@/components/masters/forms/RtoCodeSelect"
import { Combobox } from "@/components/ui/combobox"
import { MultiCombobox } from "@/components/ui/multi-combobox"
import { masterHistoryApi, vehicleMasterApi, orderApi } from "@/lib/api-service"
import { HistoryPendingBanner } from "@/components/masters/HistoryPendingBanner"
import { invalidateMasterHistoryAndLocks, submitHistoryVersion, submitHistoryVersionDelete, useHistoryLockStatus } from "@/lib/history-version-submit"
import { useDraftHistoryRows, computeMergedDraftMasterData } from "@/lib/draft-history-store"
import { extractErrorMessage } from "@/lib/error-message"
import { FileUploadField } from "@/components/file-upload-field"
import { FileLink, isFileUrl } from "@/components/file-link"
import { GpsLookupSelect } from "@/components/gps-lookup-select"
import { useToast } from "@/hooks/use-toast"
import { fmtDate, fmtDateTime, fmtHistoryAmount } from "@/lib/table-format"
import { fmtHistoryWeight } from "@/lib/weight-col"
import { getWeightDecimals } from "@/lib/weight-format"
import { useWeightDecimals } from "@/hooks/use-weight-decimals"

// Display-only: render ISO date strings as dd/mm/yyyy (raw values are untouched elsewhere).
const displayVal = (v: any): any =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(v.trim()) ? fmtDate(v.trim()) : v

// Callers may still pass the old per-section keys; tax_compliance, permits and
// documents are all shown together under the single "compliance" history.
type VehicleSectionType = "basic" | "weights" | "tax_compliance" | "permits" | "gps" | "documents"
type HistorySection = "basic" | "weights" | "compliance" | "gps"

const toHistorySection = (s: VehicleSectionType): HistorySection =>
  s === "tax_compliance" || s === "permits" || s === "documents" ? "compliance" : s

interface VehicleEffectiveDatesModalViewProps {
  vehicleId: number
  registrationNo: string
  vehicleForm?: Record<string, any>
  initialSection: VehicleSectionType
  targetFieldName?: string
  transporterOptions?: any[]
  activeRtoCodes?: any[]
  activeVehicleTypes?: any[]
  activeFuelTypes?: any[]
  onBack: () => void
  onVehicleUpdated?: (data: any) => void
}

export function VehicleEffectiveDatesModalView({
  vehicleId,
  registrationNo,
  vehicleForm = {},
  initialSection = "basic",
  targetFieldName,
  transporterOptions = [],
  activeRtoCodes = [],
  activeVehicleTypes = [],
  activeFuelTypes = [],
  onBack,
  onVehicleUpdated,
}: VehicleEffectiveDatesModalViewProps) {
  useWeightDecimals() // re-render when the KG decimals load from the Units Master

  // Scroll to top on mount for history view
  useEffect(() => {
    const container = document.querySelector('[data-slot="dialog-content"]') || document.querySelector('.overflow-y-auto');
    if (container) {
      setTimeout(() => { container.scrollTop = 0; }, 10);
    }
  }, []);

  const queryClient = useQueryClient()
  const { toast } = useToast()
  const resolvedRtoCodes = useActiveRtoCodes(activeRtoCodes)

  const getTodayStr = () => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
  }

  const [activeSection, setActiveSection] = useState<HistorySection>(toHistorySection(initialSection))
  const [isAdding, setIsAdding] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  // Tracks the version currently loaded via "Edit" (its row ids + original
  // W.E.F date) so that saving under a CHANGED date can delete the original
  // rows instead of leaving a stale duplicate version behind at the old date.
  const [editingVersion, setEditingVersion] = useState<{ ids: number[]; wefDate: string } | null>(null)
  const wefDateInputRef = useRef<HTMLInputElement | null>(null)
  const [uploadingKey, setUploadingKey] = useState<string | null>(null)

  const handleDocUpload = async (file: File, key: string) => {
    try {
      setUploadingKey(key)
      const res = await orderApi.uploadFile(file)
      if (res?.success && res.data?.url) {
        setNewVersionForm((prev) => ({ ...prev, [key]: res.data.url }))
        toast({ title: "Success", description: "File uploaded successfully" })
      } else {
        throw new Error(extractErrorMessage(res, "Upload failed"))
      }
    } catch (err: any) {
      toast({ title: "Error", description: extractErrorMessage(err, "Failed to upload file"), variant: "destructive" })
    } finally {
      setUploadingKey(null)
    }
  }

  const getInitialFormState = () => ({
    wefDate: getTodayStr(),
    // Basic
    registration_no: vehicleForm.registration_no || "",
    vehicle_type: vehicleForm.vehicle_type || "",
    transporter: vehicleForm.transporter || "",
    status: vehicleForm.status || "Active",
    fuel_type: vehicleForm.fuel_type || "Diesel",
    rto: vehicleForm.rto || "",
    rto_id: vehicleForm.rto_id ? String(vehicleForm.rto_id) : "",
    additional_transporter_ids: (vehicleForm.additional_transporter_ids || []).map((id: number) => String(id)),
    // Weights
    gvw: vehicleForm.gvw ?? "",
    ulw: vehicleForm.ulw ?? "",
    passing: vehicleForm.passing ?? "",
    // Tax & Compliance
    road_tax: vehicleForm.road_tax?.split("T")[0] || "",
    life_time_tax: vehicleForm.life_time_tax?.split("T")[0] || "",
    pollution: vehicleForm.pollution?.split("T")[0] || "",
    insurance: vehicleForm.insurance?.split("T")[0] || "",
    fitness: vehicleForm.fitness?.split("T")[0] || "",
    // Permits
    state_permit: vehicleForm.state_permit?.split("T")[0] || "",
    state_permit_type: vehicleForm.state_permit_type || "",
    national_permit: vehicleForm.national_permit?.split("T")[0] || "",
    // GPS
    gps_company: vehicleForm.gps_company || "",
    gps_type: vehicleForm.gps_type || "",
    gps_api_tracking_link: vehicleForm.gps_api_tracking_link || "",
    gps_valid_upto: vehicleForm.gps_valid_upto?.split("T")[0] || "",
    gps_installed_by: vehicleForm.gps_installed_by || "",
    // Documents (URLs)
    rc_image: vehicleForm.rc_image || "",
    road_tax_image: vehicleForm.road_tax_image || "",
    life_time_tax_image: vehicleForm.life_time_tax_image || "",
    pollution_image: vehicleForm.pollution_image || "",
    insurance_image: vehicleForm.insurance_image || "",
    fitness_image: vehicleForm.fitness_image || "",
    state_permit_image: vehicleForm.state_permit_image || "",
    national_permit_image: vehicleForm.national_permit_image || "",
  })

  const [newVersionForm, setNewVersionForm] = useState<Record<string, any>>(getInitialFormState())

  useEffect(() => {
    setNewVersionForm(getInitialFormState())
  }, [vehicleForm, activeSection])

  useEffect(() => {
    if (isAdding && wefDateInputRef.current) {
      setTimeout(() => wefDateInputRef.current?.focus(), 100)
    }
  }, [isAdding, activeSection])

  useEffect(() => {
    setActiveSection(toHistorySection(initialSection))
    setIsAdding(true)
    setEditingVersion(null)
  }, [initialSection])

  const { data: historyData, isLoading, refetch } = useQuery({
    queryKey: ["vehicle-history-modal", vehicleId],
    queryFn: async () => {
      if (!vehicleId) return []
      const res = await masterHistoryApi.getHistory("vehicle_master", vehicleId)
      if (res?.success && Array.isArray(res.data)) {
        return res.data.map((item: any) => ({
          ...item,
          fieldName: item.fieldName === "Transporter" ? "Primary Transporter" : item.fieldName,
          wefDate: item.applicableFrom || item.wef_date || item.createdAt,
        }))
      }
      return []
    },
    enabled: !!vehicleId,
    staleTime: 0,
    refetchOnMount: "always",
  })

  const sectionTitles: Record<HistorySection, string> = {
    basic: "Basic Details History Table",
    weights: "Weights History Table",
    compliance: "Compliance & Documents History Table",
    gps: "GPS Tracking History Table",
  }

  const DEDICATED_COLUMNS: Record<HistorySection, string[]> = {
    basic: ["Registration No", "Vehicle Type", "Primary Transporter", "Status", "Fuel Type", "RTO Code (Reference)", "Additional Transporters", "RC Image"],
    weights: ["GVW (KGS)", "ULW (KGS)", "Passing (KGS)"],
    compliance: [
      "Road Tax Expiry", "Life Time Tax", "Pollution Expiry", "Insurance Expiry", "Fitness Expiry",
      "State Permit Expiry", "National Permit Expiry",
      "Road Tax Image", "Life Time Tax Image", "Pollution Image", "Insurance Image", "Fitness Image", "State Permit Image", "National Permit Image",
    ],
    gps: ["GPS Company", "GPS Type", "GPS API/Tracking Link", "GPS Valid Upto", "GPS Installed By"],
  }

  const FIELD_LABEL_TO_KEY: Record<string, string> = {
    "Registration No": "registration_no",
    "Vehicle Type": "vehicle_type",
    "Primary Transporter": "transporter",
    "Status": "status",
    "Fuel Type": "fuel_type",
    "RTO Code (Reference)": "rto_id",
    "Additional Transporters": "additional_transporter_ids",
    "GVW (KGS)": "gvw",
    "ULW (KGS)": "ulw",
    "Passing (KGS)": "passing",
    "Road Tax Expiry": "road_tax",
    "Life Time Tax": "life_time_tax",
    "Pollution Expiry": "pollution",
    "Insurance Expiry": "insurance",
    "Fitness Expiry": "fitness",
    "State Permit Expiry": "state_permit",
    "National Permit Expiry": "national_permit",
    "GPS Company": "gps_company",
    "GPS Type": "gps_type",
    "GPS API/Tracking Link": "gps_api_tracking_link",
    "GPS Valid Upto": "gps_valid_upto",
    "GPS Installed By": "gps_installed_by",
    "RC Image": "rc_image",
    "Road Tax Image": "road_tax_image",
    "Life Time Tax Image": "life_time_tax_image",
    "Pollution Image": "pollution_image",
    "Insurance Image": "insurance_image",
    "Fitness Image": "fitness_image",
    "State Permit Image": "state_permit_image",
    "National Permit Image": "national_permit_image",
  }

  // Reference fields are logged as "Readable Label (#id)" - human-readable in the
  // audit table, but the "(#id)" suffix lets handleEditVersion reliably restore
  // the exact original selection instead of re-matching by name (which breaks if
  // two records ever share a display name).
  const getRtoLabel = (id: any) => {
    if (!id) return "—"
    const found = resolvedRtoCodes.find((r: any) => String(r.id) === String(id))
    return found ? `${found.code ? `${found.code} - ` : ""}${found.rto_name || found.name} (#${found.id})` : id
  }

  const getTransporterListLabel = (ids: any[]) => {
    if (!ids || ids.length === 0) return "—"
    const names = ids.map((id: any) => {
      const found = transporterOptions.find((t: any) => String(t.id) === String(id))
      return found ? `${found.transporter_name} (#${found.id})` : `#${id}`
    })
    return names.join(", ")
  }

  // Pulls every "(#123)" id out of a logged reference string, e.g. turns
  // "Modi Roadways (#12), Sharma Transport (#7)" back into [12, 7]. Returns []
  // for older history rows logged before this format existed (plain names,
  // no "(#id)" suffix) - those fields just fall back to the current live value.
  const parseIdsFromLabel = (label: string): string[] => {
    if (!label) return []
    const matches = [...label.matchAll(/\(#(\d+)\)/g)]
    return matches.map((m) => m[1])
  }

  // The history table shows clean names to the user - the "(#id)" suffix logged
  // alongside them (see getRtoLabel/getTransporterListLabel) is only there for
  // handleEditVersion to parse back reliably, not meant to be visible.
  const getSnapshotValue = (version: any, fieldName: string): string => {
    const raw = version.snapshot?.[fieldName] ?? "—"
    return displayVal(raw.replace(/\s*\(#\d+\)/g, ""))
  }

  const draftRows = useDraftHistoryRows("vehicle_master", activeSection)
  const rawItems = (vehicleId ? (historyData || []) : draftRows).filter((item: any) => DEDICATED_COLUMNS[activeSection].includes(item.fieldName))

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

  const { lockState, isLocked } = useHistoryLockStatus("vehicle_master", vehicleId, activeSection)

  const handleSaveNewVersion = async () => {
    if (!newVersionForm.wefDate) {
      toast({ title: "Validation Error", description: "Applicable From Date (W.E.F.) is required", variant: "destructive" })
      return
    }

    try {
      setIsSaving(true)

      const logEntries = DEDICATED_COLUMNS[activeSection].map((label) => {
        const key = FIELD_LABEL_TO_KEY[label]
        const isRtoRef = key === "rto_id"
        const isTransporterList = key === "additional_transporter_ids"
        const oldValue = isRtoRef
          ? getRtoLabel(vehicleForm[key])
          : isTransporterList
            ? getTransporterListLabel(vehicleForm[key] || [])
            : (vehicleForm[key] ?? "—")
        const newValue = isRtoRef
          ? getRtoLabel(newVersionForm[key])
          : isTransporterList
            ? getTransporterListLabel((newVersionForm[key] || []).map((v: any) => parseInt(v, 10)))
            : (newVersionForm[key] || "—")
        return { fieldName: label, oldValue: String(oldValue), newValue: String(newValue) }
      })

      const todayStr = getTodayStr()
      let masterUpdatePayload: Record<string, any> | undefined
      if (Boolean(newVersionForm.wefDate)) {
        const sectionKeys = DEDICATED_COLUMNS[activeSection].map((label) => FIELD_LABEL_TO_KEY[label])
        masterUpdatePayload = {}
        for (const key of sectionKeys) {
          if (key === "rto_id") {
            masterUpdatePayload[key] = newVersionForm[key] || null
          } else if (key === "additional_transporter_ids") {
            masterUpdatePayload[key] = (newVersionForm[key] || []).map((v: any) => parseInt(v, 10))
          } else {
            masterUpdatePayload[key] = newVersionForm[key]
          }
        }
      }

      const deleteOldIds =
        editingVersion && editingVersion.wefDate !== newVersionForm.wefDate && editingVersion.ids.length > 0
          ? editingVersion.ids
          : undefined

      const saveRes = await submitHistoryVersion({
        masterType: "vehicle_master",
        recordId: vehicleId,
        section: activeSection,
        applicableFrom: newVersionForm.wefDate,
        entries: logEntries,
        deleteOldIds,
        masterUpdatePayload,
        syncToMaster: Boolean(masterUpdatePayload),
      })

      if (!saveRes?.pending) {
        if (vehicleId && masterUpdatePayload) {
          const updated = await vehicleMasterApi.getById(vehicleId)
          if (updated?.success && updated.data && onVehicleUpdated) {
            onVehicleUpdated(updated.data)
          }
        }
        if (!vehicleId && onVehicleUpdated) {
          onVehicleUpdated(computeMergedDraftMasterData("vehicle_master", vehicleForm))
        }
        toast({
          title: saveRes?.draft ? "Draft Version Added" : "Effective Version Saved",
          description: `New ${sectionTitles[activeSection]} version logged with W.E.F. date ${newVersionForm.wefDate}`,
        })
      }

      setEditingVersion(null)
      setIsAdding(false)
      if (vehicleId) {
        await invalidateMasterHistoryAndLocks(queryClient, "vehicle_master", vehicleId, [
        ["vehicle_master"],
        ["vehicle-history-modal", vehicleId],
        ["vehicle-sectional-history"],
      ])
        await refetch()
      }
    } catch (err: any) {
      await invalidateMasterHistoryAndLocks(queryClient, "vehicle_master", vehicleId)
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

      if (key === "rto_id") {
        // Parse the id back out of "MH12 - Mumbai RTO (#5)". Older rows logged
        // before this format existed have no "(#id)" - leave at current value.
        const ids = parseIdsFromLabel(loggedValue)
        if (ids.length > 0) overrides.rto_id = ids[0]
      } else if (key === "additional_transporter_ids") {
        const ids = parseIdsFromLabel(loggedValue)
        if (ids.length > 0) overrides.additional_transporter_ids = ids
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
        masterType: "vehicle_master",
        recordId: vehicleId,
        section: activeSection,
        ids,
        applicableFrom: wefDate,
      })
      if (!res?.pending) {
        if (!vehicleId && onVehicleUpdated) {
          onVehicleUpdated(computeMergedDraftMasterData("vehicle_master", vehicleForm))
        }
        toast({ title: "Success", description: "Version deleted successfully." })
      }
      if (vehicleId) {
        await invalidateMasterHistoryAndLocks(queryClient, "vehicle_master", vehicleId, [
        ["vehicle_master"],
        ["vehicle-history-modal", vehicleId],
        ["vehicle-sectional-history"],
      ])
        await refetch()
      }
    } catch (err: any) {
      await invalidateMasterHistoryAndLocks(queryClient, "vehicle_master", vehicleId)
      toast({ title: "Error", description: err.message || "Failed to delete version.", variant: "destructive" })
    }
  }

  // Same list as the Primary Transporter dropdown on the vehicle form: the built-in ownership options first,
  // then the transporter master.
  const primaryTransporterNames = useMemo(() => {
    const builtIns = ["Company Vehicle", "Party Vehicle", "Attached Vehicle"]
    const names = Array.from(
      new Set<string>(
        transporterOptions
          .map((t: any) => String(t?.transporter_name || "").trim())
          .filter((n: string) => n && !builtIns.includes(n))
      )
    ).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }))
    const current = String(vehicleForm.transporter || "").trim()
    const extra = current && !builtIns.includes(current) && !names.includes(current) ? [current] : []
    return [...builtIns, ...extra, ...names]
  }, [transporterOptions, vehicleForm.transporter])

  const renderField = (label: string) => {
    const key = FIELD_LABEL_TO_KEY[label]
    const isDate = ["road_tax", "life_time_tax", "pollution", "insurance", "fitness", "state_permit", "national_permit", "gps_valid_upto"].includes(key)
    const isNumeric = ["gvw", "ulw", "passing"].includes(key)
    const isImage = key.endsWith("_image")

    if (key === "vehicle_type") {
      const activeNames = activeVehicleTypes
        .map((t: any) => String(t?.name || "").trim())
        .filter(Boolean)
      const rawType = String(newVersionForm.vehicle_type || "").trim()
      const matchedActive = activeNames.find((name) => name.toLowerCase() === rawType.toLowerCase())
      const selectVal = matchedActive || rawType
      const hasLegacyValue = Boolean(rawType && !matchedActive)
      return (
        <Select value={selectVal} onValueChange={(val) => setNewVersionForm(prev => ({ ...prev, vehicle_type: val }))}>
          <SelectTrigger className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors">
            <SelectValue placeholder="Select Vehicle Type" />
          </SelectTrigger>
          <SelectContent>
            {activeNames.map((name) => (
              <SelectItem key={name} value={name}>{name}</SelectItem>
            ))}
            {hasLegacyValue && <SelectItem value={rawType}>{rawType}</SelectItem>}
          </SelectContent>
        </Select>
      )
    }
    if (key === "transporter") {
      return (
        <Combobox
          options={primaryTransporterNames.map((name) => ({ value: name, label: name }))}
          value={newVersionForm.transporter}
          onValueChange={(val: string) => setNewVersionForm(prev => ({ ...prev, transporter: val }))}
          placeholder="Select primary transporter"
          searchPlaceholder="Search primary transporter..."
          className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
        />
      )
    }
    if (key === "additional_transporter_ids") {
      return (
        <MultiCombobox
          options={transporterOptions.map((t: any) => ({ value: String(t.id), label: t.transporter_name }))}
          values={newVersionForm.additional_transporter_ids || []}
          onValuesChange={(vals) => setNewVersionForm(prev => ({ ...prev, additional_transporter_ids: vals }))}
          placeholder="Select additional transporters"
          searchPlaceholder="Search transporters..."
          className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
        />
      )
    }
    if (key === "status") {
      return (
        <Select clearable={false} value={newVersionForm.status || "Active"} onValueChange={(val) => setNewVersionForm(prev => ({ ...prev, status: val }))}>
          <SelectTrigger className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors">
            <SelectValue placeholder="Select Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="Active">Active</SelectItem>
            <SelectItem value="Inactive">Inactive</SelectItem>
          </SelectContent>
        </Select>
      )
    }
    if (key === "fuel_type") {
      const activeNames = activeFuelTypes
        .filter((f: any) => String(f?.status || "").trim().toLowerCase() === "active")
        .map((f: any) => String(f?.name || "").trim())
        .filter(Boolean)
      const rawFuel = String(newVersionForm.fuel_type || "").trim()
      const matchedActive = activeNames.find((name) => name.toLowerCase() === rawFuel.toLowerCase()) || ""
      return (
        <Select value={matchedActive} onValueChange={(val) => setNewVersionForm(prev => ({ ...prev, fuel_type: val }))}>
          <SelectTrigger className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors">
            <SelectValue placeholder="Select Fuel Type" />
          </SelectTrigger>
          <SelectContent>
            {activeNames.map((name) => (
              <SelectItem key={name} value={name}>{name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      )
    }
    if (key === "rto_id") {
      return (
        <RtoCodeSelect
          value={newVersionForm.rto_id}
          activeRtoCodes={activeRtoCodes}
          onValueChange={(val) => setNewVersionForm(prev => ({ ...prev, rto_id: val }))}
          placeholder="Select RTO Code (Reference)"
          triggerClassName="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors w-full"
        />
      )
    }
    if (key === "gps_company" || key === "gps_type" || key === "gps_installed_by") {
      return (
        <GpsLookupSelect
          type={key}
          value={newVersionForm[key]}
          placeholder="Select"
          onChange={(val) => setNewVersionForm(prev => ({ ...prev, [key]: val }))}
          className="h-9 w-full text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
        />
      )
    }
    if (isImage) {
      return (
        <FileUploadField
          accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif,.pdf"
          value={newVersionForm[key]}
          uploading={uploadingKey === key}
          helperText="Max file size: 20 MB"
          className="space-y-1.5"
          onFilesSelected={(files) => { if (files[0]) handleDocUpload(files[0], key) }}
          onRemove={() => setNewVersionForm((prev) => ({ ...prev, [key]: "" }))}
        />
      )
    }
    if (key === "passing") {
      return (
        <Input
          type="number"
          readOnly
          className="h-9 text-xs bg-slate-100 rounded-lg border-slate-200 shadow-xs cursor-not-allowed"
          value={newVersionForm.passing ?? ""}
          placeholder="0"
        />
      )
    }

    return (
      <Input
        type={isDate ? "date" : isNumeric ? "number" : "text"}
        step={isNumeric ? "any" : undefined}
        className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
        value={newVersionForm[key] ?? ""}
        onChange={(e) => {
          const val = e.target.value
          setNewVersionForm(prev => {
            const next = { ...prev, [key]: val }
            if (key === "gvw" || key === "ulw") {
              const gvw = key === "gvw" ? val : prev.gvw
              const ulw = key === "ulw" ? val : prev.ulw
              next.passing = gvw !== "" && ulw !== "" ? String(Number(gvw) - Number(ulw)) : ""
            }
            return next
          })
        }}
        placeholder={isImage ? "Paste file URL" : isNumeric ? "0" : label}
      />
    )
  }

  const SECTION_TABS: { key: HistorySection; label: string; icon: any; activeClass: string }[] = [
    { key: "basic", label: "Basic Details History", icon: Truck, activeClass: "bg-slate-900" },
    { key: "weights", label: "Weights History", icon: Scale, activeClass: "bg-blue-600" },
    { key: "compliance", label: "Compliance & Documents History", icon: ShieldCheck, activeClass: "bg-amber-600" },
    { key: "gps", label: "GPS Tracking History", icon: Satellite, activeClass: "bg-indigo-600" },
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
            <ArrowLeft className="h-4 w-4" /> Back to Vehicle Form
          </Button>
        </div>

        <div className="border-b pb-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Clock className="h-4 w-4 text-blue-600" />
            Vehicle Effective-Dated Versions & History
          </h2>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            Vehicle: <span className="font-bold text-slate-800">{registrationNo || `#${vehicleId}`}</span>
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {SECTION_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => { setActiveSection(tab.key); setIsAdding(false) }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${activeSection === tab.key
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

      <div className="mb-4 flex items-center justify-between bg-slate-50 p-2.5 rounded-lg border border-slate-200">
        <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5 uppercase tracking-wider">
          <Truck className="h-3.5 w-3.5 text-blue-600" />
          {sectionTitles[activeSection]}
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-[10px] bg-white text-slate-700 border-slate-300">
            {groupedVersions.length} {groupedVersions.length === 1 ? "Version" : "Versions"}
          </Badge>
          <Button
            type="button"
            size="sm"
            disabled={Boolean(vehicleId) && isLocked && !isAdding}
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
        </div>
      </div>

      <HistoryPendingBanner
        masterType="vehicle_master"
        recordId={vehicleId}
        lockState={lockState}
        extraInvalidateKeys={[["vehicle_master"], ["vehicle-history-modal", vehicleId], ["vehicle-sectional-history"]]}
      />

      {isAdding && (
        <div className="p-4 bg-gradient-to-br from-emerald-50 to-white rounded-2xl border border-emerald-200 shadow-sm space-y-4 animate-in fade-in-50">
          <div className="flex items-center gap-2 border-b border-emerald-200/80 pb-3">
            <span className="flex items-center justify-center h-6 w-6 rounded-full bg-emerald-100 shrink-0">
              <Calendar className="h-3.5 w-3.5 text-emerald-700" />
            </span>
            <span className="text-xs font-bold text-emerald-900 tracking-wide">
              Log New {sectionTitles[activeSection].replace(" History Table", "").toUpperCase()} Version (Applicable From Date)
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

            {DEDICATED_COLUMNS[activeSection].map((label) => (
              <div key={label} className="space-y-1.5">
                <Label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide flex items-center gap-1.5">
                  {label}
                  {FIELD_LABEL_TO_KEY[label] === "passing" && (
                    <span className="inline-flex items-center gap-0.5 text-[9px] font-semibold text-slate-400 bg-slate-100 px-1 py-0.5 rounded border border-slate-200 normal-case tracking-normal">
                      <Lock className="h-2.5 w-2.5" /> Auto
                    </span>
                  )}
                </Label>
                {renderField(label)}
              </div>
            ))}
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
                {DEDICATED_COLUMNS[activeSection].map((label) => (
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

                    {DEDICATED_COLUMNS[activeSection].map((label) => {
                      const cellValue = getSnapshotValue(version, label)
                      return (
                        <td key={label} className="py-2.5 px-3 border-r border-slate-200 text-slate-700 font-medium">
                          {isFileUrl(cellValue) ? (
                            <FileLink url={cellValue} />
                          ) : (
                            (fmtHistoryWeight(label, cellValue, getWeightDecimals()) ?? fmtHistoryAmount(label, cellValue) ?? cellValue)
                          )}
                        </td>
                      )
                    })}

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
