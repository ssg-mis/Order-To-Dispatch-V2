"use client"

import { useEffect, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Loader2, Percent, Save } from "lucide-react"
import { preApprovalSettingsApi } from "@/lib/api-service"
import { useAuth } from "@/hooks/use-auth"
import { useToast } from "@/hooks/use-toast"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

/**
 * Global default "Tolerance Rate for Pre Approval" (%), used by the Pre-Approval stage when a parent -> child
 * conversion is derived from SKU Pricing (no Conversion Formula exists for the pair).
 */
export function PreApprovalToleranceCard() {
  const { toast } = useToast()
  const { isAdmin, isReadOnly } = useAuth()
  const queryClient = useQueryClient()
  const [value, setValue] = useState("")
  const [saving, setSaving] = useState(false)

  const { data, isLoading } = useQuery({
    queryKey: ["pre-approval-settings"],
    queryFn: async () => {
      const res = await preApprovalSettingsApi.get()
      return res?.success ? (res.data as { default_tolerance_rate: number | null }) : { default_tolerance_rate: null }
    },
  })

  useEffect(() => {
    if (data) setValue(data.default_tolerance_rate === null || data.default_tolerance_rate === undefined ? "" : String(data.default_tolerance_rate))
  }, [data])

  const canEdit = isAdmin && !isReadOnly
  const save = async () => {
    setSaving(true)
    try {
      const res = await preApprovalSettingsApi.update(value === "" ? null : Number(value))
      if (!res?.success) throw new Error(res?.message || "Save failed")
      toast({ title: "Saved", description: "Default tolerance rate for Pre Approval updated." })
      queryClient.invalidateQueries({ queryKey: ["pre-approval-settings"] })
    } catch (e: any) {
      toast({ title: "Save failed", description: e?.message || "Could not save", variant: "destructive" })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex items-start gap-3 min-w-[260px] flex-1">
          <div className="rounded-lg bg-indigo-100 p-2"><Percent className="h-5 w-5 text-indigo-600" /></div>
          <div>
            <p className="text-sm font-bold text-slate-900">Default Tolerance Rate for Pre Approval</p>
            <p className="text-xs text-slate-500">
              Used for the Range in Pre-Approval when no Conversion Formula exists for a parent → child pair (rate is then derived from SKU Pricing).
              Pairs that have a Conversion Formula use that formula&apos;s own tolerance.
            </p>
          </div>
        </div>
        <div className="space-y-1">
          <Label htmlFor="default_tolerance_rate" className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">Tolerance (%)</Label>
          <div className="relative">
            <Input
              id="default_tolerance_rate"
              type="number"
              min={0}
              max={100}
              step="any"
              placeholder="e.g. 2.5"
              disabled={!canEdit || isLoading}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className="h-10 w-40 rounded-xl pr-8"
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-500">%</span>
          </div>
        </div>
        {canEdit && (
          <Button onClick={save} disabled={saving || isLoading} className="h-10 gap-2 rounded-xl">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Save
          </Button>
        )}
      </div>
    </div>
  )
}
