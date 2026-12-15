"use client"

import React from "react"
import { TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table"
import { MasterDataTable } from "./MasterDataTable"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Pencil, Trash2, SortAsc, SortDesc, Check, X } from "lucide-react"
import { fmtWeight } from "@/lib/weight-format"
import { useWeightDecimals } from "@/hooks/use-weight-decimals"
import { PendingEditBadge } from "@/components/masters/PendingEditBadge"
import { PendingApprovalTable } from "@/components/masters/PendingApprovalTable"

interface SkuDetailsMasterTableProps {
  subTab: "active" | "pending"
  isLoading: boolean
  items: any[]
  sortedItems: any[]
  pendingItems: any[]
  sortState: { col: string; dir: "asc" | "desc" }
  toggleSort: (col: string, current: { col: string; dir: "asc" | "desc" }, setter: any) => void
  setSortState: any
  endRef: (node?: Element | null) => void
  isFetchingNext: boolean
  canEditActiveTab: boolean
  canEditExisting: boolean
  isReviewing?: boolean
  openEditDialog: (item: any) => void
  setDeletingItem: (item: any) => void
  setIsDeleteDialogOpen: (open: boolean) => void
  openApprovalModal?: (tab: string, item: any) => void
  setRejectDialogContext?: (context: any) => void
}

const SortIcon = ({ col, sort }: { col: string; sort: { col: string; dir: "asc" | "desc" } }) => {
  if (sort.col !== col) return null
  return sort.dir === "asc" ? (
    <SortAsc className="inline h-3.5 w-3.5 ml-1 text-primary" />
  ) : (
    <SortDesc className="inline h-3.5 w-3.5 ml-1 text-primary" />
  )
}

