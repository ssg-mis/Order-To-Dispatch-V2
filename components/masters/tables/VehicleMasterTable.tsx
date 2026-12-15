"use client"

import React from "react"
import { TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table"
import { MasterDataTable } from "./MasterDataTable"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Pencil, Trash2, ArrowUpDown, ArrowUp, ArrowDown } from "lucide-react"
import { PendingEditBadge } from "@/components/masters/PendingEditBadge"
import { PendingApprovalTable } from "@/components/masters/PendingApprovalTable"

interface VehicleMasterTableProps {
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
  formatDocDate: (dateStr?: string) => string
  renderDocCell: (expiry?: string, image?: string, type?: string) => React.ReactNode
}

const SortIcon = ({ col, sort }: { col: string; sort: { col: string; dir: "asc" | "desc" } }) => {
  if (sort.col !== col) return <ArrowUpDown className="inline h-3.5 w-3.5 ml-1 text-slate-400" />
  return sort.dir === "asc" ? (
    <ArrowUp className="inline h-3.5 w-3.5 ml-1 text-blue-600" />
  ) : (
    <ArrowDown className="inline h-3.5 w-3.5 ml-1 text-blue-600" />
  )
}

export const VehicleMasterTable: React.FC<VehicleMasterTableProps> = ({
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
  formatDocDate,
  renderDocCell,
}) => {
  if (subTab === "pending") {
    return (
      <PendingApprovalTable
        pendingItems={pendingItems}
        tabName="vehicle_master"
        isReviewing={isReviewing}
        openApprovalModal={openApprovalModal}
        setRejectDialogContext={setRejectDialogContext}
        codeLabel="Vehicle ID"
        getCode={(item) => item.vehicle_master_id}
        nameLabel="Reg No"
        getName={(item) => item.registration_no}
        containerClassName="flex flex-col md:flex-1 md:min-h-0"
        extraColumns={[
          { key: "vehicle_type", header: "Vehicle Type", mobileFullWidth: true, render: (item) => item.vehicle_type || "—" },
          { key: "transporter", header: "Primary Transporter", mobileFullWidth: true, render: (item) => item.transporter || "—", cellClassName: "max-w-[240px] truncate" },
        ]}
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
                <div className="h-3 w-40 bg-slate-200 rounded" />
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="text-center py-16 text-slate-400">No vehicles found</div>
        ) : (
          <div className="p-3 space-y-3">
            {sortedItems.map((item) => (
              <div key={item.id} className="border border-slate-100 rounded-xl p-4 bg-white shadow-sm space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800 truncate">{item.registration_no}</p>
                    <p className="text-xs text-slate-500">{item.vehicle_master_id}</p>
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
                    <span className="font-medium text-slate-600">Transporter: </span>
                    {item.transporter || "—"}
                  </div>
                  <div>
                    <span className="font-medium text-slate-600">Type: </span>
                    {item.vehicle_type || "—"}
                  </div>
                </div>
                <div className="mt-2 pt-2 border-t border-slate-100 space-y-1.5">
                  <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Document Expiry Details</p>
                  <div className="grid grid-cols-1 gap-1.5 text-xs">
                    {(item.road_tax || item.road_tax_image) && (
                      <div className="flex items-center justify-between py-0.5 border-b border-slate-50">
                        <span className="font-medium text-slate-500">Road Tax Expiry</span>
                        {item.road_tax_image ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              window.open(item.road_tax_image, "_blank")
                            }}
                            className="text-blue-600 hover:text-blue-800 hover:underline font-medium"
                          >
                            {formatDocDate(item.road_tax)}
                          </button>
                        ) : (
                          <span className="text-slate-700">{formatDocDate(item.road_tax)}</span>
                        )}
                      </div>
                    )}
                    {(item.life_time_tax || item.life_time_tax_image) && (
                      <div className="flex items-center justify-between py-0.5 border-b border-slate-50">
                        <span className="font-medium text-slate-500">Lifetime Tax</span>
                        {item.life_time_tax_image ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              window.open(item.life_time_tax_image, "_blank")
                            }}
                            className="text-blue-600 hover:text-blue-800 hover:underline font-semibold"
                          >
                            LTT
                          </button>
                        ) : (
                          <span className="text-slate-700 font-semibold">LTT</span>
                        )}
                      </div>
                    )}
                    {(item.pollution || item.pollution_image || String(item.fuel_type || "").trim().toLowerCase().startsWith("electric")) && (
                      <div className="flex items-center justify-between py-0.5 border-b border-slate-50">
                        <span className="font-medium text-slate-500">Pollution Expiry</span>
                        {String(item.fuel_type || "").trim().toLowerCase().startsWith("electric") ? (
                          item.pollution_image ? (
                            <button
                              onClick={(e) => {
                                e.stopPropagation()
                                window.open(item.pollution_image, "_blank")
                              }}
                              className="text-blue-600 hover:text-blue-800 hover:underline font-medium"
                            >
                              N/A
                            </button>
                          ) : (
                            <span className="text-slate-700">N/A</span>
                          )
                        ) : item.pollution_image ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              window.open(item.pollution_image, "_blank")
                            }}
                            className="text-blue-600 hover:text-blue-800 hover:underline font-medium"
                          >
                            {formatDocDate(item.pollution)}
                          </button>
                        ) : (
                          <span className="text-slate-700">{formatDocDate(item.pollution)}</span>
                        )}
                      </div>
                    )}
                    {(item.insurance || item.insurance_image) && (
                      <div className="flex items-center justify-between py-0.5 border-b border-slate-50">
                        <span className="font-medium text-slate-500">Insurance Expiry</span>
                        {item.insurance_image ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              window.open(item.insurance_image, "_blank")
                            }}
                            className="text-blue-600 hover:text-blue-800 hover:underline font-medium"
                          >
                            {formatDocDate(item.insurance)}
                          </button>
                        ) : (
                          <span className="text-slate-700">{formatDocDate(item.insurance)}</span>
                        )}
                      </div>
                    )}
                    {(item.fitness || item.fitness_image) && (
                      <div className="flex items-center justify-between py-0.5 border-b border-slate-50">
                        <span className="font-medium text-slate-500">Fitness Expiry</span>
                        {item.fitness_image ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              window.open(item.fitness_image, "_blank")
                            }}
                            className="text-blue-600 hover:text-blue-800 hover:underline font-medium"
                          >
                            {formatDocDate(item.fitness)}
                          </button>
                        ) : (
                          <span className="text-slate-700">{formatDocDate(item.fitness)}</span>
                        )}
                      </div>
                    )}
                    {(item.state_permit || item.state_permit_image) && (
                      <div className="flex items-center justify-between py-0.5">
                        <span className="font-medium text-slate-500">State Permit Expiry</span>
                        {item.state_permit_image ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              window.open(item.state_permit_image, "_blank")
                            }}
                            className="text-blue-600 hover:text-blue-800 hover:underline font-medium"
                          >
                            {formatDocDate(item.state_permit)}
                          </button>
                        ) : (
                          <span className="text-slate-700">{formatDocDate(item.state_permit)}</span>
                        )}
                      </div>
                    )}
                    {(item.national_permit || item.national_permit_image) && (
                      <div className="flex items-center justify-between py-0.5">
                        <span className="font-medium text-slate-500">National Permit Expiry</span>
                        {item.national_permit_image ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              window.open(item.national_permit_image, "_blank")
                            }}
                            className="text-blue-600 hover:text-blue-800 hover:underline font-medium"
                          >
                            {formatDocDate(item.national_permit)}
                          </button>
                        ) : (
                          <span className="text-slate-700">{formatDocDate(item.national_permit)}</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge
                    variant={item.status === "Active" ? "default" : "secondary"}
                    className={item.status === "Active" ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-200 border-none" : ""}
                  >
                    {item.status}
                  </Badge>
                  {(item as any).has_pending_edit && <PendingEditBadge item={item} master={"vehicle-master"} label="Pending approval" />}
                </div>
              </div>
            ))}
            {isFetchingNext && (
              <div className="flex items-center justify-center py-4 gap-2 text-slate-400 text-xs">
                <div className="h-1.5 w-1.5 bg-primary animate-bounce [animation-delay:-0.3s]" />
                <div className="h-1.5 w-1.5 bg-primary animate-bounce [animation-delay:-0.15s]" />
                <div className="h-1.5 w-1.5 bg-primary animate-bounce" />
                <span className="ml-2">Loading more vehicles...</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Desktop table */}
      <div className="hidden md:flex flex-col flex-1 min-h-0">
        <div className="flex-1 min-h-0 overflow-auto vehicle-master-scroll rounded-b-2xl">
          <MasterDataTable tableKey="vehicle_master" className="w-full caption-bottom text-sm [&_th]:px-3 [&_td]:px-3">
            <TableHeader className="sticky top-0 z-20 bg-slate-50 shadow-sm">
              <TableRow className="hover:bg-transparent border-b">
                <TableHead
                  className="!pl-5 h-11 cursor-pointer select-none hover:bg-slate-100 hover:text-blue-600 transition-colors"
                  onClick={() => toggleSort("vehicle_master_id", sortState, setSortState)}
                >
                  ID <SortIcon col="vehicle_master_id" sort={sortState} />
                </TableHead>
                <TableHead
                  className="h-11 cursor-pointer select-none hover:bg-slate-100 hover:text-blue-600 transition-colors"
                  onClick={() => toggleSort("registration_no", sortState, setSortState)}
                >
                  Reg No <SortIcon col="registration_no" sort={sortState} />
                </TableHead>
                <TableHead
                  className="h-11 cursor-pointer select-none hover:bg-slate-100 hover:text-blue-600 transition-colors"
                  onClick={() => toggleSort("transporter", sortState, setSortState)}
                >
                  Primary Transporter <SortIcon col="transporter" sort={sortState} />
                </TableHead>
                <TableHead
                  className="h-11 cursor-pointer select-none hover:bg-slate-100 hover:text-blue-600 transition-colors"
                  onClick={() => toggleSort("vehicle_type", sortState, setSortState)}
                >
                  Type <SortIcon col="vehicle_type" sort={sortState} />
                </TableHead>
                <TableHead
                  className="h-11 cursor-pointer select-none hover:bg-slate-100 hover:text-blue-600 transition-colors"
                  onClick={() => toggleSort("road_tax", sortState, setSortState)}
                >
                  Road Tax <SortIcon col="road_tax" sort={sortState} />
                </TableHead>
                <TableHead
                  className="h-11 cursor-pointer select-none hover:bg-slate-100 hover:text-blue-600 transition-colors"
                  onClick={() => toggleSort("pollution", sortState, setSortState)}
                >
                  Pollution <SortIcon col="pollution" sort={sortState} />
                </TableHead>
                <TableHead
                  className="h-11 cursor-pointer select-none hover:bg-slate-100 hover:text-blue-600 transition-colors"
                  onClick={() => toggleSort("insurance", sortState, setSortState)}
                >
                  Insurance <SortIcon col="insurance" sort={sortState} />
                </TableHead>
                <TableHead
                  className="h-11 cursor-pointer select-none hover:bg-slate-100 hover:text-blue-600 transition-colors"
                  onClick={() => toggleSort("fitness", sortState, setSortState)}
                >
                  Fitness <SortIcon col="fitness" sort={sortState} />
                </TableHead>
                <TableHead
                  className="h-11 cursor-pointer select-none hover:bg-slate-100 hover:text-blue-600 transition-colors"
                  onClick={() => toggleSort("state_permit", sortState, setSortState)}
                >
                  State Permit <SortIcon col="state_permit" sort={sortState} />
                </TableHead>
                <TableHead
                  className="h-11 cursor-pointer select-none hover:bg-slate-100 hover:text-blue-600 transition-colors"
                  onClick={() => toggleSort("national_permit", sortState, setSortState)}
                >
                  National Permit <SortIcon col="national_permit" sort={sortState} />
                </TableHead>
                <TableHead
                  className="h-11 cursor-pointer select-none hover:bg-slate-100 hover:text-blue-600 transition-colors"
                  onClick={() => toggleSort("status", sortState, setSortState)}
                >
                  Status <SortIcon col="status" sort={sortState} />
                </TableHead>
                <TableHead className="text-right !pr-5 h-11">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && items.length === 0 ? (
                [...Array(8)].map((_, i) => (
                  <TableRow key={i} className="opacity-40 border-b border-slate-50 h-13">
                    <TableCell className="!pl-5 py-2">
                      <div className="h-4 w-16 bg-slate-200 animate-pulse rounded" />
                    </TableCell>
                    <TableCell className="py-2">
                      <div className="h-4 w-28 bg-slate-200 animate-pulse rounded" />
                    </TableCell>
                    <TableCell className="py-2">
                      <div className="h-4 w-40 bg-slate-200 animate-pulse rounded" />
                    </TableCell>
                    <TableCell className="py-2">
                      <div className="h-4 w-20 bg-slate-200 animate-pulse rounded" />
                    </TableCell>
                    <TableCell className="py-2">
                      <div className="h-4 w-24 bg-slate-200 animate-pulse rounded" />
                    </TableCell>
                    <TableCell className="py-2">
                      <div className="h-4 w-24 bg-slate-200 animate-pulse rounded" />
                    </TableCell>
                    <TableCell className="py-2">
                      <div className="h-4 w-24 bg-slate-200 animate-pulse rounded" />
                    </TableCell>
                    <TableCell className="py-2">
                      <div className="h-4 w-24 bg-slate-200 animate-pulse rounded" />
                    </TableCell>
                    <TableCell className="py-2">
                      <div className="h-4 w-24 bg-slate-200 animate-pulse rounded" />
                    </TableCell>
                    <TableCell className="py-2">
                      <div className="h-4 w-24 bg-slate-200 animate-pulse rounded" />
                    </TableCell>
                    <TableCell className="py-2">
                      <div className="h-6 w-20 bg-slate-200 animate-pulse rounded-full" />
                    </TableCell>
                    <TableCell className="!pr-5 py-2">
                      <div className="h-8 w-16 bg-slate-100 animate-pulse rounded ml-auto" />
                    </TableCell>
                  </TableRow>
                ))
              ) : items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={12} className="text-center py-20 text-slate-400">
                    No vehicles found
                  </TableCell>
                </TableRow>
              ) : (
                <>
                  {sortedItems.map((item) => (
                    <TableRow key={item.id} className="hover:bg-slate-50/40 transition-colors border-b border-slate-100 h-13">
                      <TableCell className="font-medium !pl-5 py-2">{item.vehicle_master_id}</TableCell>
                      <TableCell className="font-semibold text-slate-900 py-2">{item.registration_no}</TableCell>
                      <TableCell className="text-slate-600 max-w-[260px] truncate py-2" title={item.transporter || ""}>{item.transporter || "—"}</TableCell>
                      <TableCell className="py-2">
                        <span className="font-medium text-slate-700 text-sm">{item.vehicle_type || "—"}</span>
                      </TableCell>
                      {item.life_time_tax || item.life_time_tax_image ? (
                        <TableCell className="text-sm py-2">
                          {item.life_time_tax_image ? (
                            <button
                              onClick={() => window.open(item.life_time_tax_image, "_blank")}
                              className="text-blue-600 hover:text-blue-800 hover:underline font-semibold text-left w-fit"
                              title="Lifetime Tax — open certificate"
                            >
                              LTT
                            </button>
                          ) : (
                            <span className="text-slate-700 font-semibold" title="Lifetime Tax">
                              LTT
                            </span>
                          )}
                        </TableCell>
                      ) : (
                        <TableCell className="text-sm py-2">{renderDocCell(item.road_tax, item.road_tax_image)}</TableCell>
                      )}
                      {String(item.fuel_type || "").trim().toLowerCase().startsWith("electric") ? (
                        <TableCell className="text-sm py-2">
                          {item.pollution_image ? (
                            <button
                              onClick={() => window.open(item.pollution_image, "_blank")}
                              className="text-blue-600 hover:text-blue-800 hover:underline font-medium text-left w-fit"
                            >
                              N/A
                            </button>
                          ) : (
                            <span className="text-slate-700 font-medium">N/A</span>
                          )}
                        </TableCell>
                      ) : (
                        <TableCell className="text-sm py-2">{renderDocCell(item.pollution, item.pollution_image)}</TableCell>
                      )}
                      <TableCell className="text-sm py-2">{renderDocCell(item.insurance, item.insurance_image)}</TableCell>
                      <TableCell className="text-sm py-2">{renderDocCell(item.fitness, item.fitness_image)}</TableCell>
                      <TableCell className="text-sm py-2">{renderDocCell(item.state_permit, item.state_permit_image)}</TableCell>
                      <TableCell className="text-sm py-2">{renderDocCell(item.national_permit, item.national_permit_image)}</TableCell>
                      <TableCell className="py-2">
                        <div className="flex items-center gap-2">
                          <Badge
                            variant={item.status === "Active" ? "default" : "secondary"}
                            className={item.status === "Active" ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-200 border-none" : ""}
                          >
                            {item.status}
                          </Badge>
                          {(item as any).has_pending_edit && <PendingEditBadge item={item} master={"vehicle-master"} label="Pending approval" />}
                        </div>
                      </TableCell>
                      <TableCell className="text-right !pr-5 py-2">
                        <div className="flex justify-end gap-1.5">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => openEditDialog(item)}
                            className="h-8 w-8 text-blue-600 hover:bg-blue-50"
                            disabled={!canEditActiveTab || Boolean((item as any).has_pending_edit)}
                            title={!canEditActiveTab ? "View Only" : (item as any).has_pending_edit ? "Edit pending approval - it can be edited again once approved, rejected or withdrawn" : "Edit Vehicle"}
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
                            title={!canEditExisting ? "Admin Only" : "Delete Vehicle"}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {/* Infinite Scroll Sentinel */}
                  <TableRow ref={endRef}>
                    <TableCell colSpan={12} className="p-0 h-10 border-none">
                      {isFetchingNext && (
                        <div className="flex items-center justify-center py-4 text-slate-400 bg-slate-50/20">
                          <div className="flex gap-1.5 items-center bg-white px-4 py-1.5 rounded-full shadow-sm border border-slate-100">
                            <div className="h-1.5 w-1.5 bg-primary animate-bounce [animation-delay:-0.3s]"></div>
                            <div className="h-1.5 w-1.5 bg-primary animate-bounce [animation-delay:-0.15s]"></div>
                            <div className="h-1.5 w-1.5 bg-primary animate-bounce"></div>
                            <span className="text-xs font-medium ml-2 text-slate-500">Loading more vehicles...</span>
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
