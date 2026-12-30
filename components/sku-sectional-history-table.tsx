"use client"

import { useQuery } from "@tanstack/react-query"
import { History } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { masterHistoryApi } from "@/lib/api-service"
import { countHistoryVersionEntries } from "@/lib/history-badge-utils"
import { useDraftHistoryRows } from "@/lib/draft-history-store"

type SkuSection = "basic" | "uom" | "weights" | "tax" | "accounting" | "depots"

// Mirrors sku-effective-dates-modal-view.tsx sectionFieldsMap & rawItems filter exactly.
const SECTION_FIELD_NAMES: Record<SkuSection, string[]> = {
  basic: ["Finished Goods Name", "Sku Name", "Tag Name", "Tag for Reliance"],
  uom: ["Main UOM", "Main Uom", "Alternate UOM", "Alternate Uom", "Additional UOMs", "Additional Uoms", "Nos per Main UOM", "Nos Per Main Uom", "Units", "Main Uom Id", "Alternate Uom Id"],
  weights: ["Semi-Finished Good", "Semi Finished Good Id", "Oil Tag", "Oil Tag Id", "Oil Filling per Unit", "Oil Filling Per Unit", "Filling Units", "Converted Kg", "Packing Weight per Main Unit", "Weight Difference", "SKU Weight", "Sku Weight", "Packing Weight", "Gross Weight"],
  tax: ["Stock Category", "Stock Category Id", "Type of Supply", "Type Of Supply", "GST Rate", "Gst Rate Id", "HSN Code", "Hsn Code Id", "SAC Code", "Sac Code Id"],
  accounting: ["Default Accounting Ledger", "Status", "Batch Tracking Enabled"],
  depots: ["Depot", "Opening Stock", "Godown"],
}

const SECTION_LABELS: Record<SkuSection, string> = {
  basic: "Finished Goods History",
  uom: "UOM & Units History",
  weights: "Weights & Packing History",
  tax: "Tax & GST History",
  accounting: "Accounting & Settings History",
  depots: "Depot Stock History",
}

interface SkuSectionalHistoryTableProps {
  section: SkuSection
  skuId?: number | string
  skuName?: string
  title?: string
  onOpenView?: (section: SkuSection) => void
}

export function SkuSectionalHistoryTable({
  section,
  skuId,
  title,
  onOpenView,
}: SkuSectionalHistoryTableProps) {
  const { data: historyData } = useQuery({
    queryKey: ["sku-sectional-history", section, skuId],
    queryFn: async () => {
      if (!skuId) return []
      const res = await masterHistoryApi.getHistory("sku_details", Number(skuId))
      if (!res?.success || !Array.isArray(res.data)) return []
      if (section === "basic") {
        const basicFields = SECTION_FIELD_NAMES.basic
        return res.data.filter(
          (h: any) => basicFields.some((f) => f.toLowerCase() === (h.fieldName || "").toLowerCase()) || h.fieldName === "SKU Info"
        )
      }
      if (section === "depots") {
        return res.data.filter((h: any) => typeof h.fieldName === "string" && h.fieldName.startsWith("Opening Stock"))
      }
      const fields = SECTION_FIELD_NAMES[section] || []
      return res.data.filter((h: any) => fields.some((name) => (h.fieldName || "").toLowerCase() === name.toLowerCase()))
    },
    enabled: !!skuId,
    staleTime: 0,
    refetchOnMount: "always",
  })


  const draftRows = useDraftHistoryRows("sku_details", section)
  const effectiveRows = skuId ? historyData : draftRows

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
