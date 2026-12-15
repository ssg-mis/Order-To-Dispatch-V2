"use client"

import React from "react"
import { TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table"
import { MasterDataTable } from "./MasterDataTable"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Pencil, Trash2, Eye, SortAsc, SortDesc } from "lucide-react"
import { Salesperson } from "../types"
import { PendingEditBadge } from "@/components/masters/PendingEditBadge"
import { PendingApprovalTable } from "@/components/masters/PendingApprovalTable"

interface SalespersonMasterTableProps {
  salespersonSubTab: "active" | "pending"
  isSalespersonLoading: boolean
  salespersons: Salesperson[]
  sortedSalespersons: Salesperson[]
  pendingSalespersons: any[]
  salespersonSort: { col: string; dir: "asc" | "desc" }
  toggleSort: (col: string, current: { col: string; dir: "asc" | "desc" }, setter: any) => void
  setSalespersonSort: any
  salespersonEndRef: (node?: Element | null) => void
  isFetchingNextSalesperson: boolean
  canEditActiveTab: boolean
  canEditExisting: boolean
  isReviewing: boolean
  openEditDialog: (item: Salesperson) => void
  setDeletingItem: (item: Salesperson) => void
  setIsDeleteDialogOpen: (open: boolean) => void
  openApprovalModal: (tab: string, item: any) => void
  setRejectDialogContext: (context: { tab: string; id: any }) => void
}

const SortIcon = ({ col, sort }: { col: string; sort: { col: string; dir: "asc" | "desc" } }) => {
  if (sort.col !== col) return null
  return sort.dir === "asc" ? (
    <SortAsc className="inline h-3.5 w-3.5 ml-1 text-primary" />
  ) : (
    <SortDesc className="inline h-3.5 w-3.5 ml-1 text-primary" />
  )
}

