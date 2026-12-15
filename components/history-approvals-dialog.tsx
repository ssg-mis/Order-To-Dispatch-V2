"use client"

import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  FileText,
  History,
  Layers,
  Loader2,
  PlusCircle,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  User,
  XCircle,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { masterHistoryApi } from "@/lib/api-service"
import { useToast } from "@/hooks/use-toast"
import { cn } from "@/lib/utils"

interface PendingEntry {
  fieldName: string
  oldValue: string | null
  newValue: string | null
}

interface PendingItem {
  id: number
  kind: string
  summary: string
  detail?: {
    fieldName?: string | null
    oldValue?: string | null
    newValue?: string | null
    applicableFrom?: string | null
    section?: string | null
    entries?: PendingEntry[]
    hasMasterSync?: boolean
    replaceExistingVersion?: boolean
    deleteCount?: number
  } | null
}

interface PendingGroup {
  groupKey: string
  masterType: string | null
  recordId: number | null
  recordName?: string | null
  recordCode?: string | null
  requestedByName: string
  requestedAt: string
  items: PendingItem[]
}

const SECTION_LABELS: Record<string, string> = {
  basic: "Basic Details",
  mailing: "Primary Address",
  gst: "GST Registration",
  msme: "MSME Registration",
  fssai: "FSSAI License",
  godown: "Belongs to Godown",
  bank: "Bank Details",
  ledger: "Ledger Group",
  documents: "Documents",
  details: "Details",
  route: "Route Details",
  uom: "UOM Details",
  weights: "Weight & Filling",
  tax: "Tax Compliance",
  depots: "Opening Stock",
  header: "Header",
  items: "Price Items",
}

const fmtDateTime = (v: string) =>
  new Date(v)
    .toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
    .replace(",", "")

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** "2027-02-28" / ISO timestamp -> "28 Feb 2027". Anything else is returned untouched. */
const fmtDate = (v: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v)
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : v
}

const isEmpty = (v: string | null | undefined) => v === null || v === undefined || v === "" || v === "—"
const isUrl = (v: string) => /^https?:\/\//i.test(v)

