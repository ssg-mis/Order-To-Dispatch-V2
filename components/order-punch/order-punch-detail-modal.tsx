"use client"

import { matchesSearch } from "@/lib/search-utils"
import { useState, useEffect, useCallback, useMemo } from "react"
import { useSearchParams } from "next/navigation"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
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
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { RefreshCw, Settings2, Pencil, FileText, Receipt, IndianRupee } from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import { useAuth } from "@/hooks/use-auth"
import { orderApi } from "@/lib/api-service"
import { extractErrorMessage } from "@/lib/error-message"
import { usePersistedColumns } from "@/hooks/use-persisted-columns"
import { useColumnOrder } from "@/hooks/use-column-order"
import { usePersistedSort } from "@/hooks/use-persisted-sort"
import { ColumnDragProvider } from "@/components/ui/column-drag-provider"
import { SortableTableHead } from "@/components/ui/sortable-table-head"
import { ColumnToggleContent } from "@/components/ui/column-toggle-content"
import { OrderPunchForm } from "@/components/order-punch/order-punch-form"
import { calcInclusiveLineTaxable } from "@/lib/gst"
import { cn } from "@/lib/utils"
import { dedupeAddressText } from "@/lib/address"
import { formatDate, formatDateTime } from "@/lib/order-punch-format"
import { fmtNum, fmtAmount } from "@/lib/table-format"
import { fmtWeight } from "@/lib/weight-format"
import { useWeightDecimals } from "@/hooks/use-weight-decimals"
import { Input } from "@/components/ui/input"

const STAGE_KEY = "order-punch-detail-items"

type ColType = "text" | "number"

const ITEM_COLUMNS: { id: string; label: string; type: ColType; width?: string }[] = [
  { id: "sku_name", label: "SKU / Product", type: "text", width: "w-[260px]" },
  { id: "uom", label: "UOM", type: "text", width: "w-[90px]" },
  { id: "order_quantity", label: "Order Qty", type: "number", width: "w-[110px]" },
  { id: "alternate_qty_kg", label: "Qty (KG)", type: "number", width: "w-[110px]" },
  { id: "rate_of_material", label: "Rate (₹)", type: "number", width: "w-[125px]" },
  { id: "gst_rate_percent", label: "GST (%)", type: "number", width: "w-[90px]" },
  { id: "gst_amount", label: "GST Amt (₹)", type: "number", width: "w-[120px]" },
  { id: "taxable_value", label: "Taxable Value (₹)", type: "number", width: "w-[140px]" },
  { id: "oil_type", label: "Oil Type", type: "text", width: "w-[110px]" },
  { id: "approval_status", label: "Approval Status", type: "text", width: "w-[150px]" },
]
const DEFAULT_ITEM_COLUMN_IDS = ITEM_COLUMNS.map((c) => c.id)
const NEW_ITEM_COLS = ["gst_rate_percent", "gst_amount", "taxable_value"]
const NUMBER_ITEM_COLS = new Set(["order_quantity", "alternate_qty_kg", "rate_of_material", "gst_rate_percent", "gst_amount", "taxable_value"])
const TOTAL_ITEM_COLS = ["order_quantity", "alternate_qty_kg", "gst_amount", "taxable_value"]
const DECIMALS: Record<string, number> = { order_quantity: 3, alternate_qty_kg: 3, rate_of_material: 2, gst_rate_percent: 2, gst_amount: 2, taxable_value: 2 }
const ITEM_COL_WIDTH: Record<string, string> = Object.fromEntries(ITEM_COLUMNS.map((c) => [c.id, c.width || ""]))

function compareValues(a: any, b: any, type: ColType): number {
  if (type === "number") return (Number(a) || 0) - (Number(b) || 0)
  return String(a ?? "").localeCompare(String(b ?? ""), undefined, { sensitivity: "base" })
}

function stage3Badge(status: string | null | undefined) {
  const s = status || "Pending"
  const variant =
    s === "Approved" ? "bg-emerald-50 text-emerald-700 border-emerald-200" :
    s === "Rejected" ? "bg-red-50 text-red-700 border-red-200" :
    s === "Required Modification" ? "bg-amber-50 text-amber-700 border-amber-200" :
    s === "Saved" ? "bg-blue-50 text-blue-700 border-blue-200" :
    "bg-slate-50 text-slate-600 border-slate-200"
  return <Badge variant="outline" className={variant}>{s}</Badge>
}

