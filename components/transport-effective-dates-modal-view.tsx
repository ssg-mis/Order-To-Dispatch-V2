"use client"

import { LedgerGroupSelect } from "@/components/ledger-group-select"
import { useState, useMemo, useEffect, useRef } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowLeft,
  Calendar,
  Clock,
  User,
  Loader2,
  Truck,
  MapPin,
  Receipt,
  Building2,
  ShieldCheck,
  FileText,
  Landmark,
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Combobox } from "@/components/ui/combobox"
import { FileUploadField } from "@/components/file-upload-field"
import { masterHistoryApi, transportMasterApi, orderApi, lookupApi } from "@/lib/api-service"
import { HistoryPendingBanner } from "@/components/masters/HistoryPendingBanner"
import { invalidateMasterHistoryAndLocks, submitHistoryVersion, submitHistoryVersionDelete, useHistoryLockStatus } from "@/lib/history-version-submit"
import { useDraftHistoryRows, computeMergedDraftMasterData } from "@/lib/draft-history-store"
import { useToast } from "@/hooks/use-toast"
import { FileLink } from "@/components/file-link"
import { AddressLocationFields } from "@/components/masters/forms/AddressLocationFields"
import { fmtDate, fmtDateTime, fmtHistoryAmount } from "@/lib/table-format"
import { formatBankLabel, bankSearchKeywords } from "@/lib/dropdown-masters"
import { blankCustomerBankAccount, validateBankAccountsList } from "@/components/masters/types"

// Display-only: render ISO date strings as dd/mm/yyyy (raw values are untouched elsewhere).
const displayVal = (v: any): any =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(v.trim()) ? fmtDate(v.trim()) : v

type TransportSectionType = "basic" | "address" | "gst" | "msme" | "fssai" | "bank" | "documents"

interface TransportEffectiveDatesModalViewProps {
  transportId: number
  transporterName: string
  transportForm?: Record<string, any>
  initialSection: TransportSectionType
  targetFieldName?: string
  ledgerGroupOptions?: any[]
  customers?: any[]
  activeStates?: any[]
  activeBankNames?: any[]
  activeGstRegStatuses?: any[]
  activeGstRegTypes?: any[]
  activeMsmeRegTypes?: any[]
  activeMsmeActivityTypes?: any[]
  activeFssaiLicenceTypes?: any[]
  onBack: () => void
  onTransportUpdated?: (data: any) => void
}

