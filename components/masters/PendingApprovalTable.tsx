"use client"

import React, { createContext, useContext, useMemo, useState } from "react"
import { TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Check, CheckCheck, CheckCircle2, Loader2, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { matchesSearch } from "@/lib/search-utils"

/**
 * The master page's search box value. Every Pending Approval table reads it from here so search works the same
 * way on all masters without each table having to be passed the term.
 */
export const PendingSearchContext = createContext<string>("")

/** Approves many pending rows of one master in one go (provided by the master page; absent for non-admins). */
/** Opens the approve / reject form for a row that is waiting for approval (admins only; null for everyone else). */
export const PendingReviewContext = createContext<{
  review: (master: string, item: any) => void
  /** true only for the main master tables (not e.g. Reference Data), where the row can be reviewed */
  supports: (master: string) => boolean
} | null>(null)

export const PendingBulkApproveContext = createContext<((tab: string, items: any[]) => Promise<void>) | null>(null)

/** True when the search text appears in any simple field of the pending row (or of its staged edit). */
function pendingItemMatches(item: any, query: string): boolean {
  if (!query.trim()) return true
  const scan = (obj: any): boolean =>
    Object.values(obj || {}).some(
      (v) => (typeof v === "string" || typeof v === "number") && matchesSearch(String(v), query)
    )
  if (scan(item)) return true
  let pc = item?.pending_changes
  if (typeof pc === "string") {
    try { pc = JSON.parse(pc) } catch { pc = null }
  }
  return pc && typeof pc === "object" ? scan(pc) : false
}

export interface PendingApprovalColumn<T = any> {
  key: string
  header: string
  render: (item: T) => React.ReactNode
  renderMobile?: (item: T) => React.ReactNode
  mobileFullWidth?: boolean
  cellClassName?: string
  headClassName?: string
}

export interface PendingApprovalTableProps<T = any> {
  pendingItems: T[]
  tabName: string
  isReviewing?: boolean
  openApprovalModal?: (tab: string, item: T) => void
  setRejectDialogContext?: (context: { tab: string; id: any }) => void
  codeLabel?: string
  getCode?: (item: T) => React.ReactNode
  nameLabel?: string
  getName: (item: T) => React.ReactNode
  extraColumns?: PendingApprovalColumn<T>[]
  getRowKey?: (item: T, index: number) => React.Key
  getMobileSubtitle?: (item: T) => React.ReactNode
  onApprove?: (item: T) => void
  onReject?: (item: T) => void
  emptyMessage?: string
  afterTable?: React.ReactNode
  containerClassName?: string
  customHeaders?: React.ReactNode
  customCells?: (item: T) => React.ReactNode
  customMobileFields?: (item: T) => React.ReactNode
}

function formatSubmittedDate(value: any) {
  if (!value) return "—"
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return "—"
  return parsed.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
}

export function PendingApprovalTable<T extends Record<string, any> = any>({
  pendingItems: allPendingItems,
  tabName,
  isReviewing = false,
  openApprovalModal,
  setRejectDialogContext,
  codeLabel,
  getCode,
  nameLabel = "Name",
  getName,
  extraColumns = [],
  getRowKey,
  getMobileSubtitle,
  onApprove,
  onReject,
  emptyMessage = "No pending approvals",
  afterTable,
  containerClassName = "flex flex-col h-[600px]",
  customHeaders,
  customCells,
  customMobileFields,
}: PendingApprovalTableProps<T>) {
  const searchTerm = useContext(PendingSearchContext)
  const pendingItems = useMemo(
    () => (searchTerm.trim() ? allPendingItems.filter((item) => pendingItemMatches(item, searchTerm)) : allPendingItems),
    [allPendingItems, searchTerm]
  )
  const bulkApprove = useContext(PendingBulkApproveContext)
  const [isBulkApproving, setIsBulkApproving] = useState(false)
  const isSearching = Boolean(searchTerm.trim()) && allPendingItems.length > 0

  const handleApprove = (item: T) => {
    if (onApprove) {
      onApprove(item)
      return
    }
    if (openApprovalModal) {
      openApprovalModal(tabName, item)
    }
  }

  const handleReject = (item: T) => {
    if (onReject) {
      onReject(item)
      return
    }
    if (setRejectDialogContext) {
      setRejectDialogContext({ tab: tabName, id: item.id })
    }
  }

  const handleApproveAll = async () => {
    if (!bulkApprove || isBulkApproving || pendingItems.length === 0) return
    const scope = isSearching ? "the matching" : "all"
    if (!confirm(`Approve ${scope} ${pendingItems.length} pending request(s)? New records become active and edits are applied.`)) return
    setIsBulkApproving(true)
    try {
      await bulkApprove(tabName, pendingItems)
    } finally {
      setIsBulkApproving(false)
    }
  }

  const canBulkApprove = Boolean(bulkApprove && openApprovalModal && !onApprove && pendingItems.length > 1)
  const canApprove = Boolean(onApprove || openApprovalModal)
  const canReject = Boolean(onReject || setRejectDialogContext)

  return (
    <div className={containerClassName}>
      {canBulkApprove && (
        <div className="flex items-center justify-between gap-3 px-4 md:px-6 py-2 border-b border-slate-100 bg-white">
          <p className="text-xs text-slate-500">
            {pendingItems.length} pending request(s){isSearching ? " matching your search" : ""}
          </p>
          <Button
            size="sm"
            onClick={handleApproveAll}
            disabled={isReviewing || isBulkApproving}
            className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white px-3 rounded-lg text-xs"
          >
            {isBulkApproving ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <CheckCheck className="h-3.5 w-3.5 mr-1" />}
            {isBulkApproving ? "Approving..." : `Approve all (${pendingItems.length})`}
          </Button>
        </div>
      )}
      <div className="flex-1 overflow-auto rounded-b-2xl">
        {pendingItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full min-h-[240px] gap-3 text-slate-400">
            <CheckCircle2 className="h-10 w-10 text-emerald-300" />
            <p className="text-sm font-medium">
              {isSearching ? `No pending approvals match "${searchTerm.trim()}"` : emptyMessage}
            </p>
          </div>
        ) : (
          <>
            {/* Mobile card view */}
            <div className="md:hidden p-3 space-y-3">
              {pendingItems.map((item, index) => {
                const isEdit = item.request_type === "edit" || Boolean(item.pending_changes)
                const submittedBy = isEdit ? item.pending_edit_by_name || item.created_by_name : item.created_by_name
                const submittedOn = isEdit ? item.pending_edit_at || item.created_at : item.created_at
                const codeVal = getMobileSubtitle ? getMobileSubtitle(item) : getCode ? getCode(item) : null
                const rowKey = getRowKey ? getRowKey(item, index) : item.id ?? index

                return (
                  <div key={rowKey} className="border border-slate-100 rounded-xl p-4 bg-white shadow-sm space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-800 truncate">{getName(item)}</p>
                        {codeVal && <p className="text-xs text-slate-500">{codeVal}</p>}
                      </div>
                      <Badge
                        variant="outline"
                        className={cn(
                          "shrink-0",
                          isEdit
                            ? "border-blue-300 text-blue-700 bg-blue-50"
                            : "border-emerald-300 text-emerald-700 bg-emerald-50"
                        )}
                      >
                        {isEdit ? "Edit" : "New"}
                      </Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-slate-500">
                      {customMobileFields && <div className="col-span-2">{customMobileFields(item)}</div>}
                      {extraColumns.map((col) => (
                        <div key={col.key} className={col.mobileFullWidth ? "col-span-2" : undefined}>
                          <span className="font-medium text-slate-600">{col.header}: </span>
                          {col.renderMobile ? col.renderMobile(item) : col.render(item)}
                        </div>
                      ))}
                      <div className="col-span-2">
                        <span className="font-medium text-slate-600">Submitted By: </span>
                        {submittedBy || "—"}
                      </div>
                      <div className="col-span-2">
                        <span className="font-medium text-slate-600">Submitted On: </span>
                        {formatSubmittedDate(submittedOn)}
                      </div>
                    </div>
                    <div className="pt-2 border-t border-slate-50 flex gap-2 w-full justify-end">
                      {canApprove && (
                        <Button
                          size="sm"
                          onClick={() => handleApprove(item)}
                          disabled={isReviewing}
                          className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white px-3 rounded-lg text-xs flex-1"
                        >
                          <Check className="h-3.5 w-3.5 mr-1" />
                          Approve
                        </Button>
                      )}
                      {canReject && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleReject(item)}
                          disabled={isReviewing}
                          className="h-8 border-red-200 text-red-600 hover:bg-red-50 px-3 rounded-lg text-xs flex-1"
                        >
                          <X className="h-3.5 w-3.5 mr-1" />
                          Reject
                        </Button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Desktop table view */}
            <table className="hidden md:table w-full caption-bottom text-sm">
              <TableHeader className="sticky top-0 z-20 bg-amber-50 shadow-sm">
                <TableRow className="hover:bg-transparent border-b">
                  {codeLabel && getCode && <TableHead className="pl-6">{codeLabel}</TableHead>}
                  <TableHead className={!(codeLabel && getCode) ? "pl-6" : undefined}>Type</TableHead>
                  <TableHead>{nameLabel}</TableHead>
                  {customHeaders}
                  {extraColumns.map((col) => (
                    <TableHead key={col.key} className={col.headClassName}>
                      {col.header}
                    </TableHead>
                  ))}
                  <TableHead>Submitted By</TableHead>
                  <TableHead>Submitted On</TableHead>
                  <TableHead className="text-right pr-6">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pendingItems.map((item, index) => {
                  const isEdit = item.request_type === "edit" || Boolean(item.pending_changes)
                  const submittedBy = isEdit ? item.pending_edit_by_name || item.created_by_name : item.created_by_name
                  const submittedOn = isEdit ? item.pending_edit_at || item.created_at : item.created_at
                  const rowKey = getRowKey ? getRowKey(item, index) : item.id ?? index

                  return (
                    <TableRow key={rowKey} className="hover:bg-amber-50/30 transition-colors border-b border-slate-50 h-16">
                      {codeLabel && getCode && (
                        <TableCell className="font-medium pl-6 text-slate-500">{getCode(item) || "—"}</TableCell>
                      )}
                      <TableCell className={!(codeLabel && getCode) ? "pl-6" : undefined}>
                        <Badge
                          variant="outline"
                          className={
                            isEdit
                              ? "border-blue-300 text-blue-700 bg-blue-50"
                              : "border-emerald-300 text-emerald-700 bg-emerald-50"
                          }
                        >
                          {isEdit ? "Edit" : "New"}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-semibold text-slate-900">{getName(item)}</TableCell>
                      {customCells && customCells(item)}
                      {extraColumns.map((col) => (
                        <TableCell key={col.key} className={col.cellClassName}>
                          {col.render(item)}
                        </TableCell>
                      ))}
                      <TableCell>{submittedBy || "—"}</TableCell>
                      <TableCell className="text-slate-500 text-xs">{formatSubmittedDate(submittedOn)}</TableCell>
                      <TableCell className="text-right pr-6">
                        <div className="flex justify-end gap-2">
                          {canApprove && (
                            <Button
                              size="sm"
                              onClick={() => handleApprove(item)}
                              disabled={isReviewing}
                              className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white px-3 rounded-lg"
                            >
                              <Check className="h-3.5 w-3.5 mr-1" /> Approve
                            </Button>
                          )}
                          {canReject && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleReject(item)}
                              disabled={isReviewing}
                              className="h-8 border-red-200 text-red-600 hover:bg-red-50 px-3 rounded-lg"
                            >
                              <X className="h-3.5 w-3.5 mr-1" /> Reject
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </table>
          </>
        )}
        {afterTable}
      </div>
    </div>
  )
}
