"use client"

import { useEffect, useMemo, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Fuel, Loader2 } from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import { extractErrorMessage } from "@/lib/error-message"
import { PetrolPumpForm } from "@/components/masters/forms/PetrolPumpForm"
import {
  blankCustomerBankAccount,
  blankPartyParityFields,
  GSTIN_REGEX,
  normalizeGstField,
  PAN_REGEX,
  PINCODE_REGEX,
  validateBankAccountsList,
} from "@/components/masters/types"
import {
  commonApi,
  ledgerGroupApi,
  lookupApi,
  orderApi,
  petrolPumpApi,
  stateApi,
  type LookupType,
} from "@/lib/api-service"

interface PetrolPumpMasterDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  editingPetrolPump: any | null
  onSaved: () => void | Promise<void>
}

const initialPetrolPumpForm = () => ({
  petrol_pump_code: "",
  petrol_pump_name: "",
  email_id: "",
  mobile_no: "",
  ledger_group_id: "",
  status: "Active",
  address_line1: "",
  city: "",
  post: "",
  thana: "",
  sub_district: "",
  district: "",
  pincode: "",
  primary_address_status: "Active",
  addresses: [] as any[],
  bank_accounts: [blankCustomerBankAccount()],
  ...blankPartyParityFields(),
})

const lookupQuery = (key: LookupType, open: boolean) => ({
  queryKey: [`lookup-${key}`],
  enabled: open,
  staleTime: 5 * 60 * 1000,
  queryFn: async () => {
    const res = await lookupApi.getAll(key, { page: 1, limit: 1000, all: "true" })
    return res?.success ? (res.data?.items || []) : []
  },
})

