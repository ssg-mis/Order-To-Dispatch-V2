"use client"

import { useQuery } from "@tanstack/react-query"
import { History } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { masterHistoryApi } from "@/lib/api-service"
import { countHistoryVersionEntries } from "@/lib/history-badge-utils"
import { useDraftHistoryRows } from "@/lib/draft-history-store"

const SECTION_FIELD_NAMES: Record<"basic" | "tags" | "assigned" | "documents", string[]> = {
  basic: ["Depot ID", "Depot Name", "Status", "State", "Depot Address", "District", "Sub-District", "Thana", "Post", "City", "Pincode"],
  tags: ["Salesman / Broker Tags"],
  assigned: ["Assigned To"],
  documents: ["Agreement Paper", "Depot Owner GST Certificate", "PAN Card", "Aadhaar Card"],
}

interface SectionalHistoryTableProps {
  section: "basic" | "tags" | "assigned" | "documents"
  depotId?: number | string
  depotName?: string
  title?: string
  onOpenView?: (section: "basic" | "tags" | "assigned" | "documents") => void
}

export function DepotSectionalHistoryTable({ section, depotId, title, onOpenView }: SectionalHistoryTableProps) {
  const { data: historyData } = useQuery({
    queryKey: ["depot-sectional-history", section, depotId],
    queryFn: async () => {
      if (!depotId) return []
      const numId = Number(depotId)
      const res = await masterHistoryApi.getHistory("depots", numId)
      if (!res?.success || !Array.isArray(res.data)) return []
      const fields = SECTION_FIELD_NAMES[section]
      return res.data.filter((h: any) => fields.includes(h.fieldName))
    },
    enabled: !!depotId,
    staleTime: 0,
    refetchOnMount: "always",
  })

  const draftRows = useDraftHistoryRows("depots", section)
  const effectiveRows = depotId ? historyData : draftRows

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
      <span>
        {title ||
          (section === "basic"
            ? "Depot History"
            : section === "tags"
            ? "Salesman / Broker Tags History"
            : section === "assigned"
            ? "Assigned To History"
            : "Document Uploads History")}
      </span>
      <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-4 bg-blue-50 text-blue-700 font-bold border border-blue-200">
        {count}
      </Badge>
    </Button>
  )
}
