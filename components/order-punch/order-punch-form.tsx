"use client"

import { useState, useEffect, useRef } from "react"
import { useQuery } from "@tanstack/react-query"
import type React from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { FileUploadField } from "@/components/file-upload-field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Calendar } from "@/components/ui/calendar"
import { resolveStateName, gstSupplyTypeOf } from "@/lib/gst-state"
import { calcOrderItemsGstSummary } from "@/lib/gst"
import { LedgerChargesEditor, incompleteChargeIndex, validCharges, chargesTotal, type ChargeRow } from "@/components/order-punch/ledger-charges-editor"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Save, FileUp, Plus, Trash2, CalendarIcon, Pencil, CheckCircle2 } from "lucide-react"
import { WhatsAppOrderPopup, buildOrderWhatsAppMessage } from "@/components/order-punch/whatsapp-order-popup"
import { useToast } from "@/hooks/use-toast"
import { useAuth } from "@/hooks/use-auth"
import { orderApi, customerApi, depotApi, skuApi, brokerApi, salespersonApi, conversionFormulaApi, returnApi, lookupApi } from "@/lib/api-service"
import { extractErrorMessage } from "@/lib/error-message"
import { AsyncCombobox } from "@/components/ui/async-combobox"
import { fetchCustomerDropdownOptions, customerApprovalState } from "@/components/order-punch/customer-dropdown"
import { CustomerMasterDialog } from "@/components/masters/modals/customer-master-dialog"
import { useStatesMap } from "@/hooks/use-states-map"
import { useCustomerAddresses, formatCustomerAddress, type CustomerAddressOption } from "@/hooks/use-customer-addresses"
import { formatAddressForPrint, dedupeAddressText } from "@/lib/address"
import { format } from "date-fns"
import { cn, fuzzyMatch } from "@/lib/utils"
import { fmtNum, fmtAmount } from "@/lib/table-format"
import { fmtWeight } from "@/lib/weight-format"
import { useWeightDecimals } from "@/hooks/use-weight-decimals"
import { WithdrawEditButton } from "@/components/masters/PendingEditBadge"
import { ViewOnlyNotice } from "@/components/view-only-notice"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

const INDIAN_STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh",
  "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka",
  "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram",
  "Nagaland", "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu",
  "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
  "Delhi", "Jammu and Kashmir", "Ladakh", "Chandigarh", "Puducherry",
  "Andaman and Nicobar Islands", "Dadra and Nagar Haveli", "Daman and Diu", "Lakshadweep",
]

export function extractState(addr: string): string | null {
  if (!addr) return null
  const lower = addr.toLowerCase()
  for (const s of INDIAN_STATES) {
    if (lower.includes(s.toLowerCase())) return s
  }
  return null
}

type ProductItem = {
  id: string
  itemId?: number
  skuId?: number
  productName: string
  uom: string
  orderQty: string
  altUom: string
  altQty: string
  rate: string
  ratePer15Kg: string
  ratePerLtr: string
  oilType: string
  skuWeight: string
  nosPerMainUom: string
  gstRatePercent?: number | null
}

