"use client"

import React from "react"
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { MasterDataTable } from "./MasterDataTable"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Pencil, Trash2, ArrowUp, ArrowDown, ArrowUpDown } from "lucide-react"
import { fmtAmount } from "@/lib/table-format"
import { PendingEditBadge } from "@/components/masters/PendingEditBadge"
import { PendingApprovalTable } from "@/components/masters/PendingApprovalTable"

interface TdsRuleMasterTableProps {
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

export const TdsRuleMasterTable: React.FC<TdsRuleMasterTableProps> = ({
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
        tabName="tds_rules"
        isReviewing={isReviewing}
        openApprovalModal={openApprovalModal}
        setRejectDialogContext={setRejectDialogContext}
        codeLabel="Code"
        getCode={(item) => item.tds_rule_code}
        nameLabel="Name"
        getName={(item) => item.name || "—"}
        getRowKey={(item, i) => item.id ?? item.tds_rule_code ?? i}
      />
    )
  }

  return (
    <div className="flex flex-col h-[600px]">
      <div className="flex-1 overflow-auto rounded-b-2xl">
        <MasterDataTable tableKey="tds_rules" className="w-full caption-bottom text-sm">
          <TableHeader className="sticky top-0 z-20 bg-slate-50 shadow-sm">
            <TableRow className="hover:bg-transparent border-b">
              <TableHead className="pl-6 cursor-pointer select-none hover:bg-slate-100 transition-colors" onClick={() => toggleSort('tds_rule_code', sortState, setSortState)}>
                Code <SortIcon col="tds_rule_code" sort={sortState} />
              </TableHead>
              <TableHead className="cursor-pointer select-none hover:bg-slate-100 transition-colors" onClick={() => toggleSort('name', sortState, setSortState)}>
                Name <SortIcon col="name" sort={sortState} />
              </TableHead>
              <TableHead>Guiding Rule</TableHead>
              <TableHead>Threshold</TableHead>
              <TableHead>Rate</TableHead>
              <TableHead>Applicable On</TableHead>
              <TableHead>WEF Date</TableHead>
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
                  <TableCell><div className="h-4 w-24 bg-slate-200 animate-pulse rounded" /></TableCell>
                  <TableCell><div className="h-4 w-20 bg-slate-200 animate-pulse rounded" /></TableCell>
                  <TableCell><div className="h-4 w-12 bg-slate-200 animate-pulse rounded" /></TableCell>
                  <TableCell><div className="h-4 w-28 bg-slate-200 animate-pulse rounded" /></TableCell>
                  <TableCell><div className="h-4 w-20 bg-slate-200 animate-pulse rounded" /></TableCell>
                  <TableCell><div className="h-6 w-20 bg-slate-200 animate-pulse rounded-full" /></TableCell>
                  <TableCell className="pr-6"><div className="h-8 w-16 bg-slate-100 animate-pulse rounded ml-auto" /></TableCell>
                </TableRow>
              ))
            ) : items.length === 0 ? (
              <TableRow><TableCell colSpan={9} className="text-center py-20 text-slate-400">No TDS rules found</TableCell></TableRow>
            ) : (
              <>
                {sortedItems.map((item: any) => (
                  <TableRow key={item.tds_rule_code} className="hover:bg-slate-50/30 transition-colors border-b border-slate-50 h-16">
                    <TableCell className="font-medium pl-6">{item.tds_rule_code}</TableCell>
                    <TableCell className="font-semibold text-slate-900">{item.name || "—"}</TableCell>
                    <TableCell>{item.guiding_rule || "—"}</TableCell>
                    <TableCell>{item.threshold_limit != null && item.threshold_limit !== '' ? `₹${fmtAmount(item.threshold_limit)}` : "—"}</TableCell>
                    <TableCell>{item.rate != null && item.rate !== '' ? `${item.rate}%` : "—"}</TableCell>
                    <TableCell><Badge variant="outline" className="bg-slate-50 text-slate-700 text-xs font-medium">{item.applicable_amount_type || "Amount Exceeding Threshold"}</Badge></TableCell>
                    <TableCell className="text-xs text-slate-600">{item.wef_date ? new Date(item.wef_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : "—"}</TableCell>
                    <TableCell>
                      <Badge variant={item.status === 'Active' ? 'default' : 'secondary'} className={item.status === 'Active' ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200 border-none' : ''}>
                        {item.status}
                      </Badge>
{(item as any).has_pending_edit && <span className="ml-2"><PendingEditBadge item={item} master="tds-rules" label="Pending approval" /></span>}
                    </TableCell>
                    <TableCell className="text-right pr-6">
                      <div className="flex justify-end gap-2">
                        <Button variant="ghost" size="icon" onClick={() => openEditDialog(item)} className="h-8 w-8 text-blue-600 hover:bg-blue-50" disabled={!canEditActiveTab || Boolean((item as any).has_pending_edit)} title={!canEditActiveTab ? "View Only" : (item as any).has_pending_edit ? "Edit pending approval - it can be edited again once approved, rejected or withdrawn" : "Edit TDS Rule"}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => { setDeletingItem(item); setIsDeleteDialogOpen(true); }} className="h-8 w-8 text-destructive hover:bg-red-50" disabled={!canEditExisting} title={!canEditExisting ? "Admin Only" : "Delete TDS Rule"}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                <TableRow ref={endRef}>
                  <TableCell colSpan={9} className="p-0 h-12 border-none">
                    {isFetchingNext && <div className="flex items-center justify-center py-4 text-slate-400 text-xs">Loading more TDS rules...</div>}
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
