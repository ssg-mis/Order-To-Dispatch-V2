"use client"

import React from "react"
import { GroupNameLabel } from "@/components/ui/group-name-label"
import { TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table"
import { MasterDataTable } from "./MasterDataTable"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Pencil, Trash2, SortAsc, SortDesc, Eye } from "lucide-react"
import { PendingEditBadge } from "@/components/masters/PendingEditBadge"
import { PendingApprovalTable } from "@/components/masters/PendingApprovalTable"
import { fmtDate } from "@/lib/table-format"

// Master tab -> route segment of /master-pending/:master/:id/withdraw
const TAB_TO_MASTER: Record<string, string> = {
  ledger_groups: "ledger-groups",
  stock_groups: "stock-groups",
  units: "units",
  oil_tags: "oil-tags",
  departments: "departments",
  petrol_pumps: "petrol-pumps",
  bhada_rates: "bhada-rates",
  cd_rules: "cd-rules",
  tds_rules: "tds-rules",
  ledgers: "ledgers",
}


interface SimpleMasterTableProps {
  subTab: "active" | "pending"
  isLoading: boolean
  items: any[]
  sortedItems: any[]
  pendingItems: any[]
  sortState: { col: string; dir: "asc" | "desc" }
  toggleSort: (col: string, current: { col: string; dir: "asc" | "desc" }, setter: any) => void
  setSortState: any
  endRef?: (node?: Element | null) => void
  isFetchingNext?: boolean
  canEditActiveTab: boolean
  canEditExisting: boolean
  isReviewing?: boolean
  openEditDialog: (item: any) => void
  setDeletingItem: (item: any) => void
  setIsDeleteDialogOpen: (open: boolean) => void
  openApprovalModal?: (tab: string, item: any) => void
  setRejectDialogContext?: (context: { tab: string; id: any }) => void
  tabName: string
  codeKey: string
  nameKey: string
  codeLabel?: string
  nameLabel?: string
  renderCustomFields?: (item: any) => React.ReactNode
  renderCustomHeaders?: () => React.ReactNode
  renderCustomCells?: (item: any) => React.ReactNode
  renderMobileCustomFields?: (item: any) => React.ReactNode
  /** Row field holding a W.E.F. date; when set, a "W.E.F. Date" column is shown right after the code column. */
  wefKey?: string
}

const SortIcon = ({ col, sort }: { col: string; sort: { col: string; dir: "asc" | "desc" } }) => {
  if (sort.col !== col) return null
  return sort.dir === "asc" ? (
    <SortAsc className="inline h-3.5 w-3.5 ml-1 text-primary" />
  ) : (
    <SortDesc className="inline h-3.5 w-3.5 ml-1 text-primary" />
  )
}

