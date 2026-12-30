"use client"

import { useState, useMemo, useEffect, useRef } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowLeft,
  Calendar,
  Clock,
  User,
  Loader2,
  Warehouse,
  Users,
  UserCheck,
  FileText,
  Plus,
  Save,
  X,
  Trash2,
  Edit,
  ExternalLink,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { AgentTagsPicker } from "@/components/masters/forms/AgentTagsPicker"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Combobox } from "@/components/ui/combobox"
import { FileUploadField } from "@/components/file-upload-field"
import { masterHistoryApi, depotApi, orderApi } from "@/lib/api-service"
import { HistoryPendingBanner } from "@/components/masters/HistoryPendingBanner"
import { invalidateMasterHistoryAndLocks, submitHistoryVersion, submitHistoryVersionDelete, useHistoryLockStatus } from "@/lib/history-version-submit"
import { useDraftHistoryRows, computeMergedDraftMasterData } from "@/lib/draft-history-store"
import { fmtDate, fmtDateTime } from "@/lib/table-format"
import { useToast } from "@/hooks/use-toast"
import { FileLink } from "@/components/file-link"
import { useAddressLocationMasters } from "@/hooks/use-address-masters"

type DepotSectionType = "basic" | "tags" | "assigned" | "documents"

interface DepotEffectiveDatesModalViewProps {
  depotId: number
  depotName: string
  depotForm?: Record<string, any>
  initialSection: DepotSectionType
  targetFieldName?: string
  brokerOptions?: any[]
  salespersonOptions?: any[]
  customerOptions?: any[]
  activeStates?: any[]
  onBack: () => void
  onDepotUpdated?: (data: any) => void
}

