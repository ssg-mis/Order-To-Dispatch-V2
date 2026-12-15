"use client"

import { useQuery } from "@tanstack/react-query"
import { History } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { masterHistoryApi } from "@/lib/api-service"
import { countHistoryVersionEntries } from "@/lib/history-badge-utils"
import { useDraftHistoryRows } from "@/lib/draft-history-store"

const SECTION_FIELD_NAMES: Record<"basic" | "gst" | "msme" | "fssai" | "documents", string[]> = {
  basic: ["Salesperson ID", "Salesman Name", "Status", "Mobile Number", "Email ID", "Employee ID", "Ledger Group"],
  gst: ["State", "PAN", "GSTIN", "GST Registration Status", "GST Registration Type", "GST W.E.F. Date"],
  msme: ["MSME Registration No", "MSME Enterprise Type", "MSME Registration Type", "MSME Activity Type", "MSME W.E.F. Date"],
  fssai: ["FSSAI No", "FSSAI Licence Type", "FSSAI Valid Upto Date"],
  documents: ["Aadhaar Card", "PAN Card", "GST Certificate", "MSME Certificate", "FSSAI Certificate"],
}

interface SectionalHistoryTableProps {
  section: "basic" | "gst" | "msme" | "fssai" | "documents"
  salespersonId?: number | string
  salespersonName?: string
  title?: string
  onOpenView?: (section: "basic" | "gst" | "msme" | "fssai" | "documents") => void
}

export function SalespersonSectionalHistoryTable({ section, salespersonId, title, onOpenView }: SectionalHistoryTableProps) {
  const { data: historyData } = useQuery({
    queryKey: ["salesperson-sectional-history", section, salespersonId],
    queryFn: async () => {
      if (!salespersonId) return []
      const numId = Number(salespersonId)
      const res = await masterHistoryApi.getHistory("salespersons", numId)
      if (!res?.success || !Array.isArray(res.data)) return []
      const fields = SECTION_FIELD_NAMES[section]
      return res.data.filter((h: any) => fields.includes(h.fieldName))
    },
    enabled: !!salespersonId,
    staleTime: 0,
    refetchOnMount: "always",
  })

  const draftRows = useDraftHistoryRows("salespersons", section)
  const effectiveRows = salespersonId ? historyData : draftRows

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
            ? "Salesperson History"
            : section === "gst"
            ? "GST & Tax History"
            : "History")}
      </span>
      <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-4 bg-blue-50 text-blue-700 font-bold border border-blue-200">
        {count}
      </Badge>
    </Button>
  )
}
