"use client"

import { useQuery } from "@tanstack/react-query"
import { History } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { masterHistoryApi } from "@/lib/api-service"
import { countHistoryVersionEntries, SINGLE_SECTION_HISTORY_COLUMNS } from "@/lib/history-badge-utils"
import { useDraftHistoryRows } from "@/lib/draft-history-store"

interface UnitSectionalHistoryTableProps {
  unitId?: number | string
  title?: string
  onOpenView?: () => void
}

export function UnitSectionalHistoryTable({
  unitId,
  title,
  onOpenView,
}: UnitSectionalHistoryTableProps) {
  const { data: historyData } = useQuery({
    queryKey: ["unit-sectional-history", unitId],
    queryFn: async () => {
      if (!unitId) return []
      const res = await masterHistoryApi.getHistory("units", Number(unitId))
      const cols: readonly string[] = SINGLE_SECTION_HISTORY_COLUMNS.units
      return res?.success && Array.isArray(res.data)
        ? res.data.filter((h: any) => cols.includes(h.fieldName))
        : []
    },
    enabled: !!unitId,
    staleTime: 0,
    refetchOnMount: "always",
  })


  const draftRows = useDraftHistoryRows("units", "default")
  const effectiveRows = unitId ? historyData : draftRows

  const count = countHistoryVersionEntries(effectiveRows)

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-7 px-2.5 text-xs font-semibold border-slate-300 hover:bg-slate-100 text-slate-700 flex items-center gap-1.5 shadow-2xs transition-colors"
      onClick={() => onOpenView && onOpenView()}
    >
      <History className="h-3.5 w-3.5 text-blue-600" />
      <span>{title || "Unit History"}</span>
      <Badge
        variant="secondary"
        className="text-[10px] px-1.5 py-0 h-4 bg-blue-50 text-blue-700 font-bold border border-blue-200"
      >
        {count}
      </Badge>
    </Button>
  )
}