export function DepotEffectiveDatesModalView({
  depotId,
  depotName,
  depotForm = {},
  initialSection = "basic",
  targetFieldName,
  brokerOptions = [],
  salespersonOptions = [],
  customerOptions = [],
  activeStates = [],
  onBack,
  onDepotUpdated,
}: DepotEffectiveDatesModalViewProps) {

  // Scroll to top on mount for history view
  useEffect(() => {
    const container = document.querySelector('[data-slot="dialog-content"]') || document.querySelector('.overflow-y-auto');
    if (container) {
      setTimeout(() => { container.scrollTop = 0; }, 10);
    }
  }, []);

  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { districts: addrDistricts, subDistricts: addrSubDistricts } = useAddressLocationMasters()

  const getTodayStr = () => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
  }

  const [activeSection, setActiveSection] = useState<DepotSectionType>(initialSection)
  const [isAdding, setIsAdding] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  // Tracks the version currently loaded via "Edit" (its row ids + original
  // W.E.F date) so that saving under a CHANGED date can delete the original
  // rows instead of leaving a stale duplicate version behind at the old date.
  const [editingVersion, setEditingVersion] = useState<{ ids: number[]; wefDate: string } | null>(null)
  const wefDateInputRef = useRef<HTMLInputElement | null>(null)

  const getInitialFormState = () => ({
    wefDate: getTodayStr(),
    depot_id: depotForm.depot_id || "",
    depot_name: depotForm.depot_name || "",
    status: depotForm.status || "Active",
    state_id: depotForm.state_id ? String(depotForm.state_id) : "",
    depot_address: depotForm.depot_address || "",
    district: depotForm.district || "",
    sub_district: depotForm.sub_district || "",
    thana: depotForm.thana || "",
    post: depotForm.post || "",
    city: depotForm.city || "",
    pincode: depotForm.pincode || "",
    assigned_to: depotForm.assigned_to ? String(depotForm.assigned_to) : "",
    agent_tags: Array.isArray(depotForm.agent_tags) ? JSON.parse(JSON.stringify(depotForm.agent_tags)) : [],
    agreement_paper_upload: depotForm.agreement_paper_upload || "",
    depot_owner_gst_certificate_upload: depotForm.depot_owner_gst_certificate_upload || "",
    pan_card_upload: depotForm.pan_card_upload || "",
    aadhaar_card_upload: depotForm.aadhaar_card_upload || "",
  })

  const [newVersionForm, setNewVersionForm] = useState<Record<string, any>>(getInitialFormState())

  useEffect(() => {
    setNewVersionForm(getInitialFormState())
  }, [depotForm, activeSection])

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
    queryKey: ["depot-history-modal", depotId],
    queryFn: async () => {
      if (!depotId) return []
      const res = await masterHistoryApi.getHistory("depots", depotId)
      if (res?.success && Array.isArray(res.data)) {
        return res.data.map((item: any) => ({
          ...item,
          wefDate: item.applicableFrom || item.wef_date || item.createdAt,
        }))
      }
      return []
    },
    enabled: !!depotId,
    staleTime: 0,
    refetchOnMount: "always",
  })

  const sectionTitles: Record<DepotSectionType, string> = {
    basic: "Depot Basic Details History Table",
    tags: "Salesman / Broker Tags History Table",
    assigned: "Assigned To History Table",
    documents: "Document Uploads History Table",
  }

  const DEDICATED_COLUMNS: Record<DepotSectionType, string[]> = {
    basic: ["Depot ID", "Depot Name", "Status", "State", "Depot Address", "District", "Sub-District", "Thana", "Post", "City", "Pincode"],
    tags: ["Salesman / Broker Tags"],
    assigned: ["Assigned To"],
    documents: ["Agreement Paper", "Depot Owner GST Certificate", "PAN Card", "Aadhaar Card"],
  }

  const FIELD_LABEL_TO_KEY: Record<string, string> = {
    "Depot ID": "depot_id",
    "Depot Name": "depot_name",
    "Status": "status",
    "State": "state_id",
    "Depot Address": "depot_address",
    "District": "district",
    "Sub-District": "sub_district",
    "Thana": "thana",
    "Post": "post",
    "City": "city",
    "Pincode": "pincode",
    "Salesman / Broker Tags": "agent_tags",
    "Assigned To": "assigned_to",
    "Agreement Paper": "agreement_paper_upload",
    "Depot Owner GST Certificate": "depot_owner_gst_certificate_upload",
    "PAN Card": "pan_card_upload",
    "Aadhaar Card": "aadhaar_card_upload",
  }

  const UPLOAD_KEYS = new Set(["agreement_paper_upload", "depot_owner_gst_certificate_upload", "pan_card_upload", "aadhaar_card_upload"])

  // "State" is logged as "Readable Label (#id)" so a historical version can
  // restore the exact original selection instead of re-matching by name (same
  // trick used across Vehicle/Driver/Transport/Ledger Group/Stock Group).
  const getStateLabel = (id: any) => {
    if (!id) return "—"
    const found = activeStates.find((s: any) => String(s.id) === String(id))
    return found ? `${found.state_name} (#${found.id})` : id
  }

  // "Assigned To" is logged as "Customer Name (#id)" (same trick as State) so a version can be restored by id.
  const getCustomerLabel = (id: any) => {
    if (!id) return "—"
    const found = customerOptions.find((c: any) => String(c.id) === String(id))
    return found ? `${found.customer_name} (#${found.id})` : String(id)
  }

  const parseIdFromLabel = (label: string): string | null => {
    if (!label) return null
    const match = label.match(/\(#(\d+)\)/)
    return match ? match[1] : null
  }

  // agent_tags mixes two entity types in one array, so each tag is logged as
  // "Name (Broker|Salesperson) (#type-id)" - the type prefix inside the id tag
  // lets a historical version be parsed back into the correct agent_type/agent_id
  // pair, not just a bare numeric id.
  const getAgentTagsLabel = (tags: any[]) => {
    if (!tags || tags.length === 0) return "—"
    return tags
      .map((t: any) => {
        const options = t.agent_type === "broker" ? brokerOptions : salespersonOptions
        const found = options.find((o: any) => o.id === t.agent_id)
        const name = found?.salesman_name || `#${t.agent_id}`
        const typeLabel = t.agent_type === "broker" ? "Broker" : "Salesperson"
        return `${name} (${typeLabel}) (#${t.agent_type}-${t.agent_id})`
      })
      .join(", ")
  }

  const parseAgentTagsFromLabel = (label: string): { agent_type: "broker" | "salesperson"; agent_id: number }[] => {
    if (!label) return []
    const matches = [...label.matchAll(/\(#(broker|salesperson)-(\d+)\)/g)]
    return matches.map((m) => ({ agent_type: m[1] as "broker" | "salesperson", agent_id: parseInt(m[2], 10) }))
  }

  const getSnapshotValue = (version: any, fieldName: string): string => {
    const raw = version.snapshot?.[fieldName] ?? "—"
    if (typeof raw !== "string") return raw
    return raw.replace(/\s*\(#[\w-]+\)/g, "")
  }

  // The history table shows Brokers and Salespersons as two separate columns. They are still logged as ONE
  // "Salesman / Broker Tags" value ("Name (Broker), Name (Salesperson)"), so split that text for display only.
  const getSnapshotTagNames = (version: any, type: "Broker" | "Salesperson"): string => {
    const raw = getSnapshotValue(version, "Salesman / Broker Tags")
    if (typeof raw !== "string" || !raw || raw === "—" || raw === "None") return "—"
    const names = [...raw.matchAll(/(.+?) \((Broker|Salesperson)\)(?:, |$)/g)]
      .filter((m) => m[2] === type)
      .map((m) => m[1].trim())
    return names.length ? names.join(", ") : "—"
  }

  const tableColumns: { label: string; tagType?: "Broker" | "Salesperson" }[] = DEDICATED_COLUMNS[activeSection].flatMap((label) =>
    label === "Salesman / Broker Tags"
      ? [{ label: "Brokers", tagType: "Broker" as const }, { label: "Salespersons", tagType: "Salesperson" as const }]
      : [{ label }]
  )

  const draftRows = useDraftHistoryRows("depots", activeSection)
  const rawItems = (depotId ? (historyData || []) : draftRows).filter((item: any) => DEDICATED_COLUMNS[activeSection].includes(item.fieldName))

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

  const { lockState, isLocked } = useHistoryLockStatus("depots", depotId, activeSection)

  const handleSaveNewVersion = async () => {
    if (!newVersionForm.wefDate) {
      toast({ title: "Validation Error", description: "Applicable From Date (W.E.F.) is required", variant: "destructive" })
      return
    }

    try {
      setIsSaving(true)

      const logEntries = DEDICATED_COLUMNS[activeSection].map((label) => {
        const key = FIELD_LABEL_TO_KEY[label]
        if (key === "state_id") {
          return { fieldName: label, oldValue: String(getStateLabel(depotForm[key])), newValue: String(getStateLabel(newVersionForm[key])) }
        }
        if (key === "agent_tags") {
          return { fieldName: label, oldValue: String(getAgentTagsLabel(depotForm[key] || [])), newValue: String(getAgentTagsLabel(newVersionForm[key] || [])) }
        }
        if (key === "assigned_to") {
          return { fieldName: label, oldValue: String(getCustomerLabel(depotForm[key])), newValue: String(getCustomerLabel(newVersionForm[key])) }
        }
        return { fieldName: label, oldValue: String(depotForm[key] ?? "—"), newValue: String(newVersionForm[key] || "—") }
      })

      const todayStr = getTodayStr()
      let masterUpdatePayload: Record<string, any> | undefined
      if (Boolean(newVersionForm.wefDate)) {
        const sectionKeys = DEDICATED_COLUMNS[activeSection].map((label) => FIELD_LABEL_TO_KEY[label])
        masterUpdatePayload = {}
        for (const key of sectionKeys) {
          if (key === "state_id") {
            masterUpdatePayload[key] = newVersionForm[key] ? parseInt(newVersionForm[key], 10) : null
            const selectedState = activeStates.find((s: any) => String(s.id) === String(newVersionForm[key]))
            if (selectedState) masterUpdatePayload.state = selectedState.state_name
          } else if (key === "assigned_to") {
            masterUpdatePayload[key] = newVersionForm[key] ? parseInt(newVersionForm[key], 10) : null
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
        masterType: "depots",
        recordId: depotId,
        section: activeSection,
        applicableFrom: newVersionForm.wefDate,
        entries: logEntries,
        deleteOldIds,
        masterUpdatePayload,
        syncToMaster: Boolean(masterUpdatePayload),
      })

      if (!saveRes?.pending) {
        if (depotId && masterUpdatePayload) {
          const updated = await depotApi.getById(String(depotId))
          if (updated?.success && updated.data && onDepotUpdated) {
            onDepotUpdated(updated.data)
          }
        }
        if (!depotId && onDepotUpdated) {
          onDepotUpdated(computeMergedDraftMasterData("depots", depotForm))
        }
        toast({
          title: saveRes?.draft ? "Draft Version Added" : "Effective Version Saved",
          description: `New ${sectionTitles[activeSection]} version logged with W.E.F. date ${newVersionForm.wefDate}`,
        })
      }

      setEditingVersion(null)
      setIsAdding(false)
      if (depotId) {
        await invalidateMasterHistoryAndLocks(queryClient, "depots", depotId, [
        ["master-depots"],
        ["depot-history-modal", depotId],
        ["depot-sectional-history"],
      ])
        await refetch()
      }
    } catch (err: any) {
      await invalidateMasterHistoryAndLocks(queryClient, "depots", depotId)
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

      if (key === "state_id") {
        const id = parseIdFromLabel(loggedValue)
        if (id) overrides[key] = id
      } else if (key === "assigned_to") {
        const id = parseIdFromLabel(loggedValue)
        if (id) overrides[key] = id
      } else if (key === "agent_tags") {
        overrides[key] = parseAgentTagsFromLabel(loggedValue)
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
        masterType: "depots",
        recordId: depotId,
        section: activeSection,
        ids,
        applicableFrom: wefDate,
      })
      if (!res?.pending) {
        if (!depotId && onDepotUpdated) {
          onDepotUpdated(computeMergedDraftMasterData("depots", depotForm))
        }
        toast({ title: "Success", description: "Version deleted successfully." })
      }
      if (depotId) {
        await invalidateMasterHistoryAndLocks(queryClient, "depots", depotId, [
        ["master-depots"],
        ["depot-history-modal", depotId],
        ["depot-sectional-history"],
      ])
        await refetch()
      }
    } catch (err: any) {
      await invalidateMasterHistoryAndLocks(queryClient, "depots", depotId)
      toast({ title: "Error", description: err.message || "Failed to delete version.", variant: "destructive" })
    }
  }

  const renderFileLink = (url: string) => <FileLink url={url} />

  const renderField = (label: string) => {
    const key = FIELD_LABEL_TO_KEY[label]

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
    if (key === "state_id") {
      return (
        <Combobox
          options={activeStates.map((s: any) => ({ value: String(s.id), label: [s.gst_state_code, s.short_name, s.state_name].filter(Boolean).join(" ") }))}
          value={newVersionForm.state_id}
          onValueChange={(val: string) => setNewVersionForm(prev => ({ ...prev, state_id: val, district: "", sub_district: "" }))}
          placeholder="Select state"
          searchPlaceholder="Search state..."
          className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
        />
      )
    }
    if (key === "district") {
      const stId = newVersionForm.state_id ? Number(newVersionForm.state_id) : null
      const distNames = Array.from(new Set(addrDistricts.filter(d => stId == null || d.state_id == null || d.state_id === stId).map(d => d.name).filter(Boolean))).sort((a, b) => a.localeCompare(b))
      if (newVersionForm.district && !distNames.includes(newVersionForm.district)) distNames.unshift(newVersionForm.district)
      const canDist = !!stId || !!newVersionForm.district
      return (
        <Combobox
          options={distNames.map(n => ({ value: n, label: n }))}
          value={newVersionForm.district || ""}
          onValueChange={(val: string) => setNewVersionForm(prev => ({ ...prev, district: val, sub_district: "" }))}
          placeholder={canDist ? "Select district" : "Select state first"}
          disabled={!canDist}
          searchPlaceholder="Search district..."
          emptyText="No district found."
          className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
        />
      )
    }
    if (key === "sub_district") {
      const stId = newVersionForm.state_id ? Number(newVersionForm.state_id) : null
      const selDist = addrDistricts.find(d => d.name === newVersionForm.district && (stId == null || d.state_id == null || d.state_id === stId))
      const stateDistIds = new Set(addrDistricts.filter(d => stId == null || d.state_id == null || d.state_id === stId).map(d => d.id))
      const subNames = Array.from(new Set(
        addrSubDistricts
          .filter(sd => selDist ? sd.district_id === selDist.id : stId ? sd.district_id != null && stateDistIds.has(sd.district_id) : true)
          .map(sd => sd.name)
          .filter(Boolean)
      )).sort((a, b) => a.localeCompare(b))
      if (newVersionForm.sub_district && !subNames.includes(newVersionForm.sub_district)) subNames.unshift(newVersionForm.sub_district)
      const canSub = !!newVersionForm.district || !!newVersionForm.sub_district
      return (
        <Combobox
          options={subNames.map(n => ({ value: n, label: n }))}
          value={newVersionForm.sub_district || ""}
          onValueChange={(val: string) => setNewVersionForm(prev => ({ ...prev, sub_district: val }))}
          placeholder={canSub ? "Select sub-district" : "Select district first"}
          disabled={!canSub}
          searchPlaceholder="Search sub-district..."
          emptyText="No sub-district found."
          className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
        />
      )
    }
    if (key === "assigned_to") {
      return (
        <Combobox
          options={customerOptions
            .filter((c: any) => c.status === "Active" || String(c.id) === String(newVersionForm.assigned_to))
            .map((c: any) => ({ value: String(c.id), label: c.customer_name, subLabel: c.customer_id }))}
          value={newVersionForm.assigned_to || ""}
          onValueChange={(val: string) => setNewVersionForm(prev => ({ ...prev, assigned_to: val }))}
          placeholder="Select customer"
          searchPlaceholder="Search customer..."
          emptyText="No customer found."
          className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
        />
      )
    }
    if (key === "agent_tags") {
      return (
        <div>
          <AgentTagsPicker
            value={newVersionForm.agent_tags || []}
            labelClassName="text-[11px] font-bold text-slate-500 uppercase tracking-wide"
            brokerOptions={brokerOptions}
            salespersonOptions={salespersonOptions}
            onChange={(updated) => setNewVersionForm((prev) => ({ ...prev, agent_tags: updated }))}
          />
        </div>
      )
    }
    if (UPLOAD_KEYS.has(key)) {
      return (
        <FileUploadField
          label=""
          accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif,.pdf"
          value={newVersionForm[key] || ""}
          helperText="Max file size: 20 MB"
          uploading={false}
          onFilesSelected={async (files) => {
            if (files[0]) {
              const res = await orderApi.uploadFile(files[0])
              if (res.success && res.data?.url) setNewVersionForm(prev => ({ ...prev, [key]: res.data.url }))
            }
          }}
          onRemove={() => setNewVersionForm(prev => ({ ...prev, [key]: "" }))}
        />
      )
    }
    if (key === "depot_id") {
      return (
        <Input
          className="h-9 text-xs font-mono bg-slate-100 cursor-not-allowed"
          value={newVersionForm.depot_id ?? ""}
          readOnly
        />
      )
    }

    return (
      <Input
        className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
        value={newVersionForm[key] ?? ""}
        onChange={(e) => setNewVersionForm(prev => ({ ...prev, [key]: e.target.value }))}
        placeholder={label}
      />
    )
  }

  const SECTION_TABS: { key: DepotSectionType; label: string; icon: any; activeClass: string }[] = [
    { key: "basic", label: "Depot History", icon: Warehouse, activeClass: "bg-slate-900" },
    { key: "tags", label: "Salesman / Broker Tags History", icon: Users, activeClass: "bg-blue-600" },
    { key: "assigned", label: "Assigned To History", icon: UserCheck, activeClass: "bg-violet-600" },
    { key: "documents", label: "Document Uploads History", icon: FileText, activeClass: "bg-rose-600" },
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
            <ArrowLeft className="h-4 w-4" /> Back to Depot Form
          </Button>
        </div>

        <div className="border-b pb-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Clock className="h-4 w-4 text-blue-600" />
            Depot Effective-Dated Versions & History
          </h2>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            Depot: <span className="font-bold text-slate-800">{depotName || `#${depotId}`}</span>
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
            disabled={Boolean(depotId) && isLocked && !isAdding}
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
        masterType="depots"
        recordId={depotId}
        lockState={lockState}
        extraInvalidateKeys={[["master-depots"], ["depot-history-modal", depotId], ["depot-sectional-history"]]}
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
              <div key={label} className={`space-y-1.5 ${FIELD_LABEL_TO_KEY[label] === "agent_tags" ? "sm:col-span-2" : ""}`}>
                {FIELD_LABEL_TO_KEY[label] !== "agent_tags" && (
                  <Label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">{label}</Label>
                )}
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
                {tableColumns.map(({ label }) => (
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

                    {tableColumns.map(({ label, tagType }) => {
                      const key = FIELD_LABEL_TO_KEY[label]
                      const isUpload = UPLOAD_KEYS.has(key)
                      return (
                        <td key={label} className="py-2.5 px-3 border-r border-slate-200 text-slate-700 font-medium">
                          {tagType
                            ? getSnapshotTagNames(version, tagType)
                            : isUpload ? renderFileLink(getSnapshotValue(version, label)) : getSnapshotValue(version, label)}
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
