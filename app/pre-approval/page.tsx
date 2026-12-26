"use client"

import { matchesSearch } from "@/lib/search-utils"
import { Card, CardContent } from "@/components/ui/card"
import { WorkflowStageShell } from "@/components/workflow/workflow-stage-shell"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { useRouter } from "next/navigation"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/hooks/use-toast"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ColumnToggleContent } from "@/components/ui/column-toggle-content"
import { Badge } from "@/components/ui/badge"
import { Settings2, Loader2, ChevronDown, ChevronUp, Plus, Check, Search, Package, Calculator, Save, Calendar, ChevronLeft, ChevronRight, FileText, ExternalLink, ArrowUpDown, ArrowUp, ArrowDown } from "lucide-react"
import { useState, useEffect, useMemo, useCallback } from "react"
import { saveWorkflowHistory } from "@/lib/storage-utils"
import { skuApi, preApprovalApi, skuSellingPriceApi, varCalcApi, orderApi, customerApi, depotApi, conversionFormulaApi, preApprovalSettingsApi } from "@/lib/api-service"
import { extractErrorMessage } from "@/lib/error-message"
import { isStaleWriteError } from "@/lib/stale-write"
import { useAuth } from "@/hooks/use-auth"
import { cn } from "@/lib/utils"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { AsyncCombobox } from "@/components/ui/async-combobox"
import { Checkbox } from "@/components/ui/checkbox"
import { Separator } from "@/components/ui/separator"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { StageHistoryTab } from "@/components/workflow/stage-history-tab"
import { usePersistedColumns } from "@/hooks/use-persisted-columns"
import { useColumnOrder } from "@/hooks/use-column-order"
import { StageTableHeaderRows } from "@/components/stage-table-header-rows"
import { SortableTableHead } from "@/components/ui/sortable-table-head"
import { usePersistedFilters } from "@/hooks/use-persisted-filters"
import { useStageTable, type StageColDef } from "@/hooks/use-stage-table"
import {
  StageListHeader,
  StageToolbar,
  StageFilterSelect,
  StageColumnsMenu,
  StageDivider,
  StageActiveChips,
  StageSortIcon,
  type StageTotalTone, StageActionBar, StagePagination, StageActionFooter, StageDecisionFooter } from "@/components/stage-list"
import { fmtNum, fmtAmount, isAmountCol } from "@/lib/table-format"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { ColumnDragProvider } from "@/components/ui/column-drag-provider"
import { StageTimestampBar } from "@/components/workflow/stage-timestamp-bar"



