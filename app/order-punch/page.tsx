"use client"

import { matchesSearch } from "@/lib/search-utils"
import { useState, useEffect, useCallback, useMemo } from "react"
import Link from "next/link"
import { useOnDataChanged } from "@/hooks/use-on-data-changed"
import { useRouter } from "next/navigation"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { OrderPunchForm } from "@/components/order-punch/order-punch-form"
import { OrderPunchDetailModal } from "@/components/order-punch/order-punch-detail-modal"
import { WhatsAppOrderPopup, buildOrderWhatsAppMessage } from "@/components/order-punch/whatsapp-order-popup"
import { Plus, RefreshCw, Pencil, CheckCircle2, MessageSquare, Calendar as CalendarIconLucide, History } from "lucide-react"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { useToast } from "@/hooks/use-toast"
import { useAuth } from "@/hooks/use-auth"
import { orderApi } from "@/lib/api-service"
import { extractErrorMessage } from "@/lib/error-message"
import { usePersistedColumns } from "@/hooks/use-persisted-columns"
import { useColumnOrder } from "@/hooks/use-column-order"
import { ColumnDragProvider } from "@/components/ui/column-drag-provider"
import { cn } from "@/lib/utils"
import { fmtNum, fmtDate, fmtDateTime, fmtAmount } from "@/lib/table-format"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { StageTableHeaderRows } from "@/components/stage-table-header-rows"
import { SortableTableHead } from "@/components/ui/sortable-table-head"
import { usePersistedFilters } from "@/hooks/use-persisted-filters"
import { useStageTable, type StageColDef } from "@/hooks/use-stage-table"
import {
  StageListHeader,
  StageToolbar,
  StageFilterSelect,
  StageColumnsMenu,
  StageDivider,
  StageActiveChips,
  StageSortIcon,
  StagePagination,
} from "@/components/stage-list"

const STAGE_KEY = "order-punch"

type ColType = "text" | "number" | "date" | "datetime"

const PAGE_COLUMNS: { id: string; label: string; type: ColType; width: string }[] = [
  { id: "do_date", label: "DO Date", type: "date", width: "w-[120px]" },
  { id: "order_no", label: "DO No.", type: "text", width: "w-[140px]" },
  { id: "manual_sauda_no", label: "Manual Sauda No.", type: "text", width: "w-[150px]" },
  { id: "customer_name", label: "Customer Name", type: "text", width: "w-[220px]" },
  { id: "total_qty_box", label: "Total Qty (Box)", type: "number", width: "w-[130px]" },
  { id: "total_qty_kgs", label: "Total Qty (KGS)", type: "number", width: "w-[130px]" },
  { id: "total_order_amount", label: "Total Order Amount (₹)", type: "number", width: "w-[160px]" },
  { id: "depot_name", label: "Dispatch From (Depot)", type: "text", width: "w-[170px]" },
  { id: "remarks", label: "Remarks", type: "text", width: "w-[200px]" },
  { id: "broker_name", label: "Broker", type: "text", width: "w-[130px]" },
  { id: "order_punch_by", label: "Order Punch By (User)", type: "text", width: "w-[190px]" },
  { id: "actual_datetime", label: "Actual Datetime", type: "datetime", width: "w-[170px]" },
]
const DEFAULT_COLUMN_IDS = PAGE_COLUMNS.map((c) => c.id)
const NUMBER_COLS = new Set(["total_qty_box", "total_qty_kgs", "total_order_amount"])
const PAGE_COL_WIDTH: Record<string, string> = Object.fromEntries(PAGE_COLUMNS.map((c) => [c.id, c.width]))

const STAGE_COLS: StageColDef<any>[] = PAGE_COLUMNS.map((c) => ({
  id: c.id,
  label: c.label,
  type: c.type === "number" ? "number" : c.type === "text" ? "text" : "date",
  accessor: (r: any) => r[c.id],
  total: NUMBER_COLS.has(c.id),
}))
type OrderStatusMeta = {
  label: string
  badgeClass: string
  tooltip: string
  lockReason: string
}

