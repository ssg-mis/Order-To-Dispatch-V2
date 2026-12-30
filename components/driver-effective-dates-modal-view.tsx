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
  MapPin,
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
import { masterHistoryApi, driverMasterApi, orderApi } from "@/lib/api-service"
import { HistoryPendingBanner } from "@/components/masters/HistoryPendingBanner"
import { invalidateMasterHistoryAndLocks, submitHistoryVersion, submitHistoryVersionDelete, useHistoryLockStatus } from "@/lib/history-version-submit"
import { useDraftHistoryRows, computeMergedDraftMasterData } from "@/lib/draft-history-store"
import { extractErrorMessage } from "@/lib/error-message"
import { RtoCodeSelect, useActiveRtoCodes } from "@/components/masters/forms/RtoCodeSelect"
import { AddressLocationFields } from "@/components/masters/forms/AddressLocationFields"
import { FileUploadField } from "@/components/file-upload-field"
import { FileLink, isFileUrl } from "@/components/file-link"
import { useToast } from "@/hooks/use-toast"

import { fmtDate, fmtDateTime, fmtHistoryAmount } from "@/lib/table-format"

// Display-only: ISO dates (yyyy-mm-dd[...]) shown as dd/mm/yyyy; other text untouched.
const dispVal = (v: any): any =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/.test(v.trim()) ? fmtDate(v.trim().slice(0, 10)) : v
const isDateLabel = (l: string) => /(valid|upto|w\.e\.f|effective date|expiry)/i.test(l)

type DriverSectionType = "basic" | "license_rto" | "identity_address"

interface DriverEffectiveDatesModalViewProps {
  driverId: number
  driverName: string
  driverForm?: Record<string, any>
  initialSection: DriverSectionType
  targetFieldName?: string
  activeRtoCodes?: any[]
  activeStates?: any[]
  onBack: () => void
  onDriverUpdated?: (data: any) => void
}