export function OrderPunchDetailModal({ orderId, onClose }: { orderId: number | null, onClose: () => void }) {
  const wd = useWeightDecimals()
  const decOf = (id: string) => (id === "alternate_qty_kg" ? wd : DECIMALS[id] ?? 3)
  const searchParams = useSearchParams()
  const { toast } = useToast()
  const { isReadOnly, isAdmin, isFeatureEnabled } = useAuth()
  const canSortColumns = isAdmin || isFeatureEnabled('can_sort_columns')

  const [order, setOrder] = useState<any>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isModifyOpen, setIsModifyOpen] = useState(false)

  const loadDetail = useCallback(async () => {
    if (!orderId) return
    setIsLoading(true)
    try {
      const res = await orderApi.getById(orderId)
      if (res.success) setOrder(res.data)
      else toast({ title: "Not found", description: extractErrorMessage(res, "This order could not be found."), variant: "destructive" })
    } catch (error: any) {
      toast({ title: "Error", description: extractErrorMessage(error, "Failed to load order details."), variant: "destructive" })
    } finally {
      setIsLoading(false)
    }
  }, [orderId, toast])

  useEffect(() => { loadDetail() }, [loadDetail])

  // Deep-link from the list's Modify column (?modify=1) opens the dialog
  // directly as long as order is Saved or marked Required Modification.
  useEffect(() => {
    if (
      order &&
      searchParams.get("modify") === "1" &&
      (order.is_saved || order.stage3_status === "Saved" || order.stage3_status === "Required Modification")
    ) {
      setIsModifyOpen(true)
    }
  }, [order, searchParams])

  const rawItems: any[] = order?.items || []
  const charges: any[] = order?.charges || []

  // Enrich items with tax/taxable fallback when viewing against an older backend response without `order.tax`.
  const isInterStateFallback = Boolean(
    order?.depot_gst_state_code &&
    order?.customer_gst_state_code &&
    order.depot_gst_state_code !== order.customer_gst_state_code
  )
  const items: any[] = useMemo(() => {
    return rawItems.map((it) => {
      const hasGstRate = it.gst_rate_percent != null && it.gst_rate_percent !== "" && Number.isFinite(Number(it.gst_rate_percent))
      const qty = Number(it.order_quantity) || 0
      const rate = Number(it.final_rate ?? it.rate_of_material) || 0
      const nos = Number(it.nos_per_main_uom) > 0 ? Number(it.nos_per_main_uom) : 1
      const grossValue = it.gross_value != null ? Number(it.gross_value) : +(qty * rate * nos).toFixed(2)
      if (!hasGstRate) {
        return {
          ...it,
          has_gst_rate: false,
          gross_value: grossValue,
          taxable_value: null,
          gst_amount: null,
        }
      }
      const pct = Number(it.gst_rate_percent)
      const taxable = it.taxable_value != null ? Number(it.taxable_value) : calcInclusiveLineTaxable(rate, nos, qty, pct)
      const gstAmt = it.gst_amount != null ? Number(it.gst_amount) : +((taxable * pct) / 100).toFixed(2)
      return {
        ...it,
        has_gst_rate: true,
        gross_value: grossValue,
        taxable_value: taxable,
        gst_amount: gstAmt,
      }
    })
  }, [rawItems])

  const priceSummary = useMemo(() => {
    const chargesTotal = charges.reduce((s, c) => s + (Number(c.amount) || 0), 0)
    const totalQty = items.reduce((s, it) => s + (Number(it.order_quantity) || 0), 0)
    const totalWeightKg = items.reduce((s, it) => s + (Number(it.alternate_qty_kg) || 0), 0)
    const hasMissingGst = Boolean(order?.tax?.hasMissingGst) || items.some((it) => !it.has_gst_rate)
    const grossTotal = Number(
      order?.tax?.grossTotal ?? (+(items.reduce((s, it) => s + (Number(it.gross_value) || 0), 0) + chargesTotal).toFixed(2))
    )
    const tax = order?.tax
    if (hasMissingGst || tax?.hasMissingGst) {
      return {
        isInterState: Boolean(tax?.isInterState ?? isInterStateFallback),
        hasMissingGst: true,
        grossTotal,
        totalQty,
        totalWeightKg,
        itemsTaxable: null as number | null,
        chargesTotal,
        totalTaxableValue: null as number | null,
        cgst: null as number | null,
        sgst: null as number | null,
        igst: null as number | null,
        roundingOff: null as number | null,
        grandTotal: null as number | null,
      }
    }
    if (tax) {
      const itemsTaxable = +((tax.totalTaxableValue || 0) - chargesTotal).toFixed(2)
      return {
        isInterState: Boolean(tax.isInterState),
        hasMissingGst: false,
        grossTotal,
        totalQty,
        totalWeightKg,
        itemsTaxable,
        chargesTotal,
        totalTaxableValue: Number(tax.totalTaxableValue) || 0,
        cgst: Number(tax.cgst) || 0,
        sgst: Number(tax.sgst) || 0,
        igst: Number(tax.igst) || 0,
        roundingOff: Number(tax.roundingOff) || 0,
        grandTotal: Number(tax.grandTotal) || 0,
      }
    }
    const itemsTaxable = +items.reduce((s, it) => s + (Number(it.taxable_value) || 0), 0).toFixed(2)
    let cgst = 0
    let sgst = 0
    let igst = 0
    items.forEach((it) => {
      const pct = Number(it.gst_rate_percent) || 0
      const lineTax = ((Number(it.taxable_value) || 0) * pct) / 100
      if (isInterStateFallback) igst += Math.round((lineTax + Number.EPSILON) * 100) / 100
      else {
        const half = Math.round(((lineTax / 2) + Number.EPSILON) * 100) / 100
        cgst += half
        sgst += half
      }
    })
    const totalTaxableValue = +(itemsTaxable + chargesTotal).toFixed(2)
    const preRound = totalTaxableValue + cgst + sgst + igst
    const grandTotal = Math.round(preRound)
    const roundingOff = +(grandTotal - preRound).toFixed(2)
    return {
      isInterState: isInterStateFallback,
      hasMissingGst: false,
      grossTotal,
      totalQty,
      totalWeightKg,
      itemsTaxable,
      chargesTotal,
      totalTaxableValue,
      cgst: +cgst.toFixed(2),
      sgst: +sgst.toFixed(2),
      igst: +igst.toFixed(2),
      roundingOff,
      grandTotal,
    }
  }, [order, items, charges, isInterStateFallback])

  const gstRates = Array.from(new Set<number>(items.map((it) => Number(it.gst_rate_percent) || 0).filter((n) => n > 0)))
  const uniformGstRate = gstRates.length === 1 ? gstRates[0] : null
  const missingGstSkuNames = Array.from(
    new Set(
      items
        .filter((it) => it.gst_rate_percent == null || it.gst_rate_percent === "")
        .map((it) => String(it.sku_name || "Item").trim())
        .filter(Boolean)
    )
  )

  const [sort, setSort] = usePersistedSort(STAGE_KEY, null)
  const handleSort = (field: string) => {
    if (sort?.field === field) setSort({ field, dir: sort.dir === "asc" ? "desc" : "asc" })
    else setSort({ field, dir: "asc" })
  }
  const [columnFilters, setColumnFilters] = useState<Record<string, string>>({})
  const filteredItems = useMemo(() => {
    const active = Object.entries(columnFilters).filter(([, v]) => v && v.trim())
    if (active.length === 0) return items
    return items.filter((row) =>
      active.every(([id, v]) => {
        const raw = id === "approval_status"
          ? (row.approval_status === "true" ? "Approved" : row.approval_status === "false" ? "Rejected" : row.approval_status || "Pending")
          : row[id]
        const hay = NUMBER_ITEM_COLS.has(id)
          ? (id === "gst_amount" || id === "taxable_value" || id === "rate_of_material" || id === "gst_rate_percent"
              ? fmtAmount(raw, decOf(id))
              : fmtNum(raw, decOf(id)))
          : String(raw ?? "")
        return matchesSearch(hay, v.toLowerCase().trim())
      })
    )
  }, [items, columnFilters, wd])
  const itemTotals = useMemo(() => {
    const t: Record<string, number> = {}
    TOTAL_ITEM_COLS.forEach((id) => { t[id] = filteredItems.reduce((sum, r) => sum + (Number(r[id]) || 0), 0) })
    return t
  }, [filteredItems])
  const sortedItems = useMemo(() => {
    if (!sort) return filteredItems
    const col = ITEM_COLUMNS.find((c) => c.id === sort.field)
    const type: ColType = col?.type || "text"
    return [...filteredItems].sort((a, b) => {
      const cmp = compareValues(a[sort.field], b[sort.field], type)
      return sort.dir === "asc" ? cmp : -cmp
    })
  }, [filteredItems, sort])

  const [visibleColumns, setVisibleColumns] = usePersistedColumns(STAGE_KEY, DEFAULT_ITEM_COLUMN_IDS, NEW_ITEM_COLS, DEFAULT_ITEM_COLUMN_IDS)
  const [columnOrder, setColumnOrder] = useColumnOrder(STAGE_KEY, DEFAULT_ITEM_COLUMN_IDS)
  const orderedVisibleCols = useMemo(
    () =>
      columnOrder
        .map((colId) => ITEM_COLUMNS.find((c) => c.id === colId))
        .filter((c): c is typeof ITEM_COLUMNS[number] => !!c && visibleColumns.includes(c.id)),
    [columnOrder, visibleColumns]
  )
  const handleColumnReorder = useCallback(
    (newVisibleOrder: string[]) => {
      const hiddenCols = columnOrder.filter((cid) => !visibleColumns.includes(cid))
      setColumnOrder([...newVisibleOrder, ...hiddenCols])
    },
    [columnOrder, visibleColumns, setColumnOrder]
  )

  const renderItemCell = (row: any, colId: string) => {
    const widthClass = ITEM_COL_WIDTH[colId] || ""
    const alignClass = cn("px-4", widthClass, NUMBER_ITEM_COLS.has(colId) && "text-right font-mono tabular-nums whitespace-nowrap")
    switch (colId) {
      case "sku_name":
        return <TableCell key={colId} className={cn("font-medium whitespace-normal break-words px-4", widthClass)}>{row.sku_name || "—"}</TableCell>
      case "uom":
        return <TableCell key={colId} className={cn("px-4", widthClass)}>{row.uom || "—"}</TableCell>
      case "order_quantity":
        return <TableCell key={colId} className={alignClass}>{fmtNum(row.order_quantity, DECIMALS.order_quantity)}</TableCell>
      case "alternate_qty_kg":
        return <TableCell key={colId} className={alignClass}>{fmtNum(row.alternate_qty_kg, wd)}</TableCell>
      case "rate_of_material":
        return (
          <TableCell key={colId} className={alignClass}>
            {fmtAmount(row.rate_of_material, DECIMALS.rate_of_material)}
            {Number(row.nos_per_main_uom) > 1 && (
              <span className="ml-1 font-sans text-[10px] text-slate-400">×{Number(row.nos_per_main_uom)}</span>
            )}
          </TableCell>
        )
      case "gst_rate_percent":
        return (
          <TableCell key={colId} className={alignClass}>
            {row.gst_rate_percent != null && row.gst_rate_percent !== ""
              ? fmtNum(row.gst_rate_percent, 2)
              : <span className="font-sans text-[11px] font-semibold text-amber-700">Not set</span>}
          </TableCell>
        )
      case "gst_amount":
        return <TableCell key={colId} className={alignClass}>{row.gst_amount != null ? fmtAmount(row.gst_amount, 2) : "—"}</TableCell>
      case "taxable_value":
        return <TableCell key={colId} className={cn(alignClass, "font-semibold text-slate-900")}>{row.taxable_value != null ? fmtAmount(row.taxable_value, 2) : "—"}</TableCell>
      case "oil_type":
        return <TableCell key={colId} className={cn("px-4", widthClass)}>{row.oil_type || "—"}</TableCell>
      case "approval_status":
        return <TableCell key={colId} className={cn("px-4", widthClass)}>{row.approval_status ? stage3Badge(row.approval_status === "true" ? "Approved" : row.approval_status === "false" ? "Rejected" : row.approval_status) : <span className="text-slate-400">Pending</span>}</TableCell>
      default:
        return null
    }
  }

  if (!orderId) return null

  return (
    <Dialog open={!!orderId} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-[1250px] max-h-[95vh] p-0 gap-0 flex flex-col overflow-hidden">
        <DialogHeader className="px-4 sm:px-6 py-4 pr-10 sm:pr-12 border-b shrink-0" style={{ background: "oklch(0.97 0.012 245)" }}>
          <div className="flex items-center justify-between gap-4 flex-wrap w-full">
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl shrink-0" style={{ background: "oklch(0.42 0.18 265 / 0.12)" }}>
                <FileText className="h-4 w-4" style={{ color: "oklch(0.42 0.18 265)" }} />
              </div>
              <DialogTitle className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
                {order ? order.order_no : "Loading..."}
              </DialogTitle>
              {order && stage3Badge(order.stage3_status)}
            </div>

            <div className="flex items-center gap-3">
              {order && (
                <>
                  <div className="hidden sm:block text-right mr-2">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Total Order Amount</p>
                    <p className={cn("font-mono text-base font-black tabular-nums", priceSummary.hasMissingGst ? "text-red-600" : "text-blue-700")}>
                      {priceSummary.grandTotal == null ? "—" : `₹ ${fmtAmount(priceSummary.grandTotal, 2)}`}
                    </p>
                  </div>
                  <Button variant="outline" size="sm" onClick={loadDetail} disabled={isLoading} className="h-8 bg-white">
                    <RefreshCw className={cn("h-3.5 w-3.5 mr-1", isLoading && "animate-spin")} /> Refresh
                  </Button>
                  {(() => {
                    const isSavedOrder = Boolean(order.is_saved || order.stage3_status === "Saved")
                    const isReqModOrder = order.stage3_status === "Required Modification"
                    const canEditOrder = isSavedOrder || isReqModOrder
                    return (
                      <Button
                        size="sm"
                        className={cn(
                          "h-8",
                          isReqModOrder
                            ? "bg-amber-500 hover:bg-amber-600 text-white"
                            : isSavedOrder
                            ? "bg-blue-600 hover:bg-blue-700 text-white"
                            : ""
                        )}
                        disabled={!canEditOrder || isReadOnly}
                        title={
                          isReadOnly
                            ? "View only access"
                            : !canEditOrder
                            ? "Only Saved orders or orders marked 'Required Modification' at Stage 3 can be edited"
                            : isSavedOrder
                            ? "Edit saved order"
                            : "Modify order"
                        }
                        onClick={() => setIsModifyOpen(true)}
                      >
                        <Pencil className="h-3.5 w-3.5 mr-1" /> {isSavedOrder ? "Edit" : "Modify"}
                      </Button>
                    )
                  })()}
                </>
              )}
            </div>
          </div>
          <DialogDescription className="mt-1 ml-[calc(2rem+0.625rem)] flex flex-wrap items-center gap-2 text-left text-sm font-semibold text-slate-800">
            <span>{order ? order.customer_name || "—" : ""}</span>
            {order?.customer_code && (
              <span className="rounded-md bg-blue-100/80 px-2 py-0.5 font-mono text-[11px] font-bold text-blue-700">
                {order.customer_code}
              </span>
            )}
            {order?.depot_name && (
              <span className="text-xs font-medium text-slate-500">· {order.depot_name}</span>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 space-y-6">
          {isLoading ? (
            <div className="flex justify-center items-center py-12">
              <div className="h-8 w-8 animate-spin text-blue-600 rounded-full border-4 border-blue-200 border-t-blue-600" />
            </div>
          ) : !order ? (
            <div className="text-center py-12 text-slate-500">Order not found.</div>
          ) : (
            <>

      {/* ── Order Summary ── */}
      <Card className="border-slate-200/80 shadow-none bg-slate-50/50">
        <CardHeader>
          <div className="flex items-center gap-2">
            <CardTitle>Order Details</CardTitle>
          </div>
          <CardDescription>Stage 3 (Approval of Order) decision: {order.stage3_actual_at ? formatDateTime(order.stage3_actual_at) : "not yet decided"}</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 text-sm">
          <div className="col-span-2 sm:col-span-3 lg:col-span-4 rounded-lg border border-blue-100 bg-white px-3.5 py-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Customer Name</p>
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              <p className="text-base font-bold text-slate-900">{order.customer_name || "—"}</p>
              {order.customer_code && (
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
                  {order.customer_code}
                </span>
              )}
            </div>
          </div>
          <div><p className="text-muted-foreground text-xs">DO Date</p><p className="font-medium">{formatDate(order.party_so_date)}</p></div>
          <div><p className="text-muted-foreground text-xs">Manual Sauda No.</p><p className="font-medium">{order.manual_sauda_no || "—"}</p></div>
          <div><p className="text-muted-foreground text-xs">Dispatch From</p><p className="font-medium">{order.depot_name || "—"}</p></div>
          <div><p className="text-muted-foreground text-xs">Broker</p><p className="font-medium">{order.broker_name || "—"}</p></div>
          <div><p className="text-muted-foreground text-xs">Order Punch By</p><p className="font-medium">{order.order_punch_by || "—"}</p></div>
          <div><p className="text-muted-foreground text-xs">Actual Datetime</p><p className="font-medium">{formatDateTime(order.order_punch_at || order.created_at)}</p></div>
          <div><p className="text-muted-foreground text-xs">Expected Delivery Date</p><p className="font-medium">{formatDate(order.delivery_date)}</p></div>
          <div><p className="text-muted-foreground text-xs">Payment Terms</p><p className="font-medium">{order.payment_terms || "—"}</p></div>
          <div className="col-span-2 sm:col-span-3 lg:col-span-4"><p className="text-muted-foreground text-xs">Remarks</p><p className="font-medium">{order.order_punch_remarks || "—"}</p></div>
          <div className="col-span-2"><p className="text-muted-foreground text-xs">Customer Address</p><p className="font-medium">{dedupeAddressText(order.customer_address) || "—"}</p></div>
          <div className="col-span-2"><p className="text-muted-foreground text-xs">Delivery Address</p><p className="font-medium">{dedupeAddressText(order.customer_delivery_address) || "—"}</p></div>
        </CardContent>
      </Card>

      {/* ── Line Items (with its own column toggle/reorder/sort, per Section 11) ── */}
      <Card className="border border-slate-200/80 shadow-none overflow-hidden bg-slate-50/50">
        <CardHeader className="p-4 sm:p-5 flex flex-row items-center justify-between bg-slate-50/80 border-b border-slate-200/80">
          <div>
            <CardTitle className="text-lg font-bold">Line Items</CardTitle>
            <CardDescription className="text-xs">{items.length} SKU line(s) on this order</CardDescription>
          </div>
          {(isAdmin || isFeatureEnabled('can_toggle_columns')) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="h-8 bg-white">
                  <Settings2 className="mr-1.5 h-3.5 w-3.5" /> Columns
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-[220px]" collisionPadding={16}>
                <ColumnToggleContent columns={ITEM_COLUMNS} visibleColumns={visibleColumns} setVisibleColumns={setVisibleColumns} />
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table className="table-fixed">
              <TableHeader className="bg-slate-50 border-b">
                <TableRow>
                  {orderedVisibleCols.map((col) => (
                    <TableHead key={`search-${col.id}`} className={cn("whitespace-nowrap align-top pt-2.5 pb-1 px-4", ITEM_COL_WIDTH[col.id], NUMBER_ITEM_COLS.has(col.id) && "text-right")}>
                      <Input
                        placeholder="Search..."
                        value={columnFilters[col.id] || ""}
                        onChange={(e) => setColumnFilters((p) => ({ ...p, [col.id]: e.target.value }))}
                        className={cn(
                          "h-7 text-[10px] w-full px-2.5 py-0 bg-slate-50 hover:bg-slate-100 focus:bg-white border-slate-200/70 focus:border-blue-400 focus-visible:ring-2 focus-visible:ring-blue-100/50 shadow-2xs rounded-md transition-all placeholder:text-slate-400/80 font-medium text-slate-700",
                          NUMBER_ITEM_COLS.has(col.id) ? "text-right" : "text-left"
                        )}
                      />
                    </TableHead>
                  ))}
                </TableRow>
                {sortedItems.length > 0 && (
                  <TableRow className="bg-slate-100/90 border-b-2 border-slate-300 font-bold text-xs text-slate-800 hover:bg-slate-100/90 shadow-sm z-10">
                    {orderedVisibleCols.map((col, idx) => {
                      const alignClass = cn("px-4", NUMBER_ITEM_COLS.has(col.id) && "text-right tabular-nums")
                      if (idx === 0) {
                        return <TableCell key={`total-${col.id}`} className={cn("font-black text-slate-900 uppercase tracking-wider text-[11px]", alignClass)}>Total ({sortedItems.length})</TableCell>
                      }
                      if (TOTAL_ITEM_COLS.includes(col.id)) {
                        const isTaxCol = col.id === "gst_amount" || col.id === "taxable_value"
                        const formatted = isTaxCol
                          ? (priceSummary.hasMissingGst ? "—" : fmtAmount(itemTotals[col.id], 2))
                          : fmtNum(itemTotals[col.id], decOf(col.id))
                        return <TableCell key={`total-${col.id}`} className={cn("font-mono font-black text-blue-700", alignClass)}>{formatted}</TableCell>
                      }
                      return <TableCell key={`total-${col.id}`} className={cn("text-slate-400 font-normal", alignClass)}></TableCell>
                    })}
                  </TableRow>
                )}
                <TableRow>
                  <ColumnDragProvider
                    columnIds={orderedVisibleCols.map((c) => c.id)}
                    onReorder={handleColumnReorder}
                    disabled={!isAdmin && !isFeatureEnabled('can_reorder_columns')}
                  >
                    {orderedVisibleCols.map((col) => (
                      <SortableTableHead key={col.id} id={col.id} className={cn("whitespace-nowrap px-4", ITEM_COL_WIDTH[col.id], NUMBER_ITEM_COLS.has(col.id) && "text-right")}>
                        <div
                          className={cn("flex items-center gap-1 cursor-pointer select-none hover:text-blue-600 w-full", NUMBER_ITEM_COLS.has(col.id) ? "justify-end" : "justify-start")}
                          onClick={canSortColumns ? () => handleSort(col.id) : undefined}
                        >
                          <span>{col.label}</span>
                          {sort?.field === col.id ? <span className="text-blue-600 text-[10px]">{sort.dir === "asc" ? "▲" : "▼"}</span> : null}
                        </div>
                      </SortableTableHead>
                    ))}
                  </ColumnDragProvider>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedItems.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={orderedVisibleCols.length || 1} className="text-center py-10 text-muted-foreground">No line items</TableCell>
                  </TableRow>
                ) : (
                  sortedItems.map((row: any) => (
                    <TableRow key={row.id}>{orderedVisibleCols.map((col) => renderItemCell(row, col.id))}</TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* ── Ledger Details (Additional Charges) ── */}
      <Card className="border border-slate-200/80 shadow-none bg-slate-50/50">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <Receipt className="h-4 w-4 text-blue-600" />
              Ledger Details
            </CardTitle>
            <span className="font-mono text-xs font-bold text-blue-700">
              Total: ₹{fmtAmount(priceSummary.chargesTotal, 2)}
            </span>
          </div>
          <CardDescription className="text-xs">Additional taxable ledger charges attached to this order.</CardDescription>
        </CardHeader>
        <CardContent>
          {charges.length === 0 ? (
            <p className="text-xs text-slate-500">No additional ledger charges added on this order.</p>
          ) : (
            <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
              <ul className="divide-y divide-slate-100 text-sm">
                {charges.map((c: any) => (
                  <li key={c.id} className="flex items-center justify-between px-4 py-2.5">
                    <span className="font-medium text-slate-800">
                      {c.ledger_name || `Ledger ${c.ledger_id}`}
                      <span className="ml-2 rounded-full bg-amber-100 px-1.5 py-px text-[9px] font-bold uppercase tracking-wide text-amber-700">
                        No GST
                      </span>
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-slate-900">
                      ₹{fmtAmount(Number(c.amount) || 0, 2)}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2 text-xs">
                <span className="font-bold uppercase tracking-wide text-slate-600">Ledger Charges Total (₹)</span>
                <span className="font-mono font-black text-blue-700">₹{fmtAmount(priceSummary.chargesTotal, 2)}</span>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Price Summary & Total Amount ── */}
      <Card className="border border-slate-200/80 shadow-none bg-slate-50/50">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-bold flex items-center gap-2">
            <IndianRupee className="h-4 w-4 text-blue-600" />
            Price Summary &amp; Total Amount
          </CardTitle>
          <CardDescription className="text-xs">Order weight, quantity, taxable value, GST breakdown, and final rounded order amount.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {missingGstSkuNames.length > 0 && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              <span className="font-bold">GST rate not set in SKU Master</span> for{" "}
              <span className="font-semibold">{missingGstSkuNames.join(", ")}</span> — Taxable Value, GST breakdown, and Total Order Amount cannot be calculated until set in SKU Master.
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-lg border border-blue-100 bg-blue-50/80 px-4 py-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total Order Weight (KG)</p>
              <p className="font-mono text-sm font-bold text-blue-700">{fmtWeight(priceSummary.totalWeightKg, wd)}</p>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total Order Qty</p>
              <p className="font-mono text-sm font-bold text-blue-700">{fmtNum(priceSummary.totalQty, 3)}</p>
            </div>
            <div className="sm:text-right">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total Taxable Amount (₹)</p>
              <p className={cn("font-mono text-sm font-bold", priceSummary.totalTaxableValue == null ? "text-red-600" : "text-blue-700")}>
                {priceSummary.totalTaxableValue == null ? "—" : `₹${fmtAmount(priceSummary.totalTaxableValue, 2)}`}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs">
              <span className={cn(
                "rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide",
                priceSummary.isInterState ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700"
              )}>
                {priceSummary.isInterState ? "Other State (IGST)" : "Same State (CGST + SGST)"}
              </span>
              <span className="font-medium text-slate-600">
                {order.depot_state_name || order.depot_name || "—"} <span className="text-slate-400">→</span> {order.customer_state_name || order.customer_state_short_name || "—"}
              </span>
            </div>
            <div className="divide-y divide-slate-100 text-sm">
              {priceSummary.hasMissingGst && (
                <div className="flex items-center justify-between bg-slate-50/70 px-4 py-2">
                  <span className="text-xs text-slate-600">Gross Value (Qty × Rate + Charges, Incl. Taxes) (₹)</span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900">₹{fmtAmount(priceSummary.grossTotal, 2)}</span>
                </div>
              )}
              <div className="flex items-center justify-between px-4 py-2">
                <span className="text-xs text-slate-600">Items Taxable Value (₹)</span>
                <span className="font-mono font-semibold tabular-nums text-slate-900">
                  {priceSummary.itemsTaxable == null ? "—" : `₹${fmtAmount(priceSummary.itemsTaxable, 2)}`}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-2">
                <span className="text-xs text-slate-600">Additional Ledger Charges (₹)</span>
                <span className="font-mono font-semibold tabular-nums text-slate-900">₹{fmtAmount(priceSummary.chargesTotal, 2)}</span>
              </div>
              <div className="flex items-center justify-between bg-slate-50/70 px-4 py-2">
                <span className="text-xs font-semibold text-slate-700">Total Taxable Value (₹)</span>
                <span className="font-mono font-bold tabular-nums text-slate-900">
                  {priceSummary.totalTaxableValue == null ? "—" : `₹${fmtAmount(priceSummary.totalTaxableValue, 2)}`}
                </span>
              </div>
              {priceSummary.hasMissingGst ? (
                <div className="flex items-center justify-between px-4 py-2">
                  <span className="text-xs text-slate-600">CGST / SGST / IGST (₹)</span>
                  <span className="font-mono font-semibold tabular-nums text-slate-400">—</span>
                </div>
              ) : priceSummary.isInterState ? (
                <div className="flex items-center justify-between px-4 py-2">
                  <span className="text-xs text-slate-600">
                    IGST{uniformGstRate != null ? ` @ ${fmtNum(uniformGstRate, 2)}%` : ""} (₹)
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900">₹{fmtAmount(priceSummary.igst || 0, 2)}</span>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between px-4 py-2">
                    <span className="text-xs text-slate-600">
                      CGST{uniformGstRate != null ? ` @ ${fmtNum(uniformGstRate / 2, 2)}%` : ""} (₹)
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-slate-900">₹{fmtAmount(priceSummary.cgst || 0, 2)}</span>
                  </div>
                  <div className="flex items-center justify-between px-4 py-2">
                    <span className="text-xs text-slate-600">
                      SGST{uniformGstRate != null ? ` @ ${fmtNum(uniformGstRate / 2, 2)}%` : ""} (₹)
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-slate-900">₹{fmtAmount(priceSummary.sgst || 0, 2)}</span>
                  </div>
                </>
              )}
              <div className="flex items-center justify-between px-4 py-2">
                <span className="text-xs text-slate-600">Rounding Off (₹)</span>
                <span className="font-mono font-semibold tabular-nums text-slate-600">
                  {priceSummary.roundingOff == null
                    ? "—"
                    : `${priceSummary.roundingOff >= 0 ? "+" : "-"}${fmtAmount(Math.abs(priceSummary.roundingOff), 2)}`}
                </span>
              </div>
              <div className="flex items-center justify-between bg-blue-50 px-4 py-3">
                <span className="text-sm font-extrabold uppercase tracking-wide text-blue-800">Total Order Amount (₹)</span>
                <span className={cn("font-mono text-base font-black tabular-nums", priceSummary.grandTotal == null ? "text-red-600" : "text-blue-800")}>
                  {priceSummary.grandTotal == null ? "—" : `₹${fmtAmount(priceSummary.grandTotal, 2)}`}
                </span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
      </>
      )}
      </div>

      <Dialog open={isModifyOpen} onOpenChange={(open) => { if (!open) setIsModifyOpen(false) }}>
        <DialogContent className="w-[calc(100vw-1rem)] sm:w-[95vw] sm:!max-w-[95vw] max-h-[95dvh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>
              {order?.stage3_status === "Required Modification"
                ? `Modify Order — ${order?.order_no}`
                : `Edit Saved Order — ${order?.order_no}`}
            </DialogTitle>
            <DialogDescription>
              {order?.stage3_status === "Required Modification"
                ? "Update order details, save draft changes, or confirm the order to move it forward to approval."
                : "Update saved order details, copy the WhatsApp message, or confirm the order to move it to approval."}
            </DialogDescription>
          </DialogHeader>
          <OrderPunchForm
            initialOrder={order}
            onCancel={() => setIsModifyOpen(false)}
            onSaved={() => loadDetail()}
            onSuccess={() => { setIsModifyOpen(false); loadDetail() }}
          />
        </DialogContent>
      </Dialog>
      </DialogContent>
    </Dialog>
  )
}
