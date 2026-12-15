"use client"

import { useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useToast } from "@/hooks/use-toast"
import { collectionApi } from "@/lib/api-service"
import { fmtDate } from "@/lib/table-format"

const money = (n: any) => (Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const STATUS_STYLE: Record<string, string> = {
  pending: "bg-amber-50 text-amber-700",
  approved: "bg-emerald-50 text-emerald-700",
  rejected: "bg-red-50 text-red-700",
}

export default function CdExceptionsPage() {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [tab, setTab] = useState("pending")
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const [review, setReview] = useState<{ row: any; action: "approve" | "reject" } | null>(null)
  const [remarks, setRemarks] = useState("")
  const [busy, setBusy] = useState(false)

  const listStatus = tab === "pending" ? "pending" : tab === "all" ? undefined : undefined
  const { data: listData, isLoading } = useQuery({
    queryKey: ["cd-exceptions", tab, from, to],
    enabled: tab !== "report",
    queryFn: async () => {
      const res = await collectionApi.getCdExceptions({ status: listStatus, from: from || undefined, to: to || undefined })
      return res.success ? res.data : { exceptions: [], can_review: false }
    },
  })
  const { data: report, isLoading: reportLoading } = useQuery({
    queryKey: ["cd-exceptions-report", from, to],
    enabled: tab === "report",
    queryFn: async () => {
      const res = await collectionApi.getCdExceptionReport({ from: from || undefined, to: to || undefined })
      return res.success ? res.data : null
    },
  })

  const canReview = !!listData?.can_review
  const rows: any[] = listData?.exceptions || []

  const submitReview = async () => {
    if (!review) return
    if (review.action === "reject" && !remarks.trim()) {
      toast({ title: "Remarks required", description: "Enter remarks when rejecting.", variant: "destructive" })
      return
    }
    setBusy(true)
    try {
      const res = await collectionApi.reviewCdException(review.row.id, { action: review.action, remarks })
      if (res.success) {
        toast({ title: review.action === "approve" ? "Approved" : "Rejected", description: res.message })
        setReview(null)
        setRemarks("")
        queryClient.invalidateQueries({ queryKey: ["cd-exceptions"] })
        queryClient.invalidateQueries({ queryKey: ["cd-exceptions-report"] })
      } else {
        toast({ title: "Error", description: res.message || "Could not save", variant: "destructive" })
      }
    } catch (e: any) {
      toast({ title: "Error", description: e?.message || "Could not save", variant: "destructive" })
    } finally {
      setBusy(false)
    }
  }

  const ReportTable = ({ title, nameKey, data }: { title: string; nameKey: string; data: any[] }) => (
    <div className="rounded-lg border bg-white">
      <p className="border-b px-4 py-2 text-xs font-bold uppercase tracking-widest text-slate-500">{title}</p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{nameKey === "party" ? "Party" : "Broker"}</TableHead>
            <TableHead className="text-right">Times CD given beyond limit</TableHead>
            <TableHead className="text-right">CD beyond limit (₹)</TableHead>
            <TableHead className="text-right">Total CD given (₹)</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.length === 0 ? (
            <TableRow><TableCell colSpan={4} className="py-6 text-center text-sm text-slate-400">No approved exceptions in this period</TableCell></TableRow>
          ) : data.map((r, i) => (
            <TableRow key={i}>
              <TableCell className="font-medium">{r[nameKey]}</TableCell>
              <TableCell className="text-right tabular-nums">{r.times}</TableCell>
              <TableCell className="text-right tabular-nums">{money(r.exception_amount)}</TableCell>
              <TableCell className="text-right tabular-nums">{money(r.cd_given)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex items-center gap-3">
        <SidebarTrigger />
        <div>
          <h1 className="text-xl font-bold text-slate-900">CD Exceptions</h1>
          <p className="text-sm text-slate-500">
            Cash discount given although the days between the From Date and Receipt Date exceed the Payment Condition (Days).
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label className="text-xs">{tab === "report" ? "Receipt date from" : "Requested from"}</Label>
          <Input type="date" className="h-9 w-[160px]" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{tab === "report" ? "Receipt date to" : "Requested to"}</Label>
          <Input type="date" className="h-9 w-[160px]" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        {(from || to) && <Button variant="outline" size="sm" onClick={() => { setFrom(""); setTo("") }}>Clear</Button>}
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="pending">Pending Approval</TabsTrigger>
          <TabsTrigger value="all">All Requests</TabsTrigger>
          <TabsTrigger value="report">Report</TabsTrigger>
        </TabsList>

        {["pending", "all"].map((t) => (
          <TabsContent key={t} value={t}>
            <div className="overflow-x-auto rounded-lg border bg-white">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Requested</TableHead>
                    <TableHead>Party</TableHead>
                    <TableHead>Broker</TableHead>
                    <TableHead>Invoice</TableHead>
                    <TableHead>From Date</TableHead>
                    <TableHead>To Date</TableHead>
                    <TableHead className="text-right">Days / Allowed</TableHead>
                    <TableHead className="text-right">CD given (₹)</TableHead>
                    <TableHead className="text-right">Beyond limit (₹)</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>Status</TableHead>
                    {canReview && <TableHead className="text-right">Action</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoading ? (
                    <TableRow><TableCell colSpan={12} className="py-8 text-center text-sm text-slate-400">Loading…</TableCell></TableRow>
                  ) : rows.length === 0 ? (
                    <TableRow><TableCell colSpan={12} className="py-8 text-center text-sm text-slate-400">No CD exceptions</TableCell></TableRow>
                  ) : rows.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="whitespace-nowrap text-xs">{fmtDate(r.requested_at)}<br /><span className="text-slate-400">{r.requested_by_name || ""}</span></TableCell>
                      <TableCell className="text-xs font-medium">{r.customer_name || "—"}</TableCell>
                      <TableCell className="text-xs">{r.broker_name || "—"}</TableCell>
                      <TableCell className="text-xs">{r.invoice_no || r.invoice_id}</TableCell>
                      <TableCell className="text-xs"><span className="text-slate-500">{r.from_date_label}</span><br />{fmtDate(r.from_date)}</TableCell>
                      <TableCell className="text-xs"><span className="text-slate-500">{r.to_date_label}</span><br />{fmtDate(r.to_date)}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{r.days_elapsed} / {r.payment_condition_days}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{money(r.cd_given)}</TableCell>
                      <TableCell className="text-right text-xs font-semibold tabular-nums text-red-700">{money(r.exception_amount)}</TableCell>
                      <TableCell className="max-w-[260px] whitespace-normal text-xs">
                        {r.reason}
                        {r.review_remarks && <span className="mt-1 block text-slate-400">Admin: {r.review_remarks}</span>}
                      </TableCell>
                      <TableCell>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${STATUS_STYLE[r.status] || ""}`}>{r.status}</span>
                      </TableCell>
                      {canReview && (
                        <TableCell className="text-right">
                          {r.status === "pending" && (
                            <div className="flex justify-end gap-2">
                              <Button size="sm" className="h-7 bg-emerald-600 hover:bg-emerald-700" onClick={() => { setRemarks(""); setReview({ row: r, action: "approve" }) }}>Approve</Button>
                              <Button size="sm" variant="outline" className="h-7 border-red-300 text-red-700" onClick={() => { setRemarks(""); setReview({ row: r, action: "reject" }) }}>Reject</Button>
                            </div>
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {!canReview && rows.length > 0 && (
              <p className="mt-2 text-xs text-slate-500">Only an admin can approve or reject these requests.</p>
            )}
          </TabsContent>
        ))}

        <TabsContent value="report">
          {reportLoading || !report ? (
            <p className="py-8 text-center text-sm text-slate-400">{reportLoading ? "Loading…" : "No data"}</p>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-slate-600">
                Approved exceptions{from || to ? " in this period" : ""}:{" "}
                <span className="font-bold text-slate-900">{report.totals.times}</span> time(s), CD beyond limit ₹
                <span className="font-bold text-slate-900">{money(report.totals.exception_amount)}</span>
              </p>
              <ReportTable title="Party-wise" nameKey="party" data={report.party} />
              <ReportTable title="Broker-wise" nameKey="broker" data={report.broker} />
              <div className="rounded-lg border bg-white">
                <p className="border-b px-4 py-2 text-xs font-bold uppercase tracking-widest text-slate-500">Party + Broker</p>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Party</TableHead>
                      <TableHead>Broker</TableHead>
                      <TableHead className="text-right">Times</TableHead>
                      <TableHead className="text-right">CD beyond limit (₹)</TableHead>
                      <TableHead className="text-right">Total CD given (₹)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {report.party_broker.length === 0 ? (
                      <TableRow><TableCell colSpan={5} className="py-6 text-center text-sm text-slate-400">No approved exceptions in this period</TableCell></TableRow>
                    ) : report.party_broker.map((r: any, i: number) => (
                      <TableRow key={i}>
                        <TableCell className="font-medium">{r.party}</TableCell>
                        <TableCell>{r.broker}</TableCell>
                        <TableCell className="text-right tabular-nums">{r.times}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(r.exception_amount)}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(r.cd_given)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={!!review} onOpenChange={(o) => !o && setReview(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{review?.action === "approve" ? "Approve CD exception" : "Reject CD exception"}</DialogTitle>
            <DialogDescription>
              {review?.row?.customer_name} · Invoice {review?.row?.invoice_no || review?.row?.invoice_id} · CD ₹{money(review?.row?.cd_given)} (₹{money(review?.row?.exception_amount)} beyond limit)
              {review?.action === "approve" ? " — the receipt will be recorded now." : ""}
            </DialogDescription>
          </DialogHeader>
          <p className="rounded-md bg-slate-50 p-3 text-sm text-slate-700"><span className="font-semibold">Reason given: </span>{review?.row?.reason}</p>
          <div className="space-y-1">
            <Label>Remarks{review?.action === "reject" ? " *" : " (optional)"}</Label>
            <Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReview(null)} disabled={busy}>Cancel</Button>
            <Button
              className={review?.action === "approve" ? "bg-emerald-600 hover:bg-emerald-700" : "bg-red-600 hover:bg-red-700"}
              onClick={submitReview}
              disabled={busy}
            >
              {busy ? "Saving…" : review?.action === "approve" ? "Approve" : "Reject"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
