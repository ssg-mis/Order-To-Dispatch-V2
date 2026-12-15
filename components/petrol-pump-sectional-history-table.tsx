"use client"

import { useQuery } from "@tanstack/react-query"
import { History } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { masterHistoryApi } from "@/lib/api-service"
import { countHistoryVersionEntries } from "@/lib/history-badge-utils"
import { useDraftHistoryRows } from "@/lib/draft-history-store"

const SECTION_FIELD_NAMES: Record<"basic" | "gst" | "msme" | "fssai" | "bank" | "documents", string[]> = {
  basic: ["Petrol Pump Name", "Status", "Mobile Number", "Email ID", "Ledger Group", "Address Line", "State", "District", "Sub-District", "Thana", "Post", "City", "Pincode", "Address Status"],
  gst: ["PAN", "GSTIN", "GST Registered", "GST Registration Type", "GST Registration W.E.F"],
  msme: ["MSME Registration No", "MSME Enterprise Type", "MSME Registration Type", "MSME Activity Type", "MSME Registration W.E.F"],
  fssai: ["FSSAI No", "FSSAI Valid Upto", "FSSAI Licence Type"],
  bank: ["Bank Accounts"],
  documents: ["Aadhaar Card", "PAN Card", "GST Certificate", "MSME Certificate", "FSSAI Certificate"],
}

interface SectionalHistoryTableProps {
  section: "basic" | "gst" | "msme" | "fssai" | "bank" | "documents"
  petrolPumpId?: number | string
  petrolPumpName?: string
  title?: string
  onOpenView?: (section: "basic" | "gst" | "msme" | "fssai" | "bank" | "documents") => void
}

export function PetrolPumpSectionalHistoryTable({ section, petrolPumpId, title, onOpenView }: SectionalHistoryTableProps) {
  const { data: historyData } = useQuery({
    queryKey: ["petrol-pump-sectional-history", section, petrolPumpId],
    queryFn: async () => {
      if (!petrolPumpId) return []
      const numId = Number(petrolPumpId)
      const res = await masterHistoryApi.getHistory("petrol_pumps", numId)
      if (!res?.success || !Array.isArray(res.data)) return []
      const fields = SECTION_FIELD_NAMES[section]
      return res.data.filter((h: any) => fields.includes(h.fieldName))
    },
    enabled: !!petrolPumpId,
    staleTime: 0,
    refetchOnMount: "always",
  })

  const draftRows = useDraftHistoryRows("petrol_pumps", section)
  const effectiveRows = petrolPumpId ? historyData : draftRows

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
            ? "Petrol Pump History"
            : section === "gst"
            ? "GST History"
            : section === "msme"
            ? "MSME History"
            : section === "fssai"
            ? "FSSAI History"
            : section === "bank"
            ? "Bank Details History"
            : "Document Uploads History")}
      </span>
      <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-4 bg-blue-50 text-blue-700 font-bold border border-blue-200">
        {count}
      </Badge>
    </Button>
  )
}
