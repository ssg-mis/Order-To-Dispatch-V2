"use client"

import { useState, useMemo, useEffect, useRef } from "react"
import { GroupNameLabel } from "@/components/ui/group-name-label"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowLeft,
  Calendar,
  Clock,
  User,
  Loader2,
  FileText,
  Mail,
  ShieldAlert,
  Award,
  Plus,
  Save,
  X,
  Warehouse,
  Landmark,
  Layers,
  Upload,
  ExternalLink,
  Edit,
  Trash2,
  ChevronRight,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Combobox } from "@/components/ui/combobox"
import { MultiCombobox } from "@/components/ui/multi-combobox"
import { sortDepotsBanariFirst } from "@/lib/depot-sort"
import { customerApi, masterHistoryApi, depotApi, lookupApi, orderApi, ledgerGroupApi, stateApi } from "@/lib/api-service"
import { HistoryPendingBanner } from "@/components/masters/HistoryPendingBanner"
import { invalidateMasterHistoryAndLocks, submitHistoryVersionDelete, useHistoryLockStatus } from "@/lib/history-version-submit"
import { saveDraftHistoryVersion, useDraftHistoryRows, computeMergedDraftMasterData } from "@/lib/draft-history-store"
import { toHistoryVersionDateKey } from "@/lib/history-badge-utils"
import { FileUploadField } from "@/components/file-upload-field"
import { formatBankLabel, bankSearchKeywords } from "@/lib/dropdown-masters"
import { useToast } from "@/hooks/use-toast"
import { FileLink } from "@/components/file-link"
import { AddressLocationFields } from "@/components/masters/forms/AddressLocationFields"

type SectionType = "basic" | "mailing" | "gst" | "msme" | "fssai" | "godown" | "bank" | "ledger" | "documents"

interface CustomerEffectiveDatesModalViewProps {
  customerId: number
  customerName: string
  customerForm?: Record<string, any>
  initialSection: SectionType
  targetFieldName?: string
  onCustomerUpdated?: (data: any) => void
  onBack: () => void
}

