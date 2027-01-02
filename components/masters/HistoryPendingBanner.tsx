"use client"

import { useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { Lock, Loader2, Undo2, Info } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useAuthContext } from "@/contexts/auth-context"
import { useToast } from "@/hooks/use-toast"
import { masterHistoryApi, masterPendingApi } from "@/lib/api-service"
import {
  type HistoryLockState,
  MASTER_TYPE_TO_PENDING_SLUG,
  invalidateMasterHistoryAndLocks,
  useHistoryLockStatus,
} from "@/lib/history-version-submit"

export function HistoryPendingBanner({
  masterType,
  recordId,
  section,
  lockState: externalLockState,
  extraInvalidateKeys = [],
  onWithdrawn,
}: {
  masterType: string
  recordId?: number | string | null
  section?: string
  lockState?: HistoryLockState
  extraInvalidateKeys?: Array<readonly unknown[]>
  onWithdrawn?: () => void
}) {
  const { user } = useAuthContext()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [withdrawing, setWithdrawing] = useState(false)

  const fetched = useHistoryLockStatus(externalLockState ? "" : masterType, externalLockState ? null : recordId, section)
  const lockState = externalLockState || fetched.lockState

  if (!recordId) {
    return (
      <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50/80 px-3.5 py-2.5 text-xs text-blue-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
        <div className="space-y-0.5">
          <div className="font-semibold text-blue-950">Add Mode — Draft W.E.F. Versions Enabled</div>
          <p className="text-blue-800">
            You can add one or more custom Applicable From (W.E.F.) versions right here before saving. They will be saved together when you click Create on the main form (untouched sections will auto-seed with today&apos;s date).
          </p>
        </div>
      </div>
    )
  }

  if (!lockState?.locked) return null

  const isAdmin = user?.role === "admin" || user?.role === "super_admin"
  const canWithdraw =
    (isAdmin ||
      lockState.submittedById === null ||
      lockState.submittedById === undefined ||
      Number(lockState.submittedById) === Number(user?.id)) &&
    (lockState.lockType === "history" ? Boolean(lockState.groupKey) : Boolean(MASTER_TYPE_TO_PENDING_SLUG[masterType]))

  const title =
    lockState.lockType === "main"
      ? "Master Form Edit Pending Approval"
      : lockState.lockType === "opening_stock"
        ? "Opening Stock Change Pending Approval"
        : "History Table Change Pending Approval"

  const handleWithdraw = async () => {
    if (withdrawing) return
    if (!confirm("Withdraw this pending request? This record and its history will unlock for editing.")) return
    setWithdrawing(true)
    try {
      if (lockState.lockType === "history" && lockState.groupKey) {
        await masterHistoryApi.withdrawRequest(lockState.groupKey)
      } else {
        const slug = MASTER_TYPE_TO_PENDING_SLUG[masterType] || masterType
        await masterPendingApi.withdraw(slug, recordId)
      }
      toast({
        title: "Pending request withdrawn",
        description: "The record and its history table are now unlocked for editing.",
      })
      await invalidateMasterHistoryAndLocks(queryClient, masterType, recordId, extraInvalidateKeys)
      await queryClient.invalidateQueries()
      onWithdrawn?.()
    } catch (err: any) {
      toast({
        title: "Could not withdraw",
        description: err?.message || "Failed to withdraw the pending request.",
        variant: "destructive",
      })
    } finally {
      setWithdrawing(false)
    }
  }

  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-amber-900">
      <div className="flex items-start gap-2.5 text-xs">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <div className="space-y-0.5">
          <div className="font-semibold text-amber-950">{title}</div>
          <p className="text-amber-800">
            {lockState.reason ||
              "Editing or deleting history versions is locked while this approval is pending so the main form and history table stay in sync."}
          </p>
          {lockState.summary && (
            <p className="text-[11px] font-medium text-amber-700">Queued change: {lockState.summary}</p>
          )}
        </div>
      </div>
      {canWithdraw && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={withdrawing}
          onClick={handleWithdraw}
          className="h-8 shrink-0 gap-1.5 border-amber-400 bg-white text-xs font-semibold text-amber-800 hover:bg-amber-100"
        >
          {withdrawing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5" />}
          {withdrawing ? "Withdrawing..." : "Withdraw Request"}
        </Button>
      )}
    </div>
  )
}
