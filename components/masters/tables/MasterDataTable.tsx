"use client"

import React, { useEffect, useMemo, useState } from "react"
import { ArrowDown, ArrowUp, ArrowUpDown, GripVertical } from "lucide-react"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { cn } from "@/lib/utils"

interface MasterDataTableProps {
  tableKey: string
  className?: string
  children: React.ReactNode
  /** When true, wraps the rendered table with Shadcn's <Table> container instead of raw <table>. */
  useUiTable?: boolean
}

const STORAGE_KEY = "master_column_orders"

function isType(el: React.ReactElement, target: any): boolean {
  if (el.type === target) return true
  if (typeof el.type === "string" && typeof target === "string" && el.type === target) return true
  return false
}

function flattenElements(node: React.ReactNode): React.ReactElement<any>[] {
  const out: React.ReactElement<any>[] = []
  React.Children.forEach(node, (child) => {
    if (child === null || child === undefined || typeof child === "boolean") return
    if (Array.isArray(child)) {
      out.push(...flattenElements(child))
      return
    }
    if (React.isValidElement(child)) {
      if (child.type === React.Fragment) {
        out.push(...flattenElements((child.props as any)?.children))
      } else {
        out.push(child)
      }
    }
  })
  return out
}

function isSortIconElement(el: React.ReactElement): boolean {
  const props = el.props as any
  return Boolean(props && typeof props.col === "string" && props.sort && typeof props.sort === "object")
}

function findSortInfo(node: React.ReactNode): { col: string; sort: { col: string; dir: "asc" | "desc" } } | null {
  let found: { col: string; sort: { col: string; dir: "asc" | "desc" } } | null = null
  const walk = (n: React.ReactNode) => {
    if (found || !n) return
    if (Array.isArray(n)) {
      for (const item of n) walk(item)
      return
    }
    if (React.isValidElement(n)) {
      if (isSortIconElement(n)) {
        const p = n.props as any
        found = { col: p.col, sort: p.sort }
        return
      }
      walk((n.props as any)?.children)
    }
  }
  walk(node)
  return found
}

function stripSortIconNodes(node: React.ReactNode): React.ReactNode {
  return React.Children.map(node, (child) => {
    if (child === null || child === undefined || typeof child === "boolean") return child
    if (React.isValidElement(child)) {
      if (isSortIconElement(child)) return null
      if (child.type === React.Fragment) {
        return <>{stripSortIconNodes((child.props as any)?.children)}</>
      }
    }
    return child
  })
}

function extractNodeText(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return ""
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(extractNodeText).join(" ").replace(/\s+/g, " ").trim()
  if (React.isValidElement(node)) {
    if (isSortIconElement(node)) return ""
    return extractNodeText((node.props as any)?.children)
  }
  return ""
}

function hasSkeletonPulse(node: React.ReactNode): boolean {
  let hit = false
  const walk = (n: React.ReactNode) => {
    if (hit || !n) return
    if (Array.isArray(n)) {
      for (const i of n) walk(i)
      return
    }
    if (React.isValidElement(n)) {
      const cls = String((n.props as any)?.className || "")
      if (cls.includes("animate-pulse")) {
        hit = true
        return
      }
      walk((n.props as any)?.children)
    }
  }
  walk(node)
  return hit
}

function parseSortableValue(raw: string): number | string {
  const t = raw.trim()
  if (!t || t === "—") return ""
  // Currency / plain numeric
  const numCandidate = t.replace(/[₹,\s]/g, "").replace(/(days|%|yrs?)$/i, "")
  if (/^-?\d+(\.\d+)?$/.test(numCandidate)) {
    const n = Number(numCandidate)
    if (Number.isFinite(n)) return n
  }
  // dd/mm/yyyy
  const dmy = t.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  if (dmy) {
    return new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1])).getTime()
  }
  // dd MMM yyyy (e.g. 14 Dec 2026)
  const dMonY = Date.parse(t)
  if (!Number.isNaN(dMonY) && /\d{4}/.test(t) && /[a-zA-Z]{3}/.test(t)) {
    return dMonY
  }
  return t
}

