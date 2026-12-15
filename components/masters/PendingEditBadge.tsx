"use client"

import { useContext, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { Badge } from "@/components/ui/badge"
import { masterHistoryApi, masterPendingApi } from "@/lib/api-service"
import { useAuthContext } from "@/contexts/auth-context"
import { useToast } from "@/hooks/use-toast"
import { PendingReviewContext } from "@/components/masters/PendingApprovalTable"

/**
 * While an edit of a master record waits for approval the record is locked (nobody can edit it). Withdrawing the
 * edit unlocks it. The Withdraw action is offered to the person who submitted the edit and to admins - the server
 * enforces the same rule.
 */
function useWithdrawEdit(item: any, master?: string) {
  const { user } = useAuthContext()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)

  const isAdmin = user?.role === "admin" || user?.role === "super_admin"
  const submittedBy = item?.pending_edit_by
  const canWithdraw =
    !!master && !item?.is_pending_new && (isAdmin || submittedBy === undefined || submittedBy === null || Number(submittedBy) === Number(user?.id))

  const withdraw = async () => {
    if (busy) return
    const hasHistoryKey = Boolean(item?.has_pending_history_edit && item?.pending_history_group_key)
    if (!master && !hasHistoryKey) return
    if (!confirm("Withdraw this edit request? The record will go back to its approved values and can be edited again.")) return
    setBusy(true)
    try {
      const res = hasHistoryKey
        ? await masterHistoryApi.withdrawRequest(item.pending_history_group_key)
        : await masterPendingApi.withdraw(master!, item.id)
      toast({ title: "Edit request withdrawn", description: res?.message || "The record can be edited again." })
      await queryClient.invalidateQueries()
    } catch (err: any) {
      toast({
        title: "Could not withdraw",
        description: err?.message || "Something went wrong.",
        variant: "destructive",
      })
    } finally {
      setBusy(false)
    }
  }

  return { canWithdraw, busy, withdraw }
}

const LINK_CLASS =
  "text-[11px] font-semibold text-amber-700 underline underline-offset-2 hover:text-amber-900 disabled:opacity-50"

/** Compact "Withdraw" link (for dropdown rows etc.); renders nothing when the current user may not withdraw. */
export function WithdrawEditButton({ item, master }: { item: any; master?: string }) {
  const { canWithdraw, busy, withdraw } = useWithdrawEdit(item, master)
  if (!canWithdraw) return null
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        withdraw()
      }}
      disabled={busy}
      className={LINK_CLASS}
      title="Withdraw your pending edit so this record can be edited again"
    >
      {busy ? "Withdrawing..." : "Withdraw"}
    </button>
  )
}

/** "Pending approval" badge with a Withdraw link. */
export function PendingEditBadge({
  item,
  master,
  label = "Pending approval",
}: {
  item: any
  master?: string
  label?: string
}) {
  const { canWithdraw, busy, withdraw } = useWithdrawEdit(item, master)
  const review = useContext(PendingReviewContext)

  return (
    <span className="inline-flex items-center gap-1.5">
      <Badge
        variant="outline"
        className="border-amber-300 text-amber-700 bg-amber-50 whitespace-nowrap"
        title="An edit to this record is awaiting approval. The record is locked until it is approved, rejected or withdrawn."
      >
        {label}
      </Badge>
      {review && master && review.supports(master) && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            review.review(master, item)
          }}
          className="text-[11px] font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-900"
          title="Approve or reject this pending request"
        >
          Review
        </button>
      )}
      {canWithdraw && (
        <button type="button" onClick={withdraw} disabled={busy} className={LINK_CLASS}>
          {busy ? "Withdrawing..." : "Withdraw"}
        </button>
      )}
    </span>
  )
}