function getOrderStatusMeta(row: any): OrderStatusMeta {
  const gate = String(row.gate_state || "").toLowerCase()
  const st = String(row.stage3_status || "").toLowerCase()

  if (row.is_saved || st === "saved" || gate === "saved") {
    return {
      label: "SAVED",
      badgeClass: "bg-blue-100 text-blue-700 hover:bg-blue-200/80",
      tooltip: "Saved draft in Order Punch. Edit details or confirm when ready.",
      lockReason: "",
    }
  }
  if (st === "required modification" || gate === "required_modification") {
    return {
      label: "MODIFICATION REQ.",
      badgeClass: "bg-amber-100 text-amber-800 hover:bg-amber-200/80",
      tooltip: "Returned from Stage 3 Approval for modification.",
      lockReason: "",
    }
  }
  if (gate === "rejected" || st === "rejected") {
    return {
      label: "REJECTED",
      badgeClass: "bg-rose-100 text-rose-700 hover:bg-rose-200/80",
      tooltip: "Rejected in Stage 3 (auto-hides 48h after decision).",
      lockReason: "Rejected orders cannot be modified.",
    }
  }
  if (gate === "pre_approval") {
    return {
      label: "IN PRE-APPROVAL",
      badgeClass: "bg-amber-100 text-amber-700 hover:bg-amber-200/80",
      tooltip: "Currently pending in Stage 2: Pre-Approval.",
      lockReason: "In Pre-Approval — cannot modify until reviewed.",
    }
  }
  if (gate === "in_approval") {
    return {
      label: "IN APPROVAL",
      badgeClass: "bg-indigo-100 text-indigo-700 hover:bg-indigo-200/80",
      tooltip: "Currently pending in Stage 3: Approval of Order.",
      lockReason: "In Approval — only orders marked 'Required Modification' can be modified.",
    }
  }
  if (gate === "approved") {
    return {
      label: "APPROVED",
      badgeClass: "bg-emerald-100 text-emerald-700 hover:bg-emerald-200/80",
      tooltip: "Approved in Stage 3 (auto-hides 48h after decision).",
      lockReason: "Approved orders cannot be modified.",
    }
  }
  if (gate === "dispatch_planning") {
    return {
      label: "AT DISPATCH PLANNING",
      badgeClass: "bg-sky-100 text-sky-700 hover:bg-sky-200/80",
      tooltip: "Currently in Stage 4: Dispatch Planning.",
      lockReason: "Already at Dispatch Planning — cannot modify here.",
    }
  }
  if (gate === "plan_vehicle") {
    return {
      label: "AT PLAN VEHICLE",
      badgeClass: "bg-sky-100 text-sky-700 hover:bg-sky-200/80",
      tooltip: "Currently in Stage 5: Plan Vehicle.",
      lockReason: "Already at Plan Vehicle — cannot modify here.",
    }
  }
  if (gate === "gate_in") {
    return {
      label: "AT GATE IN",
      badgeClass: "bg-cyan-100 text-cyan-800 hover:bg-cyan-200/80",
      tooltip: "Vehicle planned — currently waiting at Stage 6: Gate In.",
      lockReason: "Already at Gate In — cannot modify here.",
    }
  }
  if (gate === "actual_dispatch") {
    return {
      label: "AT ACTUAL DISPATCH",
      badgeClass: "bg-cyan-100 text-cyan-800 hover:bg-cyan-200/80",
      tooltip: "Gate In done — currently in Stage 7: Actual Dispatch.",
      lockReason: "Already at Actual Dispatch — cannot modify here.",
    }
  }
  if (gate === "security_approval") {
    return {
      label: "AT SECURITY GUARD",
      badgeClass: "bg-violet-100 text-violet-700 hover:bg-violet-200/80",
      tooltip: "Currently waiting at Stage 8: Security Guard Approval.",
      lockReason: "Already at Security Guard Approval — cannot modify here.",
    }
  }
  if (gate === "make_invoice") {
    return {
      label: "AT MAKE INVOICE",
      badgeClass: "bg-purple-100 text-purple-700 hover:bg-purple-200/80",
      tooltip: "Currently waiting at Stage 9: Make Invoice (Proforma).",
      lockReason: "Already at Make Invoice — cannot modify here.",
    }
  }
  if (gate === "check_invoice") {
    return {
      label: "AT CHECK INVOICE",
      badgeClass: "bg-purple-100 text-purple-700 hover:bg-purple-200/80",
      tooltip: "Currently waiting at Stage 10: Check Invoice.",
      lockReason: "Already at Check Invoice — cannot modify here.",
    }
  }
  if (gate === "final_invoice") {
    return {
      label: "AT FINAL INVOICE",
      badgeClass: "bg-fuchsia-100 text-fuchsia-700 hover:bg-fuchsia-200/80",
      tooltip: "Currently waiting at Stage 11: Make Final Invoice.",
      lockReason: "Already at Make Final Invoice — cannot modify here.",
    }
  }
  if (gate === "gate_out") {
    return {
      label: "AT GATE OUT",
      badgeClass: "bg-teal-100 text-teal-800 hover:bg-teal-200/80",
      tooltip: "Currently waiting at Stage 12: Gate Out.",
      lockReason: "Already at Gate Out — cannot modify here.",
    }
  }
  if (gate === "reach_vehicle") {
    return {
      label: "AT REACH VEHICLE",
      badgeClass: "bg-teal-100 text-teal-800 hover:bg-teal-200/80",
      tooltip: "Gated out — currently in transit at Stage 13: Reach Vehicle.",
      lockReason: "Already in transit (Reach Vehicle) — cannot modify here.",
    }
  }
  if (gate === "unloading") {
    return {
      label: "AT UNLOADING",
      badgeClass: "bg-emerald-100 text-emerald-700 hover:bg-emerald-200/80",
      tooltip: "Vehicle reached — currently at Stage 14: Unloading.",
      lockReason: "Already at Unloading — cannot modify here.",
    }
  }
  if (gate === "damage_adjustment") {
    return {
      label: "AT DAMAGE ADJ.",
      badgeClass: "bg-orange-100 text-orange-700 hover:bg-orange-200/80",
      tooltip: "Currently at Stage 15: Damage Adjustment.",
      lockReason: "Already at Damage Adjustment — cannot modify here.",
    }
  }
  if (gate === "collection") {
    return {
      label: "AT COLLECTION",
      badgeClass: "bg-emerald-100 text-emerald-800 hover:bg-emerald-200/80",
      tooltip: "Delivered / invoiced — pending in Stage 16: Collection.",
      lockReason: "Already at Collection — cannot modify here.",
    }
  }
  if (gate === "unloaded") {
    return {
      label: "UNLOADED",
      badgeClass: "bg-emerald-100 text-emerald-700 hover:bg-emerald-200/80",
      tooltip: "Material unloaded.",
      lockReason: "Already unloaded — cannot modify here.",
    }
  }
  if (gate === "reached") {
    return {
      label: "REACHED (PENDING UNLOAD)",
      badgeClass: "bg-teal-100 text-teal-700 hover:bg-teal-200/80",
      tooltip: "Vehicle reached destination; pending unloading.",
      lockReason: "Already reached destination — cannot modify here.",
    }
  }
  if (gate === "gated_out") {
    return {
      label: "GATED OUT",
      badgeClass: "bg-teal-100 text-teal-700 hover:bg-teal-200/80",
      tooltip: "Vehicle has gated out.",
      lockReason: "Already gated out — cannot modify here.",
    }
  }
  if (gate === "in_dispatch") {
    return {
      label: "IN DISPATCH",
      badgeClass: "bg-teal-100 text-teal-700 hover:bg-teal-200/80",
      tooltip: "Order already has dispatch / gate movement entries.",
      lockReason: "Already in Dispatch — cannot modify here.",
    }
  }
  if (gate === "no_gate") {
    return {
      label: "UNQUEUED",
      badgeClass: "bg-slate-100 text-slate-600 hover:bg-slate-200/80",
      tooltip: "No Pre-Approval, Approval, or Dispatch stage entry exists for this order.",
      lockReason: "Order is not queued in an editable stage.",
    }
  }
  return {
    label: "IN PROGRESS",
    badgeClass: "bg-slate-100 text-slate-700 hover:bg-slate-200/80",
    tooltip: "Order is moving through downstream workflow stages.",
    lockReason: "Only Saved orders or orders marked 'Required Modification' can be modified.",
  }
}

