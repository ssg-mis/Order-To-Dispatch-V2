"use client"

import React, { useEffect, useMemo, useRef, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Combobox } from "@/components/ui/combobox"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Loader2 } from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import { extractErrorMessage } from "@/lib/error-message"
import { districtApi, lookupApi, stateApi, subDistrictApi, type LookupType } from "@/lib/api-service"
import { formatBankLabel } from "@/lib/dropdown-masters"

const COUNTRIES = ["India", "Nepal", "Bangladesh", "Bhutan", "Sri Lanka", "United Arab Emirates", "United States", "United Kingdom", "Singapore", "Other"]

const EMPTY_ITEMS: any[] = []

const DRIVER_VALID_UPTO_OPTIONS = [
  { value: "trans_valid_upto", label: "Trans Valid Upto" },
  { value: "lmv_valid_upto", label: "LMV Valid Upto" },
]

export const LOOKUP_META: Record<LookupType, { label: string; withdrawMaster: string }> = {
  state: { label: "State", withdrawMaster: "states" },
  district: { label: "District", withdrawMaster: "districts" },
  sub_district: { label: "Sub-District", withdrawMaster: "sub-districts" },
  city: { label: "City", withdrawMaster: "lookups" },
  post: { label: "Post", withdrawMaster: "lookups" },
  thana: { label: "Thana", withdrawMaster: "lookups" },
  is_gst_registered: { label: "GST Registration Status", withdrawMaster: "lookups" },
  gst_registration_type: { label: "GST Registration Type", withdrawMaster: "lookups" },
  gst_rate: { label: "GST Rate", withdrawMaster: "lookups" },
  hsn_code: { label: "HSN Code", withdrawMaster: "lookups" },
  sac_code: { label: "SAC Code", withdrawMaster: "lookups" },
  uqc: { label: "UQC", withdrawMaster: "lookups" },
  type_of_supply: { label: "Type of Supply", withdrawMaster: "lookups" },
  msme_registration_type: { label: "MSME Enterprise Type", withdrawMaster: "lookups" },
  msme_activity_type: { label: "MSME Activity Type", withdrawMaster: "lookups" },
  fssai_licence_type: { label: "FSSAI Licence Type", withdrawMaster: "lookups" },
  bank_name: { label: "Bank Name", withdrawMaster: "lookups" },
  insurance_company: { label: "Insurance Company", withdrawMaster: "lookups" },
  transaction_type: { label: "Transaction Type", withdrawMaster: "lookups" },
  stock_category: { label: "Stock Category", withdrawMaster: "lookups" },
  oil_type: { label: "Oil Type", withdrawMaster: "lookups" },
  vehicle_type: { label: "Vehicle Type", withdrawMaster: "lookups" },
  fuel_type: { label: "Fuel Type", withdrawMaster: "lookups" },
  rto_code: { label: "RTO Master", withdrawMaster: "lookups" },
  gps_company: { label: "GPS Company", withdrawMaster: "lookups" },
  gps_type: { label: "GPS Type", withdrawMaster: "lookups" },
  gps_installed_by: { label: "GPS Installed By", withdrawMaster: "lookups" },
}

export interface ReferenceDataQuickDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  category: LookupType
  editingItem?: any | null
  defaults?: Record<string, any>
  onSaved?: (item: any, mode: "add" | "edit") => void
}