type PreApprovalProduct = {
  id: string
  oilType: string
  ratePer15Kg: string
  ratePerLtr: string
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

interface OrderPunchFormProps {
  /** Called when the user clicks Cancel. Omit to hide/no-op the button (used
   * standalone, e.g. on the /order-punch/create page). */
  onCancel?: () => void
  /** Called after an order is successfully confirmed (or after closing the WhatsApp popup on Save Order). */
  onSuccess?: (orderNo: string) => void
  /** Called immediately when Save Order saves/updates (so parent lists refresh before the WhatsApp popup closes). */
  onSaved?: (orderNo: string) => void
  /** Pre-populated order when editing an existing Saved order from the main table. */
  initialOrder?: any | null
}

export function OrderPunchForm({ onCancel, onSuccess, onSaved, initialOrder = null }: OrderPunchFormProps) {
  const wd = useWeightDecimals()
  const { toast } = useToast()
  const { isReadOnly, user, isAdmin, isLoading: isAuthLoading } = useAuth()

  // New state for customers
  const [customers, setCustomers] = useState<any[]>([])
  const [isLoadingCustomers, setIsLoadingCustomers] = useState(false)

  // New state for depots
  const [depots, setDepots] = useState<any[]>([])
  const [isLoadingDepots, setIsLoadingDepots] = useState(false)

  // New state for SKUs
  const [skus, setSkus] = useState<any[]>([])
  const skuRegistryRef = useRef<Record<string, any>>({})
  const [isLoadingSkus, setIsLoadingSkus] = useState(false)

  // New state for Brokers
  const [brokers, setBrokers] = useState<any[]>([])
  const [isLoadingBrokers, setIsLoadingBrokers] = useState(false)

  // New state for Salespersons
  const [salespersons, setSalespersons] = useState<any[]>([])
  const [isLoadingSalespersons, setIsLoadingSalespersons] = useState(false)

  // New state for Conversion Formulas
  const [conversionFormulas, setConversionFormulas] = useState<any[]>([])
  const [isLoadingFormulas, setIsLoadingFormulas] = useState(false)

  const fetchFormulas = async () => {
    try {
      setIsLoadingFormulas(true)
      const response = await conversionFormulaApi.getAll({ all: "true" })
      if (response.success) {
        setConversionFormulas(response.data.conversion_formulas || response.data || [])
      }
    } catch (error) {
      console.error("Failed to fetch formulas:", error)
    } finally {
      setIsLoadingFormulas(false)
    }
  }

  // Function to fetch customers - declared before useEffect
  const fetchCustomers = async () => {
    try {
      setIsLoadingCustomers(true)
      const response = await customerApi.getAll({ all: "true" })
      if (response.success) {
        // Correctly extract customers array from paginated response
        const customerData = response.data.customers || (Array.isArray(response.data) ? response.data : [])
        setCustomers(customerData)
      }
    } catch (error: any) {
      console.error("Failed to fetch customers:", error)
      toast({
        title: "Error",
        description: `Failed to load customer list: ${extractErrorMessage(error)}`,
        variant: "destructive",
      })
    } finally {
      setIsLoadingCustomers(false)
    }
  }

  // Function to fetch depots
  const fetchDepots = async () => {
    try {
      setIsLoadingDepots(true)
      const response = await depotApi.getAll({ all: "true" })
      if (response.success) {
        // Correctly extract depots array from paginated response
        const depotData = response.data.depots || (Array.isArray(response.data) ? response.data : [])
        setDepots(depotData)
      }
    } catch (error: any) {
      console.error("Failed to fetch depots:", error)
      toast({
        title: "Error",
        description: `Failed to load depot list: ${extractErrorMessage(error)}`,
        variant: "destructive",
      })
    } finally {
      setIsLoadingDepots(false)
    }
  }

  // Godown gates the Customer picker: changing it clears any already-selected
  // customer that isn't tagged to the newly-selected Godown (re-checked via a
  // real backend query, not just cleared unconditionally).
  const handleDepoChange = async (val: string) => {
    setDepoName(val)
    if (!customerName) return
    const selectedDepot = depots.find(d => d.depot_name === val)
    if (!selectedDepot) { setCustomerName(""); return }
    const [name, gstin] = customerName.split('|')
    try {
      const res = await customerApi.getAll({ search: name, depot_id: selectedDepot.id, limit: 10 })
      const list = res.success ? (res.data.customers || []) : []
      const stillValid = list.some((c: any) => c.customer_name === name && (c.gstin || '') === gstin)
      if (!stillValid) {
        setCustomerName("")
        toast({ title: "Customer cleared", description: "The previously selected customer isn't tagged to this Godown.", variant: "destructive" })
      }
    } catch {
      setCustomerName("")
    }
  }

  // Function to fetch SKUs
  const isActiveSku = (s: any) =>
    String(s?.status || "").trim().toLowerCase() === "active" &&
    String(s?.approval_status || "approved").trim().toLowerCase() !== "rejected"

  const fetchSkus = async () => {
    try {
      setIsLoadingSkus(true)
      const response = await skuApi.getAll({ all: "true" })
      if (response.success) {
        const skuData = response.data.skuDetails || (Array.isArray(response.data) ? response.data : [])
        skuData.forEach((s: any) => { if (s.sku_name) skuRegistryRef.current[s.sku_name] = s })
        setSkus(skuData.filter(isActiveSku))
      }
    } catch (error: any) {
      console.error("Failed to fetch SKUs:", error)
      toast({
        title: "Error",
        description: `Failed to load product list: ${extractErrorMessage(error)}`,
        variant: "destructive",
      })
    } finally {
      setIsLoadingSkus(false)
    }
  }

  // Function to fetch Brokers
  const fetchBrokers = async () => {
    try {
      setIsLoadingBrokers(true)
      const response = await brokerApi.getAll({ all: "true" })
      if (response.success) {
        // Correctly extract brokers array from paginated response
        const brokerData = response.data.brokers || (Array.isArray(response.data) ? response.data : [])
        setBrokers(brokerData)
      }
    } catch (error: any) {
      console.error("Failed to fetch brokers:", error)
      toast({
        title: "Error",
        description: `Failed to load broker list: ${extractErrorMessage(error)}`,
        variant: "destructive",
      })
    } finally {
      setIsLoadingBrokers(false)
    }
  }

  // Function to fetch Salespersons
  const fetchSalespersons = async () => {
    try {
      setIsLoadingSalespersons(true)
      const response = await salespersonApi.getAll({ all: "true" })
      if (response.success) {
        // Correctly extract salespersons array from paginated response
        const salespersonData = response.data.salespersons || (Array.isArray(response.data) ? response.data : [])
        setSalespersons(salespersonData)
      }
    } catch (error: any) {
      console.error("Failed to fetch salespersons:", error)
      toast({
        title: "Error",
        description: `Failed to load salesperson list: ${extractErrorMessage(error)}`,
        variant: "destructive",
      })
    } finally {
      setIsLoadingSalespersons(false)
    }
  }

  type OrderThroughType = "Broker" | "Direct" | "Salesperson"


  const [products, setProducts] = useState<ProductItem[]>([
    { id: "1", productName: "", uom: "", orderQty: "", altUom: "", altQty: "", rate: "", ratePer15Kg: "", ratePerLtr: "", oilType: "", skuWeight: "", nosPerMainUom: "" },
  ])
  const [customerType, setCustomerType] = useState<string>("existing")
  const [depoName, setDepoName] = useState<string>("")
  const [isBrokerOrder, setIsBrokerOrder] = useState<OrderThroughType>("Direct")
  const orderThrough = isBrokerOrder
  const setOrderThrough = setIsBrokerOrder
  const [orderPurpose, setOrderPurpose] = useState<string>("week-on-week")
  const [orderType, setOrderType] = useState<string>("regular")
  const [advancePaymentTaken, setAdvancePaymentTaken] = useState<string>("NO")
  // Set DO Date to today's date by default
  const [soDate, setSoDate] = useState<string>(new Date().toISOString().split("T")[0])
  const [customerName, setCustomerName] = useState<string>("")
  // Customer master Add / Edit dialog launched from the Customer Name dropdown
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false)
  const [editingCustomer, setEditingCustomer] = useState<any | null>(null)
  const [customerListReloadToken, setCustomerListReloadToken] = useState(0)
  const [gst, setGst] = useState<string>("") // New state for GST
  const [contactPerson, setContactPerson] = useState<string>("")
  const [whatsappNo, setWhatsappNo] = useState<string>("")
  const [whatsappNoError, setWhatsappNoError] = useState<string>("")
  const [customerAddress, setCustomerAddress] = useState<string>("")
  const [deliveryAddress, setDeliveryAddress] = useState<string>("")
  const [sameAsCustomerAddress, setSameAsCustomerAddress] = useState<boolean>(true)
  const [orderCategory, setOrderCategory] = useState<string>("Sales")
  // Sales Return: the ORIGINAL invoice being returned against, why, and its returnable lines
  const [refInvoiceNo, setRefInvoiceNo] = useState<string>("")
  const [returnReason, setReturnReason] = useState<string>("")
  const [returnLines, setReturnLines] = useState<any[]>([])
  // Sales Return with an original invoice picked: through / transport type come from the original order and are read-only
  const salesReturnLocked = orderCategory === "Sales Return" && !!refInvoiceNo
  // Orders that already passed into Stage 2/3 (MODIFICATION REQ., or saved mid-modification) keep category/type immutable
  // and lock line items when Pre-Approval / Transfer / Return / Split items already exist.
  const hasGateHistory = Boolean(initialOrder?.id && (initialOrder?.has_gate_history || initialOrder?.stage3_status === "Required Modification"))
  const isItemsLockedForOrder = hasGateHistory && (
    orderType === "pre-approval" ||
    orderCategory === "Stock Transfer" ||
    orderCategory === "Sales Return" ||
    (Array.isArray(initialOrder?.items) && initialOrder.items.some((it: any) => (it.origin && it.origin !== "punch") || it.budget_root_id != null))
  )
  const effectiveItemsLocked = salesReturnLocked || isItemsLockedForOrder
  const [isLoadingReturnLines, setIsLoadingReturnLines] = useState(false)
  // Stock Return (Cases I / II): a Stock Transfer sent BACK against the original transfer it came from
  const [isStockReturn, setIsStockReturn] = useState(false)

  // Pre-Approval Products State
  const [preApprovalProducts, setPreApprovalProducts] = useState<PreApprovalProduct[]>([])

  // Current Pre-Approval Input State
  const [currentPreApproval, setCurrentPreApproval] = useState({
    oilType: "Palm Oil",
    ratePer15Kg: "",
    ratePerLtr: ""
  })

  const [brokerName, setBrokerName] = useState<string>("Ashish Motwani")
  const [deliveryDate, setDeliveryDate] = useState<string>("")
  const [deliveryDateError, setDeliveryDateError] = useState<string>("")
  const [startDate, setStartDate] = useState<string>("")
  const [endDate, setEndDate] = useState<string>("")
  const [paymentTerms, setPaymentTerms] = useState<string>("7days")
  const [transportType, setTransportType] = useState<string>("self")
  const [advanceAmount, setAdvanceAmount] = useState<string>("")
  const [futurePeriodDate, setFuturePeriodDate] = useState<string>("") // New state for future period date
  const [orderPunchRemarks, setOrderPunchRemarks] = useState<string>("")
  const [soFile, setSoFile] = useState<File | null>(null)
  const [existingSoUrl, setExistingSoUrl] = useState<string | null>(null)
  const [submittingAction, setSubmittingAction] = useState<"save" | "confirm" | null>(null)
  const isSubmitting = submittingAction !== null
  const [whatsappPopup, setWhatsappPopup] = useState<{ open: boolean; orderNo: string; message: string; isUpdate: boolean }>({
    open: false,
    orderNo: "",
    message: "",
    isUpdate: false,
  })
  const skipCustomerAutofillRef = useRef(false)
  const hydratedOrderIdRef = useRef<number | null>(null)
  const [isDeliveryDatePickerOpen, setIsDeliveryDatePickerOpen] = useState(false)
  const [isFuturePeriodDatePickerOpen, setIsFuturePeriodDatePickerOpen] = useState(false)
  const [salespersonName, setSalespersonName] = useState<string>("")
  const [chargeRows, setChargeRows] = useState<ChargeRow[]>([])

  const { data: gstRateById = {} } = useQuery<Record<string, number>>({
    queryKey: ["lookup-gst-rate-map"],
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const res = await lookupApi.getAll("gst_rate", { page: 1, limit: 1000, all: "true" })
      if (!res?.success) return {}
      const map: Record<string, number> = {}
      ;(res.data?.items || []).forEach((it: any) => {
        const id = it.id ?? it.lookup_id
        const pct = parseFloat(it.rate)
        if (id != null && Number.isFinite(pct)) map[String(id)] = pct
      })
      return map
    },
  })

  const resolveProductGstPercent = (p: ProductItem): number | null => {
    if (p.gstRatePercent != null && Number.isFinite(Number(p.gstRatePercent))) return Number(p.gstRatePercent)
    const sku =
      (p.skuId != null ? skus.find((s: any) => Number(s.id) === Number(p.skuId)) : undefined) ||
      (p.productName ? skuRegistryRef.current[p.productName] : undefined) ||
      (p.productName ? skus.find((s: any) => s.sku_name === p.productName) : undefined)
    if (!sku) return null
    if (sku.gst_rate_percent != null && Number.isFinite(Number(sku.gst_rate_percent))) {
      return Number(sku.gst_rate_percent)
    }
    const gid = sku.gst_rate_id ?? sku.gstRateId
    if (gid != null && gstRateById[String(gid)] != null) {
      return gstRateById[String(gid)]
    }
    return null
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setSoFile(e.target.files[0])
    }
  }

  // Fetch customers, depots, SKUs, and brokers on mount
  useEffect(() => {
    fetchCustomers()
    fetchDepots()
    fetchSkus()
    fetchBrokers()
    fetchSalespersons()
    fetchFormulas()
  }, [])

  useEffect(() => {
    if (initialOrder) return
    const allowedDepos = user?.depo_access?.['Order Punch'] || []
    const banari = allowedDepos.find((d: string) => d.toLowerCase() === "banari")
    setDepoName(banari || (allowedDepos.length > 0 ? allowedDepos[0] : "Banari"))
  }, [user, initialOrder])

  // Hydrate all fields when opening a Saved order via the Modify (pencil) button
  useEffect(() => {
    if (!initialOrder || !initialOrder.id) {
      hydratedOrderIdRef.current = null
      return
    }
    if (hydratedOrderIdRef.current === initialOrder.id) return
    hydratedOrderIdRef.current = initialOrder.id
    skipCustomerAutofillRef.current = true

    setCustomerType(initialOrder.customer_type || "existing")
    setOrderCategory(initialOrder.order_category || "Sales")
    if (initialOrder.depot_name) setDepoName(initialOrder.depot_name)
    setIsBrokerOrder((initialOrder.order_through || "Direct") as OrderThroughType)
    setOrderPurpose(initialOrder.delivery_purpose || "week-on-week")
    setOrderType(initialOrder.order_type || "regular")
    setAdvancePaymentTaken(initialOrder.advance_payment_to_be_taken ? "YES" : "NO")
    setSoDate(initialOrder.party_so_date ? String(initialOrder.party_so_date).split("T")[0] : new Date().toISOString().split("T")[0])
    setGst(initialOrder.gst || "")
    setContactPerson(initialOrder.customer_contact_person_name || "")
    setWhatsappNo(initialOrder.customer_contact_person_whatsapp_no || "")
    setCustomerAddress(dedupeAddressText(initialOrder.customer_address || ""))
    const deliv = dedupeAddressText(initialOrder.customer_delivery_address || initialOrder.customer_address || "")
    setDeliveryAddress(deliv)
    setSameAsCustomerAddress(!initialOrder.customer_delivery_address || initialOrder.customer_delivery_address === initialOrder.customer_address)
    setBrokerName(initialOrder.broker_name || "")
    setSalespersonName(initialOrder.salesperson_name || "")
    setDeliveryDate(initialOrder.delivery_date ? String(initialOrder.delivery_date).split("T")[0] : "")
    setStartDate(initialOrder.start_date ? String(initialOrder.start_date).split("T")[0] : "")
    setEndDate(initialOrder.end_date ? String(initialOrder.end_date).split("T")[0] : "")
    setFuturePeriodDate(initialOrder.future_period_date ? String(initialOrder.future_period_date).split("T")[0] : "")
    setPaymentTerms(initialOrder.payment_terms || "7days")
    setTransportType(initialOrder.type_of_transporting || "self")
    setAdvanceAmount(initialOrder.advance_amount != null ? String(initialOrder.advance_amount) : "")
    setOrderPunchRemarks(initialOrder.order_punch_remarks || "")
    setIsStockReturn(initialOrder.order_category === "Stock Transfer" && Boolean(initialOrder.ref_invoice_no))
    if (initialOrder.order_category === "Sales Return" && initialOrder.ref_invoice_no) {
      pendingAutoRefInvoiceRef.current = initialOrder.ref_invoice_no
    }
    setRefInvoiceNo(initialOrder.ref_invoice_no || "")
    setReturnReason(initialOrder.return_reason || "")
    setExistingSoUrl(initialOrder.upload_so || null)

    if (Array.isArray(initialOrder.charges)) {
      setChargeRows(
        initialOrder.charges.map((c: any) => ({
          key: String(c.id || Math.random().toString(36).slice(2)),
          ledgerId: c.ledger_id != null ? Number(c.ledger_id) : null,
          amount: c.amount != null ? String(c.amount) : "",
        }))
      )
    }

    if (Array.isArray(initialOrder.items) && initialOrder.items.length > 0) {
      const mappedItems: ProductItem[] = initialOrder.items.map((it: any) => {
        const reg = it.sku_name ? skuRegistryRef.current[it.sku_name] : null
        const effectiveRate = it.rate_of_material != null
          ? String(it.rate_of_material)
          : (it.final_rate != null ? String(it.final_rate) : "")
        return {
          id: String(it.id || Math.random().toString(36).slice(2)),
          itemId: it.id != null ? Number(it.id) : undefined,
          skuId: it.sku_id != null ? Number(it.sku_id) : undefined,
          productName: it.sku_name || "",
          uom: it.uom || it.main_uom || reg?.main_uom || "Ltr",
          orderQty: it.order_quantity != null ? String(it.order_quantity) : "",
          altUom: it.alternate_uom || it.sku_alternate_uom || reg?.alternate_uom || "Kg",
          altQty: it.alternate_qty_kg != null ? String(it.alternate_qty_kg) : "",
          rate: effectiveRate,
          ratePer15Kg: it.rate_per_15kg != null ? String(it.rate_per_15kg) : "",
          ratePerLtr: it.rate_per_ltr != null ? String(it.rate_per_ltr) : "",
          oilType: it.oil_type || "",
          skuWeight: it.sku_weight != null ? String(it.sku_weight) : (reg?.sku_weight != null ? String(reg.sku_weight) : ""),
          nosPerMainUom: it.nos_per_main_uom != null ? String(it.nos_per_main_uom) : (reg?.nos_per_main_uom != null ? String(reg.nos_per_main_uom) : ""),
          gstRatePercent: it.gst_rate_percent != null && Number.isFinite(Number(it.gst_rate_percent))
            ? Number(it.gst_rate_percent)
            : (reg?.gst_rate_percent != null && Number.isFinite(Number(reg.gst_rate_percent)) ? Number(reg.gst_rate_percent) : null),
        }
      })
      setProducts(mappedItems)

      if (initialOrder.order_type === "pre-approval") {
        const seenOil = new Set<string>()
        const papList: PreApprovalProduct[] = []
        for (const it of initialOrder.items) {
          const ot = (it.oil_type || "").trim()
          if (!ot || seenOil.has(ot.toLowerCase())) continue
          seenOil.add(ot.toLowerCase())
          papList.push({
            id: Math.random().toString(36).slice(2),
            oilType: ot,
            ratePer15Kg: it.rate_per_15kg != null ? String(it.rate_per_15kg) : "",
            ratePerLtr: it.rate_per_ltr != null ? String(it.rate_per_ltr) : "",
          })
        }
        setPreApprovalProducts(papList)
      }
    }

    if (initialOrder.customer_id) {
      const existing = customers.find((c: any) => c.id === initialOrder.customer_id)
      if (existing) {
        skipCustomerAutofillRef.current = true
        setCustomerName(`${existing.customer_name}|${existing.gstin || ""}|${existing.id}`)
      } else {
        if (initialOrder.customer_name) {
          skipCustomerAutofillRef.current = true
          setCustomerName(`${initialOrder.customer_name}|${initialOrder.gst || ""}|${initialOrder.customer_id}`)
        }
        customerApi.getById(initialOrder.customer_id).then((res: any) => {
          const rec = res?.data?.customer || res?.data
          if (rec?.id) {
            setCustomers((prev) => (prev.find((c) => c.id === rec.id) ? prev : [...prev, rec]))
            skipCustomerAutofillRef.current = true
            setCustomerName(`${rec.customer_name}|${rec.gstin || ""}|${rec.id}`)
          }
        }).catch(() => { })
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialOrder])

  // Admins/Super Admins always see every option; other users only see the values
  // granted to them under Settings > Order Punch Field Access. Default is no access.
  const allowedOrderThroughTypes: string[] = isAdmin
    ? ["Direct", "Broker", "Salesperson"]
    : (user?.features?.order_punch_access?.is_order_through || [])
  const allowedBrokerNames: string[] | null = isAdmin
    ? null
    : (user?.features?.order_punch_access?.broker_name || [])
  const allowedSalespersonNames: string[] | null = isAdmin
    ? null
    : (user?.features?.order_punch_access?.salesperson_name || [])
  const allowedOrderTypes: string[] = isAdmin
    ? ["regular", "pre-approval"]
    : (user?.features?.order_punch_access?.order_type || [])
  const allowedOrderCategories: string[] = isAdmin
    ? ["Sales", "Stock Transfer", "Sales Return"]
    : (user?.features?.order_punch_access?.order_category || [])

  useEffect(() => {
    if (isAdmin || !user || initialOrder?.id) return
    if (allowedOrderThroughTypes.length === 0) {
      setOrderThrough("Direct")
    } else if (!allowedOrderThroughTypes.includes(orderThrough)) {
      setOrderThrough(allowedOrderThroughTypes[0] as OrderThroughType)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isAdmin])

  useEffect(() => {
    if (isAdmin || !user || initialOrder?.id || orderThrough !== "Broker" || !allowedBrokerNames) return
    const activeBrokerSet = new Set(
      brokers.filter(b => (b.status || "").toLowerCase() === "active").map(b => (b.salesman_name || "").toLowerCase())
    )
    const activeAllowedBrokerNames = allowedBrokerNames.filter(b => activeBrokerSet.has(b.toLowerCase()))
    if (activeAllowedBrokerNames.length === 0) {
      setBrokerName("")
    } else if (!activeAllowedBrokerNames.some((b: string) => b.toLowerCase() === brokerName.toLowerCase())) {
      setBrokerName(activeAllowedBrokerNames[0])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isAdmin, orderThrough, brokers])

  useEffect(() => {
    if (isAdmin || !user || initialOrder?.id || isBrokerOrder !== "Salesperson" || !allowedSalespersonNames) return
    const activeSalespersonSet = new Set(
      salespersons.filter(s => (s.status || "").toLowerCase() === "active").map(s => (s.salesman_name || "").toLowerCase())
    )
    const activeAllowedSalespersonNames = allowedSalespersonNames.filter(s => activeSalespersonSet.has(s.toLowerCase()))
    if (activeAllowedSalespersonNames.length === 0) {
      setSalespersonName("")
    } else if (!activeAllowedSalespersonNames.some((s: string) => s.toLowerCase() === salespersonName.toLowerCase())) {
      setSalespersonName(activeAllowedSalespersonNames[0])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isAdmin, isBrokerOrder, salespersons])

  useEffect(() => {
    if (isAdmin || !user || initialOrder?.id) return
    if (allowedOrderTypes.length === 0) {
      setOrderType("")
    } else if (!allowedOrderTypes.includes(orderType)) {
      setOrderType(allowedOrderTypes[0])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isAdmin])

  useEffect(() => {
    if (isAdmin || !user || initialOrder?.id) return
    if (allowedOrderCategories.length === 0) {
      setOrderCategory("")
    } else if (!allowedOrderCategories.includes(orderCategory)) {
      setOrderCategory(allowedOrderCategories[0])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isAdmin])

  // Customer Auto-fill Effect
  useEffect(() => {
    if (skipCustomerAutofillRef.current) {
      skipCustomerAutofillRef.current = false
      return
    }
    if (customerType === "existing" && customerName) {
      // Find customer in the fetched list using id first, falling back to name + gstin
      const [name, gstin, idStr] = customerName.split('|')
      const selectedCustomer =
        (idStr ? customers.find(c => String(c.id) === idStr) : undefined) ||
        customers.find(c => c.customer_name === name && (c.gstin || '') === gstin)

      if (selectedCustomer) {
        setGst(selectedCustomer.gstin || "")
        setContactPerson(selectedCustomer.contact_person || "")
        setWhatsappNo(selectedCustomer.contact || "") // Using 'contact' field for WhatsApp

        // Construct full address (print order: line, City, Post, Thana, Sub-District, District, State, Pincode)
        setCustomerAddress(formatAddressForPrint(selectedCustomer))
      }
    } else if (customerType === "new") {
      setGst("")
    }
  }, [customerName, customerType, customers])

  // Pre-Approval Rate Auto-fill Effect
  useEffect(() => {
    if (orderType !== "pre-approval" || conversionFormulas.length === 0 || isItemsLockedForOrder) return;

    let changed = false;
    const newProducts = products.map(p => {
      if (!p.productName) return p;

      const productNameLower = p.productName.toLowerCase();
      let oilTypeVal = "";
      if (productNameLower.includes("palm") || productNameLower.includes("p.o.") || productNameLower.includes(" po ")) oilTypeVal = "Palm Oil";
      else if (productNameLower.includes("rice") || productNameLower.includes("r.o.") || productNameLower.includes(" ro ") || productNameLower.includes("rbo")) oilTypeVal = "Rice Oil";
      else if (productNameLower.includes("soya") || productNameLower.includes("s.o.") || productNameLower.includes(" so ") || productNameLower.includes("sbo")) oilTypeVal = "Soya Oil";

      if (!oilTypeVal) return p;

      const matchedRate = preApprovalProducts.find(pap => pap.oilType.toLowerCase() === oilTypeVal.toLowerCase());
      if (!matchedRate) return p;

      const baseRate15kg = parseFloat(matchedRate.ratePer15Kg) || 0;
      const baseRateLtr = parseFloat(matchedRate.ratePerLtr) || 0;

      const formula = conversionFormulas.find(f => f.child_item_id === p.skuId || f.child_sku_name === p.productName);
      let newRate = p.rate;

      if (formula) {
        const baseName = (formula.base_sku_name || '').toUpperCase();
        const isLtrBase = baseName.includes('1 LTR') || baseName.includes('1LTR');
        const baseRate = isLtrBase ? baseRateLtr : baseRate15kg;

        newRate = baseRate.toString();
        if (formula.steps && formula.steps.length > 0) {
          newRate = forwardEvaluateSteps(baseRate, formula.steps).toString();
        }
      } else {
        // Fallback for base items that don't have a conversion formula
        const nameUpper = p.productName.toUpperCase();
        if (nameUpper.includes("15 KG") || nameUpper.includes("15KG")) {
          newRate = baseRate15kg.toString();
        } else if (nameUpper.includes("1 LTR") || nameUpper.includes("1LTR") || nameUpper.includes("1 LITER")) {
          newRate = baseRateLtr.toString();
        } else {
          return p;
        }
      }

      if (p.rate !== newRate) {
        changed = true;
        return { ...p, rate: newRate };
      }
      return p;
    });

    if (changed) {
      setProducts(newProducts);
    }
  }, [products, preApprovalProducts, orderType, conversionFormulas]);

  // Track which fields are auto-filled from the database
  const selectedCustomerRecord = customerType === "existing" && customerName
    ? (() => {
      const [name, gstin, idStr] = customerName.split('|')
      return (
        (idStr ? customers.find(c => String(c.id) === idStr) : undefined) ||
        customers.find(c => c.customer_name === name && (c.gstin || '') === gstin)
      )
    })()
    : null;

  // ---- Sales Return support -------------------------------------------------------------
  const isSalesReturn = orderCategory === "Sales Return"
  const { data: returnInvoices = [], isFetching: isLoadingReturnInvoices } = useQuery({
    queryKey: ["return-invoices", selectedCustomerRecord?.id],
    enabled: isSalesReturn && !!selectedCustomerRecord?.id,
    queryFn: async () => {
      const res = await returnApi.getReturnableInvoices(selectedCustomerRecord!.id)
      return res.success ? (res.data?.invoices || []) : []
    },
  })
  const { data: returnOptions } = useQuery({
    queryKey: ["return-options"],
    enabled: isSalesReturn || orderCategory === "Stock Transfer",
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const res = await returnApi.getOptions()
      return res.success ? res.data : { reasons: [], dispositions: [] }
    },
  })

  // A different customer / leaving the category clears the chosen invoice (unless deep-link prefill is active).
  useEffect(() => {
    if (isStockReturn) return // stock return picks its own customer from the original transfer
    if (isSalesReturn && selectedCustomerRecord?.id && pendingAutoRefInvoiceRef.current) {
      const inv = pendingAutoRefInvoiceRef.current
      pendingAutoRefInvoiceRef.current = ""
      handleReturnInvoiceSelect(inv)
      return
    }
    setRefInvoiceNo("")
    setReturnLines([])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCustomerRecord?.id, isSalesReturn, isStockReturn])

  useEffect(() => {
    if (pendingReturnDepotIdRef.current && depots.length > 0) {
      const dep = depots.find((d: any) => d.id === pendingReturnDepotIdRef.current)
      if (dep?.depot_name) {
        setDepoName(dep.depot_name)
        pendingReturnDepotIdRef.current = null
      }
    }
  }, [depots])

  useEffect(() => {
    if (orderCategory !== "Stock Transfer" && isStockReturn) setIsStockReturn(false)
  }, [orderCategory, isStockReturn])

  // A return is always a regular order.
  useEffect(() => {
    if (isSalesReturn && orderType !== "regular") setOrderType("regular")
  }, [isSalesReturn, orderType])

  // Deep-link prefill state for Sales Return DO triggered from Stage 13 (Reach Vehicle -> return_to_factory)
  const [sourceReachVehicleId, setSourceReachVehicleId] = useState<number | null>(null)
  const pendingAutoRefInvoiceRef = useRef<string>("")
  const pendingReturnDepotIdRef = useRef<number | null>(null)

  // Allow deep links such as /order-punch?orderCategory=Sales%20Return&refInvoiceNo=...&customerId=...&reachVehicleId=...
  useEffect(() => {
    if (typeof window === "undefined") return
    const params = new URLSearchParams(window.location.search)
    const cat = params.get("orderCategory") || params.get("category")
    if (cat && ["Sales", "Stock Transfer", "Sales Return"].includes(cat)) setOrderCategory(cat)
    const rem = params.get("remarks")
    if (rem) setOrderPunchRemarks(rem)
    if (params.get("stockReturn") === "1") setIsStockReturn(true)
    const rvId = params.get("reachVehicleId")
    if (rvId && /^\d+$/.test(rvId)) setSourceReachVehicleId(parseInt(rvId, 10))
    const depId = params.get("returnDepotId")
    if (depId && /^\d+$/.test(depId)) pendingReturnDepotIdRef.current = parseInt(depId, 10)
    const refInv = params.get("refInvoiceNo")
    if (refInv) pendingAutoRefInvoiceRef.current = refInv
    const custId = params.get("customerId")
    if (custId && /^\d+$/.test(custId)) {
      customerApi.getById(parseInt(custId, 10)).then((res: any) => {
        const rec = res?.data?.customer || res?.data
        if (rec?.id) {
          setCustomers((prev) => (prev.find((c) => c.id === rec.id) ? prev : [...prev, rec]))
          setCustomerName(`${rec.customer_name}|${rec.gstin || ""}|${rec.id}`)
        }
      }).catch(() => { })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---- Stock Return (Cases I / II) --------------------------------------------------------
  const isStockTransferCat = orderCategory === "Stock Transfer"
  const stockReturnActive = isStockTransferCat && isStockReturn
  const { data: depotLookupRes } = useQuery({
    queryKey: ["billing-depot-state", depoName],
    queryFn: () => depotApi.getAll({ search: depoName, all: "true" }),
    enabled: !!depoName,
    staleTime: 10 * 60 * 1000,
  })
  const returningDepotId: number | undefined = (depotLookupRes?.data?.depots || []).find(
    (d: any) => d.depot_name?.toLowerCase() === depoName.toLowerCase(),
  )?.id
  const { data: returnableTransfers = [], isFetching: isLoadingTransfers } = useQuery({
    queryKey: ["stock-return-transfers", returningDepotId],
    enabled: stockReturnActive && !!returningDepotId,
    queryFn: async () => {
      const res = await returnApi.getReturnableTransfers(returningDepotId!)
      return res.success ? (res.data?.transfers || []) : []
    },
  })
  // Changing the returning depot invalidates the picked original.
  useEffect(() => {
    if (stockReturnActive) { setRefInvoiceNo(""); setReturnLines([]) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returningDepotId, stockReturnActive])

  const handleTransferSelect = async (orderNo: string) => {
    setRefInvoiceNo(orderNo)
    const t: any = returnableTransfers.find((x: any) => x.order_no === orderNo)
    if (!t) { setReturnLines([]); return }
    setReturnLines(t.lines)
    const rows = (t.lines as any[]).filter((l) => l.returnable_qty > 0).map((l) => ({
      id: Math.random().toString(36).substr(2, 9),
      skuId: l.sku_id,
      productName: l.sku_name || "",
      uom: l.main_uom || "",
      altUom: l.alternate_uom || "",
      orderQty: String(l.returnable_qty),
      altQty: "",
      rate: "",
      ratePer15Kg: "",
      ratePerLtr: "",
      oilType: "",
      skuWeight: l.sku_weight != null ? String(l.sku_weight) : "",
      nosPerMainUom: l.nos_per_main_uom != null ? String(l.nos_per_main_uom) : "",
    }))
    if (rows.length) setProducts(rows as any)
    // The stock goes back to the depot the original transfer came from - pick that depot's customer record.
    const rc = t.return_customer
    if (rc) {
      try {
        const res = await customerApi.getAll({ search: rc.customer_name, limit: 20 })
        const rec = (res.success ? (res.data.customers || []) : []).find((c: any) => c.id === rc.id)
        if (rec) {
          setCustomers((prev) => (prev.find((c) => c.id === rec.id) ? prev : [...prev, rec]))
          setCustomerName(`${rec.customer_name}|${rec.gstin || ""}|${rec.id}`)
        }
      } catch {
        toast({ title: "Select the receiving depot", description: `Choose ${rc.customer_name} as the customer.`, variant: "destructive" })
      }
    } else {
      toast({ title: "Receiving depot not set up", description: `No customer is linked to ${t.source_depot || "the source depot"}. Set its depot link in the customer master first.`, variant: "destructive" })
    }
  }

  const handleReturnInvoiceSelect = async (invoiceNo: string) => {
    setRefInvoiceNo(invoiceNo)
    if (!invoiceNo || !selectedCustomerRecord?.id) { setReturnLines([]); return }
    try {
      setIsLoadingReturnLines(true)
      const res = await returnApi.getInvoiceLines(selectedCustomerRecord.id, invoiceNo)
      const lines: any[] = res.success ? (res.data?.lines || []) : []
      setReturnLines(lines)
      const rows = lines.filter((l) => l.returnable_qty > 0).map((l) => ({
        id: Math.random().toString(36).substr(2, 9),
        skuId: l.sku_id,
        productName: l.sku_name || "",
        uom: l.main_uom || "",
        altUom: l.alternate_uom || "",
        orderQty: String(l.returnable_qty),
        altQty: "",
        rate: l.rate != null ? String(l.rate) : "",
        ratePer15Kg: l.rate_per_15kg != null ? String(l.rate_per_15kg) : "",
        ratePerLtr: l.rate_per_ltr != null ? String(l.rate_per_ltr) : "",
        oilType: "",
        skuWeight: l.sku_weight != null ? String(l.sku_weight) : "",
        nosPerMainUom: l.nos_per_main_uom != null ? String(l.nos_per_main_uom) : "",
      }))
      if (rows.length) setProducts(rows as any)
    } catch (error) {
      toast({ title: "Error", description: "Could not load the invoice lines", variant: "destructive" })
    } finally {
      setIsLoadingReturnLines(false)
    }
  }

  const isContactPersonAutoFilled = !!(selectedCustomerRecord && selectedCustomerRecord.contact_person);
  const isWhatsappNoAutoFilled = !!(selectedCustomerRecord && selectedCustomerRecord.contact && /^\d{10}$/.test(selectedCustomerRecord.contact));
  const isAddressAutoFilled = !!(selectedCustomerRecord && (
    selectedCustomerRecord.address_line_1 ||
    selectedCustomerRecord.address_line_2 ||
    selectedCustomerRecord.state ||
    selectedCustomerRecord.pincode
  ));

  // Multi-address support (Section 10): a customer's addresses are its default
  // row plus any extra customer_addresses rows - the picker below only appears
  // when there's more than one to choose from.
  const statesById = useStatesMap()
  const [selectedAddressId, setSelectedAddressId] = useState<"default" | number>("default")
  const [selectedDeliveryAddressId, setSelectedDeliveryAddressId] = useState<"default" | number>("default")
  const { addresses: customerAddressOptions, hasMultiple: hasMultipleAddresses } = useCustomerAddresses(selectedCustomerRecord?.id ?? null, statesById)

  useEffect(() => {
    if (!customerAddressOptions.length) {
      setSelectedAddressId("default")
      setSelectedDeliveryAddressId("default")
      return
    }
    if (initialOrder && selectedCustomerRecord?.id === initialOrder.customer_id) {
      const billMatch = initialOrder.billing_address_code
        ? customerAddressOptions.find((a: CustomerAddressOption) => a.addressCode === initialOrder.billing_address_code)
        : undefined
      const shipMatch = initialOrder.delivery_address_code
        ? customerAddressOptions.find((a: CustomerAddressOption) => a.addressCode === initialOrder.delivery_address_code)
        : undefined
      setSelectedAddressId(billMatch ? billMatch.id : "default")
      setSelectedDeliveryAddressId(shipMatch ? shipMatch.id : (billMatch ? billMatch.id : "default"))
    } else {
      setSelectedAddressId("default")
      setSelectedDeliveryAddressId("default")
    }
  }, [selectedCustomerRecord?.id, customerAddressOptions.length])

  useEffect(() => {
    const picked = customerAddressOptions.find((a: CustomerAddressOption) => a.id === selectedAddressId)
    if (picked) setCustomerAddress(formatCustomerAddress(picked))
  }, [selectedAddressId, customerAddressOptions])

  // Week on Week / Future Period Date Logic - Initialize Start Date from DO Date
  useEffect(() => {
    if (orderPurpose === "week-on-week" || orderPurpose === "future-period") {
      // If DO Date (soDate) is set, use it as Start Date; otherwise use today
      if (soDate) {
        setStartDate(soDate)
      } else if (!startDate) {
        setStartDate(new Date().toISOString().split("T")[0])
      }
    }
  }, [orderPurpose, soDate])

  useEffect(() => {
    if (startDate) {
      const start = new Date(startDate)
      const end = new Date(start)
      end.setDate(start.getDate() + 7)
      setEndDate(end.toISOString().split("T")[0])
    }
  }, [startDate])

  // Validate Expected Delivery Date is within Start Date to End Date range
  useEffect(() => {
    if (deliveryDate && startDate && endDate && orderPurpose === "week-on-week") {
      // yyyy-MM-dd strings sort chronologically, and avoid UTC-vs-local midnight drift.
      const show = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`
      if (deliveryDate < startDate || deliveryDate > endDate) {
        setDeliveryDateError(`Pick a date between ${show(startDate)} and ${show(endDate)}`)
      } else {
        setDeliveryDateError("")
      }
    } else {
      setDeliveryDateError("")
    }
  }, [deliveryDate, startDate, endDate, orderPurpose])

  // Same as Customer Address Logic
  useEffect(() => {
    if (sameAsCustomerAddress) {
      setSelectedDeliveryAddressId(selectedAddressId)
      setDeliveryAddress(customerAddress)
    } else if (customerAddressOptions.length > 0) {
      const picked = customerAddressOptions.find((a: CustomerAddressOption) => a.id === selectedDeliveryAddressId) || customerAddressOptions[0]
      if (picked && !deliveryAddress) {
        setSelectedDeliveryAddressId(picked.id)
        setDeliveryAddress(formatCustomerAddress(picked))
      }
    }
  }, [sameAsCustomerAddress, customerAddress, selectedAddressId, customerAddressOptions])

  // Handle Order Category Change Logic
  useEffect(() => {
    if (orderCategory === "Stock Transfer") {
      setIsBrokerOrder("Direct")
    }
  }, [orderCategory])

  // Dynamic validation for WhatsApp number
  useEffect(() => {
    if (!whatsappNo) {
      setWhatsappNoError("")
      return
    }
    const digits = whatsappNo.replace(/\D/g, "")
    if (digits.length !== 10) {
      setWhatsappNoError("WhatsApp number must be exactly 10 digits")
    } else {
      setWhatsappNoError("")
    }
  }, [whatsappNo])

  const handleOrderSubmit = async (mode: "save" | "confirm") => {
    if (isReadOnly) return // view-only: the form can be opened and looked through, never saved

    const unfinishedCharge = incompleteChargeIndex(chargeRows)
    if (unfinishedCharge !== -1) {
      toast({
        title: "Finish the ledger charge",
        description: `Additional charge ${unfinishedCharge + 1} needs both a ledger and an amount (or remove it).`,
        variant: "destructive",
      })
      return
    }

    // Customer must be selected/entered before anything else
    const enteredCustomerName = customerType === "existing"
      ? (customerName.split('|')[0] || "").trim()
      : customerName.trim()
    if (!enteredCustomerName) {
      toast({
        title: "Customer Required",
        description: "Please select a customer before submitting the order.",
        variant: "destructive",
      })
      return
    }

    // Validate WhatsApp number: min and max 10 digits
    const cleanedWhatsapp = whatsappNo.replace(/\D/g, "")
    if (cleanedWhatsapp.length !== 10) {
      toast({
        title: "Validation Error",
        description: "Customer contact person WhatsApp number must be exactly 10 digits.",
        variant: "destructive",
      })
      setWhatsappNoError("WhatsApp number must be exactly 10 digits")
      return
    }

    // Validate based on Order Type
    if (orderType === "regular" || orderType === "pre-approval") {
      // For regular and pre-approval, validate products
      const invalidProduct = products.find((p) =>
        !p.productName ||
        !p.orderQty || parseFloat(p.orderQty) <= 0 ||
        (orderCategory !== "Stock Transfer" && (!p.rate || parseFloat(p.rate) <= 0))
      )

      if (depoName && invalidProduct) {
        let errorDesc = "Please fill in product details for all rows."
        if (!invalidProduct.productName) {
          errorDesc = "Please select a product for all rows."
        } else if (!invalidProduct.orderQty || parseFloat(invalidProduct.orderQty) <= 0) {
          errorDesc = `Order Quantity is mandatory and must be greater than 0 for ${invalidProduct.productName || 'the selected product'}.`
        } else if (!invalidProduct.rate || parseFloat(invalidProduct.rate) <= 0) {
          errorDesc = `Rate is mandatory and must be greater than 0 for ${invalidProduct.productName || 'the selected product'}.`
        }

        toast({
          title: "Validation Error",
          description: errorDesc,
          variant: "destructive",
        })
        return
      }
    }

    // Sales Return: original invoice + reason are mandatory and qty can never exceed what is returnable
    if (orderCategory === "Sales Return" && !hasGateHistory) {
      if (!refInvoiceNo) {
        toast({ title: "Original Invoice Required", description: "Select the invoice this return is against.", variant: "destructive" })
        return
      }
      if (!returnReason) {
        toast({ title: "Return Reason Required", description: "Select why the stock is being returned.", variant: "destructive" })
        return
      }
      for (const p of products) {
        const line = returnLines.find((l) => l.sku_id === p.skuId)
        if (!line) {
          toast({ title: "Product Not On Invoice", description: `${p.productName || "A product"} is not on invoice ${refInvoiceNo}.`, variant: "destructive" })
          return
        }
        if (parseFloat(p.orderQty) > line.returnable_qty + 0.0001) {
          toast({ title: "Return Quantity Too High", description: `${p.productName}: only ${line.returnable_qty} is returnable on this invoice.`, variant: "destructive" })
          return
        }
      }
    }

    // Stock Return: original transfer + reason mandatory; qty can never exceed what is returnable
    if (stockReturnActive && !hasGateHistory) {
      if (!refInvoiceNo) {
        toast({ title: "Original Transfer Required", description: "Select the transfer this stock came in on.", variant: "destructive" })
        return
      }
      if (!returnReason) {
        toast({ title: "Return Reason Required", description: "Select why the stock is being returned.", variant: "destructive" })
        return
      }
      for (const p of products) {
        const line = returnLines.find((l) => l.sku_id === p.skuId)
        if (!line) {
          toast({ title: "Product Not In Transfer", description: `${p.productName || "A product"} was not part of transfer ${refInvoiceNo}.`, variant: "destructive" })
          return
        }
        if (parseFloat(p.orderQty) > line.returnable_qty + 0.0001) {
          toast({ title: "Return Quantity Too High", description: `${p.productName}: only ${line.returnable_qty} is returnable.`, variant: "destructive" })
          return
        }
      }
    }

    // Validate dates based on orderPurpose
    if (orderPurpose === "future-period" || orderPurpose === "week-on-week") {
      if (!startDate) {
        toast({
          title: "Validation Error",
          description: "Please select a start date.",
          variant: "destructive",
        })
        return
      }

      if (orderPurpose === "week-on-week" && !deliveryDate) {
        toast({
          title: "Validation Error",
          description: "Please select an expected delivery date.",
          variant: "destructive",
        })
        return
      }

      if (orderPurpose === "future-period" && !futurePeriodDate) {
        toast({
          title: "Validation Error",
          description: "Please select a future period date.",
          variant: "destructive",
        })
        return
      }
    }

    if (!orderType) {
      toast({
        title: "Validation Error",
        description: "Please select an order type.",
        variant: "destructive",
      })
      return
    }

    if (mode === "confirm" && orderCategory !== "Sales Return" && (orderType === "regular" || orderType === "pre-approval") && gstSummary.missingGstRate) {
      toast({
        title: "GST Rate Not Set In SKU Master",
        description: `GST rate not set for ${gstSummary.missingProducts.join(", ")} in the SKU master. Set it there first - the tax summary and the amount cannot be calculated without it.`,
        variant: "destructive",
      })
      return
    }

    setSubmittingAction(mode)

    try {
      let uploadedSoUrl: string | null = existingSoUrl

      // Upload SO Copy if selected
      if (soFile) {
        try {
          const uploadResponse = await orderApi.uploadFile(soFile)
          if (uploadResponse.success) {
            uploadedSoUrl = uploadResponse.data.url
          }
        } catch (uploadError: any) {
          console.error('Error uploading SO copy:', uploadError)
          toast({
            title: "Upload Error",
            description: `Failed to upload SO copy (${extractErrorMessage(uploadError)}). Order will be submitted without it.`,
            variant: "destructive",
          })
        }
      }

      // Prepare data for backend API
      const customerNameValue = customerType === "existing" ? customerName.split('|')[0] : customerName

      // v2 requires a real customer FK - a "new" (not-yet-in-master) customer
      // has no id to send. Master-data self-serve creation isn't migrated yet,
      // so block here rather than silently submitting an unresolvable order.
      if (!selectedCustomerRecord) {
        setSubmittingAction(null)
        toast({
          title: "Customer Not Found In Master Data",
          description: customerType === "new"
            ? "This v2 build requires selecting an existing customer from master data - on-the-fly new-customer creation isn't migrated yet."
            : "Could not resolve the selected customer to a master record. Please re-select it from the list.",
          variant: "destructive",
        })
        return
      }

      const selectedBrokerRecord = isBrokerOrder === "Broker"
        ? brokers.find((b: any) => (b.salesman_name || "").toLowerCase() === (brokerName || "").toLowerCase())
        : null
      const selectedSalespersonRecord = isBrokerOrder === "Salesperson"
        ? salespersons.find((s: any) => (s.salesman_name || "").toLowerCase() === (salespersonName || "").toLowerCase())
        : null

      const selectedBillOpt = customerAddressOptions.find((a: CustomerAddressOption) => a.id === selectedAddressId)
      const effectiveDelivId = sameAsCustomerAddress ? selectedAddressId : selectedDeliveryAddressId
      const selectedDelivOpt = customerAddressOptions.find((a: CustomerAddressOption) => a.id === effectiveDelivId)
      const fallbackPrimaryCode = (selectedCustomerRecord as any)?.primary_address_code || (selectedCustomerRecord?.customer_id ? `${selectedCustomerRecord.customer_id}/P101` : null)
      const billingAddressCode = selectedBillOpt?.addressCode || (selectedAddressId === "default" ? fallbackPrimaryCode : null)
      const deliveryAddressCode = sameAsCustomerAddress
        ? billingAddressCode
        : (selectedDelivOpt?.addressCode || (effectiveDelivId === "default" ? fallbackPrimaryCode : null))

      // Prepare common order data (v2 schema: real FK ids, not name strings)
      const orderData: any = {
        customerId: selectedCustomerRecord.id,
        depotId: billingDepot?.id ?? initialOrder?.depot_id ?? null,
        brokerId: selectedBrokerRecord?.id ?? null,
        salespersonId: selectedSalespersonRecord?.id ?? null,
        orderType: orderType,
        customerType: customerType,
        deliveryPurpose: orderPurpose,
        startDate: startDate || null,
        endDate: endDate || null,
        deliveryDate: deliveryDate || null,
        partySoDate: soDate || null,
        customerContactPersonName: contactPerson || null,
        customerContactPersonWhatsappNo: whatsappNo || null,
        customerAddress: customerAddress || null,
        customerDeliveryAddress: (sameAsCustomerAddress ? customerAddress : deliveryAddress) || null,
        billingAddressCode,
        deliveryAddressCode,
        paymentTerms: paymentTerms || null,
        advancePaymentToBeTaken: advancePaymentTaken === "YES",
        advanceAmount: advanceAmount ? parseFloat(advanceAmount) : null,
        orderThrough: isBrokerOrder,
        typeOfTransporting: transportType || null,
        orderPunchRemarks: orderPunchRemarks || null,
        futurePeriodDate: futurePeriodDate || null,
        uploadSo: uploadedSoUrl,
        userId: user?.id || null,
        orderCategory: orderCategory,
        gst: gst || null,
        charges: validCharges(chargeRows).map((r) => ({ ledgerId: r.ledgerId as number, amount: parseFloat(r.amount) })),
        ...(orderCategory === "Sales Return" || stockReturnActive ? { refInvoiceNo, returnReason, ...(sourceReachVehicleId != null ? { sourceReachVehicleId } : {}) } : {}),
      }

      // Add items array for backend (for regular and pre-approval order types)
      if ((orderType === "regular" || orderType === "pre-approval") && products.length > 0) {
        const missingRateProducts: string[] = []
        const missingSkuProducts: string[] = []
        orderData.items = products.map(p => {
          let rate15kg = p.ratePer15Kg ? parseFloat(p.ratePer15Kg) : null
          let rateLtr = p.ratePerLtr ? parseFloat(p.ratePerLtr) : null
          let oilTypeVal = ""

          if (!p.skuId) {
            missingSkuProducts.push(p.productName || "Unnamed product")
          }

          // For pre-approval, pick from the preApprovalProducts list based on detected oil type
          if (orderType === "pre-approval") {
            const productNameLower = (p.productName || "").toLowerCase()
            let matchedRate = null

            // Robust auto-detection of oil type from product name
            if (productNameLower.includes("palm") || productNameLower.includes("p.o.") || productNameLower.includes(" po ")) {
              oilTypeVal = "Palm Oil"
            } else if (productNameLower.includes("rice") || productNameLower.includes("r.o.") || productNameLower.includes(" ro ") || productNameLower.includes("rbo")) {
              oilTypeVal = "Rice Oil"
            } else if (productNameLower.includes("soya") || productNameLower.includes("s.o.") || productNameLower.includes(" so ") || productNameLower.includes("sbo")) {
              oilTypeVal = "Soya Oil"
            }

            if (oilTypeVal) {
              matchedRate = preApprovalProducts.find(pap => pap.oilType.toLowerCase() === oilTypeVal.toLowerCase())
            }

            if (matchedRate) {
              rate15kg = matchedRate.ratePer15Kg ? parseFloat(matchedRate.ratePer15Kg) : rate15kg
              rateLtr = matchedRate.ratePerLtr ? parseFloat(matchedRate.ratePerLtr) : rateLtr
            }
          }

          // Pre-approval: flag products whose detected oil type has no matching rate (skip when Stage 2 rates are already locked)
          if (orderType === "pre-approval" && !isItemsLockedForOrder && (rate15kg == null || rateLtr == null)) {
            missingRateProducts.push(oilTypeVal || p.productName || "Unnamed product")
          }

          return {
            ...(p.itemId ? { id: p.itemId } : {}),
            skuId: p.skuId ?? null,
            uom: p.uom || "Ltr",
            orderQuantity: p.orderQty ? parseFloat(p.orderQty) : null,
            rateOfMaterial: p.rate ? parseFloat(p.rate) : null,
            ratePer15kg: rate15kg,
            ratePerLtr: rateLtr,
            oilType: oilTypeVal,
            alternateUom: p.altUom || "Kg",
            alternateQtyKg: p.altQty ? parseFloat(p.altQty) : null,
          }
        })

        // v2 requires a real SKU FK - a free-typed product name that was never
        // selected from the dropdown has no id to send.
        if (missingSkuProducts.length > 0) {
          setSubmittingAction(null)
          toast({
            title: "Product Not Selected From List",
            description: `Select these products from the dropdown (not typed manually) so they resolve to a master SKU: ${[...new Set(missingSkuProducts)].join(", ")}.`,
            variant: "destructive",
          })
          return
        }

        // Block submission if any pre-approval product is missing its rate,
        // otherwise it would save null and show blank in the WhatsApp message
        if (missingRateProducts.length > 0) {
          setSubmittingAction(null)
          toast({
            title: "Missing Pre-Approval Rate",
            description: `No Pre-Approval rate found for: ${[...new Set(missingRateProducts)].join(", ")}. Add the matching oil-type rate in the Pre-Approval section before submitting.`,
            variant: "destructive",
          })
          return
        }
      }

      // Call backend API (v2 schema):
      // - Editing an existing Saved order -> PUT /orders/saved/:id (confirm: mode === "confirm")
      // - Creating a new order -> POST /orders (isSaved: mode === "save")
      const isEditingSaved = Boolean(initialOrder?.id)
      const response = isEditingSaved
        ? await orderApi.updateSaved(initialOrder.id, { ...orderData, confirm: mode === "confirm" })
        : await orderApi.create({ ...orderData, isSaved: mode === "save" })

      if (response.success) {
        const backendOrderNo = response.data.order.orderNo

        if (mode === "save") {
          onSaved?.(backendOrderNo)
          toast({
            title: isEditingSaved ? "Saved Order Updated" : "Order Saved",
            description: `${backendOrderNo} saved in Order Punch (not yet sent for approval).`,
          })

          const pickedStateShortName = pickedShipAddress?.stateName
            ? Array.from(statesById.values()).find(
                (s) => s.name.toLowerCase() === pickedShipAddress.stateName!.toLowerCase()
              )?.shortName
            : null
          const stateShortName =
            pickedStateShortName ||
            (selectedCustomerRecord?.state_id ? statesById.get(selectedCustomerRecord.state_id)?.shortName : null) ||
            initialOrder?.customer_state_short_name ||
            ""
          const city =
            pickedShipAddress?.city ||
            selectedCustomerRecord?.city ||
            initialOrder?.customer_city ||
            ""

          const waMessage = buildOrderWhatsAppMessage({
            doDate: soDate,
            orderNo: backendOrderNo,
            customerCode: selectedCustomerRecord?.customer_code || initialOrder?.customer_code || "",
            customerName: customerNameValue,
            city,
            stateShortName,
            depotName: billingDepot?.depot_name || depoName || initialOrder?.depot_name || "",
            orderThrough: isBrokerOrder,
            brokerName,
            salespersonName,
            items: products.map((p) => {
              const reg = skuRegistryRef.current[p.productName]
              return {
                skuCode: reg?.sku_code || "",
                skuName: p.productName,
                qty: p.orderQty || "0",
                mainUom: p.uom || reg?.main_uom || "UOM",
                rate: p.rate || p.ratePer15Kg || p.ratePerLtr || "0",
              }
            }),
          })

          setWhatsappPopup({
            open: true,
            orderNo: backendOrderNo,
            message: waMessage,
            isUpdate: isEditingSaved,
          })
          return
        }

        // Prepare order entry for localStorage (for compatibility in existing workflow)
        const orderEntry = {
          doNumber: backendOrderNo, // Use backend-generated order number
          customerType,
          depoName,
          isBrokerOrder,
          orderPurpose,
          orderType: orderType as "regular" | "pre-approval",
          advancePaymentTaken,
          soNumber: backendOrderNo, // Use generated order number
          soDate,
          customerName: customerNameValue,
          contactPerson,
          whatsappNo,
          customerAddress,
          deliveryAddress,
          brokerName,
          salespersonName,
          deliveryDate,
          startDate,
          endDate,
          paymentTerms,
          transportType,
          orderPunchRemarks,
          advanceAmount,
          products: products.map(p => ({
            ...p,
            uom: p.uom || "Ltr",
            altUom: p.altUom || "Kg"
          })),
          preApprovalProducts,
          orderCategory,
          stage: orderType === "regular" ? "Approval Of Order" : "Pre-Approval",
          status: "Pending" as const,
          timestamp: new Date().toISOString()
        }

        // Keep legacy keys for compatibility with current workflow stages
        localStorage.setItem("orderData", JSON.stringify(orderEntry))
        if (orderType === "regular") {
          localStorage.setItem("commitmentReviewData", JSON.stringify({ orderData: orderEntry }))
        }

        // Show success message with prominently displayed order number
        toast({
          title: "✅ Order Confirmed Successfully!",
          description: `Order Number: ${backendOrderNo.replace(/[A-Z]$/i, '')} — this order has been sent for approval.`,
        })

        resetForm()
        onSuccess?.(backendOrderNo)
      }

    } catch (error: any) {
      let errorMessage = error.message || "Failed to save order to database. Please try again."

      // Surface a specific field-level message if the backend returned one
      if (Array.isArray(error?.errors) && error.errors.length > 0 && error.errors[0]?.message) {
        errorMessage = error.errors[0].message
      }

      if (errorMessage.includes("too long for type character varying")) {
        errorMessage = "One or more fields exceed maximum length. Check: WhatsApp number (max 20 chars), Payment Terms, Transport Type."
      }

      toast({
        title: "Error Saving Order",
        description: errorMessage,
        variant: "destructive",
      })
    } finally {
      setSubmittingAction(null)
    }
  }

  const addProduct = () => {
    setProducts([
      ...products,
      { id: Math.random().toString(36).substr(2, 9), productName: "", uom: "", orderQty: "", altUom: "", altQty: "", rate: "", ratePer15Kg: "", ratePerLtr: "", oilType: "", skuWeight: "", nosPerMainUom: "" },
    ])
  }

  const removeProduct = (id: string) => {
    if (products.length > 1) {
      setProducts(products.filter((p) => p.id !== id))
    } else {
      // If only 1 product row exists, reset its values
      setProducts([
        { id, productName: "", uom: "", orderQty: "", altUom: "", altQty: "", rate: "", ratePer15Kg: "", ratePerLtr: "", oilType: "", skuWeight: "", nosPerMainUom: "" }
      ])
    }
  }

  const updateProduct = (id: string, field: keyof ProductItem, value: string) => {
    setProducts((prevProducts) =>
      prevProducts.map((p) => {
        if (p.id !== id) return p;
        return { ...p, [field]: value };
      })
    );
  }

  // Handle product selection and auto-fill UOM fields
  const handleProductSelect = (productId: string, skuName: string, skuData?: any) => {
    if (!skuName) {
      setProducts((prevProducts) =>
        prevProducts.map((p) => {
          if (p.id !== productId) return p;
          return {
            ...p,
            skuId: undefined,
            productName: "",
            uom: "",
            altUom: "",
            orderQty: "",
            rate: "",
            ratePer15Kg: "",
            ratePerLtr: "",
            oilType: "",
            skuWeight: "",
            nosPerMainUom: "",
            gstRatePercent: null,
          };
        })
      );
      return;
    }

    const selectedSku = skuData || skuRegistryRef.current[skuName] || skus.find((sku) => sku.sku_name === skuName)

    if (selectedSku) {
      setProducts((prevProducts) =>
        prevProducts.map((p) => {
          if (p.id !== productId) return p;
          return {
            ...p,
            skuId: selectedSku.id,
            productName: selectedSku.sku_name,
            uom: selectedSku.main_uom || "",
            altUom: selectedSku.alternate_uom || "",
            skuWeight: selectedSku.sku_weight != null ? String(selectedSku.sku_weight) : "",
            nosPerMainUom: selectedSku.nos_per_main_uom != null ? String(selectedSku.nos_per_main_uom) : "",
            gstRatePercent: selectedSku.gst_rate_percent != null && Number.isFinite(Number(selectedSku.gst_rate_percent))
              ? Number(selectedSku.gst_rate_percent)
              : (selectedSku.gst_rate_id != null && gstRateById[String(selectedSku.gst_rate_id)] != null
                ? gstRateById[String(selectedSku.gst_rate_id)]
                : null),
          };
        })
      );
    } else {
      updateProduct(productId, "productName", skuName)
    }
  }

  // Pre-Approval Product Helpers
  const addPreApprovalProduct = () => {
    if (!currentPreApproval.ratePer15Kg || !currentPreApproval.ratePerLtr) {
      toast({
        title: "Validation Error",
        description: "Both 15 KG and 1 LTR rates are mandatory for Pre-Approval orders.",
        variant: "destructive",
      })
      return
    }

    // Row Limit: maximum 3 items
    if (preApprovalProducts.length >= 3) {
      toast({
        title: "Limit Reached",
        description: "You can add a maximum of 3 oil types (Palm, Rice, and Soya Oil).",
        variant: "destructive",
      })
      return
    }

    // Duplicate Check: ensure same oil type isn't added twice
    if (preApprovalProducts.some(p => p.oilType === currentPreApproval.oilType)) {
      toast({
        title: "Duplicate Entry",
        description: "Rates for this oil type have already been added. Select a different oil type or edit the existing row.",
        variant: "destructive",
      })
      return
    }

    setPreApprovalProducts([
      ...preApprovalProducts,
      {
        id: Math.random().toString(36).substr(2, 9),
        oilType: currentPreApproval.oilType,
        ratePer15Kg: currentPreApproval.ratePer15Kg,
        ratePerLtr: currentPreApproval.ratePerLtr,
      },
    ])

    // Reset current input
    setCurrentPreApproval({
      ...currentPreApproval,
      ratePer15Kg: "",
      ratePerLtr: ""
    })
  }

  const removePreApprovalProduct = (id: string) => {
    setPreApprovalProducts(preApprovalProducts.filter((p) => p.id !== id))
  }

  const updatePreApprovalProduct = (id: string, field: keyof PreApprovalProduct, value: string) => {
    setPreApprovalProducts((prevProducts) =>
      prevProducts.map((p) => {
        if (p.id !== id) return p;
        return { ...p, [field]: value };
      })
    );
  }

  const resetForm = () => {
    setCustomerType("existing")
    setOrderCategory("Sales")
    const allowedDepos = user?.depo_access?.['Order Punch'] || []
    const banari = allowedDepos.find((d: string) => d.toLowerCase() === "banari")
    setDepoName(banari || (allowedDepos.length > 0 ? allowedDepos[0] : "Banari"))
    setIsBrokerOrder("Direct")
    setOrderPurpose("week-on-week")
    setOrderType("regular")
    setAdvancePaymentTaken("NO")
    setSoDate(new Date().toISOString().split("T")[0])
    setCustomerName("")
    setGst("")
    setContactPerson("")
    setWhatsappNo("")
    setWhatsappNoError("")
    setCustomerAddress("")
    setDeliveryAddress("")
    setSameAsCustomerAddress(true)
    setSelectedAddressId("default")
    setSelectedDeliveryAddressId("default")
    setPreApprovalProducts([])
    setCurrentPreApproval({
      oilType: "Palm Oil",
      ratePer15Kg: "",
      ratePerLtr: ""
    })
    setBrokerName("Ashish Motwani")
    setDeliveryDate("")
    setStartDate("")
    setEndDate("")
    setPaymentTerms("7days")
    setTransportType("self")
    setAdvanceAmount("")
    setFuturePeriodDate("")
    setOrderPunchRemarks("")
    setChargeRows([])
    setSoFile(null)
    setExistingSoUrl(null)
    hydratedOrderIdRef.current = null
    const fileInput = document.getElementById("soFile") as HTMLInputElement
    if (fileInput) fileInput.value = ""
    setProducts([{ id: Math.random().toString(36).substr(2, 9), productName: "", uom: "", orderQty: "", altUom: "", altQty: "", rate: "", ratePer15Kg: "", ratePerLtr: "", oilType: "", skuWeight: "", nosPerMainUom: "" }])
  }

  // Company/billing state comes from the DEPOT master record's own address (state field)
  const { data: billingRes } = useQuery({
    queryKey: ['billing-depot-state', depoName],
    queryFn: () => depotApi.getAll({ search: depoName, all: "true" }),
    enabled: !!depoName,
    staleTime: 10 * 60 * 1000,
  })
  const billingDepots: any[] = billingRes?.data?.depots || []
  const billingDepot = billingDepots.find((d: any) =>
    d.depot_name?.toLowerCase() === depoName.toLowerCase()
  ) || billingDepots[0]
  const billingState = resolveStateName(billingDepot, statesById)

  // Customer/shipping state comes from the customer's billing address (customerAddress)
  // Customer / ship-to state comes from the MASTER: the selected saved address (the default one is the
  // customer master's own state), falling back to the customer record - never parsed from free text.
  const effectiveShipAddressId = sameAsCustomerAddress ? selectedAddressId : selectedDeliveryAddressId
  const pickedShipAddress = customerAddressOptions.find((a: CustomerAddressOption) => a.id === effectiveShipAddressId)
  const shippingState = pickedShipAddress?.stateName || resolveStateName(selectedCustomerRecord, statesById)

  // Same / Other State comes only from the masters; null (a state is missing) means nothing is assumed.
  const gstSupplyType = gstSupplyTypeOf(billingState, shippingState)
  // Nothing to detect yet (no customer / depot picked) is not a master-data problem.
  const gstWaitingFor = !(selectedCustomerRecord) ? "customer" : !(depoName) ? "depot" : null

  console.log("[GST DEBUG] depoName:", depoName, "| billingDepot:", billingDepot?.depot_name, "| billingState:", billingState, "| shippingState:", shippingState, "| gstSupplyType:", gstSupplyType)

  const ledgerChargesTotal = chargesTotal(chargeRows)
  const gstSummary = calcOrderItemsGstSummary(
    products.map((p) => ({
      productName: p.productName,
      skuId: p.skuId ?? null,
      rate: parseFloat(p.rate) || 0,
      nosPerMainUom: parseFloat(p.nosPerMainUom) || 0,
      qty: parseFloat(p.orderQty) || 0,
      gstRatePercent: resolveProductGstPercent(p),
    })),
    ledgerChargesTotal,
    gstSupplyType,
  )
  const {
    missingProducts,
    missingGstRate,
    distinctRates,
    uniformRate,
    taxableWithCharges,
    orderCgst,
    orderSgst,
    orderIgst,
    orderRoundedTotal,
    orderRoundOff,
  } = gstSummary
  const halfRate = uniformRate != null ? uniformRate / 2 : 0

  return (
    <>
      <form onSubmit={(e) => { e.preventDefault(); handleOrderSubmit("confirm") }} className="space-y-6" suppressHydrationWarning>
        {isReadOnly && <ViewOnlyNotice>View only: you can fill in this form to look around, but it cannot be saved and customers cannot be added or edited.</ViewOnlyNotice>}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="soDate">DO Date</Label>
            <Input id="soDate" type="date" value={soDate} onChange={(e) => setSoDate(e.target.value)} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="orderCategory">ORDER CATEGORY</Label>
            <Select value={orderCategory} onValueChange={setOrderCategory} disabled={hasGateHistory}>
              <SelectTrigger id="orderCategory">
                <SelectValue placeholder="Select Category" />
              </SelectTrigger>
              <SelectContent>
                {allowedOrderCategories.includes("Sales") && (
                  <SelectItem value="Sales">Sales</SelectItem>
                )}
                {allowedOrderCategories.includes("Stock Transfer") && (
                  <SelectItem value="Stock Transfer">Stock Transfer</SelectItem>
                )}
                {allowedOrderCategories.includes("Sales Return") && (
                  <SelectItem value="Sales Return">Sales Return</SelectItem>
                )}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="orderPurpose">ORDER TYPE (DELIVERY PURPOSE)</Label>
            <Select value={orderPurpose} onValueChange={setOrderPurpose}>
              <SelectTrigger id="orderPurpose">
                <SelectValue placeholder="Select purpose" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="week-on-week">Week On Week</SelectItem>
                <SelectItem value="future-period">Future Period</SelectItem>
              </SelectContent>
            </Select>
          </div>


          <div className="space-y-2">
            <Label htmlFor="orderType">ORDER TYPE</Label>
            <Select value={orderType} onValueChange={setOrderType} disabled={hasGateHistory}>
              <SelectTrigger id="orderType">
                <SelectValue placeholder="Select type" />
              </SelectTrigger>
              <SelectContent>
                {allowedOrderTypes.includes("regular") && (
                  <SelectItem value="regular">Regular</SelectItem>
                )}
                {allowedOrderTypes.includes("pre-approval") && (
                  <SelectItem value="pre-approval">Pre-Approval</SelectItem>
                )}
              </SelectContent>
            </Select>
            {orderType === "regular" && (
              <p className="text-xs text-blue-600 mt-1">
                ℹ️ Regular orders will skip Pre-Approval and go directly to Approval Of Order
              </p>
            )}
          </div>

          {(orderPurpose === "week-on-week" || orderPurpose === "future-period") && (
            <>
              <div className="space-y-2">
                <Label htmlFor="startDate">Start Date</Label>
                <Input
                  id="startDate"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="endDate">End Date</Label>
                <Input
                  id="endDate"
                  type="date"
                  value={endDate}
                  readOnly
                  className="bg-muted"
                />
              </div>
              {orderPurpose === "week-on-week" && (
                <div className="space-y-2">
                  <Label htmlFor="deliveryDate">Expected Delivery Date</Label>
                  <Input
                    id="deliveryDate"
                    type="date"
                    value={deliveryDate}
                    min={startDate || undefined}
                    max={endDate || undefined}
                    onChange={(e) => setDeliveryDate(e.target.value)}
                    className={cn(deliveryDateError && "border-red-500")}
                  />
                  {deliveryDateError && (
                    <p className="text-xs text-red-600 font-medium">{deliveryDateError}</p>
                  )}
                </div>
              )}

              {orderPurpose === "future-period" && (
                <div className="space-y-2">
                  <Label htmlFor="futurePeriodDate">Future Period Date</Label>
                  <Input
                    id="futurePeriodDate"
                    type="date"
                    value={futurePeriodDate}
                    onChange={(e) => setFuturePeriodDate(e.target.value)}
                  />
                  <p className="text-xs text-blue-600 mt-1">
                    ℹ️ This date will be saved for future period delivery
                  </p>
                </div>
              )}
              <div className="hidden md:block"></div>
            </>
          )}

          {/* Note for Pre-Approval Orders */}
          {orderType === "pre-approval" && (orderPurpose === "week-on-week" || orderPurpose === "future-period") && (
            <div className="md:col-span-2 p-4 bg-amber-50 border border-amber-200 rounded-lg">
              <p className="text-sm font-semibold text-amber-800 flex items-center gap-2">
                <span className="text-lg">⚠️</span>
                15 KG and 1 Ltr rate is compulsory for Pre-Approval orders
              </p>
            </div>
          )}

          {/* Dispatch From (Depot) is selected BEFORE Customer - the Customer
                  list below is filtered by whichever Godown is picked here. */}
          <div className="space-y-2">
            <Label htmlFor="depoName">Dispatch From (Depo)</Label>
            {isAuthLoading ? (
              <div className="h-9 w-full rounded-md border border-input bg-muted animate-pulse" />
            ) : (
              <AsyncCombobox
                placeholder="Select Depo"
                searchPlaceholder="Search depots..."
                value={depoName}
                onValueChange={handleDepoChange}
                onSelectOption={(opt: any) => {
                  if (opt?.original) {
                    setDepots(prev => {
                      const exists = prev.find(d => d.depot_id === opt.original.depot_id);
                      return exists ? prev : [...prev, opt.original];
                    });
                  }
                }}
                fetchOptions={async (search: string, page: number) => {
                  const res = await depotApi.getAll({ search, page, limit: 20 });
                  let list = res.data.depots || [];
                  const fetchedCount = list.length;
                  const allowedDepos = user?.depo_access?.['Order Punch'] || [];
                  if (allowedDepos.length > 0) {
                    list = list.filter((d: any) =>
                      allowedDepos.some((ad: string) => ad.toLowerCase() === d.depot_name.toLowerCase())
                    );
                  }
                  return {
                    options: list.map((d: any) => ({ value: d.depot_name, label: d.depot_name, original: d })),
                    hasMore: (fetchedCount + (page - 1) * 20) < (res.data.pagination?.total || 0)
                  };
                }}
                className="w-full"
              />
            )}
          </div>

          <div className="space-y-2 hidden">
            <Label htmlFor="customerType">Customer Type</Label>
            <Select value={customerType} onValueChange={setCustomerType}>
              <SelectTrigger id="customerType">
                <SelectValue placeholder="Select type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="existing">Existing Customer</SelectItem>
                <SelectItem value="new">New Customer</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="customerName">Customer Name</Label>
            {customerType === "existing" ? (
              <AsyncCombobox
                placeholder={!depoName ? "Select a Godown first" : (isLoadingCustomers ? "Loading..." : "Select existing customer")}
                disabled={!depoName}
                searchPlaceholder="Search by name, city, state, GST, mobile or contact person..."
                value={customerName}
                displayLabel={selectedCustomerRecord?.customer_name || (customerType === "existing" && customerName ? customerName.split('|')[0] : "") || initialOrder?.customer_name || ""}
                onValueChange={setCustomerName}
                onSelectOption={(opt: any) => {
                  if (opt?.original) {
                    setCustomers(prev => {
                      const exists = prev.find(c => c.id === opt.original.id);
                      return exists ? prev : [...prev, opt.original];
                    });
                  }
                }}
                fetchOptions={(search: string, page: number) => {
                  const selectedDepot = depots.find(d => d.depot_name === depoName);
                  // Godown-gated: only customers tagged to the selected Godown, filtered
                  // server-side (not by loading every customer and filtering in the browser).
                  return fetchCustomerDropdownOptions(search, page, selectedDepot?.id, 20, { includePending: true })
                }}
                reloadToken={`${customerListReloadToken}:${depots.find(d => d.depot_name === depoName)?.id ?? ""}`}
                fixedPosition
                onBeforeSelect={(opt: any) => {
                  if (customerApprovalState(opt.original || {}) === "pending") {
                    toast({
                      title: "Pending Approval",
                      description: `Customer ${opt.original?.customer_name || ""} is awaiting approver verification and cannot be used yet.`,
                      variant: "destructive",
                    })
                    return false
                  }
                  return true
                }}
                headerAction={(close: () => void) => (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isReadOnly}
                    title={isReadOnly ? "View Only Access" : "Add Customer"}
                    onClick={() => { if (isReadOnly) return; close(); setEditingCustomer(null); setIsCustomerModalOpen(true) }}
                    className="w-full justify-center gap-1.5 h-8 text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-white border-dashed border-slate-300 bg-white"
                  >
                    <Plus className="h-3.5 w-3.5 text-primary" />
                    <span>Add Customer</span>
                  </Button>
                )}
                renderItemAction={(opt: any, close: () => void) => (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {opt.original?.has_pending_edit && !isReadOnly && <WithdrawEditButton item={opt.original} master="customers" />}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      title={isReadOnly ? "View Only Access" : opt.original?.has_pending_edit ? "Edit pending approval - this customer can be edited again once it is approved, rejected or withdrawn" : "Edit / Modify Customer"}
                      disabled={isReadOnly || Boolean(opt.original?.has_pending_edit)}
                      onClick={() => { if (isReadOnly || opt.original?.has_pending_edit) return; close(); setEditingCustomer(opt.original); setIsCustomerModalOpen(true) }}
                      className="h-6 px-2 text-[11px] font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 rounded gap-1"
                    >
                      <Pencil className="h-3 w-3" />
                      <span>Edit</span>
                    </Button>
                  </div>
                )}
              />
            ) : (
              <Input
                id="customerName"
                placeholder="Enter customer name"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
              />
            )}
          </div>

          {/* Only shown once the selected customer actually has more than one
                  saved address (its default row + customer_addresses rows). */}
          {hasMultipleAddresses && (
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="customerAddressSelect">Address</Label>
              <Select clearable={false} value={String(selectedAddressId)} onValueChange={(v) => setSelectedAddressId(v === "default" ? "default" : Number(v))}>
                <SelectTrigger id="customerAddressSelect">
                  <SelectValue placeholder="Select an address" />
                </SelectTrigger>
                <SelectContent>
                  {customerAddressOptions.map((a) => (
                    <SelectItem key={String(a.id)} value={String(a.id)}>{a.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {gst && (
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="gst">GST Number</Label>
              <Input
                id="gst"
                value={gst}
                readOnly
                className="bg-muted font-mono"
              />
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="contactPerson">Customer Contact Person Name <span className="text-red-500">*</span></Label>
            <Input
              id="contactPerson"
              placeholder="Enter name"
              value={contactPerson}
              onChange={(e) => setContactPerson(e.target.value)}
              required
              disabled={isContactPersonAutoFilled}
              className={isContactPersonAutoFilled ? "bg-muted" : ""}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="whatsappNo">Customer Contact Person WhatsApp No.<span className="text-red-500">*</span></Label>
            <Input
              id="whatsappNo"
              placeholder="Enter WhatsApp number"
              value={whatsappNo}
              onChange={(e) => {
                const cleaned = e.target.value.replace(/\D/g, "");
                setWhatsappNo(cleaned);
              }}
              required
              disabled={isWhatsappNoAutoFilled}
              className={cn(
                isWhatsappNoAutoFilled ? "bg-muted" : "",
                whatsappNoError && "border-red-500 focus-visible:ring-red-500"
              )}
            />
            {whatsappNoError && (
              <p className="text-xs text-red-600 font-medium">{whatsappNoError}</p>
            )}
          </div>

          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="customerAddress">Customer Address (Bill To)<span className="text-red-500">*</span></Label>
            <Input
              id="customerAddress"
              placeholder="Enter full address"
              value={customerAddress}
              onChange={(e) => setCustomerAddress(e.target.value)}
              required
              disabled={isAddressAutoFilled}
              className={isAddressAutoFilled ? "bg-muted" : ""}
            />
          </div>

          <div className="space-y-2 md:col-span-2">
            <div className="flex items-center space-x-2 mb-2">
              <Checkbox
                id="sameAsCustomer"
                checked={sameAsCustomerAddress}
                onCheckedChange={(checked) => setSameAsCustomerAddress(checked as boolean)}
              />
              <Label htmlFor="sameAsCustomer" className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
                Same as Customer Address
              </Label>
            </div>
            <Label htmlFor="deliveryAddress">Delivery Address (Ship To)</Label>
            {!sameAsCustomerAddress && customerAddressOptions.length > 0 && (
              <Select
                clearable={false}
                value={String(selectedDeliveryAddressId)}
                onValueChange={(v) => {
                  const nextId = v === "default" ? "default" : Number(v)
                  setSelectedDeliveryAddressId(nextId)
                  const picked = customerAddressOptions.find((a: CustomerAddressOption) => a.id === nextId)
                  if (picked) setDeliveryAddress(formatCustomerAddress(picked))
                }}
              >
                <SelectTrigger id="deliveryAddressSelect">
                  <SelectValue placeholder="Select delivery address" />
                </SelectTrigger>
                <SelectContent>
                  {customerAddressOptions.map((a) => (
                    <SelectItem key={String(a.id)} value={String(a.id)}>{a.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <Input
              id="deliveryAddress"
              placeholder={!sameAsCustomerAddress && customerAddressOptions.length > 0 ? "Select delivery address above" : "Enter delivery address"}
              value={deliveryAddress}
              onChange={(e) => setDeliveryAddress(e.target.value)}
              readOnly={sameAsCustomerAddress || customerAddressOptions.length > 0}
              className={sameAsCustomerAddress || customerAddressOptions.length > 0 ? "bg-muted" : ""}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="advancePayment">Advance Payment to Be Taken</Label>
            <Select value={advancePaymentTaken} onValueChange={setAdvancePaymentTaken}>
              <SelectTrigger id="advancePayment">
                <SelectValue placeholder="Select YES/NO" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="NO">NO</SelectItem>
                <SelectItem value="YES">YES</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {advancePaymentTaken === "YES" && (
            <div className="space-y-2">
              <Label htmlFor="advanceAmount">Advance Amount</Label>
              <Input
                id="advanceAmount"
                type="number"
                placeholder="0.00"
                value={advanceAmount}
                onChange={(e) => setAdvanceAmount(e.target.value)}
              />
            </div>
          )}



          {/* Pre-Approval Rates Section */}
          {orderType === "pre-approval" && (
            <div className="md:col-span-2 space-y-4 p-4 bg-blue-50/50 rounded-lg border border-blue-100">
              <div className="flex flex-col space-y-1">
                <Label className="text-lg font-semibold text-blue-900">Pre-Approval Rates</Label>
                <p className="text-sm text-blue-600">Add 15 KG and 1 LTR rates for different oil types.</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end bg-white p-4 rounded-md shadow-sm border border-blue-100">
                <div className="space-y-2">
                  <Label htmlFor="currentOilType">Oil Type</Label>
                  <Select
                    value={currentPreApproval.oilType}
                    onValueChange={(val) => setCurrentPreApproval(prev => ({ ...prev, oilType: val }))}
                  >
                    <SelectTrigger id="currentOilType">
                      <SelectValue placeholder="Select Oil" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Palm Oil">Palm Oil</SelectItem>
                      <SelectItem value="Rice Oil">Rice Oil</SelectItem>
                      <SelectItem value="Soya Oil">Soya Oil</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="currentRate15Kg">15 KG Rate</Label>
                  <Input
                    id="currentRate15Kg"
                    type="number"
                    value={currentPreApproval.ratePer15Kg}
                    onChange={(e) => setCurrentPreApproval(prev => ({ ...prev, ratePer15Kg: e.target.value }))}
                    placeholder="0.00"
                    className="font-semibold text-green-600"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="currentRateLtr">1 LTR Rate</Label>
                  <Input
                    id="currentRateLtr"
                    type="number"
                    value={currentPreApproval.ratePerLtr}
                    onChange={(e) => setCurrentPreApproval(prev => ({ ...prev, ratePerLtr: e.target.value }))}
                    placeholder="0.00"
                    className="font-semibold text-blue-600"
                  />
                </div>
                <Button
                  type="button"
                  onClick={addPreApprovalProduct}
                  disabled={isReadOnly}
                  className="bg-blue-600 hover:bg-blue-700 text-white font-medium"
                  title={isReadOnly ? "View Only Access" : "Add to List"}
                >
                  <Plus className="h-4 w-4 mr-2" /> Add to List
                </Button>
              </div>

              {preApprovalProducts.length > 0 && (
                <div className="overflow-hidden rounded-md border border-blue-100 bg-white">
                  <Table>
                    <TableHeader className="bg-slate-50 border-b">
                      <TableRow>
                        <TableHead className="px-4">Oil Type</TableHead>
                        <TableHead className="px-4 text-right">15 KG Rate (₹)</TableHead>
                        <TableHead className="px-4 text-right">1 LTR Rate (₹)</TableHead>
                        <TableHead className="w-[50px] px-4"></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {preApprovalProducts.map((p) => (
                        <TableRow key={p.id} className="hover:bg-blue-50/30">
                          <TableCell className="font-medium py-2 px-4">{p.oilType}</TableCell>
                          <TableCell className="font-semibold text-green-600 py-2 px-4 text-right font-mono tabular-nums">{fmtAmount(p.ratePer15Kg || null, 2)}</TableCell>
                          <TableCell className="font-semibold text-blue-600 py-2 px-4 text-right font-mono tabular-nums">{fmtAmount(p.ratePerLtr || null, 2)}</TableCell>
                          <TableCell className="py-2 px-4 text-left">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => removePreApprovalProduct(p.id)}
                              className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          )}

          {/* Stock Return (Cases I / II): send stock back against the original transfer */}
          {isStockTransferCat && (
            <div className="md:col-span-2 space-y-4 rounded-lg border border-sky-200 bg-sky-50/60 p-4">
              <div className="flex items-start gap-3">
                <Checkbox id="isStockReturn" checked={isStockReturn} onCheckedChange={(v) => setIsStockReturn(v === true)} className="mt-1" />
                <div>
                  <Label htmlFor="isStockReturn" className="cursor-pointer text-base font-semibold">This is a Stock Return</Label>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Send stock back to the depot it came from, against the original transfer. Only stock that reached this depot and has not already been returned can be sent back.
                  </p>
                </div>
              </div>
              {stockReturnActive && (
                !depoName ? (
                  <p className="text-sm text-amber-800">Select the depot that is returning the stock under "Dispatch From (Depo)" first.</p>
                ) : (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label>Original Transfer <span className="text-red-500">*</span></Label>
                      <Select value={refInvoiceNo} onValueChange={handleTransferSelect}>
                        <SelectTrigger className="h-10">
                          <SelectValue placeholder={isLoadingTransfers ? "Loading transfers..." : returnableTransfers.length ? "Select the transfer" : "No returnable transfers at this depot"} />
                        </SelectTrigger>
                        <SelectContent>
                          {returnableTransfers.map((t: any) => (
                            <SelectItem key={t.order_no} value={t.order_no}>
                              {t.order_no} · from {t.source_depot || "—"} · {t.date ? new Date(t.date).toLocaleDateString("en-GB") : "—"} · returnable {t.returnable_qty}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>Return Reason <span className="text-red-500">*</span></Label>
                      <Select value={returnReason} onValueChange={setReturnReason}>
                        <SelectTrigger className="h-10"><SelectValue placeholder="Select reason" /></SelectTrigger>
                        <SelectContent>
                          {(returnOptions?.stockReturnReasons || []).map((r: string) => (
                            <SelectItem key={r} value={r}>{r}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )
              )}
              {stockReturnActive && returnLines.length > 0 && (
                <div className="overflow-x-auto rounded-md border bg-white">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr className="bg-slate-100/90 border-b-2 border-slate-300 font-bold text-slate-800">
                        <td className="px-4 py-2 text-left font-black text-slate-900 uppercase tracking-wider text-[11px]">Total ({returnLines.length})</td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums">{fmtNum(returnLines.reduce((a: number, l: any) => a + (Number(l.received_qty) || 0), 0), 3)}</td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums">{fmtNum(returnLines.reduce((a: number, l: any) => a + (Number(l.already_returned_qty) || 0), 0), 3)}</td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums">{fmtNum(returnLines.reduce((a: number, l: any) => a + (Number(l.returnable_qty) || 0), 0), 3)}</td>
                      </tr>
                      <tr>
                        <th className="px-4 py-2 text-left">Product</th>
                        <th className="px-4 py-2 text-right">Received</th>
                        <th className="px-4 py-2 text-right">Already returned</th>
                        <th className="px-4 py-2 text-right">Returnable</th>
                      </tr>
                    </thead>
                    <tbody>
                      {returnLines.map((l: any) => (
                        <tr key={l.sku_id} className="border-t">
                          <td className="px-4 py-2 text-left font-medium">{l.sku_name}</td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums">{fmtNum(l.received_qty, 3)}</td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums">{fmtNum(l.already_returned_qty, 3)}</td>
                          <td className="px-4 py-2 text-right font-semibold font-mono tabular-nums">{fmtNum(l.returnable_qty, 3)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Sales Return: which invoice is being returned, and why */}
          {isSalesReturn && (
            <div className="md:col-span-2 space-y-4 p-4 bg-amber-50/60 rounded-lg border border-amber-200">
              <div>
                <Label className="text-lg font-semibold">Return Against Invoice</Label>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Pick the customer's original invoice. Products load with the quantity still returnable and the original invoice rate.
                </p>
              </div>
              {!selectedCustomerRecord ? (
                <p className="text-sm text-amber-800">Select the customer first to see their invoices.</p>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Original Invoice <span className="text-red-500">*</span></Label>
                    <Select value={refInvoiceNo} onValueChange={handleReturnInvoiceSelect}>
                      <SelectTrigger className="h-10">
                        <SelectValue placeholder={isLoadingReturnInvoices ? "Loading invoices..." : returnInvoices.length ? "Select invoice" : "No returnable invoices"} />
                      </SelectTrigger>
                      <SelectContent>
                        {returnInvoices.map((inv: any) => (
                          <SelectItem key={inv.invoice_no} value={inv.invoice_no}>
                            {inv.invoice_no} · {inv.invoice_date ? new Date(inv.invoice_date).toLocaleDateString("en-GB") : "—"} · amount (₹) {fmtAmount(inv.bill_amount || 0, 2)} · returnable {inv.returnable_qty}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>Return Reason <span className="text-red-500">*</span></Label>
                    <Select value={returnReason} onValueChange={setReturnReason}>
                      <SelectTrigger className="h-10"><SelectValue placeholder="Select reason" /></SelectTrigger>
                      <SelectContent>
                        {(returnOptions?.reasons || []).map((r: string) => (
                          <SelectItem key={r} value={r}>{r}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              )}
              {isLoadingReturnLines && <p className="text-xs text-muted-foreground">Loading invoice lines...</p>}
              {returnLines.length > 0 && (
                <div className="overflow-x-auto rounded-md border bg-white">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr className="bg-slate-100/90 border-b-2 border-slate-300 font-bold text-slate-800">
                        <td className="px-4 py-2 text-left font-black text-slate-900 uppercase tracking-wider text-[11px]">Total ({returnLines.length})</td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums">{fmtNum(returnLines.reduce((a: number, l: any) => a + (Number(l.invoiced_qty) || 0), 0), 3)}</td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums">{fmtNum(returnLines.reduce((a: number, l: any) => a + (Number(l.already_returned_qty) || 0), 0), 3)}</td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums">{fmtNum(returnLines.reduce((a: number, l: any) => a + (Number(l.returnable_qty) || 0), 0), 3)}</td>
                        <td className="px-4 py-2"></td>
                      </tr>
                      <tr>
                        <th className="px-4 py-2 text-left">Product</th>
                        <th className="px-4 py-2 text-right">Invoiced</th>
                        <th className="px-4 py-2 text-right">Already returned</th>
                        <th className="px-4 py-2 text-right">Returnable</th>
                        <th className="px-4 py-2 text-right">Invoice rate (₹)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {returnLines.map((l: any) => (
                        <tr key={l.sku_id} className="border-t">
                          <td className="px-4 py-2 text-left font-medium">{l.sku_name}</td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums">{fmtNum(l.invoiced_qty, 3)}</td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums">{fmtNum(l.already_returned_qty, 3)}</td>
                          <td className="px-4 py-2 text-right font-semibold font-mono tabular-nums">{fmtNum(l.returnable_qty, 3)}</td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums">{fmtAmount(l.rate, 2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Show Product List for both regular and pre-approval */}
          {(orderType === "regular" || orderType === "pre-approval") && (
            <div className="md:col-span-2 space-y-4 p-4 bg-muted/50 rounded-lg border">
              <div className="flex justify-between items-center">
                <Label className="text-lg font-semibold">Product List</Label>
              </div>
              <div className="space-y-4">
                {products.map((product, idx) => (
                  <div key={product.id} className="flex gap-4 items-end p-4 border rounded-lg bg-card shadow-sm relative pt-8">
                    <div className="absolute top-2 left-4 text-[10px] font-bold text-blue-500/80 bg-blue-50 px-2 py-0.5 rounded border border-blue-100 uppercase tracking-widest">
                      Product {idx + 1}
                    </div>
                    <div className="grid grid-cols-2 gap-4 flex-1 md:grid-cols-13">
                      <div className={`space-y-1.5 col-span-2 md:col-span-5`}>
                        <Label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Product Name</Label>
                        {effectiveItemsLocked ? (
                          <Input
                            value={product.productName}
                            readOnly
                            disabled
                            title={salesReturnLocked ? "Taken from the original invoice" : "Line items are locked for this order type"}
                            className="h-10 bg-muted"
                          />
                        ) : (
                          <AsyncCombobox
                            placeholder={isLoadingSkus ? "Loading..." : "Select product"}
                            searchPlaceholder="Search products..."
                            value={product.productName}
                            onValueChange={(val) => handleProductSelect(product.id, val)}
                            onSelectOption={(opt: any) => {
                              if (!opt) {
                                handleProductSelect(product.id, "")
                                return
                              }
                              if (opt.original) {
                                if (opt.original.sku_name) skuRegistryRef.current[opt.original.sku_name] = opt.original
                                setSkus(prev => {
                                  const exists = prev.find(s => s.sku_id === opt.original.sku_id);
                                  return exists ? prev : [...prev, opt.original];
                                });
                                handleProductSelect(product.id, opt.original.sku_name, opt.original)
                              }
                            }}
                            fetchOptions={async (search: string, page: number) => {
                              // Fuzzy search needs the whole list, so filter the SKUs we already
                              // hold locally and page through them; fall back to the server only
                              // if that list hasn't loaded.
                              let list: any[] = skus.length > 0
                                ? skus.filter((s: any) => isActiveSku(s) && fuzzyMatch(search, s.sku_name || ""))
                                : ((await skuApi.getAll({ all: "true" })).data.skuDetails || [])
                                  .filter((s: any) => isActiveSku(s) && fuzzyMatch(search, s.sku_name || ""));

                              // Local filter for pre-approval types if needed
                              if (orderType === "pre-approval" && preApprovalProducts.length > 0) {
                                list = list.filter((s: any) => {
                                  const skuNameLower = s.sku_name.toLowerCase();
                                  return (Array.isArray(preApprovalProducts) ? preApprovalProducts : []).some(pap => {
                                    const oilType = pap.oilType.toLowerCase();
                                    if (oilType.includes("palm")) return skuNameLower.includes("palm") || skuNameLower.includes("p.o.");
                                    if (oilType.includes("rice")) return skuNameLower.includes("rice") || skuNameLower.includes("r.o.") || skuNameLower.includes("rbo");
                                    if (oilType.includes("soya")) return skuNameLower.includes("soya") || skuNameLower.includes("s.o.") || skuNameLower.includes("sbo");
                                    return false;
                                  });
                                });
                              }

                              const pageSize = 20;
                              const slice = list.slice((page - 1) * pageSize, page * pageSize);

                              return {
                                options: slice.map((sku: any) => ({
                                  value: sku.sku_name,
                                  label: sku.sku_name,
                                  original: sku
                                })),
                                hasMore: page * pageSize < list.length
                              };
                            }}
                            className="h-10"
                          />
                        )}
                      </div>

                      <div className="space-y-1.5 col-span-1 md:col-span-2">
                        <Label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">UOM</Label>
                        <Input
                          value={product.uom}
                          onChange={(e) => updateProduct(product.id, "uom", e.target.value)}
                          placeholder="UOM"
                          className="h-10 border-slate-200 focus:border-blue-400 focus:ring-blue-400 bg-muted"
                          readOnly
                        />
                      </div>

                      <div className="space-y-1.5 col-span-1 md:col-span-2">
                        <Label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Order Qty <span className="text-red-500">*</span></Label>
                        <Input
                          type="number"
                          name={`qty-${Math.random().toString(36).substring(7)}`}
                          value={product.orderQty}
                          readOnly={isItemsLockedForOrder}
                          disabled={isItemsLockedForOrder}
                          onChange={(e) => updateProduct(product.id, "orderQty", e.target.value)}
                          placeholder="0"
                          autoComplete="new-password"
                          className={`h-10 border-slate-200 focus:border-blue-400 focus:ring-blue-400 ${isItemsLockedForOrder ? "bg-muted cursor-not-allowed" : "bg-background"}`}
                        />
                      </div>

                      {/* Rate field for both types, but auto-filled for Pre-Approval */}
                      <div className="space-y-1.5 col-span-2 md:col-span-2">
                        <Label className="text-xs font-bold text-muted-foreground uppercase tracking-wider truncate">Rate {orderCategory !== "Stock Transfer" && <span className="text-red-500">*</span>} {orderCategory === "Stock Transfer" && <span className="text-[10px] lowercase">(Optional)</span>}</Label>
                        <Input
                          type="number"
                          name={`rate-${Math.random().toString(36).substring(7)}`}
                          value={product.rate}
                          onChange={(e) => updateProduct(product.id, "rate", e.target.value)}
                          readOnly={effectiveItemsLocked}
                          disabled={isItemsLockedForOrder}
                          title={salesReturnLocked ? "Taken from the original invoice" : isItemsLockedForOrder ? "Rate is locked for this order type" : undefined}
                          placeholder="0.00"
                          autoComplete="new-password"
                          className={`h-11 min-w-[120px] border-slate-200 focus:border-blue-400 focus:ring-blue-400 font-semibold text-blue-600 text-base px-3 ${effectiveItemsLocked ? "bg-muted cursor-not-allowed" : "bg-background"}`}
                        />
                      </div>

                      <div className="space-y-1.5 col-span-2 md:col-span-2">
                        <Label className="text-xs font-bold text-muted-foreground uppercase tracking-wider truncate">Taxable Amount</Label>
                        <Input
                          readOnly
                          value={(() => {
                            const lineRes = gstSummary.lineResults[idx];
                            if (lineRes?.missing) return "—";
                            return `₹${fmtAmount(lineRes?.taxable ?? 0, 2)}`;
                          })()}
                          className={cn(
                            "bg-background h-11 min-w-[120px] border-slate-200 font-semibold text-base px-3",
                            gstSummary.lineResults[idx]?.missing ? "border-red-300 bg-red-50 text-red-700" : "text-blue-600"
                          )}
                        />
                        {gstSummary.lineResults[idx]?.missing && (
                          <p className="text-[10px] font-semibold text-red-600 leading-tight">
                            GST rate not set in SKU Master
                          </p>
                        )}
                      </div>


                    </div>

                    <div className="flex-none mb-1 pt-6">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removeProduct(product.id)}
                        disabled={isItemsLockedForOrder || (salesReturnLocked && products.length <= 1)}
                        className="text-destructive hover:text-destructive hover:bg-destructive/10 h-8 w-8 cursor-pointer"
                        title={isItemsLockedForOrder ? "Line items are locked for this order type" : products.length > 1 ? "Remove this product" : "Reset / clear product details"}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                ))}
                <div className="flex justify-end pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={addProduct}
                    disabled={isReadOnly || effectiveItemsLocked}
                    className="gap-2 bg-white hover:bg-blue-50 text-blue-600 border-blue-200 shadow-sm"
                    title={isReadOnly ? "View Only Access" : effectiveItemsLocked ? "Line items are locked for this order" : "Add Product"}
                  >
                    <Plus className="h-4 w-4" /> Add Product
                  </Button>
                </div>
                <LedgerChargesEditor rows={chargeRows} onChange={setChargeRows} disabled={isReadOnly} />
                {products.length > 0 && (
                  <div className="flex items-center justify-between px-4 py-3 bg-blue-50 border border-blue-100 rounded-lg">
                    <div className="space-y-0.5">
                      <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Total Order Weight (KG)</p>
                      <p className="text-sm font-bold text-blue-700">
                        {fmtWeight(products.reduce((sum, p) => sum + (parseFloat(p.skuWeight) || 0) * (parseFloat(p.orderQty) || 0), 0), wd)}
                      </p>
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Total Order Qty</p>
                      <p className="text-sm font-bold text-blue-700">
                        {fmtNum(products.reduce((sum, p) => sum + (parseFloat(p.orderQty) || 0), 0), 3)}
                      </p>
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Total Taxable Amount (₹)</p>
                      <p className={cn("text-sm font-bold", missingGstRate ? "text-red-600" : "text-blue-700")}>
                        {taxableWithCharges === null ? "—" : fmtAmount(taxableWithCharges, 2)}
                      </p>
                    </div>
                  </div>
                )}
                {products.length > 0 && (
                  <div className="border border-slate-200 rounded-xl bg-white overflow-hidden shadow-xs">
                    <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap">
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">GST Breakdown (Indicative)</p>
                      <div className="flex items-center gap-1.5">
                        <span className={cn(
                          "rounded-full px-2.5 py-0.5 text-[10px] font-bold",
                          missingGstRate
                            ? "bg-red-100 text-red-700"
                            : distinctRates.length > 0
                              ? "bg-blue-50 text-blue-700 border border-blue-200"
                              : "bg-slate-100 text-slate-600"
                        )}>
                          {missingGstRate
                            ? "GST Rate: Missing in SKU Master"
                            : uniformRate !== null
                              ? `GST Rate: ${uniformRate}% (SKU Master)`
                              : distinctRates.length > 1
                                ? `GST Rates: ${distinctRates.map((r) => `${r}%`).join(", ")} (SKU Master)`
                                : "GST Rate: From SKU Master"}
                        </span>
                      </div>
                    </div>
                    <div className="p-4 max-w-sm ml-auto space-y-2 text-xs">
                      {missingGstRate && (
                        <p className="mb-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[11px] font-semibold text-red-700">
                          GST rate not set for {missingProducts.join(", ") || "a product"} in the SKU master. Set it there first - the tax summary and the amount cannot be calculated without it.
                        </p>
                      )}
                      {/* Same / Other State is auto-detected from the Depot and Customer masters */}
                      <div className="mb-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide", gstSupplyType === null ? (gstWaitingFor ? "bg-slate-100 text-slate-600" : "bg-red-100 text-red-700") : gstSupplyType === "INTRA" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700")}>
                            {gstSupplyType === null ? (gstWaitingFor ? `Select ${gstWaitingFor}` : "State unknown") : gstSupplyType === "INTRA" ? "Same State" : "Other State"}
                          </span>
                          <span className="font-medium text-slate-600">
                            {billingState || "—"} <span className="text-slate-400">→</span> {shippingState || "—"}
                          </span>
                        </div>
                        {(!billingState || !shippingState) && (
                          <p className={cn("mt-1 text-[10px] font-medium", gstWaitingFor ? "text-slate-500" : "text-red-600")}>
                            {gstWaitingFor ? `Select the ${gstWaitingFor} to detect Same / Other State.` : null}
                            {!gstWaitingFor && <>
                              {!billingState ? "Depot" : "Customer"} state is not set in Master (no state, State Master link or GSTIN), so GST cannot be calculated. Update it in Master to see the breakdown.</>}
                          </p>
                        )}
                      </div>

                      {missingGstRate || gstSupplyType === null ? (
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-black uppercase text-slate-500">CGST / SGST / IGST (₹)</span>
                          <span className="font-mono font-bold text-slate-400">—</span>
                        </div>
                      ) : gstSupplyType === "INTRA" ? (
                        <>
                          <div className="flex justify-between items-center">
                            <span className="font-black uppercase text-slate-500 text-[10px]">
                              CGST{uniformRate != null ? ` (${halfRate.toFixed(1)}%)` : ""} (₹)
                            </span>
                            <span className="font-mono font-bold text-slate-700">{fmtAmount(orderCgst, 2)}</span>
                          </div>
                          <div className="flex justify-between items-center">
                            <span className="font-black uppercase text-slate-500 text-[10px]">
                              SGST{uniformRate != null ? ` (${halfRate.toFixed(1)}%)` : ""} (₹)
                            </span>
                            <span className="font-mono font-bold text-slate-700">{fmtAmount(orderSgst, 2)}</span>
                          </div>
                        </>
                      ) : (
                        <div className="flex justify-between items-center">
                          <span className="font-black uppercase text-slate-500 text-[10px]">
                            IGST{uniformRate != null ? ` (${uniformRate.toFixed(1)}%)` : ""} (₹)
                          </span>
                          <span className="font-mono font-bold text-slate-700">{fmtAmount(orderIgst, 2)}</span>
                        </div>
                      )}
                      <div className="flex justify-between items-center">
                        <span className="font-black uppercase text-slate-500 text-[10px]">Round Off (₹)</span>
                        <span className="font-mono font-bold text-slate-500">
                          {missingGstRate || gstSupplyType === null || orderRoundOff === null ? "—" : `${orderRoundOff >= 0 ? "+" : "-"}${fmtAmount(Math.abs(orderRoundOff), 2)}`}
                        </span>
                      </div>
                      <div className="flex justify-between items-center border-t border-slate-200 pt-2 mt-1">
                        <span className="font-black uppercase text-slate-800 text-[11px]">Total Order Value (₹)</span>
                        <span className="font-mono font-black text-blue-700 text-sm">{missingGstRate || gstSupplyType === null || orderRoundedTotal === null ? "—" : fmtAmount(orderRoundedTotal, 2)}</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {allowedOrderThroughTypes.length > 0 && (
            <div className="space-y-2">
              <Label htmlFor="isBroker"> Is This Order Through</Label>
              <Select value={orderThrough} onValueChange={(value: OrderThroughType) => setOrderThrough(value)}>
                <SelectTrigger id="isBroker">
                  <SelectValue placeholder="Select type" />
                </SelectTrigger>
                <SelectContent>
                  {allowedOrderThroughTypes.includes("Direct") && <SelectItem value="Direct">Direct</SelectItem>}
                  {allowedOrderThroughTypes.includes("Broker") && <SelectItem value="Broker">Broker</SelectItem>}
                  {allowedOrderThroughTypes.includes("Salesperson") && <SelectItem value="Salesperson">Salesperson</SelectItem>}
                </SelectContent>
              </Select>
            </div>
          )}

          {isBrokerOrder === "Broker" && allowedOrderThroughTypes.includes("Broker") && (
            <div className="space-y-2">
              <Label htmlFor="brokerName">Broker Name (IF ORDER THROUGH BROKER)</Label>
              <AsyncCombobox
                placeholder={isLoadingBrokers ? "Loading..." : "Select broker"}
                searchPlaceholder="Search brokers..."
                value={brokerName}
                displayLabel={brokerName || initialOrder?.broker_name || ""}
                onValueChange={setBrokerName}
                onSelectOption={(opt: any) => {
                  if (opt?.original) {
                    setBrokers(prev => {
                      const exists = prev.find(b => b.id === opt.original.id);
                      return exists ? prev : [...prev, opt.original];
                    });
                  }
                }}
                fetchOptions={async (search: string, page: number) => {
                  if (allowedBrokerNames) {
                    const allowedSet = new Set(allowedBrokerNames.map(b => b.toLowerCase()))
                    const filtered = brokers.filter(b =>
                      allowedSet.has((b.salesman_name || "").toLowerCase()) &&
                      (b.status || "").toLowerCase() === "active" &&
                      (!search || (b.salesman_name || "").toLowerCase().includes(search.toLowerCase()))
                    )
                    const start = (page - 1) * 20
                    const pageItems = filtered.slice(start, start + 20)
                    return {
                      options: pageItems.map((b: any) => ({ value: b.salesman_name, label: b.salesman_name, original: b })),
                      hasMore: start + 20 < filtered.length
                    };
                  }
                  const res = await brokerApi.getAll({ search, page, limit: 20 });
                  const list = res.data.brokers || [];
                  return {
                    options: list.map((b: any) => ({ value: b.salesman_name, label: b.salesman_name, original: b })),
                    hasMore: (list.length + (page - 1) * 20) < (res.data.pagination?.total || 0)
                  };
                }}
                disabled={isLoadingBrokers}
              />
            </div>
          )}

          {isBrokerOrder === "Salesperson" && (
            <div className="space-y-2">
              <Label htmlFor="salespersonName">Salesperson Name</Label>
              <AsyncCombobox
                placeholder={isLoadingSalespersons ? "Loading..." : "Select salesperson"}
                searchPlaceholder="Search salespersons..."
                value={salespersonName}
                displayLabel={salespersonName || initialOrder?.salesperson_name || ""}
                onValueChange={setSalespersonName}
                onSelectOption={(opt: any) => {
                  if (opt?.original) {
                    setSalespersons(prev => {
                      const exists = prev.find(s => s.id === opt.original.id);
                      return exists ? prev : [...prev, opt.original];
                    });
                  }
                }}
                fetchOptions={async (search: string, page: number) => {
                  if (allowedSalespersonNames) {
                    const allowedSet = new Set(allowedSalespersonNames.map(s => s.toLowerCase()))
                    const filtered = salespersons.filter(s =>
                      allowedSet.has((s.salesman_name || "").toLowerCase()) &&
                      (s.status || "").toLowerCase() === "active" &&
                      (!search || (s.salesman_name || "").toLowerCase().includes(search.toLowerCase()))
                    )
                    const start = (page - 1) * 20
                    const pageItems = filtered.slice(start, start + 20)
                    return {
                      options: pageItems.map((s: any) => ({ value: s.salesman_name, label: s.salesman_name, original: s })),
                      hasMore: start + 20 < filtered.length
                    };
                  }
                  const res = await salespersonApi.getAll({ search, page, limit: 20 });
                  const list = res.data.salespersons || [];
                  return {
                    options: list.map((s: any) => ({ value: s.salesman_name, label: s.salesman_name, original: s })),
                    hasMore: (list.length + (page - 1) * 20) < (res.data.pagination?.total || 0)
                  };
                }}
                disabled={isLoadingSalespersons}
              />
            </div>
          )}

          {orderPurpose === "future-period" && (
            <div className="space-y-2">
              <Label htmlFor="deliveryDate">Expected Delivery Date</Label>
              <Input
                id="deliveryDate"
                type="date"
                value={deliveryDate}
                onChange={(e) => setDeliveryDate(e.target.value)}
              />
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="paymentTerms">Payment Terms</Label>
            <Select value={paymentTerms} onValueChange={setPaymentTerms}>
              <SelectTrigger id="paymentTerms">
                <SelectValue placeholder="Select terms" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="advance">Advance</SelectItem>
                <SelectItem value="7days">7 Days After Delivery</SelectItem>
                <SelectItem value="delivery">On Delivery</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="transportType">Transport Type</Label>
            <Select value={transportType} onValueChange={setTransportType}>
              <SelectTrigger id="transportType">
                <SelectValue placeholder="Select transport" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="self">FOR</SelectItem>
                <SelectItem value="others">EX-Depot</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2 md:col-span-2">
            <FileUploadField
              label="Upload SO Copy"
              accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif,.pdf"
              value={existingSoUrl || undefined}
              fileName={soFile?.name || (existingSoUrl ? "Existing SO Copy attached" : "")}
              helperText="Max file size: 20 MB"
              buttonText="Select SO Copy"
              onFilesSelected={(files) => {
                if (files[0]) {
                  setSoFile(files[0])
                }
              }}
              onRemove={() => {
                setSoFile(null)
                setExistingSoUrl(null)
              }}
            />
          </div>

          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="orderPunchRemarks">Remarks</Label>
            <Textarea
              id="orderPunchRemarks"
              placeholder="Enter any additional remarks here..."
              value={orderPunchRemarks}
              onChange={(e) => setOrderPunchRemarks(e.target.value)}
              className="min-h-25"
            />
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-3">
          {onCancel && (
            <Button variant="ghost" type="button" disabled={isSubmitting} onClick={onCancel}>
              Cancel
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            className="gap-2 px-6 border-blue-300 text-blue-700 hover:bg-blue-50"
            disabled={isSubmitting || isReadOnly}
            title={isReadOnly ? "View Only Access" : "Save Order (stays in Order Punch without moving to approval)"}
            onClick={() => handleOrderSubmit("save")}
          >
            <Save className="h-4 w-4" />
            {submittingAction === "save" ? "Saving..." : "Save Order"}
          </Button>
          <Button type="submit" className="gap-2 px-8" disabled={isSubmitting || isReadOnly} title={isReadOnly ? "View Only Access" : "Confirm Order"}>
            <CheckCircle2 className="h-4 w-4" /> {submittingAction === "confirm" ? "Confirming..." : "Confirm Order"}
          </Button>
        </div>
      </form>

      <WhatsAppOrderPopup
        open={whatsappPopup.open}
        orderNo={whatsappPopup.orderNo}
        initialMessage={whatsappPopup.message}
        isUpdate={whatsappPopup.isUpdate}
        onClose={() => {
          const confirmedNo = whatsappPopup.orderNo
          setWhatsappPopup({ open: false, orderNo: "", message: "", isUpdate: false })
          resetForm()
          onSuccess?.(confirmedNo)
        }}
      />

      <CustomerMasterDialog
        open={isCustomerModalOpen}
        onOpenChange={setIsCustomerModalOpen}
        editingCustomer={editingCustomer}
        onSaved={() => setCustomerListReloadToken(t => t + 1)}
      />
    </>
  )
}
