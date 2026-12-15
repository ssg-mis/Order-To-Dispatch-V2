"use client"

import { useQuery } from "@tanstack/react-query"
import { History } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { masterHistoryApi } from "@/lib/api-service"
import { countHistoryVersionEntries, SINGLE_SECTION_HISTORY_COLUMNS } from "@/lib/history-badge-utils"
import { useDraftHistoryRows } from "@/lib/draft-history-store"

interface CdRuleSectionalHistoryTableProps {
  cdRuleId?: number | string
  title?: string
  onOpenView?: () => void
}

export function CdRuleSectionalHistoryTable({
  cdRuleId,
  title,
  onOpenView,
}: CdRuleSectionalHistoryTableProps) {
  const { data: historyData } = useQuery({
    queryKey: ["cd-rule-sectional-history", cdRuleId],
    queryFn: async () => {
      if (!cdRuleId) return []
      const res = await masterHistoryApi.getHistory("cd_rules", Number(cdRuleId))
      const cols: readonly string[] = SINGLE_SECTION_HISTORY_COLUMNS.cd_rules
      return res?.success && Array.isArray(res.data)
        ? res.data.filter((h: any) => cols.includes(h.fieldName))
        : []
    },
    enabled: !!cdRuleId,
    staleTime: 0,
    refetchOnMount: "always",
  })


  const draftRows = useDraftHistoryRows("cd_rules", "default")
  const effectiveRows = cdRuleId ? historyData : draftRows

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
      <span>{title || "Cash Discount Rule History"}</span>
      <Badge
        variant="secondary"
        className="text-[10px] px-1.5 py-0 h-4 bg-blue-50 text-blue-700 font-bold border border-blue-200"
      >
        {count}
      </Badge>
    </Button>
  )
}
