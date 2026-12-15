"use client"

import { useQuery } from "@tanstack/react-query"
import { History } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { masterHistoryApi } from "@/lib/api-service"
import { countHistoryVersionEntries } from "@/lib/history-badge-utils"
import { useDraftHistoryRows } from "@/lib/draft-history-store"

type SemiFinishedGoodSectionType = "basic" | "weight_conversion" | "tax_compliance" | "accounting" | "depots"

const SECTION_FIELD_NAMES: Record<SemiFinishedGoodSectionType, string[]> = {
  basic: ["Name", "UOM", "Stock Group", "Additional UOMs"],
  weight_conversion: ["Oil Filling per Unit", "Filling Unit", "Converted Kg", "Packing Weight per Main Unit", "Packing Weight Unit", "Weight Difference", "Standard Weight", "Standard Weight Unit"],
  tax_compliance: ["Type of Supply", "GST Rate", "HSN Code", "SAC Code"],
  accounting: ["Default Accounting Ledger", "Status", "Batch Tracking Enabled"],
  depots: ["Opening Stock W.E.F.", "Opening Stock by Depot"],
}

const SECTION_LABELS: Record<SemiFinishedGoodSectionType, string> = {
  basic: "Basic Details History",
  weight_conversion: "Weight Conversion History",
  tax_compliance: "Tax & Compliance History",
  accounting: "Accounting & Settings History",
  depots: "Opening Stock by Depot History",
}

interface SemiFinishedGoodSectionalHistoryTableProps {
  section: SemiFinishedGoodSectionType
  semiFinishedGoodId?: number | string
  title?: string
  onOpenView?: (section: SemiFinishedGoodSectionType) => void
}

export function SemiFinishedGoodSectionalHistoryTable({
  section,
  semiFinishedGoodId,
  title,
  onOpenView,
}: SemiFinishedGoodSectionalHistoryTableProps) {
  const { data: historyData } = useQuery({
    queryKey: ["semi-finished-good-sectional-history", section, semiFinishedGoodId],
    queryFn: async () => {
      if (!semiFinishedGoodId) return []
      const res = await masterHistoryApi.getHistory("semi_finished_goods", Number(semiFinishedGoodId))
      if (!res?.success || !Array.isArray(res.data)) return []
      const fields = SECTION_FIELD_NAMES[section]
      return res.data.filter((h: any) => fields.includes(h.fieldName))
    },
    enabled: !!semiFinishedGoodId,
    staleTime: 0,
    refetchOnMount: "always",
  })


  const draftRows = useDraftHistoryRows("semi_finished_goods", section)
  const effectiveRows = semiFinishedGoodId ? historyData : draftRows

  const count = countHistoryVersionEntries(effectiveRows)

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-7 px-2.5 text-xs font-semibold border-slate-300 hover:bg-slate-100 text-slate-700 flex items-center gap-1.5 shadow-2xs transition-colors"
      onClick={() => onOpenView && onOpenView(section)}
    >
      <History className="h-3.5 w-3.5 text-blue-600" />
      <span>{title || SECTION_LABELS[section]}</span>
      <Badge
        variant="secondary"
        className="text-[10px] px-1.5 py-0 h-4 bg-blue-50 text-blue-700 font-bold border border-blue-200"
      >
        {count}
      </Badge>
    </Button>
  )
}
