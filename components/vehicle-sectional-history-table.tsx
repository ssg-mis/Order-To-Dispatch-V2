"use client"

import { useQuery } from "@tanstack/react-query"
import { History } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { masterHistoryApi } from "@/lib/api-service"
import { countHistoryVersionEntries } from "@/lib/history-badge-utils"
import { useDraftHistoryRows } from "@/lib/draft-history-store"

type VehicleSectionType = "basic" | "weights" | "tax_compliance" | "permits" | "gps" | "documents"

// Tax & Compliance, Permits and Documents share one combined "compliance" history.
type HistorySection = "basic" | "weights" | "compliance" | "gps"
const toHistorySection = (s: VehicleSectionType): HistorySection =>
  s === "tax_compliance" || s === "permits" || s === "documents" ? "compliance" : s

const SECTION_FIELD_NAMES: Record<HistorySection, string[]> = {
  basic: ["Registration No", "Vehicle Type", "Primary Transporter", "Status", "Fuel Type", "RTO Code (Reference)", "Additional Transporters", "RC Image"],
  weights: ["GVW (KGS)", "ULW (KGS)", "Passing (KGS)"],
  compliance: [
    "Road Tax Expiry", "Life Time Tax", "Pollution Expiry", "Insurance Expiry", "Fitness Expiry",
    "State Permit Expiry", "National Permit Expiry",
    "Road Tax Image", "Life Time Tax Image", "Pollution Image", "Insurance Image", "Fitness Image", "State Permit Image", "National Permit Image",
  ],
  gps: ["GPS Company", "GPS Type", "GPS API/Tracking Link", "GPS Valid Upto", "GPS Installed By"],
}

const SECTION_LABELS: Record<HistorySection, string> = {
  basic: "Basic Details History",
  weights: "Weights History",
  compliance: "Compliance & Documents History",
  gps: "GPS Tracking History",
}

interface VehicleSectionalHistoryTableProps {
  section: VehicleSectionType
  vehicleId?: number | string
  title?: string
  onOpenView?: (section: VehicleSectionType) => void
}

export function VehicleSectionalHistoryTable({
  section,
  vehicleId,
  title,
  onOpenView,
}: VehicleSectionalHistoryTableProps) {
  const { data: historyData } = useQuery({
    queryKey: ["vehicle-sectional-history", toHistorySection(section), vehicleId],
    queryFn: async () => {
      if (!vehicleId) return []
      const res = await masterHistoryApi.getHistory("vehicle_master", Number(vehicleId))
      if (!res?.success || !Array.isArray(res.data)) return []
      const fields = SECTION_FIELD_NAMES[toHistorySection(section)]
      return res.data.filter((h: any) => fields.includes(h.fieldName))
    },
    enabled: !!vehicleId,
    staleTime: 0,
    refetchOnMount: "always",
  })


  const draftRows = useDraftHistoryRows("vehicle_master", toHistorySection(section))
  const effectiveRows = vehicleId ? historyData : draftRows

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
      <span>{title || SECTION_LABELS[toHistorySection(section)]}</span>
      <Badge
        variant="secondary"
        className="text-[10px] px-1.5 py-0 h-4 bg-blue-50 text-blue-700 font-bold border border-blue-200"
      >
        {count}
      </Badge>
    </Button>
  )
}
