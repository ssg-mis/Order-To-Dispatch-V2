"use client"

import { useState, useEffect, useCallback, Suspense } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { StagePagination } from "@/components/stage-list"
import { useToast } from "@/hooks/use-toast"
import { orderApi } from "@/lib/api-service"
import { extractErrorMessage } from "@/lib/error-message"
import { fmtDate, fmtDateTime, fmtNum, fmtAmount } from "@/lib/table-format"
import { ArrowLeft, RefreshCw, Search, History, Eye, ArrowRight, RotateCcw } from "lucide-react"
import { cn } from "@/lib/utils"

interface ModificationChange {
  field: string
  label: string
  before: string
  after: string
}

interface ModificationRecord {
  id: number
  order_id: number
  order_no: string
  stage: string
  requested_from_stage: string | null
  action: string
  modification_remarks: string | null
  modified_by_user_id: number | null
  modified_by_name: string | null
  modified_at: string
  before_snapshot: any
  after_snapshot: any
  changes: ModificationChange[]
}

const ACTION_META: Record<string, { label: string; className: string }> = {
  confirm: {
    label: "Confirmed → Approval",
    className: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
  save_draft: {
    label: "Saved Draft",
    className: "bg-blue-100 text-blue-800 border-blue-200",
  },
  update: {
    label: "Modified & Sent",
    className: "bg-amber-100 text-amber-800 border-amber-200",
  },
}

const HEADER_DISPLAY_ROWS: { key: string; label: string; format?: (v: any) => string }[] = [
  { key: "customer_name", label: "Customer" },
  { key: "depot_name", label: "Dispatch Depot" },
  { key: "order_through", label: "Order Through" },
  { key: "broker_name", label: "Broker" },
  { key: "salesperson_name", label: "Salesperson" },
  { key: "party_so_date", label: "DO Date", format: (v) => (v ? fmtDate(v) : "—") },
  { key: "delivery_date", label: "Delivery Date", format: (v) => (v ? fmtDate(v) : "—") },
  { key: "payment_terms", label: "Payment Terms" },
  {
    key: "type_of_transporting",
    label: "Transport Type",
    format: (v) => (v === "self" ? "FOR" : v === "others" ? "EX-Depot" : v || "—"),
  },
  {
    key: "advance_payment_to_be_taken",
    label: "Advance Payment",
    format: (v) => (v === true ? "YES" : v === false ? "NO" : "—"),
  },
  {
    key: "advance_amount",
    label: "Advance Amount",
    format: (v) => (v != null && v !== "" ? `₹${fmtAmount(Number(v), 2)}` : "—"),
  },
  { key: "customer_address", label: "Customer Address" },
  { key: "customer_delivery_address", label: "Delivery Address" },
  { key: "manual_sauda_no", label: "Manual Sauda No." },
  { key: "order_punch_remarks", label: "Remarks" },
]

function ModificationHistoryContent() {
  const { toast } = useToast()
  const searchParams = useSearchParams()
  const initialOrderNo = searchParams.get("orderNo") || ""

  const [records, setRecords] = useState<ModificationRecord[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [search, setSearch] = useState(initialOrderNo)
  const [actionFilter, setActionFilter] = useState("ALL")
  const [startDate, setStartDate] = useState("")
  const [endDate, setEndDate] = useState("")
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [total, setTotal] = useState(0)
  const [selectedRecord, setSelectedRecord] = useState<ModificationRecord | null>(null)

  const loadHistory = useCallback(async () => {
    try {
      setIsLoading(true)
      const res = await orderApi.getModificationHistory({
        search: search.trim() || undefined,
        action: actionFilter !== "ALL" ? actionFilter : undefined,
        start_date: startDate || undefined,
        end_date: endDate || undefined,
        page,
        limit: 25,
      })
      if (res.success && res.data) {
        setRecords(res.data.records || [])
        setTotalPages(res.data.pagination?.totalPages || 1)
        setTotal(res.data.pagination?.total || 0)
      } else {
        toast({ title: "Error", description: res.message || "Failed to load modification history", variant: "destructive" })
      }
    } catch (error: any) {
      toast({ title: "Error", description: extractErrorMessage(error), variant: "destructive" })
    } finally {
      setIsLoading(false)
    }
  }, [search, actionFilter, startDate, endDate, page, toast])

  useEffect(() => {
    const timer = setTimeout(() => {
      loadHistory()
    }, 200)
    return () => clearTimeout(timer)
  }, [loadHistory])

  const resetFilters = () => {
    setSearch("")
    setActionFilter("ALL")
    setStartDate("")
    setEndDate("")
    setPage(1)
  }

  const renderSnapshotColumn = (title: string, snap: any, tone: "before" | "after") => {
    const ord = snap?.order || {}
    const items: any[] = Array.isArray(snap?.items) ? snap.items : []
    const charges: any[] = Array.isArray(snap?.charges) ? snap.charges : []
    const borderClass = tone === "before" ? "border-rose-200 bg-rose-50/30" : "border-emerald-200 bg-emerald-50/30"
    const headerBg = tone === "before" ? "bg-rose-50 text-rose-800 border-rose-200" : "bg-emerald-50 text-emerald-800 border-emerald-200"

    return (
      <div className={cn("rounded-xl border overflow-hidden", borderClass)}>
        <div className={cn("px-4 py-2.5 border-b font-bold text-xs uppercase tracking-wider", headerBg)}>
          {title}
        </div>
        <div className="p-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-xs">
            {HEADER_DISPLAY_ROWS.map((row) => {
              const raw = ord[row.key]
              const display = row.format ? row.format(raw) : (raw || "—")
              return (
                <div key={row.key} className="space-y-0.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{row.label}</p>
                  <p className="font-medium text-slate-800 break-words">{String(display)}</p>
                </div>
              )
            })}
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Order Items ({items.length})</p>
            <div className="rounded-lg border border-slate-200 bg-white overflow-x-auto">
              <Table className="text-xs">
                <TableHeader>
                  <TableRow className="bg-slate-50">
                    <TableHead className="h-8 px-2.5">SKU</TableHead>
                    <TableHead className="h-8 px-2.5 text-right">Qty</TableHead>
                    <TableHead className="h-8 px-2.5 text-right">Rate (₹)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={3} className="text-center text-slate-400 py-3">No items</TableCell>
                    </TableRow>
                  ) : (
                    items.map((it: any, idx: number) => {
                      const rate = it.rate_of_material ?? it.final_rate
                      return (
                        <TableRow key={it.id || idx}>
                          <TableCell className="px-2.5 py-1.5 font-medium">{it.sku_name || `SKU #${it.sku_id}`}</TableCell>
                          <TableCell className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                            {it.order_quantity != null ? `${fmtNum(it.order_quantity, 3)} ${it.uom || ""}`.trim() : "—"}
                          </TableCell>
                          <TableCell className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                            {rate != null ? fmtAmount(rate, 2) : "—"}
                          </TableCell>
                        </TableRow>
                      )
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Ledger Charges ({charges.length})</p>
            {charges.length === 0 ? (
              <p className="text-xs text-slate-400">No ledger charges</p>
            ) : (
              <div className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-100">
                {charges.map((c: any, idx: number) => (
                  <div key={c.id || idx} className="flex justify-between items-center px-3 py-1.5 text-xs">
                    <span className="font-medium text-slate-700">{c.ledger_name || `Ledger #${c.ledger_id}`}</span>
                    <span className="font-mono tabular-nums font-semibold">₹{fmtAmount(c.amount, 2)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="p-3 sm:px-6 sm:py-4 max-w-full space-y-4">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <SidebarTrigger className="-ml-1" />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Button asChild variant="outline" size="sm" className="h-7 px-2.5 text-xs gap-1">
                <Link href="/order-punch">
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Order Punch
                </Link>
              </Button>
              <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200 text-[11px]">
                Stage 1: Order Punch
              </Badge>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight mt-1 flex items-center gap-2">
              <History className="h-5 w-5 text-blue-600" />
              Order Modification History
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Before &amp; after audit log of every order modified after a modification request.
            </p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={loadHistory} disabled={isLoading} className="gap-1.5 self-start sm:self-auto">
          <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {/* Filters */}
      <Card className="border border-slate-200/80 shadow-xs">
        <CardContent className="p-3 sm:p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div className="lg:col-span-2 space-y-1">
              <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Search</label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <Input
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1) }}
                  placeholder="Search DO No., Customer, User, Remark..."
                  className="pl-9 h-9 text-sm"
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Modified From</label>
              <Input
                type="date"
                value={startDate}
                onChange={(e) => { setStartDate(e.target.value); setPage(1) }}
                className="h-9 text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Modified To</label>
              <Input
                type="date"
                value={endDate}
                onChange={(e) => { setEndDate(e.target.value); setPage(1) }}
                className="h-9 text-xs"
              />
            </div>
            <div className="flex gap-2 items-end">
              <div className="flex-1 space-y-1">
                <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Action</label>
                <Select value={actionFilter} onValueChange={(v) => { setActionFilter(v); setPage(1) }}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Actions</SelectItem>
                    <SelectItem value="confirm">Confirmed → Approval</SelectItem>
                    <SelectItem value="save_draft">Saved Draft</SelectItem>
                    <SelectItem value="update">Modified &amp; Sent</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" title="Reset filters" onClick={resetFilters}>
                <RotateCcw className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* History Table */}
      <Card className="border border-slate-200/80 shadow-xs overflow-clip py-0 gap-0">
        <CardHeader className="py-3 px-4 border-b bg-slate-50/70">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-sm font-bold text-slate-800">Modification Log ({total})</CardTitle>
              <CardDescription className="text-xs">Click &quot;Before / After&quot; on any row to inspect exact changes.</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/60 text-xs">
                  <TableHead className="px-4 whitespace-nowrap">Modification Date</TableHead>
                  <TableHead className="px-4 whitespace-nowrap">DO No.</TableHead>
                  <TableHead className="px-4 whitespace-nowrap">Customer</TableHead>
                  <TableHead className="px-4 whitespace-nowrap">Stage</TableHead>
                  <TableHead className="px-4 whitespace-nowrap">Action</TableHead>
                  <TableHead className="px-4 whitespace-nowrap">Modified By</TableHead>
                  <TableHead className="px-4">Approver Remark</TableHead>
                  <TableHead className="px-4">Changes (Before → After)</TableHead>
                  <TableHead className="px-4 text-center whitespace-nowrap">Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  [...Array(5)].map((_, i) => (
                    <TableRow key={i} className="opacity-50">
                      {[...Array(9)].map((__, j) => (
                        <TableCell key={j} className="px-4 py-3"><div className="h-4 w-full bg-slate-200 animate-pulse rounded" /></TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : records.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="text-center py-16 text-muted-foreground">
                      <div className="flex flex-col items-center gap-2">
                        <History className="h-10 w-10 text-slate-300" />
                        <p className="font-medium">No modification history found</p>
                        <p className="text-xs text-slate-400">Modifications made to returned orders in Order Punch will appear here.</p>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  records.map((rec) => {
                    const actMeta = ACTION_META[rec.action] || { label: rec.action, className: "bg-slate-100 text-slate-700" }
                    const customerName = rec.after_snapshot?.order?.customer_name || rec.before_snapshot?.order?.customer_name || "—"
                    const changeList = Array.isArray(rec.changes) ? rec.changes : []
                    return (
                      <TableRow key={rec.id} className="hover:bg-slate-50/70">
                        <TableCell className="px-4 py-3 whitespace-nowrap text-xs font-medium text-slate-700">
                          {fmtDateTime(rec.modified_at)}
                        </TableCell>
                        <TableCell className="px-4 py-3 whitespace-nowrap font-mono font-semibold text-blue-700 text-xs">
                          <Link href={`/order-punch/${rec.order_id}`} className="hover:underline">
                            {rec.order_no}
                          </Link>
                        </TableCell>
                        <TableCell className="px-4 py-3 text-xs font-medium max-w-[200px] truncate" title={customerName}>
                          {customerName}
                        </TableCell>
                        <TableCell className="px-4 py-3 whitespace-nowrap">
                          <div className="space-y-0.5">
                            <Badge variant="outline" className="text-[10px] bg-blue-50 text-blue-700 border-blue-200">
                              {rec.stage || "Order Punch"}
                            </Badge>
                            {rec.requested_from_stage && (
                              <p className="text-[10px] text-slate-400">From: {rec.requested_from_stage}</p>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="px-4 py-3 whitespace-nowrap">
                          <Badge variant="outline" className={cn("text-[10px] font-semibold", actMeta.className)}>
                            {actMeta.label}
                          </Badge>
                        </TableCell>
                        <TableCell className="px-4 py-3 whitespace-nowrap text-xs text-slate-700">
                          {rec.modified_by_name || "—"}
                        </TableCell>
                        <TableCell className="px-4 py-3 text-xs text-slate-600 max-w-[220px] truncate" title={rec.modification_remarks || ""}>
                          {rec.modification_remarks || "—"}
                        </TableCell>
                        <TableCell className="px-4 py-3 text-xs max-w-[300px]">
                          {changeList.length === 0 ? (
                            <span className="text-slate-400 italic">Confirmed without field changes</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {changeList.slice(0, 3).map((c, idx) => (
                                <Badge key={idx} variant="secondary" className="text-[10px] font-normal max-w-[180px] truncate" title={`${c.label}: ${c.before} → ${c.after}`}>
                                  {c.label}
                                </Badge>
                              ))}
                              {changeList.length > 3 && (
                                <Badge variant="outline" className="text-[10px]">+{changeList.length - 3} more</Badge>
                              )}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="px-4 py-3 text-center whitespace-nowrap">
                          <Button variant="outline" size="sm" className="h-7 px-2.5 text-xs gap-1" onClick={() => setSelectedRecord(rec)}>
                            <Eye className="h-3.5 w-3.5" />
                            Before / After
                          </Button>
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
            noun="Modifications"
            onPrev={() => setPage((p) => Math.max(1, p - 1))}
            onNext={() => setPage((p) => p + 1)}
            prevDisabled={page === 1 || records.length === 0}
            nextDisabled={records.length === 0 || page >= totalPages}
          />
        </CardContent>
      </Card>

      {/* Before / After Diff Dialog */}
      <Dialog open={!!selectedRecord} onOpenChange={(open) => { if (!open) setSelectedRecord(null) }}>
        <DialogContent className="w-[calc(100vw-1rem)] sm:w-[92vw] sm:!max-w-5xl max-h-[92dvh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 flex-wrap">
              <span>Modification Details —</span>
              <span className="font-mono text-blue-600">{selectedRecord?.order_no}</span>
              {selectedRecord && (
                <Badge variant="outline" className={cn("text-xs", ACTION_META[selectedRecord.action]?.className)}>
                  {ACTION_META[selectedRecord.action]?.label || selectedRecord.action}
                </Badge>
              )}
            </DialogTitle>
            <DialogDescription>
              Modified at {selectedRecord ? fmtDateTime(selectedRecord.modified_at) : ""} in{" "}
              <strong>{selectedRecord?.stage || "Order Punch"}</strong>
              {selectedRecord?.modified_by_name ? ` by ${selectedRecord.modified_by_name}` : ""}
              {selectedRecord?.requested_from_stage ? ` (Requested from: ${selectedRecord.requested_from_stage})` : ""}.
            </DialogDescription>
          </DialogHeader>

          {selectedRecord && (
            <div className="space-y-5 mt-2">
              {selectedRecord.modification_remarks && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs">
                  <span className="font-bold text-amber-900">Approver Modification Remark: </span>
                  <span className="text-amber-800">{selectedRecord.modification_remarks}</span>
                </div>
              )}

              {/* Field-level Diff Table */}
              <div className="space-y-2">
                <h3 className="text-sm font-bold text-slate-800">Changed Fields ({selectedRecord.changes?.length || 0})</h3>
                {(!selectedRecord.changes || selectedRecord.changes.length === 0) ? (
                  <p className="text-xs text-slate-500 border rounded-lg p-3 bg-slate-50">
                    No header, item, or charge fields were changed in this action (order was reviewed and confirmed as-is).
                  </p>
                ) : (
                  <div className="rounded-lg border border-slate-200 overflow-x-auto">
                    <Table className="text-xs">
                      <TableHeader>
                        <TableRow className="bg-slate-50">
                          <TableHead className="w-[200px] px-3">Field</TableHead>
                          <TableHead className="px-3 text-rose-700 bg-rose-50/60">Before Modification</TableHead>
                          <TableHead className="w-8 px-1 text-center" />
                          <TableHead className="px-3 text-emerald-700 bg-emerald-50/60">After Modification</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {selectedRecord.changes.map((chg, idx) => (
                          <TableRow key={idx}>
                            <TableCell className="px-3 py-2 font-semibold text-slate-700">{chg.label}</TableCell>
                            <TableCell className="px-3 py-2 bg-rose-50/40 text-rose-900 break-words">{chg.before}</TableCell>
                            <TableCell className="px-1 py-2 text-center text-slate-400">
                              <ArrowRight className="h-3.5 w-3.5 mx-auto" />
                            </TableCell>
                            <TableCell className="px-3 py-2 bg-emerald-50/40 text-emerald-900 font-medium break-words">{chg.after}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>

              {/* Full Side-by-Side Before & After Snapshots */}
              <div className="space-y-2">
                <h3 className="text-sm font-bold text-slate-800">Complete Order Snapshot Comparison</h3>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {renderSnapshotColumn("Before Modification", selectedRecord.before_snapshot, "before")}
                  {renderSnapshotColumn("After Modification", selectedRecord.after_snapshot, "after")}
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default function OrderPunchModificationHistoryPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading modification history...</div>}>
      <ModificationHistoryContent />
    </Suspense>
  )
}
