"use client"

import { fmtAmount } from "@/lib/table-format"
import React from "react"
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { MasterDataTable } from "./MasterDataTable"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Pencil, Trash2, ArrowUp, ArrowDown, ArrowUpDown, FileText } from "lucide-react"
import { PendingEditBadge } from "@/components/masters/PendingEditBadge"
import { PendingApprovalTable } from "@/components/masters/PendingApprovalTable"

interface InsuranceDetailMasterTableProps {
  subTab: string
  isLoading: boolean
  items: any[]
  sortedItems: any[]
  pendingItems: any[]
  sortState: { col: string; dir: 'asc' | 'desc' }
  toggleSort: (col: string, current: { col: string; dir: 'asc' | 'desc' }, setter: any) => void
  setSortState: any
  endRef: any
  isFetchingNext: boolean
  canEditActiveTab: boolean
  canEditExisting: boolean
  isReviewing: boolean
  openEditDialog: (item: any) => void
  setDeletingItem: (item: any) => void
  setIsDeleteDialogOpen: (open: boolean) => void
  openApprovalModal: (tab: string, item: any) => void
  setRejectDialogContext: (ctx: { tab: string; id: any }) => void
}

const SortIcon = ({ col, sort }: { col: string; sort: { col: string; dir: 'asc' | 'desc' } }) => {
  if (sort.col !== col) return <ArrowUpDown className="h-3 w-3 ml-1 inline text-slate-400" />
  return sort.dir === 'asc' ? <ArrowUp className="h-3 w-3 ml-1 inline text-primary" /> : <ArrowDown className="h-3 w-3 ml-1 inline text-primary" />
}

const formatDocDate = (val?: string | null) => {
  if (!val) return "—"
  try {
    const d = new Date(val)
    if (isNaN(d.getTime())) return val
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
  } catch {
    return val
  }
}