export function PetrolPumpMasterDialog({
  open,
  onOpenChange,
  editingPetrolPump,
  onSaved,
}: PetrolPumpMasterDialogProps) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [form, setForm] = useState<any>(initialPetrolPumpForm)
  const [partyFormErrors, setPartyFormErrors] = useState<{ pan?: string; gstin?: string }>({})
  const [isSubmitting, setIsSubmitting] = useState(false)

  const { data: statesData = [] } = useQuery<any[]>({
    queryKey: ["master-states"],
    enabled: open,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const res = await stateApi.getAll({ page: 1, limit: 1000, all: "true" })
      return res?.success ? (res.data?.states || []) : []
    },
  })
  const activeStates = useMemo(() => statesData.filter((s: any) => s.status === "Active"), [statesData])

  const { data: gstRegStatusData = [] } = useQuery(lookupQuery("is_gst_registered", open))
  const { data: gstRegTypeData = [] } = useQuery(lookupQuery("gst_registration_type", open))
  const { data: msmeRegTypeData = [] } = useQuery(lookupQuery("msme_registration_type", open))
  const { data: msmeActivityTypeData = [] } = useQuery(lookupQuery("msme_activity_type", open))
  const { data: fssaiLicenceTypeData = [] } = useQuery(lookupQuery("fssai_licence_type", open))
  const { data: bankNameData = [] } = useQuery(lookupQuery("bank_name", open))
  const activeOf = (rows: any[]) => (rows || []).filter((r: any) => r.status === "Active")

  const activeMsmeRegTypes = useMemo(() => {
    const orderMap: Record<string, number> = { Micro: 1, Small: 2, Medium: 3 }
    return activeOf(msmeRegTypeData).sort((a: any, b: any) => (orderMap[a.name] || 99) - (orderMap[b.name] || 99))
  }, [msmeRegTypeData])

  const { data: ledgerGroupOptions = [] } = useQuery<any[]>({
    queryKey: ["ledger-group-options"],
    enabled: open,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const res = await ledgerGroupApi.getAll({ all: "true" })
      return res?.success ? (res.data?.ledger_groups || []) : []
    },
  })

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setPartyFormErrors({})
    const withBank = (data: any) => ({
      ...initialPetrolPumpForm(),
      ...data,
      addresses: Array.isArray(data?.addresses) ? data.addresses : [],
      bank_accounts:
        Array.isArray(data?.bank_accounts) && data.bank_accounts.length > 0
          ? data.bank_accounts
          : [blankCustomerBankAccount()],
    })
    if (editingPetrolPump?.id) {
      setForm(withBank(editingPetrolPump))
      petrolPumpApi
        .getById(String(editingPetrolPump.id))
        .then((res: any) => {
          if (!cancelled && res?.success && res.data) {
            setForm(withBank(res.data))
          }
        })
        .catch(() => {})
    } else {
      setForm(initialPetrolPumpForm())
      commonApi
        .getNextId("petrol_pump")
        .then((res: any) => {
          if (!cancelled && res?.success && res.data?.nextId) {
            setForm((prev: any) => ({ ...prev, petrol_pump_code: res.data.nextId }))
          }
        })
        .catch(() => {})
    }
    return () => {
      cancelled = true
    }
  }, [open, editingPetrolPump?.id])

  const handleFileUpload = async (file: File, fieldName: string) => {
    try {
      const res = await orderApi.uploadFile(file)
      if (res?.success) {
        setForm((prev: any) => ({ ...prev, [fieldName]: res.data.url }))
        toast({ title: "Upload Successful", description: `${file.name} has been uploaded.` })
      } else {
        toast({ title: "Upload Failed", description: res?.message || "Failed to upload file", variant: "destructive" })
      }
    } catch (err: any) {
      toast({ title: "Upload Failed", description: err?.message || "Failed to upload file", variant: "destructive" })
    }
  }

  const handleFileRemove = (fieldName: string) => {
    setForm((prev: any) => ({ ...prev, [fieldName]: "" }))
  }

  const handlePartyPanBlur = () => {
    const raw = (form.pan || "").toString()
    if (!raw) {
      setPartyFormErrors((prev) => ({ ...prev, pan: undefined }))
      return
    }
    const normalized = normalizeGstField(raw)
    if (normalized !== raw) setForm((prev: any) => ({ ...prev, pan: normalized }))
    setPartyFormErrors((prev) => ({
      ...prev,
      pan: PAN_REGEX.test(normalized) ? undefined : "Invalid PAN format. Expected: ABCDE1234F",
    }))
  }

  const handlePartyGstinBlur = () => {
    const raw = (form.gstin || "").toString()
    if (!raw) {
      setPartyFormErrors((prev) => ({ ...prev, gstin: undefined }))
      return
    }
    const normalized = normalizeGstField(raw)
    if (normalized !== raw) setForm((prev: any) => ({ ...prev, gstin: normalized }))
    if (!GSTIN_REGEX.test(normalized)) {
      setPartyFormErrors((prev) => ({
        ...prev,
        gstin: "Invalid GSTIN format. Expected 15 characters, e.g. 22ABCDE1234F1Z5",
      }))
      return
    }
    const selectedState = activeStates.find((s: any) => String(s.id) === String(form.state_id))
    const gstStateCode = selectedState?.gst_state_code
    if (gstStateCode && normalized.slice(0, 2) !== gstStateCode) {
      setPartyFormErrors((prev) => ({
        ...prev,
        gstin: `GSTIN state code (${normalized.slice(0, 2)}) does not match the selected State's GST state code (${gstStateCode})`,
      }))
      return
    }
    setPartyFormErrors((prev) => ({ ...prev, gstin: undefined }))
  }

  const handleSubmit = async () => {
    if (!String(form.petrol_pump_name || "").trim()) {
      toast({ title: "Validation Error", description: "Petrol Pump Name is required", variant: "destructive" })
      return
    }
    const mobileVal = (form.mobile_no || "").toString().trim()
    if (mobileVal && !/^[0-9]{10}$/.test(mobileVal)) {
      toast({ title: "Invalid Mobile Number", description: "Mobile Number must be exactly 10 digits", variant: "destructive" })
      return
    }
    const emailVal = (form.email_id || "").toString().trim()
    if (emailVal && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
      toast({ title: "Invalid Email", description: "Please enter a valid email address", variant: "destructive" })
      return
    }
    const pan = (form.pan || "").toString().trim().toUpperCase()
    if (pan && !PAN_REGEX.test(pan)) {
      toast({ title: "Validation Error", description: "Invalid PAN format. Expected: ABCDE1234F", variant: "destructive" })
      return
    }
    const gstin = (form.gstin || "").toString().trim().toUpperCase()
    if (gstin) {
      if (!GSTIN_REGEX.test(gstin)) {
        toast({ title: "Validation Error", description: "Invalid GSTIN format. Expected 15 characters, e.g. 22ABCDE1234F1Z5", variant: "destructive" })
        return
      }
      const selectedState = activeStates.find((s: any) => String(s.id) === String(form.state_id))
      const gstStateCode = selectedState?.gst_state_code
      if (gstStateCode && gstin.slice(0, 2) !== gstStateCode) {
        toast({
          title: "Validation Error",
          description: `GSTIN state code (${gstin.slice(0, 2)}) does not match the selected State's GST state code (${gstStateCode})`,
          variant: "destructive",
        })
        return
      }
    }
    const ppPin = (form.pincode || "").toString()
    if (ppPin && !PINCODE_REGEX.test(ppPin)) {
      toast({ title: "Validation Error", description: "Primary Address PIN Code must be exactly 6 digits", variant: "destructive" })
      return
    }
    const badAddrIdx = (form.addresses || []).findIndex((a: any) => {
      const ap = (a?.pincode || "").toString()
      return ap && !PINCODE_REGEX.test(ap)
    })
    if (badAddrIdx >= 0) {
      toast({
        title: "Validation Error",
        description: `Additional Address ${badAddrIdx + 1} PIN Code must be exactly 6 digits`,
        variant: "destructive",
      })
      return
    }

    const { firstError: firstBankError, normalized: normalizedBanks } = validateBankAccountsList(form.bank_accounts || [])
    if (firstBankError) {
      toast({ title: "Validation Error", description: firstBankError, variant: "destructive" })
      return
    }

    const payload = {
      ...form,
      pan,
      gstin,
      bank_accounts: normalizedBanks,
    }

    setIsSubmitting(true)
    try {
      const res: any = editingPetrolPump?.id
        ? await petrolPumpApi.update(editingPetrolPump.id, payload)
        : await petrolPumpApi.create(payload)
      if (res?.success) {
        toast({
          title: "Submitted Successfully",
          description:
            res.message ||
            (editingPetrolPump?.id
              ? "Petrol pump edit submitted for approver review"
              : "Petrol pump submitted for approver approval"),
        })
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["petrol-pumps"] }),
          queryClient.invalidateQueries({ queryKey: ["pending-petrol-pumps"] }),
        ])
        onOpenChange(false)
        await onSaved()
      } else {
        toast({ title: "Submission Failed", description: res?.message || "Failed to save petrol pump", variant: "destructive" })
      }
    } catch (err: any) {
      toast({
        title: "Error",
        description: extractErrorMessage(err, "Failed to save petrol pump"),
        variant: "destructive",
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-5xl max-h-[90vh] flex flex-col p-0">
        <DialogHeader className="px-6 py-4 border-b shrink-0 bg-slate-50/60">
          <div className="flex items-center gap-2.5">
            <Fuel className="h-5 w-5 text-primary" />
            <DialogTitle className="text-base font-bold text-slate-900">
              {editingPetrolPump?.id
                ? `Edit Petrol Pump — ${editingPetrolPump.petrol_pump_name}`
                : "Add New Petrol Pump"}
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs text-muted-foreground mt-0.5">
            {editingPetrolPump?.id
              ? "Update petrol pump details and documents. Changes will be submitted for approver review."
              : "Enter details for the new petrol pump. It will be submitted for approver approval."}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4">
          <PetrolPumpForm
            editingItem={null}
            petrolPumpForm={form}
            setPetrolPumpForm={setForm}
            handlePetrolPumpFieldChangeAttempt={(_field, _section, applyChange) => applyChange()}
            setPetrolPumpEffectiveDatesSection={() => {}}
            ledgerGroupOptions={ledgerGroupOptions}
            activeStates={activeStates}
            activeGstRegStatuses={activeOf(gstRegStatusData)}
            activeGstRegTypes={activeOf(gstRegTypeData)}
            activeMsmeRegTypes={activeMsmeRegTypes}
            activeMsmeActivityTypes={activeOf(msmeActivityTypeData)}
            activeFssaiLicenceTypes={activeOf(fssaiLicenceTypeData)}
            activeBankNames={activeOf(bankNameData)}
            handlePartyPanBlur={handlePartyPanBlur}
            handlePartyGstinBlur={handlePartyGstinBlur}
            partyFormErrors={partyFormErrors}
            handleFileUpload={handleFileUpload}
            handleFileRemove={handleFileRemove}
          />
        </div>

        <DialogFooter className="px-6 py-3 border-t bg-slate-50 flex items-center justify-end gap-2 shrink-0">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={isSubmitting} onClick={handleSubmit}>
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Submitting...
              </>
            ) : editingPetrolPump?.id ? (
              "Submit Edit for Approval"
            ) : (
              "Submit for Approval"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
