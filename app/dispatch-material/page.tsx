"use client"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Input } from "@/components/ui/input"

import { useState, useEffect, useMemo, useRef, useCallback, Fragment } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { WorkflowStageShell } from "@/components/workflow/workflow-stage-shell"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableFooter } from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { useToast } from "@/hooks/use-toast"
import { Checkbox } from "@/components/ui/checkbox"
import { AsyncCombobox } from "@/components/ui/async-combobox"
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { ColumnToggleContent } from "@/components/ui/column-toggle-content"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Settings2, ChevronDown, ChevronUp, ArrowUpDown, ArrowUp, ArrowDown, Info } from "lucide-react"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Textarea } from "@/components/ui/textarea"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { dispatchPlanningApi, customerApi, depotApi, skuApi } from "@/lib/api-service"
import { isStaleWriteError } from "@/lib/stale-write"
import { extractErrorMessage } from "@/lib/error-message"
import { generateDispatchSlipPdf } from "@/lib/dispatch-slip-pdf-lazy"
import { pickLatestAuditTrail } from "@/lib/dispatch-slip-pdf"
import { dedupeAddressText, formatAddressForPrint } from "@/lib/address"
import { useStatesMap } from "@/hooks/use-states-map"
import { useCustomerAddresses, formatCustomerAddress, type CustomerAddressOption } from "@/hooks/use-customer-addresses"
import { cn } from "@/lib/utils"
import { OrderChargesPanel, useOrderCharges } from "@/components/order-punch/order-charges-panel"
import { useAuth } from "@/hooks/use-auth"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { StageHistoryTab } from "@/components/workflow/stage-history-tab"
import { Loader2, ChevronLeft, ChevronRight, XCircle, FileText, ExternalLink, Printer, Download } from "lucide-react"
import { usePersistedColumns } from "@/hooks/use-persisted-columns"
import { useColumnOrder } from "@/hooks/use-column-order"
import { SortableTableHead } from "@/components/ui/sortable-table-head"
import { ColumnDragProvider } from "@/components/ui/column-drag-provider"
import { fmtNum, fmtDateTime, fmtAmount, isAmountCol } from "@/lib/table-format"
import { useWeightDecimals } from "@/hooks/use-weight-decimals"
import { usePersistedFilters } from "@/hooks/use-persisted-filters"
import { useStageTable, type StageColDef } from "@/hooks/use-stage-table"
import { StageTimestampBar } from "@/components/workflow/stage-timestamp-bar"
import {
  StageListHeader, StageToolbar, StageFilterSelect, StageColumnsMenu, StageDivider,
  StageActiveChips, StageHeadCell, StageTotalsRow, type StageTotalTone, StagePagination, StageDecisionFooter, StageActionFooter
} from "@/components/stage-list"