export const SkuDetailsMasterTable: React.FC<SkuDetailsMasterTableProps> = ({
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
  const wd = useWeightDecimals()
  if (subTab === "pending") {
    const openingStockChanges = pendingItems.flatMap((item: any) =>
      Array.isArray(item.pending_opening_stock_details)
        ? item.pending_opening_stock_details.map((d: any) => ({ item, ...d }))
        : []
    )
    return (
      <PendingApprovalTable
        pendingItems={pendingItems}
        tabName="sku_details"
        isReviewing={isReviewing}
        openApprovalModal={openApprovalModal}
        setRejectDialogContext={setRejectDialogContext}
        codeLabel="SKU Code"
        getCode={(item) => item.sku_code}
        nameLabel="SKU Name"
        getName={(item) => item.sku_name}
        extraColumns={[
          { key: "main_uom", header: "Primary UOM", mobileFullWidth: true, render: (item) => item.main_uom || "—" },
        ]}
        afterTable={
          openingStockChanges.length > 0 ? (
            <div className="border-t border-slate-200 mt-4">
              <div className="px-6 py-3 bg-white flex items-center gap-2 border-b border-slate-100">
                <span className="text-sm font-bold text-slate-900">Pending Opening Stock Changes</span>
                <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-xs font-bold bg-amber-500 text-white">
                  {openingStockChanges.length}
                </span>
              </div>
              <table className="w-full caption-bottom text-sm">
                <TableHeader className="bg-amber-50">
                  <TableRow className="hover:bg-transparent border-b">
                    <TableHead className="pl-6">SKU</TableHead>
                    <TableHead>Depot</TableHead>
                    <TableHead>Current Qty</TableHead>
                    <TableHead>Requested Qty</TableHead>
                    <TableHead>Submitted By</TableHead>
                    <TableHead className="text-right pr-6">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {openingStockChanges.map((entry: any, idx: number) => (
                    <TableRow key={`${entry.item.id}-${entry.depo_name}-${idx}`} className="hover:bg-amber-50/30 border-b border-slate-50 h-14">
                      <TableCell className="pl-6 font-semibold text-slate-900">{entry.item.sku_name}</TableCell>
                      <TableCell>{entry.depo_name}</TableCell>
                      <TableCell className="text-slate-600">{entry.current_qty ?? 0}</TableCell>
                      <TableCell className="font-semibold text-amber-600">{entry.requested_qty}</TableCell>
                      <TableCell>{entry.submitted_by_name || entry.item.pending_edit_by_name || entry.item.created_by_name || "—"}</TableCell>
                      <TableCell className="text-right pr-6">
                        <div className="flex justify-end gap-2">
                          <Button
                            size="sm"
                            onClick={() => openApprovalModal && openApprovalModal("sku_details", entry.item)}
                            disabled={isReviewing}
                            className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white px-3 rounded-lg"
                          >
                            <Check className="h-3.5 w-3.5 mr-1" /> Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setRejectDialogContext && setRejectDialogContext({ tab: "sku_details", id: entry.item.id })}
                            disabled={isReviewing}
                            className="h-8 border-red-200 text-red-600 hover:bg-red-50 px-3 rounded-lg"
                          >
                            <X className="h-3.5 w-3.5 mr-1" /> Reject
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </table>
            </div>
          ) : null
        }
      />
    )
  }

  return (
    <>
      {/* Mobile card view */}
      <div className="md:hidden">
        {isLoading && items.length === 0 ? (
          <div className="p-4 space-y-3">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="border border-slate-100 rounded-xl p-4 space-y-2 animate-pulse">
                <div className="h-4 w-32 bg-slate-200 rounded" />
                <div className="h-3 w-48 bg-slate-200 rounded" />
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="text-center py-16 text-slate-400">No Finished Goods found</div>
        ) : (
          <div className="p-3 space-y-3 overflow-auto" style={{ maxHeight: 600 }}>
            {sortedItems.map((item) => (
              <div key={item.id} className="border border-slate-100 rounded-xl p-4 bg-white shadow-sm space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800 truncate">{item.sku_name}</p>
                    <p className="text-xs text-slate-500">{item.sku_code}</p>
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => openEditDialog(item)}
                      className="h-8 w-8 text-blue-600 hover:bg-blue-50"
                      disabled={!canEditActiveTab || Boolean((item as any).has_pending_edit)}
                      title={!canEditActiveTab ? "View Only" : (item as any).has_pending_edit ? "Edit pending approval - it can be edited again once approved, rejected or withdrawn" : "Edit"}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        setDeletingItem(item)
                        setIsDeleteDialogOpen(true)
                      }}
                      className="h-8 w-8 text-destructive hover:bg-red-50"
                      disabled={!canEditExisting}
                      title={!canEditExisting ? "Admin Only" : "Delete"}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-slate-500">
                  <div>
                    <span className="font-medium text-slate-600">Primary UOM: </span>
                    {item.main_uom}
                  </div>
                  <div>
                    <span className="font-medium text-slate-600">Additional UOM: </span>
                    {item.alternate_uom}
                  </div>
                  <div>
                    <span className="font-medium text-slate-600">Pack Wt: </span>
                    {fmtWeight(item.packing_weight, wd)}
                  </div>
                  <div>
                    <span className="font-medium text-slate-600">Gross Wt: </span>
                    {fmtWeight(item.gross_weight, wd)}
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge
                    variant={item.status === "Active" ? "default" : "secondary"}
                    className={item.status === "Active" ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-200 border-none" : ""}
                  >
                    {item.status}
                  </Badge>
                  {(item as any).has_pending_edit && <PendingEditBadge item={item} master={"sku-details"} label="Pending approval" />}
                </div>
              </div>
            ))}
            {isFetchingNext && (
              <div className="flex items-center justify-center py-4 gap-2 text-slate-400 text-xs">
                <div className="h-1.5 w-1.5 bg-primary animate-bounce [animation-delay:-0.3s]" />
                <div className="h-1.5 w-1.5 bg-primary animate-bounce [animation-delay:-0.15s]" />
                <div className="h-1.5 w-1.5 bg-primary animate-bounce" />
                <span className="ml-2">Loading more Finished Goods...</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Desktop table */}
      <div className="hidden md:flex flex-col h-[600px]">
        <div className="flex-1 overflow-auto rounded-b-2xl">
          <MasterDataTable tableKey="sku_details" className="w-full caption-bottom text-sm">
            <TableHeader className="sticky top-0 z-20 bg-slate-50 shadow-sm">
              <TableRow className="hover:bg-transparent border-b">
                <TableHead
                  className="pl-6 cursor-pointer select-none hover:bg-slate-100 transition-colors"
                  onClick={() => toggleSort("sku_code", sortState, setSortState)}
                >
                  ID <SortIcon col="sku_code" sort={sortState} />
                </TableHead>
                <TableHead
                  className="cursor-pointer select-none hover:bg-slate-100 transition-colors"
                  onClick={() => toggleSort("sku_name", sortState, setSortState)}
                >
                  Finished Goods Name <SortIcon col="sku_name" sort={sortState} />
                </TableHead>
                <TableHead
                  className="cursor-pointer select-none hover:bg-slate-100 transition-colors"
                  onClick={() => toggleSort("main_uom", sortState, setSortState)}
                >
                  Primary UOM <SortIcon col="main_uom" sort={sortState} />
                </TableHead>
                <TableHead
                  className="cursor-pointer select-none hover:bg-slate-100 transition-colors"
                  onClick={() => toggleSort("alternate_uom", sortState, setSortState)}
                >
                  Additional UOM <SortIcon col="alternate_uom" sort={sortState} />
                </TableHead>
                <TableHead
                  className="cursor-pointer select-none hover:bg-slate-100 transition-colors"
                  onClick={() => toggleSort("packing_weight", sortState, setSortState)}
                >
                  Packing Wt <SortIcon col="packing_weight" sort={sortState} />
                </TableHead>
                <TableHead
                  className="cursor-pointer select-none hover:bg-slate-100 transition-colors"
                  onClick={() => toggleSort("gross_weight", sortState, setSortState)}
                >
                  Gross Wt <SortIcon col="gross_weight" sort={sortState} />
                </TableHead>
                <TableHead
                  className="cursor-pointer select-none hover:bg-slate-100 transition-colors"
                  onClick={() => toggleSort("status", sortState, setSortState)}
                >
                  Status <SortIcon col="status" sort={sortState} />
                </TableHead>
                <TableHead className="text-right pr-6">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && items.length === 0 ? (
                [...Array(8)].map((_, i) => (
                  <TableRow key={i} className="opacity-40 border-b border-slate-50 h-16">
                    <TableCell className="pl-6">
                      <div className="h-4 w-16 bg-slate-200 animate-pulse rounded" />
                    </TableCell>
                    <TableCell>
                      <div className="h-4 w-40 bg-slate-200 animate-pulse rounded" />
                    </TableCell>
                    <TableCell>
                      <div className="h-4 w-12 bg-slate-200 animate-pulse rounded" />
                    </TableCell>
                    <TableCell>
                      <div className="h-4 w-12 bg-slate-200 animate-pulse rounded" />
                    </TableCell>
                    <TableCell>
                      <div className="h-4 w-16 bg-slate-200 animate-pulse rounded" />
                    </TableCell>
                    <TableCell>
                      <div className="h-4 w-16 bg-slate-200 animate-pulse rounded" />
                    </TableCell>
                    <TableCell>
                      <div className="h-6 w-20 bg-slate-200 animate-pulse rounded-full" />
                    </TableCell>
                    <TableCell className="pr-6">
                      <div className="h-8 w-16 bg-slate-100 animate-pulse rounded ml-auto" />
                    </TableCell>
                  </TableRow>
                ))
              ) : items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-20 text-slate-400">
                    No Finished Goods found
                  </TableCell>
                </TableRow>
              ) : (
                <>
                  {sortedItems.map((item) => (
                    <TableRow key={item.id} className="hover:bg-slate-50/30 transition-colors border-b border-slate-50 h-16">
                      <TableCell className="font-semibold text-slate-900 pl-6">{item.sku_code}</TableCell>
                      <TableCell className="text-slate-700">{item.sku_name}</TableCell>
                      <TableCell className="text-slate-600">{item.main_uom}</TableCell>
                      <TableCell className="text-slate-600">{item.alternate_uom}</TableCell>
                      <TableCell className="text-slate-600 font-medium">{fmtWeight(item.packing_weight, wd)}</TableCell>
                      <TableCell className="text-slate-600 font-medium">{fmtWeight(item.gross_weight, wd)}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Badge
                            variant={item.status === "Active" ? "default" : "secondary"}
                            className={item.status === "Active" ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-200 border-none" : ""}
                          >
                            {item.status}
                          </Badge>
                          {(item as any).has_pending_edit && <PendingEditBadge item={item} master={"sku-details"} label="Pending approval" />}
                        </div>
                      </TableCell>
                      <TableCell className="text-right pr-6">
                        <div className="flex justify-end gap-2">
                                <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => openEditDialog(item)}
                            className="h-8 w-8 text-blue-600 hover:bg-blue-50"
                            disabled={!canEditActiveTab || Boolean((item as any).has_pending_edit)}
                            title={!canEditActiveTab ? "View Only" : (item as any).has_pending_edit ? "Edit pending approval - it can be edited again once approved, rejected or withdrawn" : "Edit Finished Good"}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => {
                              setDeletingItem(item)
                              setIsDeleteDialogOpen(true)
                            }}
                            className="h-8 w-8 text-destructive hover:bg-red-50"
                            disabled={!canEditExisting}
                            title={!canEditExisting ? "Admin Only" : "Delete Finished Good"}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {/* Infinite Scroll Sentinel */}
                  <TableRow ref={endRef}>
                    <TableCell colSpan={8} className="p-0 h-12 border-none">
                      {isFetchingNext && (
                        <div className="flex items-center justify-center py-4 text-slate-400 bg-slate-50/20">
                          <div className="flex gap-1.5 items-center bg-white px-4 py-1.5 rounded-full shadow-sm border border-slate-100">
                            <div className="h-1.5 w-1.5 bg-primary animate-bounce [animation-delay:-0.3s]"></div>
                            <div className="h-1.5 w-1.5 bg-primary animate-bounce [animation-delay:-0.15s]"></div>
                            <div className="h-1.5 w-1.5 bg-primary animate-bounce"></div>
                            <span className="text-xs font-medium ml-2 text-slate-500">Loading more Finished Goods...</span>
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