function smartCompare(rawA: string, rawB: string, dir: "asc" | "desc"): number {
  const mul = dir === "asc" ? 1 : -1
  const va = parseSortableValue(rawA)
  const vb = parseSortableValue(rawB)
  if (va === "" && vb === "") return 0
  if (va === "") return 1
  if (vb === "") return -1
  if (typeof va === "number" && typeof vb === "number") return (va - vb) * mul
  return String(va).localeCompare(String(vb), undefined, { numeric: true, sensitivity: "base" }) * mul
}

function cleanLeftPadding(className?: string): string {
  if (!className) return ""
  return className.replace(/\b!?pl-(?:5|6)\b/g, "").replace(/\s+/g, " ").trim()
}

export function MasterDataTable({
  tableKey,
  className,
  children,
  useUiTable = false,
}: MasterDataTableProps) {
  const [savedOrder, setSavedOrder] = useState<string[]>([])
  const [dragColKey, setDragColKey] = useState<string | null>(null)
  const [dragOverColKey, setDragOverColKey] = useState<string | null>(null)
  const [localSort, setLocalSort] = useState<{ colKey: string; dir: "asc" | "desc" } | null>(null)
  const [fallbackParentSort, setFallbackParentSort] = useState<{ colKey: string; dir: "asc" | "desc" } | null>(null)

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (!raw) {
        setSavedOrder([])
        return
      }
      const parsed = JSON.parse(raw)
      setSavedOrder(Array.isArray(parsed?.[tableKey]) ? parsed[tableKey] : [])
    } catch {
      setSavedOrder([])
    }
  }, [tableKey])

  const topElements = flattenElements(children)
  const headerEl = topElements.find((el) => isType(el, TableHeader) || el.type === "thead")
  const bodyEl = topElements.find((el) => isType(el, TableBody) || el.type === "tbody")
  const otherTopEls = topElements.filter((el) => el !== headerEl && el !== bodyEl)

  const headerRows = headerEl ? flattenElements((headerEl.props as any)?.children) : []
  const primaryHeaderRow = headerRows.find((r) => isType(r, TableRow) || r.type === "tr")
  const headEls = primaryHeaderRow ? flattenElements((primaryHeaderRow.props as any)?.children) : []

  const lastHeadIsActions =
    headEls.length > 0 && extractNodeText(headEls[headEls.length - 1]).toLowerCase() === "actions"
  const movableCount = lastHeadIsActions ? headEls.length - 1 : headEls.length

  const colMetas = useMemo(() => {
    const used = new Set<string>()
    return headEls.slice(0, movableCount).map((head, idx) => {
      const p = head.props as any
      const sortInfo = findSortInfo(p?.children)
      const labelText = extractNodeText(p?.children)
      let base =
        sortInfo?.col ||
        (p?.["data-sort-col"] ? String(p["data-sort-col"]) : "") ||
        (head.key ? String(head.key) : "") ||
        labelText.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") ||
        `col_${idx}`
      if (used.has(base)) base = `${base}_${idx}`
      used.add(base)
      return { idx, colKey: base, head, sortInfo }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tableKey, headEls.length, movableCount, headEls.map((h) => extractNodeText((h.props as any)?.children)).join("|")])

  const orderedMovableIndices = useMemo(() => {
    if (colMetas.length === 0) return []
    const byKey = new Map(colMetas.map((m) => [m.colKey, m.idx]))
    const ordered: number[] = []
    const added = new Set<number>()
    for (const k of savedOrder) {
      const idx = byKey.get(k)
      if (idx !== undefined && !added.has(idx)) {
        ordered.push(idx)
        added.add(idx)
      }
    }
    for (const m of colMetas) {
      if (!added.has(m.idx)) {
        ordered.push(m.idx)
        added.add(m.idx)
      }
    }
    return ordered
  }, [colMetas, savedOrder])

  const orderedFullIndices = useMemo(
    () => (lastHeadIsActions ? [...orderedMovableIndices, headEls.length - 1] : orderedMovableIndices),
    [orderedMovableIndices, lastHeadIsActions, headEls.length]
  )

  const moveColumn = (fromKey: string, toKey: string) => {
    if (fromKey === toKey) return
    const currentKeys = orderedMovableIndices.map((idx) => colMetas[idx].colKey)
    const fromPos = currentKeys.indexOf(fromKey)
    const toPos = currentKeys.indexOf(toKey)
    if (fromPos < 0 || toPos < 0) return
    currentKeys.splice(fromPos, 1)
    currentKeys.splice(toPos, 0, fromKey)
    setSavedOrder(currentKeys)
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      const parsed = raw ? JSON.parse(raw) : {}
      parsed[tableKey] = currentKeys
      localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed))
    } catch {}
  }

  // Render enhanced header
  const enhancedHeaderEl =
    headerEl && primaryHeaderRow && headEls.length > 1
      ? React.cloneElement(
          headerEl,
          undefined,
          React.cloneElement(
            primaryHeaderRow,
            undefined,
            orderedFullIndices.map((origIdx) => {
              const headEl = headEls[origIdx]
              const p = headEl.props as any
              if (lastHeadIsActions && origIdx === headEls.length - 1) {
                return React.cloneElement(headEl, { key: headEl.key ?? `actions-${origIdx}` })
              }

              const meta = colMetas[origIdx]
              const colKey = meta.colKey
              const parentOnClick = p?.onClick
              const liveSortInfo = findSortInfo(p?.children)
              const dataSortDir = p?.["data-sort-dir"] as "asc" | "desc" | "" | undefined
              const cleanChildren = stripSortIconNodes(p?.children)

              // Determine active direction icon (match Pre-Approval StageSortIcon)
              let activeDir: "asc" | "desc" | null = null
              if (localSort) {
                activeDir = localSort.colKey === colKey ? localSort.dir : null
              } else if (liveSortInfo) {
                activeDir = liveSortInfo.sort?.col === liveSortInfo.col ? liveSortInfo.sort.dir : null
              } else if (dataSortDir === "asc" || dataSortDir === "desc") {
                activeDir = dataSortDir
              } else if (fallbackParentSort?.colKey === colKey) {
                activeDir = fallbackParentSort.dir
              }

              const isRight = /\btext-right\b/.test(String(p?.className || ""))
              const cleanedCls = cleanLeftPadding(p?.className)

              const handleSortClick = (e: React.MouseEvent) => {
                e.stopPropagation()
                if (parentOnClick) {
                  setLocalSort(null)
                  if (!liveSortInfo && dataSortDir === undefined) {
                    setFallbackParentSort((prev) =>
                      prev?.colKey === colKey
                        ? { colKey, dir: prev.dir === "asc" ? "desc" : "asc" }
                        : { colKey, dir: "asc" }
                    )
                  }
                  parentOnClick(e)
                } else {
                  setFallbackParentSort(null)
                  setLocalSort((prev) => {
                    if (!prev || prev.colKey !== colKey) return { colKey, dir: "asc" }
                    if (prev.dir === "asc") return { colKey, dir: "desc" }
                    return null
                  })
                }
              }

              return React.cloneElement(
                headEl as React.ReactElement<any>,
                {
                  key: headEl.key ?? colKey,
                  draggable: true,
                  onClick: undefined,
                  onDragStart: (e: React.DragEvent) => {
                    e.dataTransfer.effectAllowed = "move"
                    e.dataTransfer.setData("text/plain", colKey)
                    setDragColKey(colKey)
                  },
                  onDragOver: (e: React.DragEvent) => {
                    e.preventDefault()
                    if (dragOverColKey !== colKey) setDragOverColKey(colKey)
                  },
                  onDragLeave: () => setDragOverColKey((k) => (k === colKey ? null : k)),
                  onDrop: (e: React.DragEvent) => {
                    e.preventDefault()
                    const sourceKey = dragColKey || e.dataTransfer.getData("text/plain")
                    if (sourceKey) moveColumn(sourceKey, colKey)
                    setDragColKey(null)
                    setDragOverColKey(null)
                  },
                  onDragEnd: () => {
                    setDragColKey(null)
                    setDragOverColKey(null)
                  },
                  className: cn(
                    cleanedCls,
                    "select-none transition-colors",
                    dragColKey === colKey && "opacity-40",
                    dragOverColKey === colKey && dragColKey !== colKey && "bg-blue-50 shadow-[inset_2px_0_0_0_#2563eb]"
                  ),
                },
                <div className={cn("flex items-center gap-1", isRight && "justify-end")}>
                  <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-slate-300" />
                  <button
                    type="button"
                    onClick={handleSortClick}
                    className="flex items-center gap-1 hover:text-primary transition-colors text-left"
                    title="Click to sort"
                  >
                    <span>{cleanChildren}</span>
                    {activeDir === "asc" ? (
                      <ArrowUp className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                    ) : activeDir === "desc" ? (
                      <ArrowDown className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                    ) : (
                      <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    )}
                  </button>
                </div>
              )
            })
          )
        )
      : headerEl

  // Render reordered (and optionally client-sorted) body rows
  let enhancedBodyEl = bodyEl
  if (bodyEl && headEls.length > 1) {
    const rawRowEls = flattenElements((bodyEl.props as any)?.children)

    // Transform cell order on rows matching column count
    const transformedRows = rawRowEls.map((rowEl, rIdx) => {
      const cells = flattenElements((rowEl.props as any)?.children)
      const isDataRow =
        cells.length === headEls.length &&
        !cells.some((c) => (c.props as any)?.colSpan && Number((c.props as any).colSpan) > 1) &&
        !hasSkeletonPulse(rowEl)

      if (cells.length !== headEls.length) {
        return { el: rowEl, isDataRow: false, origCells: cells, rIdx }
      }

      const reorderedCells = orderedFullIndices.map((origIdx, newPos) => {
        const cell = cells[origIdx]
        const cellCls = cleanLeftPadding((cell.props as any)?.className)
        return React.cloneElement(cell as React.ReactElement<any>, {
          key: cell.key ?? `c-${newPos}-${origIdx}`,
          className: cellCls,
        })
      })

      return {
        el: React.cloneElement(rowEl, { key: rowEl.key ?? `row-${rIdx}` }, reorderedCells),
        isDataRow,
        origCells: cells,
        rIdx,
      }
    })

    // Client-side sort only on contiguous data rows when localSort is active
    let finalRows: React.ReactElement[]
    if (localSort) {
      const sortMeta = colMetas.find((m) => m.colKey === localSort.colKey)
      if (sortMeta) {
        const leadingRows: React.ReactElement[] = []
        const dataItems: typeof transformedRows = []
        const trailingRows: React.ReactElement[] = []
        let seenData = false
        for (const item of transformedRows) {
          if (item.isDataRow) {
            seenData = true
            dataItems.push(item)
          } else if (!seenData) {
            leadingRows.push(item.el)
          } else {
            trailingRows.push(item.el)
          }
        }
        dataItems.sort((a, b) => {
          const textA = extractNodeText(a.origCells[sortMeta.idx])
          const textB = extractNodeText(b.origCells[sortMeta.idx])
          return smartCompare(textA, textB, localSort.dir)
        })
        finalRows = [...leadingRows, ...dataItems.map((d) => d.el), ...trailingRows]
      } else {
        finalRows = transformedRows.map((d) => d.el)
      }
    } else {
      finalRows = transformedRows.map((d) => d.el)
    }

    enhancedBodyEl = React.cloneElement(bodyEl, undefined, finalRows)
  }

  const mergedClassName = cn(
    "w-full caption-bottom text-sm [&_thead_th:first-child]:!pl-6 [&_tbody_td:first-child]:!pl-6",
    className
  )

  const content = (
    <>
      {enhancedHeaderEl}
      {enhancedBodyEl}
      {otherTopEls}
    </>
  )

  if (useUiTable) {
    return <Table className={mergedClassName}>{content}</Table>
  }

  return <table className={mergedClassName}>{content}</table>
}