/** Strip internal "(#12)" reference id markers. */
const clean = (v: string) => v.replace(/\s*\(#\d+\)/g, "")

function ValueDisplay({
  value,
  tone,
  isDelete,
}: {
  value: string | null | undefined
  tone: "old" | "new"
  isDelete?: boolean
}) {
  if (isEmpty(value)) {
    return <span className="italic text-slate-400">Empty</span>
  }
  const v = String(value)
  if (isUrl(v)) {
    return (
      <a
        href={v}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700 hover:bg-blue-100"
      >
        <FileText className="h-3 w-3" /> View file <ExternalLink className="h-2.5 w-2.5" />
      </a>
    )
  }
  if (tone === "new" && isDelete) {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-red-100/80 px-2 py-0.5 text-[11px] font-semibold text-red-700">
        <Trash2 className="h-3 w-3" /> {v}
      </span>
    )
  }
  return (
    <span
      className={cn(
        "break-words",
        tone === "new"
          ? "font-semibold text-emerald-800"
          : "text-slate-600"
      )}
    >
      {fmtDate(clean(v))}
    </span>
  )
}

type FieldRow = {
  id: number
  field: string
  oldValue: string | null
  newValue: string | null
  changed: boolean
  isDelete?: boolean
}

function buildFieldRows(items: PendingItem[]): FieldRow[] {
  const seen = new Set<string>()
  const rows: FieldRow[] = []
  let idx = 0

  for (const it of items) {
    const d = it.detail
    if (!d) continue
    const isDelete = it.kind === "version_delete" || it.kind === "delete_history" || it.kind === "delete_section"

    if (Array.isArray(d.entries) && d.entries.length > 0) {
      for (const entry of d.entries) {
        if (!entry?.fieldName) continue
        const key = `${entry.fieldName}|${entry.oldValue}|${entry.newValue}|${d.applicableFrom}`
        if (seen.has(key)) continue
        seen.add(key)
        const o = isEmpty(entry.oldValue) ? "" : clean(String(entry.oldValue)).trim()
        const n = isEmpty(entry.newValue) ? "" : clean(String(entry.newValue)).trim()
        rows.push({
          id: it.id * 1000 + idx++,
          field: entry.fieldName,
          oldValue: entry.oldValue ?? null,
          newValue: entry.newValue ?? null,
          changed: isDelete || o !== n,
          isDelete,
        })
      }
      continue
    }

    if (it.kind === "log" && d.fieldName) {
      const key = `${d.fieldName}|${d.oldValue}|${d.newValue}|${d.applicableFrom}`
      if (seen.has(key)) continue
      seen.add(key)
      const o = isEmpty(d.oldValue) ? "" : clean(String(d.oldValue)).trim()
      const n = isEmpty(d.newValue) ? "" : clean(String(d.newValue)).trim()
      rows.push({
        id: it.id,
        field: d.fieldName,
        oldValue: d.oldValue ?? null,
        newValue: d.newValue ?? null,
        changed: o !== n,
      })
    }
  }
  return rows
}

function ChangesTable({ rows, isDelete }: { rows: FieldRow[]; isDelete: boolean }) {
  const changedRows = rows.filter((r) => r.changed)
  const changedCount = changedRows.length
  const [showAll, setShowAll] = React.useState(changedCount === 0 || rows.length <= 6)
  const visible = showAll ? rows : changedRows

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-slate-600">
          {isDelete ? (
            <span className="font-medium text-red-700">
              Snapshot of {rows.length} {rows.length === 1 ? "field" : "fields"} that will be removed:
            </span>
          ) : changedCount === 0 ? (
            <span>No field values changed — saves the snapshot below as an effective-dated version.</span>
          ) : (
            <span>
              <span className="inline-flex items-center rounded-md bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900">
                {changedCount} modified
              </span>{" "}
              <span className="text-slate-500">out of {rows.length} {rows.length === 1 ? "field" : "fields"}</span>
            </span>
          )}
        </div>
        {!isDelete && changedCount > 0 && changedCount < rows.length && (
          <button
            type="button"
            onClick={() => setShowAll((s) => !s)}
            className="text-xs font-semibold text-blue-600 hover:text-blue-700 hover:underline"
          >
            {showAll ? `Show modified only (${changedCount})` : `Show all ${rows.length} fields`}
          </button>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-2xs">
        <div className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,1.15fr)] gap-x-4 border-b border-slate-200 bg-slate-50/90 px-3.5 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
          <span>Field</span>
          <span>{isDelete ? "Existing Value" : changedCount === 0 ? "Current Value" : "Previous (Before)"}</span>
          <span>{isDelete ? "Action" : changedCount === 0 ? "Saved Snapshot" : "Proposed (After)"}</span>
        </div>
        <ul className="divide-y divide-slate-100">
          {visible.map((r) => (
            <li
              key={r.id}
              className={cn(
                "grid grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,1.15fr)] items-center gap-x-4 px-3.5 py-2.5 text-xs transition-colors",
                isDelete
                  ? "bg-red-50/35"
                  : r.changed
                    ? "bg-gradient-to-r from-amber-50/70 via-amber-50/30 to-emerald-50/40"
                    : "bg-white hover:bg-slate-50/60"
              )}
            >
              <span className="flex items-center gap-1.5 font-medium text-slate-800">
                {r.changed && !isDelete && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />}
                <span className="truncate" title={r.field}>{r.field}</span>
              </span>
              <div className="min-w-0">
                <span className={cn("inline-block max-w-full rounded px-1.5 py-0.5", r.changed && !isDelete && !isEmpty(r.oldValue) && "bg-slate-100 line-through decoration-slate-400/70")}>
                  <ValueDisplay value={r.oldValue} tone="old" />
                </span>
              </div>
              <div className="flex min-w-0 items-center gap-1.5">
                {r.changed && !isDelete && <ArrowRight className="h-3.5 w-3.5 shrink-0 text-emerald-600" />}
                <span className={cn("inline-block max-w-full rounded px-1.5 py-0.5", r.changed && !isDelete && "bg-emerald-50 ring-1 ring-emerald-200/80")}>
                  <ValueDisplay value={r.newValue} tone="new" isDelete={r.isDelete} />
                </span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

/** One-line plain-language summary + badge styling for an approval group. */
function describeGroup(g: PendingGroup, rows: FieldRow[]) {
  const versionItems = g.items.filter((i) => i.kind === "log" || i.kind === "version_save" || i.kind === "section_add")
  const deletes = g.items.filter((i) => i.kind === "delete_history" || i.kind === "delete_section" || i.kind === "version_delete")

  const wef = g.items.find((i) => i.detail?.applicableFrom)?.detail?.applicableFrom
  const rawSection = g.items.find((i) => i.detail?.section)?.detail?.section
  const sectionLabel = rawSection ? (SECTION_LABELS[rawSection] || rawSection.toUpperCase()) : null
  const hasMasterSync = g.items.some((i) => i.detail?.hasMasterSync)
  const isReplace = g.items.some((i) => i.detail?.replaceExistingVersion)
  const changedRows = rows.filter((r) => r.changed)

  if (deletes.length > 0 && versionItems.length === 0) {
    return {
      isDelete: true,
      icon: Trash2,
      tone: "text-red-700 bg-red-50 border-red-200",
      accentBorder: "border-l-red-500",
      label: "Delete Version",
      sectionLabel,
      wef,
      hasMasterSync: false,
      headline: deletes[0].summary || "Delete history version",
      changedRows,
    }
  }

  if (versionItems.length > 0) {
    const firstChanged = changedRows[0]
    let headline = ""
    if (changedRows.length === 1 && firstChanged) {
      const oldDisp = isEmpty(firstChanged.oldValue) ? "Empty" : fmtDate(clean(String(firstChanged.oldValue)))
      const newDisp = isEmpty(firstChanged.newValue) ? "Empty" : fmtDate(clean(String(firstChanged.newValue)))
      headline = `${firstChanged.field}: ${oldDisp} → ${newDisp}`
    } else if (changedRows.length > 1) {
      const names = changedRows.slice(0, 3).map((r) => r.field).join(", ")
      headline = `${changedRows.length} fields updated (${names}${changedRows.length > 3 ? `, +${changedRows.length - 3} more` : ""})`
    } else if (rows.length > 0) {
      headline = `Save ${sectionLabel ? `${sectionLabel} ` : ""}history snapshot (${rows.length} fields)`
    } else {
      headline = g.items[0]?.summary || "Add history version"
    }

    return {
      isDelete: false,
      icon: PlusCircle,
      tone: isReplace ? "text-blue-700 bg-blue-50 border-blue-200" : "text-emerald-700 bg-emerald-50 border-emerald-200",
      accentBorder: isReplace ? "border-l-blue-500" : "border-l-emerald-500",
      label: isReplace ? "Edit Version" : "New Version",
      sectionLabel,
      wef,
      hasMasterSync,
      headline,
      changedRows,
    }
  }

  return {
    isDelete: false,
    icon: History,
    tone: "text-slate-700 bg-slate-50 border-slate-200",
    accentBorder: "border-l-slate-400",
    label: "History Change",
    sectionLabel,
    wef,
    hasMasterSync: false,
    headline: g.items[0]?.summary || "History update",
    changedRows,
  }
}

function ApprovalCard({
  g,
  masterLabel,
  busy,
  rejecting,
  reason,
  setReason,
  startReject,
  cancelReject,
  onApprove,
  onReject,
}: {
  g: PendingGroup
  masterLabel: string
  busy: boolean
  rejecting: boolean
  reason: string
  setReason: (v: string) => void
  startReject: () => void
  cancelReject: () => void
  onApprove: () => void
  onReject: () => void
}) {
  const [open, setOpen] = React.useState(true)
  const rows = React.useMemo(() => buildFieldRows(g.items), [g.items])
  const info = React.useMemo(() => describeGroup(g, rows), [g, rows])
  const Icon = info.icon
  const fallbackNotes = rows.length === 0 ? g.items.map((it) => it.summary).filter(Boolean) : []

  const recordHeading =
    g.recordName && g.recordCode
      ? `${g.recordName} (${g.recordCode})`
      : g.recordName || g.recordCode || (g.recordId != null ? `Record #${g.recordId}` : "Record")

  return (
    <div
      className={cn(
        "overflow-hidden rounded-2xl border border-slate-200/90 border-l-4 bg-white shadow-sm transition-shadow hover:shadow-md",
        info.accentBorder
      )}
    >
      {/* Top Card Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 bg-gradient-to-r from-slate-50/70 via-white to-white p-4">
        <div className="min-w-0 flex-1 space-y-2">
          {/* Badges row: Master + Record + Section + Kind + Sync */}
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-slate-800">
              {masterLabel}
            </Badge>

            {info.sectionLabel && (
              <Badge variant="outline" className="gap-1 rounded-md border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                <Layers className="h-3 w-3" />
                {info.sectionLabel}
              </Badge>
            )}

            <span className={cn("inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold", info.tone)}>
              <Icon className="h-3 w-3" /> {info.label}
            </span>

            {info.wef && (
              <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                <CalendarDays className="h-3 w-3 text-amber-600" />
                W.E.F. {fmtDate(info.wef)}
              </span>
            )}

            {info.hasMasterSync && (
              <span
                className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700"
                title="W.E.F. date is active today or earlier — approving will update both the history table and live master record together."
              >
                <RefreshCw className="h-3 w-3" /> Syncs Live Master
              </span>
            )}
          </div>

          {/* Primary Record Name + Headline Diff */}
          <div>
            <div className="flex flex-wrap items-baseline gap-2">
              <h3 className="text-sm font-bold text-slate-900">{recordHeading}</h3>
              {g.recordId != null && (g.recordName || g.recordCode) && (
                <span className="font-mono text-[11px] text-slate-400">#{g.recordId}</span>
              )}
            </div>
            <p className="mt-0.5 text-xs font-medium text-slate-600 break-words">{info.headline}</p>
          </div>

          {/* Submitter meta */}
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1 font-medium text-slate-700">
              <User className="h-3.5 w-3.5 text-slate-400" />
              Requested by <span className="font-semibold text-slate-900">{g.requestedByName}</span>
            </span>
            <span className="text-slate-300">•</span>
            <span>{fmtDateTime(g.requestedAt)}</span>
          </div>
        </div>

        {/* Action Buttons */}
        {!rejecting && (
          <div className="flex shrink-0 items-center gap-2 pt-0.5">
            <Button
              size="sm"
              variant="outline"
              className="h-9 gap-1.5 rounded-xl border-red-200 bg-white px-3 text-xs font-semibold text-red-600 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
              disabled={busy}
              onClick={startReject}
            >
              <XCircle className="h-3.5 w-3.5" /> Reject
            </Button>
            <Button
              size="sm"
              className="h-9 gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700"
              disabled={busy}
              onClick={onApprove}
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              Approve & Apply
            </Button>
          </div>
        )}
      </div>

      {/* Inline Rejection Prompt */}
      {rejecting && (
        <div className="flex flex-wrap items-center gap-2 border-t border-red-100 bg-red-50/60 px-4 py-3">
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason for rejecting (optional)..."
            className="h-8 max-w-md flex-1 rounded-lg border-red-200 bg-white text-xs focus-visible:ring-red-400"
            autoFocus
          />
          <Button size="sm" variant="destructive" className="h-8 rounded-lg text-xs font-semibold" disabled={busy} onClick={onReject}>
            {busy ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
            Confirm Reject
          </Button>
          <Button size="sm" variant="ghost" className="h-8 rounded-lg text-xs" onClick={cancelReject}>
            Cancel
          </Button>
        </div>
      )}

      {/* Expandable / Default-Open Field Details */}
      {(rows.length > 0 || fallbackNotes.length > 0) && (
        <div className="border-t border-slate-100">
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="flex w-full items-center justify-between bg-slate-50/60 px-4 py-2 text-[11px] font-semibold text-slate-600 transition-colors hover:bg-slate-100/70"
          >
            <span className="flex items-center gap-1.5">
              <Sparkles className="h-3 w-3 text-blue-500" />
              {open ? "Hide field comparison" : `View ${rows.length || fallbackNotes.length} detail field${(rows.length || fallbackNotes.length) === 1 ? "" : "s"}`}
            </span>
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform duration-200", open && "rotate-180")} />
          </button>

          {open && (
            <div className="border-t border-slate-100 bg-slate-50/40 p-4">
              {rows.length > 0 ? (
                <ChangesTable rows={rows} isDelete={info.isDelete} />
              ) : (
                <ul className="space-y-1.5 text-xs text-slate-700">
                  {fallbackNotes.map((summary, i) => (
                    <li key={i} className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200/70">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-500" />
                      <span className="break-words font-medium">{summary}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Admin-only: history changes (add / edit / delete of a history version) wait here.
 * Approve = the change is applied atomically (history + synced live master record).
 * Reject = nothing changes and the record is unlocked.
 */
export function HistoryApprovalsDialog({ masterLabels }: { masterLabels?: Record<string, { label: string }> }) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [open, setOpen] = React.useState(false)
  const [rejecting, setRejecting] = React.useState<string | null>(null)
  const [reason, setReason] = React.useState("")
  const [search, setSearch] = React.useState("")
  const [masterFilter, setMasterFilter] = React.useState<string>("all")

  const { data, isLoading } = useQuery({
    queryKey: ["history-change-requests"],
    queryFn: async () => {
      const res = await masterHistoryApi.getPendingRequests()
      return res.success ? ((res.data as PendingGroup[]) || []) : []
    },
    refetchInterval: 60 * 1000,
  })
  const groups: PendingGroup[] = data || []

  const masterCounts = React.useMemo(() => {
    const map = new Map<string, number>()
    for (const g of groups) {
      const k = g.masterType || "other"
      map.set(k, (map.get(k) || 0) + 1)
    }
    return Array.from(map.entries())
  }, [groups])

  const filteredGroups = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return groups.filter((g) => {
      if (masterFilter !== "all" && (g.masterType || "other") !== masterFilter) return false
      if (!q) return true
      const hay = [
        g.recordName,
        g.recordCode,
        g.masterType,
        g.masterType ? masterLabels?.[g.masterType]?.label : "",
        g.requestedByName,
        ...g.items.map((i) => `${i.summary} ${i.detail?.section || ""} ${i.detail?.applicableFrom || ""}`),
        ...g.items.flatMap((i) => (i.detail?.entries || []).map((e) => `${e.fieldName} ${e.oldValue} ${e.newValue}`)),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
      return hay.includes(q)
    })
  }, [groups, masterFilter, search, masterLabels])

  const review = useMutation({
    mutationFn: (vars: { groupKey: string; action: "approve" | "reject"; reason?: string }) =>
      masterHistoryApi.reviewRequest(vars.groupKey, vars.action, vars.reason),
    onSuccess: (res: any) => {
      toast({ title: res?.message || "Done" })
      setRejecting(null)
      setReason("")
      queryClient.invalidateQueries({ queryKey: ["history-change-requests"] })
      queryClient.invalidateQueries()
    },
    onError: (err: any) => {
      toast({ title: "Could not review", description: err?.message || "Failed", variant: "destructive" })
    },
  })

  const busyKey = review.isPending ? review.variables?.groupKey : null

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="h-12 gap-2 rounded-xl border-slate-200 bg-white px-4 shadow-sm hover:border-blue-300 hover:bg-blue-50/40">
          <History className="h-4 w-4 text-blue-600" />
          <span className="font-semibold text-slate-700">History Approvals</span>
          {groups.length > 0 && (
            <Badge className="h-5 min-w-5 rounded-full bg-amber-500 px-1.5 text-[10px] font-bold text-white hover:bg-amber-500">
              {groups.length}
            </Badge>
          )}
        </Button>
      </DialogTrigger>

      <DialogContent className="flex max-h-[90vh] w-[96vw] flex-col overflow-hidden p-0 sm:max-w-5xl">
        {/* Elevated Gradient Header */}
        <DialogHeader className="border-b border-slate-200 bg-gradient-to-r from-slate-50 via-blue-50/40 to-amber-50/30 px-6 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
                <History className="h-5 w-5" />
              </div>
              <div>
                <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900">
                  History Change Approvals
                  {groups.length > 0 && (
                    <Badge className="rounded-full bg-amber-500 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-amber-500">
                      {groups.length} pending
                    </Badge>
                  )}
                </DialogTitle>
                <DialogDescription className="mt-0.5 text-xs text-slate-600">
                  Review proposed Before → After changes to effective-dated history tables. Approving updates history and active master fields together.
                </DialogDescription>
              </div>
            </div>
          </div>

          {/* Search & Master Filter Pills */}
          {groups.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 pt-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setMasterFilter("all")}
                  className={cn(
                    "rounded-lg px-2.5 py-1 text-xs font-semibold transition-all",
                    masterFilter === "all"
                      ? "bg-slate-900 text-white shadow-2xs"
                      : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
                  )}
                >
                  All ({groups.length})
                </button>
                {masterCounts.map(([mKey, count]) => (
                  <button
                    key={mKey}
                    type="button"
                    onClick={() => setMasterFilter(mKey)}
                    className={cn(
                      "rounded-lg px-2.5 py-1 text-xs font-semibold transition-all",
                      masterFilter === mKey
                        ? "bg-blue-600 text-white shadow-2xs"
                        : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
                    )}
                  >
                    {masterLabels?.[mKey]?.label || mKey} ({count})
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search record, user, field..."
                  className="h-8 rounded-lg border-slate-200 bg-white pl-8 text-xs"
                />
              </div>
            </div>
          )}
        </DialogHeader>

        {/* Scrollable Cards Body */}
        <div className="flex-1 overflow-y-auto bg-slate-50/40 p-6">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center gap-2 py-14">
              <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
              <p className="text-xs font-medium text-slate-500">Loading pending history approvals...</p>
            </div>
          ) : groups.length === 0 ? (
            <div className="flex flex-col items-center gap-2.5 py-14 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <p className="text-sm font-bold text-slate-800">All caught up!</p>
              <p className="max-w-sm text-xs text-slate-500">
                No history table modifications are waiting for approval right now.
              </p>
            </div>
          ) : filteredGroups.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-12 text-center text-xs text-slate-500">
              No pending history requests match your filter.
            </div>
          ) : (
            <div className="space-y-4">
              {filteredGroups.map((g) => (
                <ApprovalCard
                  key={g.groupKey}
                  g={g}
                  masterLabel={(g.masterType && masterLabels?.[g.masterType]?.label) || g.masterType || "Master"}
                  busy={busyKey === g.groupKey}
                  rejecting={rejecting === g.groupKey}
                  reason={reason}
                  setReason={setReason}
                  startReject={() => {
                    setRejecting(g.groupKey)
                    setReason("")
                  }}
                  cancelReject={() => setRejecting(null)}
                  onApprove={() => review.mutate({ groupKey: g.groupKey, action: "approve" })}
                  onReject={() => review.mutate({ groupKey: g.groupKey, action: "reject", reason })}
                />
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