export const SimpleMasterTable: React.FC<SimpleMasterTableProps> = ({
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
  tabName,
  codeKey,
  nameKey,
  codeLabel = "Code",
  nameLabel = "Name",
  renderCustomFields,
  renderCustomHeaders,
  renderCustomCells,
  renderMobileCustomFields,
  wefKey,
}) => {
  if (subTab === "pending") {
    return (
      <PendingApprovalTable
        pendingItems={pendingItems}
        tabName={tabName}
        isReviewing={isReviewing}
        openApprovalModal={openApprovalModal}
        setRejectDialogContext={setRejectDialogContext}
        codeLabel={codeLabel}
        getCode={(item) => item[codeKey]}
        nameLabel={nameLabel}
        getName={(item) => item[nameKey]}
        getRowKey={(item, i) => item.id ?? item[codeKey] ?? i}
        extraColumns={wefKey ? [{ key: wefKey, header: "W.E.F. Date", render: (item: any) => fmtDate(item[wefKey]) }] : undefined}
        customHeaders={renderCustomHeaders ? renderCustomHeaders() : undefined}
        customCells={renderCustomCells}
        customMobileFields={renderMobileCustomFields}
      />
    )
  }

  /* Active Records */
  return (
    <>
      {/* Mobile card view */}
      <div className="md:hidden">
        {isLoading && items.length === 0 ? (
          <div className="p-4 space-y-3">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="border border-slate-100 rounded-xl p-4 space-y-2 animate-pulse">
                <div className="h-4 w-32 bg-slate-200 rounded" />
                <div className="h-3 w-40 bg-slate-200 rounded" />
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="text-center py-16 text-slate-400">No records found</div>
        ) : (
          <div className="p-3 space-y-3 overflow-auto" style={{ maxHeight: 600 }}>
            {sortedItems.map((item) => (
              <div key={item[codeKey] || item.id} className="border border-slate-100 rounded-xl p-4 bg-white shadow-sm space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800 truncate"><GroupNameLabel name={item[nameKey]} /></p>
                    {item[codeKey] && <p className="text-xs text-slate-500">{item[codeKey]}</p>}
                    {wefKey && <p className="text-xs text-slate-500">W.E.F.: {fmtDate(item[wefKey])}</p>}
                    {renderMobileCustomFields && renderMobileCustomFields(item)}
                  </div>
                  <div className="flex gap-1 shrink-0">
                    {item.is_system ? (
                      <Button variant="ghost" size="icon" onClick={() => openEditDialog(item)} className="h-8 w-8 text-slate-500 hover:bg-slate-100" title="View (Primary is system-protected and read-only)">
                        <Eye className="h-4 w-4" />
                      </Button>
                    ) : (
                      <>
                        <Button variant="ghost" size="icon" onClick={() => openEditDialog(item)} className="h-8 w-8 text-blue-600 hover:bg-blue-50" disabled={!canEditActiveTab || Boolean((item as any).has_pending_edit)} title={!canEditActiveTab ? "View Only" : (item as any).has_pending_edit ? "Edit pending approval - it can be edited again once approved, rejected or withdrawn" : "Edit"}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => { setDeletingItem(item); setIsDeleteDialogOpen(true); }} className="h-8 w-8 text-destructive hover:bg-red-50" disabled={!canEditExisting} title={!canEditExisting ? "Admin Only" : "Delete"}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
                {renderCustomFields && renderCustomFields(item)}
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant={item.status === "Active" ? "default" : "secondary"} className={item.status === "Active" ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-200 border-none" : ""}>
                    {item.status || "Active"}
                  </Badge>
                  {item.is_system && <Badge variant="outline" className="border-slate-300 text-slate-600 bg-slate-50">Primary (system)</Badge>}
                  {(item as any).has_pending_edit && <PendingEditBadge item={item} master={TAB_TO_MASTER[tabName]} label="Pending approval" />}
                </div>
              </div>
            ))}
            {isFetchingNext && (
              <div className="flex items-center justify-center py-4 gap-2 text-slate-400 text-xs">
                <div className="h-1.5 w-1.5 bg-primary animate-bounce [animation-delay:-0.3s]" />
                <div className="h-1.5 w-1.5 bg-primary animate-bounce [animation-delay:-0.15s]" />
                <div className="h-1.5 w-1.5 bg-primary animate-bounce" />
                <span className="ml-2">Loading more...</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Desktop table */}
      <div className="hidden md:flex flex-col h-[600px]">
        <div className="flex-1 overflow-auto rounded-b-2xl">
          <MasterDataTable tableKey={`simple_${tabName}`} className="w-full caption-bottom text-sm">
            <TableHeader className="sticky top-0 z-20 bg-slate-50 shadow-sm">
              <TableRow className="hover:bg-transparent border-b">
                <TableHead className="pl-6 cursor-pointer select-none hover:bg-slate-100 transition-colors" onClick={() => toggleSort(codeKey, sortState, setSortState)}>
                  {codeLabel} <SortIcon col={codeKey} sort={sortState} />
                </TableHead>
                {wefKey && (
                  <TableHead className="cursor-pointer select-none hover:bg-slate-100 transition-colors" onClick={() => toggleSort(wefKey, sortState, setSortState)}>
                    W.E.F. Date <SortIcon col={wefKey} sort={sortState} />
                  </TableHead>
                )}
                <TableHead className="cursor-pointer select-none hover:bg-slate-100 transition-colors" onClick={() => toggleSort(nameKey, sortState, setSortState)}>
                  {nameLabel} <SortIcon col={nameKey} sort={sortState} />
                </TableHead>
                {renderCustomHeaders && renderCustomHeaders()}
                <TableHead className="cursor-pointer select-none hover:bg-slate-100 transition-colors" onClick={() => toggleSort("status", sortState, setSortState)}>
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
                    {wefKey && <TableCell><div className="h-4 w-20 bg-slate-200 animate-pulse rounded" /></TableCell>}
                    <TableCell><div className="h-4 w-32 bg-slate-200 animate-pulse rounded" /></TableCell>
                    <TableCell><div className="h-6 w-20 bg-slate-200 animate-pulse rounded-full" /></TableCell>
                    <TableCell className="pr-6"><div className="h-8 w-16 bg-slate-100 animate-pulse rounded ml-auto" /></TableCell>
                  </TableRow>
                ))
              ) : items.length === 0 ? (
                <TableRow><TableCell colSpan={7} className="text-center py-20 text-slate-400">No records found</TableCell></TableRow>
              ) : (
                <>
                  {sortedItems.map((item) => (
                    <TableRow key={item[codeKey] || item.id} className="hover:bg-slate-50/30 transition-colors border-b border-slate-50 h-16">
                      <TableCell className="font-medium pl-6">{item[codeKey] || "—"}</TableCell>
                      {wefKey && <TableCell className="text-slate-600">{fmtDate(item[wefKey])}</TableCell>}
                      <TableCell className="font-semibold text-slate-900">
                        <GroupNameLabel name={item[nameKey]} />
                        {item.is_system && <Badge variant="outline" className="ml-2 border-slate-300 text-slate-600 bg-slate-50">Primary</Badge>}
                      </TableCell>
                      {renderCustomCells && renderCustomCells(item)}
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Badge variant={item.status === "Active" ? "default" : "secondary"} className={item.status === "Active" ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-200 border-none" : ""}>
                            {item.status || "Active"}
                          </Badge>
                          {(item as any).has_pending_edit && <PendingEditBadge item={item} master={TAB_TO_MASTER[tabName]} label="Pending approval" />}
                        </div>
                      </TableCell>
                      <TableCell className="text-right pr-6">
                        {item.is_system ? (
                          <div className="flex justify-end gap-2">
                            <Button variant="ghost" size="icon" onClick={() => openEditDialog(item)} className="h-8 w-8 text-slate-500 hover:bg-slate-100" title="View (Primary is system-protected and read-only)">
                              <Eye className="h-4 w-4" />
                            </Button>
                          </div>
                        ) : (
                          <div className="flex justify-end gap-2">
                            <Button variant="ghost" size="icon" onClick={() => openEditDialog(item)} className="h-8 w-8 text-blue-600 hover:bg-blue-50" disabled={!canEditActiveTab || Boolean((item as any).has_pending_edit)} title={!canEditActiveTab ? "View Only" : (item as any).has_pending_edit ? "Edit pending approval - it can be edited again once approved, rejected or withdrawn" : "Edit"}>
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" onClick={() => { setDeletingItem(item); setIsDeleteDialogOpen(true); }} className="h-8 w-8 text-destructive hover:bg-red-50" disabled={!canEditExisting} title={!canEditExisting ? "Admin Only" : "Delete"}>
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                  {/* Infinite Scroll Sentinel */}
                  {endRef && (
                    <TableRow ref={endRef}>
                      <TableCell colSpan={6} className="p-0 h-12 border-none">
                        {isFetchingNext && (
                          <div className="flex items-center justify-center py-4 text-slate-400 bg-slate-50/20">
                            <div className="flex gap-1.5 items-center bg-white px-4 py-1.5 rounded-full shadow-sm border border-slate-100">
                              <div className="h-1.5 w-1.5 bg-primary animate-bounce [animation-delay:-0.3s]"></div>
                              <div className="h-1.5 w-1.5 bg-primary animate-bounce [animation-delay:-0.15s]"></div>
                              <div className="h-1.5 w-1.5 bg-primary animate-bounce"></div>
                              <span className="text-xs font-medium ml-2 text-slate-500">Loading more...</span>
                            </div>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  )}
                </>
              )}
            </TableBody>
          </MasterDataTable>
        </div>
      </div>
    </>
  )
}
