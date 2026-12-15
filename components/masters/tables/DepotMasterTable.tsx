"use client"

import React from "react"
import { TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table"
import { MasterDataTable } from "./MasterDataTable"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Pencil, Trash2, Eye, SortAsc, SortDesc } from "lucide-react"
import { Depot } from "../types"
import { PendingEditBadge } from "@/components/masters/PendingEditBadge"
import { PendingApprovalTable } from "@/components/masters/PendingApprovalTable"

interface DepotMasterTableProps {
  depotSubTab: "active" | "pending"
  isDepotLoading: boolean
  depots: Depot[]
  sortedDepots: Depot[]
  pendingDepots: any[]
  depotSort: { col: string; dir: "asc" | "desc" }
  toggleSort: (col: string, current: { col: string; dir: "asc" | "desc" }, setter: any) => void
  setDepotSort: any
  depotEndRef: (node?: Element | null) => void
  isFetchingNextDepot: boolean
  canEditActiveTab: boolean
  canEditExisting: boolean
  isReviewing: boolean
  openEditDialog: (item: Depot) => void
  setDeletingItem: (item: Depot) => void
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

export const DepotMasterTable: React.FC<DepotMasterTableProps> = ({
  depotSubTab,
  isDepotLoading,
  depots,
  sortedDepots,
  pendingDepots,
  depotSort,
  toggleSort,
  setDepotSort,
  depotEndRef,
  isFetchingNextDepot,
  canEditActiveTab,
  canEditExisting,
  isReviewing,
  openEditDialog,
  setDeletingItem,
  setIsDeleteDialogOpen,
  openApprovalModal,
  setRejectDialogContext,
}) => {
  if (depotSubTab === "pending") {
    return (
      <PendingApprovalTable
        pendingItems={pendingDepots}
        tabName="depots"
        isReviewing={isReviewing}
        openApprovalModal={openApprovalModal}
        setRejectDialogContext={setRejectDialogContext}
        codeLabel="ID"
        getCode={(item) => item.depot_id}
        nameLabel="Depot Name"
        getName={(item) => item.depot_name}
        getRowKey={(item, i) => item.id ?? item.depot_id ?? i}
        extraColumns={[
          {
            key: "state",
            header: "State",
            mobileFullWidth: true,
            render: (item) => item.state || "—",
          },
        ]}
      />
    )
  }

  /* Active Records */
  return (
    <>
      {/* Mobile card view */}
      <div className="md:hidden">
        {isDepotLoading && depots.length === 0 ? (
          <div className="p-4 space-y-3">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="border border-slate-100 rounded-xl p-4 space-y-2 animate-pulse">
                <div className="h-4 w-32 bg-slate-200 rounded" />
                <div className="h-3 w-48 bg-slate-200 rounded" />
              </div>
            ))}
          </div>
        ) : depots.length === 0 ? (
          <div className="text-center py-16 text-slate-400">No depots found</div>
        ) : (
          <div className="p-3 space-y-3 overflow-auto" style={{ maxHeight: 600 }}>
            {sortedDepots.map((item) => (
              <div key={item.depot_id} className="border border-slate-100 rounded-xl p-4 bg-white shadow-sm space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800 truncate">{item.depot_name}</p>
                    <p className="text-xs text-slate-500">{item.depot_id}</p>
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
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-slate-500">
                  <div className="col-span-2">
                    <span className="font-medium text-slate-600">Address: </span>
                    {item.depot_address || "—"}
                  </div>
                  <div>
                    <span className="font-medium text-slate-600">State: </span>
                    {item.state || "—"}
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant={item.status === "Active" ? "default" : "secondary"} className={item.status === "Active" ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-200 border-none" : ""}>
                    {item.status}
                  </Badge>
                  {(item as any).has_pending_edit && <PendingEditBadge item={item} master={"depots"} label="Pending approval" />}
                </div>
              </div>
            ))}
            {isFetchingNextDepot && (
              <div className="flex items-center justify-center py-4 gap-2 text-slate-400 text-xs">
                <div className="h-1.5 w-1.5 bg-primary animate-bounce [animation-delay:-0.3s]" />
                <div className="h-1.5 w-1.5 bg-primary animate-bounce [animation-delay:-0.15s]" />
                <div className="h-1.5 w-1.5 bg-primary animate-bounce" />
                <span className="ml-2">Loading more depots...</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Desktop table */}
      <div className="hidden md:flex flex-col h-[600px]">
        <div className="flex-1 overflow-auto rounded-b-2xl">
          <MasterDataTable tableKey="depots" className="w-full caption-bottom text-sm">
            <TableHeader className="sticky top-0 z-20 bg-slate-50 shadow-sm">
              <TableRow className="hover:bg-transparent border-b">
                <TableHead className="pl-6 cursor-pointer select-none hover:bg-slate-100 transition-colors" onClick={() => toggleSort("depot_id", depotSort, setDepotSort)}>
                  ID <SortIcon col="depot_id" sort={depotSort} />
                </TableHead>
                <TableHead className="cursor-pointer select-none hover:bg-slate-100 transition-colors" onClick={() => toggleSort("depot_name", depotSort, setDepotSort)}>
                  Depot Name <SortIcon col="depot_name" sort={depotSort} />
                </TableHead>
                <TableHead className="cursor-pointer select-none hover:bg-slate-100 transition-colors" onClick={() => toggleSort("depot_address", depotSort, setDepotSort)}>
                  Address <SortIcon col="depot_address" sort={depotSort} />
                </TableHead>
                <TableHead className="cursor-pointer select-none hover:bg-slate-100 transition-colors" onClick={() => toggleSort("state", depotSort, setDepotSort)}>
                  State <SortIcon col="state" sort={depotSort} />
                </TableHead>
                <TableHead className="cursor-pointer select-none hover:bg-slate-100 transition-colors" onClick={() => toggleSort("status", depotSort, setDepotSort)}>
                  Status <SortIcon col="status" sort={depotSort} />
                </TableHead>
                <TableHead className="text-right pr-6">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isDepotLoading && depots.length === 0 ? (
                [...Array(8)].map((_, i) => (
                  <TableRow key={i} className="opacity-40 border-b border-slate-50 h-16">
                    <TableCell className="pl-6"><div className="h-4 w-16 bg-slate-200 animate-pulse rounded" /></TableCell>
                    <TableCell><div className="h-4 w-32 bg-slate-200 animate-pulse rounded" /></TableCell>
                    <TableCell><div className="h-4 w-48 bg-slate-200 animate-pulse rounded" /></TableCell>
                    <TableCell><div className="h-4 w-24 bg-slate-200 animate-pulse rounded" /></TableCell>
                    <TableCell><div className="h-4 w-28 bg-slate-200 animate-pulse rounded" /></TableCell>
                    <TableCell><div className="h-6 w-20 bg-slate-200 animate-pulse rounded-full" /></TableCell>
                    <TableCell className="pr-6"><div className="h-8 w-16 bg-slate-100 animate-pulse rounded ml-auto" /></TableCell>
                  </TableRow>
                ))
              ) : depots.length === 0 ? (
                <TableRow><TableCell colSpan={6} className="text-center py-20 text-slate-400">No depots found</TableCell></TableRow>
              ) : (
                <>
                  {sortedDepots.map((item) => (
                    <TableRow key={item.depot_id} className="hover:bg-slate-50/30 transition-colors border-b border-slate-50 h-16">
                      <TableCell className="font-medium pl-6">{item.depot_id}</TableCell>
                      <TableCell className="font-semibold text-slate-900">{item.depot_name}</TableCell>
                      <TableCell className="max-w-xs truncate text-slate-600">{item.depot_address || "—"}</TableCell>
                      <TableCell className="text-slate-600">{item.state || "—"}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Badge variant={item.status === "Active" ? "default" : "secondary"} className={item.status === "Active" ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-200 border-none" : ""}>
                            {item.status}
                          </Badge>
                          {(item as any).has_pending_edit && <PendingEditBadge item={item} master={"depots"} label="Pending approval" />}
                        </div>
                      </TableCell>
                      <TableCell className="text-right pr-6">
                        <div className="flex justify-end gap-2">
                          <Button variant="ghost" size="icon" onClick={() => openEditDialog(item)} className="h-8 w-8 text-blue-600 hover:bg-blue-50" disabled={!canEditActiveTab || Boolean((item as any).has_pending_edit)} title={!canEditActiveTab ? "View Only" : (item as any).has_pending_edit ? "Edit pending approval - it can be edited again once approved, rejected or withdrawn" : "Edit Depot"}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="icon" onClick={() => { setDeletingItem(item); setIsDeleteDialogOpen(true); }} className="h-8 w-8 text-destructive hover:bg-red-50" disabled={!canEditExisting} title={!canEditExisting ? "Admin Only" : "Delete Depot"}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {/* Infinite Scroll Sentinel */}
                  <TableRow ref={depotEndRef}>
                    <TableCell colSpan={6} className="p-0 h-12 border-none">
                      {isFetchingNextDepot && (
                        <div className="flex items-center justify-center py-4 text-slate-400 bg-slate-50/20">
                          <div className="flex gap-1.5 items-center bg-white px-4 py-1.5 rounded-full shadow-sm border border-slate-100">
                            <div className="h-1.5 w-1.5 bg-primary animate-bounce [animation-delay:-0.3s]"></div>
                            <div className="h-1.5 w-1.5 bg-primary animate-bounce [animation-delay:-0.15s]"></div>
                            <div className="h-1.5 w-1.5 bg-primary animate-bounce"></div>
                            <span className="text-xs font-medium ml-2 text-slate-500">Loading more depots...</span>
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