export function TransportEffectiveDatesModalView({
  transportId,
  transporterName,
  transportForm = {},
  initialSection = "basic",
  targetFieldName,
  ledgerGroupOptions = [],
  customers = [],
  activeStates = [],
  activeBankNames = [],
  activeGstRegStatuses = [],
  activeGstRegTypes = [],
  activeMsmeRegTypes = [],
  activeMsmeActivityTypes = [
    { id: "1", name: "Manufacturing" },
    { id: "2", name: "Services" },
    { id: "3", name: "Traders" },
  ],
  activeFssaiLicenceTypes = [],
  onBack,
  onTransportUpdated,
}: TransportEffectiveDatesModalViewProps) {

  // Scroll to top on mount for history view
  useEffect(() => {
    const container = document.querySelector('[data-slot="dialog-content"]') || document.querySelector('.overflow-y-auto');
    if (container) {
      setTimeout(() => { container.scrollTop = 0; }, 10);
    }
  }, []);

  const queryClient = useQueryClient()
  const { toast } = useToast()

  const { data: fetchedBankNames } = useQuery({
    queryKey: ["lookup-bank_name"],
    queryFn: async () => {
      const res = await lookupApi.getAll("bank_name", { page: 1, limit: 1000, all: "true" })
      return res.success ? (res.data?.items || []) : []
    },
    enabled: activeBankNames.length === 0,
    staleTime: 5 * 60 * 1000,
  })
  const resolvedBankNames = useMemo(
    () => (activeBankNames.length > 0 ? activeBankNames : (fetchedBankNames || []).filter((b: any) => b.status === "Active")),
    [activeBankNames, fetchedBankNames]
  )

  const getTodayStr = () => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
  }

  const [activeSection, setActiveSection] = useState<TransportSectionType>(initialSection)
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
    transporter_name: transportForm.transporter_name || "",
    contact_person: transportForm.contact_person || "",
    contact_number: transportForm.contact_number || "",
    email_id: transportForm.email_id || "",
    status: transportForm.status || "Active",
    ledger_group_id: transportForm.ledger_group_id ? String(transportForm.ledger_group_id) : "",
    linked_customer_id: transportForm.linked_customer_id ? String(transportForm.linked_customer_id) : "",
    bilty_copy_upload: transportForm.bilty_copy_upload || "",
    // Primary Address
    address_line1: transportForm.address_line1 || "",
    state_id: transportForm.state_id ? String(transportForm.state_id) : "",
    district: transportForm.district || "",
    sub_district: transportForm.sub_district || "",
    thana: transportForm.thana || "",
    post: transportForm.post || "",
    city: transportForm.city || "",
    pincode: transportForm.pincode || "",
    primary_address_status: transportForm.primary_address_status || "Active",
    // GST & Tax
    pan: transportForm.pan || "",
    gstin: transportForm.gstin || "",
    gst_registered: transportForm.gst_registered || "",
    gst_registration_type: transportForm.gst_registration_type || "",
    gst_registration_wef: transportForm.gst_registration_wef?.split("T")[0] || "",
    // MSME
    msme_registration_no: transportForm.msme_registration_no || "",
    msme_registration_type: transportForm.msme_registration_type || "",
    msme_activity_type: transportForm.msme_activity_type || "",
    msme_registration_wef: transportForm.msme_registration_wef?.split("T")[0] || "",
    // FSSAI
    fssai_no: transportForm.fssai_no || "",
    fssai_licence_type: transportForm.fssai_licence_type || "",
    fssai_valid_upto: transportForm.fssai_valid_upto?.split("T")[0] || "",
    // Documents
    aadhaar_upload: transportForm.aadhaar_upload || "",
    pan_upload: transportForm.pan_upload || "",
    gst_certificate_upload: transportForm.gst_certificate_upload || "",
    msme_certificate_upload: transportForm.msme_certificate_upload || "",
    fssai_certificate_upload: transportForm.fssai_certificate_upload || "",
    // Bank Accounts
    bank_accounts:
      Array.isArray(transportForm.bank_accounts) && transportForm.bank_accounts.length > 0
        ? JSON.parse(JSON.stringify(transportForm.bank_accounts))
        : [blankCustomerBankAccount()],
  })

  const [newVersionForm, setNewVersionForm] = useState<Record<string, any>>(getInitialFormState())

  useEffect(() => {
    setNewVersionForm(getInitialFormState())
  }, [transportForm, activeSection])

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
    queryKey: ["transport-history-modal", transportId],
    queryFn: async () => {
      if (!transportId) return []
      const res = await masterHistoryApi.getHistory("transport_master", transportId)
      if (res?.success && Array.isArray(res.data)) {
        return res.data.map((item: any) => ({
          ...item,
          fieldName:
            item.fieldName === "Address"
              ? "Address Line"
              : item.fieldName === "bank_accounts"
                ? "Bank Accounts"
                : item.fieldName,
          wefDate: item.applicableFrom || item.wef_date || item.createdAt,
        }))
      }
      return []
    },
    enabled: !!transportId,
    staleTime: 0,
    refetchOnMount: "always",
  })

  const sectionTitles: Record<TransportSectionType, string> = {
    basic: "Basic Details History Table",
    address: "Primary Address History Table",
    gst: "GST & Tax Details History Table",
    msme: "MSME History Table",
    fssai: "FSSAI History Table",
    bank: "Bank Details History Table",
    documents: "Document Uploads History Table",
  }

  const DEDICATED_COLUMNS: Record<TransportSectionType, string[]> = {
    basic: ["Transporter Name", "Contact Person", "Contact Number", "Email ID", "Status", "Ledger Group", "Linked Customer"],
    address: ["Address Line", "State", "District", "Sub-District", "Thana", "Post", "City", "Pincode", "Address Status"],
    gst: ["PAN", "GSTIN", "GST Registration Status", "GST Registration Type", "GST W.E.F. Date"],
    msme: ["MSME Registration No", "MSME Enterprise Type", "MSME Activity Type", "MSME W.E.F. Date"],
    fssai: ["FSSAI No", "FSSAI Licence Type", "FSSAI Valid Upto Date"],
    bank: ["Bank Accounts"],
    documents: ["Aadhaar Card", "PAN Card", "GST Certificate", "MSME Certificate", "FSSAI Certificate", "Bilty Copy"],
  }

  const FIELD_LABEL_TO_KEY: Record<string, string> = {
    "Transporter Name": "transporter_name",
    "Contact Person": "contact_person",
    "Contact Number": "contact_number",
    "Email ID": "email_id",
    "Address Line": "address_line1",
    "District": "district",
    "Sub-District": "sub_district",
    "Thana": "thana",
    "Post": "post",
    "City": "city",
    "Pincode": "pincode",
    "Address Status": "primary_address_status",
    "Status": "status",
    "Ledger Group": "ledger_group_id",
    "Linked Customer": "linked_customer_id",
    "Bilty Copy": "bilty_copy_upload",
    "State": "state_id",
    "PAN": "pan",
    "GSTIN": "gstin",
    "GST Registration Status": "gst_registered",
    "GST Registration Type": "gst_registration_type",
    "GST W.E.F. Date": "gst_registration_wef",
    "MSME Registration No": "msme_registration_no",
    "MSME Enterprise Type": "msme_registration_type",
    "MSME Registration Type": "msme_registration_type",
    "MSME Activity Type": "msme_activity_type",
    "MSME W.E.F. Date": "msme_registration_wef",
    "FSSAI No": "fssai_no",
    "FSSAI Licence Type": "fssai_licence_type",
    "FSSAI Valid Upto Date": "fssai_valid_upto",
    "Aadhaar Card": "aadhaar_upload",
    "PAN Card": "pan_upload",
    "GST Certificate": "gst_certificate_upload",
    "MSME Certificate": "msme_certificate_upload",
    "FSSAI Certificate": "fssai_certificate_upload",
  }

  const REFERENCE_KEYS = new Set(["ledger_group_id", "linked_customer_id", "state_id"])
  const UPLOAD_KEYS = new Set(["bilty_copy_upload", "aadhaar_upload", "pan_upload", "gst_certificate_upload", "msme_certificate_upload", "fssai_certificate_upload"])

  // Reference fields are logged as "Readable Label (#id)" - human-readable in the
  // audit table, but the "(#id)" suffix lets handleEditVersion reliably restore
  // the exact original selection instead of re-matching by name.
  const getLedgerGroupLabel = (id: any) => {
    if (!id) return "—"
    const found = ledgerGroupOptions.find((g: any) => String(g.id) === String(id))
    return found ? `${found.group_name} (#${found.id})` : id
  }

  const getCustomerLabel = (id: any) => {
    if (!id) return "—"
    const found = customers.find((c: any) => String(c.id) === String(id))
    return found ? `${found.customer_name} (#${found.id})` : id
  }

  const getStateLabel = (id: any) => {
    if (!id) return "—"
    const found = activeStates.find((s: any) => String(s.id) === String(id))
    return found ? `${found.state_name} (#${found.id})` : id
  }

  const getRefLabel = (key: string, id: any) => {
    if (key === "ledger_group_id") return getLedgerGroupLabel(id)
    if (key === "linked_customer_id") return getCustomerLabel(id)
    if (key === "state_id") return getStateLabel(id)
    return id
  }

  const parseIdFromLabel = (label: string): string | null => {
    if (!label) return null
    const match = label.match(/\(#(\d+)\)/)
    return match ? match[1] : null
  }

  // The history table shows clean names/links to the user - the "(#id)" suffix
  // logged alongside reference fields is only there for handleEditVersion to
  // parse back reliably, not meant to be visible.
  const getSnapshotValue = (version: any, fieldName: string): string => {
    const raw = version.snapshot?.[fieldName] ?? "—"
    return displayVal(typeof raw === "string" ? raw.replace(/\s*\(#\d+\)/g, "") : raw)
  }

  const draftRows = useDraftHistoryRows("transport_master", activeSection)
  const rawItems = (transportId ? (historyData || []) : draftRows).filter((item: any) => DEDICATED_COLUMNS[activeSection].includes(item.fieldName) || (activeSection === "msme" && item.fieldName === "MSME Registration Type"))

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
        const normField = item.fieldName === "MSME Registration Type" ? "MSME Enterprise Type" : item.fieldName
        entry.changes.push({ id: item.id, fieldName: normField, oldValue: item.oldValue, newValue: item.newValue })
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

  const parseBankAccountsFromText = (rawValue: any, fallbackToForm = true) => {
    const emptyFallback = fallbackToForm
      ? (Array.isArray(transportForm?.bank_accounts) && transportForm.bank_accounts.length > 0
          ? JSON.parse(JSON.stringify(transportForm.bank_accounts))
          : [blankCustomerBankAccount()])
      : [{ bank_name: "—", account_holder_name: "—", account_number: "—", ifsc_code: "—" }]

    if (!rawValue || typeof rawValue !== "string") return emptyFallback
    const itemsStr = rawValue.split(/;|\n/)
    const parsed = itemsStr
      .map((itemStr: string) => {
        const trimStr = itemStr.trim()
        if (!trimStr || trimStr === "—" || trimStr === "None" || trimStr === "Updated Bank Accounts" || trimStr.includes("bank account(s)")) {
          return null
        }
        const ifscMatch = trimStr.match(/\(([^)]+)\)/)
        const ifsc = ifscMatch ? ifscMatch[1].trim() : ""
        const rest = trimStr.replace(/\([^)]+\)/, "").trim()
        const parts = rest.split("-").map((s) => s.trim())
        let bank_name_id: number | null = null
        let bank_name = ""
        let account_holder_name = ""
        let account_number = ""
        if (parts.length >= 3) {
          account_holder_name = parts[0] === "—" ? "" : parts[0]
          bank_name = parts[1] === "—" ? "" : parts[1]
          account_number = parts[2] === "—" ? "" : parts[2]
        } else if (parts.length === 2) {
          bank_name = parts[0] === "—" ? "" : parts[0]
          account_number = parts[1] === "—" ? "" : parts[1]
        } else {
          account_number = rest === "—" ? "" : rest
        }
        if (bank_name && resolvedBankNames.length > 0) {
          const found = resolvedBankNames.find((b: any) => b.name?.toLowerCase() === bank_name.toLowerCase())
          if (found) bank_name_id = found.id
        }
        return {
          bank_name_id,
          bank_name,
          account_holder_name,
          account_number,
          ifsc_code: ifsc === "—" ? "" : ifsc,
          status: "Active" as const,
        }
      })
      .filter(Boolean)

    return parsed.length > 0 ? parsed : emptyFallback
  }

  const formatBankAccountsForHistory = (accounts: any[] = []) => {
    const clean = (accounts || []).filter(
      (b: any) => b?.bank_name_id || b?.bank_name || b?.account_holder_name || b?.account_number || b?.ifsc_code
    )
    if (!clean.length) return "None"
    return clean
      .map((b: any) => {
        const bObj = resolvedBankNames.find((x: any) => String(x.id) === String(b.bank_name_id))
        const bName = bObj?.name || b.bank_name || b.bankName || "—"
        const holder = b.account_holder_name || "—"
        const accNo = b.account_number || "—"
        const ifsc = b.ifsc_code || "—"
        return `${holder} - ${bName} - ${accNo} (${ifsc})`
      })
      .join("; ")
  }

  const { lockState, isLocked } = useHistoryLockStatus("transport_master", transportId, activeSection)

  const handleSaveNewVersion = async () => {
    if (!newVersionForm.wefDate) {
      toast({ title: "Validation Error", description: "Applicable From Date (W.E.F.) is required", variant: "destructive" })
      return
    }

    const deleteOldIds =
      editingVersion && editingVersion.wefDate !== newVersionForm.wefDate && editingVersion.ids.length > 0
        ? editingVersion.ids
        : undefined

    if (activeSection === "bank") {
      const { firstError, normalized } = validateBankAccountsList(newVersionForm.bank_accounts || [])
      if (firstError) {
        toast({ title: "Invalid IFSC Code", description: firstError, variant: "destructive" })
        return
      }
      try {
        setIsSaving(true)
        const oldValue = formatBankAccountsForHistory(transportForm.bank_accounts || [])
        const newValue = formatBankAccountsForHistory(normalized)
        const todayStr = getTodayStr()
        const masterUpdatePayload =
          Boolean(newVersionForm.wefDate) ? { bank_accounts: normalized, skip_history: true } : undefined

        const saveRes = await submitHistoryVersion({
          masterType: "transport_master",
          recordId: transportId,
          section: activeSection,
          applicableFrom: newVersionForm.wefDate,
          entries: [{ fieldName: "Bank Accounts", oldValue, newValue }],
          deleteOldIds,
          masterUpdatePayload,
          syncToMaster: Boolean(masterUpdatePayload),
        })

        if (!saveRes?.pending) {
          if (transportId && masterUpdatePayload) {
            const updated = await transportMasterApi.getById(transportId)
            if (updated?.success && updated.data && onTransportUpdated) {
              onTransportUpdated(updated.data)
            }
          }
          if (!transportId && onTransportUpdated) {
          onTransportUpdated(computeMergedDraftMasterData("transport_master", transportForm))
        }
        toast({
            title: saveRes?.draft ? "Draft Version Added" : "Effective Version Saved",
            description: `New ${sectionTitles[activeSection]} version logged with W.E.F. date ${newVersionForm.wefDate}`,
          })
        }

        setEditingVersion(null)
        setIsAdding(false)
        if (transportId) {
        await invalidateMasterHistoryAndLocks(queryClient, "transport_master", transportId, [
          ["master-transporters"],
          ["transport-history-modal", transportId],
          ["transport-sectional-history"],
        ])
        await refetch()
      }
      } catch (err: any) {
        await invalidateMasterHistoryAndLocks(queryClient, "transport_master", transportId)
        toast({ title: "Failed to Save Version", description: err.message || "Something went wrong", variant: "destructive" })
      } finally {
        setIsSaving(false)
      }
      return
    }

    try {
      setIsSaving(true)

      const logEntries = DEDICATED_COLUMNS[activeSection].map((label) => {
        const key = FIELD_LABEL_TO_KEY[label]
        const isRef = REFERENCE_KEYS.has(key)
        const oldValue = isRef ? getRefLabel(key, transportForm[key]) : (transportForm[key] ?? "—")
        const newValue = isRef ? getRefLabel(key, newVersionForm[key]) : (newVersionForm[key] || "—")
        return { fieldName: label, oldValue: String(oldValue), newValue: String(newValue) }
      })

      const todayStr = getTodayStr()
      let masterUpdatePayload: Record<string, any> | undefined
      if (Boolean(newVersionForm.wefDate)) {
        const sectionKeys = DEDICATED_COLUMNS[activeSection].map((label) => FIELD_LABEL_TO_KEY[label])
        masterUpdatePayload = {}
        for (const key of sectionKeys) {
          if (REFERENCE_KEYS.has(key)) {
            masterUpdatePayload[key] = newVersionForm[key] ? parseInt(newVersionForm[key], 10) : null
          } else {
            masterUpdatePayload[key] = newVersionForm[key]
          }
        }
        if (sectionKeys.includes("state_id")) {
          masterUpdatePayload.state = activeStates.find((s: any) => String(s.id) === String(newVersionForm.state_id))?.state_name || ""
        }
      }

      const saveRes = await submitHistoryVersion({
        masterType: "transport_master",
        recordId: transportId,
          section: activeSection,
        applicableFrom: newVersionForm.wefDate,
        entries: logEntries,
        deleteOldIds,
        masterUpdatePayload,
        syncToMaster: Boolean(masterUpdatePayload),
      })

      if (!saveRes?.pending) {
        if (transportId && masterUpdatePayload) {
          const updated = await transportMasterApi.getById(transportId)
          if (updated?.success && updated.data && onTransportUpdated) {
            onTransportUpdated(updated.data)
          }
        }
        if (!transportId && onTransportUpdated) {
          onTransportUpdated(computeMergedDraftMasterData("transport_master", transportForm))
        }
        toast({
          title: saveRes?.draft ? "Draft Version Added" : "Effective Version Saved",
          description: `New ${sectionTitles[activeSection]} version logged with W.E.F. date ${newVersionForm.wefDate}`,
        })
      }

      setEditingVersion(null)
      setIsAdding(false)
      if (transportId) {
        await invalidateMasterHistoryAndLocks(queryClient, "transport_master", transportId, [
        ["master-transporters"],
        ["transport-history-modal", transportId],
        ["transport-sectional-history"],
      ])
        await refetch()
      }
    } catch (err: any) {
      await invalidateMasterHistoryAndLocks(queryClient, "transport_master", transportId)
      toast({ title: "Failed to Save Version", description: err.message || "Something went wrong", variant: "destructive" })
    } finally {
      setIsSaving(false)
    }
  }

  const handleEditVersion = (version: any) => {
    const base = getInitialFormState()
    const overrides: Record<string, any> = {}
    const snap = version.snapshot || {}

    if (activeSection === "bank") {
      const parsedBanks = parseBankAccountsFromText(snap["Bank Accounts"])
      setNewVersionForm({ ...base, bank_accounts: JSON.parse(JSON.stringify(parsedBanks)), wefDate: version.wefDate })
      setEditingVersion({ ids: version.ids || [], wefDate: version.wefDate })
      setIsAdding(true)
      toast({ title: "Editing Version", description: `Loaded the ${version.wefDate} version into the form.` })
      return
    }

    DEDICATED_COLUMNS[activeSection].forEach((label) => {
      const key = FIELD_LABEL_TO_KEY[label]
      const loggedValue = snap[label]
      if (loggedValue === undefined || loggedValue === "—") return

      if (REFERENCE_KEYS.has(key)) {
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
        masterType: "transport_master",
        recordId: transportId,
        section: activeSection,
        ids,
        applicableFrom: wefDate,
      })
      if (!res?.pending) {
        if (!transportId && onTransportUpdated) {
          onTransportUpdated(computeMergedDraftMasterData("transport_master", transportForm))
        }
        toast({ title: "Success", description: "Version deleted successfully." })
      }
      if (transportId) {
        await invalidateMasterHistoryAndLocks(queryClient, "transport_master", transportId, [
        ["master-transporters"],
        ["transport-history-modal", transportId],
        ["transport-sectional-history"],
      ])
        await refetch()
      }
    } catch (err: any) {
      await invalidateMasterHistoryAndLocks(queryClient, "transport_master", transportId)
      toast({ title: "Error", description: err.message || "Failed to delete version.", variant: "destructive" })
    }
  }

  const renderFileLink = (url: string) => <FileLink url={url} />

  const renderField = (label: string) => {
    const key = FIELD_LABEL_TO_KEY[label]
    const isDate = ["gst_registration_wef", "msme_registration_wef", "fssai_valid_upto"].includes(key)

    if (key === "primary_address_status") {
      return (
        <Select clearable={false} value={newVersionForm.primary_address_status || "Active"} onValueChange={(val) => setNewVersionForm(prev => ({ ...prev, primary_address_status: val }))}>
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
    if (key === "ledger_group_id") {
      return (
        <LedgerGroupSelect
          options={ledgerGroupOptions}
          value={newVersionForm.ledger_group_id}
          disabled={Boolean(newVersionForm.linked_customer_id && !newVersionForm.ledger_group_id)}
          onChange={(val) =>
            setNewVersionForm(prev => ({
              ...prev,
              ledger_group_id: val,
              ...(val ? { linked_customer_id: "" } : {}),
            }))
          }
          className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
        />
      )
    }
    if (key === "linked_customer_id") {
      return (
        <Combobox
          options={customers.map((c: any) => ({ value: String(c.id), label: c.customer_name }))}
          value={newVersionForm.linked_customer_id}
          disabled={Boolean(newVersionForm.ledger_group_id && !newVersionForm.linked_customer_id)}
          onValueChange={(val: string) =>
            setNewVersionForm(prev => ({
              ...prev,
              linked_customer_id: val,
              ...(val ? { ledger_group_id: "" } : {}),
            }))
          }
          placeholder="Select customer (optional)"
          searchPlaceholder="Search customer..."
          className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
        />
      )
    }
    if (key === "state_id") {
      return (
        <Combobox
          options={activeStates.map((s: any) => ({ value: String(s.id), label: [s.gst_state_code, s.short_name, s.state_name].filter(Boolean).join(" ") }))}
          value={newVersionForm.state_id}
          onValueChange={(val: string) => setNewVersionForm(prev => ({ ...prev, state_id: val }))}
          placeholder="Select state"
          searchPlaceholder="Search state..."
          className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
        />
      )
    }
    if (key === "gst_registered") {
      return (
        <Combobox
          options={activeGstRegStatuses.map((r: any) => ({ value: r.name, label: r.name }))}
          value={newVersionForm.gst_registered}
          onValueChange={(val: string) => setNewVersionForm(prev => ({ ...prev, gst_registered: val }))}
          placeholder="Select status"
          searchPlaceholder="Search..."
          className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
        />
      )
    }
    if (key === "gst_registration_type") {
      return (
        <Combobox
          options={activeGstRegTypes.map((r: any) => ({ value: r.name, label: r.name }))}
          value={newVersionForm.gst_registration_type}
          onValueChange={(val: string) => setNewVersionForm(prev => ({ ...prev, gst_registration_type: val }))}
          placeholder="Select type"
          searchPlaceholder="Search..."
          className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
        />
      )
    }
    if (key === "msme_registration_type") {
      return (
        <Combobox
          options={activeMsmeRegTypes.map((r: any) => ({ value: r.name, label: r.name }))}
          value={newVersionForm.msme_registration_type}
          onValueChange={(val: string) => setNewVersionForm(prev => ({ ...prev, msme_registration_type: val }))}
          placeholder="Select type"
          searchPlaceholder="Search..."
          className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
        />
      )
    }
    if (key === "msme_activity_type") {
      return (
        <Combobox
          options={activeMsmeActivityTypes.map((r: any) => ({ value: r.name, label: r.name }))}
          value={newVersionForm.msme_activity_type}
          onValueChange={(val: string) => setNewVersionForm(prev => ({ ...prev, msme_activity_type: val }))}
          placeholder="Select activity type"
          searchPlaceholder="Search..."
          className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
        />
      )
    }
    if (key === "fssai_licence_type") {
      return (
        <Combobox
          options={activeFssaiLicenceTypes.map((r: any) => ({ value: r.name, label: r.name }))}
          value={newVersionForm.fssai_licence_type}
          onValueChange={(val: string) => setNewVersionForm(prev => ({ ...prev, fssai_licence_type: val }))}
          placeholder="Select licence type"
          searchPlaceholder="Search..."
          className="h-9 text-xs bg-white rounded-lg border-slate-200 shadow-xs hover:border-emerald-300 focus-visible:ring-2 focus-visible:ring-emerald-500/30 transition-colors"
        />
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

  const SECTION_TABS: { key: TransportSectionType; label: string; icon: any; activeClass: string }[] = [
    { key: "basic", label: "Basic Details History", icon: Truck, activeClass: "bg-slate-900" },
    { key: "address", label: "Primary Address History", icon: MapPin, activeClass: "bg-amber-600" },
    { key: "gst", label: "GST & Tax History", icon: Receipt, activeClass: "bg-blue-600" },
    { key: "msme", label: "MSME History", icon: Building2, activeClass: "bg-purple-600" },
    { key: "fssai", label: "FSSAI History", icon: ShieldCheck, activeClass: "bg-emerald-600" },
    { key: "bank", label: "Bank Details History", icon: Landmark, activeClass: "bg-cyan-600" },
    { key: "documents", label: "Document Uploads History", icon: FileText, activeClass: "bg-rose-600" },
  ]

  const isDocumentsSection = activeSection === "documents"
  // shown through the cascading <AddressLocationFields/> group instead of one plain input each
  const ADDRESS_LOCATION_LABELS = new Set(["State", "District", "Sub-District", "Thana", "Post", "City"])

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
            <ArrowLeft className="h-4 w-4" /> Back to Transporter Form
          </Button>
        </div>

        <div className="border-b pb-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Clock className="h-4 w-4 text-blue-600" />
            Transporter Effective-Dated Versions & History
          </h2>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            Transporter: <span className="font-bold text-slate-800">{transporterName || `#${transportId}`}</span>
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
            disabled={Boolean(transportId) && isLocked && !isAdding}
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
        masterType="transport_master"
        recordId={transportId}
        lockState={lockState}
        extraInvalidateKeys={[["master-transporters"], ["transport-history-modal", transportId], ["transport-sectional-history"]]}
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

          <div className={`grid grid-cols-1 sm:grid-cols-2 ${isDocumentsSection ? "lg:grid-cols-3" : "lg:grid-cols-3"} gap-x-5 gap-y-4 text-xs items-start`}>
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

            {activeSection !== "bank" && DEDICATED_COLUMNS[activeSection]
              .filter((label) => !(activeSection === "address" && ADDRESS_LOCATION_LABELS.has(label)))
              .map((label) => (
                <div key={label} className="space-y-1.5">
                  <Label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">{label}</Label>
                  {renderField(label)}
                </div>
              ))}
          </div>

          {activeSection === "bank" && (
            <div className="space-y-3 border-t border-emerald-200 pt-3">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-bold text-slate-800">Bank Accounts Details</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2.5 text-xs font-semibold bg-white border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                  onClick={() =>
                    setNewVersionForm((prev) => ({
                      ...prev,
                      bank_accounts: [...(prev.bank_accounts || []), blankCustomerBankAccount()],
                    }))
                  }
                >
                  + Add Bank Account
                </Button>
              </div>
              {(newVersionForm.bank_accounts || []).map((bank: any, idx: number) => (
                <div key={idx} className="rounded-lg border border-emerald-200 p-3 space-y-3 bg-emerald-50/50 shadow-2xs">
                  <div className="flex items-center justify-between border-b pb-1.5">
                    <span className="text-xs font-bold text-slate-700">
                      {idx === 0 ? "Primary Bank Account" : `Additional Bank Account ${idx}`}
                    </span>
                    {idx > 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-xs text-red-600 hover:text-red-700 hover:bg-red-50"
                        onClick={() =>
                          setNewVersionForm((prev) => ({
                            ...prev,
                            bank_accounts: (prev.bank_accounts || []).filter((_: any, i: number) => i !== idx),
                          }))
                        }
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="space-y-1">
                      <Label className="text-[11px] font-semibold text-slate-600">Bank Name</Label>
                      <Combobox
                        options={resolvedBankNames.map((b: any) => ({
                          value: String(b.id),
                          label: formatBankLabel(b),
                          keywords: bankSearchKeywords(b),
                        }))}
                        value={bank.bank_name_id ? String(bank.bank_name_id) : ""}
                        onValueChange={(val) => {
                          const next = (newVersionForm.bank_accounts || []).map((b: any, i: number) =>
                            i === idx ? { ...b, bank_name_id: val ? parseInt(val, 10) : null } : b
                          )
                          setNewVersionForm((prev) => ({ ...prev, bank_accounts: next }))
                        }}
                        placeholder="Select Bank"
                        searchPlaceholder="Search bank..."
                        className="h-8 bg-white text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] font-semibold text-slate-600">Account Holder Name</Label>
                      <Input
                        className="h-8 text-xs bg-white"
                        placeholder="Account Holder Name"
                        value={bank.account_holder_name || ""}
                        onChange={(e) => {
                          const next = (newVersionForm.bank_accounts || []).map((b: any, i: number) =>
                            i === idx ? { ...b, account_holder_name: e.target.value } : b
                          )
                          setNewVersionForm((prev) => ({ ...prev, bank_accounts: next }))
                        }}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] font-semibold text-slate-600">Account Number</Label>
                      <Input
                        className="h-8 text-xs font-mono bg-white"
                        placeholder="Account Number"
                        value={bank.account_number || ""}
                        onChange={(e) => {
                          const next = (newVersionForm.bank_accounts || []).map((b: any, i: number) =>
                            i === idx ? { ...b, account_number: e.target.value } : b
                          )
                          setNewVersionForm((prev) => ({ ...prev, bank_accounts: next }))
                        }}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] font-semibold text-slate-600">IFSC Code</Label>
                      <Input
                        className="h-8 text-xs font-mono uppercase bg-white"
                        placeholder="SBIN0001234"
                        maxLength={11}
                        value={bank.ifsc_code || ""}
                        onChange={(e) => {
                          const next = (newVersionForm.bank_accounts || []).map((b: any, i: number) =>
                            i === idx ? { ...b, ifsc_code: e.target.value.toUpperCase() } : b
                          )
                          setNewVersionForm((prev) => ({ ...prev, bank_accounts: next }))
                        }}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] font-semibold text-slate-600">Status</Label>
                      <Select
                        value={bank.status || "Active"}
                        onValueChange={(val: "Active" | "Inactive") => {
                          const next = (newVersionForm.bank_accounts || []).map((b: any, i: number) =>
                            i === idx ? { ...b, status: val } : b
                          )
                          setNewVersionForm((prev) => ({ ...prev, bank_accounts: next }))
                        }}
                      >
                        <SelectTrigger className="h-8 bg-white border-slate-200">
                          <SelectValue placeholder="Select status" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Active">Active</SelectItem>
                          <SelectItem value="Inactive">Inactive</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeSection === "address" && (
            <AddressLocationFields
              value={newVersionForm as any}
              activeStates={activeStates}
              onChange={({ state: _stateName, state_id, ...rest }) =>
                setNewVersionForm((prev) => ({
                  ...prev,
                  ...rest,
                  ...(state_id !== undefined ? { state_id: state_id ? String(state_id) : "" } : {}),
                }))
              }
            />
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
                {activeSection === "bank" ? (
                  <>
                    <th className="py-2.5 px-3 border-r border-slate-300">Bank Name</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">Account Holder Name</th>
                    <th className="py-2.5 px-3 border-r border-slate-300 font-mono">Account Number</th>
                    <th className="py-2.5 px-3 border-r border-slate-300 font-mono">IFSC Code</th>
                  </>
                ) : (
                  DEDICATED_COLUMNS[activeSection].map((label) => (
                    <th key={label} className="py-2.5 px-3 border-r border-slate-300 whitespace-nowrap">{label}</th>
                  ))
                )}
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

                    {activeSection === "bank" ? (() => {
                      const bankAccounts = parseBankAccountsFromText(version.snapshot?.["Bank Accounts"], false)
                      return (
                        <>
                          <td className="py-2 px-3 border-r border-slate-200 font-semibold text-slate-900">
                            {bankAccounts.map((b: any, i: number) => (
                              <div key={i} className={`flex items-center gap-1.5 ${i > 0 ? "mt-1.5 pt-1.5 border-t border-slate-100" : ""}`}>
                                {bankAccounts.length > 1 && (
                                  <span className="text-[10px] bg-slate-100 text-slate-600 font-bold px-1 py-0.5 rounded border border-slate-200 shrink-0">
                                    Acc {i + 1}
                                  </span>
                                )}
                                <span>
                                  {b.bank_name ||
                                    b.bankName ||
                                    (b.bank_name_id
                                      ? resolvedBankNames.find((x: any) => String(x.id) === String(b.bank_name_id))?.name || `Bank #${b.bank_name_id}`
                                      : "—")}
                                </span>
                              </div>
                            ))}
                          </td>
                          <td className="py-2 px-3 border-r border-slate-200 text-slate-700 font-medium">
                            {bankAccounts.map((b: any, i: number) => (
                              <div key={i} className={`flex items-center gap-1.5 ${i > 0 ? "mt-1.5 pt-1.5 border-t border-slate-100" : ""}`}>
                                {bankAccounts.length > 1 && (
                                  <span className="text-[10px] text-slate-400 font-semibold shrink-0">#{i + 1}</span>
                                )}
                                <span>{b.account_holder_name || b.accountHolderName || "—"}</span>
                              </div>
                            ))}
                          </td>
                          <td className="py-2 px-3 border-r border-slate-200 font-mono font-semibold text-cyan-900">
                            {bankAccounts.map((b: any, i: number) => (
                              <div key={i} className={`flex items-center gap-1.5 ${i > 0 ? "mt-1.5 pt-1.5 border-t border-slate-100" : ""}`}>
                                {bankAccounts.length > 1 && (
                                  <span className="text-[10px] text-slate-400 font-semibold shrink-0">#{i + 1}</span>
                                )}
                                <span>{b.account_number || b.accountNumber || "—"}</span>
                              </div>
                            ))}
                          </td>
                          <td className="py-2 px-3 border-r border-slate-200 font-mono font-bold text-slate-800">
                            {bankAccounts.map((b: any, i: number) => (
                              <div key={i} className={`flex items-center gap-1.5 ${i > 0 ? "mt-1.5 pt-1.5 border-t border-slate-100" : ""}`}>
                                {bankAccounts.length > 1 && (
                                  <span className="text-[10px] text-slate-400 font-semibold shrink-0">#{i + 1}</span>
                                )}
                                <span>{b.ifsc_code || b.ifscCode || "—"}</span>
                              </div>
                            ))}
                          </td>
                        </>
                      )
                    })() : (
                      DEDICATED_COLUMNS[activeSection].map((label) => {
                        const key = FIELD_LABEL_TO_KEY[label]
                        const isUpload = UPLOAD_KEYS.has(key)
                        return (
                          <td key={label} className="py-2.5 px-3 border-r border-slate-200 text-slate-700 font-medium">
                            {isUpload ? renderFileLink((fmtHistoryAmount(label, getSnapshotValue(version, label)) ?? getSnapshotValue(version, label))) : (fmtHistoryAmount(label, getSnapshotValue(version, label)) ?? getSnapshotValue(version, label))}
                          </td>
                        )
                      })
                    )}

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