export const SalespersonMasterTable: React.FC<SalespersonMasterTableProps> = ({
  salespersonSubTab,
  isSalespersonLoading,
  salespersons,
  sortedSalespersons,
  pendingSalespersons,
  salespersonSort,
  toggleSort,
  setSalespersonSort,
  salespersonEndRef,
  isFetchingNextSalesperson,
  canEditActiveTab,
  canEditExisting,
  isReviewing,
  openEditDialog,
  setDeletingItem,
  setIsDeleteDialogOpen,
  openApprovalModal,
  setRejectDialogContext,
}) => {
  if (salespersonSubTab === "pending") {
    return (
      <PendingApprovalTable
        pendingItems={pendingSalespersons}
        tabName="salespersons"
        isReviewing={isReviewing}
        openApprovalModal={openApprovalModal}
        setRejectDialogContext={setRejectDialogContext}
        codeLabel="ID"
        getCode={(item) => item.broker_id}
        nameLabel="Name"
        getName={(item) => item.salesman_name}
        getRowKey={(item, i) => item.id ?? item.broker_id ?? i}
        extraColumns={[
          { key: "depot", header: "Depot", mobileFullWidth: true, render: (item) => item.depot_name || "—" },
          { key: "mobile", header: "Mobile", mobileFullWidth: true, render: (item) => item.mobile_no || "—" },
        ]}
      />
    )
  }

  /* Active Records */
  return (
    <>
      {/* Mobile card view */}
      <div className="md:hidden">
        {isSalespersonLoading && salespersons.length === 0 ? (
          <div className="p-4 space-y-3">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="border border-slate-100 rounded-xl p-4 space-y-2 animate-pulse">
                <div className="h-4 w-32 bg-slate-200 rounded" />
                <div className="h-3 w-40 bg-slate-200 rounded" />
              </div>
            ))}
          </div>
        ) : salespersons.length === 0 ? (
          <div className="text-center py-16 text-slate-400">No salespersons found</div>
        ) : (
          <div className="p-3 space-y-3 overflow-auto" style={{ maxHeight: 600 }}>
            {sortedSalespersons.map((item) => (
              <div key={item.broker_id} className="border border-slate-100 rounded-xl p-4 bg-white shadow-sm space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800 truncate">{item.salesman_name}</p>
                    <p className="text-xs text-slate-500">{item.broker_id}</p>
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <Button variant="ghost" size="icon" onClick={() => openEditDialog(item)} className="h-8 w-8 text-blue-600 hover:bg-blue-50" disabled={!canEditActiveTab || Boolean((item as any).has_pending_edit)} title={!canEditActiveTab ? "View Only" : (item as any).has_pending_edit ? "Edit pending approval - it can be edited again once approved, rejected or withdrawn" : "Edit"}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" onClick={() => { setDeletingItem(item); setIsDeleteDialogOpen(true); }} className="h-8 w-8 text-destructive hover:bg-red-50" disabled={!canEditExisting} title={!canEditExisting ? "Admin Only" : "Delete"}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                <div className="text-xs text-slate-500 space-y-0.5">
                  <div>
                    <span className="font-medium text-slate-600">Mobile: </span>
                    {item.mobile_no || "—"}
                  </div>
                  <div>
                    <span className="font-medium text-slate-600">Email: </span>
                    {item.email_id || "—"}
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant={item.status === "Active" ? "default" : "secondary"} className={item.status === "Active" ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-200 border-none" : ""}>
                    {item.status}
                  </Badge>
                  {(item as any).has_pending_edit && <PendingEditBadge item={item} master={"salespersons"} label="Pending approval" />}
                </div>
              </div>
            ))}
            {isFetchingNextSalesperson && (
              <div className="flex items-center justify-center py-4 gap-2 text-slate-400 text-xs">
                <div className="h-1.5 w-1.5 bg-primary animate-bounce [animation-delay:-0.3s]" />
                <div className="h-1.5 w-1.5 bg-primary animate-bounce [animation-delay:-0.15s]" />
                <div className="h-1.5 w-1.5 bg-primary animate-bounce" />
                <span className="ml-2">Loading more salespersons...</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Desktop table */}
      <div className="hidden md:flex flex-col h-[600px]">
        <div className="flex-1 overflow-auto rounded-b-2xl">
          <MasterDataTable tableKey="salespersons" className="w-full caption-bottom text-sm">
            <TableHeader className="sticky top-0 z-20 bg-slate-50 shadow-sm">
              <TableRow className="hover:bg-transparent border-b">
                <TableHead className="pl-6 cursor-pointer select-none hover:bg-slate-100 transition-colors" onClick={() => toggleSort("broker_id", salespersonSort, setSalespersonSort)}>
                  ID <SortIcon col="broker_id" sort={salespersonSort} />
                </TableHead>
                <TableHead className="cursor-pointer select-none hover:bg-slate-100 transition-colors" onClick={() => toggleSort("salesman_name", salespersonSort, setSalespersonSort)}>
                  Salesperson Name <SortIcon col="salesman_name" sort={salespersonSort} />
                </TableHead>
                <TableHead className="cursor-pointer select-none hover:bg-slate-100 transition-colors" onClick={() => toggleSort("mobile_no", salespersonSort, setSalespersonSort)}>
                  Contact (Mobile/Email) <SortIcon col="mobile_no" sort={salespersonSort} />
                </TableHead>
                <TableHead className="cursor-pointer select-none hover:bg-slate-100 transition-colors" onClick={() => toggleSort("status", salespersonSort, setSalespersonSort)}>
                  Status <SortIcon col="status" sort={salespersonSort} />
                </TableHead>
                <TableHead className="text-right pr-6">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isSalespersonLoading && salespersons.length === 0 ? (
                [...Array(8)].map((_, i) => (
                  <TableRow key={i} className="opacity-40 border-b border-slate-50 h-16">
                    <TableCell className="pl-6"><div className="h-4 w-16 bg-slate-200 animate-pulse rounded" /></TableCell>
                    <TableCell><div className="h-4 w-32 bg-slate-200 animate-pulse rounded" /></TableCell>
                    <TableCell><div className="h-8 w-40 bg-slate-200 animate-pulse rounded" /></TableCell>
                    <TableCell><div className="h-6 w-20 bg-slate-200 animate-pulse rounded-full" /></TableCell>
                    <TableCell className="pr-6"><div className="h-8 w-16 bg-slate-100 animate-pulse rounded ml-auto" /></TableCell>
                  </TableRow>
                ))
              ) : salespersons.length === 0 ? (
                <TableRow><TableCell colSpan={5} className="text-center py-20 text-slate-400">No salespersons found</TableCell></TableRow>
              ) : (
                <>
                  {sortedSalespersons.map((item) => (
                    <TableRow key={item.broker_id} className="hover:bg-slate-50/30 transition-colors border-b border-slate-50 h-16">
                      <TableCell className="font-medium pl-6">{item.broker_id}</TableCell>
                      <TableCell className="font-semibold text-slate-900">{item.salesman_name}</TableCell>
                      <TableCell>
                        <div className="text-sm">
                          <p className="text-slate-600 font-medium">{item.mobile_no || "—"}</p>
                          <p className="text-slate-400 text-xs">{item.email_id || "—"}</p>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Badge variant={item.status === "Active" ? "default" : "secondary"} className={item.status === "Active" ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-200 border-none" : ""}>
                            {item.status}
                          </Badge>
                          {(item as any).has_pending_edit && <PendingEditBadge item={item} master={"salespersons"} label="Pending approval" />}
                        </div>
                      </TableCell>
                      <TableCell className="text-right pr-6">
                        <div className="flex justify-end gap-2">
                          <Button variant="ghost" size="icon" onClick={() => openEditDialog(item)} className="h-8 w-8 text-blue-600 hover:bg-blue-50" disabled={!canEditActiveTab || Boolean((item as any).has_pending_edit)} title={!canEditActiveTab ? "View Only" : (item as any).has_pending_edit ? "Edit pending approval - it can be edited again once approved, rejected or withdrawn" : "Edit Salesperson"}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="icon" onClick={() => { setDeletingItem(item); setIsDeleteDialogOpen(true); }} className="h-8 w-8 text-destructive hover:bg-red-50" disabled={!canEditExisting} title={!canEditExisting ? "Admin Only" : "Delete Salesperson"}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {/* Infinite Scroll Sentinel */}
                  <TableRow ref={salespersonEndRef}>
                    <TableCell colSpan={5} className="p-0 h-12 border-none">
                      {isFetchingNextSalesperson && (
                        <div className="flex items-center justify-center py-4 text-slate-400 bg-slate-50/20">
                          <div className="flex gap-1.5 items-center bg-white px-4 py-1.5 rounded-full shadow-sm border border-slate-100">
                            <div className="h-1.5 w-1.5 bg-primary animate-bounce [animation-delay:-0.3s]"></div>
                            <div className="h-1.5 w-1.5 bg-primary animate-bounce [animation-delay:-0.15s]"></div>
                            <div className="h-1.5 w-1.5 bg-primary animate-bounce"></div>
                            <span className="text-xs font-medium ml-2 text-slate-500">Loading more salespersons...</span>
                          </div>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                </>
              )}
            </TableBody>
          </MasterDataTable>
        </div>
      </div>
    </>
  )
}