function getOrderStatusBadges(row: any): OrderStatusMeta[] {
  const st = String(row.stage3_status || "").toLowerCase()
  const gate = String(row.gate_state || "").toLowerCase()
  if (row.is_saved || st === "saved" || gate === "saved" || st === "required modification" || gate === "required_modification" || gate === "rejected" || st === "rejected") {
    return [getOrderStatusMeta(row)]
  }
  const stages: string[] = Array.isArray(row.pending_stages) ? row.pending_stages.filter(Boolean) : []
  if (stages.length > 0) {
    const seen = new Set<string>()
    return stages
      .filter((s) => {
        const k = String(s).toLowerCase()
        if (seen.has(k)) return false
        seen.add(k)
        return true
      })
      .map((s) => getOrderStatusMeta({ ...row, gate_state: s }))
  }
  return [getOrderStatusMeta(row)]
}

const TOTAL_TONES: Record<string, string> = { total_qty_box: "emerald", total_qty_kgs: "blue", total_order_amount: "purple" }
const STATUS_COL: StageColDef<any> = {
  id: "__status",
  label: "Status",
  type: "text",
  accessor: (r: any) => getOrderStatusBadges(r).map((m) => m.label).join(", "),
}
const MODIFY_COL: StageColDef<any> = { id: "__modify", label: "Actions", type: "text", noFilter: true, noSort: true }
const COL_CLASS: Record<string, string> = { ...PAGE_COL_WIDTH, __status: "min-w-[155px]", __modify: "w-24 text-center" }
const TOTAL_DECIMALS: Record<string, number> = { total_qty_box: 0, total_qty_kgs: 3, total_order_amount: 2 }
// Numeric and date columns are right aligned; everything else left.
const RIGHT_ALIGN_COLS = new Set(["total_qty_box", "total_qty_kgs", "total_order_amount", "do_date", "actual_datetime"])

