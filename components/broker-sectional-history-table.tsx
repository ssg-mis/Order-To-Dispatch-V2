"use client"

import { useQuery } from "@tanstack/react-query"
import { History } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { masterHistoryApi } from "@/lib/api-service"
import { countHistoryVersionEntries } from "@/lib/history-badge-utils"
import { useDraftHistoryRows } from "@/lib/draft-history-store"

const SECTION_FIELD_NAMES: Record<"basic" | "brokerage" | "gst" | "msme" | "fssai" | "documents", string[]> = {
  basic: ["Broker ID", "Broker Name", "Status", "Mobile Number", "Email ID", "Ledger Group"],
  brokerage: ["Retail Packaging Brokerage", "Bulk Packaging Brokerage", "Brokerage Stage"],
  gst: ["State", "PAN", "GSTIN", "GST Registered", "GST Registration Type", "GST Registration W.E.F"],
  msme: ["MSME Registration No", "MSME Enterprise Type", "MSME Registration Type", "MSME Activity Type", "MSME Registration W.E.F"],
  fssai: ["FSSAI No", "FSSAI Valid Upto", "FSSAI Licence Type"],
  documents: ["Aadhaar Card", "PAN Card", "GST Certificate", "MSME Certificate", "FSSAI Certificate"],
}

interface SectionalHistoryTableProps {
  section: "basic" | "brokerage" | "gst" | "msme" | "fssai" | "documents"
  brokerId?: number | string
  brokerName?: string
  title?: string
  onOpenView?: (section: "basic" | "brokerage" | "gst" | "msme" | "fssai" | "documents") => void
}

export function BrokerSectionalHistoryTable({ section, brokerId, title, onOpenView }: SectionalHistoryTableProps) {
  const { data: historyData } = useQuery({
    queryKey: ["broker-sectional-history", section, brokerId],
    queryFn: async () => {
      if (!brokerId) return []
      const numId = Number(brokerId)
      const res = await masterHistoryApi.getHistory("brokers", numId)
      if (!res?.success || !Array.isArray(res.data)) return []
      const fields = SECTION_FIELD_NAMES[section]
      return res.data.filter((h: any) => fields.includes(h.fieldName))
    },
    enabled: !!brokerId,
    staleTime: 0,
    refetchOnMount: "always",
  })

  const draftRows = useDraftHistoryRows("brokers", section)
  const effectiveRows = brokerId ? historyData : draftRows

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
            ? "Broker History"
            : section === "brokerage"
            ? "Brokerage History"
            : section === "gst"
            ? "GST History"
            : section === "msme"
            ? "MSME History"
            : section === "fssai"
            ? "FSSAI History"
            : "Document Uploads History")}
      </span>
      <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-4 bg-blue-50 text-blue-700 font-bold border border-blue-200">
        {count}
      </Badge>
    </Button>
  )
}
