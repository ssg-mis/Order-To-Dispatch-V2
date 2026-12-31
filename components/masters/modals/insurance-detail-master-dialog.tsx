"use client"

import { useEffect, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Loader2, Shield } from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import { extractErrorMessage } from "@/lib/error-message"
import { InsuranceDetailForm } from "@/components/masters/forms/InsuranceDetailForm"
import { commonApi, customerApi, insuranceDetailApi, orderApi } from "@/lib/api-service"

interface InsuranceDetailMasterDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  editingInsuranceDetail: any | null
  onSaved: () => void | Promise<void>
}

const initialInsuranceDetailForm = () => ({
  insurance_code: "",
  status: "Active",
  insurance_company_name: "",
  short_name: "",
  policy_number: "",
  valid_from: "",
  valid_upto: "",
  type_of_policy: "",
  sum_insured: "",
  owner_type: "Company",
  policy_upload: "",
  customer_ids: [] as number[],
})

export function InsuranceDetailMasterDialog({
  open,
  onOpenChange,
  editingInsuranceDetail,
  onSaved,
}: InsuranceDetailMasterDialogProps) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [form, setForm] = useState<any>(initialInsuranceDetailForm)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const { data: customerOptions = [] } = useQuery<any[]>({
    queryKey: ["insurance-dialog-customers"],
    enabled: open && form.owner_type === "Customer",
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const res = await customerApi.getAll({ page: 1, limit: 1000, all: "true" })
      return res?.success ? (res.data?.customers || []) : []
    },
  })

  useEffect(() => {
    if (!open) return
    let cancelled = false
    if (editingInsuranceDetail?.id) {
      setForm({
        ...initialInsuranceDetailForm(),
        ...editingInsuranceDetail,
        customer_ids: Array.isArray(editingInsuranceDetail.customer_ids) ? editingInsuranceDetail.customer_ids : [],
      })
      insuranceDetailApi
        .getById(String(editingInsuranceDetail.id))
        .then((res: any) => {
          if (!cancelled && res?.success && res.data) {
            setForm({
              ...initialInsuranceDetailForm(),
              ...res.data,
              customer_ids: Array.isArray(res.data.customer_ids) ? res.data.customer_ids : [],
            })
          }
        })
        .catch(() => {})
    } else {
      setForm(initialInsuranceDetailForm())
      commonApi
        .getNextId("insurance_detail")
        .then((res: any) => {
          if (!cancelled && res?.success && res.data?.nextId) {
            setForm((prev: any) => ({ ...prev, insurance_code: res.data.nextId }))
          }
        })
        .catch(() => {})
    }
    return () => {
      cancelled = true
    }
  }, [open, editingInsuranceDetail?.id])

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

  const handleSubmit = async () => {
    if (!String(form.insurance_company_name || "").trim()) {
      toast({ title: "Validation Error", description: "Insurance Company Name is required", variant: "destructive" })
      return
    }
    setIsSubmitting(true)
    try {
      const res: any = editingInsuranceDetail?.id
        ? await insuranceDetailApi.update(editingInsuranceDetail.id, form)
        : await insuranceDetailApi.create(form)
      if (res?.success) {
        toast({
          title: "Submitted Successfully",
          description:
            res.message ||
            (editingInsuranceDetail?.id
              ? "Insurance policy edit submitted for approver review"
              : "Insurance policy submitted for approver approval"),
        })
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["insurance-details"] }),
          queryClient.invalidateQueries({ queryKey: ["pending-insurance-details"] }),
        ])
        onOpenChange(false)
        await onSaved()
      } else {
        toast({
          title: "Submission Failed",
          description: res?.message || "Failed to save insurance policy",
          variant: "destructive",
        })
      }
    } catch (err: any) {
      toast({
        title: "Error",
        description: extractErrorMessage(err, "Failed to save insurance policy"),
        variant: "destructive",
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] flex flex-col p-0">
        <DialogHeader className="px-6 py-4 border-b shrink-0 bg-slate-50/60">
          <div className="flex items-center gap-2.5">
            <Shield className="h-5 w-5 text-primary" />
            <DialogTitle className="text-base font-bold text-slate-900">
              {editingInsuranceDetail?.id
                ? `Edit Insurance Policy — ${editingInsuranceDetail.insurance_company_name}`
                : "Add New Insurance Policy"}
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs text-muted-foreground mt-0.5">
            {editingInsuranceDetail?.id
              ? "Update insurance policy details. Changes will be submitted for approver review."
              : "Enter details for the new insurance policy. It will be submitted for approver approval."}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4">
          <InsuranceDetailForm
            insuranceDetailForm={form}
            setInsuranceDetailForm={setForm}
            customerOptions={customerOptions}
            editingItem={null}
            handleFileUpload={handleFileUpload}
            handleFileRemove={handleFileRemove}
            handleInsuranceDetailFieldChangeAttempt={(_field, applyChange) => applyChange()}
            setInsuranceDetailEffectiveDatesOpen={() => {}}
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
            ) : editingInsuranceDetail?.id ? (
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
