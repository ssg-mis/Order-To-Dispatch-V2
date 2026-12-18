"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Building2, CalendarDays, Download, History, Loader2, Save, Search, Tag, Upload } from "lucide-react"
import * as XLSX from "xlsx"
import { depotPriceApi } from "@/lib/api-service"
import { useAuth } from "@/hooks/use-auth"
import { useToast } from "@/hooks/use-toast"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PageHeader } from "@/components/page-header"

type Cell = { for_price: string; ex_price: string }
type PriceField = keyof Cell

const keyOf = (skuId: number, depotId: number) => `${skuId}:${depotId}`
const fieldKeyOf = (skuId: number, depotId: number, field: PriceField) => `${skuId}:${depotId}:${field}`
const today = () => new Date().toISOString().split("T")[0]
const fmt = (v: any) => (v === null || v === undefined ? "" : String(Number(v)))
const fmtDisplayDate = (iso: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso
  const [y, m, d] = iso.split("-")
  return `${d}/${m}/${y}`
}

export default function PriceLevelPage() {
  const { toast } = useToast()
  const { isReadOnly } = useAuth()
  const queryClient = useQueryClient()

  const [date, setDate] = useState(today)
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState<"All" | "Active" | "Inactive">("Active")
  const [depotFilter, setDepotFilter] = useState<string>("all")
  const [cells, setCells] = useState<Record<string, Cell>>({})
  const [initialCells, setInitialCells] = useState<Record<string, Cell>>({})
  const [dirtyRows, setDirtyRows] = useState<Set<string>>(new Set())
  const [dirtyFields, setDirtyFields] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  // Horizontal scrollbar pinned to the bottom of the viewport, kept in sync with the grid.
  const gridRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const syncing = useRef(false)
  const [gridScrollWidth, setGridScrollWidth] = useState(0)

  const { data, isLoading, isFetching, isError, error } = useQuery({
    queryKey: ["depot-price-grid", date],
    queryFn: async () => {
      const res = await depotPriceApi.getGrid(date)
      if (!res.success) throw new Error(res.message || "Failed to load prices")
      return res.data as {
        depots: { id: number; depot_name: string }[]
        skus: { id: number; sku_code: string; sku_name: string; status: string; main_uom: string }[]
        prices: { sku_id: number; depot_id: number; for_price: any; ex_price: any }[]
        dates: string[]
      }
    },
    enabled: !!date,
  })

  useEffect(() => {
    if (!data) return
    const next: Record<string, Cell> = {}
    for (const p of data.prices) {
      next[keyOf(p.sku_id, p.depot_id)] = { for_price: fmt(p.for_price), ex_price: fmt(p.ex_price) }
    }
    setCells(next)
    setInitialCells(next)
    setDirtyRows(new Set())
    setDirtyFields(new Set())
  }, [data])

  // Banari always first, remaining depots alphabetical
  const allDepots = useMemo(() => {
    const isBanari = (n: string) => n.trim().toLowerCase() === "banari"
    return [...(data?.depots ?? [])].sort((a, b) =>
      isBanari(a.depot_name) ? -1 : isBanari(b.depot_name) ? 1 : a.depot_name.localeCompare(b.depot_name)
    )
  }, [data])

  const depots = useMemo(() => {
    if (depotFilter === "all") return allDepots
    return allDepots.filter((d) => String(d.id) === depotFilter)
  }, [allDepots, depotFilter])

  const skus = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (data?.skus ?? []).filter(
      (s) =>
        (statusFilter === "All" || s.status === statusFilter) &&
        (!q || s.sku_name.toLowerCase().includes(q) || s.sku_code.toLowerCase().includes(q))
    )
  }, [data, search, statusFilter])

  const setCell = (skuId: number, depotId: number, field: PriceField, value: string) => {
    const k = keyOf(skuId, depotId)
    const fk = fieldKeyOf(skuId, depotId, field)
    const orig = initialCells[k] ?? { for_price: "", ex_price: "" }
    const otherField: PriceField = field === "for_price" ? "ex_price" : "for_price"
    const cur = cells[k] ?? { for_price: "", ex_price: "" }
    const updated: Cell = { ...cur, [field]: value }

    setCells((prev) => ({ ...prev, [k]: updated }))
    setDirtyFields((prevFields) => {
      const nf = new Set(prevFields)
      if (updated[field] !== orig[field]) nf.add(fk)
      else nf.delete(fk)
      return nf
    })
    setDirtyRows((prevRows) => {
      const nr = new Set(prevRows)
      if (updated[field] !== orig[field] || updated[otherField] !== orig[otherField]) nr.add(k)
      else nr.delete(k)
      return nr
    })
  }

  const csvEscape = (v: any) => `"${String(v ?? "").replace(/"/g, '""')}"`

  // Export what is currently shown (date + filters) in the same layout as the grid.
  const handleExport = () => {
    const header = ["SKU Code", "SKU Name", "Status", "Main UOM", ...depots.flatMap((d) => [`${d.depot_name} FOR`, `${d.depot_name} Ex`])]
    const lines = [header.map(csvEscape).join(",")]
    for (const sku of skus) {
      const row = [sku.sku_code, sku.sku_name, sku.status, sku.main_uom ?? ""]
      for (const d of depots) {
        const c = cells[keyOf(sku.id, d.id)]
        row.push(c?.for_price ?? "", c?.ex_price ?? "")
      }
      lines.push(row.map(csvEscape).join(","))
    }
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" })
    const a = document.createElement("a")
    a.href = URL.createObjectURL(blob)
    a.download = `price_level_${date}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  // Import fills the grid (marks cells as changed) - nothing is saved until Save is clicked.
  const handleImportFile = async (file: File) => {
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" })
      const rows = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[wb.SheetNames[0]], { defval: "", raw: false })
      if (rows.length === 0) throw new Error("The file has no data rows.")
      const norm = (v: any) => String(v ?? "").trim().toLowerCase()
      const skuByCode = new Map((data?.skus ?? []).map((x) => [norm(x.sku_code), x]))
      const cols: { header: string; depotId: number; field: PriceField }[] = []
      const headers = Object.keys(rows[0])
      for (const d of allDepots) {
        for (const [suffix, field] of [["for", "for_price"], ["ex", "ex_price"]] as const) {
          const h = headers.find((x) => norm(x) === `${norm(d.depot_name)} ${suffix}`)
          if (h) cols.push({ header: h, depotId: d.id, field })
        }
      }
      const codeHeader = headers.find((h) => ["sku code", "sku id", "id"].includes(norm(h)))
      if (!codeHeader) throw new Error('Missing "SKU Code" column.')
      if (cols.length === 0) throw new Error('No price columns found. Use headers like "Banari FOR" / "Banari Ex".')

      const nextCells = { ...cells }
      const nextDirtyRows = new Set(dirtyRows)
      const nextDirtyFields = new Set(dirtyFields)
      let changed = 0, unknownSkus = 0, badValues = 0
      for (const r of rows) {
        const sku = skuByCode.get(norm(r[codeHeader]))
        if (!sku) { unknownSkus++; continue }
        for (const col of cols) {
          const raw = String(r[col.header] ?? "").replace(/[₹,\s]/g, "")
          if (raw === "") continue
          if (isNaN(Number(raw)) || Number(raw) < 0) { badValues++; continue }
          const k = keyOf(sku.id, col.depotId)
          const cur = nextCells[k] ?? { for_price: "", ex_price: "" }
          if (cur[col.field] === raw) continue
          nextCells[k] = { ...cur, [col.field]: raw }
          nextDirtyRows.add(k)
          nextDirtyFields.add(fieldKeyOf(sku.id, col.depotId, col.field))
          changed++
        }
      }
      setCells(nextCells)
      setDirtyRows(nextDirtyRows)
      setDirtyFields(nextDirtyFields)
      toast({
        title: `Imported ${changed} price(s) into the grid`,
        description: `${unknownSkus ? `${unknownSkus} unknown SKU row(s) skipped. ` : ""}${badValues ? `${badValues} invalid value(s) skipped. ` : ""}Review and click Save to apply.`,
      })
    } catch (e: any) {
      toast({ title: "Import failed", description: e?.message || "Could not read the file", variant: "destructive" })
    } finally {
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  const handleSave = async () => {
    if (dirtyRows.size === 0) return
    setSaving(true)
    try {
      const rows = Array.from(dirtyRows).map((k) => {
        const [sku_id, depot_id] = k.split(":").map(Number)
        const c = cells[k] || { for_price: "", ex_price: "" }
        return { sku_id, depot_id, for_price: c.for_price === "" ? null : c.for_price, ex_price: c.ex_price === "" ? null : c.ex_price }
      })
      const res = await depotPriceApi.saveGrid({ date, rows })
      if (!res.success) throw new Error(res.message || "Save failed")
      toast({ title: "Prices saved", description: `${rows.length} price row(s) saved for ${fmtDisplayDate(date)}.` })
      setInitialCells(cells)
      setDirtyRows(new Set())
      setDirtyFields(new Set())
      queryClient.invalidateQueries({ queryKey: ["depot-price-grid"] })
    } catch (e: any) {
      toast({ title: "Save failed", description: e?.message || "Could not save prices", variant: "destructive" })
    } finally {
      setSaving(false)
    }
  }

  // Keyboard navigation across rows for faster Excel-style entry
  const handleCellKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, rowIdx: number, depotId: number, field: PriceField) => {
    if (e.key !== "Enter" && e.key !== "ArrowDown" && e.key !== "ArrowUp") return
    e.preventDefault()
    const nextIdx = e.key === "ArrowUp" ? rowIdx - 1 : rowIdx + 1
    if (nextIdx < 0 || nextIdx >= skus.length) return
    const nextSkuId = skus[nextIdx]?.id
    const target = document.querySelector<HTMLInputElement>(`input[data-cell="${nextSkuId}:${depotId}:${field}"]`)
    target?.focus()
    target?.select()
  }

  useEffect(() => {
    const el = gridRef.current
    if (!el) return
    const measure = () => setGridScrollWidth(el.scrollWidth > el.clientWidth + 1 ? el.scrollWidth : 0)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    if (el.firstElementChild) ro.observe(el.firstElementChild)
    return () => ro.disconnect()
  }, [isLoading, isError, depots.length, skus.length])

  const syncScroll = (from: HTMLDivElement | null, to: HTMLDivElement | null) => {
    if (!from || !to || syncing.current) return
    syncing.current = true
    to.scrollLeft = from.scrollLeft
    requestAnimationFrame(() => { syncing.current = false })
  }

  const filledCount = useMemo(
    () => Object.values(cells).filter((c) => c.for_price !== "" || c.ex_price !== "").length,
    [cells]
  )

  const inputBaseCls =
    "h-9 w-full rounded-none border-0 bg-transparent px-2.5 text-[12.5px] font-medium tabular-nums shadow-none outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 disabled:opacity-100 disabled:cursor-default"


  return (
    <div className="p-4 md:p-6 w-full min-h-screen space-y-4 animate-in fade-in duration-500">
      <PageHeader title="Price Level" description="Depot-wise Finished Goods prices (FOR / Ex) by effective date" />

      {/* Toolbar card */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
        <div className="flex flex-wrap items-end gap-x-3 gap-y-2.5">
          <div className="space-y-1">
            <label className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <CalendarDays className="h-3 w-3" /> Effective Date
            </label>
            <div className="flex items-center gap-1.5">
              <Input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="h-9 w-40 rounded-lg text-xs font-semibold" />
              {data && data.dates.length > 0 && (
                <Select value="" onValueChange={(v) => v && setDate(v)}>
                  <SelectTrigger className="h-9 w-[150px] gap-1.5 rounded-lg border-slate-200 bg-white text-xs font-medium text-slate-700">
                    <History className="h-3.5 w-3.5 text-slate-400" />
                    <SelectValue placeholder="Saved dates" />
                  </SelectTrigger>
                  <SelectContent>
                    {data.dates.map((d) => <SelectItem key={d} value={d} textValue={fmtDisplayDate(d)}>{fmtDisplayDate(d)}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            </div>
          </div>

          <div className="space-y-1">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Find SKU</label>
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or code…" className="h-9 w-52 rounded-lg pl-8 text-xs" />
            </div>
          </div>

          <div className="space-y-1">
            <label className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <Building2 className="h-3 w-3" /> Depot
            </label>
            <Select value={depotFilter} onValueChange={(v) => setDepotFilter(v || "all")} clearable={false}>
              <SelectTrigger className="h-9 w-[170px] rounded-lg border-slate-200 bg-white text-xs font-medium text-slate-700">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Depots ({allDepots.length})</SelectItem>
                {allDepots.map((d) => <SelectItem key={d.id} value={String(d.id)}>{d.depot_name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Status</label>
            <Select value={statusFilter} onValueChange={(v) => setStatusFilter((v || "Active") as any)} clearable={false}>
              <SelectTrigger className="h-9 w-[120px] rounded-lg border-slate-200 bg-white text-xs font-medium text-slate-700">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="All">All</SelectItem>
                <SelectItem value="Active">Active</SelectItem>
                <SelectItem value="Inactive">Inactive</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleExport} disabled={!data} className="h-9 gap-1.5 rounded-lg border-emerald-200 bg-emerald-50/70 text-xs text-emerald-700 hover:bg-emerald-100 hover:text-emerald-800">
              <Download className="h-3.5 w-3.5" />Export CSV
            </Button>
            {!isReadOnly && (
              <>
                <input ref={fileRef} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={(e) => e.target.files?.[0] && handleImportFile(e.target.files[0])} />
                <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={!data} className="h-9 gap-1.5 rounded-lg border-blue-200 bg-blue-50/70 text-xs text-blue-700 hover:bg-blue-100 hover:text-blue-800">
                  <Upload className="h-3.5 w-3.5" />Import CSV
                </Button>
                <Button size="sm" onClick={handleSave} disabled={saving || dirtyRows.size === 0} className="h-9 gap-1.5 rounded-lg px-4 text-xs font-semibold shadow-xs">
                  {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  Save{dirtyFields.size > 0 ? ` (${dirtyFields.size})` : ""}
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Summary chips */}
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5 text-[11px]">
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-700"><Tag className="h-3 w-3" />{skus.length} SKUs</span>
          <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 font-semibold text-indigo-700">{depots.length} {depots.length === 1 ? "depot" : "depots"}</span>
          <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-700">{filledCount} priced cells</span>
          {dirtyFields.size > 0 && (
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-800">
              {dirtyFields.size} unsaved edit{dirtyFields.size === 1 ? "" : "s"}
            </span>
          )}
          {isFetching && !isLoading && <span className="flex items-center gap-1 text-slate-400"><Loader2 className="h-3 w-3 animate-spin" />Refreshing…</span>}
        </div>
      </div>

      {/* Grid card */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div
          ref={gridRef}
          onScroll={() => syncScroll(gridRef.current, barRef.current)}
          className="price-grid-nobar overflow-x-auto overflow-y-hidden"
          onWheelCapture={(e) => {
            // A focused number input swallows the wheel (changes its value) instead of scrolling the grid.
            const a = document.activeElement
            if (a instanceof HTMLInputElement && a.type === "number") a.blur()
          }}
        >
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 p-20 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" />Loading prices…
            </div>
          ) : isError ? (
            <div className="flex flex-col items-center justify-center gap-1.5 p-16 text-center">
              <p className="text-sm font-semibold text-red-600">Failed to load depot prices</p>
              <p className="max-w-md text-xs text-slate-500">{(error as Error)?.message || "Unable to reach the server."}</p>
            </div>
          ) : (
            <table className="w-max table-fixed border-separate border-spacing-0 text-xs">
              <colgroup>
                <col className="w-[92px]" />
                <col className="w-[240px]" />
                <col className="w-[82px]" />
                <col className="w-[68px]" />
                {depots.map((d) => (
                  <FragmentCols key={d.id} />
                ))}
              </colgroup>
              <thead className="sticky top-0 z-20 bg-slate-50">
                <tr>
                  <th
                    rowSpan={2}
                    className="sticky left-0 z-30 border-b border-r border-slate-200 bg-slate-100 px-3 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-slate-600"
                  >
                    SKU Code
                  </th>
                  <th
                    rowSpan={2}
                    className="sticky left-[92px] z-30 border-b border-r border-slate-200 bg-slate-100 px-3 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-slate-600 shadow-[3px_0_6px_-3px_rgba(15,23,42,0.12)]"
                  >
                    SKU Name
                  </th>
                  <th
                    rowSpan={2}
                    className="border-b border-r border-slate-200 bg-slate-100 px-2 py-2 text-center text-[10px] font-bold uppercase tracking-wider text-slate-600"
                  >
                    Status
                  </th>
                  <th
                    rowSpan={2}
                    className="border-b border-r border-slate-300 bg-slate-100 px-2 py-2 text-center text-[10px] font-bold uppercase tracking-wider text-slate-600"
                  >
                    UOM
                  </th>
                  {depots.map((d, dIdx) => (
                    <th
                      key={d.id}
                      colSpan={2}
                      className={`border-b border-r border-slate-200 border-t-2 px-2 py-2 text-center text-xs font-bold tracking-tight ${dIdx % 2 === 0
                        ? "border-t-blue-500 bg-blue-50/70 text-blue-900"
                        : "border-t-indigo-400 bg-slate-100/90 text-slate-800"
                        }`}
                    >
                      <span className="block truncate" title={d.depot_name}>{d.depot_name}</span>
                    </th>
                  ))}
                </tr>
                <tr>
                  {depots.map((d, dIdx) => (
                    <FragmentHeads key={d.id} even={dIdx % 2 === 0} />
                  ))}
                </tr>
              </thead>
              <tbody>
                {skus.map((s, rowIdx) => {
                  const zebra = rowIdx % 2 === 1 ? "bg-slate-50" : "bg-white"
                  return (
                    <tr key={s.id} className="group">
                      <td
                        className={`sticky left-0 z-10 border-b border-r border-slate-100 px-3 py-1.5 font-mono text-[11px] font-semibold text-slate-500 group-hover:bg-blue-50 ${zebra}`}
                      >
                        {s.sku_code}
                      </td>
                      <td
                        title={s.sku_name}
                        className={`sticky left-[92px] z-10 truncate border-b border-r border-slate-100 px-3 py-1.5 font-medium text-slate-800 shadow-[3px_0_6px_-3px_rgba(15,23,42,0.1)] group-hover:bg-blue-50 ${zebra}`}
                      >
                        {s.sku_name}
                      </td>
                      <td className={`border-b border-r border-slate-100 px-2 py-1.5 text-center group-hover:bg-blue-50/60 ${zebra}`}>
                        <span
                          className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold leading-none ${s.status === "Active" ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80" : "bg-slate-100 text-slate-500"
                            }`}
                        >
                          {s.status}
                        </span>
                      </td>
                      <td className={`border-b border-r border-slate-200 px-2 py-1.5 text-center text-[11px] font-semibold capitalize text-slate-600 group-hover:bg-blue-50/60 ${zebra}`}>
                        {s.main_uom || "—"}
                      </td>
                      {depots.map((d) => {
                        const k = keyOf(s.id, d.id)
                        const c = cells[k]
                        const forVal = c?.for_price ?? ""
                        const exVal = c?.ex_price ?? ""
                        const forDirty = dirtyFields.has(fieldKeyOf(s.id, d.id, "for_price"))
                        const exDirty = dirtyFields.has(fieldKeyOf(s.id, d.id, "ex_price"))

                        return (
                          <FragmentCells key={d.id}>
                            <td
                              className={`relative border-b border-r border-slate-100 p-0 ${forDirty ? "bg-amber-50/90 ring-1 ring-inset ring-amber-300" : `${zebra} group-hover:bg-blue-50/50`
                                }`}
                            >
                              <div className="flex items-center">
                                {forVal !== "" && (
                                  <span className="pointer-events-none pl-2 text-[10px] text-slate-400">₹</span>
                                )}
                                <Input
                                  type="number"
                                  min={0}
                                  step="any"
                                  disabled={isReadOnly}
                                  data-cell={fieldKeyOf(s.id, d.id, "for_price")}
                                  placeholder="—"
                                  className={`${inputBaseCls} ${forVal !== "" ? "text-right text-slate-900" : "text-center text-slate-300 placeholder:text-slate-300"
                                    }`}
                                  value={forVal}
                                  onChange={(e) => setCell(s.id, d.id, "for_price", e.target.value)}
                                  onKeyDown={(e) => handleCellKeyDown(e, rowIdx, d.id, "for_price")}
                                />
                              </div>
                            </td>
                            <td
                              className={`relative border-b border-r border-slate-200 p-0 ${exDirty ? "bg-amber-50/90 ring-1 ring-inset ring-amber-300" : `${zebra} group-hover:bg-blue-50/50`
                                }`}
                            >
                              <div className="flex items-center">
                                {exVal !== "" && (
                                  <span className="pointer-events-none pl-2 text-[10px] text-slate-400">₹</span>
                                )}
                                <Input
                                  type="number"
                                  min={0}
                                  step="any"
                                  disabled={isReadOnly}
                                  data-cell={fieldKeyOf(s.id, d.id, "ex_price")}
                                  placeholder="—"
                                  className={`${inputBaseCls} ${exVal !== "" ? "text-right text-slate-900" : "text-center text-slate-300 placeholder:text-slate-300"
                                    }`}
                                  value={exVal}
                                  onChange={(e) => setCell(s.id, d.id, "ex_price", e.target.value)}
                                  onKeyDown={(e) => handleCellKeyDown(e, rowIdx, d.id, "ex_price")}
                                />
                              </div>
                            </td>
                          </FragmentCells>
                        )
                      })}
                    </tr>
                  )
                })}
                {skus.length === 0 && (
                  <tr>
                    <td colSpan={4 + depots.length * 2} className="p-12 text-center text-xs text-slate-400">
                      No SKUs match your filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Pinned horizontal scrollbar (always visible at the bottom of the screen) */}
      {gridScrollWidth > 0 && (
        <div
          ref={barRef}
          onScroll={() => syncScroll(barRef.current, gridRef.current)}
          className="price-grid-scroll sticky bottom-0 z-40 overflow-x-scroll overflow-y-hidden rounded-lg border border-slate-200 bg-white shadow-md"
        >
          <div style={{ width: gridScrollWidth, height: 1 }} />
        </div>
      )}
    </div>
  )
}

function FragmentCols() {
  return (
    <>
      <col className="w-[96px]" />
      <col className="w-[96px]" />
    </>
  )
}

function FragmentHeads({ even }: { even: boolean }) {
  const bg = even ? "bg-blue-50/35" : "bg-slate-50"
  return (
    <>
      <th className={`border-b border-r border-slate-200 ${bg} px-2 py-1 text-center text-[10px] font-bold uppercase tracking-wider text-slate-500`}>
        FOR
      </th>
      <th className={`border-b border-r border-slate-200 ${bg} px-2 py-1 text-center text-[10px] font-bold uppercase tracking-wider text-slate-500`}>
        Ex
      </th>
    </>
  )
}

function FragmentCells({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
