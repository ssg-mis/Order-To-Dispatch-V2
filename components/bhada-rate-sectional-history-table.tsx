"use client"

import { useQuery } from "@tanstack/react-query"
import { History } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { masterHistoryApi } from "@/lib/api-service"
import { countHistoryVersionEntries } from "@/lib/history-badge-utils"
import { useDraftHistoryRows } from "@/lib/draft-history-store"

export type BhadaRateSectionType = "details" | "route"

const SECTION_FIELD_NAMES: Record<BhadaRateSectionType, string[]> = {
  details: ["W.E.F. Date", "Rate", "Fixed Bhada", "Destination", "From Depot", "Transporter", "Status"],
  route: [
    "Bhada Route Name",
    "From City",
    "From Post",
    "From Pincode",
    "To City",
    "To Post",
    "To Pincode",
    "Approximate Distance (in KM)",
  ],
}

const SECTION_LABELS: Record<BhadaRateSectionType, string> = {
  details: "Bhada Rate Details History",
  route: "Route Details History",
}

interface BhadaRateSectionalHistoryTableProps {
  section?: BhadaRateSectionType
  bhadaRateId?: number | string
  title?: string
  onOpenView?: (section: BhadaRateSectionType) => void
}

export function BhadaRateSectionalHistoryTable({
  section = "details",
  bhadaRateId,
  title,
  onOpenView,
}: BhadaRateSectionalHistoryTableProps) {
  const { data: historyData } = useQuery({
    queryKey: ["bhada-rate-sectional-history", section, bhadaRateId],
    queryFn: async () => {
      if (!bhadaRateId) return []
      const res = await masterHistoryApi.getHistory("bhada_rates", Number(bhadaRateId))
      if (!res?.success || !Array.isArray(res.data)) return []
      const fields = SECTION_FIELD_NAMES[section]
      return res.data.filter((h: any) => fields.includes(h.fieldName))
    },
    enabled: !!bhadaRateId,
    staleTime: 0,
    refetchOnMount: "always",
  })


  const draftRows = useDraftHistoryRows("bhada_rates", section)
  const effectiveRows = bhadaRateId ? historyData : draftRows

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