// Company/billing address comes from the DEPOT master record (depot's own address), keyed by depo name
function BillingAddressField({ depoName }: { depoName: string }) {
  const { data: billingRes } = useQuery({
    queryKey: ['billing-depot-address', depoName],
    queryFn: () => depotApi.getAll({ search: depoName, all: "true" }),
    enabled: !!depoName,
    staleTime: 10 * 60 * 1000,
  })
  const billingDepots: any[] = billingRes?.data?.depots || []
  const billingDepot = billingDepots.find((d: any) =>
    d.depot_name?.toLowerCase() === depoName?.toLowerCase()
  ) || billingDepots[0]
  const billingAddress = [billingDepot?.depot_address, billingDepot?.state].filter(Boolean).join(", ")

  return (
    <div className="sm:col-span-2">
      <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Billing Address</p>
      <p className="text-sm font-bold text-slate-900 leading-tight break-words">{billingAddress || "—"}</p>
    </div>
  )
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

// Converted Rate +/- the formula's "Tolerance Rate for Pre Approval" (%), both ends rounded to 2 decimals.
const computeRange = (converted: number, tolerancePct: number | null) => {
  if (!isFinite(converted) || converted <= 0 || tolerancePct === null || !isFinite(tolerancePct)) return null
  return {
    min: round2(converted * (1 - tolerancePct / 100)),
    max: round2(converted * (1 + tolerancePct / 100)),
  }
}

// True when a Final Rate is entered and falls outside the Converted Rate +/- tolerance range.
const rateOutsideRange = (r?: { rate?: string; rangeMin?: string; rangeMax?: string }) => {
  if (!r || !r.rangeMin || !r.rangeMax || r.rate === undefined || r.rate === "") return false
  const rate = parseFloat(r.rate)
  if (!isFinite(rate)) return false
  return rate < parseFloat(r.rangeMin) || rate > parseFloat(r.rangeMax)
}

// The rate a user may actually enter = tolerance range (Converted Rate +/- %) intersected with the
// landing-cost range (landing cost .. landing cost + margin %). Either may be absent. `conflict` means both
// exist but do not overlap, so no rate can satisfy both.
const allowedRateRange = (
  r?: { rangeMin?: string; rangeMax?: string },
  dc?: { landingCost: number; margin?: number; noVarCalc?: boolean } | null
): { min: number; max: number; conflict: boolean } | null => {
  let min = -Infinity, max = Infinity, any = false
  if (r?.rangeMin && r?.rangeMax) {
    min = Math.max(min, parseFloat(r.rangeMin)); max = Math.min(max, parseFloat(r.rangeMax)); any = true
  }
  if (dc && !dc.noVarCalc && dc.landingCost > 0) {
    min = Math.max(min, dc.landingCost); max = Math.min(max, dc.landingCost * (1 + (dc.margin || 0) / 100)); any = true
  }
  if (!any) return null
  min = round2(min); max = round2(max)
  return { min, max, conflict: min > max + 0.005 }
}

const forwardEvaluateSteps = (baseRate: number, steps: any[]): number => {
  let result = baseRate;
  if (!steps || steps.length === 0) return result;
  
  for (const step of steps) {
    const operand = parseFloat(step.operand_value) || 0;
    switch (step.operation) {
      case 'add': result += operand; break;
      case 'subtract': result -= operand; break;
      case 'multiply': result *= operand; break;
      case 'divide': if (operand !== 0) result /= operand; break;
    }
  }
  return result;
};

export default function PreApprovalPage() {
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { isReadOnly, user, isAdmin, isFeatureEnabled } = useAuth()
  const router = useRouter()
  const PAGE_COLUMNS = [
    { id: "partySoDate", label: "DO Date" },
    { id: "orderNo", label: "DO Number" },
    { id: "deliveryPurpose", label: "Order Type (Delivery Purpose)" },
    { id: "orderType", label: "Order Type" },
    { id: "customerType", label: "Customer Type" },
    { id: "customerName", label: "Customer Name" },
    { id: "startDate", label: "Start Date" },
    { id: "endDate", label: "End Date" },
    { id: "deliveryDate", label: "Delivery Date" },
    { id: "oilType", label: "Oil Type" },
    { id: "ratePer15Kg", label: "Rate Per 15 kg (₹)" },
    { id: "ratePerLtr", label: "Rate Per Ltr. (₹)" },
    { id: "productName", label: "Product Name" },
    { id: "uom", label: "UOM" },
    { id: "orderQty", label: "Order Qty" },
    { id: "altUom", label: "Alt UOM" },
    { id: "altQty", label: "Alt Qty (Kg)" },
    { id: "rateOfMaterial", label: "Rate of Material (₹)" },
    { id: "skuName", label: "SKU Name" },
    { id: "approvalQty", label: "Approval Qty" },
    { id: "totalWithGst", label: "Total Amount with GST (₹)" },
    { id: "transportType", label: "Type of Transporting" },
    { id: "contactPerson", label: "Customer Contact Person Name" },
    { id: "whatsapp", label: "Customer Contact Person Whatsapp No." },
    { id: "address", label: "Customer Address" },
    { id: "paymentTerms", label: "Payment Terms" },
    { id: "advanceTaken", label: "Advance Payment to be Taken" },
    { id: "advanceAmount", label: "Advance Amount (₹)" },
    { id: "isBroker", label: "Is this order Through Broker" },
    { id: "brokerName", label: "Broker Name (If Order Through Broker)" },
    { id: "uploadSo", label: "Upload DO." },
    { id: "orderPunchRemarks", label: "Order Punch Remarks" },
    { id: "remark", label: "Remark" },
    { id: "revertDispatchRemarks", label: "Revert(Actual-Dispatch) Remarks" },
    { id: "revertPlanningRemarks", label: "Revert(Dispatch-Planning) Remarks" },
  ]

  const [visibleColumns, setVisibleColumns] = usePersistedColumns(
    "pre-approval",
    ["partySoDate", "orderNo", "customerName", "deliveryPurpose", "deliveryDate", "oilType", "ratePer15Kg", "ratePerLtr", "orderPunchRemarks", "revertDispatchRemarks", "revertPlanningRemarks"]
  )
  const [columnOrder, setColumnOrder] = useColumnOrder("pre-approval", PAGE_COLUMNS.map(c => c.id))
  const orderedVisibleCols = columnOrder
    .map(id => PAGE_COLUMNS.find(c => c.id === id))
    .filter((col): col is typeof PAGE_COLUMNS[0] => !!col && visibleColumns.includes(col.id))
  const handleColumnReorder = useCallback((newVisibleOrder: string[]) => {
    const hiddenCols = columnOrder.filter(id => !visibleColumns.includes(id))
    setColumnOrder([...newVisibleOrder, ...hiddenCols])
  }, [columnOrder, visibleColumns, setColumnOrder])
  const [isApproving, setIsApproving] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [preApprovalData, setPreApprovalData] = useState<any>(null)
  const [latestVarCalc, setLatestVarCalc] = useState<any>(null)
  const [varCalcHistory, setVarCalcHistory] = useState<any[]>([])
  const [productRates, setProductRates] = useState<{ [key: string]: { skuName: string; approvalQty: string; rate: string; remark: string; productName: string; rateOfMaterial: string; orderQty?: string; ratePerLtr?: string; ratePer15Kg?: string; convertedRate?: string; convSource?: string; rUsed?: string; tolerancePct?: string; rangeMin?: string; rangeMax?: string } }>({})
  const [selectedRows, setSelectedRows] = useState<string[]>([])
  const [isBulkDialogOpen, setIsBulkDialogOpen] = useState(false)
  const [revertRemarks, setRevertRemarks] = useState("")
  const [selectedProductRows, setSelectedProductRows] = useState<string[]>([])
  const [qtyValidationErrors, setQtyValidationErrors] = useState<{ [key: string]: string }>({})
  const [rateValidationErrors, setRateValidationErrors] = useState<{ [key: string]: string }>({})
  const [qtyInfoNotices, setQtyInfoNotices] = useState<{ [key: string]: string }>({})

  const [filterValues, setFilterValues] = useState({
    search: "",
    status: "",
    startDate: "",
    endDate: "",
    partyName: ""
  })

  const [activeTab, setActiveTab] = useState<"pending" | "history">("pending")
  const [pendingPage, setPendingPage] = useState(1)
  const limit = 20
  const [expandedOrders, setExpandedOrders] = useState<string[]>([])
  const [dialogNewProducts, setDialogNewProducts] = useState<{ [key: string]: any[] }>({})

  // Date formatting helper
  const formatDate = (dateStr: string) => {
    if (!dateStr || dateStr === "—") return "—";
    try {
      const date = new Date(dateStr);
      if (isNaN(date.getTime())) return dateStr;
      return date.toLocaleDateString("en-GB");
    } catch (e) {
      return dateStr;
    }
  };

  // SKU State
  const [skuMaster, setSkuMaster] = useState<string[]>([])

  // SKU Price List State
  const [showSkuPriceList, setShowSkuPriceList] = useState(false)
  const [skuRates, setSkuRates] = useState<any[]>([])
  const [loadingRates, setLoadingRates] = useState(false)
  const [calculatedPrices, setCalculatedPrices] = useState<{ [oilType: string]: any[] }>({})
  const [activeOilTab, setActiveOilTab] = useState<string>("")
  const [catalogContext, setCatalogContext] = useState<{ orderNo: string, oilWiseRates: any } | null>(null)

  // Fetch SKUs
  const fetchSkus = async () => {
    try {
      const response = await skuApi.getAll()
      if (response.success) {
        // Extract array from paginated response
        const skuData = response.data.skuDetails || (Array.isArray(response.data) ? response.data : [])
        setSkuMaster(skuData.map((sku: any) => sku.sku_name))
      }
    } catch (error: any) {
      console.error("Failed to fetch SKUs:", error)
      toast({
        title: "Warning",
        description: `Failed to load SKU list: ${extractErrorMessage(error, "Please try refreshing.")}`,
        variant: "destructive",
      })
    }
  }

  useEffect(() => {
    fetchSkus()
  }, [])

  const [skuSellingPrices, setSkuSellingPrices] = useState<any[]>([])

  // Helper for fuzzy matching SKU names with packing material
  const findPricingForSku = (skuName: string) => {
    if (!skuName || !skuSellingPrices.length) return null;

    const normalize = (s: string) =>
      (s || "").toUpperCase()
        .replace(/KGS/g, "KG")
        .replace(/LTRS/g, "LTR")
        .replace(/[^A-Z0-9]/g, "");

    const normalizedSku = normalize(skuName);

    // Find the most specific match (longest normalized packing material that matches)
    return skuSellingPrices
      .filter(sp => {
        const normalizedPM = normalize(sp.packing_material);
        return normalizedPM && normalizedSku.includes(normalizedPM);
      })
      .sort((a, b) => normalize(b.packing_material).length - normalize(a.packing_material).length)[0] || null;
  };

  // Name match first; if the SKU Pricing master has no row named like the SKU (e.g. "HK RBO 1 LTR PP (1*12)"),
  // match by the SKU master's own data: same pack type (PP/TIN/JAR...) and net oil = converted_kg x 1000 gm.
  const findPricingForSkuAsync = async (skuName: string) => {
    const byName = findPricingForSku(skuName);
    if (byName) return byName;
    try {
      const res: any = await skuApi.getAll({ search: skuName, all: "true" });
      const list = res?.data?.skuDetails || [];
      const m = list.find((x: any) => String(x.sku_name || "").toLowerCase() === skuName.toLowerCase());
      const netGm = parseFloat(m?.converted_kg) * 1000;
      const unit = String(m?.units || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (!m || !(netGm > 0) || !unit) return null;
      const cands = skuSellingPrices.filter(sp => {
        const pm = String(sp.packing_material || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
        return pm.endsWith(unit) && Math.abs(parseFloat(sp.net_oil_in_gm) - netGm) < 0.5;
      });
      return cands.length === 1 ? cands[0] : null;
    } catch { return null; }
  };

  // Normalize oil type string to canonical form ("Palm Oil", "Soya Oil", "Rice Oil", "General")
  const normalizeOilType = (oilType: string): string => {
    const s = (oilType || "").toLowerCase().trim();
    if (s.includes("palm") || s.includes("p.o")) return "Palm Oil";
    if (s.includes("soya") || s.includes("sbo") || s.includes("s.o")) return "Soya Oil";
    if (s.includes("rice") || s.includes("rbo") || s.includes("r.o")) return "Rice Oil";
    if (s.includes("sunflower")) return "Sunflower Oil";
    if (s === "general") return "General";
    return oilType.trim();
  };

  // Detect a specific oil type purely from SKU name keywords (returns null for General/Lite SKUs).
  const detectOilFromText = (text: string): string | null => {
    const s = (text || "").toLowerCase();
    if (s.includes("palm") || s.includes("p.o.")) return "Palm Oil";
    if (s.includes("soya") || s.includes("sbo") || s.includes("s.o.")) return "Soya Oil";
    if (s.includes("rice") || s.includes("rbo") || s.includes("r.o.")) return "Rice Oil";
    if (s.includes("sunflower") || s.includes("sun")) return "Sunflower Oil";
    return null;
  };

  const getItemAvailableQty = (p: any): number => {
    const rem = parseFloat(p?.remaining_dispatch_qty || p?.remainingDispatchQty || "0") || 0;
    const oq = parseFloat(p?.order_quantity || p?.orderQty || "0") || 0;
    return rem > 0 ? Math.min(rem, oq) : oq;
  };

  // Budget group belongs to the order line's oilType (e.g. "General", "Rice Oil"),
  // never the replacement SKU name chosen in Select SKU.
  const getBudgetOilLabel = (p: any): string =>
    normalizeOilType(p?.oilType || p?.productName || "");

  const getOrderQtyForOilType = (products: any[], oilType: string): number => {
    const target = normalizeOilType(oilType);
    if (!target) return 0;
    return (products || [])
      .filter((p: any) => !p._isNew && normalizeOilType(p.oilType || p.productName || "") === target)
      .reduce((sum: number, p: any) => sum + getItemAvailableQty(p), 0);
  };

  // Select SKU lists the CHILD items configured in Conversion Formula Master for the row's parent (Product Info).
  // Falls back to the oil-type list only when that parent has no formula.
  const activeFormulaList = (): any[] => (Array.isArray(skuRates) ? skuRates : ((skuRates as any)?.conversion_formulas || []))
    .filter((f: any) => (f.status ?? "Active") === "Active" && (f.approval_status ?? "approved") === "approved")
  const isParentOf = (f: any, product: any) =>
    String(f.base_sku_name || "").trim().toLowerCase() === String(product?.productName || "").trim().toLowerCase()
  // Select SKU lists the parent's Conversion Formula children first, followed by the other SKUs of the oil type.
  // A child WITHOUT a formula is allowed - its Converted Rate then comes from SKU Pricing.
  const fetchSkuOptionsForProduct = async (product: any, search: string) => {
    const base = await fetchSkuOptionsForOil(product?.oilType || product?.productName || "", search);
    if (product?._isNew || !String(product?.productName || "").trim()) return base;
    let formulas: any[] = activeFormulaList();
    if (formulas.length === 0) {
      const fr: any = await conversionFormulaApi.getAll({ all: "true" });
      const all: any[] = Array.isArray(fr?.data) ? fr.data : (fr?.data?.conversion_formulas || []);
      formulas = all.filter((f: any) => (f.status ?? "Active") === "Active" && (f.approval_status ?? "approved") === "approved");
    }
    const q = (search || "").trim().toLowerCase();
    const childNames = Array.from(new Set(
      formulas.filter((f: any) => isParentOf(f, product) && f.child_sku_name).map((f: any) => String(f.child_sku_name))
    )).filter((n) => !q || n.toLowerCase().includes(q));
    const seen = new Set(childNames);
    return {
      options: [
        ...childNames.map((n) => ({ value: n, label: n })),
        ...base.options.filter((o: any) => !seen.has(o.value)),
      ],
      hasMore: base.hasMore,
    };
  };

  const fetchSkuOptionsForOil = async (oilType: string, search: string) => {
    const res = await skuApi.getAll({ search, all: "true" });
    const rawList: any[] = res?.data?.skuDetails || (Array.isArray(res?.data) ? res.data : []);
    const activeList = rawList.filter(
      (sku: any) => (sku.status ?? "Active") === "Active" && sku.approval_status !== "rejected"
    );
    const productOilType = (oilType || "").toLowerCase().trim();
    const isGeneralOrUnfiltered = !productOilType || productOilType === "general" || productOilType === "unknown";
    const filtered = isGeneralOrUnfiltered
      ? activeList
      : activeList.filter((sku: any) => {
          const skuLower = (sku.sku_name || "").toLowerCase();
          if (productOilType.includes("palm")) return skuLower.includes("palm") || skuLower.includes("p.o.");
          if (productOilType.includes("rice") || productOilType.includes("rbo")) return skuLower.includes("rbo") || skuLower.includes("rice") || skuLower.includes("r.o.");
          if (productOilType.includes("soya") || productOilType.includes("sbo")) return skuLower.includes("sbo") || skuLower.includes("soya") || skuLower.includes("s.o.");
          if (productOilType.includes("sunflower")) return skuLower.includes("sun");
          return true;
        });
    return {
      options: filtered.map((sku: any) => ({ value: sku.sku_name, label: sku.sku_name })),
      hasMore: false,
    };
  };

  /**
   * Robustly formats a date string or object to YYYY-MM-DD based on local time.
   * This avoids the "day-shift" bug caused by toISOString() or UTC-based comparisons.
   */
  const formatToLocalYYYYMMDD = (dateInput: string | Date | null | undefined): string | null => {
    if (!dateInput) return null;
    const d = new Date(dateInput);
    if (isNaN(d.getTime())) return null;

    // Extract local parts
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
  };

  // Find the best matching var_calc record for a given oil type and DO date
  // Walks backwards: finds the record with greatest calculation_date <= targetDate for that oil_type
  const findVarCalcForOilAndDate = (oilType: string, doDate: string): any | null => {
    if (!varCalcHistory.length || !oilType || !doDate) return null;

    const normalizedOil = normalizeOilType(oilType);

    // Support robust comparison by normalizing both to YYYY-MM-DD local strings
    const targetDateStr = formatToLocalYYYYMMDD(doDate);
    if (!targetDateStr) return null;

    // --- DIAGNOSTIC LOGS (remove after debugging) ---
    console.log(`[VAR_CALC_DEBUG] Input: oilType="${oilType}", doDate="${doDate}"`);
    console.log(`[VAR_CALC_DEBUG] Normalized: oil="${normalizedOil}", targetDateStr="${targetDateStr}"`);
    console.log(`[VAR_CALC_DEBUG] Total varCalcHistory records: ${varCalcHistory.length}`);

    // Log the first 5 history records to see what raw data looks like
    varCalcHistory.slice(0, 10).forEach((vc: any, i: number) => {
      const vcLocal = formatToLocalYYYYMMDD(vc.calculation_date);
      console.log(`[VAR_CALC_DEBUG] History[${i}]: id=${vc.id}, oil_type="${vc.oil_type}", calculation_date="${vc.calculation_date}", localDate="${vcLocal}"`);
    });
    // --- END DIAGNOSTIC LOGS ---

    // Filter by oil_type, then find those with calculation_date <= targetDate string
    const oilMatches = varCalcHistory.filter(vc => {
      if (!vc.oil_type) return false;
      return normalizeOilType(vc.oil_type) === normalizedOil;
    });
    console.log(`[VAR_CALC_DEBUG] Oil type matches: ${oilMatches.length}`);

    const matches = oilMatches
      .filter(vc => {
        const vcDateStr = formatToLocalYYYYMMDD(vc.calculation_date);
        if (!vcDateStr) return false;
        const pass = vcDateStr <= targetDateStr;
        if (!pass) {
          console.log(`[VAR_CALC_DEBUG] EXCLUDED: id=${vc.id}, vcDate="${vcDateStr}" > targetDate="${targetDateStr}"`);
        }
        return pass;
      })
      .sort((a, b) => {
        const dateA = formatToLocalYYYYMMDD(a.calculation_date) || "";
        const dateB = formatToLocalYYYYMMDD(b.calculation_date) || "";

        if (dateA !== dateB) {
          return dateB.localeCompare(dateA); // Reverse chronological
        }

        // Tie-breaker: use ID if available to ensure deterministic latest record
        return (Number(b.id) || 0) - (Number(a.id) || 0);
      });

    const selected = matches[0] || null;
    if (selected) {
      console.log(`[VAR_CALC_DEBUG] SELECTED: id=${selected.id}, date="${selected.calculation_date}", localDate="${formatToLocalYYYYMMDD(selected.calculation_date)}", gt=${selected.gt}`);
    } else {
      console.log(`[VAR_CALC_DEBUG] NO MATCH FOUND after date filter. Matches count: ${matches.length}`);
    }

    return selected;
  };

  // Dynamically compute landing cost based on oil-type specific GT
  // Formula: (GT / 1000) * net_oil_in_gm + packing_cost
  const computeDynamicLandingCost = (skuName: string, oilType: string, doDate: string) => {
    const pricing = findPricingForSku(skuName);
    if (!pricing) return null;

    // For General lines, infer oil type from the selected SKU if it specifies one;
    // General/Lite SKUs have no var_calc row so skip landing cost clamping cleanly.
    const normOil = normalizeOilType(oilType);
    const effectiveOil = normOil && normOil.toLowerCase() !== "general"
      ? normOil
      : (detectOilFromText(skuName) || "");
    if (!effectiveOil) return null;

    const varCalcMatch = findVarCalcForOilAndDate(effectiveOil, doDate);
    if (!varCalcMatch) {
      return {
        landingCost: 0,
        margin: parseFloat(pricing.margin) || 0,
        noVarCalc: true,
        varCalcDate: null,
        originalPricing: pricing
      };
    }

    const gt = parseFloat(varCalcMatch.gt) || 0;
    const netOilInGm = parseFloat(pricing.net_oil_in_gm) || 0;
    const packingCost = parseFloat(pricing.packing_cost) || 0;
    const landingCost = (gt / 1000) * netOilInGm + packingCost;

    return {
      landingCost: landingCost,
      margin: parseFloat(pricing.margin) || 0,
      noVarCalc: false,
      varCalcDate: varCalcMatch.calculation_date,
      originalPricing: pricing
    };
  };

  // Fetch SKU Selling Prices
  useEffect(() => {
    const fetchSellingPrices = async () => {
      try {
        const response = await skuSellingPriceApi.getAll()
        const rawList = Array.isArray(response?.data) ? response.data : (response?.data?.skus || [])
        if (response.success && Array.isArray(rawList)) {
          setSkuSellingPrices(rawList.filter((r: any) => (r.status ?? "Active") === "Active"))
        }
      } catch (error) {
        console.error("Failed to fetch SKU selling prices:", error)
      }
    }

    fetchSellingPrices()
  }, [])

  // Calculate SKU prices based on formulas
  const calculateSkuPrices = (baseRatePer15Kg: number, baseRatePer1Ltr: number, formulasResponse: any) => {
    // API directly returns array in some cases or nested in data/conversion_formulas
    const rawFormulas = Array.isArray(formulasResponse)
      ? formulasResponse
      : (formulasResponse?.conversion_formulas || []);
    const formulas = rawFormulas.filter(
      (item: any) => (item.status ?? "Active") === "Active" && (item.approval_status ?? "approved") === "approved"
    );

    return formulas.map((item: any) => {
      let calculatedRate = 0;
      
      try {
        const baseName = (item.base_sku_name || '').toUpperCase();
        const isLtrBase = baseName.includes('1 LTR') || baseName.includes('1LTR');
        const baseRate = isLtrBase ? baseRatePer1Ltr : baseRatePer15Kg;

        if (!item.steps || item.steps.length === 0) {
           calculatedRate = baseRate;
        } else {
           calculatedRate = forwardEvaluateSteps(baseRate, item.steps);
        }
      } catch (error) {
        console.error(`Error calculating rate for ${item.child_sku_name}:`, error)
        calculatedRate = 0;
      }

      return {
        sku: item.child_sku_name || item.child_item_id, // Fallback to ID if name is missing
        formula: "Computed via Steps",
        calculatedRate: round2(calculatedRate).toString(),
        tolerancePct: item.tolerance_rate_pre_approval != null && item.tolerance_rate_pre_approval !== "" ? String(Number(item.tolerance_rate_pre_approval)) : null,
      }
    })
  }

  // Fetch SKU rates and calculate prices
  const fetchAndCalculateRates = async (specificOrderContext?: { orderNo: string, oilWiseRates: any }) => {
    setLoadingRates(true)
    setCatalogContext(specificOrderContext || null)

    try {
      const response = await conversionFormulaApi.getAll({ all: "true" })

      if (response.success) {
        setSkuRates(response.data)

        const oilWiseCalculations: { [oilType: string]: any[] } = {}

        if (specificOrderContext) {
          // Use only the specific order's rates
          Object.entries(specificOrderContext.oilWiseRates).forEach(([oilType, rates]: [string, any]) => {
            const baseRate15kg = rates.ratePer15Kg ? parseFloat(rates.ratePer15Kg) : 0
            const baseRateLtr = rates.ratePerLtr ? parseFloat(rates.ratePerLtr) : 0
            oilWiseCalculations[oilType] = calculateSkuPrices(baseRate15kg, baseRateLtr, response.data)
          })
        } else {
          // Legacy: Aggregate rates across all selected orders
          const selectedGroupItems = displayRows.filter(r => selectedRows.includes(r._rowKey))
          const allOilTypes = new Set<string>()

          selectedGroupItems.forEach(group => {
            if (group.oilWiseRates) {
              Object.keys(group.oilWiseRates).forEach(ot => allOilTypes.add(ot))
            }
          })

          allOilTypes.forEach(oilType => {
            let baseRate15kg = 0
            let baseRateLtr = 0

            for (const group of selectedGroupItems) {
              const rates = group.oilWiseRates?.[oilType]
              if (rates && (rates.ratePer15Kg && rates.ratePer15Kg !== "—" || rates.ratePerLtr && rates.ratePerLtr !== "—")) {
                baseRate15kg = rates.ratePer15Kg ? parseFloat(rates.ratePer15Kg) : 0
                baseRateLtr = rates.ratePerLtr ? parseFloat(rates.ratePerLtr) : 0
                if (baseRate15kg > 0 || baseRateLtr > 0) break;
              }
              if (baseRate15kg === 0 && group.ratePer15Kg) baseRate15kg = parseFloat(group.ratePer15Kg)
              if (baseRateLtr === 0 && group.ratePerLtr) baseRateLtr = parseFloat(group.ratePerLtr)
              if (baseRate15kg > 0 || baseRateLtr > 0) break;
            }

            oilWiseCalculations[oilType] = calculateSkuPrices(baseRate15kg, baseRateLtr, response.data)
          })
        }

        setCalculatedPrices(oilWiseCalculations)

        const oilTypes = Object.keys(oilWiseCalculations)
        if (oilTypes.length > 0 && (!activeOilTab || !oilTypes.includes(activeOilTab))) {
          setActiveOilTab(oilTypes[0])
        }
      }
    } catch (error: any) {
      console.error("Failed to fetch SKU rates:", error)
      toast({
        title: "Error",
        description: `Failed to load SKU rates: ${extractErrorMessage(error)}`,
        variant: "destructive"
      })
    } finally {
      setLoadingRates(false)
    }
  }



  // Map backend data (snake_case) to frontend format (camelCase)
  const mapBackendOrderToFrontend = (backendOrder: any) => {
    return {
      id: backendOrder.id,
      doNumber: backendOrder.order_no,
      orderNo: backendOrder.order_no,
      customerName: backendOrder.customer_name,
      orderType: backendOrder.order_type,
      orderCategory: backendOrder.order_category, // Stock Transfer / Sales
      customerType: backendOrder.customer_type,
      orderPurpose: backendOrder.order_type_delivery_purpose,
      deliveryDate: backendOrder.delivery_date,
      startDate: backendOrder.start_date,
      endDate: backendOrder.end_date,
      soDate: backendOrder.party_so_date,
      contactPerson: backendOrder.customer_contact_person_name,
      whatsappNo: backendOrder.customer_contact_person_whatsapp_no,
      customerAddress: backendOrder.customer_address,
      paymentTerms: backendOrder.payment_terms,
      advancePaymentTaken: backendOrder.advance_payment_to_be_taken,
      advanceAmount: backendOrder.advance_amount,
      isBrokerOrder: backendOrder.is_order_through_broker,
      brokerName: backendOrder.broker_name,
      transportType: backendOrder.type_of_transporting,
      depoName: backendOrder.depo_name,
      orderPunchRemarks: backendOrder.order_punch_remarks,
      uploadSo: backendOrder.upload_so,
      remark: backendOrder.remark,
      totalWithGst: backendOrder.total_with_gst,
      revertDispatchRemarks: backendOrder.revert_dispatch_remarks || "",
      revertPlanningRemarks: backendOrder.revert_planning_remarks || "",
      // Product info (for individual row from DB)
      preApprovalProducts: [{
        _pid: `${backendOrder.id}-${backendOrder.order_no}`,
        id: backendOrder.id,
        order_id: backendOrder.order_id,
        productName: backendOrder.product_name,
        oilType: backendOrder.oil_type,
        uom: backendOrder.uom,
        orderQty: backendOrder.order_quantity,
        order_quantity: backendOrder.order_quantity,
        remaining_dispatch_qty: backendOrder.remaining_dispatch_qty,
        altUom: backendOrder.alternate_uom,
        altQty: backendOrder.order_quantity,
        ratePerLtr: backendOrder.rate_per_ltr,
        ratePer15Kg: backendOrder.rate_per_15kg,
        rateOfMaterial: backendOrder.rate_of_material, // Map rate_of_material
        skuName: backendOrder.sku_name,
        approvalQty: backendOrder.approval_qty,
        order_category: backendOrder.order_category, // carry category to product level
      }]
    };
  };

  // Query for Pending Orders with numeric pagination
  const {
    data: pendingData,
    isLoading: isPendingLoading,
    refetch: refetchPending,
  } = useQuery({
    queryKey: ["pendingOrders", filterValues, pendingPage],
    queryFn: async () => {
      const response = await preApprovalApi.getPending({
        page: pendingPage,
        limit: limit,
        order_no: filterValues.search,
        customer_name: filterValues.partyName !== "all" ? filterValues.partyName : undefined,
        start_date: filterValues.startDate,
        end_date: filterValues.endDate,
      });
      return response.success ? response.data : { orders: [], pagination: { total: 0 } };
    },
    staleTime: 0,
    refetchOnWindowFocus: true,
  });

  const pendingOrders = useMemo(() => {
    return pendingData?.orders.map(mapBackendOrderToFrontend) || [];
  }, [pendingData]);


  // Reset pages when filters change
  useEffect(() => {
    setPendingPage(1);
  }, [filterValues]);

  // ── Refetch fresh data from DB whenever stage tab changes ──
  useEffect(() => {
    if (activeTab === "pending") {
      refetchPending();
    }
  }, [activeTab]);


  useEffect(() => {
    // Initial fetch - Latest Var Calc
    const fetchLatestVarCalc = async () => {
      try {
        const response = await varCalcApi.getLatest();
        if (response.success && response.data) {
          setLatestVarCalc(response.data);
        }
      } catch (error) {
        console.error("Failed to fetch latest variable parameters:", error);
      }
    };
    fetchLatestVarCalc();

    // Fetch full var_calc history for oil-type + date based landing cost calculation
    const fetchVarCalcHistory = async () => {
      try {
        const response = await varCalcApi.getAll();
        if (response.success && response.data) {
          setVarCalcHistory(response.data);
        }
      } catch (error) {
        console.error("Failed to fetch var calc history:", error);
      }
    };
    fetchVarCalcHistory();

    // Load Pre-Approval Draft Data (if any)
    const savedPreApprovalData = localStorage.getItem("preApprovalData");
    if (savedPreApprovalData) {
      setPreApprovalData(JSON.parse(savedPreApprovalData));
    }
  }, [])

  // Auto-calculate SKU prices when dialog opens
  useEffect(() => {
    if (isBulkDialogOpen && selectedRows.length > 0) {
      fetchAndCalculateRates()
    }
  }, [isBulkDialogOpen])

  const handleAddProductRow = async (baseDo: string, orderData: any) => {
    // Calculate next suffix (A, B, C...) by checking database AND local state
    const occupiedSuffixes = new Set<string>();

    // 1. Check local state
    [...(orderData._products || []), ...(dialogNewProducts[baseDo] || [])].forEach(p => {
      const id = p.orderNo || p._originalOrderId || "";
      if (id.startsWith(baseDo)) {
        const suffixPart = id.substring(baseDo.length);
        const match = suffixPart.match(/([A-Z])/i);
        if (match) occupiedSuffixes.add(match[1].toUpperCase());
      }
    });

    // 2. Check Database via API
    try {
      const dbSuffixes = await orderApi.getSuffixes(baseDo);
      if (dbSuffixes.success && Array.isArray(dbSuffixes.data)) {
        dbSuffixes.data.forEach((s: string) => occupiedSuffixes.add(s.toUpperCase()));
      }
    } catch (error) {
      console.error("Error fetching suffixes from DB:", error);
      // Fallback to local state only (already in occupiedSuffixes)
    }

    let charCode = 65; // 'A'
    while (occupiedSuffixes.has(String.fromCharCode(charCode))) {
      charCode++;
    }
    const nextSuffix = String.fromCharCode(charCode);
    const fullOrderNo = `${baseDo}${nextSuffix}`;

    const newId = `new-${Math.random().toString(36).substr(2, 9)}`;

    // Improved detection to group oil types
    const detectOilGroup = (oil: string, product: string) => {
      const s = (oil || product || "").toUpperCase();
      if (s.includes("PALM") || s.includes("P.O.")) return "PALM OIL";
      if (s.includes("RICE") || s.includes("RBO") || s.includes("R.O.")) return "RICE OIL";
      if (s.includes("SOYA") || s.includes("SBO") || s.includes("S.O.")) return "SOYA OIL";
      if (s.includes("SUNFLOWER") || s.includes("SUN")) return "SUNFLOWER OIL";
      return s || "UNKNOWN";
    };

    // Calculate remaining budget (order qty - approved qty) per oil group
    const allProducts = [...(orderData._products || []), ...(dialogNewProducts[baseDo] || [])];
    const budgetMap: Record<string, { total: number, approved: number, bestName: string }> = {};

    allProducts.forEach(p => {
      const group = detectOilGroup(p.oilType, p.productName);
      if (!budgetMap[group]) budgetMap[group] = { total: 0, approved: 0, bestName: p.oilType || p.productName || group };

      if (!p._isNew) {
        budgetMap[group].total += parseFloat(String(p.orderQty)) || 0;
      }

      const appQty = parseFloat(productRates[p._rowKey]?.approvalQty || p.approvalQty || "0") || 0;
      budgetMap[group].approved += appQty;
    });

    console.log("[DEBUG] Budget Calculation for Order:", baseDo, budgetMap);

    let bestOilType = orderData._products?.[0]?.oilType || orderData._products?.[0]?.productName || "PALM OIL";
    let maxRemaining = -Infinity;

    Object.entries(budgetMap).forEach(([group, stats]) => {
      const remaining = stats.total - stats.approved;
      console.log(`[DEBUG] Group: ${group}, Total: ${stats.total}, Approved: ${stats.approved}, Remaining: ${remaining}`);
      if (remaining > maxRemaining) {
        maxRemaining = remaining;
        bestOilType = stats.bestName;
      }
    });

    console.log("[DEBUG] Defaulting new SKU to:", bestOilType);

    const newProduct = {
      _pid: newId,
      id: null,
      productName: "",
      oilType: bestOilType, // Use the oil type with highest remaining budget
      uom: "Ltr",
      orderQty: "",
      rateOfMaterial: "0",
      _isNew: true,
      _baseDo: baseDo,
      _rowKey: `${baseDo}-${newId}`,
      _originalOrderId: fullOrderNo,
      _orderData: orderData
    };

    setDialogNewProducts(prev => ({
      ...prev,
      [baseDo]: [...(prev[baseDo] || []), newProduct]
    }));

    // Auto-select the new row and initialize rates
    setSelectedProductRows(prev => [...prev, newProduct._rowKey]);
    setProductRates(prev => ({
      ...prev,
      [newProduct._rowKey]: {
        productName: "",
        skuName: "",
        approvalQty: "",
        rateOfMaterial: "0",
        orderQty: "",
        rate: "",
        remark: ""
      }
    }));
  };

  const handleApproveWithAdditions = async (itemsToApprove: any[], skipIds: number[] = []) => {
    setIsApproving(true)
    try {
      const normalizeType = (t: string) => {
        const s = (t || "").toLowerCase();
        if (s.includes("palm") || s.includes("p.o")) return "palm";
        if (s.includes("rice") || s.includes("rbo") || s.includes("r.o")) return "rice";
        if (s.includes("soya") || s.includes("sbo") || s.includes("s.o")) return "soya";
        if (s.includes("sunflower") || s.includes("sun")) return "sunflower";
        return s;
      };

      // Preliminary validation
      for (const item of itemsToApprove) {
        const productKey = item._rowKey;
        const rateData = productRates[productKey];
        const product = item._product;

        const rateOfMaterial = parseFloat(rateData?.rateOfMaterial || product.rateOfMaterial || "0") || 0;
        const enteredRate = parseFloat(rateData?.rate) || 0;
        const isStockTransfer = (product?.order_category || product?._orderData?.orderCategory || "").toUpperCase() === "STOCK TRANSFER";

        if ((!rateData?.rate || parseFloat(rateData.rate) <= 0) && !isStockTransfer) {
          toast({
            title: "Rate Required",
            description: `Please enter a Final Rate for all selected products.`,
            variant: "destructive"
          });
          setIsApproving(false);
          return;
        }

        // Tolerance range and landing-cost range must overlap, otherwise no rate can satisfy both.
        {
          const dcForConflict = computeDynamicLandingCost(rateData?.skuName, product.oilType || product.productName || "", item._product?._orderData?.soDate || item._product?.soDate || "");
          const allowed = allowedRateRange(rateData, dcForConflict);
          if (allowed?.conflict) {
            toast({
              title: "Rate Ranges Do Not Overlap",
              description: `For ${rateData?.skuName || "the selected product"}, the tolerance range (₹${rateData?.rangeMin} – ₹${rateData?.rangeMax}) and the landing cost range do not overlap. Check the Conversion Formula tolerance or the Variable Parameters.`,
              variant: "destructive"
            });
            setIsApproving(false);
            return;
          }
        }

        // Final Rate must stay within the Converted Rate +/- tolerance range.
        if (rateOutsideRange(rateData)) {
          toast({
            title: "Final Rate Out of Range",
            description: `Final rate for ${rateData?.skuName || "the selected product"} must be between ₹${rateData?.rangeMin} and ₹${rateData?.rangeMax}.`,
            variant: "destructive"
          });
          setIsApproving(false);
          return;
        }

        // Approval Qty is mandatory in pre-approval — a blank qty would leave
        // remaining_dispatch_qty NULL and lose the approved quantity.
        if (!rateData?.approvalQty || !(parseFloat(rateData.approvalQty) > 0)) {
          toast({
            title: "Approval Qty Required",
            description: `Please enter the Approval Qty for all selected products.`,
            variant: "destructive"
          });
          setIsApproving(false);
          return;
        }

        // if (enteredRate < rateOfMaterial) {
        //   toast({
        //     title: "Invalid Rate",
        //     description: `Final rate for product in ${item._displayDo} cannot be less than ₹${rateOfMaterial.toFixed(2)}.`,
        //     variant: "destructive"
        //   });
        //   setIsApproving(false);
        //   return;
        // }

        // Selling Price Validation (Landing Cost & Margin) - oil-type + DO-date aware
        const productOilType = product.oilType || product.productName || "";
        const doDate = item._product?._orderData?.soDate || item._product?.soDate || "";
        const dynamicCost = computeDynamicLandingCost(rateData?.skuName, productOilType, doDate);
        if (dynamicCost && !dynamicCost.noVarCalc && dynamicCost.landingCost > 0) {
          const minAllowed = dynamicCost.landingCost;
          const marginPercent = dynamicCost.margin;
          const maxAllowed = minAllowed * (1 + marginPercent / 100);

          if (enteredRate < minAllowed) {
            toast({
              title: "Rate Too Low",
              description: `Final rate for ${rateData?.skuName} is below landing cost (₹${fmtAmount(minAllowed)}).`,
              variant: "destructive"
            });
            setIsApproving(false);
            return;
          }

          if (enteredRate > maxAllowed) {
            toast({
              title: "Rate Too High",
              description: `Final rate for ${rateData?.skuName} exceeds allowed margin (Max ₹${fmtAmount(maxAllowed)}).`,
              variant: "destructive"
            });
            setIsApproving(false);
            return;
          }
        }
      }

      const successfulApprovals: any[] = []
      const failedApprovals: any[] = []

      // Pre-calculate total budget to deduct from non-approved orders per (DO + Oil Category).
      // Includes: new SKU qtys + any excess approval qty on existing orders (over their own order_quantity).
      const newSkuBudgetMap: Record<string, number> = {};
      itemsToApprove.forEach(item => {
        const p = item._product;
        const cat = normalizeType(getBudgetOilLabel(p));
        const key = `${p._baseDo}_${cat}`;
        if (p._isNew) {
          // New SKU: entire qty comes from existing orders' budget
          newSkuBudgetMap[key] = (newSkuBudgetMap[key] || 0) + (parseFloat(productRates[item._rowKey]?.approvalQty || "0") || 0);
        } else {
          // Existing order: only the excess beyond its own qty needs cascading
          const approvalQty = parseFloat(productRates[item._rowKey]?.approvalQty || "0") || 0;
          const ownQty = getItemAvailableQty(p);
          const excess = Math.max(0, approvalQty - ownQty);
          if (excess > 0) {
            newSkuBudgetMap[key] = (newSkuBudgetMap[key] || 0) + excess;
          }
        }
      });

      console.log("[DEBUG] Cascade Budget Map:", newSkuBudgetMap);

      // Server-side-safe budget guard: recompute group totals at submission time.
      // Budget = ALL existing orders in the group (selected + non-selected).
      // Approved = sum of approval qtys for items being submitted now.
      const submissionBudgetCheck: Record<string, { budget: number; approved: number }> = {};
      // Count budget from every existing order in scope (selected or not)
      allProductsFromSelectedOrders.forEach((p: any) => {
        if (p._isNew) return;
        const cat = normalizeType(getBudgetOilLabel(p));
        const key = `${p._baseDo}_${cat}`;
        if (!submissionBudgetCheck[key]) submissionBudgetCheck[key] = { budget: 0, approved: 0 };
        submissionBudgetCheck[key].budget += getItemAvailableQty(p);
      });
      // Count total approval being requested now
      for (const item of itemsToApprove) {
        const p = item._product;
        const cat = normalizeType(getBudgetOilLabel(p));
        const key = `${p._baseDo}_${cat}`;
        if (!submissionBudgetCheck[key]) submissionBudgetCheck[key] = { budget: 0, approved: 0 };
        submissionBudgetCheck[key].approved += parseFloat(productRates[item._rowKey]?.approvalQty || "0") || 0;
      }
      for (const [key, { budget, approved }] of Object.entries(submissionBudgetCheck)) {
        if (approved > budget) {
          const oilCat = key.split('_').slice(1).join('_');
          toast({
            title: "Over Budget",
            description: `Total approval qty (${approved}) exceeds available order qty (${budget}) for ${oilCat}. Please correct the quantities.`,
            variant: "destructive"
          });
          setIsApproving(false);
          return;
        }
      }

      // Resolve a SKU name (the combobox only round-trips a name) to its master
      // id. Only hits the network when a SKU is actually being set/changed.
      // MUST use skuApi (/api/v1/skus, v2-native masterLookup against the local
      // skus table) - NOT skuDetailsApi (/api/v1/sku-details), which still reads
      // production RDS and returns ids that don't exist in the local v2 mirror,
      // so using it here would violate order_items' FK to skus.
      const resolveSku = async (skuName?: string): Promise<any | undefined> => {
        if (!skuName) return undefined;
        const res = await skuApi.getAll({ search: skuName, all: "true" });
        const list = res?.data?.skuDetails || [];
        return (
          list.find((s: any) => (s.sku_name || '').toLowerCase() === skuName.toLowerCase() && (s.status ?? "Active") === "Active") ||
          list.find((s: any) => (s.sku_name || '').toLowerCase() === skuName.toLowerCase())
        );
      };

      // New SKU lines: inserted onto the EXISTING order (v2 supports multiple line
      // items per order natively). Their own qty is never reduced - the cascade
      // budget below funds them by deducting from siblings. Submitted in the SAME
      // atomic submitBatch call as the approvals, so a bad SKU/order rolls back
      // everything instead of leaving an orphaned, unbudgeted row.
      const newItemPayloads: Array<{ orderId: number; skuId: number;[key: string]: any }> = [];
      for (const item of itemsToApprove.filter((i: any) => i._product._isNew)) {
        const product = item._product
        const rateData: any = productRates[item._rowKey]
        const skuName = rateData?.skuName;
        if (!skuName) {
          toast({ title: "SKU Required", description: `Please select a SKU for every checked row.`, variant: "destructive" });
          setIsApproving(false);
          return;
        }
        const orderId = product._orderData?._products?.[0]?.order_id;
        const resolvedSku = await resolveSku(skuName);
        const skuId = resolvedSku?.id;

        if (!orderId) {
          toast({ title: "Missing Order", description: `Could not determine which order to add "${skuName}" to.`, variant: "destructive" });
          setIsApproving(false);
          return;
        }
        if (!skuId) {
          toast({ title: "Unknown SKU", description: `Could not match "${skuName}" to a known product. Please pick a SKU from the list.`, variant: "destructive" });
          setIsApproving(false);
          return;
        }

        newItemPayloads.push({
          orderId,
          skuId,
          uom: resolvedSku?.main_uom || product.uom,
          oilType: product.oilType || "",
          orderQuantity: parseFloat(rateData?.approvalQty || "0"),
          rateOfMaterial: rateData?.rate ? parseFloat(rateData.rate) : parseFloat(rateData?.rateOfMaterial || "0"),
          ratePerLtr: rateData?.ratePerLtr ? parseFloat(rateData.ratePerLtr) : undefined,
        });
      }

      // Existing-item approvals (v2-native camelCase; the adapter already sets
      // product.id to the order_item id for this stage).
      const approvalPayloads: Array<{ id: number;[key: string]: any }> = [];
      for (const item of itemsToApprove.filter((i: any) => !i._product._isNew)) {
        const product = item._product
        const rateData: any = productRates[item._rowKey]
        const approvalQtyForThis = rateData?.approvalQty ? parseFloat(rateData.approvalQty) : 0;

        // The SKU combobox only round-trips a NAME - resolve it only when it
        // actually differs from what's already on this line.
        const currentSkuName = product.sku_name || product.productName;
        const newSkuName = rateData?.skuName;
        const resolvedSku = (newSkuName && newSkuName !== currentSkuName) ? await resolveSku(newSkuName) : undefined;
        const skuId = resolvedSku?.id;

        approvalPayloads.push({
          id: product.id,
          approvalQty: approvalQtyForThis || undefined,
          skuId,
          rate: rateData?.rate ? parseFloat(rateData.rate) : (product.rateOfMaterial ? parseFloat(product.rateOfMaterial) : undefined),
          ratePerLtr: (rateData?.ratePerLtr || product.rate_per_ltr || product.ratePerLtr) ? parseFloat(rateData?.ratePerLtr || product.rate_per_ltr || product.ratePerLtr) : undefined,
          userId: user?.id || undefined,
        });
      }

      // Build cascade budget array — backend distributes this AFTER splits are created,
      // so it correctly targets split remainders that didn't exist on the frontend yet.
      const cascadeBudgetByKey: Record<string, { base_do: string; oil_type: string; qty: number }> = {};
      for (const item of itemsToApprove) {
        const p = item._product;
        const cat = normalizeType(getBudgetOilLabel(p));
        const key = `${p._baseDo}_${cat}`;
        const rawOilType = p.oilType || p.productName || "";
        let budgetQty = 0;
        if (p._isNew) {
          budgetQty = parseFloat(productRates[item._rowKey]?.approvalQty || "0") || 0;
        } else {
          const approvalQty = parseFloat(productRates[item._rowKey]?.approvalQty || "0") || 0;
          const _ownR = parseFloat(p.remaining_dispatch_qty || p.remainingDispatchQty || "0") || 0;
          const _ownQ = parseFloat(p.order_quantity || p.orderQty || "0") || 0;
          const ownQty = _ownR > 0 ? Math.min(_ownR, _ownQ) : _ownQ;
          budgetQty = Math.max(0, approvalQty - ownQty);
        }
        if (budgetQty <= 0) continue;
        if (!cascadeBudgetByKey[key]) cascadeBudgetByKey[key] = { base_do: p._baseDo, oil_type: rawOilType, qty: 0 };
        cascadeBudgetByKey[key].qty += budgetQty;
      }
      const cascadeBudgets = Object.values(cascadeBudgetByKey).filter(b => b.qty > 0);

      console.log("[DEBUG] Cascade Budgets (server-side):", cascadeBudgets);

      if (approvalPayloads.length > 0 || cascadeBudgets.length > 0 || newItemPayloads.length > 0) {
        try {
          await preApprovalApi.submitBatch({ approvals: approvalPayloads, cascadeBudgets, skipIds, newItems: newItemPayloads });
          itemsToApprove.forEach((i: any) => successfulApprovals.push(i));
        } catch (error: any) {
          console.error('Batch submission failed — all approvals, new SKU lines, and deductions rolled back:', error)
          // Preserve error.code so a stale-write (409) conflict can be told apart below.
          itemsToApprove.forEach((i: any) =>
            failedApprovals.push({ item: i, error: error?.message || "Batch failed", code: error?.code })
          )
        }
      }

      if (successfulApprovals.length > 0) {
        toast({ title: "Success", description: "Approvals and additions processed." });
        await refetchPending();
        queryClient.invalidateQueries({ queryKey: ["pre-approval-history"] });
        setDialogNewProducts({});
      }

      // Split failures: a stale-write conflict (409) rolls back the whole atomic batch —
      // the row was already processed or moved by another user. Show a dedicated message
      // and always refetch so phantom rows drop off, even though nothing succeeded.
      const staleApprovals = failedApprovals.filter((f: any) => isStaleWriteError(f));
      const otherApprovals = failedApprovals.filter((f: any) => !isStaleWriteError(f));

      if (staleApprovals.length > 0) {
        toast({ title: "Already Processed", description: "Some order(s) were already processed or moved by another user. Refreshing the list…", variant: "destructive" });
        if (successfulApprovals.length === 0) {
          await refetchPending();
          queryClient.invalidateQueries({ queryKey: ["pre-approval-history"] });
        }
      }

      if (otherApprovals.length > 0) {
        // Surface the real backend reason (e.g. "cannot change the product of a line
        // that already has dispatched shipments") instead of a generic count.
        const messages = Array.from(new Set(otherApprovals.map((f: any) => f.error).filter(Boolean)));
        toast({ title: "Failed", description: messages[0] || "Some items failed to process.", variant: "destructive" });
      }

      setSelectedRows([])
      setIsBulkDialogOpen(false)
      setProductRates({})
    } finally {
      setIsApproving(false)
    }
  }

  const handleSkuSelection = async (sku: string, rowKey: string, product: any, orderContext: any) => {
    if (!sku) {
      setProductRates(prev => ({
        ...prev,
        [rowKey]: {
          ...prev[rowKey],
          skuName: "",
          productName: product.oilType || product.productName || "",
          rateOfMaterial: "0",
          rate: "",
        }
      }));
      setRateValidationErrors(prev => {
        const next = { ...prev };
        delete next[rowKey];
        return next;
      });
      return;
    }

    // Normalize SKU for better matching
    const normalizeSku = (skuName: string) => {
      let n = (skuName || "").toUpperCase();
      // 1. Remove pack info like 1*12 or 1 * 12 before stripping noise
      n = n.replace(/\d+\s*\*\s*\d+/g, ' ');
      // 2. Clear separators
      n = n.replace(/[\/\(\)\*\-\,]/g, ' ');
      // 3. Standardize units
      n = n.replace(/\bKGS\b/g, 'KG');
      n = n.replace(/\bLTRS\b/g, 'LTR');
      n = n.replace(/\bMLT\b/g, 'ML');
      n = n.replace(/\b0+(\d)/g, '$1'); // 01 -> 1
      // 4. Remove oil types and generic prefixes
      n = n.replace(/\b(HK|SBO|RBO|PO|PALM|RICE|SOYA|OIL|SUNFLOWER|S\.O\.|R\.O\.|P\.O\.)\b/g, '');
      return n.replace(/\s+/g, ' ').trim();
    };

    // Extract core SKU tokens (size + type)
    const extractCoreTokens = (skuName: string) => {
      const normalized = normalizeSku(skuName);
      // Extract key tokens like "1 LTR PP" or "15 KG JAR"
      const tokens = normalized.split(' ').filter(t => t.length > 0);
      // Focus on size + unit + type
      return tokens.slice(0, 3).join(' ');
    };

    // Extract SKU portion from full product name
    const extractSku = (productName: string) => {
      const prefixes = ['HK Palm Oil ', 'HK RBO ', 'HK SBO ', 'HK PALM OIL ', 'HK '];
      let extracted = productName;
      for (const prefix of prefixes) {
        if (productName.toUpperCase().startsWith(prefix.toUpperCase())) {
          extracted = productName.substring(prefix.length).trim();
          break;
        }
      }
      return extracted.replace(/\bKGS\b/gi, 'KG');
    };

    const skuForRate = extractSku(sku);
    const normalizedSelected = normalizeSku(skuForRate);
    const coreTokensSelected = extractCoreTokens(skuForRate);

    // Use calculated rate from SKU Price List if available
    let rateValue = "";

    console.log("Selected SKU:", sku);
    console.log("Extracted SKU:", skuForRate);
    console.log("Normalized Selected:", normalizedSelected);
    console.log("Core Tokens Selected:", coreTokensSelected);
    console.log("Available calculated prices:", calculatedPrices);

    // Detect oil type from the selected SKU name for accurate rate lookup
    const detectOilTypeFromSku = (skuName: string) => {
      const s = (skuName || "").toUpperCase();
      // Use the exact casing that the Select options use (found in orderDetails._products)
      if (s.includes("RICE") || s.includes("RBO") || s.includes("R.O.") || s.includes("RO ")) return "Rice Oil";
      if (s.includes("SOYA") || s.includes("SBO") || s.includes("S.O.") || s.includes("SO ")) return "Soya Oil";
      if (s.includes("PALM") || s.includes("P.O.") || s.includes("PO ") || s.includes("P.O ")) return "Palm Oil";
      return null;
    };

    const detectedOilType = detectOilTypeFromSku(sku);
    const targetOilType = (detectedOilType || product.oilType || "Unknown").toUpperCase();

    // Use product's DO context for highly accurate calculation
    let pricesForOil = [];
    const oilRatesMap = orderContext?.oilWiseRates || {};

    // Find matching key in oilRatesMap (Palm Oil, Rice Oil, Soya Oil, etc.) with case-insensitive matching
    const contextOilKey = Object.keys(oilRatesMap).find(k => {
      const normalizedK = k.toUpperCase().replace(/\s+/g, '');
      const normalizedTarget = targetOilType.replace(/\s+/g, '');
      return normalizedK.includes(normalizedTarget) || normalizedTarget.includes(normalizedK);
    });

    let extractedRatePerLtr = 0;

    if (contextOilKey) {
      const rates = oilRatesMap[contextOilKey];
      const base15 = parseFloat(rates.ratePer15Kg?.toString().replace('₹', '')) || 0;
      const baseLtr = parseFloat(rates.ratePerLtr?.toString().replace('₹', '')) || 0;
      extractedRatePerLtr = baseLtr;
      if (base15 > 0 || baseLtr > 0) {
        console.log(`✓ Context Match: Found ${contextOilKey} rates for ${targetOilType} (15kg=${base15}, Ltr=${baseLtr})`);
        pricesForOil = calculateSkuPrices(base15, baseLtr, skuRates);
      }
    }

    // Fallback 1: Use product's own rates ONLY if its oil type matches the target
    if (pricesForOil.length === 0) {
      const prodOilType = (product.oilType || "").toUpperCase().replace(/\s+/g, '');
      const normTarget = targetOilType.replace(/\s+/g, '');

      if (prodOilType.includes(normTarget) || normTarget.includes(prodOilType)) {
        const raw15 = product.rate_per_15kg || product.ratePer15Kg;
        const rawLtr = product.rate_per_ltr || product.ratePerLtr;

        if (raw15 && rawLtr && raw15 !== "—" && rawLtr !== "—") {
          const base15 = parseFloat(raw15.toString().replace('₹', '')) || 0;
          const baseLtr = parseFloat(rawLtr.toString().replace('₹', '')) || 0;
          extractedRatePerLtr = baseLtr;
          if (base15 > 0 || baseLtr > 0) {
            console.log(`✓ Product Match: Using row rates for matching oil type ${targetOilType}`);
            pricesForOil = calculateSkuPrices(base15, baseLtr, skuRates);
          }
        }
      }
    }

    // Fallback 2: Global calculatedPrices with case-insensitive lookup
    if (pricesForOil.length === 0) {
      const matchingKey = Object.keys(calculatedPrices || {}).find(
        (k: string) => {
          const nk = k.toUpperCase().replace(/\s+/g, '');
          const nt = targetOilType.replace(/\s+/g, '');
          return nk.includes(nt) || nt.includes(nk);
        }
      );
      if (matchingKey) {
        console.log(`✓ Global Match: Found ${matchingKey} rates in global map`);
        pricesForOil = calculatedPrices[matchingKey];
      }
    }

    // Try multiple matching strategies
    let calculatedRateResult = null;

    // Strategy 1: Exact match with extracted SKU
    calculatedRateResult = pricesForOil.find((item: any) =>
      item.sku.toUpperCase() === skuForRate.toUpperCase()
    );

    // Strategy 2: Match with full SKU name
    if (!calculatedRateResult) {
      calculatedRateResult = pricesForOil.find((item: any) =>
        item.sku.toUpperCase() === sku.toUpperCase()
      );
    }

    // Strategy 3: Normalized matching
    if (!calculatedRateResult) {
      calculatedRateResult = pricesForOil.find((item: any) => {
        const normalizedItem = normalizeSku(item.sku);
        console.log(`Comparing normalized "${normalizedSelected}" with "${normalizedItem}"`);
        return normalizedItem === normalizedSelected;
      });
    }

    // Strategy 4: Core token matching (size + unit + type)
    if (!calculatedRateResult) {
      calculatedRateResult = pricesForOil.find((item: any) => {
        const coreTokensItem = extractCoreTokens(item.sku);
        console.log(`Comparing core tokens "${coreTokensSelected}" with "${coreTokensItem}"`);
        return coreTokensItem === coreTokensSelected;
      });
    }

    // Strategy 5: Token-based containment match (all selected tokens must be in item)
    if (!calculatedRateResult) {
      const selectedTokens = normalizedSelected.split(' ').filter(t => t.length > 0);
      if (selectedTokens.length >= 1) { // At least one identifier like "990" or "13KG"
        calculatedRateResult = pricesForOil.find((item: any) => {
          const itemTokens = normalizeSku(item.sku).split(' ').filter(t => t.length > 0);
          // Match if all selected tokens (like "990" and "PP") exist in the catalog SKU tokens
          return selectedTokens.every(st => itemTokens.includes(st));
        });
      }
    }

    if (calculatedRateResult) {
      console.log("✓ Found calculated rate:", calculatedRateResult);
      rateValue = calculatedRateResult.calculatedRate;
    } else {
      console.log("✗ No calculated rate found, fetching from database...");
      // Fallback: fetch stored rate from database using central api-service.
      // 404 simply means this SKU has no preset rate in sku_rate; user can enter Final Rate manually.
      const candidates = skuForRate && skuForRate !== sku ? [skuForRate, sku] : [sku];
      for (const candidate of candidates) {
        try {
          const response = await skuApi.getRateByName(candidate);
          const foundRate = response.success
            ? (response.rate !== undefined ? response.rate : response.data?.rate)
            : undefined;
          if (foundRate !== undefined && foundRate !== null && foundRate !== "") {
            rateValue = foundRate.toString();
            break;
          }
        } catch (err: any) {
          console.warn(`No preset DB rate found for SKU "${candidate}":`, err?.message || err);
        }
      }
    }

    // Parent (Product Info) rate -> child (Select SKU) via the Conversion Formula Master entry for that pair.
    // Converted Rate = formula(parent rate); Range = Converted Rate +/- that formula's tolerance %.
    let directInfo: { converted: number; tolerance: number | null; source: "formula" | "sku_pricing"; R?: number } | null = null;
    try {
      const parentName = String(product?.productName || "").trim().toLowerCase();
      const parentRate = parseFloat(String(product?.rateOfMaterial ?? "").replace(/[₹,]/g, ""));
      if (parentName && isFinite(parentRate) && parentRate > 0) {
        let rawFormulas: any[] = Array.isArray(skuRates) ? skuRates : ((skuRates as any)?.conversion_formulas || []);
        if (rawFormulas.length === 0) {
          const fr: any = await conversionFormulaApi.getAll({ all: "true" });
          rawFormulas = Array.isArray(fr?.data) ? fr.data : (fr?.data?.conversion_formulas || []);
        }
        const formulas = rawFormulas.filter(
          (x: any) => (x.status ?? "Active") === "Active" && (x.approval_status ?? "approved") === "approved"
        );
        const childName = String(sku || "").trim().toLowerCase();
        const f = formulas.find((x: any) =>
          String(x.base_sku_name || "").trim().toLowerCase() === parentName &&
          String(x.child_sku_name || "").trim().toLowerCase() === childName
        );
        if (f) {
          directInfo = {
            converted: round2(forwardEvaluateSteps(parentRate, f.steps || [])),
            tolerance: f.tolerance_rate_pre_approval != null && f.tolerance_rate_pre_approval !== "" ? Number(f.tolerance_rate_pre_approval) : null,
            source: "formula",
          };
          rateValue = directInfo.converted.toFixed(2);
        } else {
          // No Conversion Formula for this parent -> child pair: use SKU Pricing's VAR formula
          //   landing = (R / 1000) * net_oil_in_gm + packing_cost
          // 1) solve R from the parent's order rate, 2) evaluate the child's landing cost with that R.
          const parentPricing = await findPricingForSkuAsync(String(product?.productName || ""));
          const childPricing = await findPricingForSkuAsync(sku);
          const netP = parseFloat(parentPricing?.net_oil_in_gm), packP = parseFloat(parentPricing?.packing_cost) || 0;
          const netC = parseFloat(childPricing?.net_oil_in_gm), packC = parseFloat(childPricing?.packing_cost) || 0;
          if (parentPricing && childPricing && netP > 0 && netC > 0) {
            const R = ((parentRate - packP) * 1000) / netP;
            if (R > 0) {
              let defaultTol: number | null = null;
              try {
                const sres: any = await preApprovalSettingsApi.get();
                const dv = sres?.data?.default_tolerance_rate;
                defaultTol = dv !== null && dv !== undefined && dv !== "" ? Number(dv) : null;
              } catch { /* no default tolerance -> no Range */ }
              directInfo = { converted: round2((R / 1000) * netC + packC), tolerance: defaultTol, source: "sku_pricing", R };
              rateValue = directInfo.converted.toFixed(2);
            }
          }
        }
      }
    } catch (err) {
      console.warn("Direct parent->child conversion failed:", err);
    }

    // A converted rate is only valid when it comes from the parent -> child pair itself (its own formula or SKU Pricing).
    // The legacy catalog match below applies some OTHER base's formula (e.g. 1 LTR x 8.875) to the parent's rate -> wrong.
    const legacyAllowed = !!product?._isNew || !(product?.rateOfMaterial != null && product.rateOfMaterial !== "");
    if (!directInfo && !legacyAllowed) { rateValue = ""; }

    const finalRatePerLtr = extractedRatePerLtr || parseFloat(product.rate_per_ltr || product.ratePerLtr || "0");

    setProductRates(prev => ({
      ...prev,
      [rowKey]: {
        ...prev[rowKey],
        skuName: sku,
        productName: product.oilType || sku,
        // Rate (Mat.) stays the parent's own rate; only the Final Rate is pre-filled with the converted value.
        rateOfMaterial: (!product._isNew && product.rateOfMaterial != null && product.rateOfMaterial !== "") ? String(product.rateOfMaterial) : rateValue,
        rate: rateValue,
        ratePerLtr: finalRatePerLtr.toString(),
        ...(() => {
          // Converted Rate / Range only exist when the rate came from a conversion formula.
          const conv = directInfo ? directInfo.converted : ((calculatedRateResult && legacyAllowed) ? parseFloat(calculatedRateResult.calculatedRate) : NaN)
          const tol = directInfo ? directInfo.tolerance : (legacyAllowed && calculatedRateResult?.tolerancePct != null ? parseFloat(calculatedRateResult.tolerancePct) : null)
          const range = computeRange(conv, tol)
          return {
            convertedRate: isFinite(conv) ? conv.toFixed(2) : "",
            convSource: directInfo ? directInfo.source : "",
            rUsed: directInfo?.R !== undefined ? directInfo.R.toFixed(2) : "",
            tolerancePct: tol !== null ? String(tol) : "",
            rangeMin: range ? range.min.toFixed(2) : "",
            rangeMax: range ? range.max.toFixed(2) : "",
          }
        })()
      }
    }));

    setRateValidationErrors(prev => {
      const next = { ...prev };
      delete next[rowKey];
      return next;
    });

    // Only infer oilType for a newly added row if none is chosen yet;
    // never overwrite an existing Product Info selection (such as "General").
    if (detectedOilType && product._isNew && !product.oilType) {
      const baseDo = product._baseDo;
      setDialogNewProducts(prev => ({
        ...prev,
        [baseDo]: (prev[baseDo] || []).map(p =>
          p._pid === product._pid ? { ...p, oilType: detectedOilType } : p
        )
      }));
    }
  };



  const customerNames = Array.from(new Set(pendingOrders.map((order: any) => order.customerName || "Unknown"))) as string[]

  const destinationColumnsCount = visibleColumns.length + 1



  const filteredPendingOrders = useMemo(() => {
    return pendingOrders.filter((order: any) => {
      // API handles search, party name and date range.
      // We only need to handle the "Status" (On Time / Expire) filter if present
      if (!filterValues.status || filterValues.status === "all") return true

      const today = new Date()
      today.setHours(0, 0, 0, 0)
      
      // Use deliveryDate or soDate as fallback
      const orderDateStr = order.deliveryDate || order.soDate
      if (!orderDateStr) return true
      
      const deliveryDate = new Date(orderDateStr)
      if (filterValues.status === "expire") {
        return deliveryDate < today
      }
      if (filterValues.status === "on-time") {
        return deliveryDate >= today
      }
      return true
    })
  }, [pendingOrders, filterValues.status])
  // Group orders by base DO number (DO-022A, DO-022B → DO-022)
  const displayRows = useMemo(() => {
    const grouped: { [key: string]: any } = {}

    filteredPendingOrders.forEach((order: any) => {
      const originalOrderId = order.doNumber || order.orderNo || "DO/26-27/0001"

      // Strip suffix (A, B, C...) from DO number for grouping/display
      const baseDoMatch = originalOrderId.match(/^(DO[-\/](?:\d{2}-\d{2}\/)?\d+)/i)
      const baseDo = baseDoMatch ? baseDoMatch[1].toUpperCase() : originalOrderId

      // Group by Order Number (baseDo) instead of Customer Name
      const groupKey = baseDo

      const products = (order.preApprovalProducts && order.preApprovalProducts.length > 0)
        ? order.preApprovalProducts
        : (order.products || [])

      if (!grouped[groupKey]) {
        grouped[groupKey] = {
          ...order,
          _displayDo: baseDo,
          _allBaseDos: new Set([baseDo]),
          _rowKey: groupKey,
          _allProducts: [],
          _productCount: 0,
          _ordersMap: {} // Map to store details for each base DO
        }
      } else {
        grouped[groupKey]._allBaseDos.add(baseDo)
      }

      // Store/Update details for this base DO group
      if (!grouped[groupKey]._ordersMap[baseDo]) {
        grouped[groupKey]._ordersMap[baseDo] = {
          customerName: order.customerName,
          customerType: order.customerType,
          orderCategory: order.orderCategory, // e.g. "Stock Transfer" / "Sales"
          orderPurpose: order.orderPurpose,
          orderType: order.orderType,
          startDate: order.startDate,
          endDate: order.endDate,
          deliveryDate: order.deliveryDate,
          soDate: order.soDate,
          transportType: order.transportType,
          contactPerson: order.contactPerson,
          whatsappNo: order.whatsappNo,
          customerAddress: order.customerAddress,
          paymentTerms: order.paymentTerms,
          advancePaymentTaken: order.advancePaymentTaken,
          advanceAmount: order.advanceAmount,
          isBrokerOrder: order.isBrokerOrder,
          isOrderThrough: order.is_order_through || "Broker",
          brokerName: order.brokerName,
          depoName: order.depoName,
          orderPunchRemarks: order.orderPunchRemarks,
          remark: order.remark,
          totalWithGst: order.totalWithGst,
          revertDispatchRemarks: order.revertDispatchRemarks,
          revertPlanningRemarks: order.revertPlanningRemarks,
          _products: []
        }
      }

      // Aggregate products and link them to their original order ID
      products.forEach((prod: any) => {
        // Create a copy of the order data (excluding large arrays) to reference during processing
        const { _allProducts, _ordersMap, ...cleanOrderData } = grouped[groupKey]

        const productWithId = {
          ...prod,
          _originalOrderId: originalOrderId,
          _baseDo: baseDo,
          _rowKey: `${groupKey}-${prod._pid || prod.id}`,
          _orderData: cleanOrderData // Inject order data for use in submission/processing
        }
        grouped[groupKey]._allProducts.push(productWithId)
        grouped[groupKey]._ordersMap[baseDo]._products.push(productWithId)
      })

      grouped[groupKey]._productCount = grouped[groupKey]._allProducts.length
    })

    // Finalize display strings
    Object.values(grouped).forEach((grp: any) => {
      grp._displayDo = Array.from(grp._allBaseDos).join(", ")

      const allTransports = new Set<string>()
      Object.values(grp._ordersMap).forEach((order: any) => {
        if (order.transportType) allTransports.add(order.transportType)
      })
      grp.transportType = Array.from(allTransports).join(", ")

      const allPunchRemarks = new Set<string>()
      const allRemarks = new Set<string>()
      const allRevertDispatchRemarks = new Set<string>()
      const allRevertPlanningRemarks = new Set<string>()
      Object.values(grp._ordersMap).forEach((order: any) => {
        if (order.orderPunchRemarks) allPunchRemarks.add(order.orderPunchRemarks)
        if (order.remark) allRemarks.add(order.remark)
        if (order.revertDispatchRemarks) allRevertDispatchRemarks.add(order.revertDispatchRemarks)
        if (order.revertPlanningRemarks) allRevertPlanningRemarks.add(order.revertPlanningRemarks)
      })
      grp.orderPunchRemarks = Array.from(allPunchRemarks).join("; ")
      grp.remark = Array.from(allRemarks).join("; ")
      grp.revertDispatchRemarks = Array.from(allRevertDispatchRemarks).join("; ")
      grp.revertPlanningRemarks = Array.from(allRevertPlanningRemarks).join("; ")


      // Aggregate rate fields from ALL products for SKU Price List calculations
      // Handle cases where one row has 15kg rate and another has 1ltr rate
      let collected15KgRate: string | null = null
      let collected1LtrRate: string | null = null

      grp._allProducts?.forEach((product: any) => {
        const p15Rate = product.rate_per_15kg || product.ratePer15Kg;
        const p1LtrRate = product.rate_per_ltr || product.ratePerLtr;

        if (p15Rate && !collected15KgRate) {
          collected15KgRate = p15Rate
        }
        if (p1LtrRate && !collected1LtrRate) {
          collected1LtrRate = p1LtrRate
        }
      })

      grp.ratePer15Kg = collected15KgRate
      grp.ratePerLtr = collected1LtrRate

      // Create a map of oil type to rates for this DO group
      const oilWiseRates: { [key: string]: { ratePer15Kg: string | null, ratePerLtr: string | null } } = {}
      grp._allProducts?.forEach((product: any) => {
        const oilType = product.oil_type || product.oilType || "General"
        if (!oilWiseRates[oilType]) {
          oilWiseRates[oilType] = { ratePer15Kg: null, ratePerLtr: null }
        }

        const p15Rate = product.rate_per_15kg || product.ratePer15Kg;
        const p1LtrRate = product.rate_per_ltr || product.ratePerLtr;

        if (p15Rate && !oilWiseRates[oilType].ratePer15Kg) {
          oilWiseRates[oilType].ratePer15Kg = p15Rate
        }
        if (p1LtrRate && !oilWiseRates[oilType].ratePerLtr) {
          oilWiseRates[oilType].ratePerLtr = p1LtrRate
        }
      })
      grp.oilWiseRates = oilWiseRates

      // ALSO: Create a map of oil type to rates for EACH baseDo section
      Object.entries(grp._ordersMap).forEach(([baseDo, orderData]: [string, any]) => {
        const doOilWiseRates: { [key: string]: { ratePer15Kg: string | null, ratePerLtr: string | null } } = {}
        orderData._products?.forEach((product: any) => {
          const oilType = product.oil_type || product.oilType || "General"
          if (!doOilWiseRates[oilType]) {
            doOilWiseRates[oilType] = { ratePer15Kg: null, ratePerLtr: null }
          }

          const p15Rate = product.rate_per_15kg || product.ratePer15Kg;
          const p1LtrRate = product.rate_per_ltr || product.ratePerLtr;

          if (p15Rate && !doOilWiseRates[oilType].ratePer15Kg) {
            doOilWiseRates[oilType].ratePer15Kg = p15Rate
          }
          if (p1LtrRate && !doOilWiseRates[oilType].ratePerLtr) {
            doOilWiseRates[oilType].ratePerLtr = p1LtrRate
          }
        })
        orderData.oilWiseRates = doOilWiseRates
      })
    })

    return Object.values(grouped)
  }, [filteredPendingOrders])

  // ── Stage list table state (column search / date filter / sort / totals) ──
  // Session-scoped (survives refresh, cleared on a new session). Tab is remembered by the shell (persistKey).
  const [listView, patchListView, resetListView] = usePersistedFilters("pre-approval", {
    quickSearch: "",
    customerSel: "ALL",
    purposeSel: "ALL",
    orderTypeSel: "ALL",
  })
  const { quickSearch, customerSel, purposeSel, orderTypeSel } = listView
  const setQuickSearch = (v: string) => patchListView({ quickSearch: v })
  const setCustomerSel = (v: string) => patchListView({ customerSel: v })
  const setPurposeSel = (v: string) => patchListView({ purposeSel: v })
  const setOrderTypeSel = (v: string) => patchListView({ orderTypeSel: v })

  // Display row (formatted) per grouped order - computed once per data change
  const builtRows = useMemo(() => {
    const m = new Map<any, ReturnType<typeof buildPendingDisplayRow>>()
    displayRows.forEach((r: any) => m.set(r, buildPendingDisplayRow(r)))
    return m
  }, [displayRows])

  const PRE_NUMBER_COLS = ["orderQty", "altQty", "approvalQty", "totalWithGst"]
  const PRE_TOTAL_COLS = ["totalWithGst"]
  const PRE_DECIMALS: Record<string, number> = { orderQty: 3, altQty: 3, approvalQty: 3, totalWithGst: 2, ratePer15Kg: 2, ratePerLtr: 2, advanceAmount: 2, rateOfMaterial: 2 }
  // Numeric, rate and date columns are right aligned; everything else left.
  const PRE_RIGHT_COLS = [...PRE_NUMBER_COLS, "ratePer15Kg", "ratePerLtr", "advanceAmount", "rateOfMaterial", "partySoDate", "startDate", "endDate", "deliveryDate"]
  const preFmtCell = (id: string, v: any) => {
    const d = PRE_DECIMALS[id]
    if (d === undefined || v === null || v === undefined || v === "" || v === "—") return v
    if (isAmountCol(id)) return Number.isFinite(Number(v)) ? fmtAmount(v, d) : v
    return Number.isFinite(Number(v)) ? fmtNum(v, d) : v
  }
  const PRE_DATE_RAW: Record<string, string> = { partySoDate: "soDate", startDate: "startDate", endDate: "endDate", deliveryDate: "deliveryDate" }
  const PRE_TONES: Record<string, StageTotalTone> = { orderQty: "blue", approvalQty: "emerald", totalWithGst: "purple" }

  const stageCols = useMemo<StageColDef<any>[]>(
    () =>
      PAGE_COLUMNS.map((c) => {
        const isNum = PRE_NUMBER_COLS.includes(c.id)
        const rawDate = PRE_DATE_RAW[c.id]
        return {
          id: c.id,
          label: c.label,
          type: rawDate ? "date" : isNum ? "number" : "text",
          accessor: (r: any) => {
            if (rawDate) return r[rawDate]
            const v = (builtRows.get(r) as any)?.[c.id]
            if (isNum) {
              const n = parseFloat(String(v ?? ""))
              return isNaN(n) ? null : n
            }
            return v
          },
          noFilter: c.id === "uploadSo",
          total: PRE_TOTAL_COLS.includes(c.id),
        }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [builtRows]
  )

  const baseFilter = useCallback(
    (r: any) => {
      const b: any = builtRows.get(r)
      if (!b) return true
      if (customerSel !== "ALL" && b.customerName !== customerSel) return false
      if (purposeSel !== "ALL" && b.deliveryPurpose !== purposeSel) return false
      if (orderTypeSel !== "ALL" && b.orderType !== orderTypeSel) return false
      if (quickSearch.trim()) {
        const q = quickSearch.toLowerCase().trim()
        const hit = [b.orderNo, b.customerName, b.oilType, b.brokerName].some((v) => v && matchesSearch(String(v), q))
        if (!hit) return false
      }
      return true
    },
    [builtRows, customerSel, purposeSel, orderTypeSel, quickSearch]
  )

  const stageTable = useStageTable<any>({ rows: displayRows, columns: stageCols, baseFilter, persistKey: "pre-approval" })
  const sortedDisplayRows = stageTable.rows

  const preUniqueOf = (key: string) =>
    Array.from(new Set(Array.from(builtRows.values()).map((b: any) => b[key]).filter((v: any) => v && v !== "—").map(String))).sort()
  const uniqueCustomerOptions = useMemo(() => preUniqueOf("customerName"), [builtRows])
  const uniquePurposeOptions = useMemo(() => preUniqueOf("deliveryPurpose"), [builtRows])
  const uniqueOrderTypeOptions = useMemo(() => preUniqueOf("orderType"), [builtRows])

  const activeFiltersCount =
    (quickSearch.trim() ? 1 : 0) + (customerSel !== "ALL" ? 1 : 0) + (purposeSel !== "ALL" ? 1 : 0) + (orderTypeSel !== "ALL" ? 1 : 0) + stageTable.activeColumnFilterCount
  const clearAllFilters = () => {
    resetListView()
    stageTable.clearColumnFilters()
  }

  const toggleSelectAll = () => {
    const visibleKeys = sortedDisplayRows.map((r: any) => r._rowKey)
    if (visibleKeys.length > 0 && visibleKeys.every((k: string) => selectedRows.includes(k))) {
      setSelectedRows(prev => prev.filter(k => !visibleKeys.includes(k)))
    } else {
      setSelectedRows(prev => Array.from(new Set([...prev, ...visibleKeys])))
    }
  }

  const toggleSelectRow = (key: string) => {
    setSelectedRows(prev =>
      prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]
    )
  }

  const toggleSelectProductRow = (key: string, product?: any) => {
    setSelectedProductRows(prev => {
      const isCurrentlySelected = prev.includes(key)

      if (isCurrentlySelected) {
        setQtyValidationErrors(errs => { const n = { ...errs }; delete n[key]; return n })
        setRateValidationErrors(errs => { const n = { ...errs }; delete n[key]; return n })
        setQtyInfoNotices(info => { const n = { ...info }; delete n[key]; return n })
      } else if (product && !productRates[key]) {
        setProductRates(prevRates => ({
          ...prevRates,
          [key]: {
            productName: product.productName || product.oilType || "",
            skuName: product.skuName || "",
            approvalQty: product.approvalQty || "",
            rateOfMaterial: product.rateOfMaterial || "",
            orderQty: product.orderQty || "",  // Initialize orderQty from existing product
            rate: "",
            remark: ""
          }
        }))
      }

      return isCurrentlySelected ? prev.filter(k => k !== key) : [...prev, key]
    })
  }

  const handleNewProductOilChange = (baseDo: string, product: any, value: string, orderDetails: any) => {
    const rowKey = product._rowKey
    setDialogNewProducts(prev => ({
      ...prev,
      [baseDo]: (prev[baseDo] || []).map(p =>
        p._pid === product._pid ? { ...p, oilType: value } : p
      )
    }))
    setProductRates(prev => ({
      ...prev,
      [rowKey]: {
        ...prev[rowKey],
        productName: value,
        skuName: "",
        rateOfMaterial: "0",
        rate: "",
      }
    }))
    setRateValidationErrors(prev => { const n = { ...prev }; delete n[rowKey]; return n })
    const existingAppr = productRates[rowKey]?.approvalQty || ""
    if (existingAppr) {
      handleApprovalQtyChange(existingAppr, rowKey, { ...product, oilType: value }, orderDetails, baseDo)
    } else {
      setQtyValidationErrors(prev => { const n = { ...prev }; delete n[rowKey]; return n })
      setQtyInfoNotices(prev => { const n = { ...prev }; delete n[rowKey]; return n })
    }
  }

  const selectedItems = displayRows.filter(r => selectedRows.includes(r._rowKey))

  // Aggregate all products from selected items for the dialog summary count
  const allProductsFromSelectedOrders = useMemo(() => {
    return selectedItems.flatMap(order => {
      const existing = order._allProducts || [];
      // Extract baseDo from order details map (it's the key)
      const baseDoKey = Object.keys(order._ordersMap)[0];
      const nestedNew = dialogNewProducts[baseDoKey] || [];
      return [...existing, ...nestedNew];
    });
  }, [selectedItems, dialogNewProducts]);

  const handleRevertToOrderPunch = async () => {
    if (!revertRemarks.trim()) {
      toast({ title: "Validation Error", description: "Revert remarks are required", variant: "destructive" })
      return
    }
    const selectedProducts = allProductsFromSelectedOrders.filter((p: any) => selectedProductRows.includes(p._rowKey))
    const orderIds = Array.from(
      new Set(
        selectedProducts
          .map((p: any) => Number(p.order_id ?? p._orderData?._products?.[0]?.order_id))
          .filter((id: number) => Number.isFinite(id) && id > 0)
      )
    )
    if (orderIds.length === 0) {
      toast({ title: "Error", description: "No valid orders selected to revert", variant: "destructive" })
      return
    }
    setIsApproving(true)
    try {
      let ok = 0
      const errors: string[] = []
      for (const orderId of orderIds) {
        try {
          const res = await preApprovalApi.revert(orderId, revertRemarks.trim())
          if (res.success) ok++
          else errors.push(extractErrorMessage(res, `Failed to revert order #${orderId}`))
        } catch (err: any) {
          errors.push(extractErrorMessage(err, `Failed to revert order #${orderId}`))
        }
      }
      if (ok > 0) {
        toast({ title: "Reverted to Order Punch", description: `${ok} order(s) sent back to Order Punch.` })
        setIsBulkDialogOpen(false)
        setSelectedRows([])
        setSelectedProductRows([])
        setRevertRemarks("")
        await refetchPending()
        queryClient.invalidateQueries({ queryKey: ["pre-approval-history"] })
      }
      if (errors.length > 0) {
        toast({ title: ok > 0 ? "Partial Revert Failure" : "Revert Failed", description: errors[0], variant: "destructive" })
      }
    } finally {
      setIsApproving(false)
    }
  }

  function buildPendingDisplayRow(rawOrder: any) {
    const CUSTOMER_MAP: Record<string, string> = {
      cust1: "Acme Corp",
      cust2: "Global Industries",
      cust3: "Zenith Supply",
    }
    const oilTypes = rawOrder._allProducts?.map((p: any) => p.oilType || p.productName).filter(Boolean).join(", ") || "—"
    const firstProduct = rawOrder._allProducts?.[0]

    return {
      orderNo: rawOrder._displayDo,
      deliveryPurpose: rawOrder.orderPurpose || "Week On Week",
      customerType: rawOrder.customerType || "Existing",
      orderType: rawOrder.orderType || "Regular",
      partySoDate: formatDate(rawOrder.soDate),
      customerName: CUSTOMER_MAP[rawOrder.customerName] || rawOrder.customerName || "Acme Corp",
      startDate: formatDate(rawOrder.startDate),
      endDate: formatDate(rawOrder.endDate),
      deliveryDate: formatDate(rawOrder.deliveryDate),
      oilType: `${oilTypes} (${rawOrder._productCount} items)`,
      ratePerLtr: firstProduct?.ratePerLtr || "—",
      ratePer15Kg: firstProduct?.ratePer15Kg || "—",
      itemConfirm: rawOrder.itemConfirm?.toUpperCase() || "YES",
      productName: firstProduct?.productName || firstProduct?.oilType || "",
      uom: firstProduct?.uom || "",
      orderQty: (parseFloat(firstProduct?.order_quantity || firstProduct?.orderQty || "0") - parseFloat(firstProduct?.remaining_dispatch_qty || firstProduct?.remainingDispatchQty || "0")) || "—",
      altUom: firstProduct?.altUom || "",
      altQty: firstProduct?.altQty || "",
      approvalQty: firstProduct?.approvalQty || "—",
      totalWithGst: rawOrder.totalWithGst || "—",
      transportType: rawOrder.transportType || "—",
      contactPerson: rawOrder.contactPerson || "—",
      whatsapp: rawOrder.whatsappNo || "—",
      address: rawOrder.customerAddress || "—",
      paymentTerms: rawOrder.paymentTerms || "—",
      advanceTaken: rawOrder.advancePaymentTaken || "—",
      advanceAmount: rawOrder.advanceAmount || "—",
      isBroker: rawOrder.isBrokerOrder || "—",
      brokerName: rawOrder.brokerName || "—",
      uploadSo: "so_document.pdf",
      orderPunchRemarks: rawOrder.orderPunchRemarks || "—",
      revertDispatchRemarks: rawOrder.revertDispatchRemarks || "—",
      revertPlanningRemarks: rawOrder.revertPlanningRemarks || "—",
      products: rawOrder._allProducts || [],
    }
  }

  // Shared appr-qty handler (used by both desktop table and mobile cards).
  //
  // Budget is tracked PER OIL-TYPE GROUP, never across different oil types:
  //   • A group's budget = total order qty of the EXISTING (non-new) products of that oil type.
  //   • A newly added SKU of the same oil type SHARES that budget — it does not add to it.
  //   • The combined appr qty of every row in a group (existing + new SKUs) cannot exceed the group budget.
  // Since different oil types are separate groups, a single-product oil type is still
  // effectively capped at its own order qty (no cross-oil borrowing).
  const handleApprovalQtyChange = (value: string, rowKey: string, product: any, orderDetails: any, baseDo: string) => {
    const allProducts = [...orderDetails._products, ...(dialogNewProducts[baseDo] || [])]

    const oilOf = (p: any) => getBudgetOilLabel(p)
    const currentOil = oilOf(product)
    const oilLabel = currentOil || "order"

    // All rows that share this oil-type budget (existing products + new SKUs of same oil).
    const groupRows = currentOil
      ? allProducts.filter(p => oilOf(p) === currentOil)
      : [product]

    // Effective approval qty per row AFTER applying this edit to the edited row.
    const apprOf = (p: any) =>
      p._rowKey === rowKey
        ? (parseFloat(value) || 0)
        : (parseFloat(productRates[p._rowKey]?.approvalQty || "0") || 0)

    // Budget = order qty of EXISTING products of this oil type only (new SKUs draw from it).
    const groupBudget = groupRows
      .filter(p => !p._isNew)
      .reduce((sum, p) => { const _gr = parseFloat(p.remaining_dispatch_qty || p.remainingDispatchQty || "0") || 0; const _gq = parseFloat(p.order_quantity || p.orderQty || "0") || 0; return sum + (_gr > 0 ? Math.min(_gr, _gq) : _gq); }, 0)

    const groupApproved = groupRows.reduce((sum, p) => sum + apprOf(p), 0)
    // Stock Transfer: allow exceeding original qty (no hard block)
    const isStockTransfer = (product?.order_category || product?._orderData?.orderCategory || "").toUpperCase() === "STOCK TRANSFER"
    const overBudget = !isStockTransfer && groupApproved > groupBudget
    const sharedGroup = groupRows.length > 1
    const groupKeys = new Set(groupRows.map(p => p._rowKey))

    // For existing orders: how much this approval exceeds the order's own qty (cascade territory).
    const ownQty = !product._isNew
      ? (() => { const _or = parseFloat(product.remaining_dispatch_qty || product.remainingDispatchQty || "0") || 0; const _oq = parseFloat(product.order_quantity || product.orderQty || "0") || 0; return _or > 0 ? Math.min(_or, _oq) : _oq; })()
      : null
    const enteredQty = parseFloat(value) || 0
    const cascadeNeeded = ownQty !== null ? Math.max(0, enteredQty - ownQty) : 0

    // Recompute error for EVERY row in the group so siblings never keep a stale message.
    // Only hard-block when the group total exceeds the group budget (no qty exists anywhere).
    setQtyValidationErrors(prev => {
      const next = { ...prev }
      groupRows.forEach(p => {
        if (overBudget && apprOf(p) > 0) {
          next[p._rowKey] = groupBudget <= 0
            ? `No order qty available for ${oilLabel}`
            : `${oilLabel} total exceeds order qty (${groupBudget})`
        } else {
          delete next[p._rowKey]
        }
      })
      return next
    })

    // Simulate cascade across other visible products to show exactly where qty will come from.
    // avail = own order qty MINUS any approval qty already entered for that row in this batch.
    const otherSources = groupRows
      .filter(gp => !gp._isNew && gp._rowKey !== rowKey)
      .map(gp => {
        const _r = parseFloat(gp.remaining_dispatch_qty || gp.remainingDispatchQty || "0") || 0;
        const _q = parseFloat(gp.order_quantity || gp.orderQty || "0") || 0;
        const ownQty = _r > 0 ? Math.min(_r, _q) : _q;
        const alreadyApproved = parseFloat(productRates[gp._rowKey]?.approvalQty || "0") || 0;
        const avail = Math.max(0, ownQty - alreadyApproved);
        return { name: gp.productName || gp.product_name || "Product", orderNo: gp._originalOrderId || gp.orderNo || gp.order_no || "", avail };
      })
      .filter(s => s.avail > 0);

    const buildCascadeStr = (need: number) => {
      let rem = need;
      const parts: string[] = [];
      for (const src of otherSources) {
        if (rem <= 0) break;
        const take = Math.min(src.avail, rem);
        parts.push(`${src.orderNo || "Order"} (${take})`);
        rem -= take;
      }
      return parts.length > 0 ? parts.join(', ') : `other ${oilLabel} orders`;
    };

    // Recompute notice for every group row.
    setQtyInfoNotices(prev => {
      const next = { ...prev }
      groupRows.forEach(p => {
        const a = apprOf(p)
        if (p._rowKey === rowKey && !overBudget) {
          if (product._isNew && enteredQty > 0) {
            next[p._rowKey] = `New SKU: ${enteredQty} taken from ${buildCascadeStr(enteredQty)}`;
          } else if (cascadeNeeded > 0) {
            next[p._rowKey] = `${ownQty} own + ${cascadeNeeded} taken from ${buildCascadeStr(cascadeNeeded)}`;
          } else {
            delete next[p._rowKey];
          }
        } else if (sharedGroup && !overBudget && a > 0) {
          next[p._rowKey] = `Using ${a} of ${groupBudget} ${oilLabel} budget (${groupBudget - groupApproved} left)`
        } else if (groupKeys.has(p._rowKey)) {
          delete next[p._rowKey]
        }
      })
      return next
    })

    setProductRates(prev => ({
      ...prev,
      [rowKey]: { ...prev[rowKey], approvalQty: value }
    }))
  }

  // Back-compat alias (mobile card layout calls this name).
  const handleMobileApprovalQtyChange = handleApprovalQtyChange

  // On leaving the Final Rate field: snap an out-of-range value to the nearest allowed end, or flag a
  // tolerance / landing-cost range conflict (and leave the value alone).
  const handleFinalRateBlur = (value: string, rowKey: string, product: any, orderDetails: any) => {
    if (value === "" || !isFinite(parseFloat(value))) return
    const dc = computeDynamicLandingCost(productRates[rowKey]?.skuName, product.oilType || product.productName || "", orderDetails.soDate || "")
    const allowed = allowedRateRange(productRates[rowKey], dc)
    if (!allowed) return
    if (allowed.conflict) {
      setRateValidationErrors({
        ...rateValidationErrors,
        [rowKey]: `Tolerance range (₹${productRates[rowKey]?.rangeMin}–₹${productRates[rowKey]?.rangeMax}) and landing cost range do not overlap. Check the Conversion Formula tolerance or Variable Parameters.`,
      })
      return
    }
    const entered = parseFloat(value)
    if (entered < allowed.min || entered > allowed.max) {
      const snapped = Math.max(allowed.min, Math.min(entered, allowed.max))
      setProductRates({ ...productRates, [rowKey]: { ...productRates[rowKey], rate: snapped.toFixed(2) } })
    }
    const next = { ...rateValidationErrors }
    delete next[rowKey]
    setRateValidationErrors(next)
  }

  const handleMobileFinalRateChange = (newValue: string, rowKey: string, product: any, orderDetails: any) => {
    const enteredRate = parseFloat(newValue) || 0
    const productOilType = product.oilType || product.productName || ""
    const doDate = orderDetails.soDate || ""
    const dynamicCost = computeDynamicLandingCost(productRates[rowKey]?.skuName, productOilType, doDate)

    if (dynamicCost && !dynamicCost.noVarCalc && dynamicCost.landingCost > 0 && newValue !== "") {
      const minAllowed = dynamicCost.landingCost
      const maxAllowed = minAllowed * (1 + dynamicCost.margin / 100)
      if (enteredRate < minAllowed) {
        setRateValidationErrors({ ...rateValidationErrors, [rowKey]: `Below Landing Cost (Min ₹${fmtAmount(minAllowed)})` })
      } else if (enteredRate > maxAllowed) {
        setRateValidationErrors({ ...rateValidationErrors, [rowKey]: `Exceeds Max Margin (Max ₹${fmtAmount(maxAllowed)})` })
      } else {
        const newErrors = { ...rateValidationErrors }
        delete newErrors[rowKey]
        setRateValidationErrors(newErrors)
      }
    } else {
      const newErrors = { ...rateValidationErrors }
      delete newErrors[rowKey]
      setRateValidationErrors(newErrors)
    }

    setProductRates({
      ...productRates,
      [rowKey]: {
        ...productRates[rowKey],
        rate: newValue
      }
    })
  }

  return (
    <WorkflowStageShell
      persistKey="pre-approval"
      title="Stage 2: Pre-Approval"
      description="Review and set rates for item requirements."
      pendingCount={displayRows.length}
      historyData={[]}
      partyNames={customerNames}
      onFilterChange={setFilterValues}
      onTabChange={setActiveTab}
      showDateFilters={false}
      groupBySiblingDo={true}
      historyContent={
        <StageHistoryTab
          queryKeyPrefix="pre-approval-history"
          getHistoryApi={preApprovalApi.getHistory}
          filterValues={filterValues}
          activeTab={activeTab}
          stageName="Pre-Approval"
          stageLevel={1}
          remarksColName="Pre-Approval Remarks"
        />
      }
    >
      <div className="space-y-4">
        <StageActionBar>
          <Dialog
            open={isBulkDialogOpen}
            onOpenChange={(open) => {
              setIsBulkDialogOpen(open)
              if (!open) {
                setQtyValidationErrors({})
                setRateValidationErrors({})
                setSelectedProductRows([])
              }
            }}
          >
            <DialogTrigger asChild>
              <Button
                disabled={selectedRows.length === 0}
                className="w-full bg-blue-600 hover:bg-blue-700 shadow-md transition-all active:scale-95 sm:w-auto"
              >
                Process Selected ({selectedRows.length})
              </Button>
            </DialogTrigger>
              <DialogContent className="flex flex-col w-[calc(100vw-1rem)] sm:w-[95vw] sm:!max-w-[95vw] max-w-[calc(100vw-1rem)] max-h-[95vh] overflow-hidden p-0 gap-0 [overflow-wrap:anywhere]">
                <DialogHeader className="min-w-0 border-b px-4 sm:px-6 py-4 pr-12 shrink-0 bg-white">
                  <DialogTitle className="text-lg sm:text-xl font-bold text-slate-900 leading-tight break-words">Complete Pre-Approval ({allProductsFromSelectedOrders.length} Products)</DialogTitle>
                  <DialogDescription className="text-slate-500 mt-1">Select and edit products to approve. Only checked products will be processed.</DialogDescription>
                </DialogHeader>
                <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-4 space-y-6">
                <StageTimestampBar label="Pre-Approval" />

                {/* Interleaved Order Details and Product Tables Section */}
                <div className="space-y-6 sm:space-y-10 min-w-0">
                  {selectedItems.map((customerGrp) => (
                    <div key={customerGrp._rowKey} className="space-y-4 sm:space-y-6 min-w-0">
                      <h2 className="text-base sm:text-xl font-black text-blue-900 border-b-4 border-blue-100 pb-2 mt-4 uppercase tracking-tight flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <span className="break-words">{customerGrp.customerName}</span>
                        <Badge className="w-fit bg-blue-600 text-white px-3 py-1 font-black sm:ml-3">
                          {customerGrp._productCount} PRODUCTS
                        </Badge>
                      </h2>

                      {/* Iterate through each unique base DO for this customer */}
                      {Object.entries(customerGrp._ordersMap).map(([baseDo, orderDetails]: [string, any], orderIdx) => {
                        const isExpanded = expandedOrders.includes(baseDo);

                        const toggleExpand = () => {
                          setExpandedOrders(prev =>
                            isExpanded ? prev.filter(id => id !== baseDo) : [...prev, baseDo]
                          );
                        };

                        return (
                          <div key={baseDo} className="space-y-4 border-2 border-slate-100 rounded-xl sm:rounded-3xl overflow-hidden bg-white shadow-sm hover:shadow-md transition-shadow min-w-0">
                            <div className="bg-blue-600 px-3 sm:px-5 py-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 cursor-pointer min-w-0" onClick={toggleExpand}>
                              <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                                <Badge className="max-w-full bg-white text-blue-800 hover:bg-white px-3 sm:px-4 py-1.5 text-xs sm:text-base font-black tracking-tight rounded-full shadow-sm whitespace-normal break-all">
                                  ORDER: {baseDo}
                                </Badge>
                                <div className="flex flex-col">
                                  <span className="text-[10px] text-blue-100 font-black uppercase tracking-widest leading-none mb-1">Section {orderIdx + 1}</span>
                                  <span className="text-xs text-blue-100 font-bold leading-none">{orderDetails._products.length} Items Selected</span>
                                </div>
                              </div>
                              <div className="flex w-full items-center justify-between gap-3 sm:w-auto sm:justify-start">
                                <div className="text-[10px] sm:text-[11px] text-blue-50 font-bold uppercase tracking-widest sm:mr-2">Click to {isExpanded ? 'Hide' : 'Show'} Details</div>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 text-white hover:bg-white/20 rounded-full"
                                >
                                  {isExpanded ? <ChevronUp className="h-5 w-5" /> : <ChevronDown className="h-5 w-5" />}
                                </Button>
                              </div>
                            </div>

                            {/* Collapsible Order Details */}
                            {isExpanded && (
                              <div className="px-3 sm:px-5 pb-5 animate-in slide-in-from-top-2 duration-200">
                                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-inner">
                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
                                    <div>
                                      <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Customer Name</p>
                                      <p className="text-sm font-bold text-slate-900 leading-tight break-words">{customerGrp.customerName || "—"}</p>
                                    </div>
                                    <div>
                                      <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Depo Name</p>
                                      <p className="text-sm font-bold text-slate-900 leading-tight">{orderDetails.depoName || "—"}</p>
                                    </div>
                                    <div>
                                      <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Delivery Purpose</p>
                                      <p className="text-sm font-bold text-slate-900 leading-tight capitalize">{orderDetails.orderPurpose?.replace(/-/g, ' ') || "—"}</p>
                                    </div>
                                    <div>
                                      <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Order Type</p>
                                      <p className="text-sm font-bold text-slate-900 leading-tight capitalize">{orderDetails.orderType || "—"}</p>
                                    </div>
                                    <div>
                                      <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Start Date</p>
                                      <p className="text-sm font-bold text-slate-900 leading-tight">{formatDate(orderDetails.startDate)}</p>
                                    </div>
                                    <div>
                                      <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">End Date</p>
                                      <p className="text-sm font-bold text-slate-900 leading-tight">{formatDate(orderDetails.endDate)}</p>
                                    </div>
                                    <div>
                                      <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">DO Date</p>
                                      <p className="text-sm font-bold text-slate-900 leading-tight">{formatDate(orderDetails.soDate)}</p>
                                    </div>
                                    <div>
                                      <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Delivery Date</p>
                                      <p className="text-sm font-bold text-slate-900 leading-tight">{formatDate(orderDetails.deliveryDate)}</p>
                                    </div>
                                    <div>
                                      <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Transport Type</p>
                                      <p className="text-sm font-bold text-slate-900 leading-tight">{orderDetails.transportType || "—"}</p>
                                    </div>
                                    <div>
                                      <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Contact Person</p>
                                      <p className="text-sm font-bold text-slate-900 leading-tight">{orderDetails.contactPerson || "—"}</p>
                                    </div>
                                    <div>
                                      <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">WhatsApp No.</p>
                                      <p className="text-sm font-bold text-slate-900 leading-tight">{orderDetails.whatsappNo || "—"}</p>
                                    </div>
                                    <div className="sm:col-span-2">
                                      <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Customer Address</p>
                                      <p className="text-sm font-bold text-slate-900 leading-tight break-words">{orderDetails.customerAddress || "—"}</p>
                                    </div>
                                    <BillingAddressField depoName={orderDetails.depoName} />
                                    <div>
                                      <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Payment Terms</p>
                                      <p className="text-sm font-bold text-slate-900 leading-tight capitalize">{orderDetails.paymentTerms || "—"}</p>
                                    </div>
                                    <div>
                                      <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Advance Amount (₹)</p>
                                      <p className="text-base font-black text-blue-700 leading-tight">{fmtAmount(orderDetails.advanceAmount || 0, 2)}</p>
                                    </div>
                                    <div>
                                      <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Advance Payment</p>
                                      <p className="text-sm font-bold text-slate-900 leading-tight">{orderDetails.advancePaymentTaken ? "YES" : "NO"}</p>
                                    </div>
                                    <div>
                                      <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">
                                        {orderDetails.isOrderThrough === "Salesperson" ? "Salesperson Name" : "Through Broker"}
                                      </p>
                                      <p className="text-sm font-bold text-slate-900 leading-tight">{orderDetails.isBrokerOrder ? orderDetails.brokerName || "Yes" : "No"}</p>
                                    </div>
                                    <div>
                                      <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">PO Copy (SO Upload)</p>
                                      {customerGrp.uploadSo ? (
                                        <a 
                                          href={customerGrp.uploadSo} 
                                          target="_blank" 
                                          rel="noopener noreferrer"
                                          className="flex items-center gap-1.5 px-3 py-1 bg-blue-50 text-blue-700 rounded-lg hover:bg-blue-100 transition-all border border-blue-200 w-fit group shadow-sm mt-0.5"
                                        >
                                          <FileText className="h-3 w-3 group-hover:scale-110 transition-transform" />
                                          <span className="text-[10px] font-black uppercase tracking-tight">VIEW PO COPY</span>
                                          <ExternalLink className="h-2.5 w-2.5 opacity-0 group-hover:opacity-100 transition-opacity" />
                                        </a>
                                      ) : (
                                        <p className="text-[10px] font-black text-slate-400 leading-none">NOT UPLOADED</p>
                                      )}
                                    </div>
                                    <div className="sm:col-span-4 bg-amber-50 p-4 rounded-xl border border-amber-100 flex items-start gap-4">
                                      <div className="bg-amber-100 p-2 rounded-lg">
                                        <Settings2 className="h-5 w-5 text-amber-600" />
                                      </div>
                                      <div className="min-w-0">
                                        <p className="text-[11px] text-amber-800 font-black uppercase tracking-widest mb-1 leading-none">Order Punch Remarks</p>
                                        <p className="text-sm font-medium text-slate-700 italic leading-snug break-words">"{orderDetails.orderPunchRemarks || "No special instructions provided."}"</p>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* Base Rates Summary Table */}
                            {orderDetails.oilWiseRates && Object.keys(orderDetails.oilWiseRates).length > 0 && (
                              <div className="px-3 sm:px-5 mb-2 min-w-0">
                                <div className="border border-blue-100 rounded-2xl overflow-hidden shadow-sm bg-blue-50/30">
                                  <div className="hidden sm:block overflow-x-auto">
                                    <Table>
                                      <TableHeader className="bg-slate-50 border-b">
                                        <TableRow>
                                          <TableHead className="px-4">Base Rate Summary</TableHead>
                                          <TableHead className="px-4 text-right">Rate / 15KG (₹)</TableHead>
                                          <TableHead className="px-4 text-right">Rate / 1 LTR (₹)</TableHead>
                                        </TableRow>
                                      </TableHeader>
                                      <TableBody>
                                        {Object.entries(orderDetails.oilWiseRates).map(([oilType, rates]: [string, any]) => (
                                          <TableRow key={oilType} className="hover:bg-blue-100/20 border-blue-100 last:border-0">
                                            <TableCell className="py-2.5 px-4 text-xs font-black text-blue-900 uppercase tracking-tight">{oilType}</TableCell>
                                            <TableCell className="py-2.5 px-4 text-xs font-black text-blue-600 text-right font-mono tabular-nums">
                                              <span className="bg-blue-100 text-blue-700 px-2 py-1 rounded-md">{preFmtCell("ratePer15Kg", rates.ratePer15Kg || "—")}</span>
                                            </TableCell>
                                            <TableCell className="py-2.5 px-4 text-xs font-black text-blue-600 text-right font-mono tabular-nums">
                                              <span className="bg-blue-100 text-blue-700 px-2 py-1 rounded-md">{preFmtCell("ratePerLtr", rates.ratePerLtr || "—")}</span>
                                            </TableCell>
                                          </TableRow>
                                        ))}
                                      </TableBody>
                                    </Table>
                                  </div>
                                  <div className="space-y-2 p-3 sm:hidden">
                                    <p className="text-[10px] uppercase font-black text-blue-900 tracking-widest">Base Rate Summary</p>
                                    {Object.entries(orderDetails.oilWiseRates).map(([oilType, rates]: [string, any]) => (
                                      <div key={oilType} className="rounded-lg border border-blue-100 bg-white p-3">
                                        <p className="text-xs font-black uppercase tracking-tight text-blue-900 break-words">{oilType}</p>
                                        <div className="mt-2 grid grid-cols-2 gap-2">
                                          <div className="rounded-md bg-blue-50 p-2">
                                            <p className="text-[9px] font-black uppercase text-blue-400">Rate / 15KG (₹)</p>
                                            <p className="mt-1 text-xs font-black text-blue-700 font-mono">{preFmtCell("ratePer15Kg", rates.ratePer15Kg || "—")}</p>
                                          </div>
                                          <div className="rounded-md bg-blue-50 p-2">
                                            <p className="text-[9px] font-black uppercase text-blue-400">Rate / 1 LTR (₹)</p>
                                            <p className="mt-1 text-xs font-black text-blue-700 font-mono">{preFmtCell("ratePerLtr", rates.ratePerLtr || "—")}</p>
                                          </div>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            )}

                            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 px-2 sm:px-5 pt-4">
                              <h3 className="text-xs sm:text-sm font-bold text-slate-700 flex items-center gap-2">
                                <Badge variant="outline" className="bg-blue-50">SKU LIST</Badge>
                              </h3>
                              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                                <Button
                                  onClick={() => {
                                    fetchAndCalculateRates({
                                      orderNo: baseDo,
                                      oilWiseRates: orderDetails.oilWiseRates
                                    });
                                    setShowSkuPriceList(true);
                                  }}
                                  variant="outline"
                                  size="sm"
                                  className="h-8 gap-2 bg-white hover:bg-green-50 text-green-600 border-green-200 text-xs"
                                >
                                  <Search className="h-3 w-3 sm:h-4 sm:w-4" /> <span className="hidden sm:inline">View Catalog</span><span className="sm:hidden">Catalog</span>
                                </Button>
                                <Button
                                  onClick={() => handleAddProductRow(baseDo, orderDetails)}
                                  variant="outline"
                                  size="sm"
                                  className="h-8 gap-2 bg-white hover:bg-blue-50 text-blue-600 border-blue-200 text-xs"
                                >
                                  <Plus className="h-3 w-3 sm:h-4 sm:w-4" /> Add SKU
                                </Button>
                              </div>
                            </div>

                            {/* Render Product Table for this DO */}
                            <div className="px-2 sm:px-5 pb-6 min-w-0">
                              {(() => {
                                const sectionProducts = [...orderDetails._products, ...(dialogNewProducts[baseDo] || [])];
                                const groupOilTypes = Array.from(new Set(sectionProducts.map((p: any) => (p.oilType || "").toLowerCase())));

                                return (
                                  <div className="border border-slate-200 rounded-2xl overflow-hidden shadow-sm bg-white min-w-0">
                                    <div className="hidden overflow-x-auto md:block">
                                      <Table>
                                        <TableHeader className="bg-slate-50 border-b">
                                          {/* Totals row (above headings) */}
                                          <TableRow className="bg-slate-100/90 border-b-2 border-slate-300 font-bold text-xs text-slate-800 hover:bg-slate-100/90">
                                            <TableCell colSpan={2} className="px-4 py-2 font-black text-slate-900 uppercase tracking-wider text-[11px]">Total ({sectionProducts.length})</TableCell>
                                            <TableCell className="px-4 py-2"></TableCell>
                                            <TableCell colSpan={2} className="px-4 py-2"></TableCell>
                                            <TableCell className="px-4 py-2"></TableCell>
                                            <TableCell colSpan={2} className="px-4 py-2"></TableCell>
                                          </TableRow>
                                          <TableRow>
                                            <TableHead className="w-12 px-3 text-center">Select</TableHead>
                                            <TableHead className="min-w-[165px] px-3">Product Info</TableHead>
                                            <TableHead className="w-[105px] px-3 text-right">Order Qty</TableHead>
                                            <TableHead className="min-w-[230px] px-3">Select SKU</TableHead>
                                            <TableHead className="min-w-[125px] px-3 text-right">Rate (Mat.) (₹)</TableHead>
                                            <TableHead className="min-w-[125px] px-3 text-right">Appr. Qty</TableHead>
                                            <TableHead className="min-w-[145px] px-3 text-right">Final Rate (₹)</TableHead>
                                            <TableHead className="min-w-[210px] px-3">Remarks</TableHead>
                                          </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                          {[...orderDetails._products, ...(dialogNewProducts[baseDo] || [])].map((product: any) => {
                                            const rowKey = product._rowKey
                                            const isSelected = selectedProductRows.includes(rowKey)
                                            const hasError = qtyValidationErrors[rowKey]
                                            const isNew = product._isNew;
                                            const orderQty = parseFloat(product.order_quantity || product.orderQty || "0") || 0;
                                            const remainingDispatchQty = parseFloat(product.remaining_dispatch_qty || product.remainingDispatchQty || "0") || 0;

                                            // Use remaining_dispatch_qty capped at order_quantity to guard against stale remaining > order_qty
                                            const calculatedOrderQty = remainingDispatchQty > 0 ? Math.min(remainingDispatchQty, orderQty) : orderQty;
                                            const autoOilOrderQty = isNew ? getOrderQtyForOilType(orderDetails._products, product.oilType || "") : 0;
                                            const maxQty = isNew ? autoOilOrderQty : calculatedOrderQty;

                                            return (
                                              <TableRow
                                                key={rowKey}
                                                className={cn(
                                                  "align-top",
                                                  isSelected ? "bg-blue-50/40" : "",
                                                  hasError ? "bg-red-50" : ""
                                                )}
                                              >
                                                <TableCell className="px-3 py-3 text-center align-top">
                                                  <div className="h-9 flex items-center justify-center">
                                                    <Checkbox
                                                      checked={isSelected}
                                                      onCheckedChange={() => toggleSelectProductRow(rowKey, product)}
                                                    />
                                                  </div>
                                                </TableCell>
                                                <TableCell className="px-3 py-3 align-top">
                                                  <div className="flex flex-col">
                                                    {!isNew ? (
                                                      <div className="min-h-9 flex flex-col justify-center">
                                                        <span className="text-xs font-black text-slate-900 leading-tight mb-0.5">{product.productName || product.oilType || "—"}</span>
                                                        <span className="text-[10px] text-slate-400 font-bold uppercase tracking-tight">{product._originalOrderId}</span>
                                                      </div>
                                                    ) : (
                                                      <div className="flex flex-col gap-1">
                                                        <Select
                                                          value={product.oilType || ""}
                                                          onValueChange={(value) => handleNewProductOilChange(baseDo, product, value, orderDetails)}
                                                        >
                                                          <SelectTrigger className="h-9 w-full bg-blue-50 border-blue-100 text-[10px] font-black uppercase tracking-tight">
                                                            <SelectValue placeholder="Select Oil..." />
                                                          </SelectTrigger>
                                                          <SelectContent>
                                                            {Array.from(new Set(orderDetails._products.map((p: any) => p.oilType).filter(Boolean))).map((ot: any) => (
                                                              <SelectItem key={ot} value={ot} className="text-[10px] font-black uppercase">
                                                                {ot}
                                                              </SelectItem>
                                                            ))}
                                                          </SelectContent>
                                                        </Select>
                                                        <span className="text-[9px] text-slate-400 font-bold uppercase tracking-tight">{product._originalOrderId}</span>
                                                      </div>
                                                    )}
                                                  </div>
                                                </TableCell>
                                                <TableCell className="px-3 py-3 text-right align-top">
                                                  <div className="flex flex-col items-end gap-1">
                                                    {!isNew ? (
                                                      <>
                                                        <div className="h-9 flex items-center justify-end">
                                                          <Badge variant="outline" className="border-blue-200 text-blue-700 font-black px-2 font-mono tabular-nums">{fmtNum(calculatedOrderQty, 3)}</Badge>
                                                        </div>
                                                        {/* Show remaining qty only for non-Stock Transfer */}
                                                        {(product?.order_category || "").toUpperCase() !== "STOCK TRANSFER" && product.approvalQty && parseFloat(product.approvalQty) > 0 && parseFloat(product.approvalQty) < maxQty && (
                                                          <span className="text-[9px] text-amber-600 font-bold">
                                                            Remaining: {fmtNum(maxQty - parseFloat(product.approvalQty), 3)}
                                                          </span>
                                                        )}
                                                      </>
                                                    ) : (
                                                      <Input
                                                        type="number"
                                                        className="h-9 w-24 text-xs text-right font-mono tabular-nums font-black bg-gray-100 border-gray-200"
                                                        value={autoOilOrderQty || ""}
                                                        placeholder="Auto"
                                                        disabled={true}
                                                        readOnly={true}
                                                      />
                                                    )}
                                                  </div>
                                                </TableCell>
                                                <TableCell className="px-3 py-3 min-w-[230px] align-top">
                                                  <AsyncCombobox
                                                    value={productRates[rowKey]?.skuName || ""}
                                                    onValueChange={(value: string) => handleSkuSelection(value, rowKey, product, orderDetails)}
                                                    disabled={!isSelected}
                                                    placeholder="Select SKU..."
                                                    searchPlaceholder="Search products..."
                                                    reloadToken={`${product.oilType || ""}|${product.productName || ""}` as any}
                                                    fetchOptions={(search: string) => fetchSkuOptionsForProduct(product, search)}
                                                    className="h-9 w-full bg-white text-xs font-bold"
                                                  />
                                                </TableCell>
                                                <TableCell className="px-3 py-3 align-top">
                                                  <div className="relative">
                                                    <span className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 text-[10px] font-black">₹</span>
                                                    <Input
                                                      type="number"
                                                      className="h-9 text-xs bg-white pl-5 text-right font-mono tabular-nums font-bold border-slate-200 focus:border-blue-500 focus:ring-blue-500"
                                                      value={isNew
                                                        ? (productRates[rowKey]?.rateOfMaterial || "")
                                                        : (productRates[rowKey]?.skuName ? (productRates[rowKey]?.rateOfMaterial || product.rateOfMaterial || "") : "")}
                                                      onChange={(e) => setProductRates({
                                                        ...productRates,
                                                        [rowKey]: {
                                                          ...productRates[rowKey],
                                                          rateOfMaterial: e.target.value
                                                        }
                                                      })}
                                                      disabled={true}
                                                      readOnly
                                                      placeholder="0.00"
                                                    />
                                                  </div>
                                                </TableCell>
                                                <TableCell className="px-3 py-3 align-top max-w-[175px]">
                                                  <Input
                                                    type="number"
                                                    placeholder="Qty"
                                                    className={cn(
                                                      "h-9 text-xs bg-white text-right font-mono tabular-nums font-bold border-slate-200 focus:border-blue-500 focus:ring-blue-500",
                                                      hasError && "border-red-500 ring-1 ring-red-500"
                                                    )}
                                                    value={productRates[rowKey]?.approvalQty || ""}
                                                    onChange={(e) => handleApprovalQtyChange(e.target.value, rowKey, product, orderDetails, baseDo)}
                                                    disabled={!isSelected}
                                                  />
                                                  {hasError && <p className="text-[9px] text-red-600 font-black mt-1 uppercase tracking-tighter text-center leading-tight whitespace-normal break-words">{hasError}</p>}
                                                  {!hasError && qtyInfoNotices[rowKey] && (
                                                    <p className="text-[9px] text-blue-600 font-bold mt-1 tracking-tight text-center leading-tight whitespace-normal break-words">
                                                      ℹ️ {qtyInfoNotices[rowKey]}
                                                    </p>
                                                  )}
                                                </TableCell>
                                                <TableCell className="px-3 py-3 min-w-[145px] align-top">
                                                  <div className="relative">
                                                    <span className="absolute left-2 top-1/2 -translate-y-1/2 text-blue-400 text-xs font-black">₹</span>
                                                    <Input
                                                      type="number"
                                                      className={cn(
                                                        "h-9 text-[10px] bg-white border-slate-200 font-medium pl-6 text-right font-mono tabular-nums",
                                                        (rateValidationErrors[rowKey] || (isSelected && rateOutsideRange(productRates[rowKey]))) ? "border-red-400 focus-visible:ring-red-400" : ""
                                                      )}
                                                      value={productRates[rowKey]?.rate || ""}
                                                      onChange={(e) => {
                                                        const newValue = e.target.value;
                                                        const enteredRate = parseFloat(newValue) || 0;

                                                        // Oil-type + DO-date aware landing cost validation
                                                        const productOilType = product.oilType || product.productName || "";
                                                        const doDate = orderDetails.soDate || "";
                                                        const dynamicCost = computeDynamicLandingCost(productRates[rowKey]?.skuName, productOilType, doDate);
                                                        if (dynamicCost && !dynamicCost.noVarCalc && dynamicCost.landingCost > 0 && newValue !== "") {
                                                          const minAllowed = dynamicCost.landingCost;
                                                          const marginPercent = dynamicCost.margin;
                                                          const maxAllowed = minAllowed * (1 + marginPercent / 100);

                                                          if (enteredRate < minAllowed) {
                                                            setRateValidationErrors({
                                                              ...rateValidationErrors,
                                                              [rowKey]: `Below Landing Cost (Min ₹${fmtAmount(minAllowed)})`
                                                            });
                                                          } else if (enteredRate > maxAllowed) {
                                                            setRateValidationErrors({
                                                              ...rateValidationErrors,
                                                              [rowKey]: `Exceeds Max Margin (Max ₹${fmtAmount(maxAllowed)})`
                                                            });
                                                          } else {
                                                            const newErrors = { ...rateValidationErrors };
                                                            delete newErrors[rowKey];
                                                            setRateValidationErrors(newErrors);
                                                          }
                                                        } else {
                                                          const newErrors = { ...rateValidationErrors };
                                                          delete newErrors[rowKey];
                                                          setRateValidationErrors(newErrors);
                                                        }

                                                        setProductRates({
                                                          ...productRates,
                                                          [rowKey]: {
                                                            ...productRates[rowKey],
                                                            rate: newValue
                                                          }
                                                        });
                                                      }}
                                                      onBlur={(e) => handleFinalRateBlur(e.target.value, rowKey, product, orderDetails)}
                                                      disabled={!isSelected}
                                                      placeholder="0.00"
                                                      min={(() => {
                                                        const dc = computeDynamicLandingCost(productRates[rowKey]?.skuName, product.oilType || product.productName || "", orderDetails.soDate || "");
                                                        return dc && !dc.noVarCalc && dc.landingCost > 0 ? dc.landingCost : undefined;
                                                      })()}
                                                      max={(() => {
                                                        const dc = computeDynamicLandingCost(productRates[rowKey]?.skuName, product.oilType || product.productName || "", orderDetails.soDate || "");
                                                        return dc && !dc.noVarCalc && dc.landingCost > 0 ? dc.landingCost * (1 + (dc.margin || 0) / 100) : undefined;
                                                      })()}
                                                    />
                                                  </div>
                                                  {rateValidationErrors[rowKey] && (
                                                    <p className="text-[9px] text-red-600 font-black mt-1 uppercase tracking-tighter text-center leading-tight">
                                                      {rateValidationErrors[rowKey]}
                                                    </p>
                                                  )}
                                                  {(() => {
                                                    const r = productRates[rowKey]
                                                    if (r?.skuName && !r.convertedRate && !product._isNew) {
                                                      return (
                                                        <p className="mt-1.5 text-[10px] font-semibold text-slate-400 text-right leading-tight whitespace-normal">
                                                          Converted Rate unavailable (no Conversion Formula or SKU Pricing for this pair)
                                                        </p>
                                                      )
                                                    }
                                                    if (!r?.skuName || !r.convertedRate) return null
                                                    const hasRange = !!(r.rangeMin && r.rangeMax)
                                                    const outside = isSelected && rateOutsideRange(r)
                                                    return (
                                                      <div className="mt-1.5 space-y-0.5 text-right">
                                                        <p className="text-[10px] font-semibold text-slate-600">
                                                          Converted Rate: <span className="font-mono font-bold text-slate-800">₹{fmtAmount(parseFloat(r.convertedRate), 2)}</span>
                                                          {r.convSource === "sku_pricing" && <span className="block text-[9px] font-bold text-slate-400">via SKU Pricing (R ₹{fmtAmount(parseFloat(r.rUsed || "0"), 2)})</span>}
                                                        </p>
                                                        <p
                                                          className="text-[10px] font-semibold text-slate-600"
                                                          title={hasRange ? undefined : (r.convSource === "sku_pricing" ? "No default tolerance set - add it in Variable Parameters" : "No tolerance set - add 'Tolerance Rate for Pre Approval' in Conversion Formula Master")}
                                                        >
                                                          Range: {hasRange ? (
                                                            <span className="font-mono font-bold text-slate-800">₹{fmtAmount(parseFloat(r.rangeMin as string), 2)} – ₹{fmtAmount(parseFloat(r.rangeMax as string), 2)} <span className="text-[9px] text-slate-400">(±{r.tolerancePct}%)</span></span>
                                                          ) : (
                                                            <span className="text-slate-400">— <span className="text-[9px]">no tolerance set</span></span>
                                                          )}
                                                        </p>
                                                        {outside && (
                                                          <p className="text-[9px] text-red-600 font-black tracking-tight leading-tight whitespace-normal">
                                                            Final Rate must be within ₹{fmtAmount(parseFloat(r.rangeMin as string), 2)} – ₹{fmtAmount(parseFloat(r.rangeMax as string), 2)}
                                                          </p>
                                                        )}
                                                      </div>
                                                    )
                                                  })()}
                                                  {(() => {
                                                    const productOilType = product.oilType || product.productName || "";
                                                    const doDate = orderDetails.soDate || "";
                                                    const dynamicCost = computeDynamicLandingCost(productRates[rowKey]?.skuName, productOilType, doDate);
                                                    if (!dynamicCost) return null;
                                                    if (dynamicCost.noVarCalc) {
                                                      return (
                                                        <div className="mt-1.5 bg-red-50 text-red-700 border border-red-200 text-[10px] font-bold p-1 rounded-sm text-center leading-tight shadow-sm">
                                                          🚫 No variable parameter found for {normalizeOilType(productOilType)}
                                                          <br />on {doDate ? formatDate(doDate) : "selected date"}
                                                        </div>
                                                      );
                                                    }
                                                    const maxRate = dynamicCost.landingCost * (1 + (dynamicCost.margin || 0) / 100);
                                                    let warningElement = null;
                                                    if (dynamicCost.varCalcDate && doDate) {
                                                      const doDateObj = new Date(doDate);
                                                      const vcDateObj = new Date(dynamicCost.varCalcDate);
                                                      const diffMs = doDateObj.getTime() - vcDateObj.getTime();
                                                      const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
                                                      if (diffDays > 0) {
                                                        warningElement = (
                                                          <div className="mt-1.5 bg-amber-50 text-amber-900 border border-amber-200 text-[10px] font-bold p-1 rounded-sm text-center leading-tight shadow-sm">
                                                            ⚠️ Using var param from {diffDays} {diffDays === 1 ? 'day' : 'days'} before DO date
                                                          </div>
                                                        );
                                                      }
                                                    }
                                                    return (
                                                      <>
                                                        <p className="text-[8px] text-slate-400 mt-1 text-center font-bold">
                                                          Landing cost range: {fmtAmount(dynamicCost.landingCost, 2)} - {fmtAmount(maxRate, 2)}
                                                        </p>
                                                        {warningElement}
                                                      </>
                                                    );
                                                  })()}
                                                </TableCell>
                                                <TableCell className="px-3 py-3 min-w-[205px] align-top">
                                                  <Input
                                                    className="h-9 w-full min-w-[185px] text-xs bg-white border-slate-200 italic font-medium"
                                                    value={productRates[rowKey]?.remark || ""}
                                                    onChange={(e) => setProductRates({
                                                      ...productRates,
                                                      [rowKey]: {
                                                        ...productRates[rowKey],
                                                        remark: e.target.value
                                                      }
                                                    })}
                                                    disabled={!isSelected}
                                                    placeholder="Add review remark..."
                                                  />
                                                </TableCell>
                                              </TableRow>
                                            )
                                          })}
                                        </TableBody>
                                      </Table>
                                    </div>
                                    <div className="space-y-3 p-3 md:hidden">
                                      {sectionProducts.map((product: any) => {
                                        const rowKey = product._rowKey
                                        const isSelected = selectedProductRows.includes(rowKey)
                                        const hasError = qtyValidationErrors[rowKey]
                                        const isNew = product._isNew
                                        const _rem2 = parseFloat(product.remaining_dispatch_qty || product.remainingDispatchQty || "0") || 0
                                        const _oq2 = parseFloat(product.order_quantity || product.orderQty || "0") || 0
                                        const calculatedOrderQty = _rem2 > 0 ? Math.min(_rem2, _oq2) : _oq2
                                        const mobileAutoOrderQty = isNew ? getOrderQtyForOilType(orderDetails._products, product.oilType || "") : 0
                                        const maxQty = isNew ? mobileAutoOrderQty : calculatedOrderQty
                                        const dynamicCost = computeDynamicLandingCost(productRates[rowKey]?.skuName, product.oilType || product.productName || "", orderDetails.soDate || "")
                                        const maxRate = dynamicCost && !dynamicCost.noVarCalc && dynamicCost.landingCost > 0
                                          ? dynamicCost.landingCost * (1 + (dynamicCost.margin || 0) / 100)
                                          : null

                                        return (
                                          <div
                                            key={rowKey}
                                            className={cn(
                                              "rounded-xl border bg-white p-3 space-y-3 min-w-0 overflow-hidden",
                                              isSelected && "border-blue-200 bg-blue-50/40",
                                              hasError && "border-red-200 bg-red-50"
                                            )}
                                          >
                                            <div className="flex items-start justify-between gap-3">
                                              <div className="min-w-0">
                                                <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Product Info</p>
                                                {!isNew ? (
                                                  <>
                                                    <p className="text-sm font-black text-slate-900 break-words">{product.productName || product.oilType || "—"}</p>
                                                    <p className="text-[10px] font-bold uppercase tracking-tight text-slate-400">{product._originalOrderId}</p>
                                                  </>
                                                ) : (
                                                  <div className="mt-1 space-y-1">
                                                    <Select
                                                      value={product.oilType || ""}
                                                      onValueChange={(value) => handleNewProductOilChange(baseDo, product, value, orderDetails)}
                                                    >
                                                      <SelectTrigger className="h-9 bg-blue-50 border-blue-100 text-xs font-black uppercase">
                                                        <SelectValue placeholder="Select Oil..." />
                                                      </SelectTrigger>
                                                      <SelectContent>
                                                        {Array.from(new Set(orderDetails._products.map((p: any) => p.oilType).filter(Boolean))).map((ot: any) => (
                                                          <SelectItem key={ot} value={ot} className="text-xs font-black uppercase">
                                                            {ot}
                                                          </SelectItem>
                                                        ))}
                                                      </SelectContent>
                                                    </Select>
                                                    <p className="text-[10px] font-bold uppercase tracking-tight text-slate-400">{product._originalOrderId}</p>
                                                  </div>
                                                )}
                                              </div>
                                              <Checkbox
                                                checked={isSelected}
                                                onCheckedChange={() => toggleSelectProductRow(rowKey, product)}
                                              />
                                            </div>

                                            <div className="grid grid-cols-2 gap-3 text-xs">
                                              <div className="rounded-md bg-slate-50 p-2">
                                                <p className="text-[10px] font-black uppercase text-slate-400">Order Qty</p>
                                                {!isNew ? (
                                                  <>
                                                    <Badge variant="outline" className="mt-1 border-blue-200 text-blue-700 font-black px-2">{fmtNum(calculatedOrderQty, 3)}</Badge>
                                                    {(product?.order_category || "").toUpperCase() !== "STOCK TRANSFER" && product.approvalQty && parseFloat(product.approvalQty) > 0 && parseFloat(product.approvalQty) < maxQty && (
                                                      <p className="mt-1 text-[9px] text-amber-600 font-bold">Remaining: {fmtNum(maxQty - parseFloat(product.approvalQty), 3)}</p>
                                                    )}
                                                  </>
                                                ) : (
                                                  <Input
                                                    type="number"
                                                    className="mt-1 h-9 w-full text-xs text-right font-mono tabular-nums font-black bg-gray-100 border-gray-200"
                                                    value={mobileAutoOrderQty || ""}
                                                    placeholder="Auto"
                                                    disabled
                                                    readOnly
                                                  />
                                                )}
                                              </div>
                                              <div className="rounded-md bg-slate-50 p-2">
                                                <p className="text-[10px] font-black uppercase text-slate-400">Rate (Mat.)</p>
                                                <div className="relative mt-1">
                                                  <span className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 text-[10px] font-black">₹</span>
                                                  <Input
                                                    type="number"
                                                    className="h-9 text-xs bg-white pl-5 font-bold border-slate-200"
                                                    value={isNew
                                                      ? (productRates[rowKey]?.rateOfMaterial || "")
                                                      : (productRates[rowKey]?.skuName ? (productRates[rowKey]?.rateOfMaterial || product.rateOfMaterial || "") : "")}
                                                    disabled
                                                    readOnly
                                                    placeholder="0.00"
                                                  />
                                                </div>
                                              </div>
                                            </div>

                                            <div className="space-y-2">
                                              <Label className="text-[10px] font-black uppercase text-slate-400">Select SKU</Label>
                                              <AsyncCombobox
                                                value={productRates[rowKey]?.skuName || ""}
                                                onValueChange={(value: string) => handleSkuSelection(value, rowKey, product, orderDetails)}
                                                disabled={!isSelected}
                                                placeholder="Select SKU..."
                                                searchPlaceholder="Search products..."
                                                reloadToken={`${product.oilType || ""}|${product.productName || ""}` as any}
                                                fetchOptions={(search: string) => fetchSkuOptionsForProduct(product, search)}
                                                className="h-9 w-full min-w-0 bg-white text-xs font-bold"
                                              />
                                            </div>

                                            <div className="grid grid-cols-1 gap-3">
                                              <div className="space-y-2">
                                                <Label className="text-[10px] font-black uppercase text-slate-400">Approval Qty</Label>
                                                <Input
                                                  type="number"
                                                  placeholder="Qty"
                                                  className={cn("h-9 text-xs bg-white font-bold border-slate-200", hasError && "border-red-500 ring-1 ring-red-500")}
                                                  value={productRates[rowKey]?.approvalQty || ""}
                                                  onChange={(e) => handleMobileApprovalQtyChange(e.target.value, rowKey, product, orderDetails, baseDo)}
                                                  disabled={!isSelected}
                                                />
                                                {hasError && <p className="text-[9px] text-red-600 font-black uppercase tracking-tighter">{hasError}</p>}
                                                {!hasError && qtyInfoNotices[rowKey] && (
                                                  <p className="text-[9px] text-blue-600 font-bold tracking-tight leading-tight">{qtyInfoNotices[rowKey]}</p>
                                                )}
                                              </div>

                                              <div className="space-y-2">
                                                <Label className="text-[10px] font-black uppercase text-slate-400">Final Rate</Label>
                                                <div className="relative">
                                                  <span className="absolute left-2 top-1/2 -translate-y-1/2 text-blue-400 text-xs font-black">₹</span>
                                                  <Input
                                                    type="number"
                                                    className={cn(
                                                      "h-9 text-xs bg-white pl-5 border-slate-200 font-medium",
                                                      (rateValidationErrors[rowKey] || (isSelected && rateOutsideRange(productRates[rowKey]))) ? "border-red-400 focus-visible:ring-red-400" : ""
                                                    )}
                                                    value={productRates[rowKey]?.rate || ""}
                                                    onChange={(e) => handleMobileFinalRateChange(e.target.value, rowKey, product, orderDetails)}
                                                    onBlur={(e) => handleFinalRateBlur(e.target.value, rowKey, product, orderDetails)}
                                                    disabled={!isSelected}
                                                    placeholder="0.00"
                                                    min={dynamicCost && !dynamicCost.noVarCalc && dynamicCost.landingCost > 0 ? dynamicCost.landingCost : undefined}
                                                    max={maxRate || undefined}
                                                  />
                                                </div>
                                                {rateValidationErrors[rowKey] && (
                                                  <p className="text-[9px] text-red-600 font-black uppercase tracking-tighter">{rateValidationErrors[rowKey]}</p>
                                                )}
                                                {(() => {
                                                  const r = productRates[rowKey]
                                                  if (r?.skuName && !r.convertedRate && !product._isNew) {
                                                    return <p className="text-[10px] font-semibold text-slate-400 leading-tight">Converted Rate unavailable (no Conversion Formula or SKU Pricing for this pair)</p>
                                                  }
                                                  if (!r?.skuName || !r.convertedRate) return null
                                                  const hasRange = !!(r.rangeMin && r.rangeMax)
                                                  const outside = isSelected && rateOutsideRange(r)
                                                  return (
                                                    <div className="space-y-0.5">
                                                      <p className="text-[10px] font-semibold text-slate-600">
                                                        Converted Rate: <span className="font-mono font-bold text-slate-800">₹{fmtAmount(parseFloat(r.convertedRate), 2)}</span>
                                                        {r.convSource === "sku_pricing" && <span className="block text-[9px] font-bold text-slate-400">via SKU Pricing (R ₹{fmtAmount(parseFloat(r.rUsed || "0"), 2)})</span>}
                                                      </p>
                                                      <p className="text-[10px] font-semibold text-slate-600">
                                                        Range: {hasRange ? (
                                                          <span className="font-mono font-bold text-slate-800">₹{fmtAmount(parseFloat(r.rangeMin as string), 2)} – ₹{fmtAmount(parseFloat(r.rangeMax as string), 2)} <span className="text-[9px] text-slate-400">(±{r.tolerancePct}%)</span></span>
                                                        ) : (
                                                          <span className="text-slate-400">— <span className="text-[9px]">no tolerance set</span></span>
                                                        )}
                                                      </p>
                                                      {outside && (
                                                        <p className="text-[9px] text-red-600 font-black leading-tight">
                                                          Final Rate must be within ₹{fmtAmount(parseFloat(r.rangeMin as string), 2)} – ₹{fmtAmount(parseFloat(r.rangeMax as string), 2)}
                                                        </p>
                                                      )}
                                                    </div>
                                                  )
                                                })()}
                                                {dynamicCost && !dynamicCost.noVarCalc && maxRate && (
                                                  <p className="text-[9px] text-slate-400 font-bold break-words">Landing cost range: {fmtAmount(dynamicCost.landingCost, 2)} - {fmtAmount(maxRate, 2)}</p>
                                                )}
                                                {dynamicCost?.noVarCalc && (
                                                  <p className="rounded-sm border border-red-200 bg-red-50 p-1 text-[10px] font-bold text-red-700">
                                                    No variable parameter found for {normalizeOilType(product.oilType || product.productName || "")}
                                                  </p>
                                                )}
                                              </div>

                                              <div className="space-y-2">
                                                <Label className="text-[10px] font-black uppercase text-slate-400">Remarks</Label>
                                                <Input
                                                  className="h-9 text-xs bg-white border-slate-200 italic font-medium"
                                                  value={productRates[rowKey]?.remark || ""}
                                                  onChange={(e) => setProductRates({
                                                    ...productRates,
                                                    [rowKey]: {
                                                      ...productRates[rowKey],
                                                      remark: e.target.value
                                                    }
                                                  })}
                                                  disabled={!isSelected}
                                                  placeholder="Add review remark..."
                                                />
                                              </div>
                                            </div>
                                          </div>
                                        )
                                      })}
                                    </div>
                                  </div>
                                )
                              })()}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
                </div>

                <DialogFooter className="mt-0 w-full border-t bg-slate-50/80 px-4 sm:px-6 py-3 shrink-0 sm:flex-col sm:justify-start">
                  <StageDecisionFooter
                    remarks={revertRemarks}
                    onRemarksChange={setRevertRemarks}
                    remarksPlaceholder="Enter reason for reverting to Order Punch..."
                    disabled={isReadOnly || isApproving}
                    revertActions={[
                      {
                        label: isApproving ? "Processing..." : `Revert to Order Punch (${selectedProductRows.length})`,
                        onClick: handleRevertToOrderPunch,
                        disabled: isReadOnly || isApproving || selectedProductRows.length === 0 || !revertRemarks.trim(),
                      },
                    ]}
                    onCancel={() => {
                      setIsBulkDialogOpen(false)
                      setSelectedProductRows([])
                      setQtyValidationErrors({})
                      setRateValidationErrors({})
                      setQtyInfoNotices({})
                      setRevertRemarks("")
                    }}
                    cancelDisabled={isApproving}
                    approve={{
                      label: (
                        <>
                          {isApproving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                          {isApproving ? "Processing..." : `Submit ${selectedProductRows.length} Product(s)`}
                        </>
                      ),
                      onClick: () => {
                        // Filter to only selected products
                        const selectedProducts = allProductsFromSelectedOrders.filter(p => selectedProductRows.includes(p._rowKey))
                        const itemsToApprove = selectedProducts.map(prod => ({
                          _product: prod,
                          _rowKey: prod._rowKey,
                          _displayDo: prod._originalOrderId,
                          customerName: prod._orderData.customerName,
                          orderType: prod._orderData.orderType
                        }))

                        // For Stock Transfer DOs: collect IDs of products in the same DO
                        // that were NOT selected. These will be auto-closed by the backend
                        // so they don't remain stuck in the pending list.
                        const skipIds: number[] = allProductsFromSelectedOrders
                          .filter(p =>
                            !selectedProductRows.includes(p._rowKey) &&
                            !p._isNew &&
                            (p?.order_category || p?._orderData?.orderCategory || "").toUpperCase() === "STOCK TRANSFER"
                          )
                          .map(p => p.id)
                          .filter(Boolean)

                        handleApproveWithAdditions(itemsToApprove, skipIds)
                      },
                      disabled:
                        isReadOnly ||
                        isApproving ||
                        selectedProductRows.length === 0 ||
                        Object.keys(qtyValidationErrors).length > 0 ||
                        Object.keys(rateValidationErrors).length > 0,
                    }}
                  />
                </DialogFooter>
              </DialogContent>
            </Dialog>
                </StageActionBar>

        <div className="flex gap-6 items-start">
          <div className="flex-1 space-y-4 overflow-hidden">
            <Card className="border border-slate-200/80 shadow-xs overflow-clip py-0 gap-0 stage-card">
              <StageListHeader
                title="Pre-Approval List"
                shown={sortedDisplayRows.length}
                total={displayRows.length}
                description="Orders awaiting rate and approval qty confirmation"
                searchValue={quickSearch}
                onSearchChange={setQuickSearch}
                searchPlaceholder="Search DO No., Customer, Oil..."
              >
                <StageToolbar
                  shown={sortedDisplayRows.length}
                  total={displayRows.length}
                  activeCount={activeFiltersCount}
                  onReset={clearAllFilters}
                  filters={
                    <>
                      <StageFilterSelect value={customerSel} onChange={setCustomerSel} allLabel="All Customers" options={uniqueCustomerOptions} />
                      <StageFilterSelect value={purposeSel} onChange={setPurposeSel} allLabel="All Purposes" options={uniquePurposeOptions} />
                      <StageFilterSelect value={orderTypeSel} onChange={setOrderTypeSel} allLabel="All Order Types" options={uniqueOrderTypeOptions} />
                      <StageDivider />
                      <StageColumnsMenu
                        columns={PAGE_COLUMNS}
                        visibleColumns={visibleColumns}
                        setVisibleColumns={setVisibleColumns}
                        show={isAdmin || isFeatureEnabled("can_toggle_columns")}
                      />
                    </>
                  }
                />
                <StageActiveChips
                  chips={[
                    ...(customerSel !== "ALL" ? [{ label: `Customer: ${customerSel}`, onClear: () => setCustomerSel("ALL") }] : []),
                    ...(purposeSel !== "ALL" ? [{ label: `Purpose: ${purposeSel}`, onClear: () => setPurposeSel("ALL") }] : []),
                    ...(orderTypeSel !== "ALL" ? [{ label: `Order Type: ${orderTypeSel}`, onClear: () => setOrderTypeSel("ALL") }] : []),
                    ...(quickSearch.trim() ? [{ label: `Search: ${quickSearch}`, onClear: () => setQuickSearch("") }] : []),
                  ]}
                />
              </StageListHeader>
              <CardContent className="p-0">
              <div className="hidden overflow-x-auto rounded-b-xl md:block">
              <Table>
                <StageTableHeaderRows
                  columns={orderedVisibleCols.map((c) => stageCols.find((s) => s.id === c.id)!)}
                  table={stageTable}
                  leading={
                    <Checkbox
                      checked={sortedDisplayRows.length > 0 && sortedDisplayRows.every((r: any) => selectedRows.includes(r._rowKey))}
                      onCheckedChange={toggleSelectAll}
                    />
                  }
                  decimals={PRE_DECIMALS}
                  tones={PRE_TONES}
                  rightIds={PRE_RIGHT_COLS}
                  onReorder={handleColumnReorder}
                  dragDisabled={!isAdmin && !isFeatureEnabled('can_reorder_columns')}
                />
                <TableBody>
                  {isPendingLoading && pendingOrders.length === 0 ? (
                    [...Array(5)].map((_, i) => (
                      <TableRow key={i} className="opacity-40 border-b border-slate-50">
                        <TableCell className="px-4 py-4"><div className="h-4 w-4 bg-slate-200 animate-pulse rounded" /></TableCell>
                        {orderedVisibleCols.map(col => (
                          <TableCell key={col.id} className="px-4 py-4">
                            <div className={cn(
                              "h-3 bg-slate-200 animate-pulse rounded-full",
                              col.id === 'customerName' ? "w-32" : col.id === 'orderNo' ? "w-20" : "w-16"
                            )} />
                          </TableCell>
                        ))}
                      </TableRow>
                    ))
                  ) : displayRows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={orderedVisibleCols.length + 1} className="text-center py-8 text-muted-foreground">
                        {isPendingLoading ? "Fetching more..." : "No Data pending for Pre Approval"}
                      </TableCell>
                    </TableRow>
                  ) : sortedDisplayRows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={orderedVisibleCols.length + 1} className="text-center py-12 text-muted-foreground">
                        <p className="font-medium text-slate-500">No matching records found for the current filters</p>
                        <button onClick={clearAllFilters} className="text-xs text-blue-600 hover:underline mt-1 font-semibold">
                          Clear Filters
                        </button>
                      </TableCell>
                    </TableRow>
                  ) : sortedDisplayRows.map((rawOrder: any, i: number) => {
                    const row = builtRows.get(rawOrder) || buildPendingDisplayRow(rawOrder)

                    return (
                      <TableRow key={rawOrder._rowKey} className={selectedRows.includes(rawOrder._rowKey) ? "bg-blue-50/50" : "hover:bg-slate-50 transition-colors"}>
                        <TableCell className="px-4">
                          <Checkbox
                            checked={selectedRows.includes(rawOrder._rowKey)}
                            onCheckedChange={() => toggleSelectRow(rawOrder._rowKey)}
                          />
                        </TableCell>
                        {orderedVisibleCols.map((col) => (
                          <TableCell key={col.id} className={cn(
                            "whitespace-nowrap text-xs px-4",
                            PRE_RIGHT_COLS.includes(col.id) && "text-right",
                            (PRE_NUMBER_COLS.includes(col.id) || ["ratePer15Kg", "ratePerLtr", "advanceAmount", "rateOfMaterial"].includes(col.id)) && "font-mono tabular-nums",
                            col.id === 'orderNo' ? "text-blue-700 font-bold" : "text-slate-600"
                          )}>
                            {col.id === "productName" ? (
                              <span className="font-medium text-slate-700">{row.productName}</span>
                            ) : preFmtCell(col.id, (row as any)[col.id])}
                          </TableCell>
                        ))}
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
              </div>

              <div className="space-y-3 p-3 md:hidden">
                {isPendingLoading && pendingOrders.length === 0 ? (
                  [...Array(5)].map((_, i) => (
                    <div key={i} className="rounded-lg border p-4 space-y-3 opacity-60">
                      <div className="h-4 w-32 bg-slate-200 animate-pulse rounded" />
                      <div className="grid grid-cols-2 gap-3">
                        {[...Array(6)].map((__, j) => <div key={j} className="h-10 bg-slate-100 animate-pulse rounded" />)}
                      </div>
                    </div>
                  ))
                ) : sortedDisplayRows.length === 0 ? (
                  <div className="py-10 text-center text-muted-foreground">
                    {isPendingLoading ? "Fetching more..." : displayRows.length > 0 ? (
                      <>
                        <p className="font-medium text-slate-500">No matching records found for the current filters</p>
                        <button onClick={clearAllFilters} className="text-xs text-blue-600 hover:underline mt-1 font-semibold">
                          Clear Filters
                        </button>
                      </>
                    ) : "No Data pending for Pre Approval"}
                  </div>
                ) : sortedDisplayRows.map((rawOrder: any) => {
                  const row = buildPendingDisplayRow(rawOrder)
                  const selected = selectedRows.includes(rawOrder._rowKey)
                  return (
                    <div
                      key={rawOrder._rowKey}
                      className={cn("rounded-lg border bg-white p-4 shadow-sm", selected && "border-blue-200 bg-blue-50")}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-mono text-sm font-black text-blue-700 break-words">{row.orderNo}</p>
                          <p className="mt-1 text-xs font-semibold text-slate-500">{row.partySoDate}</p>
                        </div>
                        <Checkbox
                          checked={selected}
                          onCheckedChange={() => toggleSelectRow(rawOrder._rowKey)}
                        />
                      </div>
                      <div className="mt-3">
                        <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Customer Name</p>
                        <p className="text-sm font-bold text-slate-900 break-words">{row.customerName}</p>
                      </div>
                      <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                        <div className="rounded-md bg-slate-50 p-2">
                          <p className="text-[10px] font-black uppercase text-slate-400">Delivery Purpose</p>
                          <p className="mt-1 font-bold capitalize">{String(row.deliveryPurpose).replace(/-/g, " ")}</p>
                        </div>
                        <div className="rounded-md bg-slate-50 p-2">
                          <p className="text-[10px] font-black uppercase text-slate-400">Products</p>
                          <p className="mt-1 font-bold">{rawOrder._productCount} items</p>
                        </div>
                        <div className="rounded-md bg-slate-50 p-2">
                          <p className="text-[10px] font-black uppercase text-slate-400">Oil Type</p>
                          <p className="mt-1 font-semibold break-words">{row.oilType}</p>
                        </div>
                        <div className="rounded-md bg-slate-50 p-2">
                          <p className="text-[10px] font-black uppercase text-slate-400">Transport</p>
                          <p className="mt-1 font-semibold">{row.transportType}</p>
                        </div>
                        <div className="rounded-md bg-slate-50 p-2">
                          <p className="text-[10px] font-black uppercase text-slate-400">Rate / 15kg (₹)</p>
                          <p className="mt-1 font-mono font-bold">{preFmtCell("ratePer15Kg", row.ratePer15Kg)}</p>
                        </div>
                        <div className="rounded-md bg-slate-50 p-2">
                          <p className="text-[10px] font-black uppercase text-slate-400">Rate / Ltr (₹)</p>
                          <p className="mt-1 font-mono font-bold">{preFmtCell("ratePerLtr", row.ratePerLtr)}</p>
                        </div>
                      </div>
                      {(row.orderPunchRemarks !== "—" || row.revertDispatchRemarks !== "—" || row.revertPlanningRemarks !== "—") && (
                        <div className="mt-3 space-y-2 rounded-md bg-amber-50 p-3 text-xs">
                          {row.orderPunchRemarks !== "—" && (
                            <p><span className="font-black text-amber-800">Order Remarks:</span> {row.orderPunchRemarks}</p>
                          )}
                          {row.revertDispatchRemarks !== "—" && (
                            <p><span className="font-black text-amber-800">Dispatch Revert:</span> {row.revertDispatchRemarks}</p>
                          )}
                          {row.revertPlanningRemarks !== "—" && (
                            <p><span className="font-black text-amber-800">Planning Revert:</span> {row.revertPlanningRemarks}</p>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
              </CardContent>
            </Card>
          </div>

        </div>

        <StagePagination
          page={pendingPage}
          totalPages={pendingData?.pagination?.totalPages || 1}
          total={pendingData?.pagination?.total || 0}
          noun="Groups"
          onPrev={() => setPendingPage(p => Math.max(1, p - 1))}
          onNext={() => setPendingPage(p => p + 1)}
          prevDisabled={pendingPage === 1}
          nextDisabled={pendingPage >= (pendingData?.pagination?.totalPages || 1)}
        />

        {/* SKU Price List Modal */}
        <Dialog open={showSkuPriceList} onOpenChange={setShowSkuPriceList}>
          <DialogContent className="w-[95vw] max-w-[95vw] lg:max-w-6xl max-h-[90vh] overflow-hidden flex flex-col p-3 sm:p-4">
            <DialogHeader className="px-2 pt-2">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <DialogTitle className="text-xl sm:text-2xl font-black text-blue-900 tracking-tight uppercase break-words">
                    {catalogContext ? `SKU Price List for ${catalogContext.orderNo}` : "SKU Price List Catalog"}
                  </DialogTitle>
                  <DialogDescription className="text-slate-500 font-bold text-xs mt-1">
                    Automated rate calculations based on Order Punch inputs.
                  </DialogDescription>
                </div>
                <Badge className="w-fit bg-blue-100 text-blue-700 hover:bg-blue-100 border-blue-200 px-4 py-1.5 font-black text-xs">
                  {Object.keys(calculatedPrices).length} OIL CATEGORIES
                </Badge>
              </div>
            </DialogHeader>

            <div className="flex-1 overflow-hidden mt-6">
              {loadingRates ? (
                <div className="h-full flex flex-col justify-center items-center">
                  <div className="relative h-20 w-20">
                    <div className="absolute inset-0 rounded-full border-4 border-blue-100 opacity-25"></div>
                    <div className="absolute inset-0 rounded-full border-4 border-t-blue-600 animate-spin"></div>
                  </div>
                  <p className="text-sm font-black text-blue-900 mt-6 uppercase tracking-widest animate-pulse">Calculating Market Rates...</p>
                </div>
              ) : Object.keys(calculatedPrices).length === 0 ? (
                <div className="h-full flex flex-col justify-center items-center text-slate-400">
                  <Search className="h-16 w-16 mb-4 opacity-20" />
                  <p className="text-lg font-bold">No Rate Context Available</p>
                  <p className="text-sm font-medium mt-1">Please ensure rates were defined during Order Punch.</p>
                </div>
              ) : (
                <Tabs value={activeOilTab} onValueChange={setActiveOilTab} className="h-full flex flex-col">
                  <div className="border-b border-slate-100 pb-2 overflow-x-auto [&::-webkit-scrollbar]:hidden">
                    <TabsList className="bg-slate-50/50 p-1 rounded-2xl border border-slate-200 inline-flex">
                      {Object.keys(calculatedPrices).map(oilType => (
                        <TabsTrigger
                          key={oilType}
                          value={oilType}
                          className="rounded-xl px-6 py-2.5 text-xs font-black uppercase tracking-tight data-[state=active]:bg-white data-[state=active]:text-blue-700 data-[state=active]:shadow-sm transition-all"
                        >
                          {oilType}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </div>

                  <div className="flex-1 overflow-hidden mt-4">
                    {Object.entries(calculatedPrices).map(([oilType, prices]) => (
                      <TabsContent key={oilType} value={oilType} className="h-full focus-visible:ring-0 mt-0 data-[state=inactive]:hidden">
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 h-full pb-4">
                          {/* Bulk SKUs Category */}
                          <div className="flex flex-col h-full bg-blue-50/30 rounded-4xl border-2 border-blue-100/50 overflow-hidden shadow-inner">
                            <div className="p-5 flex items-center justify-between border-b border-blue-100/50">
                              <div className="flex items-center gap-3">
                                <div className="bg-blue-600 p-2 rounded-xl shadow-lg shadow-blue-200">
                                  <Package className="h-4 w-4 text-white" />
                                </div>
                                <span className="text-sm font-black text-blue-900 uppercase tracking-widest">Bulk Packaging</span>
                              </div>
                              <Badge variant="outline" className="bg-white border-blue-200 text-blue-700 font-bold px-3">
                                {prices.filter(item => {
                                  const sku = item.sku.toUpperCase();
                                  const isLargeSize = sku.includes('12') || sku.includes('13') || sku.includes('15') || sku.includes('20') || sku.includes('25');
                                  const hasBulkKeyword = sku.includes('KG') || sku.includes('TIN') || sku.includes('JAR') || sku.includes('BKT') || sku.includes('LTR');
                                  return isLargeSize && hasBulkKeyword;
                                }).length} SKUS
                              </Badge>
                            </div>
                            <div className="flex-1 overflow-y-auto px-2 py-2 max-h-120 scrollbar-auto border-t border-blue-100/30">
                              <Table>
                                <TableHeader className="bg-transparent">
                                  <TableRow className="border-none hover:bg-transparent">
                                    <TableHead className="px-4">SKU</TableHead>
                                    <TableHead className="text-right px-4">Calculated Rate (₹)</TableHead>
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {prices
                                    .filter(item => {
                                      const sku = item.sku.toUpperCase();
                                      const isLargeSize = sku.includes('12') || sku.includes('13') || sku.includes('15') || sku.includes('20') || sku.includes('25');
                                      const hasBulkKeyword = sku.includes('KG') || sku.includes('TIN') || sku.includes('JAR') || sku.includes('BKT') || sku.includes('LTR');
                                      return isLargeSize && hasBulkKeyword;
                                    })
                                    .map((item, idx) => (
                                      <TableRow key={idx} className="hover:bg-blue-100/50 transition-colors border-none group">
                                        <TableCell className="font-semibold text-slate-800 py-3 text-sm rounded-l-2xl px-4">
                                          <div className="flex items-center gap-3">
                                            <span className="text-[10px] font-black text-blue-300 w-4 group-hover:text-blue-500 transition-colors">{(idx + 1).toString().padStart(2, '0')}</span>
                                            {item.sku}
                                          </div>
                                        </TableCell>
                                        <TableCell className="text-right font-black text-blue-700 text-lg py-3 px-4 rounded-r-2xl font-mono tabular-nums">
                                          {fmtAmount(item.calculatedRate, 2)}
                                        </TableCell>
                                      </TableRow>
                                    ))}
                                </TableBody>
                              </Table>
                            </div>
                          </div>

                          {/* Retail SKUs Category */}
                          <div className="flex flex-col h-full bg-green-50/30 rounded-4xl border-2 border-green-100/50 overflow-hidden shadow-inner">
                            <div className="p-5 flex items-center justify-between border-b border-green-100/50">
                              <div className="flex items-center gap-3">
                                <div className="bg-green-600 p-2 rounded-xl shadow-lg shadow-green-200">
                                  <Search className="h-4 w-4 text-white" />
                                </div>
                                <span className="text-sm font-black text-green-900 uppercase tracking-widest">Retail Packs</span>
                              </div>
                              <Badge variant="outline" className="bg-white border-green-200 text-green-700 font-bold px-3">
                                {prices.filter(item => {
                                  const sku = item.sku.toUpperCase();
                                  const isLargeSize = sku.includes('12') || sku.includes('13') || sku.includes('15') || sku.includes('20') || sku.includes('25');
                                  const hasBulkKeyword = sku.includes('KG') || sku.includes('TIN') || sku.includes('JAR') || sku.includes('BKT') || sku.includes('LTR');
                                  return !(isLargeSize && hasBulkKeyword);
                                }).length} SKUS
                              </Badge>
                            </div>
                            <div className="flex-1 overflow-y-auto px-2 py-2 max-h-120 scrollbar-auto border-t border-green-100/30">
                              <Table>
                                <TableHeader className="bg-transparent">
                                  <TableRow className="border-none hover:bg-transparent">
                                    <TableHead className="px-4">SKU</TableHead>
                                    <TableHead className="text-right px-4">Calculated Rate (₹)</TableHead>
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {prices
                                    .filter(item => {
                                      const sku = item.sku.toUpperCase();
                                      const isLargeSize = sku.includes('12') || sku.includes('13') || sku.includes('15') || sku.includes('20') || sku.includes('25');
                                      const hasBulkKeyword = sku.includes('KG') || sku.includes('TIN') || sku.includes('JAR') || sku.includes('BKT') || sku.includes('LTR');
                                      return !(isLargeSize && hasBulkKeyword);
                                    })
                                    .map((item, idx) => (
                                      <TableRow key={idx} className="hover:bg-green-100/50 transition-colors border-none group">
                                        <TableCell className="font-semibold text-slate-800 py-3 text-sm rounded-l-2xl px-4">
                                          <div className="flex items-center gap-3">
                                            <span className="text-[10px] font-black text-green-300 w-4 group-hover:text-green-500 transition-colors">{(idx + 1).toString().padStart(2, '0')}</span>
                                            {item.sku}
                                          </div>
                                        </TableCell>
                                        <TableCell className="text-right font-black text-green-700 text-lg py-3 px-4 rounded-r-2xl font-mono tabular-nums">
                                          {fmtAmount(item.calculatedRate, 2)}
                                        </TableCell>
                                      </TableRow>
                                    ))}
                                </TableBody>
                              </Table>
                            </div>
                          </div>
                        </div>
                      </TabsContent>
                    ))}
                  </div>
                </Tabs>
              )}
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </WorkflowStageShell>
  )
}
