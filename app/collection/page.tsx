"use client"

import { matchesSearch } from "@/lib/search-utils"
import { useEffect, useState, useMemo, useCallback } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { useAuth } from "@/hooks/use-auth"
import { usePersistedColumns } from "@/hooks/use-persisted-columns"
import { useColumnOrder } from "@/hooks/use-column-order"
import { ColumnDragProvider } from "@/components/ui/column-drag-provider"
import { usePersistedFilters } from "@/hooks/use-persisted-filters"
import { useStageTable, type StageColDef } from "@/hooks/use-stage-table"
import { StageListHeader, StageToolbar, StageSegmented, StageFilterSelect, StageDivider, StageColumnsMenu, StageActiveChips, StageHeadCell, StageTotalsRow, StageActionBar, StagePagination, StageActionFooter, StageDecisionFooter } from "@/components/stage-list"
import { StageTotalsRowLead, stageColumnChips } from "@/components/stage-list-extras"
import { WorkflowStageShell } from "@/components/workflow/workflow-stage-shell"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { useToast } from "@/hooks/use-toast"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { BarChart3, CheckCircle, ChevronDown, FileText, IndianRupee, Loader2, ReceiptText, ShieldAlert, ShieldCheck } from "lucide-react"
import { collectionApi } from "@/lib/api-service"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { cn } from "@/lib/utils"
import { fmtDate, fmtNum, fmtAmount, isAmountCol } from "@/lib/table-format"
import { StageTimestampBar } from "@/components/workflow/stage-timestamp-bar"

type View = "receivable" | "disputed" | "all"

const money = (v: any) => fmtAmount(parseFloat(v || 0) || 0, 2)
const RIGHT_COLS = ["invoiceDate", "billAmount", "received", "tds", "cd", "creditNote", "pendingBalance", "receiptDate"]
const colAlign = (id: string) => (RIGHT_COLS.includes(id) ? ("right" as const) : ("left" as const))
const today = () => new Date().toISOString().split("T")[0]
const pendingOf = (inv: any) =>
  (parseFloat(inv.bill_amount || 0) || 0) -
  ((parseFloat(inv.total_received || 0) || 0) + (parseFloat(inv.total_tds || 0) || 0) + (parseFloat(inv.total_cd || 0) || 0) + (parseFloat(inv.total_credit_note || 0) || 0))

const num = (v: any) => parseFloat(v || 0) || 0

const PEND_COLUMNS: StageColDef<any>[] = [
  { id: "doNumber", label: "DO Number", accessor: (r) => r.so_no || r.d_sr_number || "" },
  { id: "customerName", label: "Customer Name", accessor: (r) => r.party_name },
  { id: "invoiceNo", label: "Invoice No", accessor: (r) => r.invoice_no },
  { id: "invoiceDate", label: "Date", type: "date", accessor: (r) => r.invoice_date },
  { id: "billAmount", label: "Bill Amount (₹)", type: "number", total: true, accessor: (r) => num(r.bill_amount) },
  { id: "received", label: "Received (₹)", type: "number", total: true, accessor: (r) => num(r.total_received) },
  { id: "tds", label: "TDS (₹)", type: "number", total: true, accessor: (r) => num(r.total_tds) },
  { id: "cd", label: "CD (₹)", type: "number", total: true, accessor: (r) => num(r.total_cd) },
  { id: "creditNote", label: "Credit Note (₹)", type: "number", total: true, accessor: (r) => num(r.total_credit_note) },
  { id: "pendingBalance", label: "Pending Balance (₹)", type: "number", total: true, accessor: (r) => pendingOf(r) },
  { id: "status", label: "Status", accessor: (r) => r.collection_status || "Pending" },
]
const PEND_COLUMN_IDS = PEND_COLUMNS.map((c) => c.id)

const isRcptEvent = (r: any) => r.payment_mode === "Dispute Raised" || r.payment_mode === "Dispute Resolved"
const RCPT_COLS: { id: string; label: string; right?: boolean; total?: boolean; field?: string; text: (r: any) => string }[] = [
  { id: "date", label: "Date", right: true, text: (r) => fmtDate(r.receipt_date) },
  { id: "entry", label: "Entry", text: (r) => r.payment_mode || "" },
  { id: "received", label: "Received (₹)", right: true, total: true, field: "amount_received", text: (r) => (isRcptEvent(r) ? "" : fmtAmount(r.amount_received, 2)) },
  { id: "tds", label: "TDS (₹)", right: true, total: true, field: "tds_deducted", text: (r) => (isRcptEvent(r) ? "" : fmtAmount(r.tds_deducted, 2)) },
  { id: "cd", label: "CD (₹)", right: true, total: true, field: "cd_given", text: (r) => (isRcptEvent(r) ? "" : fmtAmount(r.cd_given, 2)) },
  { id: "ref", label: "UTR / Ref", text: (r) => r.reference_no || "" },
  { id: "rule", label: "TDS Rule", text: (r) => r.tds_rule_name || "" },
  { id: "remarks", label: "Remarks", text: (r) => r.remarks || "" },
]

const isDisputeRow = (e: any) => e.payment_mode === "Dispute Raised" || e.payment_mode === "Dispute Resolved"
const HIST_COLUMNS: StageColDef<any>[] = [
  { id: "receiptDate", label: "Receipt Date", type: "date", accessor: (e) => e.receipt_date },
  { id: "invoiceNo", label: "Invoice No", accessor: (e) => e.invoice_no },
  { id: "customerName", label: "Customer Name", accessor: (e) => e.party_name },
  { id: "entry", label: "Entry", accessor: (e) => (isDisputeRow(e) ? e.payment_mode : "Receipt") },
  { id: "received", label: "Received (₹)", type: "number", total: true, accessor: (e) => (isDisputeRow(e) ? 0 : num(e.amount_received)) },
  { id: "tds", label: "TDS Receivable (₹)", type: "number", total: true, accessor: (e) => (isDisputeRow(e) ? 0 : num(e.tds_deducted)) },
  { id: "cd", label: "CD (₹)", type: "number", total: true, accessor: (e) => (isDisputeRow(e) ? 0 : num(e.cd_given)) },
  { id: "mode", label: "Mode", accessor: (e) => (isDisputeRow(e) ? "" : e.payment_mode) },
  { id: "reference", label: "UTR / Ref", accessor: (e) => e.reference_no },
  { id: "tdsRule", label: "TDS Rule", accessor: (e) => e.tds_rule_name },
  { id: "remarks", label: "Remarks", accessor: (e) => e.remarks },
  { id: "billStatus", label: "Bill Status", accessor: (e) => e.collection_status || "Pending" },
]

const emptyForm = () => ({
  receiptDate: today(),
  amountReceived: "",
  tdsDeducted: "",
  cdGiven: "",
  cdExceptionReason: "",
  paymentMode: "NEFT",
  referenceNo: "",
  remarks: "",
})

function CalcRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div
      className={cn(
        "flex items-start justify-between gap-4 border-b border-dashed py-2 text-xs last:border-b-0",
        strong && "mt-1 rounded-md border-0 bg-slate-100 px-3 py-2.5 text-sm",
      )}
    >
      <span className={cn("text-slate-500", strong && "font-semibold text-slate-700")}>{label}</span>
      <span className={cn("text-right font-medium tabular-nums text-slate-800", strong && "font-bold text-slate-900")}>{value}</span>
    </div>
  )
}

function StatusBadge({ status }: { status?: string }) {
  return (
    <Badge
      className={cn(
        status === "Disputed" && "bg-red-100 text-red-700",
        status === "Partial" && "bg-amber-100 text-amber-700",
        status === "Cleared" && "bg-emerald-100 text-emerald-700",
        (!status || status === "Pending") && "bg-slate-100 text-slate-700",
      )}
    >
      {status || "Pending"}
    </Badge>
  )
}