export default function OrderPunchListPage() {
  const { toast } = useToast()
  const { isReadOnly, isAdmin, isFeatureEnabled } = useAuth()
  const router = useRouter()

  const [rows, setRows] = useState<any[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [total, setTotal] = useState(0)
  // Session-scoped (survive refresh, cleared on a new session): search, DO date, customer and
  // depot narrow data, so none are permanent (no layout keys here).
  const [listView, patchListView] = usePersistedFilters(STAGE_KEY, {
    searchQuery: "",
    doDateFilter: "",
    depotFilter: "ALL",
    customerFilter: "ALL",
  }, { permanentKeys: [] })
  const { searchQuery, doDateFilter, depotFilter, customerFilter } = listView
  const setSearchQuery = (v: string) => patchListView({ searchQuery: v })
  const setDoDateFilter = (v: string) => patchListView({ doDateFilter: v })
  const setDepotFilter = (v: string) => patchListView({ depotFilter: v })
  const setCustomerFilter = (v: string) => patchListView({ customerFilter: v })
  const [isAddOpen, setIsAddOpen] = useState(false)
  useEffect(() => {
    if (typeof window === "undefined") return
    const params = new URLSearchParams(window.location.search)
    if (params.get("create") === "1" || params.get("orderCategory") === "Sales Return") {
      setIsAddOpen(true)
    }
  }, [])
  const [editingSavedOrder, setEditingSavedOrder] = useState<any>(null)
  const [loadingModifyId, setLoadingModifyId] = useState<number | null>(null)
  const [viewOrderId, setViewOrderId] = useState<number | null>(null)
  const [loadingWaId, setLoadingWaId] = useState<number | null>(null)
  const [waPopup, setWaPopup] = useState<{ open: boolean; orderNo: string; message: string }>({
    open: false,
    orderNo: "",
    message: "",
  })

  // Rebuilds the WhatsApp message for an already-saved order and opens the copy popup.
  const openWhatsAppForRow = async (orderId: number) => {
    try {
      setLoadingWaId(orderId)
      const res = await orderApi.getById(orderId)
      if (!res.success || !res.data) {
        toast({ title: "Error", description: res.message || "Failed to load order.", variant: "destructive" })
        return
      }
      const o = res.data
      const message = buildOrderWhatsAppMessage({
        doDate: o.party_so_date,
        orderNo: o.order_no,
        customerCode: o.customer_code,
        customerName: o.customer_name,
        city: o.customer_city,
        stateShortName: o.customer_state_short_name,
        depotName: o.depot_name,
        orderThrough: o.order_through,
        brokerName: o.broker_name,
        salespersonName: o.salesperson_name,
        items: (o.items || []).map((it: any) => ({
          skuCode: it.sku_code,
          skuName: it.sku_name,
          qty: it.order_quantity ?? 0,
          mainUom: it.uom || it.main_uom || "UOM",
          rate: it.rate_of_material || it.rate_per_15kg || it.rate_per_ltr || 0,
        })),
      })
      setWaPopup({ open: true, orderNo: o.order_no, message })
    } catch (err: any) {
      toast({ title: "Error", description: err?.message || "Failed to load order.", variant: "destructive" })
    } finally {
      setLoadingWaId(null)
    }
  }

  const loadList = useCallback(async () => {
    setIsLoading(true)
    try {
      const res = await orderApi.getPunchList({
        search: searchQuery || undefined,
        do_date: doDateFilter || undefined,
        page,
        limit: 50,
      })
      if (res.success) {
        setRows(res.data?.orders || [])
        setTotalPages(res.data?.pagination?.totalPages || 1)
        setTotal(res.data?.pagination?.total ?? (res.data?.orders || []).length)
      }
    } catch (error: any) {
      toast({ title: "Error", description: extractErrorMessage(error, "Failed to load the Order Punch list."), variant: "destructive" })
    } finally {
      setIsLoading(false)
    }
  }, [searchQuery, doDateFilter, page, toast])

  // A new search/date narrows the result set, so go back to page 1.
  useEffect(() => { setPage(1) }, [searchQuery, doDateFilter])

  useEffect(() => { loadList() }, [loadList])
  useOnDataChanged(loadList)

  const uniqueDepots = useMemo(() => {
    const set = new Set<string>()
    rows.forEach((r) => { if (r.depot_name) set.add(r.depot_name) })
    return Array.from(set).sort()
  }, [rows])

  const uniqueCustomers = useMemo(() => {
    const set = new Set<string>()
    rows.forEach((r) => { if (r.customer_name) set.add(r.customer_name) })
    return Array.from(set).sort()
  }, [rows])

  const baseFilter = useCallback(
    (r: any) => {
      if (depotFilter !== "ALL" && r.depot_name !== depotFilter) return false
      if (customerFilter !== "ALL" && r.customer_name !== customerFilter) return false
      if (searchQuery) {
        const sq = searchQuery.toLowerCase()
        const matches = (r.order_no && matchesSearch(String(r.order_no), sq)) ||
                        (r.manual_sauda_no && matchesSearch(String(r.manual_sauda_no), sq)) ||
                        (r.customer_name && matchesSearch(String(r.customer_name), sq))
        if (!matches) return false
      }
      return true
    },
    [depotFilter, customerFilter, searchQuery]
  )

  const table = useStageTable<any>({ rows, columns: STAGE_COLS, baseFilter, defaultSort: { field: "do_date", dir: "desc" }, persistKey: STAGE_KEY })
  const sortedRows = table.rows

  const [visibleColumns, setVisibleColumns] = usePersistedColumns(STAGE_KEY, DEFAULT_COLUMN_IDS)
  const [columnOrder, setColumnOrder] = useColumnOrder(STAGE_KEY, DEFAULT_COLUMN_IDS)
  const orderedVisibleCols = useMemo(
    () =>
      columnOrder
        .map((id) => PAGE_COLUMNS.find((c) => c.id === id))
        .filter((c): c is typeof PAGE_COLUMNS[number] => !!c && visibleColumns.includes(c.id)),
    [columnOrder, visibleColumns]
  )
  const handleColumnReorder = useCallback(
    (newVisibleOrder: string[]) => {
      const hiddenCols = columnOrder.filter((id) => !visibleColumns.includes(id))
      setColumnOrder([...newVisibleOrder, ...hiddenCols])
    },
    [columnOrder, visibleColumns, setColumnOrder]
  )

  const renderCell = (row: any, colId: string) => {
    const widthClass = PAGE_COL_WIDTH[colId] || ""
    const alignClass = cn("px-4", widthClass, RIGHT_ALIGN_COLS.has(colId) && "text-right whitespace-nowrap", NUMBER_COLS.has(colId) && "font-mono tabular-nums")
    switch (colId) {
      case "do_date":
        return <TableCell key={colId} className={alignClass}>{fmtDate(row.do_date)}</TableCell>
      case "order_no":
        return (
          <TableCell key={colId} className={cn("font-mono font-semibold text-blue-700 whitespace-nowrap", alignClass)}>
            {row.order_no}
          </TableCell>
        )
      case "manual_sauda_no":
        return <TableCell key={colId} className={cn("truncate", alignClass)}>{row.manual_sauda_no || "—"}</TableCell>
      case "customer_name":
        return <TableCell key={colId} className={cn("font-medium truncate", alignClass)} title={row.customer_name || ""}>{row.customer_name || "—"}</TableCell>
      case "total_qty_box":
        return <TableCell key={colId} className={alignClass}>{fmtNum(row.total_qty_box, 0)}</TableCell>
      case "total_qty_kgs":
        return <TableCell key={colId} className={alignClass}>{fmtNum(row.total_qty_kgs, 3)}</TableCell>
      case "total_order_amount":
        return <TableCell key={colId} className={alignClass}>{fmtAmount(row.total_order_amount, 2)}</TableCell>
      case "depot_name":
        return <TableCell key={colId} className={cn("truncate", alignClass)}>{row.depot_name || "—"}</TableCell>
      case "remarks":
        return <TableCell key={colId} className={cn("truncate", alignClass)} title={row.remarks || ""}>{row.remarks || "—"}</TableCell>
      case "broker_name":
        return <TableCell key={colId} className={cn("truncate", alignClass)}>{row.broker_name || "—"}</TableCell>
      case "order_punch_by":
        return <TableCell key={colId} className={cn("truncate", alignClass)}>{row.order_punch_by || "—"}</TableCell>
      case "actual_datetime":
        return <TableCell key={colId} className={cn("whitespace-nowrap", alignClass)}>{fmtDateTime(row.actual_datetime)}</TableCell>
      default:
        return null
    }
  }

  const activeFiltersCount = (searchQuery ? 1 : 0) + (doDateFilter ? 1 : 0) + (depotFilter !== "ALL" ? 1 : 0) + (customerFilter !== "ALL" ? 1 : 0) + table.activeColumnFilterCount
  const clearAllFilters = () => {
    patchListView({ searchQuery: "", doDateFilter: "", depotFilter: "ALL", customerFilter: "ALL" })
    table.clearColumnFilters()
  }

  return (
    <div className="p-3 sm:px-6 sm:py-3 max-w-full space-y-2 sm:space-y-3" suppressHydrationWarning>
      {/* ── Page Header ── */}
      <div className="flex flex-col gap-4 sm:flex-row sm:justify-between sm:items-center">
        <div className="flex items-start gap-3 min-w-0">
          <SidebarTrigger className="-ml-1" />
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Stage 1: Order Punch</h1>
            <p className="text-xs sm:text-sm text-muted-foreground">Delivery Order (DO) details punched into the system.</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
          <Button asChild variant="outline" size="sm" className="w-full sm:w-auto gap-1.5" title="View before/after history of modified orders">
            <Link href="/order-punch/modification-history">
              <History className="h-4 w-4" />
              <span>Modification History</span>
            </Link>
          </Button>
          <Button variant="outline" size="sm" onClick={loadList} disabled={isLoading} title="Refresh" aria-label="Refresh" className="w-full sm:w-9 sm:px-0">
            <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
            <span className="sm:hidden ml-1">Refresh</span>
          </Button>
          {/* Always shown: a view-only user can open the form (it is read-only - nothing can be edited or saved) */}
          <Button
            className="w-full gap-2 bg-blue-600 hover:bg-blue-700 sm:w-auto"
            onClick={() => setIsAddOpen(true)}
          >
            <Plus className="h-4 w-4" />
            <span className="truncate">Add Order</span>
          </Button>
        </div>
      </div>

      {/* ── DO List Table ── */}
      <Card className="border border-slate-200/80 shadow-xs overflow-clip py-0 gap-0 stage-card">
        <StageListHeader
          title="Order Punch List"
          shown={sortedRows.length}
          total={rows.length}
          description="Orders disappear 48 hours after their Stage 3 Approval/Rejection decision."
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder="Search DO No., Customer, Manual Sauda No..."
        >
          <StageToolbar
            shown={sortedRows.length}
            total={rows.length}
            activeCount={activeFiltersCount}
            onReset={clearAllFilters}
            filters={
              <>
                <Input
                  type="date"
                  value={doDateFilter}
                  onChange={(e) => setDoDateFilter(e.target.value)}
                  className="!h-8 py-0 px-2.5 text-xs md:text-xs w-[150px] bg-white border-slate-200 shadow-2xs"
                />
                <StageDivider />
                <StageFilterSelect value={depotFilter} onChange={setDepotFilter} allLabel="All Depots" options={uniqueDepots} />
                <StageFilterSelect value={customerFilter} onChange={setCustomerFilter} allLabel="All Customers" options={uniqueCustomers} />
                <StageColumnsMenu
                  columns={PAGE_COLUMNS}
                  visibleColumns={visibleColumns}
                  setVisibleColumns={setVisibleColumns}
                  show={isAdmin || isFeatureEnabled("can_toggle_columns")}
                />
              </>
            }
          />
          <StageActiveChips
            chips={[
              ...(doDateFilter ? [{ label: `DO Date: ${doDateFilter}`, onClear: () => setDoDateFilter("") }] : []),
              ...(depotFilter !== "ALL" ? [{ label: `Depot: ${depotFilter}`, onClear: () => setDepotFilter("ALL") }] : []),
              ...(customerFilter !== "ALL" ? [{ label: `Customer: ${customerFilter}`, onClear: () => setCustomerFilter("ALL") }] : []),
              ...(searchQuery ? [{ label: `Search: ${searchQuery}`, onClear: () => setSearchQuery("") }] : []),
            ]}
          />
        </StageListHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto rounded-b-xl">
            <Table className="table-auto">
              <StageTableHeaderRows
                columns={orderedVisibleCols.map((c) => STAGE_COLS.find((s) => s.id === c.id)!)}
                trailingColumns={[STATUS_COL, MODIFY_COL]}
                table={table}
                decimals={TOTAL_DECIMALS}
                tones={TOTAL_TONES}
                colClassName={COL_CLASS}
                onReorder={handleColumnReorder}
                dragDisabled={!isAdmin && !isFeatureEnabled("can_reorder_columns")}
              />
              <TableBody>
                {isLoading ? (
                  [...Array(4)].map((_, i) => (
                    <TableRow key={i} className="opacity-40">
                      {[...Array(orderedVisibleCols.length + 2)].map((__, j) => (
                        <TableCell key={j} className="px-4"><div className="h-4 w-full bg-slate-200 animate-pulse rounded" /></TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={orderedVisibleCols.length + 2} className="text-center py-16 text-muted-foreground">
                      <div className="flex flex-col items-center gap-2">
                        <CheckCircle2 className="h-10 w-10 text-slate-300" />
                        <p className="font-medium">No orders to show</p>
                        <p className="text-sm text-slate-400">Click "Add Order" to punch a new one.</p>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : sortedRows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={orderedVisibleCols.length + 2} className="text-center py-12 text-muted-foreground">
                      <p className="font-medium text-slate-500">No matching records found for the current filters</p>
                      <button onClick={clearAllFilters} className="text-xs text-blue-600 hover:underline mt-1 font-semibold">
                        Clear Filters
                      </button>
                    </TableCell>
                  </TableRow>
                ) : (
                  sortedRows.map((row) => {
                    const isSavedRow = Boolean(row.is_saved || row.stage3_status === "Saved")
                    const isReqModRow = row.stage3_status === "Required Modification"
                    const canEditRow = isSavedRow || isReqModRow
                    const statusBadges = getOrderStatusBadges(row)
                    const statusMeta = statusBadges[0] || getOrderStatusMeta(row)
                    const editTooltip = isReadOnly
                      ? "View Only Access"
                      : isSavedRow
                      ? "Edit / Confirm saved order"
                      : isReqModRow
                      ? "Modify order"
                      : statusMeta.lockReason

                    return (
                    <TableRow
                      key={row.id}
                      className={cn(
                        "cursor-pointer transition-colors",
                        isSavedRow
                          ? "bg-blue-50/50 hover:bg-blue-50"
                          : "hover:bg-slate-50"
                      )}
                      onClick={() => setViewOrderId(row.id)}
                    >
                      {orderedVisibleCols.map((col) => renderCell(row, col.id))}
                      <TableCell className="px-4 text-left">
                        <div className="flex flex-wrap gap-1">
                          {statusBadges.map((b) => (
                            <Badge
                              key={b.label}
                              variant="secondary"
                              title={b.tooltip}
                              className={cn(
                                "font-black tracking-wider text-[10px] px-2.5 py-0.5 rounded-md border-0 whitespace-nowrap",
                                b.badgeClass
                              )}
                            >
                              {b.label}
                            </Badge>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell className="px-4 text-center" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center justify-center gap-1">
                          {isSavedRow && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-emerald-600 hover:text-emerald-800 hover:bg-emerald-50 cursor-pointer"
                              disabled={loadingWaId === row.id}
                              title="Copy WhatsApp message"
                              onClick={(e) => { e.stopPropagation(); openWhatsAppForRow(row.id) }}
                            >
                              {loadingWaId === row.id ? (
                                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <MessageSquare className="h-3.5 w-3.5" />
                              )}
                            </Button>
                          )}
                          <span title={editTooltip} className="inline-flex">
                            <Button
                              variant="ghost"
                              size="icon"
                              className={cn(
                                "h-7 w-7 transition-colors",
                                isSavedRow
                                  ? "text-blue-600 hover:text-blue-800 hover:bg-blue-50 cursor-pointer"
                                  : isReqModRow
                                  ? "text-amber-500 hover:text-amber-700 hover:bg-amber-50 cursor-pointer"
                                  : "text-slate-300 hover:bg-transparent cursor-not-allowed"
                              )}
                              disabled={!canEditRow || isReadOnly || loadingModifyId === row.id}
                              onClick={async (e) => {
                                e.stopPropagation()
                                try {
                                  setLoadingModifyId(row.id)
                                  const res = await orderApi.getById(row.id)
                                  if (res.success && res.data) {
                                    setEditingSavedOrder(res.data)
                                  } else {
                                    toast({
                                      title: "Error",
                                      description: res.message || "Failed to load order details for editing.",
                                      variant: "destructive",
                                    })
                                  }
                                } catch (err: any) {
                                  toast({
                                    title: "Error",
                                    description: err?.message || "Failed to load order details.",
                                    variant: "destructive",
                                  })
                                } finally {
                                  setLoadingModifyId(null)
                                }
                              }}
                            >
                              {loadingModifyId === row.id ? (
                                <RefreshCw className="h-3.5 w-3.5 animate-spin text-blue-600" />
                              ) : (
                                <Pencil className="h-3.5 w-3.5" />
                              )}
                            </Button>
                          </span>
                        </div>
                      </TableCell>
                    </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>
          <StagePagination
            sticky
            page={page}
            totalPages={totalPages}
            total={total}
            noun="Orders"
            onPrev={() => setPage(p => Math.max(1, p - 1))}
            onNext={() => setPage(p => p + 1)}
            prevDisabled={page === 1 || rows.length === 0}
            nextDisabled={rows.length === 0 || page >= totalPages}
          />
        </CardContent>
      </Card>

      {/* Add Order - same dialog footprint as the Plan Vehicle dialog */}
      <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent className="w-[calc(100vw-1rem)] sm:w-[95vw] sm:!max-w-[95vw] max-h-[95dvh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Add Order</DialogTitle>
            <DialogDescription>Create a new order with customer and product details.</DialogDescription>
          </DialogHeader>
          <OrderPunchForm
            onCancel={() => setIsAddOpen(false)}
            onSaved={() => loadList()}
            onSuccess={() => { setIsAddOpen(false); loadList() }}
          />
        </DialogContent>
      </Dialog>

      {/* Edit Saved Order / Modify Required Modification Order - unified OrderPunchForm dialog */}
      <Dialog open={!!editingSavedOrder} onOpenChange={(open) => { if (!open) setEditingSavedOrder(null) }}>
        <DialogContent className="w-[calc(100vw-1rem)] sm:w-[95vw] sm:!max-w-[95vw] max-h-[95dvh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>
              {editingSavedOrder?.stage3_status === "Required Modification"
                ? `Modify Order — ${editingSavedOrder?.order_no}`
                : `Edit Saved Order — ${editingSavedOrder?.order_no}`}
            </DialogTitle>
            <DialogDescription>
              {editingSavedOrder?.stage3_status === "Required Modification"
                ? "Update order details, save draft changes, or confirm the order to move it forward to approval."
                : "Update saved order details, copy the WhatsApp message, or confirm the order to move it to approval."}
            </DialogDescription>
          </DialogHeader>
          <OrderPunchForm
            initialOrder={editingSavedOrder}
            onCancel={() => setEditingSavedOrder(null)}
            onSaved={() => loadList()}
            onSuccess={() => { setEditingSavedOrder(null); loadList() }}
          />
        </DialogContent>
      </Dialog>

      <WhatsAppOrderPopup
        open={waPopup.open}
        orderNo={waPopup.orderNo}
        initialMessage={waPopup.message}
        onClose={() => setWaPopup({ open: false, orderNo: "", message: "" })}
      />

      <OrderPunchDetailModal orderId={viewOrderId} onClose={() => setViewOrderId(null)} />
    </div>
  )
}