// Formatted display strings ("1,234.50", "₹1,234.50", "—") -> number.
const parseDisplayNumber = (v: unknown): number => {
  const n = parseFloat(String(v ?? "").replace(/[^0-9.-]+/g, ""))
  return isNaN(n) ? 0 : n
}
// partySoDate is pre-formatted dd/mm/yyyy on grouped rows; convert to ISO for the date-range filter.
const dmyToIso = (row: any): string | null => {
  const raw = row.party_so_date ?? row.partySoDate
  if (!raw || raw === "—") return null
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(raw))
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`
  return String(raw)
}
const dashToEmpty = (v: unknown): string => (v === undefined || v === null || v === "—" ? "" : String(v))

const DISPATCH_TABLE_COLUMNS: StageColDef<any>[] = [
  { id: "partySoDate", label: "DO Date", type: "date", accessor: dmyToIso },
  { id: "orderNo", label: "DO Number", accessor: (r) => dashToEmpty(r.orderNo) },
  { id: "processId", label: "Manual Sauda No.", accessor: (r) => dashToEmpty(r.processId) },
  { id: "customerName", label: "Customer Name", accessor: (r) => dashToEmpty(r.customerName) },
  { id: "totalQtyBox", label: "Total Qty (Box)", type: "number", accessor: (r) => parseDisplayNumber(r.totalQtyBox), total: true },
  { id: "totalQtyKgs", label: "Total Qty (KGS)", type: "number", accessor: (r) => parseDisplayNumber(r.totalQtyKgs), total: true },
  { id: "totalOrderAmount", label: "Total Order Amount (₹)", type: "number", accessor: (r) => parseDisplayNumber(r.totalOrderAmount), total: true },
  { id: "deliveryFrom", label: "Dispatch from", accessor: (r) => dashToEmpty(r.deliveryFrom) },
  { id: "remarks", label: "Remarks", accessor: (r) => dashToEmpty(r.remarks) },
  { id: "brokerName", label: "Broker", accessor: (r) => dashToEmpty(r.brokerName) },
  { id: "punchBy", label: "Order Punch By", accessor: (r) => dashToEmpty(r.punchBy) },
  { id: "actualDatetime", label: "Actual Datetime", type: "date", accessor: (r) => r.actual_3 || r.timestamp || null },
]
const DISPATCH_RIGHT_ALIGN = new Set(["partySoDate", "actualDatetime", "totalQtyBox", "totalQtyKgs", "totalOrderAmount"])
const DISPATCH_NUM_DECIMALS: Record<string, number> = { totalQtyBox: 0, totalOrderAmount: 2 }  // totalQtyKgs uses the Units Master KG decimals (wd)
const DISPATCH_TOTAL_TONES: Record<string, StageTotalTone> = { totalQtyBox: "blue", totalQtyKgs: "purple", totalOrderAmount: "emerald" }

export default function DispatchMaterialPage() {
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const wd = useWeightDecimals()
  const statesById = useStatesMap()
  const { isReadOnly, user, isAdmin, isFeatureEnabled, role } = useAuth()
  const [activeTab, setActiveTab] = useState<"pending" | "history">("pending")
  const [pendingPage, setPendingPage] = useState(1);
  const limit = 20;

  const [filterValues, setFilterValues] = useState({
    search: "",
    status: "",
    startDate: "",
    endDate: "",
    partyName: "",
    manualSaudaNo: ""
  })
  const [activeDepots, setActiveDepots] = useState<any[]>([])
  // Depot tab is remembered permanently; quick search / customer-broker-punch selects only for the session. Stale depot values are re-validated against availableDepos below.
  const [listView, patchListView] = usePersistedFilters("dispatch-material", {
    selectedDepoTab: "",
    quickSearch: "",
    customerFilter: "ALL",
    brokerFilter: "ALL",
    punchByFilter: "ALL",
  }, { permanentKeys: ["selectedDepoTab"] })
  const { selectedDepoTab, quickSearch, customerFilter, brokerFilter, punchByFilter } = listView
  const setSelectedDepoTab = (v: string) => patchListView({ selectedDepoTab: v })
  const setQuickSearch = (v: string) => patchListView({ quickSearch: v })
  const setCustomerFilter = (v: string) => patchListView({ customerFilter: v })
  const setBrokerFilter = (v: string) => patchListView({ brokerFilter: v })
  const setPunchByFilter = (v: string) => patchListView({ punchByFilter: v })
  const [isProcessing, setIsProcessing] = useState(false)
  const [selectedGroup, setSelectedGroup] = useState<any>(null)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [dispatchData, setDispatchData] = useState({
    dispatchDate: "",
    dispatchTime: "",
    warehouseLocation: "",
    materialReady: false,
    packagingComplete: false,
    labelsAttached: false,
  })
  const [dispatchDetails, setDispatchDetails] = useState<Record<string, {
    qty: string,
    transportType?: string,
    deliveryFrom?: string,
    transfer?: string,
    transferData?: {
      billTo: { company: string; address: string; customerId?: number | null; addressCode?: string };
      shipTo: { company: string; address: string; customerId?: number | null; addressCode?: string };
      freightRate: string;
    }
  }>>({})
  const [expandedOrders, setExpandedOrders] = useState<string[]>([])
  const [revertRemarks, setRevertRemarks] = useState("")

  const [allCustomers, setAllCustomers] = useState<any[]>([])
  const [isTransferPopupOpen, setIsTransferPopupOpen] = useState(false)
  const [currentTransferRowKey, setCurrentTransferRowKey] = useState<string | null>(null)
  const [resolvedTransferCustomerIds, setResolvedTransferCustomerIds] = useState<{ bill: number | null; ship: number | null }>({ bill: null, ship: null })
  const [precloseInputs, setPrecloseInputs] = useState<Record<number, string>>({})
  const [openPrecloseId, setOpenPrecloseId] = useState<number | null>(null)
  const [precloseDialogOpen, setPrecloseDialogOpen] = useState(false)
  const [precloseDialogProduct, setPrecloseDialogProduct] = useState<any | null>(null)
  const [precloseAction, setPrecloseAction] = useState<"commitment" | "close">("close")
  const [precloseRemarks, setPrecloseRemarks] = useState("")
  const [skus, setSkus] = useState<any[]>([])
  const [isSlipDialogOpen, setIsSlipDialogOpen] = useState(false)
  const isSavingTransferRef = useRef(false)

  const getSkuWeight = (productName: string): number => {
    if (!productName || skus.length === 0) return 0
    const normalize = (n: string) => n.toUpperCase().replace(/KGS/g, 'KG').replace(/LTRS/g, 'LTR').replace(/\s+/g, ' ').trim()
    const norm = normalize(productName)
    const sku = skus.find(s => s.sku_name?.toUpperCase() === productName.toUpperCase())
      || skus.find(s => normalize(s.sku_name || '') === norm)
      || skus.find(s => { const n = normalize(s.sku_name || ''); return n.includes(norm) || norm.includes(n) })
    return sku?.sku_weight ? parseFloat(sku.sku_weight) : 0
  }

  const getSkuGrossWeight = (productName: string): number => {
    if (!productName || skus.length === 0) return 0
    const normalize = (n: string) => n.toUpperCase().replace(/KGS/g, 'KG').replace(/LTRS/g, 'LTR').replace(/\s+/g, ' ').trim()
    const norm = normalize(productName)
    const sku = skus.find(s => s.sku_name?.toUpperCase() === productName.toUpperCase())
      || skus.find(s => normalize(s.sku_name || '') === norm)
      || skus.find(s => { const n = normalize(s.sku_name || ''); return n.includes(norm) || norm.includes(n) })
    const grossWeight = sku?.gross_weight ? parseFloat(sku.gross_weight) : 0
    const skuWeight = sku?.sku_weight ? parseFloat(sku.sku_weight) : 0
    return grossWeight > 0 ? grossWeight : skuWeight
  }

  const calculateWeight = (productName: string, qty: string | number): number => {
    const quantity = typeof qty === 'string' ? parseFloat(qty) || 0 : qty
    return getSkuWeight(productName) * quantity
  }

  const calculateGrossWeight = (productName: string, qty: string | number): number => {
    const quantity = typeof qty === 'string' ? parseFloat(qty) || 0 : qty
    return getSkuGrossWeight(productName) * quantity
  }

  const getNosPerMainUom = useCallback((prod: any): number => {
    const raw = prod?.nos_per_main_uom ?? prod?.nosPerMainUom;
    if (raw != null && !isNaN(parseFloat(raw)) && parseFloat(raw) > 0) {
      return parseFloat(raw);
    }
    const productName = prod?.productName || prod?.product_name || prod?.sku_name;
    if (productName && skus.length > 0) {
      const normalize = (n: string) => n.toUpperCase().replace(/KGS/g, 'KG').replace(/LTRS/g, 'LTR').replace(/\s+/g, ' ').trim();
      const norm = normalize(productName);
      const sku = skus.find((s: any) => s.sku_name?.toUpperCase() === productName.toUpperCase())
        || skus.find((s: any) => normalize(s.sku_name || '') === norm)
        || skus.find((s: any) => { const n = normalize(s.sku_name || ''); return n.includes(norm) || norm.includes(n) });
      if (sku?.nos_per_main_uom && parseFloat(sku.nos_per_main_uom) > 0) {
        return parseFloat(sku.nos_per_main_uom);
      }
    }
    return 1;
  }, [skus]);

  const getGstRatePercent = useCallback((prod: any): number | null => {
    const raw = prod?.gst_rate_percent ?? prod?.gstRatePercent;
    if (raw != null && !isNaN(parseFloat(raw))) {
      return parseFloat(raw);
    }
    const productName = prod?.productName || prod?.product_name || prod?.sku_name;
    if (productName && skus.length > 0) {
      const normalize = (n: string) => n.toUpperCase().replace(/KGS/g, 'KG').replace(/LTRS/g, 'LTR').replace(/\s+/g, ' ').trim();
      const norm = normalize(productName);
      const sku = skus.find((s: any) => s.sku_name?.toUpperCase() === productName.toUpperCase())
        || skus.find((s: any) => normalize(s.sku_name || '') === norm)
        || skus.find((s: any) => { const n = normalize(s.sku_name || ''); return n.includes(norm) || norm.includes(n) });
      if (sku?.gst_rate != null) return parseFloat(sku.gst_rate);
      if (sku?.gstRatePercent != null) return parseFloat(sku.gstRatePercent);
    }
    return null;
  }, [skus]);

  const getProductTaxableAmt = useCallback((prod: any, qty: number | string): number => {
    const quantity = parseFloat(String(qty)) || 0;
    const rate = parseFloat(prod?.rate) || 0;
    const nos = getNosPerMainUom(prod);
    const pct = getGstRatePercent(prod) || 0;
    const rateWoGst = pct > 0 ? rate / (1 + pct / 100) : rate;
    return quantity * nos * rateWoGst;
  }, [getNosPerMainUom, getGstRatePercent]);

  const renderCalculationInfo = (prod: any, qty: number | string) => {
    const quantity = parseFloat(String(qty)) || 0;
    const nos = getNosPerMainUom(prod);
    const rate = parseFloat(prod?.rate) || 0;
    const pct = getGstRatePercent(prod) || 0;
    const totalUnits = quantity * nos;
    const grossTotal = totalUnits * rate;
    const rateWoGst = pct > 0 ? rate / (1 + pct / 100) : rate;
    const taxableAmt = totalUnits * rateWoGst;
    const totalGst = grossTotal - taxableAmt;

    return (
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="inline-flex items-center justify-center h-4 w-4 rounded-full text-slate-400 hover:text-blue-600 hover:bg-blue-100 transition-colors ml-1.5 align-middle cursor-pointer"
            title="Click to view calculation breakdown"
            onClick={(e) => e.stopPropagation()}
          >
            <Info className="h-3 w-3" />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-80 p-3.5 shadow-2xl border border-blue-200 bg-white rounded-2xl text-xs space-y-2.5 z-50 text-left" align="end">
          <div className="flex items-center justify-between border-b pb-2">
            <span className="font-bold text-slate-900 text-xs truncate max-w-[200px]" title={prod.productName}>{prod.productName || "Product"}</span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 shrink-0">GST {pct}%</span>
          </div>

          <div className="space-y-1.5 text-slate-600 text-[11px]">
            <div className="flex justify-between">
              <span className="text-slate-500">Plan Qty:</span>
              <span className="font-mono font-semibold text-slate-800">{fmtNum(quantity, 4)} {prod.uom || "Box"}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Packing Multiplier:</span>
              <span className="font-mono font-semibold text-slate-800">× {nos} pcs / {prod.uom || "Box"}</span>
            </div>
            <div className="flex justify-between font-medium text-blue-700 bg-blue-50/60 px-1.5 py-0.5 rounded">
              <span>Total Units (Pieces):</span>
              <span className="font-mono font-bold">{fmtNum(totalUnits, 2)} pcs</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Entered Rate (Gross incl. GST):</span>
              <span className="font-mono font-semibold text-slate-800">₹{fmtAmount(rate, 2)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Total Gross Amount:</span>
              <span className="font-mono font-semibold text-slate-800">₹{fmtAmount(grossTotal, 2)}</span>
            </div>
            <div className="flex justify-between border-t border-dashed pt-1.5">
              <span className="text-slate-500">Ex-GST Base Rate:</span>
              <span className="font-mono text-slate-700">₹{fmtAmount(rate, 2)} ÷ {1 + pct / 100} = ₹{fmtAmount(rateWoGst, 4)}</span>
            </div>
            <div className="flex justify-between items-center bg-amber-50 px-2 py-1.5 rounded-lg border border-amber-200 text-amber-900 font-bold">
              <span>Taxable Amount:</span>
              <span className="font-mono text-sm text-amber-700">₹{fmtAmount(taxableAmt, 2)}</span>
            </div>
            <div className="flex justify-between text-[11px] text-slate-500 pt-0.5">
              <span>GST ({pct}%):</span>
              <span className="font-mono font-semibold text-slate-700">₹{fmtAmount(totalGst, 2)}</span>
            </div>
            <div className="flex justify-between items-center bg-blue-50 px-2 py-1 rounded-lg border border-blue-200 text-blue-900 font-bold">
              <span>Final Line Amount:</span>
              <span className="font-mono text-blue-700">₹{fmtAmount(grossTotal, 2)}</span>
            </div>
          </div>

          <div className="border-t pt-2 text-[10px] text-slate-400 italic leading-tight">
            Formula: (Plan Qty × Nos × Rate) ÷ (1 + GST%)
          </div>
        </PopoverContent>
      </Popover>
    );
  };

  const getProductQty = (prod: any) => {
    const rowKey = prod._rowKey
    return dispatchDetails[rowKey]?.qty !== undefined
      ? dispatchDetails[rowKey].qty
      : (prod.remainingDispatchQty !== undefined ? prod.remainingDispatchQty : prod.approvalQty)
  }

  const getCustomerName = (record: any) => {
    const candidates = [
      record?.customerName,
      record?.customer_name,
      record?.partyName,
      record?.party_name,
      record?.customer?.customer_name,
      record?.customer?.name,
      record?.data?.orderData?.customerName,
      record?.data?.orderData?.customer_name,
      record?.data?.orderData?.partyName,
      record?.data?.orderData?.party_name,
      record?.orderData?.customerName,
      record?.orderData?.customer_name,
      record?.orderData?.partyName,
      record?.orderData?.party_name,
    ]

    return candidates.find((value) => value && String(value).trim()) || ""
  }

  const getSlipReference = (prod: any) => {
    const orderThrough = String(prod?.isOrderThrough || prod?.is_order_through || prod?.orderThrough || prod?.order_through || "").trim().toLowerCase()
    if (orderThrough === "salesperson") {
      return {
        label: "Salesperson",
        value: prod?.salespersonName || prod?.salesperson_name || prod?.salesperson || "",
      }
    }
    if (orderThrough === "broker") {
      return {
        label: "Broker",
        value: prod?.brokerName || prod?.broker_name || prod?.broker || "",
      }
    }
    if (orderThrough === "direct") {
      return { label: "Direct", value: "" }
    }

    const hasBrokerFlag = Boolean(prod?.isBroker || prod?.is_order_through_broker)
    if (hasBrokerFlag) {
      return {
        label: "Broker",
        value: prod?.brokerName || prod?.broker_name || prod?.broker || "",
      }
    }

    const salespersonName = prod?.salespersonName || prod?.salesperson_name || prod?.salesperson
    if (salespersonName) {
      return { label: "Salesperson", value: salespersonName }
    }

    return { label: "Direct", value: "" }
  }

  const renderSlipContent = () => {
    if (selectedItems.length === 0 || dialogSelectedProducts.length === 0) return null
    const productsForSlip = selectedItems.flatMap((g: any) =>
      (g._allProducts || []).filter((p: any) => dialogSelectedProducts.includes(p._rowKey))
    )
    const partyGroups: Record<string, any[]> = {}
    productsForSlip.forEach((p: any) => {
      const pName = getCustomerName(p) || "Unknown Party"
      if (!partyGroups[pName]) partyGroups[pName] = []
      partyGroups[pName].push(p)
    })
    const OIL_COLORS: Record<string, string> = { "RICE OIL": "#FCE4D6", "SOYA OIL": "#E2EFDA", "PALM OIL": "#C5D9F1", "OTHERS": "#E5E7EB" }
    const OIL_TITLES: Record<string, string> = { "RICE OIL": "Rice Oil", "SOYA OIL": "Soya Oil", "PALM OIL": "Palm Oil", "OTHERS": "Other" }
    const fmtWt = (n: number) => Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: wd, maximumFractionDigits: wd })
    const fmtDT = (s: any) => {
      if (!s) return ""
      const d = new Date(s)
      if (isNaN(d.getTime())) return ""
      const pad = (n: number) => String(n).padStart(2, "0")
      let h = d.getHours()
      const ampm = h >= 12 ? "PM" : "AM"
      h = h % 12 || 12
      return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${String(d.getFullYear()).slice(2)} ${pad(h)}:${pad(d.getMinutes())} ${ampm}`
    }
    return (
      <div className="space-y-8">
        {Object.entries(partyGroups).map(([party, partyProducts]) => {
          const firstProd = partyProducts[0]
          const date = new Date().toLocaleDateString('en-GB')
          const commitmentNo = firstProd.orderNo || "—"
          const reference = getSlipReference(firstProd)
          const place = dedupeAddressText(firstProd.address || firstProd.customer_delivery_address || firstProd.customer_address) || "—"
          const partyMo = firstProd.whatsapp || firstProd.customer_contact_person_whatsapp_no || firstProd.party_mo || firstProd.mobile || "—"
          const processId = firstProd.processid || firstProd.process_id || firstProd.processId || "—"
          const { punchBy, punchAt, preApproveBy, preApproveAt, approveBy, approveAt } = pickLatestAuditTrail(partyProducts)
          const status = firstProd.has_prior_dispatch ? "Pending" : "Original"
          const categories: Record<string, any[]> = { "RICE OIL": [], "SOYA OIL": [], "PALM OIL": [], "OTHERS": [] }
          partyProducts.forEach((prod: any) => {
            const name = (prod.productName || "").toUpperCase()
            const qty = parseFloat(String(getProductQty(prod) || "0"))
            const unit = prod.uom || "PCS"
            const item = { name: prod.productName, unit, qty, weight: calculateWeight(prod.productName, qty), grossWeight: calculateGrossWeight(prod.productName, qty) }
            if (name.includes("RBO") || name.includes("RICE")) categories["RICE OIL"].push(item)
            else if (name.includes("SBO") || name.includes("SOYA")) categories["SOYA OIL"].push(item)
            else if (name.includes("PALM")) categories["PALM OIL"].push(item)
            else categories["OTHERS"].push(item)
          })
          return (
            <div key={party} className="border border-black bg-white text-black mb-8 last:mb-0 max-w-[600px] mx-auto">
              <div className="text-center px-2 pt-3 pb-2">
                <h1 className="text-xl font-black">SHRI SHYAM OIL EXTRACTIONS PVT LTD</h1>
                <p className="text-[11px] text-gray-500">Vill: Banari, PO: Banari, Dist: Janjgir-Champa (CG)</p>
                <div className="text-base font-bold mt-1">Oil Dispatch Voucher</div>
              </div>
              <div className="grid grid-cols-2 text-xs border-t border-black">
                <div className="border-b border-r border-black p-1.5"><span className="font-bold">DO no.:</span> {commitmentNo}</div>
                <div className="border-b border-black p-1.5"><span className="font-bold">DO Date:</span> {date}</div>
                <div className="border-b border-r border-black p-1.5"><span className="font-bold">Customer:</span> {party}</div>
                <div className="border-b border-black p-1.5">
                  <span className="font-bold">{reference.label}{reference.label !== "Direct" && reference.value ? ":" : ""}</span>
                  {reference.label !== "Direct" && reference.value ? ` ${reference.value}` : ""}
                </div>
                <div className="border-b border-r border-black p-1.5"><span className="font-bold">Address:</span> {place}</div>
                <div className="border-b border-black p-1.5">
                  <span className="font-bold">Mob.:</span> {partyMo}<br />
                  <span className="font-bold">Status:</span> {status}
                </div>
              </div>
              <table className="w-full border-collapse">
                <thead>
                  <tr style={{ background: "#A6A6A6" }}>
                    <th className="border border-black border-t-0 p-1.5 text-left text-xs w-full">Item Name</th>
                    <th className="border border-black border-t-0 p-1.5 text-center text-xs whitespace-nowrap">QTY</th>
                    <th className="border border-black border-t-0 p-1.5 text-center text-xs whitespace-nowrap">UOM</th>
                    <th className="border border-black border-t-0 p-1.5 text-center text-xs whitespace-nowrap">Net Wt.</th>
                    <th className="border border-black border-t-0 p-1.5 text-center text-xs whitespace-nowrap">Gross Wt.</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(categories).map(([category, items]) => {
                    if (items.length === 0) return null
                    const catQty = items.reduce((s: number, i: any) => s + i.qty, 0)
                    const catWeight = items.reduce((s: number, i: any) => s + i.weight, 0)
                    const catGross = items.reduce((s: number, i: any) => s + i.grossWeight, 0)
                    return (
                      <Fragment key={category}>
                        <tr style={{ background: OIL_COLORS[category] }} className="font-bold text-center"><td colSpan={5} className="border border-black p-1 text-sm">{OIL_TITLES[category]}</td></tr>
                        {items.map((item: any, idx: number) => (
                          <tr key={idx}>
                            <td className="border border-black p-1.5 text-xs">{item.name}</td>
                            <td className="border border-black p-1.5 text-xs text-center">{item.qty}</td>
                            <td className="border border-black p-1.5 text-xs text-center">{item.unit}</td>
                            <td className="border border-black p-1.5 text-xs text-right whitespace-nowrap">{fmtWt(item.weight)} KGS</td>
                            <td className="border border-black p-1.5 text-xs text-right whitespace-nowrap">{fmtWt(item.grossWeight)} KGS</td>
                          </tr>
                        ))}
                        <tr style={{ background: OIL_COLORS[category] }} className="font-bold">
                          <td className="border border-black p-1.5 text-xs text-right whitespace-nowrap">Total {OIL_TITLES[category]}</td>
                          <td className="border border-black p-1.5 text-xs text-center">{catQty}</td>
                          <td className="border border-black p-1.5 text-xs"></td>
                          <td className="border border-black p-1.5 text-xs text-right whitespace-nowrap">{fmtWt(catWeight)} KGS</td>
                          <td className="border border-black p-1.5 text-xs text-right whitespace-nowrap">{fmtWt(catGross)} KGS</td>
                        </tr>
                      </Fragment>
                    )
                  })}
                  <tr className="bg-black text-white font-bold">
                    <td className="border border-black p-1.5 text-xs text-center">Grand Total</td>
                    <td className="border border-black p-1.5 text-xs text-center">{partyProducts.reduce((s: number, p: any) => s + parseFloat(String(getProductQty(p) || "0")), 0)}</td>
                    <td className="border border-black p-1.5 text-xs"></td>
                    <td className="border border-black p-1.5 text-xs text-right whitespace-nowrap">{fmtWt(partyProducts.reduce((s: number, p: any) => s + calculateWeight(p.productName, getProductQty(p)), 0))} KGS</td>
                    <td className="border border-black p-1.5 text-xs text-right whitespace-nowrap">{fmtWt(partyProducts.reduce((s: number, p: any) => s + calculateGrossWeight(p.productName, getProductQty(p)), 0))} KGS</td>
                  </tr>
                  <tr>
                    <td colSpan={5} className="border border-black p-2 align-top">
                      <div className="flex justify-between gap-2 text-[11px]">
                        <div className="text-center flex-1"><span className="underline">Order Punch By: {punchBy}</span><br />({fmtDT(punchAt)})</div>
                        <div className="text-center flex-1"><span className="underline">Pre-Approve By: {preApproveBy}</span><br />({fmtDT(preApproveAt)})</div>
                        <div className="text-center flex-1"><span className="underline">Approve By: {approveBy}</span><br />({fmtDT(approveAt)})</div>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )
        })}
      </div>
    )
  }

  const buildSlipParties = () => {
    const productsForSlip = selectedItems.flatMap((g: any) =>
      (g._allProducts || []).filter((p: any) => dialogSelectedProducts.includes(p._rowKey))
    )
    const partyGroups: Record<string, any[]> = {}
    productsForSlip.forEach((p: any) => {
      const pName = getCustomerName(p) || "Unknown Party"
      if (!partyGroups[pName]) partyGroups[pName] = []
      partyGroups[pName].push(p)
    })
    return Object.entries(partyGroups).map(([party, partyProducts]) => {
      const firstProd = partyProducts[0]
      const reference = getSlipReference(firstProd)
      const { punchBy, punchAt, preApproveBy, preApproveAt, approveBy, approveAt } = pickLatestAuditTrail(partyProducts)
      return {
        party,
        commitmentNo: firstProd.orderNo || "—",
        date: new Date().toLocaleDateString('en-GB'),
        referenceLabel: reference.label,
        referenceValue: reference.value,
        place: dedupeAddressText(firstProd.address || firstProd.customer_delivery_address || firstProd.customer_address) || "—",
        partyMo: firstProd.whatsapp || firstProd.customer_contact_person_whatsapp_no || firstProd.party_mo || firstProd.mobile || "—",
        status: firstProd.has_prior_dispatch ? "Pending" : "Original",
        processId: firstProd.processid || firstProd.process_id || firstProd.processId || "—",
        punchBy,
        punchAt,
        preApproveBy,
        preApproveAt,
        approveBy,
        approveAt,
        products: partyProducts.map((prod: any) => {
          const qty = parseFloat(String(getProductQty(prod) || "0"))
          return {
            productName: prod.productName || "—",
            uom: prod.uom || "PCS",
            qty,
            weight: calculateWeight(prod.productName, qty),
            grossWeight: calculateGrossWeight(prod.productName, qty),
          }
        }),
      }
    })
  }

  const handleDownloadSlip = () => {
    if (selectedItems.length === 0 || dialogSelectedProducts.length === 0) {
      toast({ title: "Error", description: "Please select products to download slip", variant: "destructive" })
      return
    }
    generateDispatchSlipPdf(buildSlipParties(), "dispatch-slip.pdf")
  }

  const handlePrintSlip = () => {
    if (selectedItems.length === 0 || dialogSelectedProducts.length === 0) {
      toast({ title: "Error", description: "Please select products to print slip", variant: "destructive" })
      return
    }
    generateDispatchSlipPdf(buildSlipParties(), "dispatch-slip.pdf", { print: true })
  }

  const PAGE_COLUMNS = [
    { id: "partySoDate", label: "DO Date" },
    { id: "orderNo", label: "DO Number" },
    { id: "processId", label: "Manual Sauda No." },
    { id: "customerName", label: "Customer Name" },
    { id: "totalQtyBox", label: "Total Qty (Box)" },
    { id: "totalQtyKgs", label: "Total Qty (KGS)" },
    { id: "totalOrderAmount", label: "Total Order Amount" },
    { id: "deliveryFrom", label: "Dispatch from" },
    { id: "remarks", label: "Remarks" },
    { id: "brokerName", label: "Broker" },
    { id: "punchBy", label: "Order Punch By" },
    { id: "actualDatetime", label: "Actual Datetime" },
  ]

  const [visibleColumns, setVisibleColumns] = usePersistedColumns(
    "dispatch-material-columns",
    ["partySoDate", "orderNo", "processId", "customerName", "totalQtyBox", "totalQtyKgs", "totalOrderAmount", "deliveryFrom", "remarks", "brokerName", "punchBy", "actualDatetime"]
  )
  const [columnOrder, setColumnOrder] = useColumnOrder("dispatch-material", PAGE_COLUMNS.map(c => c.id))
  const orderedVisibleCols = columnOrder
    .map(id => PAGE_COLUMNS.find(c => c.id === id))
    .filter((col): col is typeof PAGE_COLUMNS[0] => !!col && visibleColumns.includes(col.id))
  const handleColumnReorder = useCallback((newVisibleOrder: string[]) => {
    const hiddenCols = columnOrder.filter(id => !visibleColumns.includes(id))
    setColumnOrder([...newVisibleOrder, ...hiddenCols])
  }, [columnOrder, visibleColumns, setColumnOrder])


  // Pending query with numeric pagination
  const {
    data: pendingData,
    isLoading: isPendingLoading,
    refetch: refetchPending,
  } = useQuery({
    queryKey: ["dispatch-pending", filterValues, user?.depo_access?.['Dispatch Planning'], pendingPage, selectedDepoTab],
    queryFn: async () => {
      const response = await dispatchPlanningApi.getPending({
        page: pendingPage,
        limit: limit,
        order_no: filterValues.search,
        start_date: filterValues.startDate,
        end_date: filterValues.endDate,
        customer_name: filterValues.partyName === "all" ? undefined : filterValues.partyName,
        manual_sauda_no: filterValues.manualSaudaNo || undefined,
        depo_names: selectedDepoTab ? [selectedDepoTab] : (user?.depo_access?.['Dispatch Planning'] || [])
      });
      return response.success ? response.data : { dispatches: [], pagination: { total: 0 } };
    },
    enabled: !!selectedDepoTab, // wait until depot is selected
    staleTime: 0,
    refetchOnWindowFocus: true,
  });

  const pendingOrders = pendingData?.dispatches || [];

  // Reset to page 1 on filter or depot change
  useEffect(() => {
    setPendingPage(1);
  }, [filterValues, selectedDepoTab]);

  const fetchCustomers = async () => {
    try {
      const response = await customerApi.getAll({ all: 'true' });
      if (response.success) {
        const customerList = response.data.customers || (Array.isArray(response.data) ? response.data : []);
        setAllCustomers(customerList);
      }
    } catch (error) {
      console.error("[DISPATCH] Failed to fetch customers:", error);
    }
  };

  const fetchDepots = async () => {
    try {
      const response = await depotApi.getAll({ all: 'false' });
      if (response.success && response.data?.depots) {
        let depots = response.data.depots;

        // Filter by user permissions
        // Filter by user permissions: if missing from depo_access object, we allow all for backward compatibility/admins.
        // If the key exists but is empty [], we show NOTHING.
        // Filter by user permissions: strict deny-by-default even for admins.
        const allowedDepos = user?.depo_access?.['Dispatch Planning'] || [];
        depots = depots.filter((d: any) =>
          allowedDepos.some(ad => ad.toLowerCase() === d.depot_name.toLowerCase())
        );

        const sortedDepots = [...depots].sort((a, b) => {
          const aIsBanari = a.depot_name.toLowerCase() === 'banari'
          const bIsBanari = b.depot_name.toLowerCase() === 'banari'
          if (aIsBanari && !bIsBanari) return -1
          if (!aIsBanari && bIsBanari) return 1
          return a.depot_name.localeCompare(b.depot_name)
        })
        setActiveDepots(sortedDepots);
        // Set default depot: prefer Banari if user has access, otherwise first in list
        if (sortedDepots.length > 0 && !sortedDepots.some((d: any) => d.depot_name === selectedDepoTab)) {
          const banari = sortedDepots.find((d: any) => d.depot_name.toLowerCase() === 'banari');
          setSelectedDepoTab(banari ? banari.depot_name : sortedDepots[0].depot_name);
        }
      }
    } catch (error) {
      console.error("[DISPATCH] Failed to fetch depots:", error);
    }
  };

  const fetchSkus = async () => {
    try {
      const response = await skuApi.getAll({ limit: 1000, scope: "weight_lookup" })
      let skuArray: any[] = []
      if (response?.data) {
        if (Array.isArray(response.data)) skuArray = response.data
        else skuArray = response.data.skuDetails || response.data.skus || response.data.items || []
      }
      setSkus(skuArray)
    } catch { }
  }

  useEffect(() => {
    fetchCustomers();
    fetchDepots();
    fetchSkus();
  }, [user?.depo_access])

  const availableDepos = useMemo(() => {
    return activeDepots.map(d => d.depot_name);
  }, [activeDepots]);

  useEffect(() => {
    if (availableDepos.length > 0 && (!selectedDepoTab || !availableDepos.includes(selectedDepoTab))) {
      const banari = availableDepos.find(d => d.toLowerCase() === 'banari');
      setSelectedDepoTab(banari ?? availableDepos[0]);
    }
  }, [availableDepos, selectedDepoTab]);

  const [selectedItems, setSelectedItems] = useState<any[]>([])
  const [dialogSelectedProducts, setDialogSelectedProducts] = useState<string[]>([])

  const toggleSelectAll = () => {
    if (selectedItems.length === displayRows.length) {
      setSelectedItems([])
    } else {
      setSelectedItems([...displayRows])
    }
  }

  const toggleSelectItem = (item: any) => {
    const key = item._rowKey
    const isSelected = selectedItems.some(i => i._rowKey === key)

    if (isSelected) {
      setSelectedItems(prev => prev.filter(i => i._rowKey !== key))
    } else {
      setSelectedItems(prev => [...prev, item])
    }
  }

  const handleOpenDialog = () => {
    if (selectedItems.length > 0) {
      setSelectedGroup(selectedItems[0])
      // Default: Select ALL products in all selected groups for dispatch
      const allKeys = selectedItems.flatMap(g => g._allProducts || []).map((p: any) => p._rowKey)
      setDialogSelectedProducts(allKeys)
      setIsDialogOpen(true)
    }
  }

  // Approved, Remaining and Plan Qty totals of the ticked rows (shown above and below the popup table).
  const getSelectedQtyTotals = (products: any[]): number[] => {
    const selected = products.filter((p: any) => dialogSelectedProducts.includes(p._rowKey))
    return [
      (p: any) => p.approvalQty,
      (p: any) => p.remainingDispatchQty ?? p.approvalQty,
      (p: any) => dispatchDetails[p._rowKey]?.qty ?? p.remainingDispatchQty ?? p.approvalQty,
    ].map((getQty) => selected.reduce((sum: number, p: any) => sum + (Number(getQty(p)) || 0), 0))
  }

  const toggleSelectDialogProduct = (key: string) => {
    if (dialogSelectedProducts.includes(key)) {
      setDialogSelectedProducts(prev => prev.filter(k => k !== key))
    } else {
      setDialogSelectedProducts(prev => [...prev, key])
    }
  }

  // Get all flattened products from selected Groups
  const allProductsFromSelectedGroups = useMemo(() => {
    return selectedItems.flatMap(group => group._allProducts || [])
  }, [selectedItems])

  // Active row inside the Transfer Details modal + resolved Bill To / Ship To customer IDs and addresses
  const currentTransferProd = useMemo(
    () => (currentTransferRowKey ? allProductsFromSelectedGroups.find(p => p._rowKey === currentTransferRowKey) : undefined),
    [currentTransferRowKey, allProductsFromSelectedGroups]
  );
  const currentTransferRowData = currentTransferRowKey ? dispatchDetails[currentTransferRowKey]?.transferData : undefined;
  const activeBillCompanyVal = isTransferPopupOpen ? (currentTransferRowData?.billTo?.company ?? currentTransferProd?.bill_company_name ?? "") : "";
  const activeShipCompanyVal = isTransferPopupOpen ? (currentTransferRowData?.shipTo?.company ?? currentTransferProd?.ship_company_name ?? "") : "";
  const activeBillAddressVal = isTransferPopupOpen ? (currentTransferRowData?.billTo?.address ?? currentTransferProd?.bill_address ?? "") : "";
  const activeShipAddressVal = isTransferPopupOpen ? (currentTransferRowData?.shipTo?.address ?? currentTransferProd?.ship_address ?? "") : "";

  const effectiveBillCustomerId = currentTransferRowData?.billTo?.customerId ?? resolvedTransferCustomerIds.bill;
  const effectiveShipCustomerId = currentTransferRowData?.shipTo?.customerId ?? resolvedTransferCustomerIds.ship;

  const { addresses: billAddressOptions, isLoading: isBillAddrsLoading } = useCustomerAddresses(
    isTransferPopupOpen ? effectiveBillCustomerId : null,
    statesById
  );
  const { addresses: shipAddressOptions, isLoading: isShipAddrsLoading } = useCustomerAddresses(
    isTransferPopupOpen ? effectiveShipCustomerId : null,
    statesById
  );

  // Resolve Bill To / Ship To customer IDs when opening Transfer Details with pre-filled company names
  useEffect(() => {
    if (!isTransferPopupOpen || !currentTransferRowKey) {
      setResolvedTransferCustomerIds({ bill: null, ship: null });
      return;
    }
    let cancelled = false;
    const findCustomerId = async (companyVal: string, savedAddress: string): Promise<number | null> => {
      const [rawName, gstinPart = ""] = String(companyVal || "").split("|");
      const cleanName = rawName.trim();
      if (!cleanName) return null;

      const pickMatch = (list: any[]) => {
        if (!Array.isArray(list) || list.length === 0) return null;
        if (gstinPart) {
          const exactGst = list.find((c: any) => c.customer_name === cleanName && (c.gstin || "") === gstinPart);
          if (exactGst) return exactGst.id;
        }
        const byName = list.filter((c: any) => c.customer_name === cleanName);
        if (byName.length === 1) return byName[0].id;
        if (byName.length > 1 && savedAddress) {
          const normSaved = savedAddress.toLowerCase();
          const byAddr = byName.find((c: any) => {
            const printed = formatAddressForPrint(c).toLowerCase();
            return printed === normSaved || (c.address_line_1 && normSaved.includes(String(c.address_line_1).toLowerCase()));
          });
          if (byAddr) return byAddr.id;
        }
        return (byName[0] || list[0])?.id ?? null;
      };

      const localHit = pickMatch(allCustomers);
      if (localHit) return localHit;
      try {
        const res = await customerApi.getAll({ search: cleanName, limit: 25 });
        return pickMatch(res?.data?.customers || []);
      } catch {
        return null;
      }
    };

    (async () => {
      const [bill, ship] = await Promise.all([
        currentTransferRowData?.billTo?.customerId ? Promise.resolve(currentTransferRowData.billTo.customerId) : findCustomerId(activeBillCompanyVal, activeBillAddressVal),
        currentTransferRowData?.shipTo?.customerId ? Promise.resolve(currentTransferRowData.shipTo.customerId) : findCustomerId(activeShipCompanyVal, activeShipAddressVal),
      ]);
      if (!cancelled) setResolvedTransferCustomerIds({ bill, ship });
    })();

    return () => { cancelled = true; };
  }, [isTransferPopupOpen, currentTransferRowKey, activeBillCompanyVal, activeShipCompanyVal, currentTransferRowData?.billTo?.customerId, currentTransferRowData?.shipTo?.customerId, allCustomers]);

  const matchTransferAddressOption = useCallback((options: CustomerAddressOption[], addressText: string, addressCode?: string): CustomerAddressOption | undefined => {
    if (!options.length) return undefined;
    if (addressCode) {
      const byCode = options.find((a) => a.addressCode === addressCode);
      if (byCode) return byCode;
    }
    const clean = dedupeAddressText(addressText).toLowerCase();
    if (!clean) return undefined;
    return options.find((a) => formatCustomerAddress(a).toLowerCase() === clean)
      || options.find((a) => a.addressLine1 && clean.includes(a.addressLine1.trim().toLowerCase()) && (!a.pincode || clean.includes(String(a.pincode).trim().toLowerCase())));
  }, []);

  // Auto-select Registered Address (Default) when a company is chosen and no address is set yet
  useEffect(() => {
    if (!isTransferPopupOpen || !currentTransferRowKey || billAddressOptions.length === 0) return;
    const matched = matchTransferAddressOption(billAddressOptions, activeBillAddressVal, currentTransferRowData?.billTo?.addressCode);
    if (!matched && !activeBillAddressVal) {
      const first = billAddressOptions[0];
      const formatted = formatCustomerAddress(first);
      setDispatchDetails((prev) => {
        const existing = prev[currentTransferRowKey] || { qty: "0" };
        const prevData = existing.transferData || {
          billTo: { company: currentTransferProd?.bill_company_name || "", address: "" },
          shipTo: { company: currentTransferProd?.ship_company_name || "", address: currentTransferProd?.ship_address || "" },
          freightRate: currentTransferProd?.freight_rate?.toString() || "0.00",
        };
        return {
          ...prev,
          [currentTransferRowKey]: {
            ...existing,
            transferData: {
              ...prevData,
              billTo: { ...prevData.billTo, address: formatted, customerId: effectiveBillCustomerId, addressCode: first.addressCode },
            },
          },
        };
      });
    }
  }, [isTransferPopupOpen, currentTransferRowKey, billAddressOptions, activeBillAddressVal, currentTransferRowData?.billTo?.addressCode, matchTransferAddressOption]);

  useEffect(() => {
    if (!isTransferPopupOpen || !currentTransferRowKey || shipAddressOptions.length === 0) return;
    const matched = matchTransferAddressOption(shipAddressOptions, activeShipAddressVal, currentTransferRowData?.shipTo?.addressCode);
    if (!matched && !activeShipAddressVal) {
      const first = shipAddressOptions[0];
      const formatted = formatCustomerAddress(first);
      setDispatchDetails((prev) => {
        const existing = prev[currentTransferRowKey] || { qty: "0" };
        const prevData = existing.transferData || {
          billTo: { company: currentTransferProd?.bill_company_name || "", address: currentTransferProd?.bill_address || "" },
          shipTo: { company: currentTransferProd?.ship_company_name || "", address: "" },
          freightRate: currentTransferProd?.freight_rate?.toString() || "0.00",
        };
        return {
          ...prev,
          [currentTransferRowKey]: {
            ...existing,
            transferData: {
              ...prevData,
              shipTo: { ...prevData.shipTo, address: formatted, customerId: effectiveShipCustomerId, addressCode: first.addressCode },
            },
          },
        };
      });
    }
  }, [isTransferPopupOpen, currentTransferRowKey, shipAddressOptions, activeShipAddressVal, currentTransferRowData?.shipTo?.addressCode, matchTransferAddressOption]);

  const selectedBillAddressOption = useMemo(
    () => matchTransferAddressOption(billAddressOptions, activeBillAddressVal, currentTransferRowData?.billTo?.addressCode),
    [billAddressOptions, activeBillAddressVal, currentTransferRowData?.billTo?.addressCode, matchTransferAddressOption]
  );
  const selectedShipAddressOption = useMemo(
    () => matchTransferAddressOption(shipAddressOptions, activeShipAddressVal, currentTransferRowData?.shipTo?.addressCode),
    [shipAddressOptions, activeShipAddressVal, currentTransferRowData?.shipTo?.addressCode, matchTransferAddressOption]
  );

  // Ledger charges of the orders in the dialog (one set per order, counted once)
  const dialogOrderNos = useMemo(
    () => Array.from(new Set(allProductsFromSelectedGroups.map((p: any) => p.orderNo).filter(Boolean))) as string[],
    [allProductsFromSelectedGroups]
  )
  const dialogCharges = useOrderCharges(dialogOrderNos)

  const formatDate = (dateStr: string) => {
    if (!dateStr) return "—";
    try {
      const date = new Date(dateStr);
      if (isNaN(date.getTime())) return dateStr;
      return date.toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });
    } catch (e) {
      return dateStr;
    }
  };

  const handleBulkDispatch = async () => {
    setIsProcessing(true)
    try {
      if (selectedItems.length === 0 || dialogSelectedProducts.length === 0) {
        toast({
          title: "No Items Selected",
          description: "Please select items to dispatch",
          variant: "destructive",
        });
        return;
      }

      const successfulDispatches: any[] = []
      const failedDispatches: any[] = []
      // "DO/26-27/0019 – Product name" so a failure can be traced to the exact line.
      const describeItem = (it: any) => [it?.orderNo, it?.productName || it?.product_name].filter(Boolean).join(" – ") || `Order item #${it?.id}`

      const itemsToProcess = allProductsFromSelectedGroups.filter((p: any) => dialogSelectedProducts.includes(p._rowKey))

      // 1. Validation Check: Ensure no quantities are 0
      const itemsWithZeroQty = itemsToProcess.filter(item => {
        const rowKey = item._rowKey;
        const qty = dispatchDetails[rowKey]?.qty !== undefined ? dispatchDetails[rowKey].qty : (item.remainingDispatchQty !== undefined ? item.remainingDispatchQty : item.approvalQty);
        return Number(qty) <= 0;
      });

      if (itemsWithZeroQty.length > 0) {
        toast({
          title: "Submission Blocked",
          description: "Select quantity greater than 0 to dispatch items.",
          variant: "destructive",
        });
        setIsProcessing(false);
        return;
      }

      // Submit each item to backend API
      for (const item of itemsToProcess) {
        const orderId = item.id // Use the order_dispatch table ID from backend
        const rowKey = item._rowKey;

        const deliveryVal = dispatchDetails[rowKey]?.deliveryFrom || "in-stock";
        const dispatchQty = dispatchDetails[rowKey]?.qty !== undefined ? dispatchDetails[rowKey].qty : (item.remainingDispatchQty !== undefined ? item.remainingDispatchQty : item.approvalQty);

        try {
          if (orderId) {
            const tData = dispatchDetails[rowKey]?.transferData;
            const dispatchData = {
              dispatchFrom: deliveryVal,
              dispatchQty: dispatchQty,
              userId: user?.id || null,
              transfer: dispatchDetails[rowKey]?.transfer || item.transfer || 'no',
              billCompanyName: (tData?.billTo?.company ? tData.billTo.company.split('|')[0] : item.bill_company_name) || null,
              billAddress: tData?.billTo?.address || item.bill_address || null,
              shipCompanyName: (tData?.shipTo?.company ? tData.shipTo.company.split('|')[0] : item.ship_company_name) || null,
              shipAddress: tData?.shipTo?.address || item.ship_address || null,
              freightRate: tData?.freightRate !== undefined ? tData.freightRate : (item.freight_rate || 0),
            };

            const response = await dispatchPlanningApi.submit(orderId, dispatchData);

            if (response.success) {
              successfulDispatches.push({ item, dsrNumber: response.data?.dsrNumber });
            } else {
              failedDispatches.push({ item, label: describeItem(item), error: extractErrorMessage(response, 'Dispatch submission failed') });
            }
          }
        } catch (error: any) {
          // Preserve error.code so stale-write (409) conflicts can be told apart below.
          failedDispatches.push({ item, label: describeItem(item), error: extractErrorMessage(error, 'Dispatch submission failed'), code: error?.code });
        }
      }

      // Show results
      if (successfulDispatches.length > 0) {
        toast({
          title: "Dispatches Submitted Successfully",
          description: `${successfulDispatches.length} dispatch(es) submitted.`,
        });

        setSelectedItems([]);
        setDispatchDetails({});
        setDialogSelectedProducts([]);
        setIsDialogOpen(false);

        await refetchPending();
        queryClient.invalidateQueries({ queryKey: ["dispatch-history"] });
        queryClient.invalidateQueries({ queryKey: ["approval-pending"] });
        queryClient.invalidateQueries({ queryKey: ["approval-history"] });
        queryClient.invalidateQueries({ queryKey: ["approval-order-detail"] });
        // Stay on Dispatch Planning after saving - no automatic jump to Plan Vehicle.
      }

      // Split failures: stale-write conflicts (row already processed/moved by another
      // user) get a dedicated message and always trigger a refetch so the phantom rows
      // drop off the list — even when nothing in this batch succeeded.
      const staleDispatches = failedDispatches.filter((f: any) => isStaleWriteError(f));
      const otherDispatches = failedDispatches.filter((f: any) => !isStaleWriteError(f));

      if (staleDispatches.length > 0) {
        toast({
          title: "Already Processed",
          description: `${staleDispatches.map((f: any) => f.label).join(", ")}: already processed or moved to the next stage (Plan Vehicle) by another user or an earlier submit. Refreshing the list…`,
          variant: "destructive",
        });
        if (successfulDispatches.length === 0) {
          await refetchPending();
          queryClient.invalidateQueries({ queryKey: ["dispatch-history"] });
        }
      }

      if (otherDispatches.length > 0) {
        toast({
          title: otherDispatches.length === 1 ? "Dispatch Failed" : `${otherDispatches.length} Dispatches Failed`,
          description: otherDispatches.map((f: any) => `${f.label}: ${f.error}`).join(" | "),
          variant: "destructive",
        })
        // Re-sync the list so the screen reflects what actually happened on the server.
        if (successfulDispatches.length === 0) await refetchPending()
      }
    } catch (error: any) {
      toast({
        title: "Error",
        description: extractErrorMessage(error, "An unexpected error occurred"),
        variant: "destructive",
      });
    } finally {
      setIsProcessing(false)
    }
  }

  const handleRevertToApproval = async () => {
    if (!revertRemarks.trim()) {
      toast({ title: "Validation Error", description: "Revert remarks are required", variant: "destructive" });
      return;
    }

    setIsProcessing(true);
    try {
      const itemsToRevert = allProductsFromSelectedGroups.filter((p: any) => dialogSelectedProducts.includes(p._rowKey));

      if (itemsToRevert.length === 0) {
        toast({ title: "Error", description: "No products selected to revert", variant: "destructive" });
        setIsProcessing(false);
        return;
      }

      const successfulReverts: any[] = [];
      const failedReverts: any[] = [];

      for (const item of itemsToRevert) {
        const orderItemId = item.id;
        if (!orderItemId) continue;

        try {
          const res = await dispatchPlanningApi.revertToApproval(orderItemId, user?.id || null, revertRemarks.trim());
          if (res.success) {
            successfulReverts.push(orderItemId);
          } else {
            failedReverts.push({ orderItemId, message: extractErrorMessage(res, "Failed to revert item") });
          }
        } catch (err: any) {
          failedReverts.push({ orderItemId, message: extractErrorMessage(err, "Failed to revert item") });
        }
      }

      if (successfulReverts.length > 0) {
        toast({
          title: "Revert Successful",
          description: `${successfulReverts.length} item(s) reverted to Approval of Order.`,
        });

        setIsDialogOpen(false);
        setSelectedItems([]);
        setDialogSelectedProducts([]);
        setDispatchDetails({});
        setRevertRemarks("");

        await refetchPending();
        queryClient.invalidateQueries({ queryKey: ["dispatch-history"] });
        queryClient.invalidateQueries({ queryKey: ["approval-pending"] });
        queryClient.invalidateQueries({ queryKey: ["approval-history"] });
        queryClient.invalidateQueries({ queryKey: ["approval-order-detail"] });
      }

      if (failedReverts.length > 0) {
        const messages = Array.from(new Set(failedReverts.map((f) => f.message).filter(Boolean)));
        toast({
          title: successfulReverts.length > 0 ? "Partial Revert Failure" : "Revert Failed",
          description: messages[0] || `Failed to revert ${failedReverts.length} item(s).`,
          variant: "destructive",
        });
        if (successfulReverts.length === 0) {
          await refetchPending();
          queryClient.invalidateQueries({ queryKey: ["dispatch-history"] });
        }
      }
    } catch (error: any) {
      toast({
        title: "Error",
        description: extractErrorMessage(error, "An unexpected error occurred during revert"),
        variant: "destructive",
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCancel = async () => {
    if (!revertRemarks.trim()) {
      toast({ title: "Validation Error", description: "Cancellation remarks are required", variant: "destructive" });
      return;
    }

    if (role !== 'super_admin') {
      toast({ title: "Access Denied", description: "Only Super Admin can cancel a Dispatch Planning order", variant: "destructive" });
      return;
    }

    setIsProcessing(true);
    try {
      const itemsToCancel = allProductsFromSelectedGroups.filter((p: any) => dialogSelectedProducts.includes(p._rowKey));

      if (itemsToCancel.length === 0) {
        toast({ title: "Error", description: "No products selected to cancel", variant: "destructive" });
        setIsProcessing(false);
        return;
      }

      const successfulCancels: any[] = [];
      const failedCancels: any[] = [];

      for (const item of itemsToCancel) {
        const orderId = item.id;
        if (!orderId) continue;

        try {
          const res = await dispatchPlanningApi.cancel(orderId, user?.id || null, revertRemarks.trim());
          if (res.success) {
            successfulCancels.push(orderId);
          } else {
            failedCancels.push({ orderId, message: extractErrorMessage(res, "Failed to cancel item") });
          }
        } catch (err: any) {
          failedCancels.push({ orderId, message: extractErrorMessage(err, "Failed to cancel item") });
        }
      }

      if (successfulCancels.length > 0) {
        toast({
          title: "Order Cancelled",
          description: `${successfulCancels.length} item(s) cancelled.`,
        });

        setIsDialogOpen(false);
        setSelectedItems([]);
        setDialogSelectedProducts([]);
        setDispatchDetails({});
        setRevertRemarks("");

        await refetchPending();
      }

      if (failedCancels.length > 0) {
        const messages = Array.from(new Set(failedCancels.map((f) => f.message).filter(Boolean)));
        toast({
          title: successfulCancels.length > 0 ? "Partial Cancel Failure" : "Cancel Failed",
          description: messages[0] || `Failed to cancel ${failedCancels.length} item(s).`,
          variant: "destructive",
        });
        if (successfulCancels.length === 0) {
          await refetchPending();
        }
      }
    } catch (error: any) {
      toast({
        title: "Error",
        description: extractErrorMessage(error, "An unexpected error occurred during cancellation"),
        variant: "destructive",
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePreclose = async (id: number, qty: number, action: "commitment" | "close", remarks: string) => {
    if (!remarks.trim()) {
      toast({ title: "Reason Required", description: "Please enter a reason for preclosing.", variant: "destructive" });
      return;
    }
    setIsProcessing(true);
    try {
      const res = await dispatchPlanningApi.preclose(id, {
        precloseQty: qty,
        userId: user?.id || null,
        action,
        precloseRemarks: remarks.trim()
      });
      if (res.success) {
        toast({ title: "Success", description: `Successfully preclosed ${qty} items.` });
        setPrecloseDialogOpen(false);
        setPrecloseDialogProduct(null);
        setPrecloseRemarks("");
        setPrecloseAction("close");
        setOpenPrecloseId(null);

        // Clear local details for this row if any
        setDispatchDetails(prev => {
          const next = { ...prev };
          Object.keys(next).forEach(key => {
            if (key.endsWith(`-${id}`)) delete next[key];
          });
          return next;
        });

        await refetchPending();
        queryClient.invalidateQueries({ queryKey: ["dispatch-history"] });
        queryClient.invalidateQueries({ queryKey: ["approval-pending"] });
        queryClient.invalidateQueries({ queryKey: ["approval-history"] });
        queryClient.invalidateQueries({ queryKey: ["approval-order-detail"] });
      } else {
        toast({ title: "Error", description: extractErrorMessage(res, "Failed to preclose"), variant: "destructive" });
      }
    } catch (err: any) {
      toast({ title: "Error", description: extractErrorMessage(err, "An unexpected error occurred"), variant: "destructive" });
    } finally {
      setIsProcessing(false);
    }
  };

  const allChecked = dispatchData.materialReady && dispatchData.packagingComplete && dispatchData.labelsAttached


  /* Extract unique customer names (No longer used for filter as requested) */
  // const customerNames = Array.from(new Set(pendingOrders.map(order => order.customer_name || order.customerName || "Unknown")))

  const filteredPendingOrders = pendingOrders.filter((order: any) => {
    // API already handles search and date range
    if (!filterValues.status) return true;

    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const targetDateStr = order.deliveryDate || order.timestamp
    if (!targetDateStr) return true;

    const targetDate = new Date(targetDateStr)
    targetDate.setHours(0, 0, 0, 0)

    if (filterValues.status === "expire") {
      return targetDate < today
    } else if (filterValues.status === "on-time") {
      return targetDate >= today
    }
    return true
  })

  const displayRows = useMemo(() => {
    const grouped: { [key: string]: any } = {}

    filteredPendingOrders.forEach((order: any, index: number) => {
      const orderId = order.order_no || order.orderNo || "DO/26-27/0001"
      // Group by Base DO (e.g. DO/26-27/0001 from DO/26-27/0001A)
      const baseDoMatch = orderId.match(/^(DO[-\/](?:\d{2}-\d{2}\/)?\d+)/i)
      const baseDo = baseDoMatch ? baseDoMatch[1].toUpperCase() : orderId

      const internalOrder = order.data?.orderData || order
      const customerName = getCustomerName(internalOrder) || getCustomerName(order) || "—"
      const groupKey = baseDo // Group by DO instead of Customer Name

      if (!grouped[groupKey]) {
        grouped[groupKey] = {
          ...order,
          customerName,
          customer_name: customerName,
          partyName: customerName,
          party_name: customerName,
          transportType: order.type_of_transporting || order.transportType || "—",
          _displayDo: baseDo,
          _rowKey: groupKey,
          _allProducts: [],
          _productCount: 0,
          _ordersMap: {} // Map to store details for each base DO
        }
      }

      if (!grouped[groupKey]._ordersMap[baseDo]) {
        grouped[groupKey]._ordersMap[baseDo] = {
          ...order,
          baseDo,
          customerName,
          customer_name: customerName,
          partyName: customerName,
          party_name: customerName,
          _products: [],
          // Robust Mapping for Header
          deliveryPurpose: internalOrder.order_type_delivery_purpose || internalOrder.orderPurpose || "—",
          startDate: internalOrder.start_date || internalOrder.startDate || "—",
          endDate: internalOrder.end_date || internalOrder.endDate || "—",
          deliveryDate: internalOrder.delivery_date || internalOrder.deliveryDate || internalOrder.timestamp || "—",
          orderType: internalOrder.order_type || internalOrder.orderType || "—",
          customerType: internalOrder.customer_type || internalOrder.customerType || "—",
          partySoDate: formatDate(internalOrder.party_so_date || internalOrder.soDate),
          totalWithGst: internalOrder.total_amount_with_gst || internalOrder.totalWithGst || "—",
          contactPerson: internalOrder.customer_contact_person_name || internalOrder.contactPerson || "—",
          whatsapp: internalOrder.customer_contact_person_whatsapp_no || internalOrder.whatsappNo || "—",
          address: internalOrder.customer_address || internalOrder.customerAddress || "—",
          paymentTerms: internalOrder.payment_terms || internalOrder.paymentTerms || "—",
          advanceTaken: internalOrder.advance_payment_to_be_taken || internalOrder.advancePaymentTaken || false,
          advanceAmount: internalOrder.advance_amount || internalOrder.advanceAmount || "—",
          isBroker: internalOrder.is_order_through_broker || internalOrder.isBrokerOrder || false,
          isOrderThrough: internalOrder.is_order_through || internalOrder.isOrderThrough || "Broker",
          brokerName: internalOrder.broker_name || internalOrder.brokerName || "",
          salespersonName: internalOrder.salesperson_name || internalOrder.salespersonName || "",
          depoName: internalOrder.depo_name || internalOrder.depoName || "",
          orderPunchRemarks: internalOrder.order_punch_remarks || internalOrder.orderPunchRemarks || "—",
          custContactName: internalOrder.customer_contact_person_name || internalOrder.contactPerson || "—",
          weDealInSku: internalOrder.we_are_dealing_in_ordered_sku || false,
          creditStatus: internalOrder.party_credit_status || internalOrder.creditStatus || "—",
          dispatchConfirmed: internalOrder.dispatch_date_confirmed || false,
          overallStatus: internalOrder.overall_status_of_order || internalOrder.overallStatus || "—",
          custConfirmation: internalOrder.order_confirmation_with_customer || false,
          revertDispatchRemarks: internalOrder.revert_dispatch_remarks || "—",
          uploadSo: internalOrder.upload_copy || internalOrder.upload_so || internalOrder.uploadSo || null,
        }
      }

      // Add product to the group
      const productWithMeta = {
        ...order,
        _rowKey: `${baseDo}-${order.id}-${index}`,
        id: order.id,
        customerName,
        customer_name: customerName,
        partyName: customerName,
        party_name: customerName,
        orderNo: order.order_no,
        productName: order.product_name || order._product?.productName || order._product?.oilType,
        oilType: order.oil_type || order._product?.oilType,
        orderQty: order.order_quantity || order._product?.orderQty,
        rate: order.final_rate || order.rate_of_material || order.rate || order._product?.rate,
        approvalQty: order.approval_qty || order.order_quantity,
        remainingDispatchQty: order.remaining_dispatch_qty !== null ? order.remaining_dispatch_qty : (order.approval_qty || order.order_quantity),
        nos_per_main_uom: order.nos_per_main_uom || order.nosPerMainUom || order.sku?.nos_per_main_uom || order.sku?.nosPerMainUom,
        gst_rate_percent: order.gst_rate_percent !== undefined ? order.gst_rate_percent : order.gstRatePercent,
        depot_gst_state_code: order.depot_gst_state_code || order.depotGstStateCode,
        customer_gst_state_code: order.customer_gst_state_code || order.customerGstStateCode,
      }

      grouped[groupKey]._ordersMap[baseDo]._products.push(productWithMeta)
      grouped[groupKey]._allProducts.push(productWithMeta)
    })

    return Object.values(grouped).map((group: any) => {
      const firstOrderDetails = Object.values(group._ordersMap)[0] as any || {};
      const allProds = group._allProducts || [];

      // Calculate totals
      let totalQtyBox = 0;
      let totalQtyKgs = 0;
      let totalOrderAmount = 0;

      allProds.forEach((p: any) => {
        const qty = parseFloat(p.orderQty) || 0;
        const rate = parseFloat(p.rate) || 0;
        const nos = getNosPerMainUom(p);
        totalOrderAmount += qty * nos * rate;

        const uom = String(p.uom || "").toUpperCase();
        if (["BOX", "TIN", "CARTON", "PCS", "JAR", "BOTTLE"].some(u => uom.includes(u))) {
          totalQtyBox += qty;
        } else if (uom.includes("KG")) {
          totalQtyKgs += qty;
        }

        // Also add alt qty if exists
        const altQty = parseFloat(p.altQty || p.alt_qty) || 0;
        const altUom = String(p.altUom || p.alt_uom || "").toUpperCase();
        if (["BOX", "TIN", "CARTON", "PCS"].some(u => altUom.includes(u))) totalQtyBox += altQty;
        else if (altUom.includes("KG")) totalQtyKgs += altQty;
      });

      return {
        ...group,
        ...firstOrderDetails, // Flatten all detail fields into the group object
        orderNo: group._displayDo,
        processId: group.processid || group._allProducts[0]?.processid || "—",
        transportType: Array.from(new Set(Object.values(group._ordersMap).map((o: any) => o.transportType))).filter(t => t && t !== "—").join(", ") || "—",
        orderPunchRemarks: Array.from(new Set(Object.values(group._ordersMap).map((o: any) => o.orderPunchRemarks))).filter(Boolean).join("; ") || "—",
        remarks: Array.from(new Set(Object.values(group._ordersMap).map((o: any) => o.orderPunchRemarks))).filter(Boolean).join("; ") || "—",
        uploadSo: Object.values(group._ordersMap).map((o: any) => o.uploadSo).find(Boolean) || null,
        _productCount: group._allProducts.length,
        totalQtyBox: totalQtyBox > 0 ? fmtNum(totalQtyBox, 0) : "—",
        totalQtyKgs: totalQtyKgs > 0 ? fmtNum(totalQtyKgs, wd) : "—",
        totalOrderAmount: totalOrderAmount > 0 ? fmtAmount(totalOrderAmount, 2) : "—",
        deliveryFrom: firstOrderDetails.depoName || "—",
        punchBy: firstOrderDetails.order_punch_user || "—",
        actualDatetime: firstOrderDetails.actual_3 ? fmtDateTime(firstOrderDetails.actual_3) : (firstOrderDetails.timestamp ? fmtDateTime(firstOrderDetails.timestamp) : "—")
      };
    }).filter(group => {
      if (group._productCount <= 0) return false;
      if (!selectedDepoTab) return true;
      return (group.depoName || "").trim().toUpperCase() === selectedDepoTab.trim().toUpperCase();
    })
  }, [filteredPendingOrders, selectedDepoTab, wd])

  // ── Shared stage-list table state (column search / date range / sort / totals over loaded rows) ──
  const uniqueRowCustomers = useMemo(() => Array.from(new Set(displayRows.map((r: any) => dashToEmpty(r.customerName)).filter(Boolean))).sort() as string[], [displayRows])
  const uniqueBrokers = useMemo(() => Array.from(new Set(displayRows.map((r: any) => dashToEmpty(r.brokerName)).filter(Boolean))).sort() as string[], [displayRows])
  const uniquePunchBy = useMemo(() => Array.from(new Set(displayRows.map((r: any) => dashToEmpty(r.punchBy)).filter(Boolean))).sort() as string[], [displayRows])

  const baseFilter = useCallback((row: any) => {
    if (customerFilter !== "ALL" && dashToEmpty(row.customerName) !== customerFilter) return false
    if (brokerFilter !== "ALL" && dashToEmpty(row.brokerName) !== brokerFilter) return false
    if (punchByFilter !== "ALL" && dashToEmpty(row.punchBy) !== punchByFilter) return false
    const q = quickSearch.trim().toLowerCase()
    if (q) {
      const hay = [row.orderNo, row.processId, row.customerName, row.brokerName, row.deliveryFrom, row.remarks, row.punchBy].map(dashToEmpty).filter(Boolean).join(" ").toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  }, [customerFilter, brokerFilter, punchByFilter, quickSearch])

  const table = useStageTable<any>({ rows: displayRows, columns: DISPATCH_TABLE_COLUMNS, baseFilter, persistKey: "dispatch-material" })
  const sortedDisplayRows = table.rows
  const activeFiltersCount =
    (customerFilter !== "ALL" ? 1 : 0) + (brokerFilter !== "ALL" ? 1 : 0) + (punchByFilter !== "ALL" ? 1 : 0) +
    (quickSearch.trim() ? 1 : 0) + table.activeColumnFilterCount
  const clearAllFilters = () => {
    patchListView({ customerFilter: "ALL", brokerFilter: "ALL", punchByFilter: "ALL", quickSearch: "" })
    table.clearColumnFilters()
  }
  const totalsColumns = orderedVisibleCols.map(c => DISPATCH_TABLE_COLUMNS.find(t => t.id === c.id)!)
  const totalsAlign = Object.fromEntries(totalsColumns.map(c => [c.id, DISPATCH_RIGHT_ALIGN.has(c.id) ? "right" as const : "left" as const]))

  const customerNames = Array.from(new Set((pendingOrders as any[]).map(order =>
    (order.transfer === 'yes' && order.bill_company_name)
      ? order.bill_company_name
      : (order.customer_name || order.customerName || "Unknown Customer")
  ))) as string[]

  const buildDispatchDisplayRow = (row: any) => ({
    orderNo: row.orderNo || row._displayDo || "—",
    processId: row.processId || "—",
    customerName: row.customerName || row.customer_name || "—",
    productName: row._allProducts?.[0]?.productName || "—",
    productCount: row._productCount || row._allProducts?.length || 0,
    transportType: row.transportType || "—",
    orderPunchRemarks: row.orderPunchRemarks || "—",
    revertDispatchRemarks: row.revertDispatchRemarks || "—",
    partySoDate: row.partySoDate || "—",
    depoName: row.depoName || "—",
    deliveryPurpose: row.deliveryPurpose || "—",
    deliveryDate: row.deliveryDate || "—",
    orderType: row.orderType || "—",
    customerType: row.customerType || "—",
    rate: row._allProducts?.[0]?.rate || "—",
    approvalQty: row._allProducts?.reduce((sum: number, p: any) => sum + (Number(p.approvalQty) || 0), 0) || 0,
    remainingQty: row._allProducts?.reduce((sum: number, p: any) => {
      const qty = p.remainingDispatchQty !== undefined ? p.remainingDispatchQty : p.approvalQty
      return sum + (Number(qty) || 0)
    }, 0) || 0,
  })

  return (
    <WorkflowStageShell
      persistKey="dispatch-material"
      partyNames={customerNames}
      title="Stage 4: Dispatch Planning"
      description="Prepare and Dispatch Plannings for delivery."
      pendingCount={displayRows.length}
      historyData={[]}
      onFilterChange={setFilterValues}
      showStatusFilter={true}
      stageLevel={3}
      onTabChange={setActiveTab}
      showDateFilters={true}
      showSaudaFilter={true}
      dateLabel="DO Date"
      historyContent={
        <StageHistoryTab
          queryKeyPrefix="dispatch-history"
          getHistoryApi={dispatchPlanningApi.getHistory}
          filterValues={filterValues}
          activeTab={activeTab}
          stageName="Dispatch Planning"
          stageLevel={3}
          remarksColName="Dispatch Remarks"
          orderListKey="dispatches"
          extraApiParams={{
            manual_sauda_no: filterValues.manualSaudaNo || undefined,
            depo_names: user?.depo_access ? (user.depo_access['Dispatch Planning'] || []) : undefined,
          }}
          getDate={(order: any) => order.actual_3 || order.timestamp || null}
        />
      }
    >
      {activeDepots.length > 0 && (
        <div className="mt-4 mb-2">
          <Tabs value={selectedDepoTab} onValueChange={setSelectedDepoTab} className="w-full overflow-hidden">
            <TabsList className="w-full bg-slate-100/50 p-1 h-auto flex overflow-x-auto justify-start gap-1 border border-slate-200/60 rounded-xl shadow-sm">
              {activeDepots.map((depo) => (
                <TabsTrigger
                  key={depo.depot_id}
                  value={depo.depot_name}
                  className="shrink-0 px-4 sm:px-6 py-2.5 text-[10px] font-black uppercase tracking-widest data-[state=active]:bg-white data-[state=active]:text-blue-600 data-[state=active]:shadow-sm rounded-lg transition-all"
                >
                  {depo.depot_name}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
      )}

      <Card className="border border-slate-200/80 shadow-xs overflow-clip py-0 gap-0 stage-card">
        <StageListHeader
          title="Dispatch Planning List"
          shown={sortedDisplayRows.length}
          total={displayRows.length}
          description="Orders approved and waiting to be planned for dispatch"
          searchValue={quickSearch}
          onSearchChange={setQuickSearch}
          searchPlaceholder="Search DO, Customer, Broker..."
        >
          <StageToolbar
            shown={sortedDisplayRows.length}
            total={displayRows.length}
            activeCount={activeFiltersCount}
            onReset={clearAllFilters}
            filters={
              <>
                <StageFilterSelect value={customerFilter} onChange={setCustomerFilter} allLabel="All Customers" options={uniqueRowCustomers} />
                <StageFilterSelect value={brokerFilter} onChange={setBrokerFilter} allLabel="All Brokers" options={uniqueBrokers} />
                <StageFilterSelect value={punchByFilter} onChange={setPunchByFilter} allLabel="All Punch By" options={uniquePunchBy} />
                <StageDivider />
                <StageColumnsMenu
                  columns={PAGE_COLUMNS}
                  visibleColumns={visibleColumns}
                  setVisibleColumns={setVisibleColumns}
                  show={isAdmin || isFeatureEnabled('can_toggle_columns')}
                />
              </>
            }
          />
          <StageActiveChips
            chips={[
              ...(customerFilter !== "ALL" ? [{ label: `Customer: ${customerFilter}`, onClear: () => setCustomerFilter("ALL") }] : []),
              ...(brokerFilter !== "ALL" ? [{ label: `Broker: ${brokerFilter}`, onClear: () => setBrokerFilter("ALL") }] : []),
              ...(punchByFilter !== "ALL" ? [{ label: `Punch By: ${punchByFilter}`, onClear: () => setPunchByFilter("ALL") }] : []),
              ...(quickSearch.trim() ? [{ label: `Search: ${quickSearch.trim()}`, onClear: () => setQuickSearch("") }] : []),
            ]}
          />
        </StageListHeader>
        <CardContent className="p-0">
          <div className="hidden overflow-x-auto md:block">
            <Table>
              <TableHeader className="bg-slate-50 border-b">
                <TableRow>
                  <ColumnDragProvider columnIds={orderedVisibleCols.map(c => c.id)} onReorder={handleColumnReorder} disabled={!isAdmin && !isFeatureEnabled('can_reorder_columns')}>
                    {orderedVisibleCols.map((col) => (
                      <StageHeadCell key={col.id} col={DISPATCH_TABLE_COLUMNS.find(c => c.id === col.id)!} table={table} align={DISPATCH_RIGHT_ALIGN.has(col.id) ? "right" : "left"} />
                    ))}
                  </ColumnDragProvider>
                </TableRow>
              </TableHeader>
              <TableBody>
                <StageTotalsRow
                  columns={totalsColumns}
                  totals={table.totals}
                  count={sortedDisplayRows.length}
                  format={(n, id) => (isAmountCol(id) ? fmtAmount(n, DISPATCH_NUM_DECIMALS[id] ?? 2) : fmtNum(n, id === "totalQtyKgs" ? wd : (DISPATCH_NUM_DECIMALS[id] ?? 4)))}
                  unit=""
                  tones={DISPATCH_TOTAL_TONES}
                  align={totalsAlign}
                />
                {isPendingLoading && pendingOrders.length === 0 ? (
                  [...Array(5)].map((_, i) => (
                    <TableRow key={i} className="opacity-40 border-b border-slate-50">
                      {orderedVisibleCols.map(col => (
                        <TableCell key={col.id} className="px-4 py-4">
                          <div className={cn(
                            "h-3 bg-slate-200 animate-pulse rounded-full",
                            col.id === 'customerName' ? "w-32" : col.id === 'orderNo' ? "w-24" : "w-16"
                          )} />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : displayRows.length > 0 && sortedDisplayRows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={orderedVisibleCols.length || 1} className="text-center py-12 text-muted-foreground">
                      <p className="font-medium text-slate-500">No matching records found</p>
                      <button onClick={clearAllFilters} className="text-xs text-blue-600 hover:underline mt-1 font-semibold">Clear Filters</button>
                    </TableCell>
                  </TableRow>
                ) : displayRows.length > 0 ? (
                  sortedDisplayRows.map((row: any) => {
                    const isSelected = selectedItems.some(i => i._rowKey === row._rowKey);

                    return (
                      <TableRow
                        key={row._rowKey}
                        className="cursor-pointer hover:bg-slate-50 transition-colors"
                        onClick={() => {
                          setSelectedItems([row]);
                          setDialogSelectedProducts(row._allProducts.map((p: any) => p._rowKey));
                          setExpandedOrders(Object.keys(row._ordersMap));
                          setIsDialogOpen(true);
                        }}
                      >
                        {orderedVisibleCols.map((col) => (
                          <TableCell key={col.id} className={cn(
                            "whitespace-nowrap text-xs px-4",
                            DISPATCH_RIGHT_ALIGN.has(col.id) ? "text-right font-mono tabular-nums" : "text-left",
                            col.id === 'orderNo' ? "text-blue-700 font-bold" : "text-slate-600"
                          )}>
                            {col.id === "status" ? (
                              <div className="flex items-center gap-2">
                                <Badge className="bg-orange-100 text-orange-700">Pending</Badge>
                                {row._productCount > 1 && (
                                  <span className="text-[10px] text-slate-500 font-medium">({row._productCount} Items)</span>
                                )}
                              </div>
                            ) : col.id === "productName" ? (
                              <div className="flex items-center gap-2">
                                <span className="font-medium text-slate-700">{row._allProducts[0]?.productName}</span>
                                {row._productCount > 1 && (
                                  <span className="text-[10px] text-slate-500">+ {row._productCount - 1} more types</span>
                                )}
                              </div>
                            ) : (
                              row[col.id as keyof typeof row] || "—"
                            )}
                          </TableCell>
                        ))}
                      </TableRow>
                    )
                  })
                ) : (
                  <TableRow>
                    <TableCell colSpan={orderedVisibleCols.length || 1} className="text-center py-8 text-muted-foreground">
                      No orders pending for dispatch
                    </TableCell>
                  </TableRow>
                )}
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
            ) : displayRows.length > 0 && sortedDisplayRows.length === 0 ? (
              <div className="py-10 text-center text-muted-foreground">
                <p className="font-medium text-slate-500">No matching records found</p>
                <button onClick={clearAllFilters} className="text-xs text-blue-600 hover:underline mt-1 font-semibold">Clear Filters</button>
              </div>
            ) : displayRows.length > 0 ? (
              sortedDisplayRows.map((row: any) => {
                const display = buildDispatchDisplayRow(row)
                const isSelected = selectedItems.some(i => i._rowKey === row._rowKey)
                return (
                  <div
                    key={row._rowKey}
                    className={cn("rounded-lg border bg-white p-4 shadow-sm", isSelected && "border-blue-200 bg-blue-50")}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-mono text-sm font-black text-blue-700 break-all">{display.orderNo}</p>
                        <p className="mt-1 text-xs font-semibold text-slate-500">{display.partySoDate}</p>
                      </div>
                      <Checkbox checked={isSelected} onCheckedChange={() => toggleSelectItem(row)} />
                    </div>

                    <div className="mt-3">
                      <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Customer Name</p>
                      <p className="text-sm font-bold text-slate-900 break-words">{display.customerName}</p>
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                      {/* <div className="rounded-md bg-slate-50 p-2">
                      <p className="text-[10px] font-black uppercase text-slate-400">Manual Sauda No.</p>
                      <p className="mt-1 font-bold break-words">{display.processId}</p>
                    </div> */}
                      <div className="rounded-md bg-slate-50 p-2">
                        <p className="text-[10px] font-black uppercase text-slate-400">Products</p>
                        <p className="mt-1 font-bold">{display.productCount} items</p>
                      </div>
                      <div className="rounded-md bg-slate-50 p-2">
                        <p className="text-[10px] font-black uppercase text-slate-400">Product</p>
                        <p className="mt-1 font-semibold break-words">{display.productName}</p>
                      </div>
                      <div className="rounded-md bg-slate-50 p-2">
                        <p className="text-[10px] font-black uppercase text-slate-400">Transport</p>
                        <p className="mt-1 font-semibold break-words">{display.transportType}</p>
                      </div>
                      <div className="rounded-md bg-slate-50 p-2">
                        <p className="text-[10px] font-black uppercase text-slate-400">Approval Qty</p>
                        <p className="mt-1 font-mono font-bold">{fmtNum(display.approvalQty, 4)}</p>
                      </div>
                      <div className="rounded-md bg-slate-50 p-2">
                        <p className="text-[10px] font-black uppercase text-slate-400">Remaining</p>
                        <p className="mt-1 font-mono font-bold">{fmtNum(display.remainingQty, 4)}</p>
                      </div>
                    </div>

                    {display.orderPunchRemarks !== "—" && (
                      <div className="mt-3 rounded-md bg-amber-50 p-3 text-xs">
                        <span className="font-black text-amber-800">Order Remarks:</span> {display.orderPunchRemarks}
                      </div>
                    )}
                    {display.revertDispatchRemarks !== "—" && (
                      <div className="mt-3 rounded-md bg-red-50 p-3 text-xs">
                        <span className="font-black text-red-800">Revert Remarks:</span> {display.revertDispatchRemarks}
                      </div>
                    )}
                    <Badge className="mt-3 bg-orange-100 text-orange-700 hover:bg-orange-100">Pending</Badge>
                  </div>
                )
              })
            ) : (
              <div className="py-10 text-center text-muted-foreground">
                No orders pending for dispatch
              </div>
            )}
          </div>

          <StagePagination
            page={pendingPage}
            totalPages={pendingData?.pagination?.totalPages || 1}
            total={pendingData?.pagination?.total || 0}
            noun="Orders"
            onPrev={() => setPendingPage(p => Math.max(1, p - 1))}
            onNext={() => setPendingPage(p => p + 1)}
            prevDisabled={pendingPage === 1 || isPendingLoading}
            nextDisabled={isPendingLoading || pendingPage >= (pendingData?.pagination?.totalPages || 1)}
          />
        </CardContent>
      </Card>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="w-[calc(100vw-0.75rem)] max-w-[calc(100vw-0.75rem)] sm:max-w-4xl lg:max-w-6xl max-h-[95vh] overflow-x-hidden overflow-y-auto p-3 sm:p-6 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] [overflow-wrap:anywhere]">
          <DialogHeader className="border-b pb-4 min-w-0 pr-8">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <DialogTitle className="text-lg sm:text-xl font-bold text-slate-900 leading-tight break-words flex flex-wrap items-start gap-3">
                Dispatch Planning
              </DialogTitle>
              <Button
                variant="outline"
                onClick={() => setIsSlipDialogOpen(true)}
                disabled={dialogSelectedProducts.length === 0}
                className="border-blue-600 text-blue-600 hover:bg-blue-50 font-black h-9 shrink-0"
              >
                <FileText className="h-4 w-4 mr-2" />
                Slip
              </Button>
            </div>
            <DialogDescription className="text-slate-500 mt-1.5">
              Review order details and set dispatch quantities for products.
            </DialogDescription>
          </DialogHeader>
          <StageTimestampBar label="Dispatch Material" />

          <div className="space-y-6 sm:space-y-8 mt-4 min-w-0">
            <div className="space-y-6 sm:space-y-12 mt-4 sm:mt-6 min-w-0">
              {selectedItems.map((group: any, groupIdx: number) => {
                const custName = group.customerName || group.customer_name || "Unknown";
                const allProducts = group._allProducts || [];

                return (
                  <div key={group._rowKey} className="space-y-4 sm:space-y-6 min-w-0">
                    <h2 className="text-base sm:text-xl font-black text-blue-900 border-b-4 border-blue-100 pb-2 mt-4 uppercase tracking-tight flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <span className="break-words">{custName}</span>
                      <Badge className="w-fit bg-blue-600 text-white px-3 py-1 font-black sm:ml-3">
                        {(group._allProducts || []).filter((p: any) => dialogSelectedProducts.includes(p._rowKey)).length} SELECTED
                      </Badge>
                    </h2>

                    {/* Order Details Sections */}
                    {Object.entries(group._ordersMap || {}).map(([baseDo, orderDetails]: [string, any], orderIdx) => {
                      const isExpanded = expandedOrders.includes(baseDo);
                      const toggleExpand = () => {
                        setExpandedOrders(prev => isExpanded ? prev.filter(id => id !== baseDo) : [...prev, baseDo]);
                      };

                      return (
                        <div key={baseDo} className="space-y-4 border-2 border-slate-100 rounded-xl sm:rounded-3xl overflow-hidden bg-white shadow-sm hover:shadow-md transition-shadow min-w-0">
                          <div className="bg-blue-600 px-3 sm:px-5 py-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between cursor-pointer" onClick={toggleExpand}>
                            <div className="min-w-0 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                              <Badge className="max-w-full bg-white text-blue-800 hover:bg-white px-3 sm:px-4 py-1.5 text-xs sm:text-base font-black tracking-tight rounded-full shadow-sm whitespace-normal break-all">
                                ORDER: {baseDo}
                              </Badge>
                              <div className="flex flex-col">
                                <span className="text-[10px] text-blue-100 font-black uppercase tracking-widest leading-none mb-1">Section {orderIdx + 1}</span>
                                <span className="text-xs text-blue-100 font-bold leading-none">{(orderDetails._products || []).filter((p: any) => dialogSelectedProducts.includes(p._rowKey)).length} Items Selected</span>
                              </div>
                            </div>
                            <div className="flex w-full items-center justify-between gap-3 sm:w-auto sm:justify-start">
                              <div className="text-[10px] sm:text-[11px] text-blue-50 font-bold uppercase tracking-widest sm:mr-2">Click to {isExpanded ? 'Hide' : 'Show'} Details</div>
                              <Button variant="ghost" size="icon" className="h-8 w-8 text-white hover:bg-white/20 rounded-full">
                                {isExpanded ? <ChevronUp className="h-5 w-5" /> : <ChevronDown className="h-5 w-5" />}
                              </Button>
                            </div>
                          </div>

                          {isExpanded && (
                            <div className="px-3 sm:px-5 pb-5 animate-in slide-in-from-top-2 duration-200">
                              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-inner">
                                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 sm:gap-6">
                                  <div>
                                    <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Depo Name</p>
                                    <p className="text-sm font-bold text-slate-900 leading-tight">{orderDetails.depoName || "—"}</p>
                                  </div>
                                  <div>
                                    <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Delivery Purpose</p>
                                    <p className="text-sm font-bold text-slate-900 leading-tight">{orderDetails.deliveryPurpose}</p>
                                  </div>
                                  <div>
                                    <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Order Type</p>
                                    <p className="text-sm font-bold text-slate-900 leading-tight">{orderDetails.orderType}</p>
                                  </div>
                                  <div>
                                    <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">DO Date</p>
                                    <p className="text-sm font-bold text-slate-900 leading-tight">{orderDetails.partySoDate || "—"}</p>
                                  </div>
                                  <div>
                                    <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Dates</p>
                                    <p className="text-xs font-bold text-slate-900">S: {formatDate(orderDetails.startDate)} | E: {formatDate(orderDetails.endDate)}</p>
                                  </div>
                                  <div>
                                    <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Delivery Date</p>
                                    <p className="text-sm font-bold text-slate-900 leading-tight">{formatDate(orderDetails.deliveryDate)}</p>
                                  </div>
                                  <div>
                                    <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Transport</p>
                                    <p className="text-sm font-bold text-slate-900 leading-tight">{orderDetails.transportType || orderDetails.type_of_transporting || "—"}</p>
                                  </div>
                                  <div>
                                    <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Contact Person</p>
                                    <p className="text-sm font-bold text-slate-900 break-words">{orderDetails.custContactName || "—"}</p>
                                  </div>
                                  <div>
                                    <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">WhatsApp No.</p>
                                    <p className="text-sm font-bold text-slate-900 leading-tight">{orderDetails.whatsapp || "—"}</p>
                                  </div>
                                  <div className="sm:col-span-2">
                                    <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Address</p>
                                    <p className="text-sm font-bold text-slate-900 break-words" title={orderDetails.address}>{orderDetails.address}</p>
                                  </div>
                                  <div>
                                    <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Payment Terms</p>
                                    <p className="text-sm font-bold text-slate-900 leading-tight">{orderDetails.paymentTerms}</p>
                                  </div>
                                  <div>
                                    <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Advance Amount</p>
                                    <p className="text-base font-black text-blue-700 leading-tight">
                                      ₹{fmtAmount(orderDetails.advanceAmount || 0)} {orderDetails.advanceTaken ? "(REQ)" : "(NO)"}
                                    </p>
                                  </div>
                                  <div>
                                    <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Broker</p>
                                    <p className="text-sm font-bold text-slate-900 leading-tight">{orderDetails.isBroker ? orderDetails.brokerName : "No"}</p>
                                  </div>
                                  <div>
                                    <p className="text-[10px] text-slate-400 font-black uppercase tracking-wider mb-1">Credit Status</p>
                                    <Badge className={cn("text-[10px] font-bold px-2 py-0.5", orderDetails.creditStatus === 'Good' ? 'bg-green-100 text-green-700 hover:bg-green-100' : 'bg-red-100 text-red-700 hover:bg-red-100')}>
                                      {orderDetails.creditStatus}
                                    </Badge>
                                  </div>
                                  <div className="sm:col-span-2 bg-amber-50 p-4 rounded-xl border border-amber-100 flex items-start gap-4">
                                    <div className="bg-amber-100 p-2 rounded-lg">
                                      <Settings2 className="h-5 w-5 text-amber-600" />
                                    </div>
                                    <div>
                                      <p className="text-[11px] text-amber-800 font-black uppercase tracking-widest mb-1 leading-none">Order Punch Remarks</p>
                                      <p className="text-sm font-medium text-slate-700 italic leading-snug break-words">"{group.orderPunchRemarks || "No special instructions provided."}"</p>
                                    </div>
                                  </div>
                                  <div className={cn(
                                    "sm:col-span-2 p-4 rounded-xl border flex items-start gap-4 transition-all duration-300",
                                    group.uploadSo
                                      ? "bg-blue-50 border-blue-100 hover:bg-blue-100 cursor-pointer group"
                                      : "bg-slate-50 border-slate-100 opacity-60"
                                  )}
                                    onClick={() => {
                                      if (group.uploadSo) {
                                        window.open(group.uploadSo, '_blank');
                                      }
                                    }}>
                                    <div className={cn(
                                      "p-2 rounded-lg",
                                      group.uploadSo ? "bg-blue-100 text-blue-600" : "bg-slate-100 text-slate-400"
                                    )}>
                                      <FileText className="h-5 w-5" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      <p className={cn(
                                        "text-[11px] font-black uppercase tracking-widest mb-1 leading-none",
                                        group.uploadSo ? "text-blue-800" : "text-slate-500"
                                      )}>PO Copy (SO Upload)</p>
                                      {group.uploadSo ? (
                                        <div className="flex items-center gap-1">
                                          <p className="text-sm font-bold text-blue-700 truncate">View Attachment</p>
                                          <ExternalLink className="h-3 w-3 text-blue-500 opacity-0 group-hover:opacity-100 transition-opacity" />
                                        </div>
                                      ) : (
                                        <p className="text-sm font-medium text-slate-400 italic">No attachment</p>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    <div className="space-y-4">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b pb-2">
                        <h3 className="text-base sm:text-lg font-bold text-slate-800 flex items-center gap-2 break-words">
                          Consolidated Product List - {custName}
                        </h3>
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border-blue-200 flex items-center gap-1.5 rounded-xl shadow-xs"
                            >
                              <Info className="h-3.5 w-3.5 text-blue-600" />
                              <span>How are things calculated?</span>
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-88 p-4 shadow-2xl border border-blue-200 bg-white rounded-2xl text-xs space-y-3 z-50 text-left" align="end">
                            <div className="border-b pb-2 flex items-center justify-between">
                              <span className="font-bold text-slate-900 text-sm">Calculation Guide</span>
                              <Badge className="bg-blue-100 text-blue-700 hover:bg-blue-100 text-[10px]">Formulas & Rules</Badge>
                            </div>

                            <div className="space-y-2 text-slate-600 text-[11px] leading-relaxed">
                              <div>
                                <span className="font-bold text-slate-800">1. Total Pieces (Packing Multiplier):</span>
                                <p className="font-mono text-[10px] bg-slate-50 p-1.5 rounded border border-slate-200 text-slate-700 mt-0.5">
                                  Total Pieces = Plan Qty × Nos per Primary UOM
                                </p>
                                <span className="text-[10px] text-slate-500 italic">E.g., 250 Boxes × 12 = 3,000 pcs</span>
                              </div>

                              <div>
                                <span className="font-bold text-slate-800">2. Taxable Amount (Base Price):</span>
                                <p className="text-[10px] text-slate-500 mb-0.5">Entered Rate is Gross (inclusive of GST):</p>
                                <p className="font-mono text-[10px] bg-amber-50 p-1.5 rounded border border-amber-200 text-amber-800">
                                  Taxable = (Plan Qty × Nos × Rate) ÷ (1 + GST Rate / 100)
                                </p>
                                <span className="text-[10px] text-slate-500 italic">E.g., (250 × 12 × 135) ÷ 1.05 = ₹3,85,714.29</span>
                              </div>

                              <div>
                                <span className="font-bold text-slate-800">3. GST Breakdown:</span>
                                <p className="text-[10px] text-slate-500 mb-0.5">Decided by Depot vs Customer State Code:</p>
                                <ul className="list-disc list-inside space-y-0.5 text-[10px] text-slate-600">
                                  <li><strong>Same State:</strong> CGST (half) + SGST (half)</li>
                                  <li><strong>Other State:</strong> IGST (full)</li>
                                </ul>
                              </div>

                              <div>
                                <span className="font-bold text-slate-800">4. Total Order Amount:</span>
                                <p className="font-mono text-[10px] bg-blue-50 p-1.5 rounded border border-blue-200 text-blue-800">
                                  Total = Taxable Value + CGST + SGST + Rounding Off
                                </p>
                                <span className="text-[10px] text-slate-500 italic">E.g., ₹3,85,714.29 + ₹9,642.86 + ₹9,642.86 = ₹4,05,000.00</span>
                              </div>
                            </div>
                          </PopoverContent>
                        </Popover>
                      </div>
                      <div className="border border-slate-200 rounded-2xl shadow-sm bg-white min-w-0">
                        <Table className="hidden md:table relative">
                          <TableHeader className="bg-slate-50 sticky top-0 z-10 shadow-sm">

                            <TableRow className="bg-slate-100/90 border-b-2 border-slate-300 font-bold text-xs text-slate-800 hover:bg-slate-100/90">
                              <TableHead colSpan={3} className="px-4 text-left font-black text-slate-900">
                                Total ({allProducts.filter((p: any) => dialogSelectedProducts.includes(p._rowKey)).length})
                              </TableHead>
                              {getSelectedQtyTotals(allProducts).map((total, i) => (
                                <TableHead key={i} className="px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                                  {fmtNum(total, 4)}
                                </TableHead>
                              ))}
                              <TableHead className="px-4" />
                              <TableHead className="px-4 text-right font-mono tabular-nums font-bold text-amber-700">
                                {fmtAmount(allProducts.filter((p: any) => dialogSelectedProducts.includes(p._rowKey)).reduce((sum: number, p: any) => {
                                  const rowKey = p._rowKey;
                                  const maxLimit = p.remainingDispatchQty !== undefined ? p.remainingDispatchQty : p.approvalQty;
                                  const currentDispatchQty = dispatchDetails[rowKey]?.qty !== undefined ? dispatchDetails[rowKey].qty : maxLimit;
                                  return sum + getProductTaxableAmt(p, currentDispatchQty);
                                }, 0), 2)}
                              </TableHead>
                            </TableRow>
                            <TableRow className="bg-slate-50 hover:bg-slate-50">
                              <TableHead className="w-12 px-4 text-left">
                                <Checkbox
                                  checked={allProducts.length > 0 && allProducts.every((p: any) => dialogSelectedProducts.includes(p._rowKey))}
                                  onCheckedChange={(checked) => {
                                    const keys = allProducts.map((p: any) => p._rowKey);
                                    if (checked) setDialogSelectedProducts(prev => Array.from(new Set([...prev, ...keys])));
                                    else setDialogSelectedProducts(prev => prev.filter(k => !keys.includes(k)));
                                  }}
                                />
                              </TableHead>
                              <TableHead className="px-4 text-left">Item Name</TableHead>
                              <TableHead className="px-4 text-right">Rate (₹)</TableHead>
                              <TableHead className="px-4 text-right">Approved Qty</TableHead>
                              <TableHead className="px-4 text-right">Remaining Qty</TableHead>
                              <TableHead className="min-w-[120px] px-4 text-right">Plan Qty</TableHead>
                              <TableHead className="w-28 px-4 text-center">Transfer</TableHead>
                              <TableHead className="min-w-[150px] px-4 text-right">
                                <div className="inline-flex items-center justify-end gap-1">
                                  <span>Taxable Amount (₹)</span>
                                  <Popover>
                                    <PopoverTrigger asChild>
                                      <button
                                        type="button"
                                        className="inline-flex items-center justify-center h-4 w-4 rounded-full text-slate-400 hover:text-blue-600 hover:bg-blue-100 transition-colors cursor-pointer"
                                        title="Taxable Amount Formula"
                                      >
                                        <Info className="h-3 w-3" />
                                      </button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-72 p-3 shadow-xl border border-blue-200 bg-white text-xs rounded-xl space-y-1.5 z-50 text-left" align="end">
                                      <div className="font-bold text-slate-800 border-b pb-1 text-xs">Taxable Amount Formula</div>
                                      <p className="text-[11px] text-slate-600">Rate entered is <strong>GST-inclusive</strong>:</p>
                                      <p className="font-mono text-[10px] bg-slate-50 p-1.5 rounded border text-slate-700">
                                        (Plan Qty × Nos × Rate) ÷ (1 + GST%)
                                      </p>
                                      <p className="text-[10px] text-slate-500 italic">Click the (i) on any row for its itemized values.</p>
                                    </PopoverContent>
                                  </Popover>
                                </div>
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {allProducts.map((prod: any) => {
                              const rowKey = prod._rowKey;
                              const maxLimit = prod.remainingDispatchQty !== undefined ? prod.remainingDispatchQty : prod.approvalQty;
                              const currentDispatchQty = dispatchDetails[rowKey]?.qty !== undefined ? dispatchDetails[rowKey].qty : maxLimit;
                              const taxableAmt = getProductTaxableAmt(prod, currentDispatchQty);
                              const currentTransfer = dispatchDetails[rowKey]?.transfer || prod.transfer || "no";

                              return (
                                <TableRow key={rowKey} className={cn(dialogSelectedProducts.includes(rowKey) ? "bg-blue-50/30" : "")}>
                                  <TableCell className="px-4 py-3 text-left">
                                    <Checkbox checked={dialogSelectedProducts.includes(rowKey)} onCheckedChange={() => toggleSelectDialogProduct(rowKey)} />
                                  </TableCell>
                                  <TableCell className="px-4 py-3 text-left">
                                    <div className="font-semibold text-sm text-slate-800">{prod.productName || "—"}</div>
                                    <div className="text-xs text-slate-400 mt-0.5">{prod.orderNo || "—"}</div>
                                  </TableCell>
                                  <TableCell className="text-sm font-medium text-slate-600 px-4 py-3 text-right font-mono tabular-nums">{prod.rate ? fmtAmount(prod.rate, 2) : "—"}</TableCell>
                                  <TableCell className="text-sm font-semibold text-blue-600 px-4 py-3 text-right font-mono tabular-nums">{prod.approvalQty ? fmtNum(prod.approvalQty, 4) : "—"}</TableCell>
                                  <TableCell className="text-sm font-medium text-slate-500 px-4 py-3 text-right font-mono tabular-nums">{fmtNum(maxLimit, 4)}</TableCell>
                                  <TableCell className="px-4 py-3">
                                    <Input type="number" className="h-8 text-sm font-semibold text-right font-mono tabular-nums" value={currentDispatchQty} onChange={(e) => {
                                      let val = Number(e.target.value);
                                      const maxVal = Number(maxLimit);
                                      if (val > maxVal) val = maxVal;
                                      setDispatchDetails((prev) => ({ ...prev, [rowKey]: { ...prev[rowKey], qty: val.toString() } }));
                                    }} />
                                  </TableCell>
                                  <TableCell className="px-4 py-3 text-center">
                                    <div className="flex items-center justify-center gap-1.5">
                                      <Select
                                        clearable={false}
                                        value={currentTransfer}
                                        onValueChange={(val) => {
                                          setDispatchDetails((prev) => {
                                            const existing = prev[rowKey] || {};
                                            const transferData = existing.transferData || {
                                              billTo: { company: prod.bill_company_name || "", address: prod.bill_address || "" },
                                              shipTo: { company: prod.ship_company_name || "", address: prod.ship_address || "" },
                                              freightRate: prod.freight_rate?.toString() || "0.00"
                                            };
                                            return { ...prev, [rowKey]: { ...existing, transfer: val, transferData } };
                                          });
                                          if (val === "yes") {
                                            setCurrentTransferRowKey(rowKey);
                                            setIsTransferPopupOpen(true);
                                          }
                                        }}
                                      >
                                        <SelectTrigger className="h-8 w-20 text-xs font-semibold rounded-lg border-slate-200 bg-white">
                                          <SelectValue placeholder="No" />
                                        </SelectTrigger>
                                        <SelectContent>
                                          <SelectItem value="no" className="text-xs">No</SelectItem>
                                          <SelectItem value="yes" className="text-xs">Yes</SelectItem>
                                        </SelectContent>
                                      </Select>
                                      {currentTransfer === "yes" && (
                                        <Button
                                          type="button"
                                          variant="outline"
                                          size="icon"
                                          className="h-8 w-8 rounded-lg text-blue-600 border-blue-200 bg-blue-50 hover:bg-blue-100 shrink-0 cursor-pointer"
                                          title="Edit Transfer Details"
                                          onClick={() => {
                                            setCurrentTransferRowKey(rowKey);
                                            setIsTransferPopupOpen(true);
                                          }}
                                        >
                                          <Settings2 className="h-4 w-4" />
                                        </Button>
                                      )}
                                    </div>
                                  </TableCell>
                                  <TableCell className="text-sm font-bold text-amber-700 px-4 py-3 text-right font-mono tabular-nums bg-amber-50/30">
                                    <span className="inline-flex items-center justify-end">
                                      {fmtAmount(taxableAmt, 2)}
                                      {renderCalculationInfo(prod, currentDispatchQty)}
                                    </span>
                                  </TableCell>
                                </TableRow>
                              );
                            })}
                            <TableRow className="bg-slate-50/50">
                              <TableCell colSpan={8} className="px-4 py-3">
                                {/* The order's ledger charges: one set per order, shown here; added once only if the order has none yet. */}
                                <OrderChargesPanel orderNos={Array.from(new Set(allProducts.map((p: any) => p.orderNo).filter(Boolean))) as string[]} />
                              </TableCell>
                            </TableRow>
                          </TableBody>
                          {(() => {
                            // Ticked lines with the quantity being dispatched now
                            const lines = allProducts.filter((p: any) => dialogSelectedProducts.includes(p._rowKey)).map((p: any) => {
                              const maxLimit = p.remainingDispatchQty !== undefined ? p.remainingDispatchQty : p.approvalQty;
                              const qty = dispatchDetails[p._rowKey]?.qty !== undefined ? dispatchDetails[p._rowKey].qty : maxLimit;
                              const taxable = getProductTaxableAmt(p, qty);
                              const pct = getGstRatePercent(p);
                              return { taxable, pct, name: p.productName };
                            });
                            const itemsTaxable = lines.reduce((n: number, l: any) => n + l.taxable, 0);
                            // Ledger charges come from the order (counted once) and carry no GST of their own.
                            const groupOrderNos = Array.from(new Set(allProducts.map((p: any) => p.orderNo).filter(Boolean))) as string[];
                            const dialogChargesTotal = groupOrderNos.reduce((n: number, no: string) => n + (dialogCharges.infoByNo[no]?.total || 0), 0);
                            const totalTaxable = itemsTaxable + dialogChargesTotal;

                            // Same state / other state: depot vs customer GST state, both from the masters.
                            const first = selectedItems[0] || allProducts[0] || {};
                            const stateKnown = !!first.depot_gst_state_code && !!first.customer_gst_state_code;
                            const isIgstSelected = stateKnown && first.depot_gst_state_code !== first.customer_gst_state_code;

                            // GST only on the item amounts, each at its own master rate.
                            const gstTotal = lines.reduce((n: number, l: any) => n + (l.taxable * (l.pct || 0)) / 100, 0);
                            const missingRate = lines.some((l: any) => l.pct == null);
                            const rates = Array.from(new Set(lines.map((l: any) => l.pct ?? 0)));
                            const uniformRate = rates.length === 1 ? (rates[0] as number) : null;
                            const cgst = isIgstSelected ? 0 : gstTotal / 2;
                            const sgst = isIgstSelected ? 0 : gstTotal / 2;
                            const igst = isIgstSelected ? gstTotal : 0;

                            const grandTotal = totalTaxable + cgst + sgst + igst;
                            const roundedTotal = Math.round(grandTotal);
                            const roundingOff = roundedTotal - grandTotal;
                            const rateTag = (d: number) => (uniformRate == null ? "" : ` @ ${fmtNum(uniformRate / d, 2)}%`);

                            return (
                              <tfoot className="bg-slate-100/80 border-t-2 border-slate-200">
                                <TableRow className="border-b border-slate-200 bg-slate-50/50">
                                  <TableCell colSpan={7} className="py-2 pr-4 text-right">
                                    <div className="flex flex-wrap items-center justify-end gap-2">
                                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${stateKnown ? "bg-primary/10 text-primary" : "bg-amber-100 text-amber-700"}`}>
                                        {stateKnown ? (isIgstSelected ? "Other state · IGST" : "Same state · CGST + SGST") : "State not set in master · CGST + SGST shown"}
                                      </span>
                                      {missingRate && (
                                        <span className="w-full rounded-md border border-red-200 bg-red-50 px-3 py-2 text-left text-xs font-semibold text-red-700">
                                          GST rate not set for {Array.from(new Set(lines.filter((l: any) => l.pct == null).map((l: any) => l.name).filter(Boolean))).join(", ") || "a product"} in the SKU master. Set it there first - the tax summary and the amount cannot be calculated without it.
                                        </span>
                                      )}
                                      <Popover>
                                        <PopoverTrigger asChild>
                                          <button
                                            type="button"
                                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100 transition-colors cursor-pointer"
                                            title="View summary calculation details"
                                          >
                                            <Info className="h-3 w-3 text-blue-600" />
                                            <span>Summary Info</span>
                                          </button>
                                        </PopoverTrigger>
                                        <PopoverContent className="w-80 p-3.5 shadow-2xl border border-blue-200 bg-white rounded-2xl text-xs space-y-2 z-50 text-left" align="end">
                                          <div className="font-bold text-slate-800 border-b pb-1.5 flex items-center justify-between">
                                            <span>Summary Calculation</span>
                                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700">
                                              {stateKnown ? (isIgstSelected ? "Inter-State (IGST)" : "Intra-State (CGST+SGST)") : "Intra-State"}
                                            </span>
                                          </div>
                                          <div className="space-y-1.5 text-slate-600 text-[11px]">
                                            <div className="flex justify-between">
                                              <span>Total Taxable Value:</span>
                                              <span className="font-mono font-bold text-slate-800">₹{fmtAmount(totalTaxable, 2)}</span>
                                            </div>
                                            {!isIgstSelected ? (
                                              <>
                                                <div className="flex justify-between">
                                                  <span>CGST {rateTag(2)}:</span>
                                                  <span className="font-mono font-semibold text-slate-700">₹{fmtAmount(cgst, 2)}</span>
                                                </div>
                                                <div className="flex justify-between">
                                                  <span>SGST {rateTag(2)}:</span>
                                                  <span className="font-mono font-semibold text-slate-700">₹{fmtAmount(sgst, 2)}</span>
                                                </div>
                                              </>
                                            ) : (
                                              <div className="flex justify-between">
                                                <span>IGST {rateTag(1)}:</span>
                                                <span className="font-mono font-semibold text-slate-700">₹{fmtAmount(igst, 2)}</span>
                                              </div>
                                            )}
                                            <div className="flex justify-between">
                                              <span>Rounding Off:</span>
                                              <span className="font-mono font-semibold text-slate-600">{fmtAmount(roundingOff, 2)}</span>
                                            </div>
                                            <div className="flex justify-between items-center bg-blue-50 px-2 py-1.5 rounded-lg border border-blue-200 text-blue-900 font-bold text-xs mt-1">
                                              <span>Total Order Amount:</span>
                                              <span className="font-mono text-sm text-blue-700">₹{fmtAmount(roundedTotal, 2)}</span>
                                            </div>
                                          </div>
                                        </PopoverContent>
                                      </Popover>
                                    </div>
                                  </TableCell>
                                  <TableCell className="px-4 py-2" />
                                </TableRow>
                                <TableRow>
                                  <TableCell colSpan={7} className="py-1.5 pr-4 text-right"><span className="text-xs font-semibold text-slate-500">Total Taxable Value (₹):</span></TableCell>
                                  <TableCell className="px-4 py-1.5 text-right font-mono tabular-nums text-sm font-bold text-slate-800">{fmtAmount(totalTaxable, 2)}</TableCell>
                                </TableRow>
                                {!isIgstSelected ? (
                                  <>
                                    <TableRow>
                                      <TableCell colSpan={7} className="py-1.5 pr-4 text-right"><span className="text-xs font-medium text-slate-500">CGST{rateTag(2)} (₹):</span></TableCell>
                                      <TableCell className="px-4 py-1.5 text-right font-mono tabular-nums text-sm font-medium text-slate-600">{fmtAmount(cgst, 2)}</TableCell>
                                    </TableRow>
                                    <TableRow>
                                      <TableCell colSpan={7} className="py-1.5 pr-4 text-right"><span className="text-xs font-medium text-slate-500">SGST{rateTag(2)} (₹):</span></TableCell>
                                      <TableCell className="px-4 py-1.5 text-right font-mono tabular-nums text-sm font-medium text-slate-600">{fmtAmount(sgst, 2)}</TableCell>
                                    </TableRow>
                                  </>
                                ) : (
                                  <TableRow>
                                    <TableCell colSpan={7} className="py-1.5 pr-4 text-right"><span className="text-xs font-medium text-slate-500">IGST{rateTag(1)} (₹):</span></TableCell>
                                    <TableCell className="px-4 py-1.5 text-right font-mono tabular-nums text-sm font-medium text-slate-600">{fmtAmount(igst, 2)}</TableCell>
                                  </TableRow>
                                )}
                                <TableRow>
                                  <TableCell colSpan={7} className="py-1.5 pr-4 text-right"><span className="text-xs font-medium text-slate-500">Rounding Off (₹):</span></TableCell>
                                  <TableCell className="px-4 py-1.5 text-right font-mono tabular-nums text-sm font-medium text-slate-600">{fmtAmount(roundingOff, 2)}</TableCell>
                                </TableRow>
                                <TableRow className="bg-blue-50/50">
                                  <TableCell colSpan={3} className="px-4 py-3 text-left text-sm font-black text-slate-900">
                                    Total ({allProducts.filter((p: any) => dialogSelectedProducts.includes(p._rowKey)).length})
                                  </TableCell>
                                  {getSelectedQtyTotals(allProducts).map((total, i) => (
                                    <TableCell key={i} className="px-4 py-3 text-right font-mono tabular-nums text-sm font-bold text-slate-900">
                                      {fmtNum(total, 4)}
                                    </TableCell>
                                  ))}
                                  <TableCell className="py-3 pr-4 text-right"><span className="text-sm font-bold text-blue-900 tracking-wider">Total Order Amount (₹):</span></TableCell>
                                  <TableCell className="px-4 py-3 text-right font-mono tabular-nums text-base font-bold text-blue-700">{fmtAmount(roundedTotal, 2)}</TableCell>
                                </TableRow>
                              </tfoot>
                            )
                          })()}
                        </Table>
                        <div className="space-y-3 p-3 md:hidden">
                          <div className="flex items-center justify-between rounded-lg bg-slate-50 p-3">
                            <div>
                              <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Products</p>
                              <p className="text-xs font-bold text-slate-700">{allProducts.length} items</p>
                            </div>
                            <Checkbox
                              checked={allProducts.length > 0 && allProducts.every((p: any) => dialogSelectedProducts.includes(p._rowKey))}
                              onCheckedChange={(checked) => {
                                const keys = allProducts.map((p: any) => p._rowKey);
                                if (checked) setDialogSelectedProducts(prev => Array.from(new Set([...prev, ...keys])));
                                else setDialogSelectedProducts(prev => prev.filter(k => !keys.includes(k)));
                              }}
                            />
                          </div>
                          {allProducts.map((prod: any) => {
                            const rowKey = prod._rowKey;
                            const maxLimit = prod.remainingDispatchQty !== undefined ? prod.remainingDispatchQty : prod.approvalQty;
                            const currentDispatchQty = dispatchDetails[rowKey]?.qty !== undefined ? dispatchDetails[rowKey].qty : maxLimit;
                            const selected = dialogSelectedProducts.includes(rowKey);

                            return (
                              <div key={rowKey} className={cn("rounded-xl border bg-white p-3 space-y-3", selected && "border-blue-200 bg-blue-50/40")}>
                                <div className="flex items-start justify-between gap-3">
                                  <div className="min-w-0">
                                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Product</p>
                                    <p className="text-sm font-black text-slate-900 break-words">{prod.productName || "—"}</p>
                                    <p className="text-[10px] text-slate-400 font-bold uppercase tracking-tight break-all">{prod.orderNo || "—"}</p>
                                  </div>
                                  <Checkbox checked={selected} onCheckedChange={() => toggleSelectDialogProduct(rowKey)} />
                                </div>

                                <div className="grid grid-cols-2 gap-3 text-xs">
                                  <div className="rounded-md bg-slate-50 p-2">
                                    <p className="text-[10px] font-black uppercase text-slate-400">Rate (₹)</p>
                                    <p className="mt-1 font-mono font-bold text-slate-700">{prod.rate ? fmtAmount(prod.rate, 2) : "—"}</p>
                                  </div>
                                  <div className="rounded-md bg-slate-50 p-2">
                                    <p className="text-[10px] font-black uppercase text-slate-400">Approval</p>
                                    <p className="mt-1 font-mono font-bold text-blue-600">{prod.approvalQty ? fmtNum(prod.approvalQty, 4) : "—"}</p>
                                  </div>
                                  <div className="rounded-md bg-slate-50 p-2">
                                    <p className="text-[10px] font-black uppercase text-slate-400">Remaining</p>
                                    <p className="mt-1 font-mono font-bold text-slate-700">{fmtNum(maxLimit, 4)}</p>
                                  </div>
                                </div>

                                <div className="grid grid-cols-1 gap-3">
                                  <div className="space-y-2">
                                    <Label className="text-[10px] font-black uppercase text-slate-400">Qty to Dispatch</Label>
                                    <Input type="number" className="h-9 text-xs font-bold text-right font-mono tabular-nums" value={currentDispatchQty} onChange={(e) => {
                                      let val = Number(e.target.value);
                                      const maxVal = Number(maxLimit);
                                      if (val > maxVal) val = maxVal;
                                      setDispatchDetails((prev) => ({ ...prev, [rowKey]: { ...prev[rowKey], qty: val.toString() } }));
                                    }} />
                                  </div>
                                  <div className="space-y-2">
                                    <Label className="text-[10px] font-black uppercase text-slate-400">Delivery From</Label>
                                    <Select clearable={false} value={dispatchDetails[rowKey]?.deliveryFrom || "in-stock"} onValueChange={(val) => setDispatchDetails((prev) => ({ ...prev, [rowKey]: { ...prev[rowKey], deliveryFrom: val } }))}>
                                      <SelectTrigger className="h-9 text-xs font-bold"><SelectValue placeholder="Source" /></SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="in-stock" className="text-xs">In Stock</SelectItem>
                                        <SelectItem value="production" className="text-xs">Production</SelectItem>
                                      </SelectContent>
                                    </Select>
                                  </div>
                                  <div className="space-y-2">
                                    <Label className="text-[10px] font-black uppercase text-slate-400">Transfer</Label>
                                    <div className="flex items-center gap-2">
                                      <Select
                                        clearable={false}
                                        value={dispatchDetails[rowKey]?.transfer || prod.transfer || "no"}
                                        onValueChange={(val) => {
                                          setDispatchDetails((prev) => {
                                            const existing = prev[rowKey] || {};
                                            const transferData = existing.transferData || {
                                              billTo: { company: prod.bill_company_name || "", address: prod.bill_address || "" },
                                              shipTo: { company: prod.ship_company_name || "", address: prod.ship_address || "" },
                                              freightRate: prod.freight_rate?.toString() || ""
                                            };
                                            return { ...prev, [rowKey]: { ...existing, transfer: val, transferData } };
                                          });
                                          if (val === "yes") {
                                            setCurrentTransferRowKey(rowKey);
                                            setIsTransferPopupOpen(true);
                                          }
                                        }}
                                      >
                                        <SelectTrigger className="h-9 text-xs font-bold"><SelectValue placeholder="Transfer" /></SelectTrigger>
                                        <SelectContent>
                                          <SelectItem value="yes" className="text-xs">Yes</SelectItem>
                                          <SelectItem value="no" className="text-xs">No</SelectItem>
                                        </SelectContent>
                                      </Select>
                                      {(dispatchDetails[rowKey]?.transfer === "yes" || (!dispatchDetails[rowKey]?.transfer && prod.transfer === "yes")) && (
                                        <Button
                                          variant="outline"
                                          size="sm"
                                          className="h-9 text-blue-600"
                                          onClick={() => {
                                            setCurrentTransferRowKey(rowKey);
                                            setIsTransferPopupOpen(true);
                                          }}
                                        >
                                          <Settings2 className="h-4 w-4" />
                                        </Button>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <DialogFooter className="mt-8 w-full border-t bg-slate-50/50 p-4 md:p-8 sm:flex-col sm:justify-start">
            <StageDecisionFooter
              remarks={revertRemarks}
              onRemarksChange={setRevertRemarks}
              remarksPlaceholder="Enter reason for reverting to Approval of Order..."
              keepRemarksWhenRevertHidden={role === 'super_admin'}
              revertActions={[
                {
                  label: isProcessing ? "Processing..." : `Revert to Approval of Order (${dialogSelectedProducts.length})`,
                  onClick: handleRevertToApproval,
                  disabled: isProcessing || dialogSelectedProducts.length === 0 || isReadOnly || !revertRemarks.trim(),
                },
              ]}
              extraActions={
                role === 'super_admin'
                  ? [{
                    label: isProcessing ? "Processing..." : `Cancel Order (${dialogSelectedProducts.length})`,
                    onClick: handleCancel,
                    disabled: isProcessing || dialogSelectedProducts.length === 0 || isReadOnly || !revertRemarks.trim(),
                    className: "border-red-300 text-red-700 hover:bg-red-50",
                  }]
                  : []
              }
              onCancel={() => setIsDialogOpen(false)}
              approve={{
                label: isProcessing ? "Processing..." : `Proceed to Plan Vehicle (${dialogSelectedProducts.length})`,
                onClick: handleBulkDispatch,
                disabled: isProcessing || dialogSelectedProducts.length === 0 || isReadOnly,
              }}
            />
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Transfer Details Popup */}
      <Dialog open={isTransferPopupOpen} onOpenChange={(open) => {
        if (!open) {
          if (!isSavingTransferRef.current && currentTransferRowKey) {
            setDispatchDetails(prev => ({
              ...prev,
              [currentTransferRowKey]: { ...prev[currentTransferRowKey], transfer: "no" }
            }));
          }
          setIsTransferPopupOpen(false);
          isSavingTransferRef.current = false;
        }
      }}>
        <DialogContent className="w-[calc(100vw-0.75rem)] max-w-[calc(100vw-0.75rem)] sm:max-w-4xl max-h-[90vh] overflow-x-hidden overflow-y-auto p-4 sm:p-6 rounded-2xl">
          <DialogHeader className="pb-2 border-b border-slate-100">
            <DialogTitle className="text-xl font-bold text-slate-900">Transfer Details</DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Provide Bill-to and Ship-to details for the material transfer.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 sm:gap-8 py-4">
            {/* Bill To Column */}
            <div className="space-y-4">
              <h3 className="font-bold text-blue-800 border-b pb-1 uppercase text-xs tracking-wider">BILL TO</h3>
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-slate-700">Company Name <span className="text-red-500">*</span></Label>
                  <AsyncCombobox
                    placeholder="Select Company"
                    searchPlaceholder="Search customers..."
                    value={activeBillCompanyVal}
                    displayLabel={activeBillCompanyVal ? activeBillCompanyVal.split('|')[0] : ""}
                    fetchOptions={async (search: string, page: number) => {
                      const res = await customerApi.getAll({ search, page, limit: 20 });
                      const customers = res.data.customers || [];
                      return {
                        options: customers.map((c: any) => ({ value: `${c.customer_name}|${c.gstin || ''}`, label: c.customer_name, dropdownLabel: `${c.customer_name}${c.gstin ? ' — ' + c.gstin : ''}`, original: c })),
                        hasMore: (customers.length + (page - 1) * 20) < (res.data.pagination?.total || 0)
                      };
                    }}
                      onSelectOption = {(opt) => {
                      if (!currentTransferRowKey) return;
                      const prodFallback = allProductsFromSelectedGroups.find(p => p._rowKey === currentTransferRowKey);
                      setDispatchDetails(prev => {
                        const rowKey = currentTransferRowKey!;
                  const rowDetail = prev[rowKey] || {qty: "0" };
                  const prevData = rowDetail.transferData || {
                    billTo: {company: prodFallback?.bill_company_name || "", address: prodFallback?.bill_address || "" },
                  shipTo: {company: prodFallback?.ship_company_name || "", address: prodFallback?.ship_address || "" },
                  freightRate: prodFallback?.freight_rate?.toString() || "0.00"
                        };
                  return {
                    ...prev,
                    [rowKey]: {
                    ...rowDetail,
                    transferData: {
                    ...prevData,
                  billTo: {
                    company: opt?.value || "",
                  address: "",
                  customerId: opt?.original?.id ?? null,
                  addressCode: undefined,
                              }
                            }
                          }
                        };
                      });
                    }}
                  className="h-10 text-xs rounded-xl"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-slate-700">Address</Label>
                  <Select
                    clearable={false}
                    disabled={!effectiveBillCustomerId || isBillAddrsLoading || billAddressOptions.length === 0}
                    value={selectedBillAddressOption ? String(selectedBillAddressOption.id) : ""}
                    onValueChange={(addrIdStr) => {
                      if (!currentTransferRowKey) return;
                      const picked = billAddressOptions.find((a) => String(a.id) === addrIdStr);
                      if (!picked) return;
                      const prodFallback = allProductsFromSelectedGroups.find(p => p._rowKey === currentTransferRowKey);
                      setDispatchDetails(prev => {
                        const rowKey = currentTransferRowKey!;
                        const rowDetail = prev[rowKey] || { qty: "0" };
                        const prevData = rowDetail.transferData || {
                          billTo: { company: activeBillCompanyVal, address: "" },
                          shipTo: { company: activeShipCompanyVal || prodFallback?.ship_company_name || "", address: activeShipAddressVal || prodFallback?.ship_address || "" },
                          freightRate: prodFallback?.freight_rate?.toString() || "0.00"
                        };
                        return {
                          ...prev,
                          [rowKey]: {
                            ...rowDetail,
                            transferData: {
                              ...prevData,
                              billTo: {
                                ...prevData.billTo,
                                customerId: effectiveBillCustomerId,
                                address: formatCustomerAddress(picked),
                                addressCode: picked.addressCode,
                              }
                            }
                          }
                        };
                      });
                    }}
                  >
                    <SelectTrigger className="h-10 text-xs font-medium rounded-xl border-slate-200 bg-white">
                      <SelectValue
                        placeholder={
                          !effectiveBillCustomerId
                            ? "Select company first"
                            : isBillAddrsLoading
                              ? "Loading addresses..."
                              : billAddressOptions.length === 0
                                ? "No addresses found"
                                : "Select Bill-To address"
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {billAddressOptions.map((a) => (
                        <SelectItem key={String(a.id)} value={String(a.id)} className="text-xs">
                          {a.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input
                    readOnly
                    disabled
                    placeholder="Selected Bill-To address"
                    className="h-10 text-xs font-medium rounded-xl border-slate-200 bg-slate-100 text-slate-700 cursor-not-allowed"
                    value={activeBillAddressVal}
                  />
                </div>
                <div className="space-y-1.5 pt-2">
                  <Label className="text-xs font-bold text-slate-700">Freight Rate <span className="text-red-500">*</span></Label>
                  <Input
                    type="number"
                    min="0"
                    placeholder="0.00"
                    className="h-10 text-sm font-bold rounded-xl border-slate-200 max-w-[200px]"
                    value={
                      currentTransferRowKey
                        ? (dispatchDetails[currentTransferRowKey]?.transferData?.freightRate ??
                          allProductsFromSelectedGroups.find(p => p._rowKey === currentTransferRowKey)?.freight_rate?.toString() ?? "0.00")
                        : "0.00"
                    }
                    onChange={(e) => {
                      if (!currentTransferRowKey) return;
                      let val = e.target.value;
                      if (Number(val) < 0) val = "0";
                      const prevData = dispatchDetails[currentTransferRowKey]?.transferData || {
                        billTo: { company: "", address: "" },
                        shipTo: { company: "", address: "" },
                        freightRate: "0.00"
                      };
                      setDispatchDetails(prev => {
                        const rowKey = currentTransferRowKey!;
                        const rowDetail = prev[rowKey] || { qty: "0" };
                        return {
                          ...prev,
                          [rowKey]: {
                            ...rowDetail,
                            transferData: { ...prevData, freightRate: val }
                          }
                        };
                      });
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Ship To Column */}
            <div className="space-y-4">
              <h3 className="font-bold text-green-800 border-b pb-1 uppercase text-xs tracking-wider">SHIP TO</h3>
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-slate-700">Company Name <span className="text-red-500">*</span></Label>
                  <AsyncCombobox
                    placeholder="Select Company"
                    searchPlaceholder="Search customers..."
                    value={activeShipCompanyVal}
                    displayLabel={activeShipCompanyVal ? activeShipCompanyVal.split('|')[0] : ""}
                    fetchOptions={async (search: string, page: number) => {
                      const res = await customerApi.getAll({ search, page, limit: 20 });
                      const customers = res.data.customers || [];
                      return {
                        options: customers.map((c: any) => ({ value: `${c.customer_name}|${c.gstin || ''}`, label: c.customer_name, dropdownLabel: `${c.customer_name}${c.gstin ? ' — ' + c.gstin : ''}`, original: c })),
                        hasMore: (customers.length + (page - 1) * 20) < (res.data.pagination?.total || 0)
                      };
                    }}
                      onSelectOption = {(opt) => {
                      if (!currentTransferRowKey) return;
                      const prodFallback = allProductsFromSelectedGroups.find(p => p._rowKey === currentTransferRowKey);
                      setDispatchDetails(prev => {
                        const rowKey = currentTransferRowKey!;
                  const rowDetail = prev[rowKey] || {qty: "0" };
                  const prevData = rowDetail.transferData || {
                    billTo: {company: prodFallback?.bill_company_name || "", address: prodFallback?.bill_address || "" },
                  shipTo: {company: prodFallback?.ship_company_name || "", address: prodFallback?.ship_address || "" },
                  freightRate: prodFallback?.freight_rate?.toString() || "0.00"
                        };
                  return {
                    ...prev,
                    [rowKey]: {
                    ...rowDetail,
                    transferData: {
                    ...prevData,
                  shipTo: {
                    company: opt?.value || "",
                  address: "",
                  customerId: opt?.original?.id ?? null,
                  addressCode: undefined,
                              }
                            }
                          }
                        };
                      });
                    }}
                  className="h-10 text-xs rounded-xl"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-slate-700">Address</Label>
                  <Select
                    clearable={false}
                    disabled={!effectiveShipCustomerId || isShipAddrsLoading || shipAddressOptions.length === 0}
                    value={selectedShipAddressOption ? String(selectedShipAddressOption.id) : ""}
                    onValueChange={(addrIdStr) => {
                      if (!currentTransferRowKey) return;
                      const picked = shipAddressOptions.find((a) => String(a.id) === addrIdStr);
                      if (!picked) return;
                      const prodFallback = allProductsFromSelectedGroups.find(p => p._rowKey === currentTransferRowKey);
                      setDispatchDetails(prev => {
                        const rowKey = currentTransferRowKey!;
                        const rowDetail = prev[rowKey] || { qty: "0" };
                        const prevData = rowDetail.transferData || {
                          billTo: { company: activeBillCompanyVal || prodFallback?.bill_company_name || "", address: activeBillAddressVal || prodFallback?.bill_address || "" },
                          shipTo: { company: activeShipCompanyVal, address: "" },
                          freightRate: prodFallback?.freight_rate?.toString() || "0.00"
                        };
                        return {
                          ...prev,
                          [rowKey]: {
                            ...rowDetail,
                            transferData: {
                              ...prevData,
                              shipTo: {
                                ...prevData.shipTo,
                                customerId: effectiveShipCustomerId,
                                address: formatCustomerAddress(picked),
                                addressCode: picked.addressCode,
                              }
                            }
                          }
                        };
                      });
                    }}
                  >
                    <SelectTrigger className="h-10 text-xs font-medium rounded-xl border-slate-200 bg-white">
                      <SelectValue
                        placeholder={
                          !effectiveShipCustomerId
                            ? "Select company first"
                            : isShipAddrsLoading
                              ? "Loading addresses..."
                              : shipAddressOptions.length === 0
                                ? "No addresses found"
                                : "Select Ship-To address"
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {shipAddressOptions.map((a) => (
                        <SelectItem key={String(a.id)} value={String(a.id)} className="text-xs">
                          {a.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input
                    readOnly
                    disabled
                    placeholder="Selected Ship-To address"
                    className="h-10 text-xs font-medium rounded-xl border-slate-200 bg-slate-100 text-slate-700 cursor-not-allowed"
                    value={activeShipAddressVal}
                  />
                </div>
              </div>
            </div>
          </div>

          <DialogFooter className="mt-6 border-t border-slate-100 pt-4 flex flex-row items-center justify-end gap-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="h-9 px-5 rounded-xl border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              onClick={() => {
                if (currentTransferRowKey) {
                  setDispatchDetails(prev => ({
                    ...prev,
                    [currentTransferRowKey]: { ...prev[currentTransferRowKey], transfer: "no" }
                  }));
                }
                setIsTransferPopupOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="h-9 px-6 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs cursor-pointer"
              onClick={() => {
                const data = currentTransferRowKey ? dispatchDetails[currentTransferRowKey]?.transferData : null;
                const currentProd = allProductsFromSelectedGroups.find(p => p._rowKey === currentTransferRowKey);
                const billCompany = data?.billTo?.company || currentProd?.bill_company_name;
                const shipCompany = data?.shipTo?.company || currentProd?.ship_company_name;
                const freightRate = data?.freightRate !== undefined ? data.freightRate : (currentProd?.freight_rate?.toString() || "0.00");

                if (!billCompany || !shipCompany || freightRate === "") {
                  toast({ title: "Validation Error", description: "Bill-To Company, Ship-To Company, and Freight Rate are mandatory.", variant: "destructive" });
                  return;
                }

                // Ensure transfer is confirmed as yes and saved
                if (currentTransferRowKey) {
                  setDispatchDetails(prev => {
                    const rowDetail = prev[currentTransferRowKey] || { qty: "0" };
                    return {
                      ...prev,
                      [currentTransferRowKey]: {
                        ...rowDetail,
                        transfer: "yes",
                        transferData: {
                          billTo: {
                            company: billCompany,
                            address: data?.billTo?.address || currentProd?.bill_address || ""
                          },
                          shipTo: {
                            company: shipCompany,
                            address: data?.shipTo?.address || currentProd?.ship_address || ""
                          },
                          freightRate: freightRate
                        }
                      }
                    };
                  });
                }

                isSavingTransferRef.current = true;
                setIsTransferPopupOpen(false);
              }}
            >
              OK
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* Preclose Dialog */}
      <Dialog open={precloseDialogOpen} onOpenChange={(open) => {
        if (!open) {
          setPrecloseDialogOpen(false);
          setPrecloseDialogProduct(null);
          setPrecloseRemarks("");
          setPrecloseAction("close");
        }
      }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm font-black uppercase tracking-wider text-slate-700">Pre-Close Order</DialogTitle>
            <DialogDescription className="text-[11px] text-slate-500">
              {precloseDialogProduct?.productName || ""} &mdash; Remaining: {precloseDialogProduct?.maxLimit}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1">
              <Label className="text-[10px] uppercase font-black text-slate-500">Qty to Preclose</Label>
              <Input
                type="number"
                placeholder="Enter quantity"
                value={precloseDialogProduct ? (precloseInputs[precloseDialogProduct.id] !== undefined ? precloseInputs[precloseDialogProduct.id] : String(precloseDialogProduct.maxLimit)) : ""}
                onChange={(e) => {
                  if (!precloseDialogProduct) return;
                  setPrecloseInputs(prev => ({ ...prev, [precloseDialogProduct.id]: e.target.value }));
                }}
                className="h-9 text-sm font-bold text-center"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-[10px] uppercase font-black text-slate-500">Action</Label>
              <RadioGroup
                value={precloseAction}
                onValueChange={(val) => setPrecloseAction(val as "commitment" | "close")}
                className="space-y-2"
              >
                <div className="flex items-center space-x-2 rounded-lg border p-3 cursor-pointer hover:bg-slate-50">
                  <RadioGroupItem value="commitment" id="action-commitment" />
                  <Label htmlFor="action-commitment" className="text-xs font-bold text-slate-700 cursor-pointer">
                    Transfer to Commitment <span className="font-normal text-slate-500">(Qty will be added back to commitment)</span>
                  </Label>
                </div>
                <div className="flex items-center space-x-2 rounded-lg border p-3 cursor-pointer hover:bg-slate-50">
                  <RadioGroupItem value="close" id="action-close" />
                  <Label htmlFor="action-close" className="text-xs font-bold text-slate-700 cursor-pointer">
                    Close <span className="font-normal text-slate-500">(Qty will not be transferred anywhere)</span>
                  </Label>
                </div>
              </RadioGroup>
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] uppercase font-black text-slate-500">Reason <span className="text-red-500">*</span></Label>
              <Textarea
                placeholder="Enter reason for preclosing..."
                value={precloseRemarks}
                onChange={(e) => setPrecloseRemarks(e.target.value)}
                className="text-xs font-medium resize-none"
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setPrecloseDialogOpen(false);
                setPrecloseDialogProduct(null);
                setPrecloseRemarks("");
                setPrecloseAction("close");
              }}
              disabled={isProcessing}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={isProcessing}
              onClick={() => {
                if (!precloseDialogProduct) return;
                const maxLimit = precloseDialogProduct.maxLimit;
                const qty = parseFloat(precloseInputs[precloseDialogProduct.id] !== undefined ? precloseInputs[precloseDialogProduct.id] : String(maxLimit));
                if (isNaN(qty) || qty <= 0) {
                  toast({ title: "Invalid Quantity", description: "Please enter a valid number greater than 0", variant: "destructive" });
                  return;
                }
                if (qty > maxLimit + 0.0001) {
                  toast({ title: "Quantity Exceeded", description: `Cannot preclose more than ${maxLimit}`, variant: "destructive" });
                  return;
                }
                handlePreclose(precloseDialogProduct.id, qty, precloseAction, precloseRemarks);
              }}
            >
              {isProcessing ? "Processing..." : "Confirm Preclose"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Slip Dialog */}
      <Dialog open={isSlipDialogOpen} onOpenChange={setIsSlipDialogOpen}>
        <DialogContent className="max-w-4xl sm:max-w-4xl md:max-w-5xl lg:max-w-6xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Dispatch Slip Preview</DialogTitle>
            <DialogDescription>Review the dispatch slip details below.</DialogDescription>
          </DialogHeader>
          <div className="bg-slate-50 p-4 rounded-lg overflow-x-auto">
            {renderSlipContent()}
          </div>
          <DialogFooter className="flex flex-col sm:flex-row justify-end gap-3 mt-4">
            <Button variant="outline" onClick={() => setIsSlipDialogOpen(false)} className="sm:order-first">Close</Button>
            <div className="flex gap-2">
              <Button variant="outline" onClick={handlePrintSlip} className="border-blue-600 text-blue-600 hover:bg-blue-50">
                <Printer className="mr-2 h-4 w-4" /> Print Slip
              </Button>
              <Button onClick={handleDownloadSlip} className="bg-blue-600 hover:bg-blue-700">
                <Download className="mr-2 h-4 w-4" /> Download PDF
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </WorkflowStageShell>
  )
}