export function CustomerEffectiveDatesModalView({
  customerId,
  customerName,
  customerForm,
  initialSection,
  targetFieldName,
  onCustomerUpdated,
  onBack,
}: CustomerEffectiveDatesModalViewProps) {
  const queryClient = useQueryClient()
  const { toast } = useToast()

  const getTodayStr = () => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
  }

  // Always scroll to top when the history view opens
  const topRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Use scrollIntoView on our own ref - most reliable across all dialog structures
    setTimeout(() => {
      topRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
      // Also reset any scrollable ancestor containers
      const container = document.querySelector('[data-slot="dialog-content"]') || document.querySelector('.overflow-y-auto');
      if (container) container.scrollTop = 0;
    }, 30);
  }, []);

  const [activeSection, setActiveSection] = useState<SectionType>(initialSection)
  const { lockState, isLocked } = useHistoryLockStatus("customers", customerId, activeSection)
  const [isAdding, setIsAdding] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [newVersionForm, setNewVersionForm] = useState<Record<string, any>>({
    wefDate: getTodayStr(),
  })
  // Tracks the version currently loaded via "Edit" (its row ids + original
  // W.E.F date) so that saving under a CHANGED date can delete the original
  // rows instead of leaving a stale duplicate version behind at the old date.
  const [editingVersion, setEditingVersion] = useState<{ ids: (number | string)[]; wefDate: string } | null>(null)
  const wefDateInputRef = useRef<HTMLInputElement>(null)

  // Fetch depots for Godown section checkboxes (all active depots)
  const { data: godownsData } = useQuery({
    queryKey: ["depots-for-customer-godown-history"],
    queryFn: async () => {
      const res = await depotApi.getAll({ all: "true" })
      return res.success ? res.data?.depots || [] : []
    },
    staleTime: 5 * 60 * 1000,
  })
  const godownDepots = useMemo(
    () => (godownsData || []).filter((d: any) => d.status === "Active"),
    [godownsData]
  )

  // Fetch active states for Mailing section dropdown
  const { data: statesData } = useQuery({
    queryKey: ["states-for-customer-mailing-history"],
    queryFn: async () => {
      const res = await stateApi.getAll({ page: 1, limit: 1000, all: "true" })
      return res?.success ? res.data?.states || res.data || [] : []
    },
    staleTime: 5 * 60 * 1000,
  })
  const activeStates = useMemo(
    () => (Array.isArray(statesData) ? statesData : []).filter((s: any) => s.status === "Active"),
    [statesData]
  )

  // Fetch bank names for Bank section dropdown
  const { data: bankNamesRes } = useQuery({
    queryKey: ["bank-names-lookup"],
    queryFn: () => lookupApi.getAll("bank_name"),
    staleTime: 5 * 60 * 1000,
  })
  const activeBankNames = useMemo(() => {
    const raw = bankNamesRes?.data?.items || bankNamesRes?.data || []
    const list = Array.isArray(raw) ? raw : []
    return list.filter((b: any) => b.status === "Active")
  }, [bankNamesRes])

  // Fetch FSSAI licence types for FSSAI section dropdown
  const { data: fssaiLicenceTypesRes } = useQuery({
    queryKey: ["fssai-licence-types-lookup"],
    queryFn: () => lookupApi.getAll("fssai_licence_type"),
    staleTime: 5 * 60 * 1000,
  })
  const activeFssaiLicenceTypes = useMemo(() => {
    const raw = fssaiLicenceTypesRes?.data?.items || fssaiLicenceTypesRes?.data || []
    const list = Array.isArray(raw) ? raw : []
    return list.filter((b: any) => b.status === "Active")
  }, [fssaiLicenceTypesRes])

  // GST registration types (same Reference Data master + query key as the Master page)
  const { data: gstRegTypesRes } = useQuery({
    queryKey: ["lookup-gst_registration_type"],
    queryFn: async () => {
      const res = await lookupApi.getAll("gst_registration_type", { page: 1, limit: 1000, all: "true" })
      return res.success ? res.data?.items || [] : []
    },
    staleTime: 5 * 60 * 1000,
  })
  const activeGstRegTypes = useMemo(
    () => (gstRegTypesRes || []).filter((r: any) => r.status === "Active"),
    [gstRegTypesRes]
  )

  // Fetch MSME enterprise types for MSME section dropdown
  const { data: msmeRegTypesRes } = useQuery({
    queryKey: ["msme-reg-types-lookup"],
    queryFn: () => lookupApi.getAll("msme_registration_type"),
    staleTime: 5 * 60 * 1000,
  })
  const activeMsmeRegTypes = useMemo(() => {
    const raw = msmeRegTypesRes?.data?.items || msmeRegTypesRes?.data || []
    const list = Array.isArray(raw) ? raw : []
    const filtered = list.filter((b: any) => b.status === "Active")
    const orderMap: Record<string, number> = { "Micro": 1, "Small": 2, "Medium": 3 }
    return filtered.sort((a: any, b: any) => (orderMap[a.name] || 99) - (orderMap[b.name] || 99))
  }, [msmeRegTypesRes])

  // Fetch MSME activity types for MSME section dropdown
  const { data: msmeActivityTypesRes } = useQuery({
    queryKey: ["msme-activity-types-lookup"],
    queryFn: () => lookupApi.getAll("msme_activity_type"),
    staleTime: 5 * 60 * 1000,
  })
  const activeMsmeActivityTypes = useMemo(() => {
    const raw = msmeActivityTypesRes?.data?.items || msmeActivityTypesRes?.data || []
    const list = Array.isArray(raw) ? raw : []
    const filtered = list.filter((b: any) => b.status === "Active")
    return filtered
  }, [msmeActivityTypesRes])

  // Fetch ledger group options for Ledger section dropdown
  const { data: ledgerGroupOptionsData } = useQuery({
    queryKey: ["ledger-group-options"],
    queryFn: async () => {
      const res = await ledgerGroupApi.getAll({ all: "true" })
      return res.success ? res.data?.ledger_groups || [] : []
    },
    staleTime: 5 * 60 * 1000,
  })
  const ledgerGroupOptions: any[] = ledgerGroupOptionsData || []

  // Fetch history data for active section
  const { data: historyData, isLoading, refetch } = useQuery({
    queryKey: ["customer-sectional-history", activeSection, customerId],
    queryFn: async () => {
      if (!customerId) return []
      let res
      if (activeSection === "basic") {
        res = await masterHistoryApi.getHistory("customers", customerId)
        if (res?.success && Array.isArray(res.data)) {
          const filtered = res.data.filter((h: any) =>
            ["customer_name", "status", "email", "contact_person", "contact", "Customer Info"].includes(h.fieldName)
          )
          return filtered.map((item: any) => ({
            ...item,
            wefDate: item.applicableFrom || item.createdAt,
          }))
        }
        return []
      }
      else if (activeSection === "mailing") res = await customerApi.getMailingHistory(customerId)
      else if (activeSection === "gst") res = await customerApi.getStructuredGstHistory(customerId)
      else if (activeSection === "msme") res = await customerApi.getMsmeHistory(customerId)
      else if (activeSection === "fssai") res = await customerApi.getFssaiHistory(customerId)
      else {
        // For godown, bank, ledger, documents — fetch from master_edit_history audit log
        res = await masterHistoryApi.getHistory("customers", customerId)
        if (res?.success && Array.isArray(res.data)) {
          let filtered = res.data
          if (activeSection === "godown") {
            filtered = res.data.filter((h: any) => h.fieldName === "Belongs to Godown" || h.fieldName === "godown_ids")
          } else if (activeSection === "bank") {
            filtered = res.data.filter((h: any) => h.fieldName === "Bank Accounts" || h.fieldName === "bank_accounts")
          } else if (activeSection === "ledger") {
            filtered = res.data.filter((h: any) => h.fieldName === "Ledger Group ID" || h.fieldName === "ledger_group_id")
          } else if (activeSection === "documents") {
            filtered = res.data.filter((h: any) =>
              ["gst_certificate_upload", "msme_certificate_upload", "fssai_certificate_upload", "aadhaar_upload", "pan_upload", "Document Uploads"].includes(h.fieldName)
            )
          }
          return filtered.map((item: any) => ({
            ...item,
            wefDate: item.applicableFrom || item.createdAt,
          }))
        }
        return []
      }

      return res?.success ? res.data || [] : []
    },
    enabled: !!customerId,
    staleTime: 0,
    refetchOnMount: "always",
  })

  const draftRows = useDraftHistoryRows("customers", activeSection)
  const rawItems = customerId ? (historyData || []) : draftRows

  // Sort items descending by WEF date, tie-breaking by createdAt timestamp & ID, then deduplicate by date (1 per date)
  const items = useMemo(() => {
    const sorted = [...rawItems].sort((a: any, b: any) => {
      const dateA = new Date(a.wefDate || a.wef_date || a.createdAt || 0).getTime()
      const dateB = new Date(b.wefDate || b.wef_date || b.createdAt || 0).getTime()
      if (dateB !== dateA) return dateB - dateA
      const createA = new Date(a.createdAt || 0).getTime()
      const createB = new Date(b.createdAt || 0).getTime()
      if (createB !== createA) return createB - createA
      return Number(b.id || 0) - Number(a.id || 0)
    })

    const dateMap = new Map<string, any>()
    for (const item of sorted) {
      const rawDateStr = item.wefDate || item.wef_date || item.createdAt
      const key = toHistoryVersionDateKey(rawDateStr)

      if (!dateMap.has(key)) {
        dateMap.set(key, {
          ...item,
          wefDate: key,
          allIds: item.id && !String(item.id).startsWith("baseline") ? [item.id] : [],
          _maxId: item.id && !String(item.id).startsWith("baseline") ? Number(item.id) : 0,
        })
      } else {
        const existing = dateMap.get(key)
        const itemNumId = item.id && !String(item.id).startsWith("baseline") ? Number(item.id) : 0
        if (item.id && !String(item.id).startsWith("baseline") && !existing.allIds.includes(item.id)) {
          existing.allIds.push(item.id)
        }
        // Always use the data from the highest-ID record for the same date,
        // because that is the most-recently saved version (e.g. user saved 3
        // godowns on the same date as an earlier 1-godown save — the newer
        // record has the correct newValue and should win).
        if (itemNumId > (existing._maxId || 0)) {
          const { allIds, _maxId: _prev, ...rest } = existing
          Object.assign(existing, { ...item, wefDate: key, allIds, _maxId: itemNumId })
        }
      }
    }
    return Array.from(dateMap.values())
  }, [rawItems])

  // Determine which record is strictly ACTIVE today (WEF date <= Today, most recent)
  const activeRecordId = useMemo(() => {
    if (!items || items.length === 0) return null
    const todayStr = getTodayStr()

    // Find the first row in descending order where WEF date <= today
    const activeItem = items.find((item: any) => {
      const wefStr = item.wefDate || item.wef_date || item.createdAt
      const itemDateStr = new Date(wefStr).toISOString().split("T")[0]
      return itemDateStr <= todayStr
    })

    // If no row is <= today, fall back to the oldest record or first record
    return activeItem ? activeItem.id : null
  }, [items])

  const activeRecord = useMemo(() => {
    if (!items || items.length === 0) return {}
    const todayStr = getTodayStr()

    // Find the first row in descending order where WEF date <= today
    const found = items.find((item: any) => {
      const wefStr = item.wefDate || item.wef_date || item.createdAt
      const itemDateStr = new Date(wefStr).toISOString().split("T")[0]
      return itemDateStr <= todayStr
    })

    return found || items[0] || {}
  }, [items])

  const parseBankAccountsFromRow = (r: any) => {
    if (!r) return [{ bank_name_id: null, account_holder_name: "", account_number: "", ifsc_code: "" }]
    if (Array.isArray(r.bank_accounts) && r.bank_accounts.length > 0) return r.bank_accounts
    if (Array.isArray(r.bankAccounts) && r.bankAccounts.length > 0) return r.bankAccounts
    if (r.newValue && typeof r.newValue === 'string') {
      const itemsStr = r.newValue.split(/;|\n/)
      const parsed = itemsStr.map((itemStr: string) => {
        const trimStr = itemStr.trim()
        if (!trimStr || trimStr.includes('bank account(s)') || trimStr === 'None' || trimStr === 'Updated Bank Accounts') return null
        const ifscMatch = trimStr.match(/\(([^)]+)\)/)
        const ifsc = ifscMatch ? ifscMatch[1].trim() : ""
        const rest = trimStr.replace(/\([^)]+\)/, "").trim()
        const parts = rest.split('-').map(s => s.trim())
        let bank_name_id = null
        let bank_name = ""
        let account_holder_name = ""
        let account_number = ""
        if (parts.length >= 3) {
          account_holder_name = parts[0]
          bank_name = parts[1]
          account_number = parts[2]
        } else if (parts.length === 2) {
          bank_name = parts[0]
          account_number = parts[1]
        } else {
          account_number = rest
        }
        if (bank_name && activeBankNames.length > 0) {
          const found = activeBankNames.find((b: any) => b.name?.toLowerCase() === bank_name.toLowerCase())
          if (found) bank_name_id = found.id
        }
        return { bank_name_id, bank_name, account_holder_name, account_number, ifsc_code: ifsc }
      }).filter(Boolean)
      if (parsed.length > 0) return parsed
    }
    if (Array.isArray(customerForm?.bank_accounts) && customerForm.bank_accounts.length > 0) {
      return customerForm.bank_accounts
    }
    return [{ bank_name_id: null, account_holder_name: "", account_number: "", ifsc_code: "" }]
  }

  useEffect(() => {
    const latest = activeRecord
    if (activeSection === "basic") {
      setNewVersionForm({
        wefDate: getTodayStr(),
        customer_name: latest.customer_name || latest.customerName || customerForm?.customer_name || customerName || "",
        email: latest.email || customerForm?.email || "",
        contact_person: latest.contact_person || latest.contactPerson || customerForm?.contact_person || "",
        contact: latest.contact || customerForm?.contact || "",
        status: latest.status || customerForm?.status || "Active",
      })
    } else if (activeSection === "mailing") {
      setNewVersionForm({
        wefDate: getTodayStr(),
        customer_name: latest.customerName || latest.customer_name || customerForm?.customer_name || customerName || "",
        address_line_1: latest.addressLine1 || latest.address_line_1 || customerForm?.address_line_1 || "",
        address_line_2: latest.addressLine2 || latest.address_line_2 || customerForm?.address_line_2 || "",
        state_id: latest.stateId || latest.state_id || customerForm?.state_id || null,
        state: latest.stateName || latest.state_name || latest.state || customerForm?.state || "",
        pincode: latest.pincode || customerForm?.pincode || "",
        district: latest.district || customerForm?.district || "",
        sub_district: latest.subDistrict || latest.sub_district || customerForm?.sub_district || "",
        thana: latest.thana || customerForm?.thana || "",
        post: latest.post || customerForm?.post || "",
        city: latest.city || customerForm?.city || "",
        country: latest.country || "India",
        status: latest.status || customerForm?.primary_address_status || "Active",
      })
    } else if (activeSection === "gst") {
      const liveGstin = latest.gstin || customerForm?.gstin || ""
      const livePan = latest.pan || customerForm?.pan || (liveGstin.length === 15 ? liveGstin.slice(2, 12) : "")
      setNewVersionForm({
        wefDate: getTodayStr(),
        gstin: liveGstin,
        pan: livePan,
        gst_registration_type: latest.gstRegistrationType || latest.gst_registration_type || customerForm?.gst_registration_type || "Regular",
        is_gst_registered: latest.isGstRegistered || latest.is_gst_registered || customerForm?.gst_registered || "Registered",
        place_of_supply: latest.placeOfSupply || latest.place_of_supply || customerForm?.place_of_supply || "",
        gst_status: latest.gstStatus || latest.gst_status || customerForm?.gst_status || "Active",
        aadhaar_number: latest.aadhaarNumber || latest.aadhaar_number || customerForm?.aadhaar_number || "",
        aadhaar_upload: latest.aadhaarUpload || latest.aadhaar_upload || customerForm?.aadhaar_upload || "",
        pan_upload: latest.panUpload || latest.pan_upload || customerForm?.pan_upload || "",
        gst_certificate_upload: latest.gstCertificateUpload || latest.gst_certificate_upload || customerForm?.gst_certificate_upload || "",
      })
    } else if (activeSection === "msme") {
      setNewVersionForm({
        wefDate: getTodayStr(),
        msme_registration_no: latest.msmeRegistrationNo || latest.msme_registration_no || customerForm?.msme_registration_no || "",
        msme_registration_type: latest.msmeRegistrationType || latest.msme_registration_type || customerForm?.msme_registration_type || "",
        msme_activity_type: latest.msmeActivityType || latest.msme_activity_type || customerForm?.msme_activity_type || "",
        msme_status: latest.msmeStatus || latest.msme_status || customerForm?.msme_status || "Active",
      })
    } else if (activeSection === "fssai") {
      setNewVersionForm({
        wefDate: getTodayStr(),
        fssai_no: latest.fssaiNo || latest.fssai_no || customerForm?.fssai_no || "",
        fssai_licence_type: latest.fssaiLicenceType || latest.fssai_licence_type || customerForm?.fssai_licence_type || "",
        fssai_valid_upto: latest.fssaiValidUpto || latest.fssai_valid_upto || customerForm?.fssai_valid_upto || "",
        fssai_certificate_upload: latest.fssaiCertificateUpload || latest.fssai_certificate_upload || customerForm?.fssai_certificate_upload || "",
      })
    } else if (activeSection === "godown") {
      const initialIds = Array.isArray(customerForm?.godown_ids) ? [...customerForm.godown_ids] : []
      const initialNames = sortDepotsBanariFirst(godownDepots).filter((d: any) => initialIds.includes(d.id)).map((d: any) => d.depot_name).join(", ")
      setNewVersionForm({
        wefDate: getTodayStr(),
        godown_ids: initialIds,
        newValue: initialNames || latest.newValue || "None",
        is_required_for_commitment: customerForm?.is_required_for_commitment || "No",
      })
    } else if (activeSection === "bank") {
      const activeBanks = parseBankAccountsFromRow(latest)
      setNewVersionForm({
        wefDate: getTodayStr(),
        bank_accounts: JSON.parse(JSON.stringify(activeBanks)),
      })
    } else if (activeSection === "ledger") {
      const rawVal = latest.newValue || customerForm?.ledger_group_id || ""
      const matched = ledgerGroupOptions.find((g: any) => String(g.id) === String(rawVal) || String(g.group_name || "").toLowerCase() === String(rawVal).toLowerCase())
      setNewVersionForm({
        wefDate: getTodayStr(),
        ledger_group_id: matched ? String(matched.id) : (rawVal ? String(rawVal) : ""),
        newValue: matched ? matched.group_name : rawVal,
      })
    } else if (activeSection === "documents") {
      setNewVersionForm({
        wefDate: getTodayStr(),
        aadhaar_upload: customerForm?.aadhaar_upload || "",
        pan_upload: customerForm?.pan_upload || "",
        gst_certificate_upload: customerForm?.gst_certificate_upload || "",
        msme_certificate_upload: customerForm?.msme_certificate_upload || "",
        fssai_certificate_upload: customerForm?.fssai_certificate_upload || "",
      })
    }

    const timer = setTimeout(() => {
      if (targetFieldName) {
        const elements = Array.from(document.querySelectorAll<HTMLElement>('[data-field-name]'))
        const match = elements.find((el) => {
          const field = el.getAttribute('data-field-name')?.toLowerCase() || ''
          const target = targetFieldName.toLowerCase()
          return field === target || field.includes(target) || target.includes(field)
        })
        if (match) {
          match.focus({ preventScroll: true })
          return
        }
      }
      if (wefDateInputRef.current) {
        wefDateInputRef.current.focus({ preventScroll: true })
      }
    }, 150)
    return () => clearTimeout(timer)
  }, [activeSection, activeRecordId, customerId, targetFieldName])

  const handleToggleAdd = () => {
    if (!isAdding) {
      // Opening a fresh blank form (not via Edit) - clear any stale edit-tracking state.
      setEditingVersion(null)
      const latest = activeRecord
      if (activeSection === "basic") {
        setNewVersionForm({
          wefDate: getTodayStr(),
          customer_name: latest.customer_name || latest.customerName || customerName || customerForm?.customer_name || "",
          email: latest.email || customerForm?.email || "",
          contact_person: latest.contact_person || latest.contactPerson || customerForm?.contact_person || "",
          contact: latest.contact || customerForm?.contact || "",
          status: latest.status || customerForm?.status || "Active",
        })
      } else if (activeSection === "mailing") {
        setNewVersionForm({
          wefDate: getTodayStr(),
          customer_name: latest.customerName || latest.customer_name || customerName || customerForm?.customer_name || "",
          address_line_1: latest.addressLine1 || latest.address_line_1 || customerForm?.address_line_1 || "",
          address_line_2: latest.addressLine2 || latest.address_line_2 || customerForm?.address_line_2 || "",
          state_id: latest.stateId || latest.state_id || customerForm?.state_id || null,
          state: latest.stateName || latest.state_name || latest.state || customerForm?.state || "",
          pincode: latest.pincode || customerForm?.pincode || "",
          district: latest.district || customerForm?.district || "",
          sub_district: latest.subDistrict || latest.sub_district || customerForm?.sub_district || "",
          thana: latest.thana || customerForm?.thana || "",
          post: latest.post || customerForm?.post || "",
          city: latest.city || customerForm?.city || "",
          country: latest.country || "India",
          status: latest.status || customerForm?.primary_address_status || "Active",
        })
      } else if (activeSection === "gst") {
        const liveGstin = latest.gstin || customerForm?.gstin || ""
        const livePan = latest.pan || customerForm?.pan || (liveGstin.length === 15 ? liveGstin.slice(2, 12) : "")
        setNewVersionForm({
          wefDate: getTodayStr(),
          gstin: liveGstin,
          pan: livePan,
          gst_registration_type: latest.gstRegistrationType || latest.gst_registration_type || customerForm?.gst_registration_type || "Regular",
          is_gst_registered: latest.isGstRegistered || latest.is_gst_registered || customerForm?.gst_registered || "Registered",
          place_of_supply: latest.placeOfSupply || latest.place_of_supply || "",
          gst_status: latest.gstStatus || latest.gst_status || customerForm?.gst_status || "Active",
          aadhaar_number: latest.aadhaarNumber || latest.aadhaar_number || customerForm?.aadhaar_number || "",
          aadhaar_upload: latest.aadhaarUpload || latest.aadhaar_upload || customerForm?.aadhaar_upload || "",
          pan_upload: latest.panUpload || latest.pan_upload || customerForm?.pan_upload || "",
          gst_certificate_upload: latest.gstCertificateUpload || latest.gst_certificate_upload || customerForm?.gst_certificate_upload || "",
        })
      } else if (activeSection === "msme") {
        setNewVersionForm({
          wefDate: getTodayStr(),
          msme_registration_no: latest.msmeRegistrationNo || latest.msme_registration_no || customerForm?.msme_registration_no || "",
          msme_registration_type: latest.msmeRegistrationType || latest.msme_registration_type || customerForm?.msme_registration_type || "",
          msme_activity_type: latest.msmeActivityType || latest.msme_activity_type || customerForm?.msme_activity_type || "",
          msme_status: latest.msmeStatus || latest.msme_status || customerForm?.msme_status || "Active",
        })
      } else if (activeSection === "fssai") {
        setNewVersionForm({
          wefDate: getTodayStr(),
          fssai_no: latest.fssaiNo || latest.fssai_no || customerForm?.fssai_no || "",
          fssai_licence_type: latest.fssaiLicenceType || latest.fssai_licence_type || customerForm?.fssai_licence_type || "",
          fssai_valid_upto: latest.fssaiValidUpto || latest.fssai_valid_upto || customerForm?.fssai_valid_upto || "",
          fssai_certificate_upload: latest.fssaiCertificateUpload || latest.fssai_certificate_upload || customerForm?.fssai_certificate_upload || "",
        })
      } else if (activeSection === "godown") {
        let initialIds = Array.isArray(customerForm?.godown_ids) && customerForm.godown_ids.length > 0 ? [...customerForm.godown_ids] : []
        if (initialIds.length === 0) {
           const banariId = godownDepots.find((d: any) => d.depot_name?.toLowerCase() === 'banari')?.id
           if (banariId) {
              initialIds = [banariId]
           }
        }
        const initialNames = sortDepotsBanariFirst(godownDepots).filter((d: any) => initialIds.includes(d.id)).map((d: any) => d.depot_name).join(", ")
        setNewVersionForm({
          wefDate: getTodayStr(),
          godown_ids: initialIds,
          newValue: latest.newValue || initialNames || "None",
          is_required_for_commitment: customerForm?.is_required_for_commitment || "No",
        })
      } else if (activeSection === "bank") {
        const activeBanks = (Array.isArray(latest.bank_accounts) && latest.bank_accounts.length > 0)
          ? latest.bank_accounts
          : (Array.isArray(latest.bankAccounts) && latest.bankAccounts.length > 0)
            ? latest.bankAccounts
            : (Array.isArray(customerForm?.bank_accounts) && customerForm.bank_accounts.length > 0)
              ? customerForm.bank_accounts
              : [{ bank_name_id: null, account_holder_name: "", account_number: "", ifsc_code: "" }]
        setNewVersionForm({
          wefDate: getTodayStr(),
          bank_accounts: JSON.parse(JSON.stringify(activeBanks)),
        })
      } else if (activeSection === "ledger") {
        const rawVal = latest.newValue || customerForm?.ledger_group_id || ""
        const matched = ledgerGroupOptions.find((g: any) => String(g.id) === String(rawVal) || String(g.group_name || "").toLowerCase() === String(rawVal).toLowerCase())
        setNewVersionForm({
          wefDate: getTodayStr(),
          ledger_group_id: matched ? String(matched.id) : (rawVal ? String(rawVal) : ""),
          newValue: matched ? matched.group_name : rawVal,
        })
      } else if (activeSection === "documents") {
        setNewVersionForm({
          wefDate: getTodayStr(),
          aadhaar_upload: customerForm?.aadhaar_upload || "",
          pan_upload: customerForm?.pan_upload || "",
          gst_certificate_upload: customerForm?.gst_certificate_upload || "",
          msme_certificate_upload: customerForm?.msme_certificate_upload || "",
          fssai_certificate_upload: customerForm?.fssai_certificate_upload || "",
        })
      }
    }
    setIsAdding(!isAdding)
  }

  const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/
  const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/
  const PINCODE_REGEX = /^[1-9][0-9]{5}$/

  const handleSaveNewVersion = async () => {
    if (!newVersionForm.wefDate) {
      toast({ title: "Validation Error", description: "Applicable From Date (W.E.F.) is required", variant: "destructive" })
      return
    }

    if (activeSection === "gst") {
      const gstinVal = (newVersionForm.gstin || "").trim().toUpperCase()
      const panVal = (newVersionForm.pan || "").trim().toUpperCase()

      if (gstinVal) {
        if (gstinVal.length !== 15) {
          toast({
            title: "Invalid GSTIN Format",
            description: "GSTIN must be exactly 15 characters (e.g. 22ABCDE1234F1Z5)",
            variant: "destructive",
          })
          return
        }
        if (!GSTIN_REGEX.test(gstinVal)) {
          toast({
            title: "Invalid GSTIN Format",
            description: "GSTIN does not match standard 15-character format (e.g. 22ABCDE1234F1Z5)",
            variant: "destructive",
          })
          return
        }
      }

      if (panVal) {
        if (panVal.length !== 10 || !PAN_REGEX.test(panVal)) {
          toast({
            title: "Invalid PAN Format",
            description: "PAN must be exactly 10 characters (e.g. ABCDE1234F)",
            variant: "destructive",
          })
          return
        }
      }
    }

    if (activeSection === "basic") {
      const emailVal = (newVersionForm.email || "").trim()
      if (emailVal && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
        toast({
          title: "Invalid Email Address",
          description: "Please enter a valid email address (e.g. user@domain.com)",
          variant: "destructive",
        })
        return
      }
      const contactVal = (newVersionForm.contact || "").trim()
      if (contactVal && !/^[0-9]{10}$/.test(contactVal)) {
        toast({
          title: "Invalid Contact Number",
          description: "Contact Number must be exactly 10 digits",
          variant: "destructive",
        })
        return
      }
    }

    if (activeSection === "bank") {
      const bankAccounts = newVersionForm.bank_accounts || []
      const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/
      for (let i = 0; i < bankAccounts.length; i++) {
        const ifsc = (bankAccounts[i].ifsc_code || "").trim().toUpperCase()
        if (ifsc && !IFSC_REGEX.test(ifsc)) {
          toast({
            title: "Invalid IFSC Code",
            description: `Bank Account ${i + 1}: Expected 11 characters, e.g. SBIN0001234`,
            variant: "destructive",
          })
          return
        }
      }
    }

    if (activeSection === "mailing") {
      const pincodeVal = (newVersionForm.pincode || "").trim()
      if (pincodeVal && (pincodeVal.length !== 6 || !PINCODE_REGEX.test(pincodeVal))) {
        toast({
          title: "Invalid Pincode",
          description: "Pincode must be exactly 6 digits",
          variant: "destructive",
        })
        return
      }
    }

    try {
      setIsSaving(true)
      const deleteOldIds =
        editingVersion && editingVersion.wefDate !== newVersionForm.wefDate && editingVersion.ids.length > 0
          ? editingVersion.ids
          : undefined

      if (!customerId) {
        const wef = newVersionForm.wefDate
        let entries: Array<{ fieldName: string; oldValue: string; newValue: string }> = []
        let masterUpdatePayload: Record<string, any> | undefined
        let structuredData: Record<string, any> | undefined

        if (activeSection === "basic") {
          const summary = [
            `Name: ${newVersionForm.customer_name || "—"}`,
            `Email: ${newVersionForm.email || "—"}`,
            `Contact Person: ${newVersionForm.contact_person || "—"}`,
            `Contact: ${newVersionForm.contact || "—"}`,
            `Status: ${newVersionForm.status || "Active"}`,
          ].join(" | ")
          entries = [{ fieldName: "Customer Info", oldValue: "—", newValue: summary }]
          masterUpdatePayload = {
            customer_name: newVersionForm.customer_name || "",
            email: newVersionForm.email || "",
            contact_person: newVersionForm.contact_person || "",
            contact: newVersionForm.contact || "",
            status: newVersionForm.status || "Active",
          }
        } else if (activeSection === "mailing") {
          const sid = newVersionForm.state_id ? Number(newVersionForm.state_id) : (newVersionForm.stateId ? Number(newVersionForm.stateId) : null)
          const stObj = activeStates.find((s: any) => Number(s.id) === Number(sid))
          const sName = stObj?.state_name || newVersionForm.state || ""
          structuredData = {
            customer_name: newVersionForm.customer_name || "",
            customerName: newVersionForm.customer_name || "",
            address_line_1: newVersionForm.address_line_1 || "",
            addressLine1: newVersionForm.address_line_1 || "",
            address_line_2: newVersionForm.address_line_2 || "",
            addressLine2: newVersionForm.address_line_2 || "",
            state_id: sid,
            stateId: sid,
            state: sName,
            stateName: sName,
            pincode: newVersionForm.pincode || "",
            district: newVersionForm.district || "",
            sub_district: newVersionForm.sub_district || "",
            subDistrict: newVersionForm.sub_district || "",
            thana: newVersionForm.thana || "",
            post: newVersionForm.post || "",
            city: newVersionForm.city || "",
            country: newVersionForm.country || "India",
            status: newVersionForm.status || "Active",
          }
          entries = [{ fieldName: "Primary Address", oldValue: "—", newValue: structuredData.address_line_1 || "—" }]
        } else if (activeSection === "gst") {
          const gstinVal = (newVersionForm.gstin || "").trim().toUpperCase()
          const panVal = (newVersionForm.pan || "").trim().toUpperCase() || (gstinVal.length === 15 ? gstinVal.slice(2, 12) : "")
          const regFlag = newVersionForm.is_gst_registered || (gstinVal ? "Registered" : "Unregistered")
          structuredData = {
            is_gst_registered: regFlag,
            isGstRegistered: regFlag,
            gst_registration_type: newVersionForm.gst_registration_type || null,
            gstRegistrationType: newVersionForm.gst_registration_type || null,
            gstin: gstinVal || null,
            pan: panVal || null,
            gst_status: newVersionForm.gst_status || "Active",
            gstStatus: newVersionForm.gst_status || "Active",
            aadhaar_number: newVersionForm.aadhaar_number || null,
            aadhaarNumber: newVersionForm.aadhaar_number || null,
            aadhaar_upload: newVersionForm.aadhaar_upload || null,
            aadhaarUpload: newVersionForm.aadhaar_upload || null,
            pan_upload: newVersionForm.pan_upload || null,
            panUpload: newVersionForm.pan_upload || null,
            gst_certificate_upload: newVersionForm.gst_certificate_upload || null,
            gstCertificateUpload: newVersionForm.gst_certificate_upload || null,
          }
          entries = [{ fieldName: "GSTIN", oldValue: "—", newValue: gstinVal || regFlag }]
        } else if (activeSection === "msme") {
          structuredData = {
            msme_registration_no: newVersionForm.msme_registration_no || null,
            msmeRegistrationNo: newVersionForm.msme_registration_no || null,
            msme_registration_type: newVersionForm.msme_registration_type || null,
            msmeRegistrationType: newVersionForm.msme_registration_type || null,
            msme_activity_type: newVersionForm.msme_activity_type || null,
            msmeActivityType: newVersionForm.msme_activity_type || null,
            msme_status: newVersionForm.msme_status || "Active",
            msmeStatus: newVersionForm.msme_status || "Active",
            msme_certificate_upload: newVersionForm.msme_certificate_upload || null,
            msmeCertificateUpload: newVersionForm.msme_certificate_upload || null,
          }
          entries = [{ fieldName: "MSME Registration No", oldValue: "—", newValue: newVersionForm.msme_registration_no || "—" }]
        } else if (activeSection === "fssai") {
          structuredData = {
            fssai_no: newVersionForm.fssai_no || null,
            fssaiNo: newVersionForm.fssai_no || null,
            fssai_licence_type: newVersionForm.fssai_licence_type || null,
            fssaiLicenceType: newVersionForm.fssai_licence_type || null,
            fssai_valid_upto: newVersionForm.fssai_valid_upto || null,
            fssaiValidUpto: newVersionForm.fssai_valid_upto || null,
            fssai_certificate_upload: newVersionForm.fssai_certificate_upload || null,
            fssaiCertificateUpload: newVersionForm.fssai_certificate_upload || null,
          }
          entries = [{ fieldName: "FSSAI No", oldValue: "—", newValue: newVersionForm.fssai_no || "—" }]
        } else if (activeSection === "godown") {
          const ids: number[] = Array.isArray(newVersionForm.godown_ids) ? newVersionForm.godown_ids.map(Number) : []
          const names = godownDepots
            .filter((d: any) => ids.includes(Number(d.id)))
            .map((d: any) => d.depot_name)
            .join(", ") || newVersionForm.newValue || "None"
          entries = [{ fieldName: "Belongs to Godown", oldValue: "—", newValue: names }]
          masterUpdatePayload = { godown_ids: ids }
        } else if (activeSection === "bank") {
          const banks = Array.isArray(newVersionForm.bank_accounts) ? newVersionForm.bank_accounts : []
          const summary = banks.length
            ? banks.map((b: any) => {
                const bObj = activeBankNames.find((x: any) => String(x.id) === String(b.bank_name_id))
                const bName = bObj?.name || b.bank_name || b.bankName || "—"
                return `${b.account_holder_name || "—"} - ${bName} - ${b.account_number || "—"} (${b.ifsc_code || "—"})`
              }).join("; ")
            : "None"
          entries = [{ fieldName: "Bank Accounts", oldValue: "—", newValue: summary }]
          masterUpdatePayload = { bank_accounts: banks }
        } else if (activeSection === "ledger") {
          const lg = ledgerGroupOptions.find((g: any) => String(g.id) === String(newVersionForm.ledger_group_id))
          const label = lg?.group_name || newVersionForm.newValue || String(newVersionForm.ledger_group_id || "—")
          entries = [{ fieldName: "Ledger Group ID", oldValue: "—", newValue: label }]
          masterUpdatePayload = {
            ledger_group_id: newVersionForm.ledger_group_id ? Number(newVersionForm.ledger_group_id) : null,
          }
        }

        saveDraftHistoryVersion({
          masterType: "customers",
          section: activeSection,
          applicableFrom: wef,
          entries,
          deleteOldIds,
          masterUpdatePayload,
          structuredData,
        })

        const mergedCust = computeMergedDraftMasterData("customers", customerForm || {})
        if (onCustomerUpdated) {
          onCustomerUpdated(mergedCust)
        } else if (typeof (window as any).setCustomerFormGlobal === "function") {
          (window as any).setCustomerFormGlobal(mergedCust)
        }

        toast({
          title: "Draft Version Added",
          description: `Queued draft ${activeSection === "mailing" ? "PRIMARY ADDRESS" : activeSection.toUpperCase()} version (W.E.F. ${wef}). It will be saved when you Create the customer.`,
        })
        setEditingVersion(null)
        setIsAdding(false)
        setNewVersionForm({ wefDate: getTodayStr() })
        return
      }

      const saveRes = await customerApi.addSectionHistory(customerId, {
        section: activeSection,
        ...newVersionForm,
        stateId: newVersionForm.state_id ? Number(newVersionForm.state_id) : (newVersionForm.stateId ? Number(newVersionForm.stateId) : null),
        state_id: newVersionForm.state_id ? Number(newVersionForm.state_id) : (newVersionForm.stateId ? Number(newVersionForm.stateId) : null),
        deleteOldIds,
      })

      if (!saveRes?.pending) {
        toast({
          title: "Version Added Successfully",
          description: `New ${activeSection === "mailing" ? "PRIMARY ADDRESS" : activeSection.toUpperCase()} version logged with W.E.F. date ${newVersionForm.wefDate}`,
        })

        // Refetch latest customer data from server to keep main Customer Edit Form in sync
        const updatedCust = await customerApi.getById(customerId)
        if (updatedCust?.success && updatedCust.data) {
          if (typeof (window as any).setCustomerFormGlobal === 'function') {
            (window as any).setCustomerFormGlobal(updatedCust.data)
          }
        }
      }
      setEditingVersion(null)

      setIsAdding(false)
      setNewVersionForm({ wefDate: getTodayStr() })
      await invalidateMasterHistoryAndLocks(queryClient, "customers", customerId, [
        ["customer-sectional-history", activeSection, customerId],
        ["master-customers"],
      ])
      refetch()
    } catch (err: any) {
      await invalidateMasterHistoryAndLocks(queryClient, "customers", customerId)
      toast({
        title: "Failed to Save Version",
        description: err.message || "Something went wrong",
        variant: "destructive",
      })
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div ref={topRef} className="w-full min-w-0 max-w-full space-y-4 pt-0 pb-8 min-h-[480px] flex flex-col justify-between">
      {/* Fixed top block: Back button + heading + history tabs stay pinned; everything below scrolls */}
      <div className="sticky -top-6 z-10 -mx-6 -mt-6 space-y-4 border-b border-slate-200 bg-background px-6 pb-4 pt-2">
      {/* Standalone Top Back Button */}
      <div className="flex items-center justify-between [&>button]:bg-white [&>button]:shadow-sm">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onBack}
          className="h-8 px-2.5 text-xs font-semibold bg-white border-slate-200 hover:bg-slate-100 text-slate-600 hover:text-slate-900 flex items-center gap-1.5 shadow-2xs rounded-md"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Customer Form
        </Button>
      </div>

      {/* Sub-view Section Title Header */}
      <div className="border-b pb-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
        <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <Clock className="h-4 w-4 text-blue-600" />
          {activeSection === "basic"
            ? "Customer Details History"
            : activeSection === "mailing"
              ? "Primary Address History"
              : activeSection === "gst"
                ? "GST Registration History"
                : activeSection === "msme"
                  ? "MSME Registration History"
                  : activeSection === "fssai"
                    ? "FSSAI License History"
                    : activeSection === "godown"
                      ? "Belongs to Godown History"
                      : activeSection === "bank"
                        ? "Bank Details History"
                        : "Ledger Group History"}
        </h2>
        <p className="text-xs text-slate-500 font-medium mt-0.5">
          Customer: <span className="font-bold text-slate-800">{customerName || `#${customerId}`}</span>
        </p>
      </div>

      {/* Navigation Tabs (Strict Form Order Sequence) */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            setActiveSection("basic")
            setIsAdding(false)
          }}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${activeSection === "basic"
            ? "bg-slate-900 text-white shadow-xs"
            : "bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200"
            }`}
        >
          <User className="h-3.5 w-3.5" />
          Customer History
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveSection("mailing")
            setIsAdding(false)
          }}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${activeSection === "mailing"
            ? "bg-blue-600 text-white shadow-xs"
            : "bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200"
            }`}
        >
          <Mail className="h-3.5 w-3.5" />
          Primary Address History
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveSection("gst")
            setIsAdding(false)
          }}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${activeSection === "gst"
            ? "bg-emerald-600 text-white shadow-xs"
            : "bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200"
            }`}
        >
          <FileText className="h-3.5 w-3.5" />
          GST History
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveSection("msme")
            setIsAdding(false)
          }}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${activeSection === "msme"
            ? "bg-amber-600 text-white shadow-xs"
            : "bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200"
            }`}
        >
          <Award className="h-3.5 w-3.5" />
          MSME History
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveSection("fssai")
            setIsAdding(false)
          }}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${activeSection === "fssai"
            ? "bg-purple-600 text-white shadow-xs"
            : "bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200"
            }`}
        >
          <ShieldAlert className="h-3.5 w-3.5" />
          FSSAI History
        </button>


        <button
          type="button"
          onClick={() => {
            setActiveSection("godown")
            setIsAdding(false)
          }}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${activeSection === "godown"
            ? "bg-indigo-600 text-white shadow-xs"
            : "bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200"
            }`}
        >
          <Warehouse className="h-3.5 w-3.5" />
          Godowns History
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveSection("bank")
            setIsAdding(false)
          }}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${activeSection === "bank"
            ? "bg-cyan-600 text-white shadow-xs"
            : "bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200"
            }`}
        >
          <Landmark className="h-3.5 w-3.5" />
          Bank Details History
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveSection("ledger")
            setIsAdding(false)
          }}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${activeSection === "ledger"
            ? "bg-teal-600 text-white shadow-xs"
            : "bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200"
            }`}
        >
          <Layers className="h-3.5 w-3.5" />
          Ledger Group History
        </button>
      </div>
      </div>

      <HistoryPendingBanner
        masterType="customers"
        recordId={customerId}
        lockState={lockState}
        extraInvalidateKeys={[["customer-sectional-history", activeSection, customerId], ["master-customers"]]}
      />

      {/* Section Action Bar */}
      <div className="mb-4 flex items-center justify-between bg-slate-50 p-2.5 rounded-lg border border-slate-200">
        <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5 uppercase tracking-wider">
          {activeSection === "basic" && <User className="h-3.5 w-3.5 text-slate-900" />}
          {activeSection === "mailing" && <Mail className="h-3.5 w-3.5 text-blue-600" />}
          {activeSection === "gst" && <FileText className="h-3.5 w-3.5 text-emerald-600" />}
          {activeSection === "msme" && <Award className="h-3.5 w-3.5 text-amber-600" />}
          {activeSection === "fssai" && <ShieldAlert className="h-3.5 w-3.5 text-purple-600" />}
          {activeSection === "godown" && <Warehouse className="h-3.5 w-3.5 text-indigo-600" />}
          {activeSection === "bank" && <Landmark className="h-3.5 w-3.5 text-cyan-600" />}
          {activeSection === "ledger" && <Layers className="h-3.5 w-3.5 text-teal-600" />}
          {activeSection === "basic"
            ? "Customer Details History Table"
            : activeSection === "mailing"
              ? "Primary Address History Table"
              : activeSection === "gst"
                ? "GST History Table"
                : activeSection === "msme"
                  ? "MSME History Table"
                  : activeSection === "fssai"
                    ? "FSSAI History Table"
                    : activeSection === "godown"
                      ? "Godowns History Table"
                      : activeSection === "bank"
                        ? "Bank Details History Table"
                        : "Ledger Group History Table"}
        </div>

        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-[10px] bg-white text-slate-700 border-slate-300">
            {items.length} {items.length === 1 ? "Version" : "Versions"}
          </Badge>
          <Button
            type="button"
            size="sm"
            disabled={Boolean(customerId) && isLocked && !isAdding}
            className={`h-7 px-2.5 text-xs font-semibold shadow-xs flex items-center gap-1 border-none ${isAdding
              ? "bg-slate-600 hover:bg-slate-700 text-white"
              : "bg-emerald-600 hover:bg-emerald-700 text-white"
              }`}
            onClick={handleToggleAdd}
          >
            {isAdding ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {isAdding ? "Cancel Form" : "Add Effective Date Version"}
          </Button>
        </div>
      </div>

      {/* Add New Version Form Panel */}
      {isAdding && (
        <div className="p-3.5 bg-emerald-50/70 rounded-xl border border-emerald-300 shadow-xs space-y-3 animate-in fade-in-50">
          <div className="flex items-center justify-between border-b border-emerald-200 pb-2">
            <span className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-emerald-600" />
              Log New {activeSection === "basic" ? "CUSTOMER DETAILS" : activeSection === "mailing" ? "PRIMARY ADDRESS" : activeSection.toUpperCase()} Version (Applicable From Date)
            </span>
          </div>

          <div className={activeSection === "gst" ? "grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 items-start gap-x-4 gap-y-3 text-xs" : "grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs"}>
            <div className={`space-y-1 `}>
              <Label className="text-[11px] font-bold text-slate-700">Applicable From (W.E.F Date) *</Label>
              <Input
                ref={wefDateInputRef}
                type="date"
                autoFocus
                className={`h-8 text-xs font-semibold border-emerald-300 focus-visible:ring-emerald-400 bg-white ${!newVersionForm.wefDate ? 'text-slate-500' : ''}`}
                value={newVersionForm.wefDate || ""}
                onChange={(e) => setNewVersionForm({ ...newVersionForm, wefDate: e.target.value })}
              />
            </div>

            {activeSection === "basic" && (
              <>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">Customer Name</Label>
                  <Input
                    data-field-name="Customer Name"
                    className="h-8 text-xs bg-white"
                    placeholder="Customer Name"
                    value={newVersionForm.customer_name || ""}
                    onChange={(e) => setNewVersionForm({ ...newVersionForm, customer_name: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">Email</Label>
                  <Input
                    data-field-name="Email"
                    type="email"
                    className="h-8 text-xs bg-white"
                    placeholder="email@example.com"
                    value={newVersionForm.email || ""}
                    onChange={(e) => setNewVersionForm({ ...newVersionForm, email: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">Contact Person</Label>
                  <Input
                    data-field-name="Contact Person"
                    className="h-8 text-xs bg-white"
                    placeholder="Contact Person"
                    value={newVersionForm.contact_person || ""}
                    onChange={(e) => setNewVersionForm({ ...newVersionForm, contact_person: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">Contact Number</Label>
                  <Input
                    data-field-name="Contact Number"
                    className="h-8 text-xs bg-white"
                    placeholder="10-digit Mobile Number"
                    maxLength={10}
                    value={newVersionForm.contact || ""}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9]/g, '').slice(0, 10)
                      setNewVersionForm({ ...newVersionForm, contact: val })
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">Status</Label>
                  <Select
                    value={newVersionForm.status || "Active"}
                    onValueChange={(val: string) => setNewVersionForm({ ...newVersionForm, status: val })}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="Select Status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Active">Active</SelectItem>
                      <SelectItem value="Inactive">Inactive</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </>
            )}

            {activeSection === "mailing" && (
              <>
                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-[11px] font-semibold text-slate-700">Address Line 1</Label>
                  <Input
                    data-field-name="Address Line 1"
                    className="h-8 text-xs bg-white"
                    placeholder="Street / Office Address"
                    value={newVersionForm.address_line_1 || ""}
                    onChange={(e) => setNewVersionForm({ ...newVersionForm, address_line_1: e.target.value })}
                  />
                </div>
                <div className="space-y-3 sm:col-span-3">
                  <AddressLocationFields
                    value={newVersionForm}
                    activeStates={activeStates}
                    fieldClassName="bg-white"
                    onChange={(patch) => setNewVersionForm((prev: any) => ({ ...prev, ...patch, ...(patch.state !== undefined ? { stateName: patch.state } : {}) }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">Pincode</Label>
                  <Input
                    data-field-name="Pincode"
                    className="h-8 text-xs font-mono bg-white"
                    placeholder="6-digit PIN"
                    maxLength={6}
                    value={newVersionForm.pincode || ""}
                    onChange={(e) => setNewVersionForm({ ...newVersionForm, pincode: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">Status</Label>
                  <Combobox
                    options={[{ value: "Active", label: "Active" }, { value: "Inactive", label: "Inactive" }]}
                    value={newVersionForm.status || "Active"}
                    onValueChange={(val) => val && setNewVersionForm({ ...newVersionForm, status: val })}
                    placeholder="Status"
                    searchPlaceholder="Search..."
                    className="h-8 bg-white text-xs"
                  />
                </div>
              </>
            )}

            {activeSection === "gst" && (() => {
              const gstinVal: string = newVersionForm.gstin || ""
              // PAN is always the 10 characters inside the GSTIN (positions 3-12)
              const derivedPan = gstinVal.length >= 12 ? gstinVal.slice(2, 12) : ""
              return (
              <>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">GSTIN / UIN *</Label>
                  <Input
                    data-field-name="GSTIN"
                    className="md:text-xs h-8 text-xs font-mono uppercase bg-white"
                    placeholder="Enter GSTIN / UIN"
                    maxLength={15}
                    value={gstinVal}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase()
                      setNewVersionForm({ ...newVersionForm, gstin: val, pan: val.length >= 12 ? val.slice(2, 12) : "" })
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">PAN Number</Label>
                  <Input
                    data-field-name="PAN"
                    className="md:text-xs h-8 text-xs font-mono uppercase bg-slate-50"
                    placeholder="Auto from GSTIN"
                    maxLength={10}
                    readOnly
                    value={derivedPan}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">GST Registration Status</Label>
                  <Select
                    value={newVersionForm.is_gst_registered || "Registered"}
                    onValueChange={(val) => setNewVersionForm({ ...newVersionForm, is_gst_registered: val })}
                  >
                    <SelectTrigger className="h-8 w-full bg-white text-xs">
                      <SelectValue placeholder="Select status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Registered">Registered</SelectItem>
                      <SelectItem value="Unregistered">Unregistered</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">Registration Type</Label>
                  <Combobox
                    options={(() => {
                      const opts = activeGstRegTypes.map((r: any) => ({ value: r.name, label: r.name }))
                      const cur = newVersionForm.gst_registration_type
                      // keep a saved value that is not in the master list visible
                      if (cur && !opts.some((o: any) => o.value === cur)) opts.unshift({ value: cur, label: cur })
                      return opts
                    })()}
                    value={newVersionForm.gst_registration_type || ""}
                    onValueChange={(val) => setNewVersionForm({ ...newVersionForm, gst_registration_type: val })}
                    placeholder="Select type"
                    searchPlaceholder="Search..."
                    className="h-8 bg-white text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">Status</Label>
                  <Select
                    value={newVersionForm.gst_status || "Active"}
                    onValueChange={(val) => setNewVersionForm({ ...newVersionForm, gst_status: val })}
                  >
                    <SelectTrigger className="h-8 w-full bg-white text-xs">
                      <SelectValue placeholder="Select status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Active">Active</SelectItem>
                      <SelectItem value="Inactive">Inactive</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">Aadhaar Card Number</Label>
                  <Input
                    data-field-name="Aadhaar Card Number"
                    className="md:text-xs h-8 text-xs font-mono bg-white"
                    placeholder="12-digit Aadhaar"
                    inputMode="numeric"
                    maxLength={12}
                    value={newVersionForm.aadhaar_number || ""}
                    onChange={(e) => setNewVersionForm({ ...newVersionForm, aadhaar_number: e.target.value.replace(/\D/g, "").slice(0, 12) })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">Aadhaar Card</Label>
                  <FileUploadField
                    accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif,.pdf"
                    value={newVersionForm.aadhaar_upload || ""}
                    helperText="Max file size: 20 MB"
                    uploading={false}
                    triggerClassName="h-8 bg-white text-xs"
                    onFilesSelected={async (files) => {
                      if (files[0]) {
                        try {
                          const res = await orderApi.uploadFile(files[0])
                          if (res.success && res.data?.url) {
                            setNewVersionForm((prev: any) => ({ ...prev, aadhaar_upload: res.data.url }))
                            toast({ title: "Success", description: "Aadhaar Card uploaded successfully" })
                          }
                        } catch (err: any) {
                          toast({ title: "Upload Failed", description: err.message || "Failed to upload file", variant: "destructive" })
                        }
                      }
                    }}
                    onRemove={() => setNewVersionForm((prev: any) => ({ ...prev, aadhaar_upload: "" }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">PAN Card</Label>
                  <FileUploadField
                    accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif,.pdf"
                    value={newVersionForm.pan_upload || ""}
                    helperText="Max file size: 20 MB"
                    uploading={false}
                    triggerClassName="h-8 bg-white text-xs"
                    onFilesSelected={async (files) => {
                      if (files[0]) {
                        try {
                          const res = await orderApi.uploadFile(files[0])
                          if (res.success && res.data?.url) {
                            setNewVersionForm((prev: any) => ({ ...prev, pan_upload: res.data.url }))
                            toast({ title: "Success", description: "PAN Card uploaded successfully" })
                          }
                        } catch (err: any) {
                          toast({ title: "Upload Failed", description: err.message || "Failed to upload file", variant: "destructive" })
                        }
                      }
                    }}
                    onRemove={() => setNewVersionForm((prev: any) => ({ ...prev, pan_upload: "" }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">GST Certificate</Label>
                  <FileUploadField
                    accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif,.pdf"
                    value={newVersionForm.gst_certificate_upload || ""}
                    helperText="Max file size: 20 MB"
                    uploading={false}
                    triggerClassName="h-8 bg-white text-xs"
                    onFilesSelected={async (files) => {
                      if (files[0]) {
                        try {
                          const res = await orderApi.uploadFile(files[0])
                          if (res.success && res.data?.url) {
                            setNewVersionForm((prev: any) => ({ ...prev, gst_certificate_upload: res.data.url }))
                            toast({ title: "Success", description: "GST Certificate uploaded successfully" })
                          }
                        } catch (err: any) {
                          toast({ title: "Upload Failed", description: err.message || "Failed to upload file", variant: "destructive" })
                        }
                      }
                    }}
                    onRemove={() => setNewVersionForm((prev: any) => ({ ...prev, gst_certificate_upload: "" }))}
                  />
                </div>
              </>
              )
            })()}

            {activeSection === "msme" && (
              <>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">MSME Registration No</Label>
                  <Input
                    data-field-name="MSME Registration No"
                    className="h-8 text-xs font-mono bg-white"
                    placeholder="UDYAM-XX-00-0000000"
                    value={newVersionForm.msme_registration_no || ""}
                    onChange={(e) => setNewVersionForm({ ...newVersionForm, msme_registration_no: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">MSME Enterprise Type</Label>
                  <Combobox
                    options={activeMsmeRegTypes.map((r: any) => ({ value: r.name, label: r.name }))}
                    value={newVersionForm.msme_registration_type || ""}
                    onValueChange={(val) => setNewVersionForm({ ...newVersionForm, msme_registration_type: val })}
                    placeholder="Select type"
                    searchPlaceholder="Search..."
                    className="h-8 bg-white text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">MSME Activity Type</Label>
                  <Combobox
                    options={activeMsmeActivityTypes.map((r: any) => ({ value: r.name, label: r.name }))}
                    value={newVersionForm.msme_activity_type || ""}
                    onValueChange={(val) => setNewVersionForm({ ...newVersionForm, msme_activity_type: val })}
                    placeholder="Select activity type"
                    searchPlaceholder="Search..."
                    className="h-8 bg-white text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">MSME Status</Label>
                  <Select
                    value={newVersionForm.msme_status || "Active"}
                    onValueChange={(val) => setNewVersionForm({ ...newVersionForm, msme_status: val })}
                  >
                    <SelectTrigger className="h-8 bg-white text-xs">
                      <SelectValue placeholder="Select status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Active">Active</SelectItem>
                      <SelectItem value="Inactive">Inactive</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">MSME Certificate</Label>
                  <FileUploadField
                    accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif,.pdf"
                    value={newVersionForm.msme_certificate_upload || ""}
                    helperText="Max file size: 20 MB"
                    uploading={false}
                    triggerClassName="h-8 bg-white text-xs"
                    onFilesSelected={async (files) => {
                      if (files[0]) {
                        try {
                          const res = await orderApi.uploadFile(files[0])
                          if (res.success && res.data?.url) {
                            setNewVersionForm(prev => ({ ...prev, msme_certificate_upload: res.data.url }))
                            toast({ title: "Success", description: "MSME Certificate uploaded successfully" })
                          }
                        } catch (err: any) {
                          toast({ title: "Upload Failed", description: err.message || "Failed to upload file", variant: "destructive" })
                        }
                      }
                    }}
                    onRemove={() => setNewVersionForm(prev => ({ ...prev, msme_certificate_upload: "" }))}
                  />
                </div>
              </>
            )}

            {activeSection === "fssai" && (
              <>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">FSSAI Licence No</Label>
                  <Input
                    data-field-name="FSSAI No"
                    className="h-8 text-xs font-mono bg-white"
                    placeholder="14-digit FSSAI No"
                    value={newVersionForm.fssai_no || ""}
                    onChange={(e) => setNewVersionForm({ ...newVersionForm, fssai_no: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">FSSAI Licence Type</Label>
                  <Combobox
                    options={[...activeFssaiLicenceTypes]
                      .sort((a: any, b: any) => {
                        const order = ["Registration", "State Licence", "National Licence"]
                        const aIdx = order.indexOf(a.name)
                        const bIdx = order.indexOf(b.name)
                        return (aIdx === -1 ? 999 : aIdx) - (bIdx === -1 ? 999 : bIdx)
                      })
                      .map((r: any) => ({ value: r.name, label: r.name }))}
                    value={newVersionForm.fssai_licence_type || ""}
                    onValueChange={(val) => setNewVersionForm({ ...newVersionForm, fssai_licence_type: val })}
                    placeholder="Select licence type"
                    searchPlaceholder="Search..."
                    className="h-8 bg-white text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">Valid Upto Date</Label>
                  <Input
                    data-field-name="FSSAI Valid Upto"
                    type="date"
                    className={`h-8 text-xs bg-white ${!newVersionForm.fssai_valid_upto ? 'text-slate-500' : ''}`}
                    value={newVersionForm.fssai_valid_upto || ""}
                    onChange={(e) => setNewVersionForm({ ...newVersionForm, fssai_valid_upto: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">FSSAI Certificate</Label>
                  <FileUploadField
                    accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif,.pdf"
                    value={newVersionForm.fssai_certificate_upload || ""}
                    helperText="Max file size: 20 MB"
                    uploading={false}
                    triggerClassName="h-8 bg-white text-xs"
                    onFilesSelected={async (files) => {
                      if (files[0]) {
                        try {
                          const res = await orderApi.uploadFile(files[0])
                          if (res.success && res.data?.url) {
                            setNewVersionForm(prev => ({ ...prev, fssai_certificate_upload: res.data.url }))
                            toast({ title: "Success", description: "FSSAI Certificate uploaded successfully" })
                          }
                        } catch (err: any) {
                          toast({ title: "Upload Failed", description: err.message || "Failed to upload file", variant: "destructive" })
                        }
                      }
                    }}
                    onRemove={() => setNewVersionForm(prev => ({ ...prev, fssai_certificate_upload: "" }))}
                  />
                </div>
              </>
            )}

            {activeSection === "godown" && (
              <>
                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-[11px] font-semibold text-slate-700">Belongs to Which Godown *</Label>
                  <MultiCombobox
                    options={sortDepotsBanariFirst(godownDepots).map((d: any) => ({ value: d.id.toString(), label: d.depot_name }))}
                    values={((newVersionForm.godown_ids !== undefined ? newVersionForm.godown_ids : customerForm?.godown_ids) || []).map((id: any) => String(id))}
                    onValuesChange={(vals) => {
                      const nextIds = vals.map((v) => parseInt(v, 10))
                      const selectedNames = sortDepotsBanariFirst(godownDepots)
                        .filter((dep: any) => nextIds.includes(dep.id))
                        .map((dep: any) => dep.depot_name)
                        .join(", ")
                      setNewVersionForm({
                        ...newVersionForm,
                        godown_ids: nextIds,
                        newValue: selectedNames || "None",
                      })
                    }}
                    placeholder="Select godown(s)"
                    searchPlaceholder="Search godown..."
                    className="h-8 text-xs bg-white"
                  />
                </div>

              </>
            )}

            {activeSection === "bank" && (
              <div className="space-y-3 sm:col-span-3 border-t border-emerald-200 pt-3">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-bold text-slate-800">Bank Accounts Details</Label>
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
                          onClick={() => {
                            const next = (newVersionForm.bank_accounts || []).filter((_: any, i: number) => i !== idx)
                            setNewVersionForm({ ...newVersionForm, bank_accounts: next })
                          }}
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="space-y-1">
                        <Label className="text-[11px] font-semibold text-slate-600">Bank Name</Label>
                        <Combobox
                          options={activeBankNames.map((b: any) => ({ value: String(b.id), label: formatBankLabel(b), keywords: bankSearchKeywords(b) }))}
                          value={bank.bank_name_id ? String(bank.bank_name_id) : ""}
                          onValueChange={(val) => {
                            const next = (newVersionForm.bank_accounts || []).map((b: any, i: number) =>
                              i === idx ? { ...b, bank_name_id: val ? parseInt(val, 10) : null } : b
                            )
                            setNewVersionForm({ ...newVersionForm, bank_accounts: next })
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
                            setNewVersionForm({ ...newVersionForm, bank_accounts: next })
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
                            setNewVersionForm({ ...newVersionForm, bank_accounts: next })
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
                            setNewVersionForm({ ...newVersionForm, bank_accounts: next })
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
                            setNewVersionForm({ ...newVersionForm, bank_accounts: next })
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

            {activeSection === "ledger" && (() => {
              const rawVal = newVersionForm.ledger_group_id || newVersionForm.newValue || ""
              const matched = ledgerGroupOptions.find((g: any) => String(g.id) === String(rawVal) || String(g.group_name || "").toLowerCase() === String(rawVal).toLowerCase())
              const selectedVal = matched ? String(matched.id) : String(rawVal)

              return (
                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-[11px] font-semibold text-slate-700">Ledger Group</Label>
                  <Combobox clearable
                    options={ledgerGroupOptions.map((g: any) => ({ value: String(g.id), label: g.group_name }))}
                    value={selectedVal}
                    onValueChange={(val) => {
                      const sel = ledgerGroupOptions.find((g: any) => String(g.id) === val)
                      setNewVersionForm({ ...newVersionForm, ledger_group_id: val, newValue: sel?.group_name || val })
                    }}
                    placeholder="Select ledger group"
                    searchPlaceholder="Search ledger group..."
                    className="h-8 bg-white text-xs"
                  />
                </div>
              )
            })()}


          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-emerald-200">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-xs bg-white"
              onClick={() => { setIsAdding(false); setEditingVersion(null) }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-7 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1"
              disabled={isSaving || isLocked}
              onClick={handleSaveNewVersion}
            >
              {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Save Applicable Version
            </Button>
          </div>
        </div>
      )}

      {/* History Table */}
      {isLoading ? (
        <div className="flex items-center justify-center min-h-[280px] text-xs text-slate-400 gap-2 bg-white rounded-lg border border-slate-200">
          <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
          <span>Loading {activeSection.toUpperCase()} versions...</span>
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 p-8 text-center text-xs text-slate-400 bg-white min-h-[280px] flex items-center justify-center">
          <div>
            No effective-dated {activeSection.toUpperCase()} versions recorded yet. Click{" "}
            <strong className="text-emerald-700">Add Effective Date Version</strong> above to create one.
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-slate-200 overflow-x-auto shadow-2xs bg-white min-h-[280px]">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-slate-100/90 text-slate-800 font-semibold border-b border-slate-300 text-xs text-center">
                <th className="py-2.5 px-2 bg-amber-50/80 text-slate-900 border-r border-slate-300 whitespace-nowrap font-bold">
                  Applicable From<br />(W.E.F)
                </th>

                {activeSection === "basic" && (
                  <>
                    <th className="py-2.5 px-3 border-r border-slate-300">Customer Name</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">Email</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">Contact Person</th>
                    <th className="py-2.5 px-3 border-r border-slate-300 font-mono">Contact Number</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">Status</th>
                  </>
                )}

                {activeSection === "mailing" && (
                  <>
                    <th className="py-2.5 px-3 border-r border-slate-300 min-w-[20rem]">Address Line 1</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">State</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">District</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">Sub-District</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">Thana</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">Post</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">City</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">Country</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">Pincode</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">Status</th>
                  </>
                )}

                {activeSection === "gst" && (
                  <>
                    <th className="py-2.5 px-3 border-r border-slate-300">Registration Type</th>
                    <th className="py-2.5 px-3 border-r border-slate-300 font-mono">GSTIN/UIN</th>
                    <th className="py-2.5 px-3 border-r border-slate-300 font-mono">PAN No</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">GST Registration Status</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">Status</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">Place of Supply</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">Aadhaar No</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">Aadhaar Card</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">PAN Card</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">GST Certificate</th>
                  </>
                )}

                {activeSection === "msme" && (
                  <>
                    <th className="py-2.5 px-3 border-r border-slate-300">MSME Reg No</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">MSME Enterprise Type</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">MSME Activity Type</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">MSME Status</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">MSME Certificate</th>
                  </>
                )}

                {activeSection === "fssai" && (
                  <>
                    <th className="py-2.5 px-3 border-r border-slate-300">FSSAI Licence No</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">Licence Type</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">Valid Upto</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">FSSAI Certificate</th>
                  </>
                )}

                {activeSection === "godown" && (
                  <>
                    <th className="py-2.5 px-3 border-r border-slate-300">Belongs to Which Godown</th>
                  </>
                )}

                {activeSection === "bank" && (
                  <>
                    <th className="py-2.5 px-3 border-r border-slate-300">Bank Name</th>
                    <th className="py-2.5 px-3 border-r border-slate-300">Account Holder Name</th>
                    <th className="py-2.5 px-3 border-r border-slate-300 font-mono">Account Number</th>
                    <th className="py-2.5 px-3 border-r border-slate-300 font-mono">IFSC Code</th>
                  </>
                )}

                {activeSection === "ledger" && (
                  <>
                    <th className="py-2.5 px-3 border-r border-slate-300 text-left w-full">Ledger Group</th>
                  </>
                )}



                <th className="py-2.5 px-3 text-right whitespace-nowrap border-r border-slate-300">Updated By</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap border-r border-slate-300">Approved By</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap min-w-[90px]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {items.map((row: any, idx: number) => {
                const rowId = row.id || idx
                const wefStr = row.wefDate || row.wef_date || row.createdAt
                const todayStr = getTodayStr()
                const itemDateStr = new Date(wefStr).toISOString().split("T")[0]
                const isFuture = itemDateStr > todayStr
                const isActive = row.id ? row.id === activeRecordId : idx === 0

                const formattedWef = wefStr
                  ? new Date(wefStr)
                    .toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
                    .replace(/ /g, "-")
                  : "—"

                const renderFileLink = (url: string | null) => <FileLink url={url} />

                const handleDeleteRow = async () => {
                  if (!confirm("Are you sure you want to delete this history version?")) return
                  try {
                    const idsToDelete = (row.allIds && row.allIds.length > 0)
                      ? row.allIds
                      : (row.id && !String(row.id).startsWith("baseline") ? [row.id] : [])

                    if (idsToDelete.length === 0) {
                      toast({ title: "Removed", description: "Version removed." })
                      await queryClient.invalidateQueries({ queryKey: ["customer-sectional-history"] })
                      await queryClient.invalidateQueries({ queryKey: ["master-edit-history"] })
                      return
                    }

                    const delRes = await submitHistoryVersionDelete({
                      masterType: "customers",
                      recordId: customerId,
                      ids: idsToDelete,
                      section: activeSection,
                      applicableFrom: itemDateStr,
                    })

                    if (!delRes?.pending) {
                      toast({
                        title: "Success",
                        description: "History version deleted successfully.",
                      })

                      if (!customerId) {
                        const mergedCust = computeMergedDraftMasterData("customers", customerForm || {})
                        if (onCustomerUpdated) {
                          onCustomerUpdated(mergedCust)
                        } else if (typeof (window as any).setCustomerFormGlobal === "function") {
                          (window as any).setCustomerFormGlobal(mergedCust)
                        }
                      } else {
                        const updatedCust = await customerApi.getById(customerId)
                        if (updatedCust?.success && updatedCust.data) {
                          if (typeof (window as any).setCustomerFormGlobal === 'function') {
                            (window as any).setCustomerFormGlobal(updatedCust.data)
                          }
                        }
                      }
                    }

                    if (customerId) {
                      await invalidateMasterHistoryAndLocks(queryClient, "customers", customerId, [
                        ["customer-sectional-history"],
                        ["master-customers"],
                      ])

                      await refetch()
                    }
                  } catch (err: any) {
                    await invalidateMasterHistoryAndLocks(queryClient, "customers", customerId)
                    toast({
                      title: "Error",
                      description: err?.message || "Failed to delete history record",
                      variant: "destructive",
                    })
                  }
                }

                const handleEditRow = () => {
                  let formState: Record<string, any> = { ...row, wefDate: itemDateStr }
                  if (activeSection === "bank") {
                    formState.bank_accounts = parseBankAccountsFromRow(row)
                  }
                  if (activeSection === "mailing") {
                    formState.state_id = row.stateId || row.state_id || null
                    formState.state = row.stateName || row.state_name || row.state || ""
                    formState.sub_district = row.subDistrict || row.sub_district || ""
                    formState.status = row.status || "Active"
                  }
                  if (activeSection === "ledger") {
                    const rawVal = row.newValue || row.ledger_group_id || ""
                    const matched = ledgerGroupOptions.find((g: any) => String(g.id) === String(rawVal) || String(g.group_name || "").toLowerCase() === String(rawVal).toLowerCase())
                    if (matched) {
                      formState.ledger_group_id = String(matched.id)
                      formState.newValue = matched.group_name
                    }
                  }
                  setNewVersionForm(formState)
                  setEditingVersion({ ids: row.allIds || [], wefDate: itemDateStr })
                  setIsAdding(true)
                  toast({
                    title: "Editing Version",
                    description: `Loaded version from ${formattedWef} into creation form. Make changes and click 'Save Effective Version'.`,
                  })
                }

                return (
                  <tr key={rowId} className={`hover:bg-amber-50/30 transition-colors text-xs text-slate-800 ${isActive ? "bg-emerald-50/20" : ""}`}>
                    <td className="py-2 px-3 font-bold text-slate-900 bg-amber-50/50 border-r border-slate-300 whitespace-nowrap text-center">
                      <div className="flex flex-row items-center justify-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                        <span>{formattedWef}</span>
                      </div>
                    </td>

                    {activeSection === "basic" && (() => {
                      let custName = row.customer_name || row.customerName || ""
                      let emailVal = row.email || ""
                      let contactPersonVal = row.contact_person || row.contactPerson || ""
                      let contactNumVal = row.contact || ""
                      let statusVal = row.status || "Active"

                      if (row.newValue && typeof row.newValue === 'string' && row.newValue.includes('Name:')) {
                        const parts = row.newValue.split(' | ')
                        parts.forEach((p: string) => {
                          if (p.startsWith('Name: ')) custName = p.replace('Name: ', '')
                          else if (p.startsWith('Email: ')) emailVal = p.replace('Email: ', '')
                          else if (p.startsWith('Contact Person: ')) contactPersonVal = p.replace('Contact Person: ', '')
                          else if (p.startsWith('Contact: ')) contactNumVal = p.replace('Contact: ', '')
                          else if (p.startsWith('Status: ')) statusVal = p.replace('Status: ', '')
                        })
                      } else if (!custName && row.newValue && typeof row.newValue === 'string' && row.newValue !== 'Updated Customer Details') {
                        custName = row.newValue
                      }

                      return (
                        <>
                          <td className="py-2 px-3 border-r border-slate-200 font-semibold text-slate-900">
                            {custName || customerName || "—"}
                          </td>
                          <td className="py-2 px-3 border-r border-slate-200 text-slate-600 font-mono">
                            {emailVal || "—"}
                          </td>
                          <td className="py-2 px-3 border-r border-slate-200 text-slate-700">
                            {contactPersonVal || "—"}
                          </td>
                          <td className="py-2 px-3 border-r border-slate-200 font-mono font-medium text-emerald-800">
                            {contactNumVal || "—"}
                          </td>
                          <td className="py-2 px-3 border-r border-slate-200">
                            <Badge
                              variant="outline"
                              className={`text-[10px] px-2 py-0.5 font-bold ${statusVal === "Inactive"
                                ? "bg-red-50 text-red-700 border-red-200"
                                : "bg-emerald-50 text-emerald-700 border-emerald-200"
                                }`}
                            >
                              {statusVal}
                            </Badge>
                          </td>
                        </>
                      )
                    })()}

                    {activeSection === "mailing" && (() => {
                      const stateVal = row.stateName || row.state_name || row.state || activeStates.find((s: any) => String(s.id) === String(row.stateId || row.state_id))?.state_name || "—"
                      return (
                        <>
                          <td className="py-2 px-3 border-r border-slate-200 font-medium text-slate-900 min-w-[20rem]">
                            {row.addressLine1 || row.address_line_1 || "—"}
                          </td>
                          <td className="py-2 px-3 border-r border-slate-200 text-slate-700 font-medium">
                            {stateVal}
                          </td>
                          {[row.district, row.subDistrict || row.sub_district, row.thana, row.post, row.city].map((v, i) => (
                            <td key={i} className="py-2 px-3 border-r border-slate-200 text-slate-700">{v || "—"}</td>
                          ))}
                          <td className="py-2 px-3 border-r border-slate-200 text-slate-600">India</td>
                          <td className="py-2 px-3 border-r border-slate-200 text-slate-600 font-mono">
                            {row.pincode || "—"}
                          </td>
                          <td className="py-2 px-3 border-r border-slate-200">
                            <Badge variant="outline" className={`text-[10px] px-2 py-0.5 font-bold ${
                              (row.status || "Active") === "Inactive" ? "bg-red-50 text-red-700 border-red-200" : "bg-emerald-50 text-emerald-700 border-emerald-200"
                            }`}>
                              {row.status || "Active"}
                            </Badge>
                          </td>
                        </>
                      )
                    })()}

                    {activeSection === "gst" && (
                      <>
                        <td className="py-2 px-3 border-r border-slate-200 text-slate-700">
                          {row.gstRegistrationType || "—"}
                        </td>
                        <td className="py-2 px-3 border-r border-slate-200 font-mono font-semibold text-slate-900">
                          {row.gstin || "—"}
                        </td>
                        <td className="py-2 px-3 border-r border-slate-200 font-mono text-slate-600">
                          {row.pan || (row.gstin && row.gstin.length === 15 ? row.gstin.slice(2, 12) : "—")}
                        </td>
                        <td className="py-2 px-3 border-r border-slate-200">
                          <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200 text-[10px]">
                            {row.isGstRegistered || "Registered"}
                          </Badge>
                        </td>
                        <td className="py-2 px-3 border-r border-slate-200">
                          <Badge variant="outline" className={`text-[10px] px-2 py-0.5 font-bold ${
                            (row.gstStatus || row.gst_status || "Active") === "Inactive" ? "bg-red-50 text-red-700 border-red-200" : "bg-emerald-50 text-emerald-700 border-emerald-200"
                          }`}>
                            {row.gstStatus || row.gst_status || "Active"}
                          </Badge>
                        </td>
                        <td className="py-2 px-3 border-r border-slate-200 text-slate-600">
                          {row.gstin ? row.gstin.slice(0, 2) : "—"}
                        </td>
                        <td className="py-2 px-3 border-r border-slate-200 font-mono text-slate-600">
                          {row.aadhaarNumber || row.aadhaar_number || "—"}
                        </td>
                        <td className="py-2 px-3 border-r border-slate-200 text-center">
                          {<FileLink url={row.aadhaarUpload || row.aadhaar_upload} />}
                        </td>
                        <td className="py-2 px-3 border-r border-slate-200 text-center">
                          {<FileLink url={row.panUpload || row.pan_upload} />}
                        </td>
                        <td className="py-2 px-3 border-r border-slate-200 text-center">
                          {<FileLink url={row.gstCertificateUpload || row.gst_certificate_upload} />}
                        </td>
                      </>
                    )}

                    {activeSection === "msme" && (
                      <>
                        <td className="py-2 px-3 border-r border-slate-200 font-mono font-semibold text-slate-900">
                          {row.msmeRegistrationNo || "—"}
                        </td>
                        <td className="py-2 px-3 border-r border-slate-200 text-slate-700">
                          {row.msmeRegistrationType || "—"}
                        </td>
                        <td className="py-2 px-3 border-r border-slate-200 text-slate-700">
                          {row.msmeActivityType || row.msme_activity_type || customerForm?.msme_activity_type || "—"}
                        </td>
                        <td className="py-2 px-3 border-r border-slate-200">
                          <Badge variant="outline" className={`text-[10px] px-2 py-0.5 font-bold ${
                            (row.msmeStatus || row.msme_status || "Active") === "Inactive" ? "bg-red-50 text-red-700 border-red-200" : "bg-emerald-50 text-emerald-700 border-emerald-200"
                          }`}>
                            {row.msmeStatus || row.msme_status || "Active"}
                          </Badge>
                        </td>
                        <td className="py-2 px-3 border-r border-slate-200">
                          {<FileLink url={row.msmeCertificateUpload || row.msme_certificate_upload} />}
                        </td>
                      </>
                    )}

                    {activeSection === "fssai" && (
                      <>
                        <td className="py-2 px-3 border-r border-slate-200 font-mono font-semibold text-slate-900">
                          {row.fssaiNo || "—"}
                        </td>
                        <td className="py-2 px-3 border-r border-slate-200 text-slate-700">
                          {row.fssaiLicenceType || row.fssai_licence_type || customerForm?.fssai_licence_type || "—"}
                        </td>
                        <td className="py-2 px-3 border-r border-slate-200 text-slate-600 font-mono">
                          {row.fssaiValidUpto ? new Date(row.fssaiValidUpto).toLocaleDateString("en-IN") : "—"}
                        </td>
                        <td className="py-2 px-3 border-r border-slate-200">
                          {<FileLink url={row.fssaiCertificateUpload || row.fssai_certificate_upload} />}
                        </td>
                      </>
                    )}

                    {activeSection === "godown" && (
                      <>
                        <td className="py-2 px-3 border-r border-slate-200 font-medium text-emerald-800 bg-emerald-50/40">
                          {row.newValue || "—"}
                        </td>
                      </>
                    )}

                    {activeSection === "bank" && (() => {
                      let bankAccounts: any[] = []
                      if (Array.isArray(row.bank_accounts) && row.bank_accounts.length > 0) {
                        bankAccounts = row.bank_accounts
                      } else if (Array.isArray(row.bankAccounts) && row.bankAccounts.length > 0) {
                        bankAccounts = row.bankAccounts
                      } else if (row.newValue && typeof row.newValue === 'string') {
                        const itemsStr = row.newValue.split(/;|\n/)
                        bankAccounts = itemsStr.map((itemStr: string) => {
                          const trimStr = itemStr.trim()
                          if (!trimStr) return null
                          // If it's just a summary string like "1 bank account(s)" or "None"
                          if (trimStr.includes('bank account(s)') || trimStr === 'None' || trimStr === 'Updated Bank Accounts') {
                            return null
                          }
                          const ifscMatch = trimStr.match(/\(([^)]+)\)/)
                          const ifsc = ifscMatch ? ifscMatch[1].trim() : ""
                          const rest = trimStr.replace(/\([^)]+\)/, "").trim()
                          const parts = rest.split('-').map(s => s.trim())
                          if (parts.length >= 3) {
                            return { account_holder_name: parts[0], bank_name: parts[1], account_number: parts[2], ifsc_code: ifsc }
                          } else if (parts.length === 2) {
                            return { bank_name: parts[0], account_number: parts[1], ifsc_code: ifsc }
                          }
                          return { account_number: rest, ifsc_code: ifsc }
                        }).filter(Boolean)
                      }

                      // Fallback if parsed bank accounts list is empty: pull from customerForm or show dash
                      if (bankAccounts.length === 0) {
                        if (Array.isArray(customerForm?.bank_accounts) && customerForm.bank_accounts.length > 0) {
                          bankAccounts = customerForm.bank_accounts
                        } else {
                          bankAccounts = [{ bank_name: "—", account_holder_name: "—", account_number: "—", ifsc_code: "—" }]
                        }
                      }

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
                                <span>{b.bank_name || b.bankName || (b.bank_name_id ? (activeBankNames.find((x: any) => String(x.id) === String(b.bank_name_id))?.name || `Bank #${b.bank_name_id}`) : "—")}</span>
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
                    })()}

                    {activeSection === "ledger" && (
                      <>
                        <td className="py-2 px-3 border-r border-slate-200 font-medium text-teal-800 bg-teal-50/40">
                          {(() => {
                            const raw = String(row.newValue ?? "").trim()
                            if (!raw) return "—"
                            const current = ledgerGroupOptions.find((g: any) => String(g.id) === raw)
                              || ledgerGroupOptions.find((g: any) => String(g.group_name || "").trim().toLowerCase() === raw.toLowerCase())
                            if (!current) return raw
                            // Walk up the parent chain (guard against cycles), root first.
                            const chain: any[] = [current]
                            const seen = new Set<string>([String(current.id)])
                            let parentId = current.parent_id
                            while (parentId && !seen.has(String(parentId))) {
                              const parent = ledgerGroupOptions.find((g: any) => String(g.id) === String(parentId))
                              if (!parent) break
                              chain.unshift(parent)
                              seen.add(String(parent.id))
                              parentId = parent.parent_id
                            }
                            return (
                              <div className="flex flex-wrap items-center gap-1">
                                {chain.map((g: any, i: number) => (
                                  <span key={g.id} className="inline-flex items-center gap-1">
                                    {i > 0 && <ChevronRight className="h-3 w-3 shrink-0 text-slate-400" />}
                                    <span
                                      className={
                                        i === chain.length - 1
                                          ? "rounded-md border border-teal-300 bg-teal-100 px-2 py-0.5 text-[11px] font-bold text-teal-900"
                                          : "rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600"
                                      }
                                    >
                                      <GroupNameLabel name={g.group_name} />
                                    </span>
                                  </span>
                                ))}
                              </div>
                            )
                          })()}
                        </td>
                      </>
                    )}



                    <td className="py-2 px-3 text-right text-slate-500 whitespace-nowrap border-r border-slate-200">
                      <div className="flex flex-col items-end gap-0.5 text-[11px]">
                        <div className="flex items-center justify-end gap-1 text-[11px]">
                        <User className="h-3 w-3 text-slate-400" />
                        <span>{row.changedByName || "—"}</span>
                      </div>
                        <span className="text-[9px] text-slate-400 mr-1">
                          {row.createdAt ? new Date(row.createdAt).toLocaleString("en-IN", {
                            day: 'numeric', month: 'short', year: 'numeric',
                            hour: '2-digit', minute: '2-digit'
                          }).replace(',', '') : "—"}
                        </span>
                      </div>
                    </td>

                    <td className="py-2 px-3 text-right text-slate-500 whitespace-nowrap border-r border-slate-200">
                      {row.approvedByName ? (
                        <div className="flex flex-col items-end gap-0.5 text-[11px]">
                          <div className="flex items-center justify-end gap-1 text-[11px]">
                            <User className="h-3 w-3 text-slate-400" />
                            <span>{row.approvedByName}</span>
                          </div>
                          {row.approvedAt && (
                            <span className="text-[9px] text-slate-400 mr-1">
                              {new Date(row.approvedAt).toLocaleString("en-IN", {
                                day: 'numeric', month: 'short', year: 'numeric',
                                hour: '2-digit', minute: '2-digit'
                              }).replace(',', '')}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

                    <td className="py-2 px-3 text-center whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={isLocked}
                          className="h-7 w-7 text-slate-600 hover:text-blue-600 hover:bg-blue-50"
                          onClick={handleEditRow}
                          title="Edit this version"
                        >
                          <Edit className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={isLocked}
                          className="h-7 w-7 text-slate-600 hover:text-rose-600 hover:bg-rose-50"
                          onClick={handleDeleteRow}
                          title="Delete this version"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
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