export const InsuranceDetailMasterTable: React.FC<InsuranceDetailMasterTableProps> = ({
  subTab,
  isLoading,
  items,
  sortedItems,
  pendingItems,
  sortState,
  toggleSort,
  setSortState,
  endRef,
  isFetchingNext,
  canEditActiveTab,
  canEditExisting,
  isReviewing,
  openEditDialog,
  setDeletingItem,
  setIsDeleteDialogOpen,
  openApprovalModal,
  setRejectDialogContext,
}) => {
  if (subTab === 'pending') {
    return (
      <PendingApprovalTable
        pendingItems={pendingItems}
        tabName="insurance_details"
        isReviewing={isReviewing}
        openApprovalModal={openApprovalModal}
        setRejectDialogContext={setRejectDialogContext}
        codeLabel="Code"
        getCode={(item) => item.insurance_code}
        nameLabel="Company"
        getName={(item) => item.insurance_company_name}
        getRowKey={(item, i) => item.id ?? item.insurance_code ?? i}
      />
    )
  }

  return (
    <div className="flex flex-col h-[600px]">
      <div className="flex-1 overflow-auto rounded-b-2xl">
        <MasterDataTable tableKey="insurance_details" className="w-full caption-bottom text-sm">
          <TableHeader className="sticky top-0 z-20 bg-slate-50 shadow-sm">
            <TableRow className="hover:bg-transparent border-b">
              <TableHead className="pl-6 cursor-pointer select-none hover:bg-slate-100 transition-colors" onClick={() => toggleSort('insurance_code', sortState, setSortState)}>
                Code <SortIcon col="insurance_code" sort={sortState} />
              </TableHead>
              <TableHead className="cursor-pointer select-none hover:bg-slate-100 transition-colors" onClick={() => toggleSort('insurance_company_name', sortState, setSortState)}>
                Company <SortIcon col="insurance_company_name" sort={sortState} />
              </TableHead>
              <TableHead className="cursor-pointer select-none hover:bg-slate-100 transition-colors" onClick={() => toggleSort('short_name', sortState, setSortState)}>
                Short Name <SortIcon col="short_name" sort={sortState} />
              </TableHead>
              <TableHead>Policy No.</TableHead>
              <TableHead>Valid Upto</TableHead>
              <TableHead>Sum Insured</TableHead>
              <TableHead className="cursor-pointer select-none hover:bg-slate-100 transition-colors" onClick={() => toggleSort('status', sortState, setSortState)}>
                Status <SortIcon col="status" sort={sortState} />
              </TableHead>
              <TableHead className="text-right pr-6">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && items.length === 0 ? (
              [...Array(8)].map((_, i) => (
                <TableRow key={i} className="opacity-40 border-b border-slate-50 h-16">
                  <TableCell className="pl-6"><div className="h-4 w-16 bg-slate-200 animate-pulse rounded" /></TableCell>
                  <TableCell><div className="h-4 w-32 bg-slate-200 animate-pulse rounded" /></TableCell>
                  <TableCell><div className="h-4 w-16 bg-slate-200 animate-pulse rounded" /></TableCell>
                  <TableCell><div className="h-4 w-20 bg-slate-200 animate-pulse rounded" /></TableCell>
                  <TableCell><div className="h-4 w-20 bg-slate-200 animate-pulse rounded" /></TableCell>
                  <TableCell><div className="h-4 w-20 bg-slate-200 animate-pulse rounded" /></TableCell>
                  <TableCell><div className="h-6 w-20 bg-slate-200 animate-pulse rounded-full" /></TableCell>
                  <TableCell className="pr-6"><div className="h-8 w-16 bg-slate-100 animate-pulse rounded ml-auto" /></TableCell>
                </TableRow>
              ))
            ) : items.length === 0 ? (
              <TableRow><TableCell colSpan={8} className="text-center py-20 text-slate-400">No insurance details found</TableCell></TableRow>
            ) : (
              <>
                {sortedItems.map((item: any) => (
                  <TableRow key={item.insurance_code} className="hover:bg-slate-50/30 transition-colors border-b border-slate-50 h-16">
                    <TableCell className="font-medium pl-6">{item.insurance_code}</TableCell>
                    <TableCell className="font-semibold text-slate-900">{item.insurance_company_name}</TableCell>
                    <TableCell className="font-mono text-xs text-slate-700">{item.short_name || "—"}</TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-0.5">
                        <span>{item.policy_number || "—"}</span>
                        {item.policy_upload && (
                          <button
                            type="button"
                            onClick={() => window.open(item.policy_upload, "_blank")}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-800 hover:underline w-fit"
                            title="View uploaded policy document"
                          >
                            <FileText className="h-3 w-3" />
                            <span>View Policy</span>
                          </button>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>{formatDocDate(item.valid_upto)}</TableCell>
                    <TableCell>{item.sum_insured ? `₹${fmtAmount(item.sum_insured)}` : "—"}</TableCell>
                    <TableCell>
                      <Badge variant={item.status === 'Active' ? 'default' : 'secondary'} className={item.status === 'Active' ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200 border-none' : ''}>
                        {item.status}
                      </Badge>
{(item as any).has_pending_edit && <span className="ml-2"><PendingEditBadge item={item} master="insurance-details" label="Pending approval" /></span>}
                    </TableCell>
                    <TableCell className="text-right pr-6">
                      <div className="flex justify-end gap-2">
                        <Button variant="ghost" size="icon" onClick={() => openEditDialog(item)} className="h-8 w-8 text-blue-600 hover:bg-blue-50" disabled={!canEditActiveTab || Boolean((item as any).has_pending_edit)} title={!canEditActiveTab ? "View Only" : (item as any).has_pending_edit ? "Edit pending approval - it can be edited again once approved, rejected or withdrawn" : "Edit Insurance Detail"}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => { setDeletingItem(item); setIsDeleteDialogOpen(true); }} className="h-8 w-8 text-destructive hover:bg-red-50" disabled={!canEditExisting} title={!canEditExisting ? "Admin Only" : "Delete Insurance Detail"}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                <TableRow ref={endRef}>
                  <TableCell colSpan={8} className="p-0 h-12 border-none">
                    {isFetchingNext && <div className="flex items-center justify-center py-4 text-slate-400 text-xs">Loading more insurance details...</div>}
                  </TableCell>
                </TableRow>
              </>
            )}
          </TableBody>
        </MasterDataTable>
      </div>
    </div>
  )
}
