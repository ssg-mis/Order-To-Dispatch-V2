"use client"

import { useQuery } from "@tanstack/react-query"
import { History } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { masterHistoryApi } from "@/lib/api-service"
import { countHistoryVersionEntries } from "@/lib/history-badge-utils"
import { useDraftHistoryRows } from "@/lib/draft-history-store"

type DriverSectionType = "basic" | "license_rto" | "identity_address"

const SECTION_FIELD_NAMES: Record<DriverSectionType, string[]> = {
  basic: ["Driver Name", "Mobile No", "Email ID", "Status"],
  license_rto: ["Driving Licence No", "RTO Code (Reference)", "Trans Valid Upto", "LMV Valid Upto", "Driving Licence Upload"],
  identity_address: ["Aadhaar No", "Aadhaar Upload", "PAN No", "PAN Upload", "Address Line", "State", "District", "Sub-District", "Thana", "Post", "City", "Pincode"],
}

const SECTION_LABELS: Record<DriverSectionType, string> = {
  basic: "Basic Details History",
  license_rto: "License & RTO History",
  identity_address: "Identity & Address History",
}

interface DriverSectionalHistoryTableProps {
  section: DriverSectionType
  driverId?: number | string
  title?: string
  onOpenView?: (section: DriverSectionType) => void
}

export function DriverSectionalHistoryTable({
  section,
  driverId,
  title,
  onOpenView,
}: DriverSectionalHistoryTableProps) {
  const { data: historyData } = useQuery({
    queryKey: ["driver-sectional-history", section, driverId],
    queryFn: async () => {
      if (!driverId) return []
      const res = await masterHistoryApi.getHistory("driver_master", Number(driverId))
      if (!res?.success || !Array.isArray(res.data)) return []
      const fields = SECTION_FIELD_NAMES[section]
      return res.data.filter((h: any) => fields.includes(h.fieldName))
    },
    enabled: !!driverId,
    staleTime: 0,
    refetchOnMount: "always",
  })


  const draftRows = useDraftHistoryRows("driver_master", section)
  const effectiveRows = driverId ? historyData : draftRows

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
