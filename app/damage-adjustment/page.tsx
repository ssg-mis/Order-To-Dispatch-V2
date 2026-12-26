"use client"

import { matchesSearch } from "@/lib/search-utils"
import { useEffect, useState, useMemo, useCallback } from "react"
import { useRouter } from "next/navigation"
import { Card, CardContent } from "@/components/ui/card"
import { usePersistedFilters } from "@/hooks/use-persisted-filters"
import { useStageTable, type StageColDef } from "@/hooks/use-stage-table"
import { StageListHeader, StageToolbar, StageSegmented, StageFilterSelect, StageDivider, StageColumnsMenu, StageActiveChips, StageHeadCell, StageSortIcon, StageActionBar, StagePagination, StageActionFooter, StageDecisionFooter } from "@/components/stage-list"
import { stageColumnChips } from "@/components/stage-list-extras"
import { StageTableHeaderRows, bodyCellClass } from "@/components/stage-table-header-rows"
import { WorkflowStageShell } from "@/components/workflow/workflow-stage-shell"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { useToast } from "@/hooks/use-toast"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { FileUploadField } from "@/components/file-upload-field"
import { DamageSettlement, LossOverview, SectionHeading, EMPTY_SETTLEMENT_DOCS, computeSettlement, settlementComplete, type SettlementDocs } from "@/components/damage-settlement"
import { Package, Scale, Truck } from "lucide-react"
import { Upload, CheckCircle, FileText, IndianRupee, ExternalLink, ChevronUp, ChevronDown } from "lucide-react"
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { WORKFLOW_STAGE_COLUMNS as ALL_COLUMNS } from "@/lib/workflow-columns"
import { ColumnToggleContent } from "@/components/ui/column-toggle-content"
import { damageAdjustmentApi, orderApi } from "@/lib/api-service"
import { extractErrorMessage, formatBatchFailureMessage } from "@/lib/error-message"
import { useAuth } from "@/hooks/use-auth"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { StageHistoryTab } from "@/components/workflow/stage-history-tab"
import { Loader2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { fmtNum, fmtDate, fmtAmount, isAmountCol } from "@/lib/table-format"
import { fmtWeight } from "@/lib/weight-format"
import { useWeightDecimals } from "@/hooks/use-weight-decimals"
import { usePersistedColumns } from "@/hooks/use-persisted-columns"
import { useColumnOrder } from "@/hooks/use-column-order"
import { ColumnDragProvider } from "@/components/ui/column-drag-provider"
import { StageTimestampBar } from "@/components/workflow/stage-timestamp-bar"

const MAX_COMPRESSED_IMAGE_BYTES = 850 * 1024
const MAX_COMPRESSED_IMAGE_DIMENSION = 1600

async function compressImageForUpload(file: File): Promise<File> {
  if (!file.type.startsWith("image/")) return file

  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement("canvas")
  const context = canvas.getContext("2d")

  if (!context) {
    bitmap.close()
    return file
  }

  const toBlob = (quality: number) =>
    new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", quality))

  let maxDimension = Math.min(MAX_COMPRESSED_IMAGE_DIMENSION, Math.max(bitmap.width, bitmap.height))
  let blob: Blob | null = null

  while (maxDimension >= 320) {
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))

    canvas.width = width
    canvas.height = height
    context.clearRect(0, 0, width, height)
    context.drawImage(bitmap, 0, 0, width, height)

    let quality = 0.82
    blob = await toBlob(quality)

    while (blob && blob.size > MAX_COMPRESSED_IMAGE_BYTES && quality > 0.34) {
      quality -= 0.08
      blob = await toBlob(quality)
    }

    if (blob && blob.size <= MAX_COMPRESSED_IMAGE_BYTES) break
    maxDimension -= 250
  }

  bitmap.close()

  if (!blob || blob.size > MAX_COMPRESSED_IMAGE_BYTES) return file

  const cleanName = file.name.replace(/\.[^.]+$/, "")
  return new File([blob], `${cleanName}.jpg`, { type: "image/jpeg", lastModified: Date.now() })
}