export function DriverEffectiveDatesModalView({
  driverId,
  driverName,
  driverForm = {},
  initialSection = "basic",
  targetFieldName,
  activeRtoCodes = [],
  activeStates = [],
  onBack,
  onDriverUpdated,
}: DriverEffectiveDatesModalViewProps) {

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

  const [activeSection, setActiveSection] = useState<DriverSectionType>(initialSection)
  const [isAdding, setIsAdding] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  // Tracks the version currently loaded via "Edit" (its row ids + original
  // W.E.F date) so that saving under a CHANGED date can delete the original
  // rows instead of leaving a stale duplicate version behind at the old date.
  const [editingVersion, setEditingVersion] = useState<{ ids: number[]; wefDate: string } | null>(null)
  const wefDateInputRef = useRef<HTMLInputElement | null>(null)

  const getInitialFormState = () => ({
    wefDate: getTodayStr(),
    // Basic
    driver_name: driverForm.driver_name || "",
    mobile_no: driverForm.mobile_no || "",
    email_id: driverForm.email_id || "",
    status: driverForm.status || "Active",
    // License & RTO
    driving_licence_no: driverForm.driving_licence_no || "",
    rto_id: driverForm.rto_id ? String(driverForm.rto_id) : "",
    trans_valid_upto: driverForm.trans_valid_upto?.split("T")[0] || "",
    lmv_valid_upto: driverForm.lmv_valid_upto?.split("T")[0] || "",
    dl_upload: driverForm.dl_upload || "",
    // Identity & Address
    aadhaar_no: driverForm.aadhaar_no || "",
    aadhaar_upload: driverForm.aadhaar_upload || "",
    pan_no: driverForm.pan_no || "",
    pan_upload: driverForm.pan_upload || "",
    address_line1: driverForm.address_line1 || "",
    state_id: driverForm.state_id ? String(driverForm.state_id) : "",
    district: driverForm.district || "",
    sub_district: driverForm.sub_district || "",
    thana: driverForm.thana || "",
    post: driverForm.post || "",
    city: driverForm.city || "",
    pincode: driverForm.pincode || "",
  })

  const [newVersionForm, setNewVersionForm] = useState<Record<string, any>>(getInitialFormState())

  useEffect(() => {
    setNewVersionForm(getInitialFormState())
  }, [driverForm, activeSection])

  useEffect(() => {
    if (isAdding && wefDateInputRef.current) {
      setTimeout(() => wefDateInputRef.current?.focus(), 100)
    }
  }, [isAdding, activeSection])

  useEffect(() => {
    setActiveSection(initialSection)
    setIsAdding(true)
    setEditingVersion(null)
  }, [initialSection])

  const { data: historyData, isLoading, refetch } = useQuery({
    queryKey: ["driver-history-modal", driverId],
    queryFn: async () => {
      if (!driverId) return []
      const res = await masterHistoryApi.getHistory("driver_master", driverId)
      if (res?.success && Array.isArray(res.data)) {
        return res.data.map((item: any) => ({
          ...item,
          fieldName:
            item.fieldName === "RTO Code"
              ? "RTO Code (Reference)"
              : item.fieldName === "Address"
                ? "Address Line"
                : item.fieldName,
          wefDate: item.applicableFrom || item.wef_date || item.createdAt,
        }))
      }
      return []
    },
    enabled: !!driverId,
    staleTime: 0,
    refetchOnMount: "always",
  })

  const sectionTitles: Record<DriverSectionType, string> = {
    basic: "Basic Details History Table",
    license_rto: "License & RTO History Table",
    identity_address: "Identity & Address History Table",
  }

  const DEDICATED_COLUMNS: Record<DriverSectionType, string[]> = {
    basic: ["Driver Name", "Mobile No", "Email ID", "Status"],
    license_rto: ["Driving Licence No", "RTO Code (Reference)", "Trans Valid Upto", "LMV Valid Upto", "Driving Licence Upload"],
    identity_address: ["Aadhaar No", "Aadhaar Upload", "PAN No", "PAN Upload", "Address Line", "State", "District", "Sub-District", "Thana", "Post", "City", "Pincode"],
  }

  const FIELD_LABEL_TO_KEY: Record<string, string> = {
    "Driver Name": "driver_name",
    "Mobile No": "mobile_no",
    "Email ID": "email_id",
    "Status": "status",
    "Driving Licence No": "driving_licence_no",
    "RTO Code (Reference)": "rto_id",
    "Trans Valid Upto": "trans_valid_upto",
    "LMV Valid Upto": "lmv_valid_upto",
    "Driving Licence Upload": "dl_upload",
    "Aadhaar No": "aadhaar_no",
    "Aadhaar Upload": "aadhaar_upload",
    "PAN No": "pan_no",
    "PAN Upload": "pan_upload",
    "Address Line": "address_line1",
    "State": "state_id",
    "District": "district",
    "Sub-District": "sub_district",
    "Thana": "thana",
    "Post": "post",
    "City": "city",
    "Pincode": "pincode",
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

  const getStateLabel = (id: any) => {
    if (!id) return "—"
    const found = activeStates.find((s: any) => String(s.id) === String(id))
    return found ? `${found.state_name} (#${found.id})` : id
  }

  const parseIdFromLabel = (label: string): string | null => {
    if (!label) return null
    const match = label.match(/\(#(\d+)\)/)
    return match ? match[1] : null
  }

  // The history table shows clean names to the user - the "(#id)" suffix logged
  // alongside reference fields is only there for handleEditVersion to parse back
  // reliably, not meant to be visible.
  const getSnapshotValue = (version: any, fieldName: string): string => {
    const raw = version.snapshot?.[fieldName] ?? "—"
    return raw.replace(/\s*\(#\d+\)/g, "")
  }

  const draftRows = useDraftHistoryRows("driver_master", activeSection)
  const rawItems = (driverId ? (historyData || []) : draftRows).filter((item: any) => DEDICATED_COLUMNS[activeSection].includes(item.fieldName))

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
        dateMap.set(key, { wefDate: key, changedByName: item.changedByName || "—", approvedByName: item.approvedByName || null, approvedAt: item.approvedAt || null, changes: [], ids: [] })
      }

      const entry = dateMap.get(key)
      if (item.id && !entry.ids.includes(item.id)) entry.ids.push(item.id)
      if (item.fieldName) {
        entry.changes.push({ id: item.id, fieldName: item.fieldName, oldValue: item.oldValue, newValue: item.newValue })
        if (item.changedByName) entry.changedByName = item.changedByName
        if (item.approvedByName) { entry.approvedByName = item.approvedByName; entry.approvedAt = item.approvedAt }
        entry.changedAt = item.createdAt || item.updatedAt || item.changedAt || entry.changedAt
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

  const { lockState, isLocked } = useHistoryLockStatus("driver_master", driverId, activeSection)

  const handleSaveNewVersion = async () => {
    if (!newVersionForm.wefDate) {
      toast({ title: "Validation Error", description: "Applicable From Date (W.E.F.) is required", variant: "destructive" })
      return
    }
    if (activeSection === "identity_address") {
      const pin = (newVersionForm.pincode || "").toString().trim()
      if (pin && !/^[0-9]{6}$/.test(pin)) {
        toast({ title: "Validation Error", description: "PIN Code must be exactly 6 digits", variant: "destructive" })
        return
      }
    }

    try {
      setIsSaving(true)

      const logEntries = DEDICATED_COLUMNS[activeSection].map((label) => {
        const key = FIELD_LABEL_TO_KEY[label]
        const isRtoRef = key === "rto_id"
        const isStateRef = key === "state_id"
        const oldValue = isRtoRef
          ? getRtoLabel(driverForm[key])
          : isStateRef
            ? getStateLabel(driverForm[key])
            : (driverForm[key] || "—")
        const newValue = isRtoRef
          ? getRtoLabel(newVersionForm[key])
          : isStateRef
            ? getStateLabel(newVersionForm[key])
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
            masterUpdatePayload[key] = newVersionForm[key] ? parseInt(newVersionForm[key], 10) : null
          } else if (key === "state_id") {
            masterUpdatePayload[key] = newVersionForm[key] ? parseInt(newVersionForm[key], 10) : null
            const selectedState = activeStates.find((s: any) => String(s.id) === String(newVersionForm[key]))
            if (selectedState) masterUpdatePayload.state = selectedState.state_name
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
        masterType: "driver_master",
        recordId: driverId,
        section: activeSection,
        applicableFrom: newVersionForm.wefDate,
        entries: logEntries,
        deleteOldIds,
        masterUpdatePayload,
        syncToMaster: Boolean(masterUpdatePayload),
      })

      if (!saveRes?.pending) {
        if (driverId && masterUpdatePayload) {
          const updated = await driverMasterApi.getById(driverId)
          if (updated?.success && updated.data && onDriverUpdated) {
            onDriverUpdated(updated.data)
          }
        }
        if (!driverId && onDriverUpdated) {
          onDriverUpdated(computeMergedDraftMasterData("driver_master", driverForm))
        }
        toast({
          title: saveRes?.draft ? "Draft Version Added" : "Effective Version Saved",
          description: `New ${sectionTitles[activeSection]} version logged with W.E.F. date ${newVersionForm.wefDate}`,
        })
      }

      setEditingVersion(null)
      setIsAdding(false)
      if (driverId) {
        await invalidateMasterHistoryAndLocks(queryClient, "driver_master", driverId, [
        ["master-drivers"],
        ["driver-history-modal", driverId],
        ["driver-sectional-history"],
      ])
        await refetch()
      }
    } catch (err: any) {
      await invalidateMasterHistoryAndLocks(queryClient, "driver_master", driverId)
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

      if (key === "rto_id" || key === "state_id") {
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
        masterType: "driver_master",
        recordId: driverId,
        section: activeSection,
        ids,
        applicableFrom: wefDate,
      })
      if (!res?.pending) {
        if (!driverId && onDriverUpdated) {
          onDriverUpdated(computeMergedDraftMasterData("driver_master", driverForm))
        }
        toast({ title: "Success", description: "Version deleted successfully." })
      }
      if (driverId) {
        await invalidateMasterHistoryAndLocks(queryClient, "driver_master", driverId, [
        ["master-drivers"],
        ["driver-history-modal", driverId],
        ["driver-sectional-history"],
      ])
        await refetch()
      }
    } catch (err: any) {
      await invalidateMasterHistoryAndLocks(queryClient, "driver_master", driverId)
      toast({ title: "Error", description: err.message || "Failed to delete version.", variant: "destructive" })
    }
  }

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

  const renderField = (label: string) => {
    const key = FIELD_LABEL_TO_KEY[label]
    const isDate = ["trans_valid_upto", "lmv_valid_upto"].includes(key)
    const isImage = key.endsWith("_upload")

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
    if (key === "pincode") {
      return (
        <Input
          type="text"
          className="h-9 text-xs font-mono bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
          value={newVersionForm.pincode ?? ""}
          onChange={(e) => setNewVersionForm(prev => ({ ...prev, pincode: e.target.value.replace(/[^0-9]/g, "").slice(0, 6) }))}
          placeholder="PIN Code (6 digits)"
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
          triggerClassName="h-9"
          onFilesSelected={(files) => { if (files[0]) handleDocUpload(files[0], key) }}
          onRemove={() => setNewVersionForm((prev) => ({ ...prev, [key]: "" }))}
        />
      )
    }

    return (
      <Input
        type={isDate ? "date" : "text"}
        className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
        value={newVersionForm[key] ?? ""}
        onChange={(e) => setNewVersionForm(prev => ({ ...prev, [key]: e.target.value }))}
        placeholder={label}
      />
    )
  }

  const ADDRESS_SECTION_LABELS = new Set(["Address Line", "State", "District", "Sub-District", "Thana", "Post", "City", "Pincode"])

  const SECTION_TABS: { key: DriverSectionType; label: string; icon: any; activeClass: string }[] = [
    { key: "basic", label: "Basic Details History", icon: User, activeClass: "bg-slate-900" },
    { key: "license_rto", label: "License & RTO History", icon: FileText, activeClass: "bg-blue-600" },
    { key: "identity_address", label: "Identity & Address History", icon: MapPin, activeClass: "bg-emerald-600" },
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
            <ArrowLeft className="h-4 w-4" /> Back to Driver Form
          </Button>
        </div>

        <div className="border-b pb-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Clock className="h-4 w-4 text-blue-600" />
            Driver Effective-Dated Versions & History
          </h2>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            Driver: <span className="font-bold text-slate-800">{driverName || `#${driverId}`}</span>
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
          <User className="h-3.5 w-3.5 text-blue-600" />
          {sectionTitles[activeSection]}
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-[10px] bg-white text-slate-700 border-slate-300">
            {groupedVersions.length} {groupedVersions.length === 1 ? "Version" : "Versions"}
          </Badge>
          <Button
            type="button"
            size="sm"
            disabled={Boolean(driverId) && isLocked && !isAdding}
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
        masterType="driver_master"
        recordId={driverId}
        lockState={lockState}
        extraInvalidateKeys={[["master-drivers"], ["driver-history-modal", driverId], ["driver-sectional-history"]]}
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

            {DEDICATED_COLUMNS[activeSection]
              .filter((label) => !(activeSection === "identity_address" && ADDRESS_SECTION_LABELS.has(label)))
              .map((label) => (
              <div key={label} className="space-y-1.5">
                <Label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">{label}</Label>
                {renderField(label)}
              </div>
            ))}
          </div>

          {activeSection === "identity_address" && (
            <div className="rounded-xl border border-slate-200 p-3.5 space-y-3 bg-slate-50/50">
              <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                <span className="text-xs font-bold text-slate-900">Address</span>
              </div>
              <div className="space-y-1.5">
                <Label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Address Line</Label>
                {renderField("Address Line")}
              </div>
              <AddressLocationFields
                value={newVersionForm as any}
                activeStates={activeStates}
                fieldClassName="bg-white"
                onChange={({ state: _stateName, state_id, ...rest }) =>
                  setNewVersionForm((prev) => ({
                    ...prev,
                    ...rest,
                    ...(state_id !== undefined ? { state_id: state_id ? String(state_id) : "" } : {}),
                  }))
                }
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Pincode</Label>
                  {renderField("Pincode")}
                </div>
              </div>
            </div>
          )}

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
                  <th key={label} className={`py-2.5 px-3 border-r border-slate-300 whitespace-nowrap ${isDateLabel(label) ? "text-right" : ""}`}>{label}</th>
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

                    {DEDICATED_COLUMNS[activeSection].map((label) => (
                      <td key={label} className={`py-2.5 px-3 border-r border-slate-200 text-slate-700 font-medium ${isDateLabel(label) ? "text-right" : ""}`}>
                        {isFileUrl(getSnapshotValue(version, label))
                          ? <FileLink url={getSnapshotValue(version, label)} />
                          : dispVal((fmtHistoryAmount(label, getSnapshotValue(version, label)) ?? getSnapshotValue(version, label)))}
                      </td>
                    ))}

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
