"use client"

import { useQuery } from "@tanstack/react-query"
import { History } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { masterHistoryApi } from "@/lib/api-service"
import { countHistoryVersionEntries } from "@/lib/history-badge-utils"
import { useDraftHistoryRows } from "@/lib/draft-history-store"

const RELEVANT_HEADER_FIELDS = new Set(["Price Level Code", "Effective Date", "Status"])

interface PriceLevelSectionalHistoryTableProps {
  priceLevelId?: number | string
  title?: string
  onOpenView?: () => void
}

export function PriceLevelSectionalHistoryTable({
  priceLevelId,
  title = "Price Level History",
  onOpenView,
}: PriceLevelSectionalHistoryTableProps) {
  const { data: historyData } = useQuery({
    queryKey: ["price-level-sectional-history", priceLevelId],
    queryFn: async () => {
      if (!priceLevelId) return []
      const res = await masterHistoryApi.getHistory("price_levels", Number(priceLevelId))
      if (!res?.success || !Array.isArray(res.data)) return []
      return res.data.filter(
        (h: any) =>
          typeof h.fieldName === "string" &&
          (RELEVANT_HEADER_FIELDS.has(h.fieldName) || h.fieldName.startsWith("Price - "))
      )
    },
    enabled: !!priceLevelId,
    staleTime: 0,
    refetchOnMount: "always",
  })

  const draftRows = useDraftHistoryRows("price_levels", "default")
  const effectiveRows = priceLevelId ? historyData : draftRows
  const count = countHistoryVersionEntries(effectiveRows)

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-7 px-2.5 text-xs font-semibold border-slate-300 hover:bg-slate-100 text-slate-700 flex items-center gap-1.5 shadow-2xs transition-colors"
      onClick={() => onOpenView?.()}
    >
      <History className="h-3.5 w-3.5 text-blue-600" />
      <span>{title}</span>
      <Badge
        variant="secondary"
        className="text-[10px] px-1.5 py-0 h-4 bg-blue-50 text-blue-700 font-bold border border-blue-200"
      >
        {count}
      </Badge>
    </Button>
  )
}