export function ReferenceDataQuickDialog({
  open,
  onOpenChange,
  category,
  editingItem,
  defaults,
  onSaved,
}: ReferenceDataQuickDialogProps) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const meta = LOOKUP_META[category] || { label: category, withdrawMaster: "lookups" }
  const isEdit = Boolean(editingItem?.id)

  const [formData, setFormData] = useState<Record<string, any>>({ status: "Active" })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState(false)
  const initializedForKeyRef = useRef<string>("")

  const needsStates = category === "district" || category === "sub_district"
  const needsDistricts = category === "sub_district"

  const { data: statesList = EMPTY_ITEMS } = useQuery<any[]>({
    queryKey: ["ref-quick-states"],
    enabled: open && needsStates,
    staleTime: 60 * 1000,
    queryFn: async () => {
      const res = await stateApi.getAll({ all: "true" })
      return res?.success ? (res.data?.states || res.data || []).filter((s: any) => s.status === "Active") : []
    },
  })

  const { data: districtsList = EMPTY_ITEMS } = useQuery<any[]>({
    queryKey: ["ref-quick-districts"],
    enabled: open && needsDistricts,
    staleTime: 60 * 1000,
    queryFn: async () => {
      const res = await districtApi.getAll({ all: "true" })
      return res?.success ? (res.data?.districts || res.data || []).filter((d: any) => d.status === "Active") : []
    },
  })

  const districtMapById = useMemo(
    () => Object.fromEntries(districtsList.map((d: any) => [String(d.id), d])),
    [districtsList]
  )

  const defaultsKey = useMemo(() => JSON.stringify(defaults || {}), [defaults])

  useEffect(() => {
    if (!open) {
      initializedForKeyRef.current = ""
      return
    }
    const initKey = `${category}:${editingItem?.id ?? "new"}:${defaultsKey}`
    if (initializedForKeyRef.current === initKey) return
    initializedForKeyRef.current = initKey

    setErrors({})
    if (editingItem) {
      const src = editingItem
      const resolvedStateId =
        src.state_id ||
        (category === "sub_district" && src.district_id ? districtMapById[String(src.district_id)]?.state_id : "") ||
        ""
      setFormData({
        id: src.id,
        name: src.name || src.state_name || src.district_name || src.sub_district_name || src.rto_name || "",
        description: src.description || (["hsn_code", "sac_code"].includes(category) ? src.name || "" : ""),
        code: src.code || src.gst_state_code || src.state_code || src.hsn_code || src.sac_code || "",
        short_name: src.short_name || "",
        country: src.country || "India",
        state_code: src.gst_state_code || src.state_code || "",
        state_id: resolvedStateId ? String(resolvedStateId) : "",
        district_id: src.district_id ? String(src.district_id) : "",
        rate: src.rate !== undefined && src.rate !== null ? String(src.rate) : "",
        pucc_applicable:
          src.pucc_applicable === false || src.pucc_applicable === "false" || src.pucc_applicable === "Not Applicable"
            ? "Not Applicable"
            : "Applicable",
        driver_valid_upto_field:
          src.driver_valid_upto_field || src.driverValidUptoField || "trans_valid_upto",
        rto_name: src.rto_name || src.name || "",
        status: src.status || "Active",
      })
    } else {
      setFormData({
        status: "Active",
        ...(category === "bank_name" ? { country: "India" } : {}),
        ...(category === "fuel_type" ? { pucc_applicable: "Applicable" } : {}),
        ...(category === "vehicle_type" ? { driver_valid_upto_field: "trans_valid_upto" } : {}),
        ...(defaults || {}),
      })
    }
  }, [open, editingItem, category, defaults, defaultsKey, districtMapById])

  // Back-fill state_id once districts finish loading when editing a sub_district whose row omitted state_id
  useEffect(() => {
    if (!open || category !== "sub_district" || !editingItem?.district_id) return
    const resolvedStateId = districtMapById[String(editingItem.district_id)]?.state_id
    if (!resolvedStateId) return
    setFormData((prev) => (prev.state_id ? prev : { ...prev, state_id: String(resolvedStateId) }))
  }, [open, category, editingItem, districtMapById])

  const filteredDistricts = useMemo(() => {
    if (!formData.state_id) return districtsList
    return districtsList.filter((d: any) => String(d.state_id) === String(formData.state_id))
  }, [districtsList, formData.state_id])

  const setField = (key: string, val: any) => {
    setFormData((prev) => ({ ...prev, [key]: val }))
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: "" }))
  }

  const validate = () => {
    const e: Record<string, string> = {}
    if (category === "state") {
      if (!formData.name?.trim()) e.name = "State Name is required"
      if (!formData.state_code?.trim() || !/^[0-9]{2}$/.test(String(formData.state_code).trim())) {
        e.state_code = "GST State Code must be 2 digits (e.g. 22)"
      }
      if (!formData.short_name?.trim()) e.short_name = "Short Name is required (e.g. CG)"
    } else if (category === "district") {
      if (!formData.name?.trim()) e.name = "District Name is required"
      if (!formData.state_id) e.state_id = "State is required"
    } else if (category === "sub_district") {
      if (!formData.name?.trim()) e.name = "Sub-District Name is required"
      if (!formData.state_id) e.state_id = "State is required"
      if (!formData.district_id) e.district_id = "District is required"
    } else if (category === "bank_name") {
      if (!formData.name?.trim()) e.name = "Bank Name is required"
      if (!formData.short_name?.trim()) e.short_name = "Short Name is required"
      if (!formData.country?.trim()) e.country = "Country is required"
    } else if (category === "insurance_company") {
      if (!formData.name?.trim()) e.name = "Insurance Company Name is required"
      if (!formData.short_name?.trim()) e.short_name = "Short Name is required"
    } else if (category === "hsn_code") {
      if (!/^[0-9]{8}$/.test(String(formData.code || "").trim())) e.code = "HSN Code must be 8 digits"
      if (!formData.description?.trim()) e.description = "Description is required"
    } else if (category === "sac_code") {
      if (!/^[0-9]{6}$/.test(String(formData.code || "").trim())) e.code = "SAC Code must be 6 digits"
      if (!formData.description?.trim()) e.description = "Description is required"
    } else if (category === "gst_rate") {
      const r = Number(formData.rate)
      if (formData.rate === "" || formData.rate == null || !Number.isFinite(r) || r < 0 || r > 100) {
        e.rate = "Enter a valid GST rate between 0 and 100"
      }
    } else if (category === "uqc") {
      if (!formData.code?.trim()) e.code = "UQC Code is required"
      if (!formData.name?.trim()) e.name = "Unit Name is required"
    } else if (category === "rto_code") {
      if (!formData.code?.trim()) e.code = "RTO Code is required"
      if (!formData.rto_name?.trim()) e.rto_name = "RTO Name is required"
    } else if (!formData.name?.trim()) {
      e.name = `${meta.label} is required`
    }
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validate()) return

    setSubmitting(true)
    try {
      const payload: Record<string, any> = { status: formData.status || "Active" }
      if (category === "state") {
        payload.state_name = formData.name.trim()
        payload.state_code = formData.state_code.trim()
        payload.gst_state_code = formData.state_code.trim()
        payload.short_name = (formData.short_name || "").trim().toUpperCase()
      } else if (category === "district") {
        payload.district_name = formData.name.trim()
        payload.state_id = parseInt(formData.state_id, 10)
      } else if (category === "sub_district") {
        payload.sub_district_name = formData.name.trim()
        payload.district_id = parseInt(formData.district_id, 10)
      } else if (category === "bank_name") {
        payload.name = formData.name.trim()
        payload.short_name = (formData.short_name || "").trim().toUpperCase()
        payload.country = (formData.country || "").trim()
      } else if (category === "insurance_company") {
        payload.name = formData.name.trim()
        payload.short_name = (formData.short_name || "").trim().toUpperCase()
      } else if (category === "hsn_code" || category === "sac_code") {
        payload.code = formData.code.trim()
        payload.name = formData.description.trim()
      } else if (category === "gst_rate") {
        payload.rate = Number(formData.rate)
        payload.name = formData.name?.trim() || `GST ${Number(formData.rate)}%`
      } else if (category === "uqc") {
        payload.code = formData.code.trim().toUpperCase()
        payload.name = formData.name.trim()
      } else if (category === "rto_code") {
        payload.code = formData.code.trim().toUpperCase()
        payload.name = formData.rto_name.trim()
      } else if (category === "fuel_type") {
        payload.name = formData.name.trim()
        payload.pucc_applicable = formData.pucc_applicable !== "Not Applicable"
      } else if (category === "vehicle_type") {
        payload.name = formData.name.trim()
        payload.driver_valid_upto_field = formData.driver_valid_upto_field || "trans_valid_upto"
      } else {
        payload.name = formData.name.trim()
        if (formData.description?.trim()) payload.description = formData.description.trim()
      }

      const callApi = () => {
        if (category === "state") return isEdit ? stateApi.update(editingItem.id, payload) : stateApi.create(payload)
        if (category === "district") return isEdit ? districtApi.update(editingItem.id, payload) : districtApi.create(payload)
        if (category === "sub_district") return isEdit ? subDistrictApi.update(editingItem.id, payload) : subDistrictApi.create(payload)
        return isEdit ? lookupApi.update(category, editingItem.id, payload) : lookupApi.create(category, payload)
      }

      const res = await callApi()
      if (!res?.success) {
        toast({ title: "Error", description: res?.message || `Failed to save ${meta.label}`, variant: "destructive" })
        return
      }

      toast({
        title: isEdit ? "Edit Submitted For Approval" : "Submitted For Approval",
        description: isEdit
          ? `Edit to ${meta.label} submitted for approval. It will update once approved.`
          : `${meta.label} submitted as Pending Approval. Once approved in Reference Data Master, it can be selected from dropdowns.`,
      })

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["ref-lookup", category] }),
        queryClient.invalidateQueries({ queryKey: [`lookup-${category}`] }),
        queryClient.invalidateQueries({ queryKey: ["small-masters", category] }),
        queryClient.invalidateQueries({ queryKey: ["ref-data"] }),
        queryClient.invalidateQueries({ queryKey: ["address-location-masters"] }),
        ...(category === "state"
          ? [queryClient.invalidateQueries({ queryKey: ["states"] }), queryClient.invalidateQueries({ queryKey: ["master-states"] }), queryClient.invalidateQueries({ queryKey: ["ref-quick-states"] })]
          : []),
        ...(category === "district"
          ? [queryClient.invalidateQueries({ queryKey: ["master-districts"] }), queryClient.invalidateQueries({ queryKey: ["ref-quick-districts"] })]
          : []),
        ...(category === "sub_district" ? [queryClient.invalidateQueries({ queryKey: ["master-sub-districts"] })] : []),
        ...(category === "insurance_company" ? [queryClient.invalidateQueries({ queryKey: ["lookup-insurance_company-active"] })] : []),
      ])

      onSaved?.(res.data, isEdit ? "edit" : "add")
      onOpenChange(false)
    } catch (err: any) {
      toast({ title: "Error", description: extractErrorMessage(err, `Failed to save ${meta.label}`), variant: "destructive" })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle>{isEdit ? `Edit ${meta.label}` : `Add ${meta.label}`}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? `Changes will be queued for approval in Reference Data Master.`
              : `New entry is created as Pending Approval and becomes selectable once approved.`}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3.5 pt-1">
          {category === "state" && (
            <>
              <div className="space-y-1">
                <Label>State Name <span className="text-red-500">*</span></Label>
                <Input value={formData.name || ""} onChange={(e) => setField("name", e.target.value)} placeholder="e.g. Chhattisgarh" />
                {errors.name && <p className="text-[11px] text-red-500">{errors.name}</p>}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>GST State Code <span className="text-red-500">*</span></Label>
                  <Input value={formData.state_code || ""} maxLength={2} onChange={(e) => setField("state_code", e.target.value.replace(/\D/g, ""))} placeholder="e.g. 22" />
                  {errors.state_code && <p className="text-[11px] text-red-500">{errors.state_code}</p>}
                </div>
                <div className="space-y-1">
                  <Label>Short Name <span className="text-red-500">*</span></Label>
                  <Input value={formData.short_name || ""} maxLength={10} onChange={(e) => setField("short_name", e.target.value.toUpperCase())} placeholder="e.g. CG" />
                  {errors.short_name && <p className="text-[11px] text-red-500">{errors.short_name}</p>}
                </div>
              </div>
            </>
          )}

          {category === "district" && (
            <>
              <div className="space-y-1">
                <Label>Parent State <span className="text-red-500">*</span></Label>
                <Combobox
                  options={statesList.map((s: any) => ({ value: String(s.id), label: [s.gst_state_code, s.short_name, s.state_name].filter(Boolean).join(" ") }))}
                  value={formData.state_id || ""}
                  onValueChange={(v) => setField("state_id", v)}
                  placeholder="Select State"
                  searchPlaceholder="Search state..."
                />
                {errors.state_id && <p className="text-[11px] text-red-500">{errors.state_id}</p>}
              </div>
              <div className="space-y-1">
                <Label>District Name <span className="text-red-500">*</span></Label>
                <Input value={formData.name || ""} onChange={(e) => setField("name", e.target.value)} placeholder="e.g. Janjgir-Champa" />
                {errors.name && <p className="text-[11px] text-red-500">{errors.name}</p>}
              </div>
            </>
          )}

          {category === "sub_district" && (
            <>
              <div className="space-y-1">
                <Label>State <span className="text-red-500">*</span></Label>
                <Combobox
                  options={statesList.map((s: any) => ({ value: String(s.id), label: [s.gst_state_code, s.short_name, s.state_name].filter(Boolean).join(" ") }))}
                  value={formData.state_id || ""}
                  onValueChange={(v) => { setField("state_id", v); setField("district_id", "") }}
                  placeholder="Select State"
                  searchPlaceholder="Search state..."
                />
                {errors.state_id && <p className="text-[11px] text-red-500">{errors.state_id}</p>}
              </div>
              <div className="space-y-1">
                <Label>District <span className="text-red-500">*</span></Label>
                <Combobox
                  options={filteredDistricts.map((d: any) => ({ value: String(d.id), label: d.district_name || d.name }))}
                  value={formData.district_id || ""}
                  onValueChange={(v) => setField("district_id", v)}
                  placeholder="Select District"
                  searchPlaceholder="Search district..."
                />
                {errors.district_id && <p className="text-[11px] text-red-500">{errors.district_id}</p>}
              </div>
              <div className="space-y-1">
                <Label>Sub-District Name <span className="text-red-500">*</span></Label>
                <Input value={formData.name || ""} onChange={(e) => setField("name", e.target.value)} placeholder="e.g. Janjgir" />
                {errors.name && <p className="text-[11px] text-red-500">{errors.name}</p>}
              </div>
            </>
          )}

          {category === "bank_name" && (
            <>
              <div className="space-y-1">
                <Label>Bank Name <span className="text-red-500">*</span></Label>
                <Input value={formData.name || ""} onChange={(e) => setField("name", e.target.value)} placeholder="e.g. State Bank of India" />
                {errors.name && <p className="text-[11px] text-red-500">{errors.name}</p>}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Short Name <span className="text-red-500">*</span></Label>
                  <Input value={formData.short_name || ""} maxLength={20} onChange={(e) => setField("short_name", e.target.value.toUpperCase())} placeholder="e.g. SBI" />
                  {errors.short_name && <p className="text-[11px] text-red-500">{errors.short_name}</p>}
                </div>
                <div className="space-y-1">
                  <Label>Country <span className="text-red-500">*</span></Label>
                  <Combobox
                    options={COUNTRIES.map((c) => ({ value: c, label: c }))}
                    value={formData.country || ""}
                    onValueChange={(v) => setField("country", v)}
                    placeholder="Country"
                  />
                  {errors.country && <p className="text-[11px] text-red-500">{errors.country}</p>}
                </div>
              </div>
              {formData.name?.trim() && (
                <p className="text-[11px] text-slate-500">Preview: {formatBankLabel({ name: formData.name, country: formData.country })}</p>
              )}
            </>
          )}

          {category === "insurance_company" && (
            <>
              <div className="space-y-1">
                <Label>Insurance Company Name <span className="text-red-500">*</span></Label>
                <Input value={formData.name || ""} onChange={(e) => setField("name", e.target.value)} placeholder="e.g. The New India Assurance Co. Ltd." />
                {errors.name && <p className="text-[11px] text-red-500">{errors.name}</p>}
              </div>
              <div className="space-y-1">
                <Label>Short Name <span className="text-red-500">*</span></Label>
                <Input value={formData.short_name || ""} maxLength={20} onChange={(e) => setField("short_name", e.target.value.toUpperCase())} placeholder="e.g. TNIA" />
                {errors.short_name && <p className="text-[11px] text-red-500">{errors.short_name}</p>}
              </div>
              {(formData.short_name?.trim() || formData.name?.trim()) && (
                <p className="text-[11px] text-slate-500">
                  Preview: {formData.short_name?.trim() && formData.name?.trim() ? `${formData.short_name.trim()} - ${formData.name.trim()}` : formData.name?.trim() || formData.short_name?.trim()}
                </p>
              )}
            </>
          )}

          {(category === "hsn_code" || category === "sac_code") && (
            <>
              <div className="space-y-1">
                <Label>{category === "hsn_code" ? "HSN Code (8 digits)" : "SAC Code (6 digits)"} <span className="text-red-500">*</span></Label>
                <Input
                  value={formData.code || ""}
                  maxLength={category === "hsn_code" ? 8 : 6}
                  onChange={(e) => setField("code", e.target.value.replace(/\D/g, ""))}
                  placeholder={category === "hsn_code" ? "e.g. 15159040" : "e.g. 996511"}
                />
                {errors.code && <p className="text-[11px] text-red-500">{errors.code}</p>}
              </div>
              <div className="space-y-1">
                <Label>Description <span className="text-red-500">*</span></Label>
                <Input value={formData.description || ""} onChange={(e) => setField("description", e.target.value)} placeholder="Enter description" />
                {errors.description && <p className="text-[11px] text-red-500">{errors.description}</p>}
              </div>
            </>
          )}

          {category === "gst_rate" && (
            <>
              <div className="space-y-1">
                <Label>GST Rate (%) <span className="text-red-500">*</span></Label>
                <Input type="number" step="0.01" min={0} max={100} value={formData.rate ?? ""} onChange={(e) => setField("rate", e.target.value)} placeholder="e.g. 5 or 18" />
                {errors.rate && <p className="text-[11px] text-red-500">{errors.rate}</p>}
              </div>
              <div className="space-y-1">
                <Label>Display Label (Optional)</Label>
                <Input value={formData.name || ""} onChange={(e) => setField("name", e.target.value)} placeholder="e.g. GST 5% (Edible Oils)" />
              </div>
            </>
          )}

          {category === "uqc" && (
            <>
              <div className="space-y-1">
                <Label>UQC Code <span className="text-red-500">*</span></Label>
                <Input value={formData.code || ""} maxLength={10} onChange={(e) => setField("code", e.target.value.toUpperCase())} placeholder="e.g. KGS, NOS, BOX" />
                {errors.code && <p className="text-[11px] text-red-500">{errors.code}</p>}
              </div>
              <div className="space-y-1">
                <Label>Unit Description <span className="text-red-500">*</span></Label>
                <Input value={formData.name || ""} onChange={(e) => setField("name", e.target.value)} placeholder="e.g. Kilograms" />
                {errors.name && <p className="text-[11px] text-red-500">{errors.name}</p>}
              </div>
            </>
          )}

          {category === "rto_code" && (
            <>
              <div className="space-y-1">
                <Label>RTO Code <span className="text-red-500">*</span></Label>
                <Input value={formData.code || ""} maxLength={20} onChange={(e) => setField("code", e.target.value.toUpperCase())} placeholder="e.g. CG04" />
                {errors.code && <p className="text-[11px] text-red-500">{errors.code}</p>}
              </div>
              <div className="space-y-1">
                <Label>RTO Name <span className="text-red-500">*</span></Label>
                <Input value={formData.rto_name || ""} onChange={(e) => setField("rto_name", e.target.value)} placeholder="e.g. Raipur RTO" />
                {errors.rto_name && <p className="text-[11px] text-red-500">{errors.rto_name}</p>}
              </div>
            </>
          )}

          {category === "fuel_type" && (
            <>
              <div className="space-y-1">
                <Label>Fuel Name <span className="text-red-500">*</span></Label>
                <Input value={formData.name || ""} onChange={(e) => setField("name", e.target.value)} placeholder="e.g. Diesel" />
                {errors.name && <p className="text-[11px] text-red-500">{errors.name}</p>}
              </div>
              <div className="space-y-1">
                <Label>PUCC Applicable</Label>
                <Select value={formData.pucc_applicable || "Applicable"} onValueChange={(v) => setField("pucc_applicable", v)}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Applicable">Applicable</SelectItem>
                    <SelectItem value="Not Applicable">Not Applicable</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </>
          )}

          {category === "vehicle_type" && (
            <>
              <div className="space-y-1">
                <Label>Vehicle Type <span className="text-red-500">*</span></Label>
                <Input value={formData.name || ""} onChange={(e) => setField("name", e.target.value)} placeholder="e.g. Truck, Tanker" />
                {errors.name && <p className="text-[11px] text-red-500">{errors.name}</p>}
              </div>
              <div className="space-y-1">
                <Label>Driver Valid Upto Field</Label>
                <Select value={formData.driver_valid_upto_field || "trans_valid_upto"} onValueChange={(v) => setField("driver_valid_upto_field", v)}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {DRIVER_VALID_UPTO_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </>
          )}

          {![
            "state", "district", "sub_district", "bank_name", "insurance_company",
            "hsn_code", "sac_code", "gst_rate", "uqc", "rto_code", "fuel_type", "vehicle_type",
          ].includes(category) && (
            <div className="space-y-1">
              <Label>{meta.label} Name <span className="text-red-500">*</span></Label>
              <Input value={formData.name || ""} onChange={(e) => setField("name", e.target.value)} placeholder={`Enter ${meta.label.toLowerCase()}`} />
              {errors.name && <p className="text-[11px] text-red-500">{errors.name}</p>}
            </div>
          )}

          <div className="space-y-1">
            <Label>Status</Label>
            <Select value={formData.status || "Active"} onValueChange={(v) => setField("status", v)}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="Active">Active</SelectItem>
                <SelectItem value="Inactive">Inactive</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
              {isEdit ? "Submit Edit" : "Add (Pending Approval)"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