export default function DamageAdjustmentPage() {
  const queryClient = useQueryClient()
  const router = useRouter()
  const { toast } = useToast()
  const wd = useWeightDecimals()
  const { isReadOnly, user, isAdmin, isFeatureEnabled } = useAuth()
  // Damage status buttons are remembered permanently; quick search / customer filter only for the session.
  // The Pending/History tab is owned and remembered by WorkflowStageShell (persistKey).
  // Refresh/reload only reloads data - never clears it. Reset (resetAllFilters) is the only way to clear.
  const [listView, patchListView] = usePersistedFilters("damage-adjustment", {
    quickSearch: "",
    customerFilter: "ALL",
    damageFilter: "ALL" as "ALL" | "DAMAGED" | "NONE",
  }, { permanentKeys: ["damageFilter"] })
  const [activeTab, setActiveTab] = useState<"pending" | "history">("pending")
  const { quickSearch, customerFilter, damageFilter } = listView
  const setQuickSearch = (v: string) => patchListView({ quickSearch: v })
  const setCustomerFilter = (v: string) => patchListView({ customerFilter: v })
  const setDamageFilter = (v: "ALL" | "DAMAGED" | "NONE") => patchListView({ damageFilter: v })
  const [pendingPage, setPendingPage] = useState(1)

  const [filterValues, setFilterValues] = useState({
    status: "",
    startDate: "",
    endDate: "",
    partyName: "",
    search: "",
    manualSaudaNo: ""
  })
  const [isProcessing, setIsProcessing] = useState(false)
  const [revertRemarks, setRevertRemarks] = useState("")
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

  const [visibleColumns, setVisibleColumns] = usePersistedColumns(
    "damage-adjustment",
    ["partySoDate", "orderNo", "customerName", "invoiceNo", "status", "products"]
  )
  const DMG_STD_IDS = ["partySoDate", "orderNo", "processid", "customerName", "invoiceNo", "vehicleNo", "orderPunchRemarks", "status", "products"]
  const [columnOrder, setColumnOrder] = useColumnOrder("damage-adjustment", DMG_STD_IDS)
  const ALWAYS_VISIBLE_DMG = new Set<string>([])
  const orderedVisibleStd = columnOrder.filter(id => ALWAYS_VISIBLE_DMG.has(id) || visibleColumns.includes(id))
  const handleColumnReorder = useCallback((newVisibleOrder: string[]) => {
    const coreInNewOrder = newVisibleOrder.filter(id => DMG_STD_IDS.includes(id))
    const hiddenCols = columnOrder.filter(id => !coreInNewOrder.includes(id))
    setColumnOrder([...coreInNewOrder, ...hiddenCols])
  }, [columnOrder, setColumnOrder])

  // Selection & Dialog State
  const [selectedItems, setSelectedItems] = useState<string[]>([])
  const [selectedGroup, setSelectedGroup] = useState<any>(null)
  const [selectedProducts, setSelectedProducts] = useState<string[]>([])
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [isDetailsExpanded, setIsDetailsExpanded] = useState(false)

  // Adjustment Form State
  const [isUploading, setIsUploading] = useState<boolean>(false)
  const [adjustmentData, setAdjustmentData] = useState<SettlementDocs>(EMPTY_SETTLEMENT_DOCS)

  // Pending query with page-based pagination
  const {
    data: pendingData,
    isLoading: isPendingLoading,
    refetch: refetchPending,
  } = useQuery({
    queryKey: ["damage-adjustment-pending", filterValues, pendingPage],
    queryFn: async () => {
      const response = await damageAdjustmentApi.getPending({
        page: pendingPage,
        limit: 20,
        search: filterValues.search,
        manual_sauda_no: filterValues.manualSaudaNo,
        do_date_from: filterValues.startDate,
        do_date_to: filterValues.endDate,
        party_name: filterValues.partyName === "all" ? undefined : filterValues.partyName,
      });
      return response.success ? response.data : { orders: [], pagination: { total: 0, totalPages: 1 } };
    },
  });

  const pendingOrders: any[] = useMemo(() => pendingData?.orders || [], [pendingData]);
  const pendingTotalPages: number = pendingData?.pagination?.totalPages || 1
  const pendingTotal: number = pendingData?.pagination?.total ?? pendingOrders.length

  // A new filter narrows the result set, so go back to page 1.
  useEffect(() => { setPendingPage(1) }, [filterValues])

  const uploadSelectedFile = async (file: File) => {
    setIsUploading(true);
    try {
      const uploadFile = await compressImageForUpload(file);
      const response = await orderApi.uploadFile(uploadFile);
      if (response.success) {
        return response.data.url;
      }
      throw new Error(response.message || "Failed to upload file to S3");
    } catch (error: any) {
      console.error("Upload failed:", error);
      throw error;
    } finally {
      setIsUploading(false);
    }
  };


  /* Filter Logic */

  // Search, Manual Sauda No., DO Date range and Party Name are applied
  // server-side (see getPending/getHistory params), so no client-side filtering here.
  const filteredPendingOrders = pendingOrders

  /* Grouping Logic */
  const displayRows = useMemo(() => {
    const grouped: { [key: string]: any } = {}

    filteredPendingOrders.forEach((order: any) => {
      // Group by Invoice Number
      const invoiceNo = order.invoice_no || "No Invoice"
      const doNumber = order.so_no || order.d_sr_number || "DO/26-27/0001"
      // Group by Base DO (e.g. DO/26-27/0001 from DO/26-27/0001A)
      const baseDoMatch = doNumber.match(/^(DO[-\/](?:\d{2}-\d{2}\/)?\d+)/i)
      const baseDo = baseDoMatch ? baseDoMatch[1].toUpperCase() : doNumber

      if (!grouped[invoiceNo]) {
        grouped[invoiceNo] = {
          _rowKey: invoiceNo,
          doNumber: doNumber,
          invoiceNo: invoiceNo,
          customerName: (order.transfer === 'yes' && order.bill_company_name) ? order.bill_company_name : (order.party_name || "—"),

          // Order Details from JOIN
          deliveryPurpose: order.order_type_delivery_purpose || "—",
          orderType: order.order_type || "—",
          startDate: order.start_date ? new Date(order.start_date).toLocaleDateString("en-GB") : "—",
          endDate: order.end_date ? new Date(order.end_date).toLocaleDateString("en-GB") : "—",
          deliveryDate: order.delivery_date ? new Date(order.delivery_date).toLocaleDateString("en-GB") : "—",
          transportType: order.type_of_transporting || "—",
          contactPerson: order.customer_contact_person_name || "—",
          contactWhatsapp: order.customer_contact_person_whatsapp_no || "—",
          customerAddress: order.customer_address || "—",
          isBroker: order.is_order_through_broker || false,
          isOrderThrough: order.is_order_through || "—",
          brokerName: order.broker_name || "—",
          advanceAmount: order.advance_amount || 0,
          paymentTerms: order.payment_terms || "—",
          partySoDate: order.party_so_date ? new Date(order.party_so_date).toLocaleDateString("en-GB") : "—",
          partyCredit: order.party_credit_status || "—",

          // Additional Details for Header (as requested)
          invoiceDate: order.invoice_date ? new Date(order.invoice_date).toLocaleDateString("en-GB") : "—",
          biltyNo: order.bilty_no || "—",
          rstNo: order.rst_no || "—",
          weightmentSlip: order.weightment_slip_copy || null,
          grossWeight: order.gross_weight || "—",
          tareWeight: order.tare_weight || "—",
          netWeight: order.net_weight || "—",
          difference: order.difference,
          weightDiff: order.difference || order.weight_diff || "—",
          extraWeight: order.extra_weight || "—",
          transporterName: order.transporter_name || "—",
          truckNo: order.truck_no || "—",
          vehicleType: order.vehicle_type || "—",
          rto: order.rto || "—",
          passingWeight: order.passing_weight || "—",
          roadTax: order.road_tax || "—",
          gvw: order.gvw || "—",
          ulw: order.ulw || "—",
          driverName: order.driver_name || "—",
          driverContact: order.driver_contact_no || "—",
          driverLicense: order.driving_license_no || "—",
          dlValidUpto: order.dl_valid_upto,
          diffReason: order.reason_of_difference_in_weight_if_any_speacefic || "—",
          uploadSo: order.upload_so || null,

          _allProducts: [],
          _productCount: 0
        }
      }

      grouped[invoiceNo]._allProducts.push({
        ...order,
        _rowKey: `${invoiceNo}-${order.id}`,
        id: order.id,
        specificOrderNo: order.so_no,
        productName: order.product_name,
        invoiceNo: order.invoice_no,
        billAmount: order.bill_amount,
        actualQty: order.actual_qty_dispatch,
        truckNo: order.truck_no,
        netWeight: order.net_weight,

        // Damage Info
        damageQty: order.damage_qty,
        damageStatus: order.damage_status,
        lossCompany: order.loss_company,
        lossTransporter: order.loss_transporter,
        lossCustomer: order.loss_customer,
        creditQty: order.credit_qty,
        orderCategory: order.order_category,
        gstRate: order.gst_rate,
        lossQty: order.total_loss_qty,
        damageSku: order.sku,
        damageImage: order.damage_image,
        difference: order.difference,
        weightDiff: order.difference || 0,
        reason_of_difference_in_weight_if_any_speacefic: order.reason_of_difference_in_weight_if_any_speacefic,
        processid: order.processid || null
      })

      grouped[invoiceNo]._productCount = grouped[invoiceNo]._allProducts.length
    })

    return Object.values(grouped).map(g => ({
      ...g,
      partySoDate: formatDate(g._allProducts[0]?.party_so_date),
      _doDate: g._allProducts[0]?.party_so_date,
      _damagedCount: g._allProducts.filter((p: any) => p.damageStatus === "Damaged").length,
      processid: g._allProducts[0]?.processid || "—",
      processId: g._allProducts[0]?.processid || "—", // Keep processId for safety
      orderNo: g.doNumber,
      vehicleNo: (g._allProducts[0]?.truckNo || "—").toUpperCase(),
      orderPunchRemarks: g._allProducts[0]?.order_punch_remarks || "—",
      uploadSo: g._allProducts[0]?.upload_so || g._allProducts[0]?.uploadSo || null,
    }))
  }, [filteredPendingOrders])

  const DMG_NUMERIC_DYN_COLS = new Set(["orderQty", "altQty", "rate", "ratePerLtr", "ratePer15Kg", "rateOfMaterial", "totalWithGst", "advanceAmount", "qtyToDispatch", "actual_approval_qty", "gross_weight", "tare_weight", "net_weight", "actual_qty", "actual_qty_dispatch", "extra_weight", "bill_amount", "damage_qty"])
  const DMG_DATE_DYN_COLS = new Set(["deliveryDate", "dispatch_date_confirmed", "invoice_date"])
  const DMG_DYN_LABEL_OVERRIDES: Record<string, string> = {
    rate: "Rate (₹)", ratePerLtr: "Rate Per Ltr (₹)", ratePer15Kg: "Rate Per 15 kg (₹)", rateOfMaterial: "Rate Of Material (₹)",
    totalWithGst: "Total Amount With Gst (₹)", advanceAmount: "Advance Amount (₹)", bill_amount: "Bill Amount (₹)",
  }
  const DMG_NUM_DECIMALS: Record<string, number> = { rate: 2, ratePerLtr: 2, ratePer15Kg: 2, rateOfMaterial: 2, totalWithGst: 2, advanceAmount: 2, bill_amount: 2, products: 0, actual_qty_dispatch: 0, actual_qty: 0, damageInfo: 0, gross_weight: wd, tare_weight: wd, net_weight: wd, extra_weight: wd }
  const FIXED_COLUMN_IDS = ["partySoDate", "orderNo", "processid", "customerName", "vehicleNo", "orderPunchRemarks", "status", "invoiceNo", "products"]

  const dynamicColumns = visibleColumns.filter((colId) => !FIXED_COLUMN_IDS.includes(colId) && ALL_COLUMNS.some((c) => c.id === colId))

  function getDynamicColumnValue(group: any, colId: string) {
    const directValue = group?.[colId]
    if (directValue !== undefined && directValue !== null && directValue !== "") return directValue

    const firstProduct = group?._allProducts?.[0] || {}
    const firstOrder = Object.values(group?._ordersMap || {})[0] || {}

    const orderValue = (firstOrder as any)?.[colId]
    if (orderValue !== undefined && orderValue !== null && orderValue !== "") return orderValue

    const productValue = (firstProduct as any)?.[colId]
    if (productValue !== undefined && productValue !== null && productValue !== "") return productValue

    return "—"
  }

  // Raw (unformatted) date for a toggle column; the grouped row holds pre-formatted dd/mm/yyyy strings.
  function getDynamicDateValue(group: any, colId: string) {
    const first = group?._allProducts?.[0] || {}
    const v = colId === "deliveryDate" ? first.delivery_date : first[colId]
    return v === undefined || v === null || v === "" ? null : v
  }

  // ── Stage list table: per-column search / date filter / sort / totals ──
  const stageColumns = useMemo<StageColDef<any>[]>(() => {
    const core: StageColDef<any>[] = [
      { id: "partySoDate", label: "DO Date", type: "date", accessor: (r) => r._doDate },
      { id: "orderNo", label: "DO Number", accessor: (r) => r.doNumber },
      { id: "processid", label: "Manual Sauda No.", accessor: (r) => r.processId },
      { id: "customerName", label: "Customer Name", accessor: (r) => r.customerName },
      { id: "invoiceNo", label: "Invoice No.", accessor: (r) => r.invoiceNo },
      { id: "vehicleNo", label: "Vehicle No.", accessor: (r) => r.vehicleNo },
      { id: "orderPunchRemarks", label: "Order Punch Remarks", accessor: (r) => r.orderPunchRemarks },
      { id: "status", label: "Status", accessor: () => "Pending Adjustment" },
      { id: "products", label: "Items", type: "number", total: true, accessor: (r) => r._productCount },
    ]
    core.push({ id: "damageInfo", label: "Damaged Items", type: "number", total: true, accessor: (r) => r._damagedCount || 0 })
    const dyn: StageColDef<any>[] = ALL_COLUMNS
      .filter((c) => !FIXED_COLUMN_IDS.includes(c.id))
      .map((c): StageColDef<any> =>
        DMG_NUMERIC_DYN_COLS.has(c.id)
          ? { id: c.id, label: DMG_DYN_LABEL_OVERRIDES[c.id] || c.label, type: "number", accessor: (r: any) => Number(getDynamicColumnValue(r, c.id)) || 0 }
          : DMG_DATE_DYN_COLS.has(c.id)
            ? { id: c.id, label: c.label, type: "date", accessor: (r: any) => getDynamicDateValue(r, c.id) }
            : { id: c.id, label: c.label, accessor: (r: any) => String(getDynamicColumnValue(r, c.id)) }
      )
    return [...core, ...dyn]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const damageStageCol = useMemo(() => stageColumns.find((c) => c.id === "damageInfo"), [stageColumns])
  const visibleStageCols = useMemo(
    () => [...orderedVisibleStd, ...dynamicColumns].map((id) => stageColumns.find((c) => c.id === id)).filter((c): c is StageColDef<any> => !!c),
    [orderedVisibleStd, dynamicColumns, stageColumns]
  )

  const customerOptions = useMemo(
    () => Array.from(new Set(displayRows.map((r: any) => r.customerName).filter((n: string) => n && n !== "—"))).sort() as string[],
    [displayRows]
  )
  const baseFilter = useCallback((r: any) => {
    if (customerFilter !== "ALL" && r.customerName !== customerFilter) return false
    if (damageFilter === "DAMAGED" && !(r._damagedCount > 0)) return false
    if (damageFilter === "NONE" && r._damagedCount > 0) return false
    const q = quickSearch.trim().toLowerCase()
    if (q && !stageColumns.some((c) => matchesSearch(String(c.accessor?.(r) ?? ""), q))) return false
    return true
  }, [customerFilter, damageFilter, quickSearch, stageColumns])
  const table = useStageTable({ rows: displayRows, columns: stageColumns, baseFilter, persistKey: "damage-adjustment" })
  const sortedDisplayRows = table.rows
  const activeFiltersCount =
    table.activeColumnFilterCount + (customerFilter !== "ALL" ? 1 : 0) + (damageFilter !== "ALL" ? 1 : 0) + (quickSearch.trim() ? 1 : 0)
  const resetAllFilters = () => {
    patchListView({ customerFilter: "ALL", damageFilter: "ALL", quickSearch: "" })
    table.clearColumnFilters()
  }
  const filterChips = [
    ...(damageFilter !== "ALL" ? [{ label: `Damage: ${damageFilter === "DAMAGED" ? "With Damage" : "No Damage"}`, onClear: () => setDamageFilter("ALL") }] : []),
    ...(customerFilter !== "ALL" ? [{ label: `Customer: ${customerFilter}`, onClear: () => setCustomerFilter("ALL") }] : []),
    ...(quickSearch.trim() ? [{ label: `Search: ${quickSearch.trim()}`, onClear: () => setQuickSearch("") }] : []),
    ...stageColumnChips(table, stageColumns),
  ]

  const toggleSelectItem = (itemKey: string) => {
    setSelectedItems(prev =>
      prev.includes(itemKey)
        ? prev.filter(k => k !== itemKey)
        : [...prev, itemKey]
    )
  }

  const toggleSelectAll = () => {
    const visibleKeys = table.rows.map(r => r._rowKey)
    if (visibleKeys.length > 0 && visibleKeys.every(k => selectedItems.includes(k))) {
      setSelectedItems([])
    } else {
      setSelectedItems(visibleKeys)
    }
  }

  const handleOpenDialog = () => {
    if (selectedItems.length === 0) return

    // Open for the first selected group
    const targetGroup = displayRows.find(r => r._rowKey === selectedItems[0])
    if (targetGroup) {
      setSelectedGroup(targetGroup)
      setSelectedProducts(targetGroup._allProducts.map((p: any) => p._rowKey)) // Select all by default

      // Reset form
      setAdjustmentData(EMPTY_SETTLEMENT_DOCS)

      setIsDetailsExpanded(false)
      setIsDialogOpen(true)
    }
  }

  const handleSubmit = async () => {
    if (!selectedGroup) return

    const productsToSubmit = selectedGroup._allProducts.filter((p: any) =>
      selectedProducts.includes(p._rowKey)
    )

    if (productsToSubmit.length === 0) {
      toast({
        title: "Error",
        description: "Please select at least one product",
        variant: "destructive"
      })
      return
    }

    // Every document that applies to the selected lines must be filled in.
    if (!settlementComplete(computeSettlement(productsToSubmit), adjustmentData)) {
      toast({ title: "Validation Error", description: "Fill the number and date of every document shown (and a valid GST %).", variant: "destructive" })
      return
    }

    setIsProcessing(true)
    try {
      const successfulSubmissions: any[] = []
      const failedSubmissions: any[] = []
      const creditNoteCopyUrl = adjustmentData.creditNoteCopy ? await uploadSelectedFile(adjustmentData.creditNoteCopy) : null
      const debitNoteCopyUrl = adjustmentData.debitNoteCopy ? await uploadSelectedFile(adjustmentData.debitNoteCopy) : null
      const reverseTransferCopyUrl = adjustmentData.reverseTransferCopy ? await uploadSelectedFile(adjustmentData.reverseTransferCopy) : null

      for (const product of productsToSubmit) {
        // Amounts are computed by the backend from the approved Stage 14 loss;
        // only the document details are sent from here.
        const submitData = {
          creditNoteNo: adjustmentData.creditNoteNo,
          creditNoteDate: adjustmentData.creditNoteDate,
          creditNoteGstPercent: adjustmentData.creditNoteGstPercent === "" ? null : Number(adjustmentData.creditNoteGstPercent),
          creditNoteCopy: creditNoteCopyUrl,
          debitNoteNo: adjustmentData.debitNoteNo,
          debitNoteDate: adjustmentData.debitNoteDate,
          debitNoteCopy: debitNoteCopyUrl,
          reverseTransferNo: adjustmentData.reverseTransferNo,
          reverseTransferDate: adjustmentData.reverseTransferDate,
          reverseTransferCopy: reverseTransferCopyUrl,
          settlementRemarks: adjustmentData.settlementRemarks,
          userId: user?.id || null // Track acting user's login id
        };

        try {
          console.log(`[Damage-Adjustment] Submitting for ID ${product.id}`, submitData);
          const response = await damageAdjustmentApi.submit(product.id, submitData);

          if (response.success) {
            successfulSubmissions.push(product);
          } else {
            failedSubmissions.push({ product, error: extractErrorMessage(response, "Adjustment failed") });
          }
        } catch (err: any) {
          console.error(`[Damage-Adjustment] Failed for ID ${product.id}`, err);
          failedSubmissions.push({ product, error: extractErrorMessage(err, "Adjustment failed") });
        }
      }

      if (successfulSubmissions.length > 0) {
        toast({
          title: "Adjustment Processed",
          description: `Successfully processed ${successfulSubmissions.length} items.`,
        })

        await refetchPending();
        queryClient.invalidateQueries({ queryKey: ["damage-adjustment-history"] });

        setIsDialogOpen(false)
        setSelectedItems([])
      }

      if (failedSubmissions.length > 0) {
        toast({
          title: successfulSubmissions.length > 0 ? "Partial Failure" : "Adjustment Failed",
          description: formatBatchFailureMessage(failedSubmissions.length, "item(s)", failedSubmissions.map((f: any) => f.error)),
          variant: "destructive"
        })
      }

    } catch (error: any) {
      console.error("Batch submit error:", error);
      toast({
        title: "Error",
        description: extractErrorMessage(error, "An unexpected error occurred"),
        variant: "destructive",
      })
    } finally {
      setIsProcessing(false)
    }
  }

  const handleRevert = async () => {
    if (!selectedGroup) return
    if (!revertRemarks.trim()) {
      toast({ title: "Validation Error", description: "Revert remarks are required", variant: "destructive" })
      return
    }
    const productsToRevert = selectedGroup._allProducts.filter((p: any) =>
      selectedProducts.includes(p._rowKey)
    )
    const damageAdjustmentIds = Array.from(
      new Set(productsToRevert.map((p: any) => Number(p.id)).filter((id: number) => Number.isFinite(id) && id > 0))
    ) as number[]
    if (damageAdjustmentIds.length === 0) {
      toast({ title: "Error", description: "Please select at least one item to revert", variant: "destructive" })
      return
    }
    setIsProcessing(true)
    try {
      const res = await damageAdjustmentApi.revert(damageAdjustmentIds, revertRemarks.trim())
      if (res.success) {
        toast({ title: "Reverted to Unloading", description: res.message || `${damageAdjustmentIds.length} item(s) reverted to Unloading.` })
        await refetchPending()
        queryClient.invalidateQueries({ queryKey: ["damage-adjustment-history"] })
        setIsDialogOpen(false)
        setSelectedItems([])
        setRevertRemarks("")
      } else {
        toast({ title: "Revert Failed", description: extractErrorMessage(res, "Failed to revert items"), variant: "destructive" })
      }
    } catch (error: any) {
      toast({ title: "Revert Failed", description: extractErrorMessage(error, "Failed to revert items"), variant: "destructive" })
    } finally {
      setIsProcessing(false)
    }
  }



  const customerNames = Array.from(new Set(pendingOrders.map(order => (order.transfer === 'yes' && order.bill_company_name) ? order.bill_company_name : (order.party_name || "Unknown Customer"))))

  return (
    <WorkflowStageShell
      persistKey="damage-adjustment"
      partyNames={customerNames}
      title="Stage 15: Damage Adjustment"
      description="Process credit notes and adjustments for damaged goods."
      pendingCount={displayRows.length}
      historyData={[]}
      onFilterChange={setFilterValues}
      showStatusFilter={true}
      stageLevel={10}
      onTabChange={setActiveTab}
      showDateFilters={true}
      showSaudaFilter={true}
      dateLabel="DO Date"
      searchPlaceholder="Search DO Number..."
      historyContent={
        <StageHistoryTab
          queryKeyPrefix="damage-adjustment-history"
          getHistoryApi={(params: any) => damageAdjustmentApi.getHistory({
            page: params.page,
            limit: params.limit,
            search: params.order_no,
            manual_sauda_no: filterValues.manualSaudaNo || undefined,
            do_date_from: params.start_date,
            do_date_to: params.end_date,
            party_name: params.customer_name,
          })}
          filterValues={filterValues}
          activeTab={activeTab}
          stageName="Damage Adjustment"
          stageLevel={10}
          remarksColName="Remarks"
          orderListKey="orders"
          mapOrderNo={(order: any) => order.so_no || "-"}
          mapCustomerName={(order: any) => (order.transfer === 'yes' && order.bill_company_name) ? order.bill_company_name : order.party_name}
          mapRemarks={(order: any) => order.credit_note_no ? `CN: ${order.credit_note_no}` : "-"}
          getDate={(order: any) => order.actual_9 || order.timestamp || null}
        />
      }
    >
      <div className="space-y-4">
        {/* Action Bar */}
        <StageActionBar>
          <Button
            onClick={handleOpenDialog}
            disabled={selectedItems.length === 0}
            className="w-full sm:w-auto bg-blue-600 hover:bg-blue-700"
          >
            <CheckCircle className="mr-2 h-4 w-4" />
            Process Adjustment ({selectedItems.length})
          </Button>
                </StageActionBar>

        <Card className="border border-slate-200/80 shadow-xs overflow-clip py-0 gap-0 stage-card">
          <StageListHeader
            title="Damage Adjustments"
            shown={table.rows.length}
            total={displayRows.length}
            description="Invoices with approved loss awaiting credit / debit note settlement"
            searchValue={quickSearch}
            onSearchChange={setQuickSearch}
            searchPlaceholder="Search DO, Customer, Invoice..."
          >
            <StageToolbar
              shown={table.rows.length}
              total={displayRows.length}
              activeCount={activeFiltersCount}
              onReset={resetAllFilters}
              filters={
                <>
                  <StageSegmented
                    value={damageFilter}
                    onChange={setDamageFilter}
                    options={[
                      { value: "ALL", label: "All" },
                      { value: "DAMAGED", label: "With Damage" },
                      { value: "NONE", label: "No Damage" },
                    ]}
                  />
                  <StageDivider />
                  <StageFilterSelect value={customerFilter} onChange={setCustomerFilter} allLabel="All Customers" options={customerOptions} className="min-w-[130px]" />
                  <StageColumnsMenu
                    columns={ALL_COLUMNS}
                    visibleColumns={visibleColumns}
                    setVisibleColumns={setVisibleColumns}
                    show={isAdmin || isFeatureEnabled('can_toggle_columns')}
                  />
                </>
              }
            />
            <StageActiveChips chips={filterChips} />
          </StageListHeader>
          <CardContent className="p-0">
          <div className="hidden overflow-x-auto rounded-b-xl md:block">
          <Table>
            <StageTableHeaderRows
              columns={visibleStageCols}
              trailingColumns={damageStageCol ? [damageStageCol] : []}
              table={table}
              leading={<Checkbox checked={table.rows.length > 0 && table.rows.every(r => selectedItems.includes(r._rowKey))} onCheckedChange={toggleSelectAll} />}
              decimals={DMG_NUM_DECIMALS}
              onReorder={handleColumnReorder}
              dragDisabled={!isAdmin && !isFeatureEnabled('can_reorder_columns')}
            />
            <TableBody>
              {isPendingLoading && pendingOrders.length === 0 ? (
                [...Array(5)].map((_, i) => (
                  <TableRow key={i} className="opacity-40 border-b border-slate-50">
                    <TableCell className="text-center py-4"><div className="h-4 w-4 bg-slate-200 animate-pulse rounded mx-auto" /></TableCell>
                    {orderedVisibleStd.map(id => (
                      <TableCell key={id} className="text-center py-4">
                        <div className={cn("h-3 bg-slate-200 animate-pulse rounded-full mx-auto", id === "status" ? "h-5 w-24" : id === "products" ? "w-16" : id === "customerName" ? "w-40" : id === "orderPunchRemarks" ? "w-32" : id === "orderNo" || id === "invoiceNo" || id === "vehicleNo" ? "w-24" : "w-20")} />
                      </TableCell>
                    ))}
                    {dynamicColumns.map((colId) => (
                      <TableCell key={colId} className="text-center py-4"><div className="h-3 w-24 bg-slate-200 animate-pulse rounded-full mx-auto" /></TableCell>
                    ))}
                    <TableCell className="text-center py-4"><div className="h-3 w-24 bg-slate-200 animate-pulse rounded-full mx-auto" /></TableCell>
                  </TableRow>
                ))
              ) : sortedDisplayRows.length > 0 ? (
                sortedDisplayRows.map((group) => (
                  <TableRow key={group._rowKey} className={selectedItems.includes(group._rowKey) ? "bg-blue-50/50" : ""}>
                    <TableCell className="px-4 text-left">
                      <Checkbox checked={selectedItems.includes(group._rowKey)} onCheckedChange={() => toggleSelectItem(group._rowKey)} />
                    </TableCell>
                    {orderedVisibleStd.map(id => {
                      const sc = stageColumns.find(c => c.id === id)
                      if (id === "partySoDate") return <TableCell key={id} className={bodyCellClass(sc, "font-medium whitespace-nowrap")}>{group.partySoDate}</TableCell>
                      if (id === "orderNo") return <TableCell key={id} className={bodyCellClass(sc, "font-medium")}>{group.doNumber}</TableCell>
                      if (id === "processid") return <TableCell key={id} className={bodyCellClass(sc, "font-medium")}>{group.processId}</TableCell>
                      if (id === "customerName") return <TableCell key={id} className={bodyCellClass(sc)}>{group.customerName}</TableCell>
                      if (id === "invoiceNo") return (
                        <TableCell key={id} className={bodyCellClass(sc, "font-medium")}>
                          {group._allProducts?.[0]?.invoice_copy ? (
                            <a href={group._allProducts[0].invoice_copy} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline font-bold">{group.invoiceNo}</a>
                          ) : group.invoiceNo}
                        </TableCell>
                      )
                      if (id === "vehicleNo") return <TableCell key={id} className={bodyCellClass(sc)}><span className="font-bold text-slate-700">{group.vehicleNo}</span></TableCell>
                      if (id === "orderPunchRemarks") return <TableCell key={id} className={bodyCellClass(sc)}><span className="text-slate-600 font-medium">{group.orderPunchRemarks}</span></TableCell>
                      if (id === "status") return <TableCell key={id} className={bodyCellClass(sc)}><Badge className="bg-red-100 text-red-700">Pending Adjustment</Badge></TableCell>
                      if (id === "products") return (
                        <TableCell key={id} className={bodyCellClass(sc)}>
                          {fmtNum(group._productCount, 0)}
                        </TableCell>
                      )
                      return null
                    })}
                    {dynamicColumns.map((colId) => (
                      <TableCell key={colId} className={bodyCellClass(stageColumns.find(c => c.id === colId), "font-medium text-slate-700")}>
                        {DMG_NUMERIC_DYN_COLS.has(colId)
                          ? (isAmountCol(colId, stageColumns.find(c => c.id === colId)?.label)
                              ? fmtAmount(getDynamicColumnValue(group, colId), DMG_NUM_DECIMALS[colId] ?? 2)
                              : fmtNum(getDynamicColumnValue(group, colId), DMG_NUM_DECIMALS[colId] ?? 4))
                          : DMG_DATE_DYN_COLS.has(colId)
                            ? fmtDate(getDynamicDateValue(group, colId))
                            : String(getDynamicColumnValue(group, colId))}
                      </TableCell>
                    ))}
                    <TableCell className={bodyCellClass(damageStageCol, "text-red-600 font-medium")}>
                      {fmtNum(group._damagedCount, 0)}
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell
                    colSpan={2 + visibleStageCols.length}
                    className="text-center py-8 text-muted-foreground"
                  >
                    {displayRows.length === 0 ? "No pending damage adjustments" : "No matching records found for the filters"}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
          </div>

        {/* Mobile Card View */}
        <div className="md:hidden space-y-3 p-3">
          {isPendingLoading && pendingOrders.length === 0 ? (
            [...Array(4)].map((_, i) => (
              <Card key={i} className="p-4 rounded-2xl border border-slate-100 bg-white shadow-sm">
                <div className="space-y-3 opacity-50">
                  <div className="flex items-center justify-between">
                    <div className="h-4 w-4 rounded bg-slate-200 animate-pulse" />
                    <div className="h-5 w-28 rounded-full bg-slate-200 animate-pulse" />
                  </div>
                  <div className="h-4 w-40 rounded-full bg-slate-200 animate-pulse" />
                  <div className="grid grid-cols-2 gap-3">
                    <div className="h-3 rounded-full bg-slate-200 animate-pulse" />
                    <div className="h-3 rounded-full bg-slate-200 animate-pulse" />
                  </div>
                </div>
              </Card>
            ))
          ) : table.rows.length > 0 ? (
            table.rows.map((group) => (
              <Card key={group._rowKey} className={cn("p-4 rounded-2xl border bg-white shadow-sm", selectedItems.includes(group._rowKey) ? "border-blue-200 bg-blue-50/40" : "border-slate-100")}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    {visibleColumns.includes("orderNo") && (
                      <>
                        <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">DO Number</p>
                        <p className="break-words text-sm font-black text-slate-900">{group.doNumber}</p>
                      </>
                    )}
                  </div>
                  <Checkbox checked={selectedItems.includes(group._rowKey)} onCheckedChange={() => toggleSelectItem(group._rowKey)} />
                </div>

                {visibleColumns.includes("customerName") && (
                  <div className="mt-3 min-w-0">
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Customer</p>
                    <p className="break-words text-xs font-bold text-slate-700">{group.customerName}</p>
                  </div>
                )}

                <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                  {visibleColumns.includes("partySoDate") && (
                    <div className="min-w-0">
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">DO Date</p>
                      <p className="font-medium text-slate-700">{group.partySoDate}</p>
                    </div>
                  )}
                  {visibleColumns.includes("processid") && (
                    <div className="min-w-0">
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Manual Sauda No.</p>
                      <p className="break-words font-medium text-slate-700">{group.processId}</p>
                    </div>
                  )}
                  {visibleColumns.includes("invoiceNo") && (
                    <div className="min-w-0">
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Invoice</p>
                      {group._allProducts?.[0]?.invoice_copy ? (
                        <a href={group._allProducts[0].invoice_copy} target="_blank" rel="noopener noreferrer" className="break-words font-bold text-blue-600 hover:underline">
                          {group.invoiceNo}
                        </a>
                      ) : (
                        <p className="break-words font-medium text-slate-700">{group.invoiceNo}</p>
                      )}
                    </div>
                  )}
                  {visibleColumns.includes("vehicleNo") && (
                    <div className="min-w-0">
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Vehicle</p>
                      <p className="break-words font-bold text-slate-700">{group.vehicleNo}</p>
                    </div>
                  )}
                </div>

                {dynamicColumns.length > 0 && (
                  <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 text-xs">
                    {dynamicColumns.map((colId) => {
                      const col = ALL_COLUMNS.find((c) => c.id === colId)
                      if (!col) return null
                      return (
                        <div key={colId} className="min-w-0">
                          <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">{col.label}</p>
                          <p className="break-words font-bold text-slate-700">{String(getDynamicColumnValue(group, colId))}</p>
                        </div>
                      )
                    })}
                  </div>
                )}

                <div className="mt-4 flex flex-wrap gap-2">
                  <Badge variant="secondary">Items: {group._productCount}</Badge>
                  <Badge className="bg-red-100 text-red-700">{group._allProducts.filter((p: any) => p.damageStatus === "Damaged").length} damaged</Badge>
                  {visibleColumns.includes("status") && (
                    <Badge className="bg-red-100 text-red-700">Pending Adjustment</Badge>
                  )}
                </div>

                {visibleColumns.includes("orderPunchRemarks") && (
                  <div className="mt-3 min-w-0">
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Order Punch Remarks</p>
                    <p className="break-words text-xs font-medium text-slate-600">{group.orderPunchRemarks}</p>
                  </div>
                )}
              </Card>
            ))
          ) : (
            <Card className="p-10 text-center rounded-2xl border border-slate-100 bg-white text-muted-foreground">
              {displayRows.length === 0 ? "No pending damage adjustments" : "No matching records found for the filters"}
              {displayRows.length > 0 && (
                <div className="mt-3">
                  <Button variant="outline" size="sm" onClick={resetAllFilters}>Clear Filters</Button>
                </div>
              )}
            </Card>
          )}
        </div>

          </CardContent>
        </Card>
          <StagePagination
            page={pendingPage}
            totalPages={pendingTotalPages}
            total={pendingTotal}
            noun="Items"
            onPrev={() => setPendingPage(p => Math.max(1, p - 1))}
            onNext={() => setPendingPage(p => p + 1)}
            prevDisabled={pendingPage === 1 || pendingOrders.length === 0}
            nextDisabled={pendingOrders.length === 0 || pendingPage >= pendingTotalPages}
          />

      </div>

      {/* Split-View Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="w-[calc(100vw-0.75rem)] max-w-[calc(100vw-0.75rem)] sm:!max-w-[95vw] max-h-[95vh] overflow-y-auto p-0 [overflow-wrap:anywhere]">
          <div className="p-4 sm:p-6">
            <DialogHeader className="pr-8">
              <DialogTitle className="text-xl sm:text-2xl font-bold text-slate-900 border-b pb-4 mb-4 leading-tight">
                Damage Adjustment - Invoice: <span className="text-blue-600">{selectedGroup?.invoiceNo}</span>
              </DialogTitle>
              <DialogDescription className="hidden" />
            </DialogHeader>
            <StageTimestampBar label="Damage Adjustment" />

            {selectedGroup && (
              <div className="space-y-6">
                <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 space-y-1.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <p className="text-[15px] font-semibold text-slate-900 leading-snug break-words">{selectedGroup.customerName}</p>
                    <p className="font-mono text-[13px] font-semibold text-blue-700">{selectedGroup.doNumber}</p>
                  </div>
                </div>
                {/* Section 1: Order & Logistics Details */}
                <div className="space-y-6">
                  <SectionHeading icon={Truck} title="Order & Logistics Details" hint="Vehicle, driver and weighment information" />

                  <div className="border border-slate-200 rounded-lg overflow-hidden bg-white shadow-sm min-w-0">
                    <div 
                      className="bg-slate-50 px-4 py-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between cursor-pointer" 
                      onClick={() => setIsDetailsExpanded(prev => !prev)}
                    >
                      <div className="min-w-0 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                        <Badge className="max-w-full bg-white text-slate-800 hover:bg-white border border-slate-200 px-3 py-1 text-xs font-semibold rounded-md shadow-none whitespace-normal break-words">
                          Invoice {selectedGroup.invoiceNo}
                        </Badge>
                        <div className="flex flex-col">
                          <span className="text-xs text-slate-500 font-medium leading-none">
                            Logistics, Vehicle & Driver Information
                          </span>
                        </div>
                      </div>
                      <div className="flex w-full items-center justify-between gap-3 sm:w-auto sm:justify-start">
                        <div className="text-xs text-slate-600 font-medium sm:mr-2 leading-none cursor-pointer">
                          {isDetailsExpanded ? 'Hide details' : 'Show details'}
                        </div>
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-slate-600 hover:bg-slate-200/60 rounded-full">
                          {isDetailsExpanded ? <ChevronUp className="h-5 w-5" /> : <ChevronDown className="h-5 w-5" />}
                        </Button>
                      </div>
                    </div>

                    {isDetailsExpanded && (
                      <div className="px-3 sm:px-5 pb-5 pt-4 space-y-6 bg-slate-50 border-t border-slate-100 animate-in slide-in-from-top-2 duration-300">
                        <Card className="p-4 sm:p-6 shadow-none border rounded-lg bg-white grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 lg:gap-x-12 gap-y-5 sm:gap-y-8">
                          {[
                            { label: "Delivery Purpose", value: selectedGroup.deliveryPurpose },
                            { label: "Order Type", value: selectedGroup.orderType },
                            { label: "Start Date / End Date", value: `${selectedGroup.startDate} / ${selectedGroup.endDate}`, color: "text-blue-600" },
                            { label: "Delivery Date", value: selectedGroup.deliveryDate },
                            { label: "DO Date", value: selectedGroup.partySoDate, color: "text-blue-600" },
                            { label: "Transport Type", value: selectedGroup.transportType },
                            { label: "Contact Person", value: `${selectedGroup.contactPerson} — (${selectedGroup.contactWhatsapp})` },
                            { label: "Broker / Advance (₹)", value: `${(selectedGroup.isOrderThrough === "Direct" || (selectedGroup.isOrderThrough === "—" && !selectedGroup.isBroker)) ? "No" : selectedGroup.brokerName} / ${fmtAmount(selectedGroup.advanceAmount, 2)}`, color: "text-blue-600" },
                            { label: "Credit Status", value: selectedGroup.partyCredit, color: selectedGroup.partyCredit === "Good" ? "text-green-700" : "text-red-600" },
                            { label: "Customer Address", value: selectedGroup.customerAddress },
                            { label: "Invoice No / Date", value: `${selectedGroup.invoiceNo} / ${selectedGroup.invoiceDate}`, color: "text-blue-600" },
                            { label: "Order Punch Remarks", value: selectedGroup.orderPunchRemarks, color: "text-amber-600 italic" },
                            { label: "Bilty No", value: selectedGroup.biltyNo },
                            { label: "Truck No", value: selectedGroup.truckNo, color: "text-blue-600" },
                            { label: "Transporter", value: selectedGroup.transporterName },
                            { label: "Vehicle Type", value: selectedGroup.vehicleType },
                            { label: "RTO", value: selectedGroup.rto },
                            { label: "Passing Weight", value: fmtWeight(selectedGroup.passingWeight, wd) },
                            { label: "Road Tax", value: selectedGroup.roadTax },
                            { label: "GVW", value: fmtWeight(selectedGroup.gvw, wd) },
                            { label: "ULW", value: selectedGroup.ulw },
                            { label: "Driver Name", value: selectedGroup.driverName },
                            { label: "Driver Contact", value: selectedGroup.driverContact },
                            { label: "License No", value: selectedGroup.driverLicense },
                            { label: "DL Valid Upto", value: selectedGroup.dlValidUpto ? new Date(selectedGroup.dlValidUpto).toLocaleDateString("en-GB") : "—" },
                            { label: "RST No", value: `#${selectedGroup.rstNo}`, color: "text-blue-600" },
                            { label: "Gross / Tare / Net", value: `${fmtWeight(selectedGroup.grossWeight, wd)} / ${fmtWeight(selectedGroup.tareWeight, wd)} / ${fmtWeight(selectedGroup.netWeight, wd)}`, color: "text-[#3b82f6]" },
                            { label: "Weight Diff", value: fmtWeight(selectedGroup.weightDiff, wd), color: "text-orange-500" },
                            { label: "Extra Weight", value: fmtWeight(selectedGroup.extraWeight, wd), color: "text-[#d946ef]" },
                          ].map((item, idx) => (
                            <div key={idx} className="space-y-1.5 min-w-0">
                              <Label className="text-[11px] font-medium uppercase text-slate-500 tracking-wide block leading-none">{item.label}</Label>
                              <p className={cn("break-words text-sm font-medium leading-snug", item.color || "text-slate-800")}>{item.value || "—"}</p>
                            </div>
                          ))}
                          <div className="space-y-1.5 sm:col-span-2 min-w-0">
                            <Label className="text-[11px] font-medium uppercase text-slate-500 tracking-wide block leading-none">PO Copy (SO Upload)</Label>
                            {selectedGroup.uploadSo ? (
                              <a 
                                href={selectedGroup.uploadSo} 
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
                        </Card>
                      </div>
                    )}
                  </div>
                </div>

                {/* Section 2: Products */}
                <div className="space-y-6">
                  <SectionHeading icon={Package} title="Products" hint={`${selectedProducts.length} of ${selectedGroup._productCount} selected`} />

                  <Card className="border shadow-none rounded-lg overflow-hidden py-0 gap-0">
                    <div className="md:hidden p-3 space-y-3">
                      <div className="flex items-center justify-between gap-3 rounded-lg border bg-slate-50 px-3 py-3 text-slate-700">
                        <span className="text-[10px] font-black uppercase tracking-widest">Select All</span>
                        <Checkbox
                          className=""
                          checked={selectedProducts.length === selectedGroup._allProducts.length && selectedGroup._allProducts.length > 0}
                          onCheckedChange={(checked) => setSelectedProducts(checked ? selectedGroup._allProducts.map((p: any) => p._rowKey) : [])}
                        />
                      </div>
                      {selectedGroup._allProducts.map((product: any) => {
                        const selected = selectedProducts.includes(product._rowKey);
                        return (
                          <div key={product._rowKey} className={cn("rounded-xl border bg-white p-3 space-y-3", selected && "border-blue-200 bg-blue-50/40")}>
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Product Info</p>
                                <p className="text-sm font-black text-slate-800 uppercase tracking-tight break-words">{product.productName}</p>
                                <div className="mt-1 flex flex-col gap-1">
                                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest break-all">{product.specificOrderNo}</span>
                                  <span className="text-[10px] font-medium text-slate-500 uppercase tracking-wide break-words">{product.party_name || product.partyName}</span>
                                </div>
                              </div>
                              <Checkbox
                                
                                checked={selected}
                                onCheckedChange={(checked) => {
                                  if (checked) {
                                    setSelectedProducts(prev => [...prev, product._rowKey])
                                  } else {
                                    setSelectedProducts(prev => prev.filter(k => k !== product._rowKey))
                                  }
                                }}
                              />
                            </div>

                            <div className="grid grid-cols-2 gap-3 text-xs">
                              <div className="rounded-md bg-slate-50 p-2">
                                <p className="text-[10px] font-black uppercase text-slate-400">Inv Qty</p>
                                  <p className="mt-1 font-mono font-semibold text-slate-900">{fmtNum(product.actualQty || 0, 0)}</p>
                              </div>
                              <div className="rounded-md bg-slate-50 p-2">
                                <p className="text-[10px] font-black uppercase text-slate-400">Damage Qty</p>
                                <p className="mt-1 font-mono font-semibold text-slate-900">{fmtNum(product.damageQty || 0, 4)}</p>
                              </div>
                              <div className="rounded-md bg-slate-50 p-2 col-span-2">
                                <p className="text-[10px] font-black uppercase text-slate-400">Status</p>
                                <Badge variant="outline" className="mt-1 border-red-200 text-red-700 bg-red-50 text-[10px] uppercase font-black tracking-wider w-fit">
                                  {product.damageStatus || "Pending"}
                                </Badge>
                              </div>
                            </div>
                          </div>
                        );
                      })}

                    </div>

                    <Table className="hidden md:table">
                      <TableHeader className="bg-slate-50 border-b">
                        <TableRow className="bg-slate-100/90 border-b-2 border-slate-300 font-bold text-xs text-slate-800 hover:bg-slate-100/90 shadow-sm">
                          <TableCell className="w-10 px-4" />
                          <TableCell className="px-4 font-black text-slate-900 uppercase tracking-wider text-[11px]">Total selected ({selectedProducts.length})</TableCell>
                          <TableCell className="px-4" />
                          <TableCell className="px-4" />
                          <TableCell className="px-4" />
                        </TableRow>
                        <TableRow>
                          <TableHead className="w-10 px-4 text-left">
                            <Checkbox
                              checked={selectedProducts.length === selectedGroup._allProducts.length && selectedGroup._allProducts.length > 0}
                              onCheckedChange={(checked) => setSelectedProducts(checked ? selectedGroup._allProducts.map((p: any) => p._rowKey) : [])}
                            />
                          </TableHead>
                          <TableHead className="px-4 text-left whitespace-nowrap">Product</TableHead>
                          <TableHead className="px-4 text-right whitespace-nowrap min-w-[120px]">Invoice Qty</TableHead>
                          <TableHead className="px-4 text-right whitespace-nowrap min-w-[120px]">Damage Qty</TableHead>
                          <TableHead className="px-4 text-left whitespace-nowrap">Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {selectedGroup._allProducts.map((product: any) => {
                          const selected = selectedProducts.includes(product._rowKey);
                          return (
                            <TableRow key={product._rowKey} className={cn(selected && "bg-blue-50/40")}>
                              <TableCell className="px-4 text-left">
                                <Checkbox
                                  checked={selected}
                                  onCheckedChange={(checked) => {
                                    if (checked) {
                                      setSelectedProducts(prev => [...prev, product._rowKey])
                                    } else {
                                      setSelectedProducts(prev => prev.filter(k => k !== product._rowKey))
                                    }
                                  }}
                                />
                              </TableCell>
                              <TableCell className="px-4 text-left">
                                <p className="text-sm font-medium text-slate-900">{product.productName}</p>
                                <p className="text-xs text-slate-500">{product.specificOrderNo}</p>
                              </TableCell>
                              <TableCell className="px-4 text-right text-sm font-mono tabular-nums">{fmtNum(product.actualQty || 0, 0)}</TableCell>
                              <TableCell className="px-4 text-right text-sm font-mono tabular-nums font-medium text-slate-900">{fmtNum(product.damageQty || 0, 4)}</TableCell>
                              <TableCell className="px-4 text-left">
                                <Badge variant="outline" className="border-red-200 bg-red-50 text-red-700 text-[11px] font-medium capitalize">
                                  {(product.damageStatus || "Pending").toLowerCase()}
                                </Badge>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </Card>
                </div>

                {/* Loss liability (from the Unloading report) + settlement documents */}
                {(() => {
                  const sel = selectedGroup._allProducts.filter((p: any) => selectedProducts.includes(p._rowKey))
                  const st = computeSettlement(sel)
                  const sum = (k: string) => sel.reduce((t: number, p: any) => t + (Number(p[k]) || 0), 0)
                  const company = sum("lossCompany"), transporter = sum("lossTransporter"), customer = sum("lossCustomer")
                  const isTransfer = sel.length > 0 && sel.every((p: any) => String(p.orderCategory ?? "").toLowerCase().trim() === "stock transfer")
                  return (
                    <div className="space-y-6">
                      <div className="space-y-4">
                        <SectionHeading icon={Scale} accent="amber" title="Loss Liability" hint="Split of the approved Unloading loss between the parties" />
                        <LossOverview
                          invoiceQty={sum("actualQty")}
                          damageQty={sum("damageQty")}
                          company={company}
                          transporter={transporter}
                          customer={customer}
                          isStockTransfer={isTransfer}
                        />
                      </div>

                      <DamageSettlement
                        isStockTransfer={isTransfer}
                        settlement={st}
                        docs={adjustmentData}
                        onChange={(patch) => setAdjustmentData(prev => ({ ...prev, ...patch }))}
                        transporterName={selectedGroup.transporterName}
                        isUploading={isUploading}
                      />
                    </div>
                  )
                })()}

              </div>
            )}

            <DialogFooter className="mt-6 w-full border-t pt-4 sm:flex-col sm:justify-start">
              <StageDecisionFooter
                remarks={revertRemarks}
                onRemarksChange={setRevertRemarks}
                remarksPlaceholder="Enter reason for reverting to Unloading..."
                disabled={isProcessing || isReadOnly}
                revertActions={[
                  {
                    label: isProcessing ? "Processing..." : `Revert to Unloading (${selectedProducts.length})`,
                    onClick: handleRevert,
                    disabled: isProcessing || isReadOnly || selectedProducts.length === 0 || !revertRemarks.trim(),
                  },
                ]}
                onCancel={() => { setIsDialogOpen(false); setRevertRemarks("") }}
                cancelDisabled={isProcessing}
                approve={{
                  label: <>{isProcessing ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle className="h-4 w-4" />}Complete Adjustment</>,
                  onClick: handleSubmit,
                  disabled: isProcessing || isReadOnly || !settlementComplete(computeSettlement(selectedGroup?._allProducts?.filter((p: any) => selectedProducts.includes(p._rowKey)) ?? []), adjustmentData),
                }}
              />
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </WorkflowStageShell>
  )
}