export default function CollectionPage() {
  const queryClient = useQueryClient()
  const { toast } = useToast()
  // View mode / history entry type are remembered permanently; searches and status selects only for the session.
  // The Pending/History tab is owned and remembered by WorkflowStageShell (persistKey).
  const [activeTab, setActiveTab] = useState<"pending" | "history">("pending")
  // Summary cards are collapsed by default so the table sits right under the heading.
  const [showSummary, setShowSummary] = useState(false)
  const [pendView, patchPendView] = usePersistedFilters("collection", {
    view: "receivable" as View,
    pendingSearch: "",
    pendingStatus: "ALL",
  }, { permanentKeys: ["view"] })
  const { view, pendingSearch, pendingStatus } = pendView
  const setView = (v: View) => patchPendView({ view: v })
  const setPendingSearch = (v: string) => patchPendView({ pendingSearch: v })
  const setPendingStatus = (v: string) => patchPendView({ pendingStatus: v })
  const [histView, patchHistView] = usePersistedFilters("collection-history", {
    historyEntry: "all" as "all" | "receipts" | "disputes" | "cleared",
    historySearch: "",
    historyStatus: "ALL",
  }, { permanentKeys: ["historyEntry"] })
  const { historyEntry, historySearch, historyStatus } = histView
  const setHistoryEntry = (v: "all" | "receipts" | "disputes" | "cleared") => patchHistView({ historyEntry: v })
  const setHistorySearch = (v: string) => patchHistView({ historySearch: v })
  const setHistoryStatus = (v: string) => patchHistView({ historyStatus: v })
  const PENDING_PAGE_SIZE = 20
  const HISTORY_PAGE_SIZE = 25
  const [pendingPage, setPendingPage] = useState(1)
  const [historyPage, setHistoryPage] = useState(1)

  const [filterValues, setFilterValues] = useState({
    status: "",
    startDate: "",
    endDate: "",
    partyName: "",
    search: "",
    manualSaudaNo: "",
  })

  const [isProcessing, setIsProcessing] = useState(false)
  const [revertRemarks, setRevertRemarks] = useState("")
  const [selectedItems, setSelectedItems] = useState<number[]>([])

  // Receipt dialog
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [formData, setFormData] = useState(emptyForm())
  const [tdsRuleId, setTdsRuleId] = useState<number | undefined>(undefined)
  const [touched, setTouched] = useState({ tds: false, cd: false })
  // GST% used to back out taxable value when the SKU master has none (applied on blur/Enter)
  const [gstInput, setGstInput] = useState("")
  const [gstPercent, setGstPercent] = useState<number | undefined>(undefined)

  // Receipts view dialog
  const [receiptsFor, setReceiptsFor] = useState<any | null>(null)
  const [rcptFilters, setRcptFilters] = useState<Record<string, string>>({})

  // Dispute dialog
  const [disputeFor, setDisputeFor] = useState<any | null>(null)
  const [disputeRemarks, setDisputeRemarks] = useState("")

  const commonFilters = {
    search: filterValues.search,
    customer_name: filterValues.partyName === "all" ? undefined : filterValues.partyName,
  }

  // ---- Pending / receivable list ----
  const {
    data: pendingData,
    isLoading: isPendingLoading,
    refetch: refetchPending,
  } = useQuery({
    queryKey: ["collections-pending", filterValues, view, pendingPage],
    queryFn: async () => {
      const response = await collectionApi.getPending({
        page: pendingPage,
        limit: PENDING_PAGE_SIZE,
        view,
        ...commonFilters,
        do_date_from: filterValues.startDate || undefined,
        do_date_to: filterValues.endDate || undefined,
      })
      return response.success ? response.data : { invoices: [], pagination: { total: 0 } }
    },
  })

  const pendingInvoices = useMemo(() => pendingData?.invoices || [], [pendingData])
  const summary = pendingData?.summary
  const pendingTotal: number = pendingData?.pagination?.total || 0
  const pendingTotalPages = Math.max(1, Math.ceil(pendingTotal / PENDING_PAGE_SIZE))

  // ---- History ----
  const {
    data: historyData,
    isLoading: isHistoryLoading,
  } = useQuery({
    queryKey: ["collections-history", filterValues, historyEntry, historyPage],
    enabled: activeTab === "history",
    queryFn: async () => {
      const response = await collectionApi.getHistory({
        page: historyPage,
        limit: HISTORY_PAGE_SIZE,
        ...commonFilters,
        from: filterValues.startDate || undefined,
        to: filterValues.endDate || undefined,
        entry: historyEntry === "all" ? undefined : historyEntry,
      })
      return response.success ? response.data : { entries: [], pagination: { total: 0 } }
    },
  })
  const historyEntries = useMemo(() => historyData?.entries || [], [historyData])
  const historyTotal: number = historyData?.pagination?.total || 0
  const historyTotalPages = Math.max(1, Math.ceil(historyTotal / HISTORY_PAGE_SIZE))

  // A new filter / view / tab changes the result set, so go back to page 1.
  useEffect(() => { setPendingPage(1) }, [filterValues, view])
  useEffect(() => { setHistoryPage(1) }, [filterValues, historyEntry, activeTab])

  // ---- Selected invoice + master-driven TDS / CD suggestion ----
  const selectedInvoice = pendingInvoices.find((inv: any) => inv.id === selectedItems[0])
  const selectedPending = selectedInvoice ? pendingOf(selectedInvoice) : 0

  const { data: suggestion, isFetching: isSuggesting } = useQuery({
    queryKey: ["collections-suggestion", selectedItems[0], formData.receiptDate, tdsRuleId, gstPercent],
    enabled: isDialogOpen && !!selectedItems[0] && !!formData.receiptDate,
    queryFn: async () => {
      const res = await collectionApi.getSuggestion({
        invoiceId: selectedItems[0],
        receiptDate: formData.receiptDate,
        tdsRuleId,
        gstPercent,
      })
      return res.success ? res.data : null
    },
  })

  // Auto-fill TDS / CD from the suggestion until the user types their own value.
  useEffect(() => {
    if (!suggestion) return
    setFormData((p) => ({
      ...p,
      tdsDeducted: touched.tds ? p.tdsDeducted : suggestion.tds?.suggested_tds > 0 ? String(suggestion.tds.suggested_tds) : "",
      cdGiven: touched.cd ? p.cdGiven : suggestion.cd?.suggested_cd > 0 ? String(suggestion.cd.suggested_cd) : "",
    }))
    if (suggestion.tds && tdsRuleId === undefined) setTdsRuleId(suggestion.tds.rule_id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestion])

  const entryTotal =
    (parseFloat(formData.amountReceived) || 0) + (parseFloat(formData.tdsDeducted) || 0) + (parseFloat(formData.cdGiven) || 0)
  const hasNegative = [formData.amountReceived, formData.tdsDeducted, formData.cdGiven].some((v) => v !== "" && parseFloat(v) < 0)
  const overPayment = entryTotal > selectedPending + 0.01
  // CD eligibility exception: some bill line is past its payment-condition days and the CD given is more than the
  // master allows. A reason is mandatory and the receipt goes to admin for approval.
  const cdLate = !!suggestion?.cd?.lines?.some((l: any) => !l.eligible)
  const cdAllowedNow = Math.max(0, Number(suggestion?.cd?.suggested_cd) || 0)
  const cdException = cdLate && (parseFloat(formData.cdGiven) || 0) - cdAllowedNow > 0.01
  const cdReasonMissing = cdException && !formData.cdExceptionReason.trim()
  const canSave = !isProcessing && !hasNegative && !overPayment && entryTotal > 0 && formData.amountReceived !== "" && !cdReasonMissing

  const toggleSelectItem = (id: number) => {
    setSelectedItems((prev) => (prev.includes(id) ? [] : [id])) // single select: one bill at a time
  }

  const handleOpenDialog = () => {
    if (selectedItems.length === 0) return
    setFormData(emptyForm())
    setTdsRuleId(undefined)
    setGstInput("")
    setGstPercent(undefined)
    setTouched({ tds: false, cd: false })
    setIsDialogOpen(true)
  }

  const refreshAll = async () => {
    await refetchPending()
    queryClient.invalidateQueries({ queryKey: ["collections-history"] })
  }

  const handleSubmit = async () => {
    if (isReadOnly) return
    if (selectedItems.length === 0) return
    if (!canSave) {
      toast({ title: "Validation Error", description: "Check the amounts entered.", variant: "destructive" })
      return
    }
    setIsProcessing(true)
    try {
      const response = await collectionApi.addReceipt({
        invoiceId: selectedItems[0],
        ...formData,
        tdsRuleId,
        cdRuleId: suggestion?.cd?.rule_id ?? undefined,
      })
      if (response.success) {
        toast((response as any).pending_approval
          ? { title: "Sent for admin approval", description: response.message }
          : { title: "Receipt Added", description: "Successfully processed collection." })
        await refreshAll()
        setIsDialogOpen(false)
        setSelectedItems([])
      } else {
        toast({ title: "Error", description: response.message || "Could not save receipt", variant: "destructive" })
      }
    } catch (error: any) {
      toast({ title: "Error", description: error.message || "An unexpected error occurred", variant: "destructive" })
    } finally {
      setIsProcessing(false)
    }
  }

  const canRevertSelectedBill = !!selectedInvoice &&
    (selectedInvoice.collection_status || "Pending") === "Pending" &&
    (parseFloat(selectedInvoice.total_received || 0) || 0) === 0 &&
    (parseFloat(selectedInvoice.total_tds || 0) || 0) === 0 &&
    (parseFloat(selectedInvoice.total_cd || 0) || 0) === 0

  const handleRevert = async () => {
    if (isReadOnly || !selectedInvoice?.invoice_no) return
    if (!revertRemarks.trim()) {
      toast({ title: "Validation Error", description: "Revert remarks are required", variant: "destructive" })
      return
    }
    setIsProcessing(true)
    try {
      const response = await collectionApi.revert(selectedInvoice.invoice_no, revertRemarks.trim())
      if (response.success) {
        const target = response.data?.target || (selectedInvoice?.has_damage_adjustment ? "Damage Adjustment" : "Unloading")
        toast({ title: `Reverted to ${target}`, description: response.message || `Invoice ${selectedInvoice.invoice_no} reverted to ${target}.` })
        await refreshAll()
        setIsDialogOpen(false)
        setSelectedItems([])
        setRevertRemarks("")
      } else {
        toast({ title: "Revert Failed", description: response.message || "Could not revert invoice", variant: "destructive" })
      }
    } catch (error: any) {
      toast({ title: "Revert Failed", description: error?.message || "Could not revert invoice", variant: "destructive" })
    } finally {
      setIsProcessing(false)
    }
  }

  // ---- Receipts view ----
  const { data: receiptsData, isLoading: isReceiptsLoading } = useQuery({
    queryKey: ["collections-receipts", receiptsFor?.id],
    enabled: !!receiptsFor,
    queryFn: async () => {
      const res = await collectionApi.getInvoiceReceipts(receiptsFor.id)
      return res.success ? res.data : null
    },
  })

  const rcptRows = useMemo(() => {
    const rows: any[] = receiptsData?.receipts || []
    return rows.filter((r) =>
      RCPT_COLS.every((c) => {
        const q = (rcptFilters[c.id] || "").trim().toLowerCase()
        return !q || matchesSearch(c.text(r), q)
      })
    )
  }, [receiptsData, rcptFilters])

  // ---- Dispute ----
  const handleDispute = async () => {
    if (isReadOnly) return
    if (!disputeFor) return
    const resolving = disputeFor.collection_status === "Disputed"
    if (!disputeRemarks.trim()) {
      toast({ title: "Validation Error", description: "Remarks are required.", variant: "destructive" })
      return
    }
    setIsProcessing(true)
    try {
      const res = await collectionApi.setDispute({
        invoiceId: disputeFor.id,
        disputed: !resolving,
        remarks: disputeRemarks.trim(),
      })
      if (res.success) {
        toast({ title: resolving ? "Dispute Resolved" : "Marked as Disputed", description: disputeFor.invoice_no })
        setDisputeFor(null)
        setDisputeRemarks("")
        setSelectedItems([])
        await refreshAll()
      } else {
        toast({ title: "Error", description: res.message || "Could not update dispute", variant: "destructive" })
      }
    } catch (error: any) {
      toast({ title: "Error", description: error.message || "An unexpected error occurred", variant: "destructive" })
    } finally {
      setIsProcessing(false)
    }
  }

  const COLS = 12

  // ---- Stage list tables (per-column search / sort / totals) ----
  const { isAdmin, isFeatureEnabled, isReadOnly } = useAuth()
  const [visibleColumns, setVisibleColumns] = usePersistedColumns("collection", PEND_COLUMN_IDS)
  const [columnOrder, setColumnOrder] = useColumnOrder("collection", PEND_COLUMN_IDS)
  const orderedVisibleCols = useMemo(
    () => columnOrder.map((id) => PEND_COLUMNS.find((c) => c.id === id)).filter((c): c is StageColDef<any> => !!c && visibleColumns.includes(c.id)),
    [columnOrder, visibleColumns]
  )
  const handleColumnReorder = useCallback(
    (newVisibleOrder: string[]) => {
      const hidden = columnOrder.filter((id) => !visibleColumns.includes(id))
      setColumnOrder([...newVisibleOrder, ...hidden])
    },
    [columnOrder, visibleColumns, setColumnOrder]
  )
  const pendingBase = useCallback(
    (r: any) => {
      if (pendingStatus !== "ALL" && (r.collection_status || "Pending") !== pendingStatus) return false
      const q = pendingSearch.trim().toLowerCase()
      if (q && !PEND_COLUMNS.some((c) => matchesSearch(String(c.accessor?.(r) ?? ""), q))) return false
      return true
    },
    [pendingStatus, pendingSearch]
  )
  const pendingTable = useStageTable({ rows: pendingInvoices, columns: PEND_COLUMNS, baseFilter: pendingBase, persistKey: "collection" })
  const pendingActive = pendingTable.activeColumnFilterCount + (pendingStatus !== "ALL" ? 1 : 0) + (pendingSearch.trim() ? 1 : 0)
  const pendingChips = [
    ...(pendingStatus !== "ALL" ? [{ label: `Status: ${pendingStatus}`, onClear: () => setPendingStatus("ALL") }] : []),
    ...(pendingSearch.trim() ? [{ label: `Search: ${pendingSearch.trim()}`, onClear: () => setPendingSearch("") }] : []),
    ...stageColumnChips(pendingTable, PEND_COLUMNS),
  ]

  const historyBase = useCallback(
    (r: any) => {
      if (historyStatus !== "ALL" && (r.collection_status || "Pending") !== historyStatus) return false
      const q = historySearch.trim().toLowerCase()
      if (q && !HIST_COLUMNS.some((c) => matchesSearch(String(c.accessor?.(r) ?? ""), q))) return false
      return true
    },
    [historyStatus, historySearch]
  )
  const historyTable = useStageTable({ rows: historyEntries, columns: HIST_COLUMNS, baseFilter: historyBase, persistKey: "collection-history" })
  const historyActive = historyTable.activeColumnFilterCount + (historyStatus !== "ALL" ? 1 : 0) + (historySearch.trim() ? 1 : 0)
  const historyChips = [
    ...(historyStatus !== "ALL" ? [{ label: `Bill Status: ${historyStatus}`, onClear: () => setHistoryStatus("ALL") }] : []),
    ...(historySearch.trim() ? [{ label: `Search: ${historySearch.trim()}`, onClear: () => setHistorySearch("") }] : []),
    ...stageColumnChips(historyTable, HIST_COLUMNS),
  ]

  const renderPendCell = (inv: any, id: string) => {
    const billAmount = parseFloat(inv.bill_amount || 0)
    const received = parseFloat(inv.total_received || 0)
    const tds = parseFloat(inv.total_tds || 0)
    const cd = parseFloat(inv.total_cd || 0)
    switch (id) {
      case "doNumber":
        return <TableCell key={id} className="text-left text-xs font-bold text-slate-700 px-4">{inv.so_no || inv.d_sr_number || "—"}</TableCell>
      case "customerName":
        return <TableCell key={id} className="text-left text-xs font-medium px-4">{inv.party_name || "—"}</TableCell>
      case "invoiceNo":
        return <TableCell key={id} className="text-left text-xs font-bold text-slate-700 px-4">{inv.invoice_no}</TableCell>
      case "invoiceDate":
        return <TableCell key={id} className="text-right text-xs px-4 font-mono tabular-nums whitespace-nowrap min-w-[110px]">{fmtDate(inv.invoice_date)}</TableCell>
      case "billAmount":
        return <TableCell key={id} className="text-xs font-medium font-mono tabular-nums text-right px-4 min-w-[120px]">{fmtAmount(billAmount, 2)}</TableCell>
      case "received":
        return <TableCell key={id} className="text-xs font-medium text-emerald-600 font-mono tabular-nums text-right px-4 min-w-[120px]">{fmtAmount(received, 2)}</TableCell>
      case "tds":
        return <TableCell key={id} className="text-xs text-orange-600 font-mono tabular-nums text-right px-4 min-w-[120px]">{fmtAmount(tds, 2)}</TableCell>
      case "cd":
        return <TableCell key={id} className="text-xs text-blue-600 font-mono tabular-nums text-right px-4 min-w-[120px]">{fmtAmount(cd, 2)}</TableCell>
      case "creditNote":
        return <TableCell key={id} className="text-xs text-violet-600 font-mono tabular-nums text-right px-4 min-w-[120px]">{fmtAmount((parseFloat(inv.total_credit_note || 0) || 0), 2)}</TableCell>
      case "pendingBalance":
        return <TableCell key={id} className="text-xs font-bold text-red-600 font-mono tabular-nums text-right px-4 min-w-[120px]">{fmtAmount(pendingOf(inv), 2)}</TableCell>
      case "status":
        return <TableCell key={id} className="text-left px-4"><StatusBadge status={inv.collection_status} /></TableCell>
      default:
        return null
    }
  }

  const renderHistCell = (e: any, id: string) => {
    const isDisputeEvent = e.payment_mode === "Dispute Raised" || e.payment_mode === "Dispute Resolved"
    switch (id) {
      case "receiptDate":
        return <TableCell key={id} className="text-right text-xs px-4 font-mono tabular-nums whitespace-nowrap min-w-[110px]">{fmtDate(e.receipt_date)}</TableCell>
      case "invoiceNo":
        return <TableCell key={id} className="text-left text-xs font-bold text-slate-700 px-4">{e.invoice_no}</TableCell>
      case "customerName":
        return <TableCell key={id} className="text-left text-xs font-medium px-4">{e.party_name || "—"}</TableCell>
      case "entry":
        return (
          <TableCell key={id} className="text-left text-xs px-4">
            {isDisputeEvent ? (
              <Badge className={e.payment_mode === "Dispute Raised" ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700"}>{e.payment_mode}</Badge>
            ) : (
              <Badge className="bg-blue-100 text-blue-700">Receipt</Badge>
            )}
          </TableCell>
        )
      case "received":
        return <TableCell key={id} className="text-xs font-medium text-emerald-600 font-mono tabular-nums text-right px-4 min-w-[120px]">{isDisputeEvent ? "—" : fmtAmount(e.amount_received, 2)}</TableCell>
      case "tds":
        return <TableCell key={id} className="text-xs text-orange-600 font-mono tabular-nums text-right px-4 min-w-[120px]">{isDisputeEvent ? "—" : fmtAmount(e.tds_deducted, 2)}</TableCell>
      case "cd":
        return <TableCell key={id} className="text-xs text-blue-600 font-mono tabular-nums text-right px-4 min-w-[120px]">{isDisputeEvent ? "—" : fmtAmount(e.cd_given, 2)}</TableCell>
      case "mode":
        return <TableCell key={id} className="text-left text-xs px-4">{isDisputeEvent ? "—" : e.payment_mode || "—"}</TableCell>
      case "reference":
        return <TableCell key={id} className="text-left text-xs px-4">{e.reference_no || "—"}</TableCell>
      case "tdsRule":
        return <TableCell key={id} className="text-left text-xs px-4">{e.tds_rule_name || "—"}</TableCell>
      case "remarks":
        return <TableCell key={id} className="text-left text-xs max-w-[220px] truncate px-4" title={e.remarks || ""}>{e.remarks || "—"}</TableCell>
      case "billStatus":
        return <TableCell key={id} className="text-left px-4"><StatusBadge status={e.collection_status} /></TableCell>
      default:
        return null
    }
  }

  const STATUS_OPTIONS = ["Pending", "Partial", "Disputed", "Cleared"]
  const allAlign = (cols: StageColDef<any>[]) => Object.fromEntries(cols.map((c) => [c.id, colAlign(c.id)]))


  return (
    <WorkflowStageShell
      persistKey="collection"
      headerActions={
        activeTab === "pending" ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => setShowSummary((v) => !v)}
            aria-expanded={showSummary}
            className={cn("h-9", showSummary && "border-blue-300 bg-blue-50 text-blue-700")}
          >
            <BarChart3 className="mr-2 h-4 w-4" />
            Summary
            <span className="ml-2 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-600">{money(summary?.receivable.outstanding)}</span>
            <ChevronDown className={cn("ml-1 h-4 w-4 transition-transform", showSummary && "rotate-180")} />
          </Button>
        ) : null
      }
      partyNames={[]}
      title="Stage 16: Collection"
      description="Daily receivables tracking, TDS master and cash discount."
      pendingCount={summary ? summary.receivable.count + summary.disputed.count : pendingInvoices.length}
      historyData={[]}
      onFilterChange={setFilterValues}
      showStatusFilter={false}
      stageLevel={11}
      onTabChange={setActiveTab}
      showDateFilters={true}
      showSaudaFilter={false}
      dateLabel="Invoice / Receipt Date"
      searchPlaceholder="Search Invoice Number / Party / UTR..."
      isHistoryLoading={isHistoryLoading}
      historyContent={
        <div className="space-y-3">
        <Card className="border border-slate-200/80 shadow-xs overflow-clip py-0 gap-0 stage-card">
          <StageListHeader
            title="Collection History"
            shown={historyTable.rows.length}
            total={historyEntries.length}
            description="Receipts, disputes and cleared bills"
            searchValue={historySearch}
            onSearchChange={setHistorySearch}
            searchPlaceholder="Search Invoice, Customer, UTR..."
          >
            <StageToolbar
              shown={historyTable.rows.length}
              total={historyEntries.length}
              activeCount={historyActive}
              onReset={() => {
                historyTable.clearColumnFilters()
                patchHistView({ historyStatus: "ALL", historySearch: "" })
              }}
              filters={
                <>
                  <StageSegmented
                    value={historyEntry}
                    onChange={setHistoryEntry}
                    options={[
                      { value: "all", label: "All Entries" },
                      { value: "receipts", label: "Receipts" },
                      { value: "disputes", label: "Disputes" },
                      { value: "cleared", label: "Cleared Bills" },
                    ]}
                  />
                  <StageDivider />
                  <StageFilterSelect value={historyStatus} onChange={setHistoryStatus} allLabel="All Bill Status" options={STATUS_OPTIONS} />
                </>
              }
            />
            <StageActiveChips chips={historyChips} />
          </StageListHeader>
          <CardContent className="p-0">
          <div className="overflow-x-auto rounded-b-xl">
            <Table>
              <TableHeader className="bg-slate-50 border-b">
                <TableRow>
                  <ColumnDragProvider columnIds={HIST_COLUMNS.map((c) => c.id)} onReorder={() => {}} disabled>
                    {HIST_COLUMNS.map((col) => (
                      <StageHeadCell key={col.id} col={col} table={historyTable} align={colAlign(col.id)} />
                    ))}
                  </ColumnDragProvider>
                </TableRow>
              </TableHeader>
              <TableBody>
                <StageTotalsRow
                  columns={HIST_COLUMNS}
                  totals={historyTable.totals}
                  count={historyTable.rows.length}
                  unit=""
                  format={(n, id) => (isAmountCol(id) ? fmtAmount(n, 2) : fmtNum(n, 2))}
                  tones={{ received: "emerald", tds: "amber", cd: "blue" }}
                  align={allAlign(HIST_COLUMNS)}
                />
                {isHistoryLoading && historyEntries.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={COLS} className="text-center py-10 text-slate-500">
                      <Loader2 className="inline h-4 w-4 animate-spin mr-2" /> Loading history...
                    </TableCell>
                  </TableRow>
                ) : historyEntries.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={COLS} className="text-center py-10 text-slate-500">No collection history found.</TableCell>
                  </TableRow>
                ) : historyTable.rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={COLS} className="text-center py-10 text-slate-500">No matching records found for the filters.</TableCell>
                  </TableRow>
                ) : (
                  historyTable.rows.map((e: any) => {
                    const isDisputeEvent = e.payment_mode === "Dispute Raised" || e.payment_mode === "Dispute Resolved"
                    return (
                      <TableRow key={e.id} className={isDisputeEvent ? "bg-red-50/40" : ""}>
                        {HIST_COLUMNS.map((c) => renderHistCell(e, c.id))}
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>
          <StagePagination
            page={historyPage}
            totalPages={historyTotalPages}
            total={historyTotal}
            noun="Entries"
            onPrev={() => setHistoryPage(p => Math.max(1, p - 1))}
            onNext={() => setHistoryPage(p => p + 1)}
            prevDisabled={historyPage === 1 || isHistoryLoading}
            nextDisabled={historyPage >= historyTotalPages || isHistoryLoading}
          />
          </CardContent>
        </Card>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Summary */}
        {showSummary && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card className="p-3 gap-1 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Receivable Outstanding (₹)</p>
              <p className="text-lg font-bold text-red-600">{money(summary?.receivable.outstanding)}</p>
              <p className="text-[11px] text-slate-500">{summary?.receivable.count ?? 0} bills</p>
            </Card>
            <Card className="p-3 gap-1 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Disputed Outstanding (₹)</p>
              <p className="text-lg font-bold text-amber-600">{money(summary?.disputed.outstanding)}</p>
              <p className="text-[11px] text-slate-500">{summary?.disputed.count ?? 0} bills</p>
            </Card>
            <Card className="p-3 gap-1 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">TDS Receivable (open bills) (₹)</p>
              <p className="text-lg font-bold text-orange-600">{money(summary?.total_tds_receivable)}</p>
            </Card>
            <Card className="p-3 gap-1 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Cash Discount (open bills) (₹)</p>
              <p className="text-lg font-bold text-blue-600">{money(summary?.total_cd_given)}</p>
            </Card>
          </div>
        )}

        <StageActionBar>
            <Button
              variant="outline"
              onClick={() => selectedInvoice && setReceiptsFor(selectedInvoice)}
              disabled={selectedItems.length !== 1}
            >
              <ReceiptText className="mr-2 h-4 w-4" />
              View Receipts
            </Button>
            {selectedInvoice?.collection_status === "Disputed" ? (
              <Button
                variant="outline"
                className="border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                onClick={() => { setDisputeRemarks(""); setDisputeFor(selectedInvoice) }}
              >
                <ShieldCheck className="mr-2 h-4 w-4" />
                Resolve Dispute
              </Button>
            ) : (
              <Button
                variant="outline"
                className="border-red-300 text-red-700 hover:bg-red-50"
                onClick={() => { setDisputeRemarks(""); setDisputeFor(selectedInvoice) }}
                disabled={selectedItems.length !== 1}
              >
                <ShieldAlert className="mr-2 h-4 w-4" />
                Mark Disputed
              </Button>
            )}
            <Button
              onClick={handleOpenDialog}
              disabled={selectedItems.length !== 1}
              className="bg-blue-600 hover:bg-blue-700"
            >
              <CheckCircle className="mr-2 h-4 w-4" />
              Add Receipt
            </Button>
        </StageActionBar>

        <Card className="border border-slate-200/80 shadow-xs overflow-clip py-0 gap-0 stage-card">
          <StageListHeader
            title="Collections List"
            shown={pendingTable.rows.length}
            total={pendingInvoices.length}
            description="Open invoices and receivables ready for collection"
            searchValue={pendingSearch}
            onSearchChange={setPendingSearch}
            searchPlaceholder="Search Invoice, Customer, DO..."
          >
            <StageToolbar
              shown={pendingTable.rows.length}
              total={pendingInvoices.length}
              activeCount={pendingActive}
              onReset={() => {
                pendingTable.clearColumnFilters()
                patchPendView({ pendingStatus: "ALL", pendingSearch: "" })
              }}
              filters={
                <>
                  <StageSegmented
                    value={view}
                    onChange={(v: View) => { setView(v); setSelectedItems([]) }}
                    options={[
                      { value: "receivable", label: "Bills Receivable" },
                      { value: "disputed", label: "Disputed Bills" },
                      { value: "all", label: "All" },
                    ]}
                  />
                  <StageDivider />
                  <StageFilterSelect value={pendingStatus} onChange={setPendingStatus} allLabel="All Status" options={STATUS_OPTIONS} />
                  <StageColumnsMenu
                    columns={PEND_COLUMNS}
                    visibleColumns={visibleColumns}
                    setVisibleColumns={setVisibleColumns}
                    show={isAdmin || isFeatureEnabled("can_toggle_columns")}
                  />
                </>
              }
            />
            <StageActiveChips chips={pendingChips} />
          </StageListHeader>
          <CardContent className="p-0">
          <div className="overflow-x-auto rounded-b-xl">
            <Table>
              <TableHeader className="bg-slate-50 border-b">
                <TableRow>
                  <TableHead className="w-10 text-left align-top py-2.5 px-4"></TableHead>
                  <ColumnDragProvider
                    columnIds={orderedVisibleCols.map((c) => c.id)}
                    onReorder={handleColumnReorder}
                    disabled={!isAdmin && !isFeatureEnabled("can_reorder_columns")}
                  >
                    {orderedVisibleCols.map((col) => (
                      <StageHeadCell key={col.id} col={col} table={pendingTable} align={colAlign(col.id)} />
                    ))}
                  </ColumnDragProvider>
                </TableRow>
              </TableHeader>
              <TableBody>
                <StageTotalsRowLead
                  columns={orderedVisibleCols}
                  totals={pendingTable.totals}
                  count={pendingTable.rows.length}
                  leadingCells={1}
                  unit=""
                  format={(n, id) => (isAmountCol(id) ? fmtAmount(n, 2) : fmtNum(n, 2))}
                  tones={{ received: "emerald", tds: "amber", cd: "blue", creditNote: "purple", pendingBalance: "red" }}
                  align={allAlign(orderedVisibleCols)}
                />
                {isPendingLoading && pendingInvoices.length === 0 ? (
                  [...Array(5)].map((_, i) => (
                    <TableRow key={i} className="opacity-40 border-b border-slate-50">
                      {[...Array(orderedVisibleCols.length + 1)].map((__, c) => (
                        <TableCell key={c} className="text-center py-4"><div className="h-3 w-20 bg-slate-200 animate-pulse rounded-full mx-auto" /></TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : pendingTable.rows.length > 0 ? (
                  pendingTable.rows.map((inv: any) => (
                    <TableRow key={inv.id} className={cn(selectedItems.includes(inv.id) && "bg-blue-50/50", inv.collection_status === "Disputed" && "bg-red-50/30")}>
                      <TableCell className="px-4 text-left">
                        <Checkbox checked={selectedItems.includes(inv.id)} onCheckedChange={() => toggleSelectItem(inv.id)} />
                      </TableCell>
                      {orderedVisibleCols.map((c) => renderPendCell(inv, c.id))}
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell colSpan={orderedVisibleCols.length + 1} className="text-center py-10 text-slate-500">
                      {pendingInvoices.length > 0
                        ? "No matching records found for the filters."
                        : view === "disputed" ? "No disputed bills." : "No pending collections found."}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          <StagePagination
            page={pendingPage}
            totalPages={pendingTotalPages}
            total={pendingTotal}
            noun="Invoices"
            onPrev={() => setPendingPage(p => Math.max(1, p - 1))}
            onNext={() => setPendingPage(p => p + 1)}
            prevDisabled={pendingPage === 1 || isPendingLoading}
            nextDisabled={pendingPage >= pendingTotalPages || isPendingLoading}
          />
          </CardContent>
        </Card>
      </div>


      {/* Add Receipt Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="w-[calc(100vw-0.75rem)] max-w-[calc(100vw-0.75rem)] sm:!max-w-[95vw] max-h-[95vh] overflow-x-hidden overflow-y-auto p-0 [overflow-wrap:anywhere]">
          <div className="p-3 sm:p-6">
            <DialogHeader className="min-w-0">
              <DialogTitle className="text-lg sm:text-xl font-bold text-slate-900 break-words">
                Add Collection Receipt - {selectedInvoice?.invoice_no}
              </DialogTitle>
              <DialogDescription className="sr-only">Record a payment receipt against this invoice</DialogDescription>
            </DialogHeader>
            <StageTimestampBar label="Collection" />


            {selectedInvoice && (
              <div className="space-y-6 mt-6 min-w-0">
                {/* Party bar + bill summary */}
                <div className="border-2 border-slate-100 rounded-xl sm:rounded-3xl overflow-hidden bg-white shadow-sm min-w-0">
                  <div className="bg-blue-600 px-3 sm:px-5 py-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                      <Badge className="max-w-full bg-white text-blue-800 hover:bg-white px-3 sm:px-4 py-1.5 text-xs sm:text-sm font-black tracking-tight rounded-full shadow-sm uppercase whitespace-normal break-words">
                        DETAILS FOR {selectedInvoice.party_name || "—"}
                      </Badge>
                      <div className="flex flex-col">
                        <span className="text-[10px] text-blue-100 font-black uppercase tracking-widest leading-none mb-1">
                          INVOICE {selectedInvoice.invoice_no}
                        </span>
                        <span className="text-xs text-blue-100 font-bold leading-none">DO {selectedInvoice.so_no || selectedInvoice.d_sr_number || "—"}</span>
                      </div>
                    </div>
                    <StatusBadge status={selectedInvoice.collection_status} />
                  </div>

                  <div className="px-3 sm:px-5 py-5 bg-slate-50 border-t border-slate-100">
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-7 gap-4 sm:gap-6 bg-white border border-slate-100 rounded-2xl p-4 sm:p-6 shadow-sm">
                      <div>
                        <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mb-1 leading-none">Bill Amount (₹)</p>
                        <p className="text-sm font-semibold text-slate-900">{money(selectedInvoice.bill_amount)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mb-1 leading-none">Invoice Date</p>
                        <p className="text-sm font-semibold text-slate-900">{fmtDate(selectedInvoice.invoice_date)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mb-1 leading-none">Received (₹)</p>
                        <p className="text-sm font-semibold text-emerald-600">{money(selectedInvoice.total_received)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mb-1 leading-none">TDS (₹)</p>
                        <p className="text-sm font-semibold text-orange-600">{money(selectedInvoice.total_tds)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mb-1 leading-none">CD (₹)</p>
                        <p className="text-sm font-semibold text-blue-600">{money(selectedInvoice.total_cd)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mb-1 leading-none">Credit Note (₹)</p>
                        <p className="text-sm font-semibold text-violet-600">{money(selectedInvoice.total_credit_note)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mb-1 leading-none">Pending Balance (₹)</p>
                        <p className="text-base font-bold text-red-600">{money(selectedPending)}</p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Payment details */}
                <div className="space-y-6 border rounded-lg p-4 sm:p-6 bg-white shadow-sm">
                  <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2 border-b pb-2">
                    <FileText className="h-4 w-4 text-blue-600" />
                    Payment Details
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
                    <div className="space-y-2">
                      <Label>Receipt Date <span className="text-red-500">*</span></Label>
                      <Input
                        type="date"
                        className="h-10"
                        value={formData.receiptDate}
                        onChange={(e) => setFormData((p) => ({ ...p, receiptDate: e.target.value }))}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Payment Mode</Label>
                      <Select value={formData.paymentMode} onValueChange={(v) => setFormData((p) => ({ ...p, paymentMode: v }))}>
                        <SelectTrigger className="h-10 w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="NEFT">NEFT</SelectItem>
                          <SelectItem value="RTGS">RTGS</SelectItem>
                          <SelectItem value="Cheque">Cheque</SelectItem>
                          <SelectItem value="UPI">UPI</SelectItem>
                          <SelectItem value="Cash">Cash</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>Reference / UTR No.</Label>
                      <Input
                        className="h-10"
                        value={formData.referenceNo}
                        onChange={(e) => setFormData((p) => ({ ...p, referenceNo: e.target.value }))}
                        placeholder="Enter UTR / Cheque No"
                      />
                    </div>
                  </div>
                </div>

                {/* Settlement */}
                <div className="space-y-6 border rounded-lg p-4 sm:p-6 bg-white shadow-sm">
                  <h3 className="text-sm font-bold text-slate-800 flex items-center justify-between gap-2 border-b pb-2">
                    <span className="flex items-center gap-2">
                      <IndianRupee className="h-4 w-4 text-emerald-600" />
                      Settlement
                    </span>
                    <button
                      type="button"
                      className="text-xs font-semibold text-blue-600 hover:text-blue-800"
                      onClick={() =>
                        setFormData((p) => ({
                          ...p,
                          amountReceived: String(
                            Math.max(0, +(selectedPending - (parseFloat(p.tdsDeducted) || 0) - (parseFloat(p.cdGiven) || 0)).toFixed(2)),
                          ),
                        }))
                      }
                    >
                      Fill remaining balance
                    </button>
                  </h3>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
                    <div className="space-y-2">
                      <Label>Amount Received in Bank (₹) <span className="text-red-500">*</span></Label>
                      <Input
                        type="number"
                        min={0}
                        className="h-10"
                        placeholder="0.00"
                        value={formData.amountReceived}
                        onChange={(e) => setFormData((p) => ({ ...p, amountReceived: e.target.value }))}
                      />
                    </div>

                    <div className="space-y-2">
                      <Label>TDS Deducted (₹)</Label>
                      <Input
                        type="number"
                        min={0}
                        className="h-10"
                        placeholder="0.00"
                        value={formData.tdsDeducted}
                        onChange={(e) => { setTouched((t) => ({ ...t, tds: true })); setFormData((p) => ({ ...p, tdsDeducted: e.target.value })) }}
                      />
                      {suggestion?.tds && (
                        <p className="text-[11px] text-slate-500">
                          {isSuggesting ? "Calculating…" : <>As per TDS master (₹): <span className="font-semibold text-slate-700">{money(suggestion.tds.suggested_tds)}</span></>}
                          {touched.tds && (
                            <button
                              type="button"
                              className="ml-2 font-semibold text-blue-600 hover:text-blue-800"
                              onClick={() => {
                                setTouched((t) => ({ ...t, tds: false }))
                                setFormData((p) => ({ ...p, tdsDeducted: suggestion.tds.suggested_tds > 0 ? String(suggestion.tds.suggested_tds) : "" }))
                              }}
                            >
                              Use
                            </button>
                          )}
                        </p>
                      )}
                    </div>

                    <div className="space-y-2">
                      <Label>Cash Discount (₹)</Label>
                      <Input
                        type="number"
                        min={0}
                        className="h-10"
                        placeholder="0.00"
                        value={formData.cdGiven}
                        onChange={(e) => { setTouched((t) => ({ ...t, cd: true })); setFormData((p) => ({ ...p, cdGiven: e.target.value })) }}
                      />
                      {suggestion?.cd && (
                        <p className="text-[11px] text-slate-500">
                          {suggestion.cd.lines.length === 0 ? (
                            "No CD rule matches this item"
                          ) : (
                            <>As per CD master (₹): <span className="font-semibold text-slate-700">{money(suggestion.cd.suggested_cd)}</span></>
                          )}
                          {suggestion.cd.lines.length > 0 && touched.cd && (
                            <button
                              type="button"
                              className="ml-2 font-semibold text-blue-600 hover:text-blue-800"
                              onClick={() => {
                                setTouched((t) => ({ ...t, cd: false }))
                                setFormData((p) => ({ ...p, cdGiven: suggestion.cd.suggested_cd > 0 ? String(suggestion.cd.suggested_cd) : "" }))
                              }}
                            >
                              Use
                            </button>
                          )}
                        </p>
                      )}
                      {cdException && (
                        <div className="mt-2 space-y-2 rounded-md border border-red-200 bg-red-50 p-3">
                          <p className="text-xs font-semibold text-red-700">
                            CD exceeds the master: this bill is {suggestion.cd.days_elapsed} day(s) from the From Date, over the
                            {" "}{suggestion.cd.lines.find((l: any) => !l.eligible)?.payment_condition_days}-day payment condition.
                            CD beyond the master (₹{money((parseFloat(formData.cdGiven) || 0) - cdAllowedNow)}) needs admin approval.
                          </p>
                          <Label className="text-xs text-red-800">Reason for giving CD anyway *</Label>
                          <Textarea
                            className="min-h-[70px] bg-white text-sm"
                            placeholder="Why is CD being given beyond the payment-condition days?"
                            value={formData.cdExceptionReason}
                            onChange={(e) => setFormData((p) => ({ ...p, cdExceptionReason: e.target.value }))}
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  {suggestion && (
                    <div className="rounded-lg border border-slate-100 bg-slate-50 p-4 sm:p-5 space-y-5">
                      <div className="max-w-md space-y-2">
                        <Label>TDS Rule (Nature of Transaction)</Label>
                        {suggestion.tds_rules?.length > 0 ? (
                          <Select
                            value={tdsRuleId !== undefined ? String(tdsRuleId) : undefined}
                            onValueChange={(v) => { setTdsRuleId(Number(v)); setTouched((t) => ({ ...t, tds: false })) }}
                          >
                            <SelectTrigger className="h-10 w-full bg-white"><SelectValue placeholder="Select TDS rule" /></SelectTrigger>
                            <SelectContent>
                              {suggestion.tds_rules.map((r: any) => (
                                <SelectItem key={r.id} value={String(r.id)}>
                                  {r.name}{r.guiding_rule ? ` — ${r.guiding_rule}` : ""} ({parseFloat(r.rate || 0)}%)
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <p className="text-xs text-slate-500">No active TDS rule is effective on this date.</p>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6">
                        {/* TDS */}
                        <div className="rounded-lg border bg-white p-4">
                          <p className="mb-2 border-b pb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">TDS Calculation</p>
                          {suggestion.tds ? (
                            <>
                              <CalcRow label="Rate of deduction" value={`${suggestion.tds.rate}%`} />
                              <CalcRow label="Threshold limit (₹)" value={money(suggestion.tds.threshold_limit)} />
                              <CalcRow label="Rule effective from" value={fmtDate(suggestion.tds.wef_date)} />
                              <CalcRow label="Rate applies on" value={suggestion.tds.applicable_amount_type || "Total Invoice Amount"} />
                              {suggestion.tds.cumulative_before !== null && (
                                <CalcRow label="Sales to customer this FY (before this bill) (₹)" value={money(suggestion.tds.cumulative_before)} />
                              )}
                              {suggestion.tds.gst_source && suggestion.tds.gst_source !== "sku" && (
                                <div className="mb-1 rounded-md border border-amber-200 bg-amber-50 p-3">
                                  <Label className="text-xs text-amber-900">
                                    GST % {suggestion.tds.gst_source === "manual" ? "(entered by you)" : "is not set in the SKU master. Enter it"}
                                  </Label>
                                  <div className="mt-1.5 flex items-center gap-2">
                                    <Input
                                      type="number"
                                      min={0}
                                      max={100}
                                      step="0.01"
                                      className="h-9 w-28 bg-white"
                                      placeholder={String(suggestion.tds.gst_percent ?? 5)}
                                      value={gstInput}
                                      onChange={(e) => setGstInput(e.target.value)}
                                      onBlur={() => {
                                        const v = parseFloat(gstInput)
                                        setGstPercent(Number.isFinite(v) && v >= 0 && v <= 100 ? v : undefined)
                                        setTouched((t) => ({ ...t, tds: false }))
                                      }}
                                      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur() }}
                                    />
                                    <span className="text-xs text-amber-900">%  (using {suggestion.tds.gst_percent}% until you enter one)</span>
                                  </div>
                                </div>
                              )}
                              {suggestion.tds.taxable_value !== null && suggestion.tds.taxable_value !== undefined && (
                                <CalcRow label="Taxable value of this bill (excl. GST) (₹)" value={money(suggestion.tds.taxable_value)} />
                              )}
                              <CalcRow label="Amount TDS is charged on (₹)" value={money(suggestion.tds.base_amount)} />
                              <CalcRow label="TDS on this bill (₹)" value={money(suggestion.tds.total_tds)} />
                              <CalcRow label="Already deducted earlier (₹)" value={`− ${money(suggestion.tds.already_deducted)}`} />
                              <CalcRow label="Suggested TDS now (₹)" value={money(suggestion.tds.suggested_tds)} strong />
                              {suggestion.tds.note && (
                                <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">{suggestion.tds.note}</p>
                              )}
                            </>
                          ) : (
                            <p className="py-2 text-xs text-slate-500">No TDS rule applies.</p>
                          )}
                        </div>

                        {/* CD */}
                        <div className="rounded-lg border bg-white p-4">
                          <p className="mb-2 border-b pb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">CD Calculation</p>
                          {suggestion.cd.lines[0] && (
                            <>
                              <CalcRow label={`From Date — ${suggestion.cd.lines[0].from_date_label}`} value={fmtDate(suggestion.cd.lines[0].from_date)} />
                              <CalcRow label={`To Date — ${suggestion.cd.lines[0].to_date_label}`} value={fmtDate(suggestion.cd.lines[0].to_date)} />
                              {suggestion.cd.lines[0].from_date_missing && (
                                <p className="py-1 text-[11px] text-amber-700">Selected stage date is not recorded yet — invoice date used.</p>
                              )}
                            </>
                          )}
                          <CalcRow label="Days between From and To Date" value={`${suggestion.cd.days_elapsed} day(s)`} />
                          {suggestion.cd.lines.map((l: any, i: number) => (
                            <div key={i} className="border-b border-dashed py-2 last:border-b-0">
                              <div className="flex items-start justify-between gap-3 text-xs">
                                <span className="font-medium text-slate-700">{l.rule_code || `CD Rule ${l.rule_id}`}</span>
                                <span className={cn(
                                  "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                                  l.eligible ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700",
                                )}>
                                  {l.eligible ? `Within ${l.payment_condition_days} days` : `Over ${l.payment_condition_days}-day limit`}
                                </span>
                              </div>
                              <p className="mt-1 text-xs text-slate-500">
                                Qty: {fmtNum(l.qty, 4)} × Rate (₹): {money(l.rate_per_main_uom)} = Amount (₹): <span className="font-semibold text-slate-700">{money(l.eligible ? l.amount : 0)}</span>
                              </p>
                            </div>
                          ))}
                          <CalcRow label="CD allowed per master (₹)" value={money(suggestion.cd.total_cd)} />
                          {suggestion.cd.invoice_cd > 0 && (
                            <CalcRow label="Already allowed on invoice (Make Invoice) (₹)" value={`− ${money(suggestion.cd.invoice_cd)}`} />
                          )}
                          <CalcRow label="Already given earlier (₹)" value={`− ${money(suggestion.cd.already_given)}`} />
                          <CalcRow label="Suggested CD now (₹)" value={money(suggestion.cd.suggested_cd)} strong />
                          {suggestion.cd.note && (
                            <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">{suggestion.cd.note}</p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col gap-1 border-t pt-4 sm:flex-row sm:items-center sm:justify-between text-sm">
                    <span className="text-slate-600">
                      Received + TDS + CD (₹): <span className="font-bold text-slate-900">{money(entryTotal)}</span>
                    </span>
                    {hasNegative ? (
                      <span className="font-semibold text-red-600">Amounts cannot be negative</span>
                    ) : overPayment ? (
                      <span className="font-semibold text-red-600">Exceeds pending balance by (₹) {money(entryTotal - selectedPending)}</span>
                    ) : (
                      <span className="text-slate-600">
                        Balance after this receipt (₹): <span className="font-bold text-slate-900">{money(selectedPending - entryTotal)}</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Remarks */}
                <div className="space-y-6 border rounded-lg p-4 sm:p-6 bg-white shadow-sm">
                  <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2 border-b pb-2">
                    <FileText className="h-4 w-4 text-purple-600" />
                    Remarks
                  </h3>
                  <Input
                    className="h-10"
                    value={formData.remarks}
                    onChange={(e) => setFormData((p) => ({ ...p, remarks: e.target.value }))}
                    placeholder="Enter remarks (optional)"
                  />
                </div>
              </div>
            )}

            <DialogFooter className="mt-8 w-full border-t bg-slate-50/50 -mx-3 sm:-mx-6 -mb-3 sm:-mb-6 px-3 sm:px-6 py-4 sm:flex-col sm:justify-start">
              {(() => {
                const target = selectedInvoice?.has_damage_adjustment ? "Damage Adjustment" : "Unloading"
                return (
                  <StageDecisionFooter
                    remarks={revertRemarks}
                    onRemarksChange={setRevertRemarks}
                    remarksPlaceholder={`Enter reason for reverting to ${target}...`}
                    disabled={isReadOnly || isProcessing}
                    revertActions={
                      canRevertSelectedBill
                        ? [{
                            label: isProcessing ? "Processing..." : `Revert to ${target}`,
                            onClick: handleRevert,
                            disabled: isReadOnly || isProcessing || !revertRemarks.trim(),
                          }]
                        : []
                    }
                    onCancel={() => { setIsDialogOpen(false); setRevertRemarks("") }}
                    cancelDisabled={isProcessing}
                    approve={{
                      label: (
                        <>
                          {isProcessing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                          {isProcessing ? "Processing..." : "Save Receipt"}
                        </>
                      ),
                      onClick: handleSubmit,
                      disabled: isReadOnly || !canSave,
                      title: isReadOnly ? "View Only Access" : undefined,
                      className: "bg-blue-600 hover:bg-blue-700 min-w-[150px]",
                    }}
                  />
                )
              })()}
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* Receipts of one bill */}
      <Dialog open={!!receiptsFor} onOpenChange={(o) => !o && setReceiptsFor(null)}>
        <DialogContent className="w-[calc(100vw-0.75rem)] max-w-[calc(100vw-0.75rem)] sm:!max-w-[95vw] max-h-[95vh] overflow-x-hidden overflow-y-auto p-0 [overflow-wrap:anywhere]">
          <div className="p-3 sm:p-6">
            <DialogHeader className="min-w-0">
              <DialogTitle className="text-lg sm:text-xl font-bold text-slate-900 break-words">
                Receipts - {receiptsFor?.invoice_no}
              </DialogTitle>
              <DialogDescription className="sr-only">All receipts, TDS and CD entries recorded against this invoice</DialogDescription>
            </DialogHeader>

            <div className="space-y-6 mt-6 min-w-0">
              <div className="border-2 border-slate-100 rounded-xl sm:rounded-3xl overflow-hidden bg-white shadow-sm min-w-0">
                <div className="bg-blue-600 px-3 sm:px-5 py-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                    <Badge className="max-w-full bg-white text-blue-800 hover:bg-white px-3 sm:px-4 py-1.5 text-xs sm:text-sm font-black tracking-tight rounded-full shadow-sm uppercase whitespace-normal break-words">
                      DETAILS FOR {receiptsFor?.party_name || "—"}
                    </Badge>
                    <div className="flex flex-col">
                      <span className="text-[10px] text-blue-100 font-black uppercase tracking-widest leading-none mb-1">
                        INVOICE {receiptsFor?.invoice_no}
                      </span>
                      <span className="text-xs text-blue-100 font-bold leading-none">DO {receiptsFor?.so_no || receiptsFor?.d_sr_number || "—"}</span>
                    </div>
                  </div>
                  {receiptsData && <StatusBadge status={receiptsData.collection_status} />}
                </div>

                <div className="px-3 sm:px-5 py-5 bg-slate-50 border-t border-slate-100">
                  {isReceiptsLoading ? (
                    <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-slate-400" /></div>
                  ) : receiptsData ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-4 sm:gap-6 bg-white border border-slate-100 rounded-2xl p-4 sm:p-6 shadow-sm">
                      <div>
                        <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mb-1 leading-none">Bill Amount (₹)</p>
                        <p className="text-sm font-semibold text-slate-900">{money(receiptsData.bill_amount)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mb-1 leading-none">Received (₹)</p>
                        <p className="text-sm font-semibold text-emerald-600">{money(receiptsData.total_received)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mb-1 leading-none">TDS (₹)</p>
                        <p className="text-sm font-semibold text-orange-600">{money(receiptsData.total_tds)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mb-1 leading-none">CD (₹)</p>
                        <p className="text-sm font-semibold text-blue-600">{money(receiptsData.total_cd)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mb-1 leading-none">Credit Note (₹)</p>
                        <p className="text-sm font-semibold text-violet-600">{money(receiptsData.total_credit_note)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mb-1 leading-none">Pending Balance (₹)</p>
                        <p className="text-base font-bold text-red-600">
                          {money(
                            (parseFloat(receiptsData.bill_amount || 0) || 0) -
                              ((parseFloat(receiptsData.total_received || 0) || 0) +
                                (parseFloat(receiptsData.total_tds || 0) || 0) +
                                (parseFloat(receiptsData.total_cd || 0) || 0) +
                                (parseFloat(receiptsData.total_credit_note || 0) || 0)),
                          )}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <p className="text-center text-sm text-slate-500 py-4">Could not load receipts.</p>
                  )}
                </div>
              </div>

              {receiptsData && (
                <div className="space-y-6 border rounded-lg p-4 sm:p-6 bg-white shadow-sm">
                  <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2 border-b pb-2">
                    <ReceiptText className="h-4 w-4 text-blue-600" />
                    Receipt History
                  </h3>
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-slate-50 border-b">
                        <TableRow>
                          {RCPT_COLS.map((c) => (
                            <TableHead key={`search-${c.id}`} className="whitespace-nowrap align-top pt-2.5 pb-1 px-4">
                              <Input
                                placeholder="Search..."
                                value={rcptFilters[c.id] || ""}
                                onChange={(e) => setRcptFilters((prev) => ({ ...prev, [c.id]: e.target.value }))}
                                className={cn(
                                  "h-7 text-[10px] w-full px-2.5 py-0 bg-slate-50 hover:bg-slate-100 focus:bg-white border-slate-200/70 focus:border-blue-400 focus-visible:ring-2 focus-visible:ring-blue-100/50 shadow-2xs rounded-md transition-all placeholder:text-slate-400/80 font-medium text-slate-700",
                                  c.right ? "text-right" : "text-left"
                                )}
                              />
                            </TableHead>
                          ))}
                        </TableRow>
                        {rcptRows.length > 0 && (
                          <TableRow className="bg-slate-100/90 border-b-2 border-slate-300 font-bold text-xs text-slate-800 hover:bg-slate-100/90 shadow-sm">
                            {RCPT_COLS.map((c, i) => (
                              <TableCell key={`total-${c.id}`} className={cn("px-4", i === 0 ? "text-left font-black text-slate-900 uppercase tracking-wider text-[11px]" : c.right ? "text-right font-mono tabular-nums font-black text-slate-900" : "text-left")}>
                                {i === 0 ? `Total (${rcptRows.length})` : c.total ? fmtAmount(rcptRows.reduce((t: number, r: any) => t + (isRcptEvent(r) ? 0 : num(r[c.field!])), 0), 2) : ""}
                              </TableCell>
                            ))}
                          </TableRow>
                        )}
                        <TableRow>
                          {RCPT_COLS.map((c) => (
                            <TableHead key={c.id} className={cn("whitespace-nowrap align-top py-2.5 px-4", c.right ? "text-right min-w-[110px]" : "text-left")}>{c.label}</TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {receiptsData.receipts.length === 0 ? (
                          <TableRow><TableCell colSpan={8} className="text-center py-8 text-slate-500">No receipts recorded yet.</TableCell></TableRow>
                        ) : rcptRows.length === 0 ? (
                          <TableRow><TableCell colSpan={8} className="text-center py-8 text-slate-500">No matching records found for the filters.</TableCell></TableRow>
                        ) : (
                          rcptRows.map((r: any) => {
                            const ev = isRcptEvent(r)
                            return (
                              <TableRow key={r.id} className={ev ? "bg-red-50/40" : ""}>
                                <TableCell className="text-right text-xs px-4 font-mono tabular-nums whitespace-nowrap">{fmtDate(r.receipt_date)}</TableCell>
                                <TableCell className="text-left text-xs px-4">
                                  {ev ? (
                                    <Badge className={r.payment_mode === "Dispute Raised" ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700"}>{r.payment_mode}</Badge>
                                  ) : (
                                    r.payment_mode || "—"
                                  )}
                                </TableCell>
                                <TableCell className="text-right text-xs font-medium text-emerald-600 font-mono tabular-nums px-4">{ev ? "—" : fmtAmount(r.amount_received, 2)}</TableCell>
                                <TableCell className="text-right text-xs text-orange-600 font-mono tabular-nums px-4">{ev ? "—" : fmtAmount(r.tds_deducted, 2)}</TableCell>
                                <TableCell className="text-right text-xs text-blue-600 font-mono tabular-nums px-4">{ev ? "—" : fmtAmount(r.cd_given, 2)}</TableCell>
                                <TableCell className="text-left text-xs px-4">{r.reference_no || "—"}</TableCell>
                                <TableCell className="text-left text-xs px-4">{r.tds_rule_name || "—"}</TableCell>
                                <TableCell className="text-left text-xs px-4">{r.remarks || "—"}</TableCell>
                              </TableRow>
                            )
                          })
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              )}
            </div>

            <DialogFooter className="mt-8 w-full border-t bg-slate-50/50 -mx-3 sm:-mx-6 -mb-3 sm:-mb-6 px-3 sm:px-6 py-4 sm:flex-col sm:justify-start">
              <StageActionFooter onCancel={() => setReceiptsFor(null)} cancelLabel="Close" actions={[]} />
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dispute raise / resolve */}
      <Dialog open={!!disputeFor} onOpenChange={(o) => !o && setDisputeFor(null)}>
        <DialogContent className="w-[calc(100vw-0.75rem)] max-w-[calc(100vw-0.75rem)] sm:!max-w-[95vw] max-h-[95vh] overflow-x-hidden overflow-y-auto p-0 [overflow-wrap:anywhere]">
          <div className="p-3 sm:p-6">
            <DialogHeader className="min-w-0">
              <DialogTitle className="text-lg sm:text-xl font-bold text-slate-900 break-words">
                {disputeFor?.collection_status === "Disputed" ? "Resolve Dispute" : "Mark Bill as Disputed"} - {disputeFor?.invoice_no}
              </DialogTitle>
              <DialogDescription className="sr-only">Record the reason for changing the dispute status of this bill</DialogDescription>
            </DialogHeader>


            {disputeFor && (
              <div className="space-y-6 mt-6 min-w-0">
                <div className="border-2 border-slate-100 rounded-xl sm:rounded-3xl overflow-hidden bg-white shadow-sm min-w-0">
                  <div className="bg-blue-600 px-3 sm:px-5 py-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <Badge className="max-w-full bg-white text-blue-800 hover:bg-white px-3 sm:px-4 py-1.5 text-xs sm:text-sm font-black tracking-tight rounded-full shadow-sm uppercase whitespace-normal break-words w-fit">
                      DETAILS FOR {disputeFor.party_name || "—"}
                    </Badge>
                    <StatusBadge status={disputeFor.collection_status} />
                  </div>
                  <div className="px-3 sm:px-5 py-5 bg-slate-50 border-t border-slate-100">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 sm:gap-6 bg-white border border-slate-100 rounded-2xl p-4 sm:p-6 shadow-sm">
                      <div>
                        <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mb-1 leading-none">Invoice No</p>
                        <p className="text-sm font-semibold text-slate-900">{disputeFor.invoice_no}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mb-1 leading-none">Bill Amount (₹)</p>
                        <p className="text-sm font-semibold text-slate-900">{money(disputeFor.bill_amount)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mb-1 leading-none">Pending Balance (₹)</p>
                        <p className="text-base font-bold text-red-600">{money(pendingOf(disputeFor))}</p>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-6 border rounded-lg p-4 sm:p-6 bg-white shadow-sm">
                  <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2 border-b pb-2">
                    {disputeFor.collection_status === "Disputed" ? (
                      <ShieldCheck className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <ShieldAlert className="h-4 w-4 text-red-600" />
                    )}
                    {disputeFor.collection_status === "Disputed" ? "Resolution Details" : "Dispute Details"}
                  </h3>
                  <div className="space-y-2">
                    <Label>
                      {disputeFor.collection_status === "Disputed" ? "Resolution Remarks" : "Dispute Reason"} <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      className="h-10"
                      value={disputeRemarks}
                      onChange={(e) => setDisputeRemarks(e.target.value)}
                      placeholder={disputeFor.collection_status === "Disputed" ? "How was the dispute settled?" : "Why is this bill disputed?"}
                    />
                  </div>
                </div>
              </div>
            )}

            <DialogFooter className="mt-8 w-full border-t bg-slate-50/50 -mx-3 sm:-mx-6 -mb-3 sm:-mb-6 px-3 sm:px-6 py-4 sm:flex-col sm:justify-start">
              <StageActionFooter
                onCancel={() => setDisputeFor(null)}
                cancelDisabled={isProcessing}
                actions={[{
                  label: (
                    <>
                      {isProcessing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      {isProcessing ? "Processing..." : disputeFor?.collection_status === "Disputed" ? "Resolve Dispute" : "Mark Disputed"}
                    </>
                  ),
                  onClick: handleDispute,
                  disabled: isReadOnly || isProcessing || !disputeRemarks.trim(),
                  title: isReadOnly ? "View Only Access" : undefined,
                  className: "bg-blue-600 hover:bg-blue-700 min-w-[150px]",
                }]}
              />
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </WorkflowStageShell>
  )
}
