"use client"

import { useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { WorkflowStageShell } from "@/components/workflow/workflow-stage-shell"
import { StageDataCard, type StageDataCol } from "@/components/stage-list-extra/stage-data-card"
import { Button } from "@/components/ui/button"
import { StageActionBar, StagePagination, StageActionFooter, StageDecisionFooter } from "@/components/stage-list"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { FileUploadField } from "@/components/file-upload-field"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useToast } from "@/hooks/use-toast"
import { useAuth } from "@/hooks/use-auth"
import { isStaleWriteError } from "@/lib/stale-write"
import { orderApi, returnApi } from "@/lib/api-service"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowLeftRight, Loader2, Printer, Receipt, Undo2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { fmtDate, fmtNum, fmtAmount } from "@/lib/table-format"
import { useWeightDecimals } from "@/hooks/use-weight-decimals"
import { StageTimestampBar } from "@/components/workflow/stage-timestamp-bar"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

const money = (v: any) =>
  `₹${(parseFloat(v || 0) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const today = () => new Date().toISOString().split("T")[0]
const num = (v: any) => parseFloat(v) || 0
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

const dash = (v: any) => (v === null || v === undefined || v === "" ? "—" : String(v))
const fmtQty = (n: number) => n.toFixed(4)
const NUM = "font-mono tabular-nums min-w-[110px]"

// One table row per DO number: r.lines holds every pending product line of that DO.
const uniq = (xs: any[]) => Array.from(new Set(xs.filter((x) => x !== null && x !== undefined && x !== "")))
const joinUniq = (r: any, pick: (l: any) => any) => uniq((r.lines || [r]).map(pick)).join(", ")
const sumLines = (r: any, pick: (l: any) => any) => (r.lines || [r]).reduce((a: number, l: any) => a + num(pick(l)), 0)

const PENDING_COLUMNS: StageDataCol<any>[] = [
  { id: "order_no", label: "DO Number", align: "left", accessor: (r) => r.order.orderNo, render: (r) => <span className="font-bold text-slate-700">{r.order.orderNo}</span> },
  { id: "dsr", label: "DSR", align: "left", accessor: (r) => joinUniq(r, (l) => l.dispatch?.dsrNumber), render: (r) => dash(joinUniq(r, (l) => l.dispatch?.dsrNumber)) },
  { id: "customer", label: "Customer", align: "left", accessor: (r) => r.customer?.customerName, cellClassName: "font-medium", render: (r) => dash(r.customer?.customerName) },
  { id: "invoice", label: "Original Invoice", align: "left", accessor: (r) => r.order.refInvoiceNo, render: (r) => <span className="font-bold text-slate-700">{dash(r.order.refInvoiceNo)}</span> },
  { id: "product", label: "Product", align: "left", accessor: (r) => joinUniq(r, (l) => l.sku?.skuName), render: (r) => dash(joinUniq(r, (l) => l.sku?.skuName)) },
  { id: "received_qty", label: "Received Qty", type: "number", align: "right", accessor: (r) => sumLines(r, (l) => l.allocation?.received_qty), tone: "purple", cellClassName: NUM, render: (r) => fmtNum(sumLines(r, (l) => l.allocation?.received_qty), 4) },
  { id: "qty", label: "Qty to Credit", type: "number", align: "right", accessor: (r) => sumLines(r, (l) => l.suggested?.qty), tone: "blue", cellClassName: NUM, render: (r) => fmtNum(sumLines(r, (l) => l.suggested?.qty), 4) },
  { id: "reason", label: "Reason", align: "left", accessor: (r) => r.order.returnReason, render: (r) => dash(r.order.returnReason) },
  { id: "vehicle", label: "Vehicle", align: "left", accessor: (r) => r.vehicle?.registrationNo, render: (r) => dash(r.vehicle?.registrationNo) },
  { id: "dispatched", label: "Dispatched On", type: "date", align: "right", accessor: (r) => r.dispatch?.actualAt, cellClassName: NUM, render: (r) => fmtDate(r.dispatch?.actualAt) },
  { id: "planned", label: "Planned", type: "date", align: "right", accessor: (r) => r.gate.plannedAt, cellClassName: NUM, render: (r) => fmtDate(r.gate.plannedAt) },
]

const HISTORY_COLUMNS: StageDataCol<any>[] = [
  { id: "order_no", label: "DO Number", align: "left", accessor: (r) => r.order?.orderNo, render: (r) => <span className="font-bold text-slate-700">{dash(r.order?.orderNo)}</span> },
  { id: "cn_date", label: "CN Date", type: "date", align: "right", accessor: (r) => r.gate.cnDate, cellClassName: NUM, render: (r) => fmtDate(r.gate.cnDate) },
  { id: "cn_no", label: "CN No", align: "left", accessor: (r) => r.gate.cnNo, render: (r) => <span className="font-bold text-slate-700">{r.gate.cnNo}</span> },
  { id: "customer", label: "Customer", align: "left", accessor: (r) => r.customer?.customerName, cellClassName: "font-medium", render: (r) => dash(r.customer?.customerName) },
  { id: "invoice", label: "Original Invoice", align: "left", accessor: (r) => r.gate.refInvoiceNo || r.order.refInvoiceNo, render: (r) => r.gate.refInvoiceNo || r.order.refInvoiceNo },
  { id: "product", label: "Product", align: "left", accessor: (r) => r.sku?.skuName, render: (r) => dash(r.sku?.skuName) },
  { id: "qty", label: "Qty", type: "number", align: "right", accessor: (r) => num(r.gate.qty), tone: "blue", cellClassName: NUM, render: (r) => fmtNum(num(r.gate.qty), 4) },
  { id: "cn_amount", label: "CN Amount (₹)", type: "number", align: "right", accessor: (r) => num(r.gate.cnAmount), total: true, tone: "purple", cellClassName: cn(NUM, "font-semibold text-violet-600"), render: (r) => fmtAmount(r.gate.cnAmount, 2) },
  { id: "remarks", label: "Remarks", accessor: (r) => r.gate.remarks, align: "left", render: (r) => <span className="block max-w-[200px] truncate" title={r.gate.remarks || ""}>{dash(r.gate.remarks)}</span> },
]

/** Invoice-style table + tax summary (items, rate w/o GST, CGST+SGST or IGST, rounding off, value). */
function Breakup({ detail, valueLabel }: { detail: any; valueLabel: string }) {
  if (!detail) return null
  const sm = detail.summary
  const row = (label: string, v: any, bold = false, key: string = label) => (
    <div key={key} className={cn("flex justify-between gap-8 py-0.5 text-sm", bold && "border-t pt-1.5 font-bold text-slate-900")}>
      <span className={bold ? "" : "text-slate-600"}>{label}</span>
      <span className="font-mono tabular-nums">{v}</span>
    </div>
  )
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-widest text-slate-500">
            <tr>
              <th className="px-3 py-2 text-left">#</th>
              <th className="px-3 py-2 text-left">Product</th>
              <th className="px-3 py-2 text-right">Qty</th>
              <th className="px-3 py-2 text-right">Rate (incl. GST)</th>
              <th className="px-3 py-2 text-right">Rate w/o GST</th>
              <th className="px-3 py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {detail.lines.map((l: any, i: number) => (
              <tr key={i} className="border-t">
                <td className="px-3 py-2">{i + 1}</td>
                <td className="px-3 py-2 font-medium">{dash(l.sku_name)}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtNum(l.qty, 4)}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtAmount(l.rate, 2)}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtAmount(l.rate_wo_gst, 2)}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtAmount(l.amount, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="ml-auto w-full max-w-sm">
        {row("Taxable value", fmtAmount(sm.taxable, 2), true)}
        {sm.is_igst
          ? sm.groups.map((g: any) => row(`IGST (${g.gst_percent}%)`, fmtAmount(g.tax, 2), false, `igst-${g.gst_percent}`))
          : sm.groups.flatMap((g: any) => [
              row(`CGST (${+(g.gst_percent / 2).toFixed(2)}%)`, fmtAmount(g.half, 2), false, `cgst-${g.gst_percent}`),
              row(`SGST (${+(g.gst_percent / 2).toFixed(2)}%)`, fmtAmount(g.half, 2), false, `sgst-${g.gst_percent}`),
            ])}
        {row("Rounding off", fmtAmount(sm.rounding, 2))}
        {row(valueLabel, fmtAmount(sm.total, 2), true)}
        {!detail.state_known && <p className="pt-1 text-[11px] text-amber-600">State not set in master - shown as CGST + SGST.</p>}
      </div>
    </div>
  )
}

const emptyForm = () => ({
  invoiceNo: "",
  qty: "",
  cnNo: "",
  cnDate: today(),
  cnCopy: "",
  cnCopyName: "",
  actualAdvanceCash: "",
  actualAdvanceBank: "",
  actualAdvanceDiesel: "",
  reinstateDoQty: false,
  remarks: "",
})

export default function IssueReturnDocumentsPage() {
  const wd = useWeightDecimals()
  const router = useRouter()
  const { toast } = useToast()
  const { isReadOnly } = useAuth()
  const queryClient = useQueryClient()

  const [activeTab, setActiveTab] = useState<"pending" | "history">("pending")
  const [filterValues, setFilterValues] = useState({
    status: "", startDate: "", endDate: "", partyName: "", search: "", manualSaudaNo: "",
  })
  const [pendingPage, setPendingPage] = useState(1)
  const [historyPage, setHistoryPage] = useState(1)
  const [selectedId, setSelectedId] = useState<number | null>(null) // active line (credit_notes row) inside the open DO
  const [activeOrderId, setActiveOrderId] = useState<number | null>(null) // DO whose lines are being worked on
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [form, setForm] = useState(emptyForm())
  const [uploading, setUploading] = useState<Record<string, boolean>>({})
  const [isProcessing, setIsProcessing] = useState(false)
  const [revertRemarks, setRevertRemarks] = useState("")

  const filters = {
    search: filterValues.search || undefined,
    customer_name: filterValues.partyName && filterValues.partyName !== "all" ? filterValues.partyName : undefined,
    start_date: filterValues.startDate || undefined,
    end_date: filterValues.endDate || undefined,
  }

  // Filters or the tab changing narrows/changes the result set, so go back to page 1.
  useEffect(() => { setPendingPage(1); setHistoryPage(1) }, [filterValues, activeTab])

  const { data: pendingData, isLoading: isPendingLoading } = useQuery({
    queryKey: ["return-credit-notes-pending", filterValues, pendingPage],
    queryFn: async () => {
      const res = await returnApi.getPendingCreditNotes({ ...filters, page: pendingPage, limit: 25 })
      return res.success ? res.data : { returns: [], pagination: { total: 0 } }
    },
  })
  const pending: any[] = pendingData?.returns || []

  const { data: historyData, isLoading: isHistoryLoading } = useQuery({
    queryKey: ["return-credit-notes-history", filterValues, historyPage],
    enabled: activeTab === "history",
    queryFn: async () => {
      const res = await returnApi.getCreditNoteHistory({ ...filters, page: historyPage, limit: 25 })
      return res.success ? res.data : { returns: [], pagination: { total: 0 } }
    },
  })
  const history: any[] = historyData?.returns || []
  const pendingTotalPages = pendingData?.pagination?.totalPages || 1
  const historyTotalPages = historyData?.pagination?.totalPages || 1

  const selected = useMemo(() => pending.find((r) => r.gate.id === selectedId), [pending, selectedId])

  // Segregation by DO number: all pending lines of one DO are shown together as ONE row; different DOs are different rows.
  const groups = useMemo(() => {
    const m = new Map<number, any>()
    for (const r of pending) {
      const g = m.get(r.order.id)
      if (g) g.lines.push(r)
      else m.set(r.order.id, { ...r, lines: [r] })
    }
    return Array.from(m.values())
  }, [pending])
  const activeLines = useMemo(() => pending.filter((r) => r.order.id === activeOrderId), [pending, activeOrderId])

  // Row click opens the Issue Documents dialog for that row.
  // Switch to one product line of the DO; the document fields (DN / CN no, dates, copies, remarks) carry over between lines.
  const loadLine = (row: any, keepDocs = false) => {
    setSelectedId(row.gate.id)
    setForm((f) => ({
      ...(keepDocs ? f : emptyForm()),
      invoiceNo: row.order.refInvoiceNo || "",
      qty: row.suggested?.qty ? String(row.suggested.qty) : "",
      ...(!keepDocs ? {
        actualAdvanceCash: row.planAdvances?.cash != null ? String(row.planAdvances.cash) : "0",
        actualAdvanceBank: row.planAdvances?.bank != null ? String(row.planAdvances.bank) : "0",
        actualAdvanceDiesel: row.planAdvances?.diesel != null ? String(row.planAdvances.diesel) : "0",
      } : {}),
    }))
  }
  const openDialog = (group: any) => {
    if (!group?.lines?.length) return
    setActiveOrderId(group.order.id)
    loadLine(group.lines[0])
    setIsDialogOpen(true)
  }

  // After a line is issued it leaves the pending list: move to the next line of the same DO, or close when the DO is done.
  useEffect(() => {
    if (!isDialogOpen || activeOrderId === null || isPendingLoading) return
    if (selectedId !== null && activeLines.some((r) => r.gate.id === selectedId)) return
    if (activeLines.length === 0) {
      setIsDialogOpen(false)
      setSelectedId(null)
      setActiveOrderId(null)
    } else {
      loadLine(activeLines[0], true)
    }
  }, [isDialogOpen, activeOrderId, selectedId, activeLines, isPendingLoading])

  const upload = async (file: File, key: "cnCopy") => {
    setUploading((u) => ({ ...u, [key]: true }))
    try {
      const res = await orderApi.uploadFile(file)
      if (res.success) {
        setForm((f) => ({ ...f, [key]: res.data.url, [`${key}Name`]: file.name }))
      }
    } catch (e: any) {
      toast({ title: "Upload Failed", description: e.message || "Could not upload the file", variant: "destructive" })
    } finally {
      setUploading((u) => ({ ...u, [key]: false }))
    }
  }

  // Everything below comes from the original invoice: invoice no, quantity left to credit, rate, tax split and CN amount.
  const remainingQty = num(selected?.suggested?.qty)
  const qty = num(form.qty)
  const rate = selected?.suggested?.rate ?? 0
  const cnSummary = selected?.cnDetail?.summary
  const cnAmount = num(cnSummary?.total) // auto-calculated: taxable + GST, rounded to the rupee
  const maxCn = selected?.originalBill?.max_credit_note ?? null
  const overCap = maxCn !== null && cnAmount > maxCn + 0.01
  const canSave = !isProcessing && !isReadOnly && !selected?.gstMissing && form.cnNo.trim() && form.cnDate && cnAmount > 0 && !overCap && form.invoiceNo && qty > 0

  const handleSubmit = async () => {
    if (!selected || !canSave) return
    setIsProcessing(true)
    try {
      const res = await returnApi.submitCreditNote(selected.gate.id, {
        invoiceNo: form.invoiceNo,
        qty,
        cnNo: form.cnNo,
        cnDate: form.cnDate,
        cnCopy: form.cnCopy || null,
        actualAdvanceCash: form.actualAdvanceCash !== "" ? num(form.actualAdvanceCash) : 0,
        actualAdvanceBank: form.actualAdvanceBank !== "" ? num(form.actualAdvanceBank) : 0,
        actualAdvanceDiesel: form.actualAdvanceDiesel !== "" ? num(form.actualAdvanceDiesel) : 0,
        reinstateDoQty: form.reinstateDoQty,
        remarks: form.remarks || null,
      })
      if (res.success) {
        const left = num(res.data?.remainingQty)
        toast({
          title: "Credit Note Recorded",
          description: left > 0
            ? `${form.cnNo} · invoice ${form.invoiceNo} updated · ${left} still to credit`
            : `${form.cnNo} · invoice ${form.invoiceNo} updated`,
        })
        queryClient.invalidateQueries({ queryKey: ["return-credit-notes-pending"] })
        queryClient.invalidateQueries({ queryKey: ["return-credit-notes-history"] })
        queryClient.invalidateQueries({ queryKey: ["return-unloading-pending"] })
        queryClient.invalidateQueries({ queryKey: ["collections-pending"] })
        queryClient.invalidateQueries({ queryKey: ["sales-returns"] })
      } else {
        toast({ title: "Error", description: res.message || "Could not save the credit note", variant: "destructive" })
      }
    } catch (error: any) {
      toast({
        title: isStaleWriteError(error) ? "Already processed" : "Error",
        description: error.message || "An unexpected error occurred",
        variant: "destructive",
      })
      queryClient.invalidateQueries({ queryKey: ["return-credit-notes-pending"] })
    } finally {
      setIsProcessing(false)
    }
  }

  const handleRevert = async () => {
    if (!selected?.gate?.id || isReadOnly) return
    if (!revertRemarks.trim()) {
      toast({ title: "Validation Error", description: "Revert remarks are required", variant: "destructive" })
      return
    }
    setIsProcessing(true)
    try {
      const res = await returnApi.revertCreditNote(selected.gate.id, revertRemarks.trim())
      if (res.success) {
        toast({ title: "Reverted to Unload Returned Stock", description: res.message || "Credit note task reverted to Stage 18." })
        setIsDialogOpen(false)
        setSelectedId(null)
        setActiveOrderId(null)
        setRevertRemarks("")
        queryClient.invalidateQueries({ queryKey: ["return-credit-notes-pending"] })
        queryClient.invalidateQueries({ queryKey: ["return-credit-notes-history"] })
        queryClient.invalidateQueries({ queryKey: ["return-unloading-pending"] })
      } else {
        toast({ title: "Revert Failed", description: res.message || "Could not revert", variant: "destructive" })
      }
    } catch (e: any) {
      toast({ title: "Revert Failed", description: e?.message || "Could not revert", variant: "destructive" })
    } finally {
      setIsProcessing(false)
    }
  }

  return (
    <WorkflowStageShell
      persistKey="issue-return-documents"
      partyNames={[]}
      title="Stage 19: Issue Documents Against Returned Stock"
      description="Our credit note against the original invoice."
      pendingCount={pendingData?.pagination?.total ?? pending.length}
      historyData={[]}
      onFilterChange={setFilterValues}
      showStatusFilter={false}
      stageLevel={12}
      onTabChange={setActiveTab}
      showDateFilters={true}
      showSaudaFilter={false}
      dateLabel="DO Date"
      searchPlaceholder="Search DO / Customer / Invoice..."
      isHistoryLoading={isHistoryLoading}
      historyContent={
        <>
        <StageDataCard
          storageKey="issue-return-documents-history"
          title="Credit Notes Issued"
          description="Credit notes issued against returned stock."
          rows={history}
          columns={HISTORY_COLUMNS}
          rowKey={(r: any) => r.gate.id}
          loading={isHistoryLoading}
          emptyText="No credit notes issued yet."
          format={(n, id) => (id === "cn_amount" ? fmtAmount(n, 2) : fmtQty(n))}
        />
        <StagePagination
          sticky
          page={historyPage}
          totalPages={historyTotalPages}
          total={historyData?.pagination?.total ?? history.length}
          noun="Items"
          onPrev={() => setHistoryPage((p) => Math.max(1, p - 1))}
          onNext={() => setHistoryPage((p) => p + 1)}
          prevDisabled={historyPage === 1 || history.length === 0}
          nextDisabled={history.length === 0 || historyPage >= historyTotalPages}
        />
        </>
      }
    >
      <div className="space-y-4">
        <StageDataCard
          storageKey="issue-return-documents"
          title="Returns Awaiting Documents"
          description="Returned stock waiting for our credit note."
          rows={groups}
          columns={PENDING_COLUMNS}
          rowKey={(r: any) => r.order.id}
          loading={isPendingLoading}
          emptyText="No returns waiting for documents."
          selects={[{ id: "vehicle", allLabel: "All Vehicles", getValue: (r: any) => r.vehicle?.registrationNo }]}
          onRowClick={isReadOnly ? undefined : openDialog}
          rowClassName={(r: any) => (isDialogOpen && activeOrderId === r.order.id ? "bg-blue-50/50" : undefined)}
          format={fmtQty}
        />

        <StagePagination
          sticky
          page={pendingPage}
          totalPages={pendingTotalPages}
          total={pendingData?.pagination?.total ?? pending.length}
          noun="Items"
          onPrev={() => setPendingPage((p) => Math.max(1, p - 1))}
          onNext={() => setPendingPage((p) => p + 1)}
          prevDisabled={pendingPage === 1 || pending.length === 0}
          nextDisabled={pending.length === 0 || pendingPage >= pendingTotalPages}
        />
      </div>

      {/* Credit Note dialog */}
      <Dialog open={isDialogOpen} onOpenChange={(o) => { setIsDialogOpen(o); if (!o) { setSelectedId(null); setActiveOrderId(null) } }}>
        <DialogContent className="max-h-[95vh] w-[calc(100vw-0.75rem)] max-w-[calc(100vw-0.75rem)] overflow-x-hidden overflow-y-auto p-0 [overflow-wrap:anywhere] sm:!max-w-[95vw]">
          <div className="p-3 sm:p-6">
            <DialogHeader className="min-w-0">
              <DialogTitle className="break-words text-lg font-bold text-slate-900 sm:text-xl">
                Issue Documents - {selected?.order.orderNo}
              </DialogTitle>
              <DialogDescription className="sr-only">Issue a credit note against the original invoice</DialogDescription>
            </DialogHeader>
            <StageTimestampBar label="Issue Return Documents" />

            {activeLines.length > 1 && (
              <div className="mt-4 rounded-xl border bg-slate-50 p-3">
                <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                  {activeLines.length} products pending on {activeLines[0]?.order.orderNo} - pick one to issue its documents
                </p>
                <div className="flex flex-wrap gap-2">
                  {activeLines.map((l) => (
                    <button
                      key={l.gate.id}
                      type="button"
                      onClick={() => loadLine(l, true)}
                      className={cn(
                        "rounded-full border px-3 py-1.5 text-xs font-semibold",
                        l.gate.id === selectedId ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-blue-50",
                      )}
                    >
                      {l.sku?.skuName || "—"} · {fmtNum(l.suggested?.qty, 4)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {selected && (
              <div className="mt-6 min-w-0 space-y-6">
                <div className="min-w-0 overflow-hidden rounded-xl border-2 border-slate-100 bg-white shadow-sm sm:rounded-3xl">
                  <div className="flex flex-col gap-3 bg-blue-600 px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                      <Badge className="max-w-full whitespace-normal break-words rounded-full bg-white px-3 py-1.5 text-xs font-black uppercase tracking-tight text-blue-800 shadow-sm hover:bg-white sm:px-4 sm:text-sm">
                        DETAILS FOR {selected.customer?.customerName || "—"}
                      </Badge>
                      <div className="flex flex-col">
                        <span className="mb-1 text-[10px] font-black uppercase leading-none tracking-widest text-blue-100">RETURN DO {selected.order.orderNo}</span>
                        <span className="text-xs font-bold leading-none text-blue-100">{selected.dispatch.dsrNumber} · {selected.sku?.skuName}</span>
                      </div>
                    </div>
                    <Badge variant="outline" className="w-fit border-white/40 bg-white/10 text-white">{selected.order.returnReason || "Return"}</Badge>
                  </div>

                  <div className="border-t border-slate-100 bg-slate-50 px-3 py-5 sm:px-5">
                    <div className="grid grid-cols-2 gap-4 rounded-2xl border border-slate-100 bg-white p-4 shadow-sm sm:grid-cols-3 sm:gap-6 sm:p-6 md:grid-cols-4">
                      {[
                        ["Original Invoice", form.invoiceNo || selected.order.refInvoiceNo, ""],
                        ["Invoice Date", fmtDate(selected.originalBill?.invoice_date), ""],
                        ["Invoice Amount (₹)", selected.originalBill?.bill_amount > 0 ? fmtAmount(selected.originalBill.bill_amount, 2) : fmtAmount(selected.invoiceDetail?.summary?.total, 2), ""],
                        ["Credit Notes So Far (₹)", fmtAmount(selected.originalBill?.credit_notes_so_far, 2), "text-violet-600"],
                        ["Max This CN (₹)", maxCn === null ? "No cap" : fmtAmount(maxCn, 2), "text-red-600"],
                        ["Qty × Invoice Rate (₹)", `${fmtNum(qty, 4)} × ${fmtAmount(rate, 2)}`, ""],
                        ["Sent / Received", selected.receipt ? `${fmtNum(selected.receipt.expected_qty, 4)} / ${fmtNum(selected.receipt.received_qty, 4)}` : "—", ""],
                        ["Good / Damaged", selected.receipt ? `${fmtNum(selected.receipt.good_qty, 4)} / ${fmtNum(selected.receipt.damaged_qty, 4)}${selected.receipt.damaged_disposition ? ` (${selected.receipt.damaged_disposition})` : ""}` : "—", ""],
                        ["Batch · Expiry", selected.receipt ? `${selected.receipt.batch_no || "—"} · ${fmtDate(selected.receipt.expiry_date)}` : "—", ""],
                        ["RST No.", selected.receipt?.rst_no || "—", ""],
                        ["Net Wt vs Items Gross Wt (kg)", selected.receipt && selected.receipt.net_weight != null ? `${fmtNum(selected.receipt.net_weight, wd)} / ${fmtNum(selected.receipt.expected_weight, wd)}` : "—", ""],
                      ].map(([label, value, cls]) => (
                        <div key={label as string}>
                          <p className="mb-1 text-[10px] font-bold uppercase leading-none tracking-widest text-slate-500">{label}</p>
                          <p className={cn("text-sm font-semibold text-slate-900", cls as string)}>{value}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>


                <div className="space-y-5 rounded-lg border bg-white p-4 shadow-sm sm:p-6">
                  <h3 className="flex items-center gap-2 border-b pb-2 text-sm font-bold text-slate-800">
                    <Undo2 className="h-4 w-4 text-blue-600" />
                    Original Invoice Details
                  </h3>
                  <div className="grid grid-cols-1 gap-4 sm:gap-6 md:grid-cols-2 lg:grid-cols-4">
                    <div className="space-y-2">
                      <Label>Original Invoice No.</Label>
                      <Input className="h-10 bg-slate-50" value={form.invoiceNo || selected.order.refInvoiceNo || ""} readOnly disabled />
                    </div>
                    <div className="space-y-2">
                      <Label>Original Invoice Date</Label>
                      <Input className="h-10 bg-slate-50" value={fmtDate(selected.invoiceDetail?.invoice_date ?? selected.originalBill?.invoice_date)} readOnly disabled />
                    </div>
                    <div className="space-y-2">
                      <Label>Original Invoice PDF</Label>
                      {selected.invoiceDetail?.invoice_copy ? (
                        <a href={selected.invoiceDetail.invoice_copy} target="_blank" rel="noreferrer" className="flex h-10 items-center rounded-md border bg-slate-50 px-3 text-sm font-semibold text-blue-600 hover:underline">
                          Open invoice
                        </a>
                      ) : (
                        <Input className="h-10 bg-slate-50" value="—" readOnly disabled />
                      )}
                    </div>
                  </div>
                  <h4 className="text-xs font-bold uppercase tracking-widest text-slate-500">Item Details of Original Invoice</h4>
                  {selected.invoiceDetail ? (
                    <Breakup detail={selected.invoiceDetail} valueLabel="Invoice Value" />
                  ) : (
                    <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-700">
                      Invoice breakup cannot be shown - GST rate is not set in the SKU master for {(selected.invoiceMissingProducts || []).join(", ") || "a product on this invoice"}.
                    </p>
                  )}
                </div>

                <div className="space-y-6 rounded-lg border bg-white p-4 shadow-sm sm:p-6">
                  <h3 className="flex items-center gap-2 border-b pb-2 text-sm font-bold text-slate-800">
                    <Receipt className="h-4 w-4 text-violet-600" />
                    Credit Note
                  </h3>
                  <p className="-mt-3 text-xs text-slate-500">
                    Product list, rate and tax are auto-taken from the original invoice for the quantity received back - they cannot be edited.
                  </p>
                  <h4 className="text-xs font-bold uppercase tracking-widest text-slate-500">Item Details for issue CN</h4>
                  {selected.gstMissing && (
                    <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                      GST rate not set for {(selected.gstMissingProducts || []).join(", ") || "this product"} in the SKU master. Set it there first - the credit note amount cannot be calculated without it.
                    </p>
                  )}
                  <Breakup detail={selected.cnDetail} valueLabel="Credit Note Value" />
                  <div className="grid grid-cols-1 gap-4 border-t pt-4 sm:gap-6 md:grid-cols-2 lg:grid-cols-3">
                    <div className="space-y-2">
                      <Label>Credit Note No. <span className="text-red-500">*</span></Label>
                      <Input className="h-10" value={form.cnNo} onChange={(e) => setForm((f) => ({ ...f, cnNo: e.target.value }))} placeholder="Enter CN number" />
                    </div>
                    <div className="space-y-2">
                      <Label>Credit Note Date <span className="text-red-500">*</span></Label>
                      <Input type="date" className="h-10" value={form.cnDate} onChange={(e) => setForm((f) => ({ ...f, cnDate: e.target.value }))} />
                    </div>
                    <div className="space-y-2">
                      <Label>CN Amount incl. GST (₹)</Label>
                      <Input className="h-10 bg-slate-50 font-mono font-semibold" value={fmtAmount(cnAmount, 2)} readOnly disabled />
                      <p className="text-[11px] text-slate-500">Auto-calculated from the invoice ({fmtNum(qty, 4)} × rate)</p>
                    </div>
                    <div className="space-y-2 md:col-span-2 lg:col-span-1">
                      <FileUploadField
                        label={<Label>Credit Note Copy</Label>}
                        accept="image/*,.pdf"
                        value={form.cnCopy}
                        fileName={form.cnCopyName}
                        uploading={uploading.cnCopy || false}
                        buttonText={form.cnCopyName ? "REPLACE" : "UPLOAD"}
                        onFilesSelected={(files) => files[0] && upload(files[0], "cnCopy")}
                        onRemove={() => setForm((f) => ({ ...f, cnCopy: "", cnCopyName: "" }))}
                      />
                    </div>
                    <div className="space-y-2 md:col-span-2">
                      <Label>Remarks</Label>
                      <Input className="h-10" value={form.remarks} onChange={(e) => setForm((f) => ({ ...f, remarks: e.target.value }))} placeholder="Optional" />
                    </div>
                  </div>

                  {/* Actual Return Advances for Stage 20 Case V + DO Remaining Qty Re-instatement (Decision A2) */}
                  <div className="space-y-4 rounded-lg border border-blue-100 bg-blue-50/40 p-4">
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-widest text-blue-900">Return Trip Actual Advances (for Stage 20 Transport Bills · Case V)</h4>
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        Planned advances come from Stage 5 Plan Vehicle (pre-filled below). Adjust if actual advances paid for the return trip differ.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <div className="space-y-1.5">
                        <Label className="text-xs">Actual Advance Cash (₹)</Label>
                        <Input type="number" min={0} className="h-9 bg-white" value={form.actualAdvanceCash} onChange={(e) => setForm((f) => ({ ...f, actualAdvanceCash: e.target.value }))} placeholder="0.00" />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-xs">Actual Advance Bank (₹)</Label>
                        <Input type="number" min={0} className="h-9 bg-white" value={form.actualAdvanceBank} onChange={(e) => setForm((f) => ({ ...f, actualAdvanceBank: e.target.value }))} placeholder="0.00" />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-xs">Actual Diesel Advance (₹)</Label>
                        <Input type="number" min={0} className="h-9 bg-white" value={form.actualAdvanceDiesel} onChange={(e) => setForm((f) => ({ ...f, actualAdvanceDiesel: e.target.value }))} placeholder="0.00" />
                      </div>
                    </div>

                    <div className="flex items-start space-x-2.5 border-t border-blue-100 pt-3">
                      <input
                        id="reinstate-do-qty"
                        type="checkbox"
                        checked={form.reinstateDoQty}
                        onChange={(e) => setForm((f) => ({ ...f, reinstateDoQty: e.target.checked }))}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                      />
                      <label htmlFor="reinstate-do-qty" className="text-xs leading-snug text-slate-700 cursor-pointer">
                        <span className="font-bold text-slate-900">Re-instate DO remaining qty in Dispatch Planning?</span>
                        <span className="block text-[11px] text-slate-500">
                          When checked, adds {fmtNum(qty, 4)} back to the original invoice&apos;s DO remaining qty and reopens Stage 4 (Dispatch Planning).
                        </span>
                      </label>
                    </div>
                  </div>

                  <div className="border-t pt-4 text-sm">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Receivable After</p>
                    <p className={cn("font-semibold tabular-nums", overCap && "text-red-600")}>
                      {overCap ? `Exceeds invoice by ₹ ${fmtAmount(cnAmount - (maxCn ?? 0), 2)}` : "Invoice balance reduces by this CN"}
                    </p>
                  </div>
                </div>
              </div>
            )}

            <DialogFooter className="mt-8 w-full border-t bg-slate-50/50 -mx-3 sm:-mx-6 -mb-3 sm:-mb-6 px-3 sm:px-6 py-4 sm:flex-col sm:justify-start">
              <StageDecisionFooter
                remarks={revertRemarks}
                onRemarksChange={setRevertRemarks}
                remarksPlaceholder="Enter reason for reverting to Unload Returned Stock..."
                disabled={isReadOnly || isProcessing}
                revertActions={[
                  {
                    label: isProcessing ? "Processing..." : "Revert to Unload Returned Stock",
                    onClick: handleRevert,
                    disabled: isReadOnly || isProcessing || !revertRemarks.trim(),
                  },
                ]}
                onCancel={() => { setIsDialogOpen(false); setSelectedId(null); setActiveOrderId(null); setRevertRemarks("") }}
                cancelDisabled={isProcessing}
                approve={{
                  label: (
                    <>
                      {isProcessing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      {isProcessing ? "Processing..." : "Issue Documents"}
                    </>
                  ),
                  onClick: handleSubmit,
                  disabled: !canSave,
                  className: "min-w-[150px] bg-blue-600 hover:bg-blue-700",
                }}
              />
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </WorkflowStageShell>
  )
}
