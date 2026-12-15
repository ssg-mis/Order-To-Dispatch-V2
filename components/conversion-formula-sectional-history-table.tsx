"use client"

import { useQuery } from "@tanstack/react-query"
import { History } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { masterHistoryApi } from "@/lib/api-service"
import { countHistoryVersionEntries, SINGLE_SECTION_HISTORY_COLUMNS } from "@/lib/history-badge-utils"
import { useDraftHistoryRows } from "@/lib/draft-history-store"

interface ConversionFormulaSectionalHistoryTableProps {
  conversionFormulaId?: number | string
  title?: string
  onOpenView?: () => void
}

export function ConversionFormulaSectionalHistoryTable({
  conversionFormulaId,
  title,
  onOpenView,
}: ConversionFormulaSectionalHistoryTableProps) {
  const { data: historyData } = useQuery({
    queryKey: ["conversion-formula-sectional-history", conversionFormulaId],
    queryFn: async () => {
      if (!conversionFormulaId) return []
      const res = await masterHistoryApi.getHistory("conversion_formulas", Number(conversionFormulaId))
      const cols: readonly string[] = SINGLE_SECTION_HISTORY_COLUMNS.conversion_formulas
      return res?.success && Array.isArray(res.data)
        ? res.data.filter((h: any) => cols.includes(h.fieldName))
        : []
    },
    enabled: !!conversionFormulaId,
    staleTime: 0,
    refetchOnMount: "always",
  })


  const draftRows = useDraftHistoryRows("conversion_formulas", "default")
  const effectiveRows = conversionFormulaId ? historyData : draftRows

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
      <span>{title || "Conversion Formula History"}</span>
      <Badge
        variant="secondary"
        className="text-[10px] px-1.5 py-0 h-4 bg-blue-50 text-blue-700 font-bold border border-blue-200"
      >
        {count}
      </Badge>
    </Button>
  )
}
