"use client"

import { useQuery } from "@tanstack/react-query"
import { History } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { masterHistoryApi } from "@/lib/api-service"
import { countHistoryVersionEntries } from "@/lib/history-badge-utils"
import { useDraftHistoryRows } from "@/lib/draft-history-store"

type TransportSectionType = "basic" | "address" | "gst" | "msme" | "fssai" | "bank" | "documents"

const SECTION_FIELD_NAMES: Record<TransportSectionType, string[]> = {
  basic: ["Transporter Name", "Contact Person", "Contact Number", "Email ID", "Status", "Ledger Group", "Linked Customer"],
  address: ["Address Line", "State", "District", "Sub-District", "Thana", "Post", "City", "Pincode", "Address Status"],
  gst: ["PAN", "GSTIN", "GST Registration Status", "GST Registration Type", "GST W.E.F. Date"],
  msme: ["MSME Registration No", "MSME Enterprise Type", "MSME Registration Type", "MSME Activity Type", "MSME W.E.F. Date"],
  fssai: ["FSSAI No", "FSSAI Licence Type", "FSSAI Valid Upto Date"],
  bank: ["Bank Accounts"],
  documents: ["Aadhaar Card", "PAN Card", "GST Certificate", "MSME Certificate", "FSSAI Certificate", "Bilty Copy"],
}

const SECTION_LABELS: Record<TransportSectionType, string> = {
  basic: "Basic Details History",
  address: "Primary Address History",
  gst: "GST & Tax History",
  msme: "MSME History",
  fssai: "FSSAI History",
  bank: "Bank Details History",
  documents: "Document Uploads History",
}

interface TransportSectionalHistoryTableProps {
  section: TransportSectionType
  transportId?: number | string
  title?: string
  onOpenView?: (section: TransportSectionType) => void
}

export function TransportSectionalHistoryTable({
  section,
  transportId,
  title,
  onOpenView,
}: TransportSectionalHistoryTableProps) {
  const { data: historyData } = useQuery({
    queryKey: ["transport-sectional-history", section, transportId],
    queryFn: async () => {
      if (!transportId) return []
      const res = await masterHistoryApi.getHistory("transport_master", Number(transportId))
      if (!res?.success || !Array.isArray(res.data)) return []
      const fields = SECTION_FIELD_NAMES[section]
      return res.data.filter((h: any) => fields.includes(h.fieldName))
    },
    enabled: !!transportId,
    staleTime: 0,
    refetchOnMount: "always",
  })


  const draftRows = useDraftHistoryRows("transport_master", section)
  const effectiveRows = transportId ? historyData : draftRows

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
