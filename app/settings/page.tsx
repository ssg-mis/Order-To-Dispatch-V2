"use client"

import { matchesSearch } from "@/lib/search-utils"
import { useState, useEffect, useMemo, useRef } from "react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { ALL_MASTER_TABS, TAB_META } from "@/lib/masterTabConfig"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Checkbox } from "@/components/ui/checkbox"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { useToast } from "@/hooks/use-toast"
import {
  userApi,
  depotApi,
  brokerApi,
  salespersonApi,
  customerApi,
  departmentApi,
  vehicleMasterApi,
  driverMasterApi,
  transportMasterApi,
  skuDetailsApi,
} from "@/lib/api-service"
import { sortDepotsBanariFirst } from "@/lib/depot-sort"
import { MultiCombobox, type MultiComboboxOption } from "@/components/ui/multi-combobox"
import { useAuth } from "@/hooks/use-auth"
import {
  useAuthContext,
  type MappedToBucket,
  type MappedToConfig,
  type DepartmentAccessConfig,
  type DropdownAccessConfig,
  type DropdownAccessKey,
} from "@/contexts/auth-context"
import { Pencil, Trash2, Loader2, RefreshCw, Settings, Shield, Eye, EyeOff, Search, Users, UserPlus, FileCheck2 } from "lucide-react"
import { PLAN_VEHICLE_DOC_OPTIONS, getDefaultPlanVehicleDocFeatures, isPlanVehicleDocRequired } from "@/lib/plan-vehicle-docs"
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query"
import { useInView } from "react-intersection-observer"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { SidebarTrigger } from "@/components/ui/sidebar"

type AccessLevel = 'view_only' | 'modify'
type PageAccessMap = Record<string, AccessLevel>
type MasterTabAccessMap = Record<string, AccessLevel>

interface User {
  id: number
  username: string
  password: string
  email: string
  phone_no: string | null
  status: string
  role: string
  page_access: string[] | PageAccessMap | null
  depo_access: Record<string, string[]> | null
  features: Record<string, boolean> | null
  mapped_to?: MappedToConfig | null
  dropdown_access?: DropdownAccessConfig | null
  departments?: DepartmentAccessConfig | null
  created_at: string
  updated_at: string
}

type MappedToKey = "customer" | "broker" | "salesperson" | "depot"

const emptyBucket = (): MappedToBucket => ({ enabled: false, all: false, ids: [] })
const emptyMappedTo = (): MappedToConfig => ({
  all_dos: false,
  customer: emptyBucket(),
  broker: emptyBucket(),
  salesperson: emptyBucket(),
  depot: emptyBucket(),
})

const emptyDropdownAccess = (): DropdownAccessConfig => ({
  customer: { all: true, ids: [] },
  broker: { all: true, ids: [] },
  salesperson: { all: true, ids: [] },
  depot: { all: true, ids: [] },
  vehicle: { all: true, ids: [] },
  driver: { all: true, ids: [] },
  transporter: { all: true, ids: [] },
  sku: { all: true, ids: [] },
})

function parseDropdownAccess(raw: any): DropdownAccessConfig {
  let obj = raw
  if (typeof obj === "string") {
    try { obj = JSON.parse(obj) } catch { obj = null }
  }
  const out = emptyDropdownAccess()
  for (const key of Object.keys(out) as DropdownAccessKey[]) {
    if (obj?.[key]?.all === false) out[key] = { all: false, ids: (obj[key].ids || []).map(Number) }
  }
  return out
}

const DROPDOWN_ACCESS_ROWS: { key: DropdownAccessKey; label: string; plural: string }[] = [
  { key: "customer", label: "Customers", plural: "customers" },
  { key: "broker", label: "Brokers", plural: "brokers" },
  { key: "salesperson", label: "Salespersons", plural: "salespersons" },
  { key: "depot", label: "Depots", plural: "depots" },
  { key: "vehicle", label: "Vehicles", plural: "vehicles" },
  { key: "driver", label: "Drivers", plural: "drivers" },
  { key: "transporter", label: "Transporters", plural: "transporters" },
  { key: "sku", label: "Finished Goods", plural: "finished goods" },
]

function buildUniqueOptions<T>(
  items: T[],
  getId: (item: T) => number | string | undefined,
  getLabel: (item: T) => string | undefined,
  getCode?: (item: T) => string | undefined,
): MultiComboboxOption[] {
  const counts = new Map<string, number>()
  for (const item of items) {
    const raw = (getLabel(item) || "").trim()
    if (!raw) continue
    const key = raw.toLowerCase()
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  const seen = new Set<string>()
  const out: MultiComboboxOption[] = []
  for (const item of items) {
    const id = getId(item)
    const raw = (getLabel(item) || "").trim()
    if (id == null || !raw) continue
    const value = String(id)
    if (seen.has(value)) continue
    seen.add(value)
    const dup = (counts.get(raw.toLowerCase()) || 0) > 1
    const code = getCode?.(item)?.trim()
    const label = dup ? `${raw} (${code || value})` : raw
    out.push({ value, label })
  }
  return out
}

function serializeMappedTo(m: MappedToConfig): MappedToConfig | null {
  if (m.all_dos) {
    return {
      all_dos: true,
      customer: { enabled: true, all: true, ids: [] },
      broker: { enabled: true, all: true, ids: [] },
      salesperson: { enabled: true, all: true, ids: [] },
      depot: { enabled: true, all: true, ids: [] },
    }
  }
  const anyEnabled = m.customer.enabled || m.broker.enabled || m.salesperson.enabled || m.depot.enabled
  if (!anyEnabled) return null
  const cleanBucket = (b: MappedToBucket): MappedToBucket => ({
    enabled: Boolean(b.enabled),
    all: Boolean(b.enabled && b.all),
    ids: b.enabled && !b.all ? b.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [],
  })
  return {
    all_dos: false,
    customer: cleanBucket(m.customer),
    broker: cleanBucket(m.broker),
    salesperson: cleanBucket(m.salesperson),
    depot: cleanBucket(m.depot),
  }
}

const PAGE_ACCESS_OPTIONS = [
  "Dashboard",
  "Owner Dashboard",
  "System Flow",
  "Commitment Punch",
  "Order Punch",
  "Pre Approval",
  "Approval of Order",
  "Dispatch Planning",
  "Plan Vehicle",
  "Actual Dispatch",
  "Vehicle Details",
  "Material Load",
  "Security Guard Approval",
  "Make Invoice",
  "Check Invoice",
  "Make Final Invoice",
  "Gate Out",
  "Reach Vehicle",
  "Unloading",
  "Damage Adjustment",
  "Collection",
  "Return",
  "Unload Returned Stock",
  "Issue Documents Against Returned Stock",
  "Transport Bills",
  "Diesel Bills",
  "Gate In",
  "Variable Parameters",
  "Settings",
  "Set Turn Around Time",
  "Production",
  "Price Level",
  "Master",
  "Inventory",
  "Reports"
]

// Workflow stage number shown next to a page name in the Page Access list.
// Pages without a stage of their own (dashboards, masters, reports...) show just the name.
const PAGE_STAGE_NUMBER: Record<string, number> = {
  "Commitment Punch": 0,
  "Order Punch": 1,
  "Pre Approval": 2,
  "Approval of Order": 3,
  "Dispatch Planning": 4,
  "Plan Vehicle": 5,
  "Gate In": 6,
  "Actual Dispatch": 7,
  "Security Guard Approval": 8,
  "Make Invoice": 9,
  "Check Invoice": 10,
  "Make Final Invoice": 11,
  "Gate Out": 12,
  "Reach Vehicle": 13,
  "Unloading": 14,
  "Damage Adjustment": 15,
  "Collection": 16,
  "Return": 17,
  "Unload Returned Stock": 18,
  "Issue Documents Against Returned Stock": 19,
  "Transport Bills": 20,
  "Diesel Bills": 21,
}
// Page Access list order: staged pages first in stage order, then the rest in their original order.
const PAGE_ACCESS_SORTED = [
  ...PAGE_ACCESS_OPTIONS.filter((p) => PAGE_STAGE_NUMBER[p] !== undefined).sort((a, b) => PAGE_STAGE_NUMBER[a] - PAGE_STAGE_NUMBER[b]),
  ...PAGE_ACCESS_OPTIONS.filter((p) => PAGE_STAGE_NUMBER[p] === undefined),
]

// Pages that support per-page accessible depot/location selection
const DEPOT_SCOPED_PAGES = ["Order Punch", "Dispatch Planning", "Plan Vehicle", "Actual Dispatch", "Inventory"]

// Values selectable in Order Punch's "Is This Order Through" field
const ORDER_THROUGH_OPTIONS = ["Direct", "Broker", "Salesperson"]

// Values selectable in Order Punch's "Order Type" field
const ORDER_TYPE_OPTIONS = [
  { value: "regular", label: "Regular" },
  { value: "pre-approval", label: "Pre-Approval" },
]

// Values selectable in Order Punch's "Order Category" field
const ORDER_CATEGORY_OPTIONS = [
  { value: "Sales", label: "Sales" },
  { value: "Stock Transfer", label: "Stock Transfer" },
  { value: "Sales Return", label: "Sales Return" },
]

// Built from the Master page's own tab list (ALL_MASTER_TABS / TAB_META), so every master shows up
// here automatically and a newly added master appears unchecked until access is granted.
// Price Levels has its own page and its own "Price Level" page-access entry, so it is not a Master tab.
const MASTER_TABS = ALL_MASTER_TABS
  .filter((key) => key !== "price_levels")
  .map((key) => ({ key, label: TAB_META[key]?.label ?? key }))

const STATUSES = ["active", "inactive"]

// Active / Inactive pill shown beside broker and salesperson names in Order Punch Field Access.
const StatusBadge = ({ status }: { status?: string }) => {
  const inactive = String(status ?? "Active").toLowerCase() === "inactive"
  return (
    <Badge
      variant="outline"
      className={`shrink-0 rounded-full px-1.5 py-0 text-[10px] font-medium ${
        inactive ? "border-red-200 bg-red-50 text-red-600" : "border-emerald-200 bg-emerald-50 text-emerald-700"
      }`}
    >
      {inactive ? "Inactive" : "Active"}
    </Badge>
  )
}

// Display name for a stored role value ("super_admin" -> "Super Admin", "hod" -> "HOD (Head of Department)", "pc" -> "Pc").
const roleLabel = (role: string) =>
  role === "super_admin"
    ? "Super Admin"
    : role === "hod"
      ? "HOD (Head of Department)"
      : role.charAt(0).toUpperCase() + role.slice(1)

const isAdminRoleName = (role: string) => role === "super_admin" || role === "admin"

export default function SettingsPage() {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const { isReadOnly, user: currentUser } = useAuth()
  const { refreshUser } = useAuthContext()
  const currentUserRole = currentUser?.role ?? ''
  const isSuperAdmin = currentUserRole === 'super_admin'

  const availableRoles = isSuperAdmin
    ? ["super_admin", "admin", "user", "guard", "pc", "hod", "employee"]
    : ["user", "guard", "pc", "hod", "employee"]

  const [searchQuery, setSearchQuery] = useState("")
  const [isSubmitting, setIsSubmitting] = useState(false)
  const { ref: loadMoreRef, inView } = useInView()

  // Single dialog for create/edit (null selectedUser = create mode)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false)
  const [selectedUser, setSelectedUser] = useState<User | null>(null)
  const [showPassword, setShowPassword] = useState(false)
  const editTargetIdRef = useRef<number | null>(null)
  const dropdownTouchedRef = useRef(false)

  // Form state
  const [formData, setFormData] = useState({
    username: "",
    password: "",
    email: "",
    phone_no: "",
    status: "active",
    role: "user",
    page_access: {} as PageAccessMap,
    depo_access: {} as Record<string, string[]>,
    features: { ...getDefaultPlanVehicleDocFeatures() } as Record<string, boolean>,
    master_tab_access: {} as MasterTabAccessMap,
    order_punch_access: {
      is_order_through: [] as string[],
      broker_name: [] as string[],
      salesperson_name: [] as string[],
      order_type: [] as string[],
      order_category: [] as string[],
    },
    mapped_to: emptyMappedTo(),
    dropdown_access: emptyDropdownAccess(),
    departments: { all: false, ids: [] } as DepartmentAccessConfig,
  })

  const [depots, setDepots] = useState<any[]>([])
  const [isDepotsLoading, setIsDepotsLoading] = useState(false)
  const [customers, setCustomers] = useState<any[]>([])
  const [isCustomersLoading, setIsCustomersLoading] = useState(false)
  const [brokers, setBrokers] = useState<any[]>([])
  const [isBrokersLoading, setIsBrokersLoading] = useState(false)
  const [salespersons, setSalespersons] = useState<any[]>([])
  const [isSalespersonsLoading, setIsSalespersonsLoading] = useState(false)
  const [vehicles, setVehicles] = useState<any[]>([])
  const [isVehiclesLoading, setIsVehiclesLoading] = useState(false)
  const [drivers, setDrivers] = useState<any[]>([])
  const [isDriversLoading, setIsDriversLoading] = useState(false)
  const [transporters, setTransporters] = useState<any[]>([])
  const [isTransportersLoading, setIsTransportersLoading] = useState(false)
  const [finishedGoods, setFinishedGoods] = useState<any[]>([])
  const [isFinishedGoodsLoading, setIsFinishedGoodsLoading] = useState(false)
  const [departmentsList, setDepartmentsList] = useState<any[]>([])
  const [isDepartmentsLoading, setIsDepartmentsLoading] = useState(false)


  // Fetch depots for access control & Mapped to
  useEffect(() => {
    const fetchDepots = async () => {
      setIsDepotsLoading(true)
      try {
        const depotRes = await depotApi.getAll({ all: "true", scope: "settings" });
        if (depotRes.success && depotRes.data?.depots) {
          setDepots(sortDepotsBanariFirst(depotRes.data.depots || []))
        }
      } catch (error) {
        console.error("Failed to fetch depots", error)
      } finally {
        setIsDepotsLoading(false)
      }
    }
    fetchDepots()
  }, [])

  // Fetch customers for Mapped to dropdown
  useEffect(() => {
    const fetchCustomers = async () => {
      setIsCustomersLoading(true)
      try {
        const custRes = await customerApi.getAll({ all: "true", scope: "settings" });
        if (custRes.success) {
          const list = custRes.data?.customers || (Array.isArray(custRes.data) ? custRes.data : [])
          setCustomers(list)
        }
      } catch (error) {
        console.error("Failed to fetch customers", error)
      } finally {
        setIsCustomersLoading(false)
      }
    }
    fetchCustomers()
  }, [])

  // Fetch brokers for Order Punch field access control
  useEffect(() => {
    const fetchBrokers = async () => {
      setIsBrokersLoading(true)
      try {
        const brokerRes = await brokerApi.getAll({ all: "true", scope: "settings" });
        if (brokerRes.success) {
          const list = brokerRes.data?.brokers || (Array.isArray(brokerRes.data) ? brokerRes.data : [])
          setBrokers(list)
        }
      } catch (error) {
        console.error("Failed to fetch brokers", error)
      } finally {
        setIsBrokersLoading(false)
      }
    }
    fetchBrokers()
  }, [])

  // Fetch salespersons for Order Punch field access control
  useEffect(() => {
    const fetchSalespersons = async () => {
      setIsSalespersonsLoading(true)
      try {
        const salespersonRes = await salespersonApi.getAll({ all: "true", scope: "settings" });
        if (salespersonRes.success) {
          const list = salespersonRes.data?.salespersons || (Array.isArray(salespersonRes.data) ? salespersonRes.data : [])
          setSalespersons(list)
        }
      } catch (error) {
        console.error("Failed to fetch salespersons", error)
      } finally {
        setIsSalespersonsLoading(false)
      }
    }
    fetchSalespersons()
  }, [])

  // Fetch Vehicles, Drivers, Transporters, Finished Goods for Dropdown & Master Visibility
  useEffect(() => {
    const fetchVehicles = async () => {
      setIsVehiclesLoading(true)
      try {
        const res = await vehicleMasterApi.getAll({ all: "true", scope: "settings" })
        if (res.success) {
          const list = res.data?.vehicles || (Array.isArray(res.data) ? res.data : [])
          setVehicles(list)
        }
      } catch (error) {
        console.error("Failed to fetch vehicles", error)
      } finally {
        setIsVehiclesLoading(false)
      }
    }
    const fetchDrivers = async () => {
      setIsDriversLoading(true)
      try {
        const res = await driverMasterApi.getAll({ all: "true", scope: "settings" })
        if (res.success) {
          const list = res.data?.drivers || (Array.isArray(res.data) ? res.data : [])
          setDrivers(list)
        }
      } catch (error) {
        console.error("Failed to fetch drivers", error)
      } finally {
        setIsDriversLoading(false)
      }
    }
    const fetchTransporters = async () => {
      setIsTransportersLoading(true)
      try {
        const res = await transportMasterApi.getAll({ all: "true", scope: "settings" })
        if (res.success) {
          const list = res.data?.transporters || (Array.isArray(res.data) ? res.data : [])
          setTransporters(list)
        }
      } catch (error) {
        console.error("Failed to fetch transporters", error)
      } finally {
        setIsTransportersLoading(false)
      }
    }
    const fetchFinishedGoods = async () => {
      setIsFinishedGoodsLoading(true)
      try {
        const res = await skuDetailsApi.getAll({ all: "true", scope: "settings" })
        if (res.success) {
          const list = res.data?.skuDetails || res.data?.skus || (Array.isArray(res.data) ? res.data : [])
          setFinishedGoods(list)
        }
      } catch (error) {
        console.error("Failed to fetch finished goods", error)
      } finally {
        setIsFinishedGoodsLoading(false)
      }
    }
    fetchVehicles()
    fetchDrivers()
    fetchTransporters()
    fetchFinishedGoods()
  }, [])

  // Fetch active departments from Department master
  useEffect(() => {
    const fetchDepartments = async () => {
      setIsDepartmentsLoading(true)
      try {
        const deptRes = await departmentApi.getAll();
        if (deptRes.success) {
          const list = deptRes.data?.departments || (Array.isArray(deptRes.data) ? deptRes.data : [])
          setDepartmentsList(list)
        }
      } catch (error) {
        console.error("Failed to fetch departments", error)
      } finally {
        setIsDepartmentsLoading(false)
      }
    }
    fetchDepartments()
  }, [])

  // User query with infinite pagination
  const {
    data: usersData,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading: isUsersLoading,
    refetch: refetchUsers,
  } = useInfiniteQuery({
    queryKey: ["settings-users", searchQuery],
    queryFn: async ({ pageParam = 1 }) => {
      const response = await userApi.getAll({
        page: pageParam,
        limit: 20,
        search: searchQuery
      });
      return response.success ? response.data : { users: [], pagination: { total: 0 } };
    },
    initialPageParam: 1,
    getNextPageParam: (lastPage, allPages) => {
      const currentCount = allPages.reduce((sum, page) => sum + (page.users?.length || 0), 0);
      return currentCount < (lastPage.pagination?.total || 0) ? allPages.length + 1 : undefined;
    },
  });

  const users = useMemo(() => {
    return usersData?.pages.flatMap((page) => page.users) || [];
  }, [usersData]);

  useEffect(() => {
    if (inView && hasNextPage) {
      fetchNextPage();
    }
  }, [inView, hasNextPage, fetchNextPage]);

  // Filter (client-side, on top of server search)
  const filteredUsers = useMemo(() => {
    const q = searchQuery.toLowerCase().trim()
    let filtered = q
      ? users.filter(u =>
        matchesSearch(u.username, q) ||
        matchesSearch((u.email || ""), q) ||
        (u.phone_no || "").includes(q) ||
        matchesSearch(u.role, q) ||
        matchesSearch(u.status, q) ||
        String(u.id).includes(q)
      )
      : [...users]

    // Admin can only see/manage non-admin, non-super_admin users (excluding themselves)
    if (!isSuperAdmin) {
      filtered = filtered.filter(u =>
        u.role !== 'admin' && u.role !== 'super_admin' && u.id !== currentUser?.id
      )
    }

    // Always sort by ID (ascending)
    filtered.sort((a, b) => Number(a.id) - Number(b.id))

    return filtered
  }, [users, searchQuery, isSuperAdmin, currentUser?.id])

  // Reset form
  const resetForm = () => {
    setFormData({
      username: "",
      password: "",
      email: "",
      phone_no: "",
      status: "active",
      role: "user",
      page_access: {},
      depo_access: {},
      features: { ...getDefaultPlanVehicleDocFeatures() },
      master_tab_access: {} as MasterTabAccessMap,
      order_punch_access: { is_order_through: [], broker_name: [], salesperson_name: [], order_type: [], order_category: [] },
      mapped_to: emptyMappedTo(),
      dropdown_access: emptyDropdownAccess(),
      departments: { all: false, ids: [] },
    })
    setShowPassword(false)
  }

  // Open create dialog
  const openCreateDialog = () => {
    editTargetIdRef.current = null
    dropdownTouchedRef.current = false
    resetForm()
    setSelectedUser(null)
    setIsDialogOpen(true)
  }

  // Submit (create or update based on selectedUser)
  const handleSubmit = async () => {
    if (selectedUser) {
      await handleEditUser()
    } else {
      await handleAddUser()
    }
  }

  // Handle add user
  const handleAddUser = async () => {
    if (!formData.username || !formData.password || !formData.role) {
      toast({
        title: "Validation Error",
        description: "Username, password, and role are required",
        variant: "destructive",
      })
      return
    }

    setIsSubmitting(true)
    try {
      const featuresPayload = { ...formData.features, master_tabs: formData.master_tab_access, order_punch_access: formData.order_punch_access }
      const departmentsPayload: DepartmentAccessConfig = isAdminRoleName(formData.role)
        ? { all: true, ids: [] }
        : formData.departments
      const response = await userApi.create({
        ...formData,
        page_access: formData.page_access as any,
        features: featuresPayload,
        mapped_to: serializeMappedTo(formData.mapped_to),
        dropdown_access: formData.dropdown_access,
        departments: departmentsPayload,
      })
      if (response.success) {
        toast({
          title: "Success",
          description: "User created successfully",
        })
        await refetchUsers()
        setIsDialogOpen(false)
        resetForm()
      }
    } catch (error: any) {
      toast({
        title: "Error",
        description: error?.message || "Failed to create user",
        variant: "destructive",
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  // Handle edit user
  const handleEditUser = async () => {
    if (!selectedUser) return

    setIsSubmitting(true)
    try {
      const featuresPayload = { ...formData.features, master_tabs: formData.master_tab_access, order_punch_access: formData.order_punch_access }
      const departmentsPayload: DepartmentAccessConfig = isAdminRoleName(formData.role)
        ? { all: true, ids: [] }
        : formData.departments
      const updateData = {
        ...formData,
        page_access: formData.page_access as any,
        features: featuresPayload,
        mapped_to: serializeMappedTo(formData.mapped_to),
        dropdown_access: formData.dropdown_access,
        departments: departmentsPayload,
        password: formData.password === "••••••••" ? undefined : formData.password
      }

      const response = await userApi.update(selectedUser.id, updateData)
      if (response.success) {
        if (response.data && typeof response.data === "object") {
          queryClient.setQueriesData({ queryKey: ["settings-users"] }, (old: any) => {
            if (!old?.pages) return old
            return {
              ...old,
              pages: old.pages.map((p: any) => ({
                ...p,
                users: Array.isArray(p.users)
                  ? p.users.map((u: any) => (u.id === selectedUser.id ? { ...u, ...response.data } : u))
                  : p.users,
              })),
            }
          })
        }
        // If we just edited the currently logged-in user, refresh auth context immediately
        if (currentUser?.id === selectedUser.id) {
          refreshUser()
        }

        toast({
          title: "Success",
          description: "User updated successfully",
        })
        await refetchUsers()
        setIsDialogOpen(false)
        setSelectedUser(null)
        editTargetIdRef.current = null
        resetForm()
      }
    } catch (error: any) {
      toast({
        title: "Error",
        description: error?.message || "Failed to update user",
        variant: "destructive",
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  // Handle delete user
  const handleDeleteUser = async () => {
    if (!selectedUser) return

    setIsSubmitting(true)
    try {
      const response = await userApi.delete(selectedUser.id)
      if (response.success) {
        toast({
          title: "Success",
          description: "User deleted successfully",
        })
        setIsDeleteDialogOpen(false)
        setSelectedUser(null)
        refetchUsers()
      }
    } catch (error: any) {
      toast({
        title: "Error",
        description: error?.message || "Failed to delete user",
        variant: "destructive",
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  // Open edit dialog with user data
  const openEditDialog = (user: User) => {
    setSelectedUser(user)
    // Normalize page_access: parse JSON string if TEXT column, then convert to PageAccessMap
    let pa: PageAccessMap = {}
    let pageAccessParsed: any = user.page_access
    if (typeof pageAccessParsed === 'string') {
      try { pageAccessParsed = JSON.parse(pageAccessParsed) } catch { pageAccessParsed = {} }
    }
    if (Array.isArray(pageAccessParsed)) {
      pageAccessParsed.forEach((p: string) => { pa[p] = 'modify' })
    } else if (pageAccessParsed && typeof pageAccessParsed === 'object') {
      pa = { ...pageAccessParsed } as PageAccessMap
    }
    // Normalize depo_access: parse JSON string (TEXT column) then ensure arrays
    let rawDepoAccess: Record<string, unknown> = {}
    const depoRaw = user.depo_access
    if (typeof depoRaw === 'string') {
      try { rawDepoAccess = JSON.parse(depoRaw) } catch { rawDepoAccess = {} }
    } else if (depoRaw && typeof depoRaw === 'object') {
      rawDepoAccess = depoRaw as Record<string, unknown>
    }
    const normalizedDepoAccess: Record<string, string[]> = {}
    Object.entries(rawDepoAccess).forEach(([page, val]) => {
      if (Array.isArray(val)) {
        normalizedDepoAccess[page] = val.map(String)
      } else if (typeof val === 'string') {
        // Handle PostgreSQL text array format like {Banari,Dallrajhara}
        normalizedDepoAccess[page] = (val as string)
          .replace(/^\{/, '').replace(/\}$/, '')
          .split(',')
          .map((s: string) => s.replace(/^"/, '').replace(/"$/, '').trim())
          .filter(Boolean)
      } else {
        normalizedDepoAccess[page] = []
      }
    })

    // Normalize features — extract master_tabs and order_punch_access separately
    let normalizedFeatures: Record<string, boolean> = { ...getDefaultPlanVehicleDocFeatures() }
    let masterTabAccess: MasterTabAccessMap = {}
    let orderPunchAccess: { is_order_through: string[], broker_name: string[], salesperson_name: string[], order_type: string[], order_category: string[] } = { is_order_through: [], broker_name: [], salesperson_name: [], order_type: [], order_category: [] }
    const hasMasterAccess = Array.isArray(pageAccessParsed)
      ? pageAccessParsed.includes("Master")
      : !!(pageAccessParsed && typeof pageAccessParsed === 'object' && pageAccessParsed["Master"]);

    if (user.features && typeof user.features === 'object' && !Array.isArray(user.features)) {
      const { master_tabs, order_punch_access, ...restFeatures } = user.features as any
      normalizedFeatures = { ...(restFeatures as Record<string, boolean>) }
      for (const docOpt of PLAN_VEHICLE_DOC_OPTIONS) {
        normalizedFeatures[docOpt.key] = isPlanVehicleDocRequired(restFeatures, docOpt.key)
      }
      if (order_punch_access && typeof order_punch_access === 'object') {
        orderPunchAccess = {
          is_order_through: Array.isArray(order_punch_access.is_order_through) ? order_punch_access.is_order_through.map(String) : [],
          broker_name: Array.isArray(order_punch_access.broker_name) ? order_punch_access.broker_name.map(String) : [],
          salesperson_name: Array.isArray(order_punch_access.salesperson_name) ? order_punch_access.salesperson_name.map(String) : [],
          order_type: Array.isArray(order_punch_access.order_type) ? order_punch_access.order_type.map(String) : [],
          order_category: Array.isArray(order_punch_access.order_category) ? order_punch_access.order_category.map(String) : []
        }
      }
      if (master_tabs && typeof master_tabs === 'object') {
        // Migrate old boolean format to new AccessLevel format
        const raw = master_tabs as Record<string, any>
        MASTER_TABS.forEach(t => {
          const val = raw[t.key]
          if (val === 'view_only' || val === 'modify') {
            masterTabAccess[t.key] = val
          } else if (val === true) {
            masterTabAccess[t.key] = 'modify'
          }
          // false / undefined → not in map (no access)
        })
      } else if (hasMasterAccess) {
        MASTER_TABS.forEach(t => { masterTabAccess[t.key] = 'modify' })
      }
    } else if (hasMasterAccess) {
      MASTER_TABS.forEach(t => { masterTabAccess[t.key] = 'modify' })
    }

    let normalizedMappedTo = emptyMappedTo()
    let rawMapped: any = user.mapped_to
    if (typeof rawMapped === "string") {
      try { rawMapped = JSON.parse(rawMapped) } catch { rawMapped = null }
    }
    if (rawMapped && typeof rawMapped === "object" && !Array.isArray(rawMapped)) {
      const allDos = Boolean(rawMapped.all_dos)
      const parseBucket = (b: any): MappedToBucket => {
        if (allDos) return { enabled: true, all: true, ids: [] }
        if (!b || typeof b !== "object") return emptyBucket()
        const enabled = Boolean(b.enabled)
        const all = enabled && Boolean(b.all)
        const ids = enabled && Array.isArray(b.ids) ? b.ids.map(Number).filter((n: number) => Number.isInteger(n) && n > 0) : []
        return { enabled, all, ids }
      }
      normalizedMappedTo = {
        all_dos: allDos,
        customer: parseBucket(rawMapped.customer),
        broker: parseBucket(rawMapped.broker),
        salesperson: parseBucket(rawMapped.salesperson),
        depot: parseBucket(rawMapped.depot),
      }
    }

    let normalizedDepartments: DepartmentAccessConfig = { all: isAdminRoleName(user.role), ids: [] }
    if (!isAdminRoleName(user.role) && user.departments && typeof user.departments === "object") {
      const rawDept: any = user.departments
      if (rawDept.all === true) {
        normalizedDepartments = { all: true, ids: [] }
      } else if (Array.isArray(rawDept.ids)) {
        normalizedDepartments = {
          all: false,
          ids: rawDept.ids.map(Number).filter((n: number) => Number.isInteger(n) && n > 0),
        }
      }
    }

    editTargetIdRef.current = user.id
    dropdownTouchedRef.current = false
    setFormData({
      username: user.username,
      password: "",
      email: user.email || "",
      phone_no: user.phone_no || "",
      status: user.status,
      role: user.role,
      page_access: pa,
      depo_access: normalizedDepoAccess,
      features: normalizedFeatures,
      master_tab_access: masterTabAccess,
      order_punch_access: orderPunchAccess,
      mapped_to: normalizedMappedTo,
      dropdown_access: parseDropdownAccess(user.dropdown_access ?? (user as any).dropdownAccess),
      departments: normalizedDepartments,
    })
    setIsDialogOpen(true)

    userApi.getById(user.id).then((res) => {
      if (!res?.success || !res?.data) return
      if (editTargetIdRef.current !== user.id || dropdownTouchedRef.current) return
      const fresh = res.data as User & { dropdownAccess?: any }
      setSelectedUser(fresh)
      setFormData((prev) => ({
        ...prev,
        dropdown_access: parseDropdownAccess(fresh.dropdown_access ?? fresh.dropdownAccess),
      }))
    }).catch(() => {})
  }

  // Open delete dialog
  const openDeleteDialog = (user: User) => {
    setSelectedUser(user)
    setIsDeleteDialogOpen(true)
  }

  // Toggle depo access for a specific page
  const toggleDepoAccess = (page: string, depoName: string) => {
    setFormData(prev => {
      const da = { ...prev.depo_access }
      const currentDepos = da[page] || []
      if (currentDepos.includes(depoName)) {
        da[page] = currentDepos.filter(d => d !== depoName)
      } else {
        da[page] = [...currentDepos, depoName]
      }
      return { ...prev, depo_access: da }
    })
  }

  // Toggle allowed "Is This Order Through" value for Order Punch access
  const toggleOrderThroughAccess = (value: string) => {
    setFormData(prev => {
      const current = prev.order_punch_access.is_order_through
      const next = current.includes(value) ? current.filter(v => v !== value) : [...current, value]
      return { ...prev, order_punch_access: { ...prev.order_punch_access, is_order_through: next } }
    })
  }

  // Toggle allowed broker name for Order Punch access
  const toggleBrokerNameAccess = (brokerName: string) => {
    setFormData(prev => {
      const current = prev.order_punch_access.broker_name
      const exists = current.some(b => b.toLowerCase() === brokerName.toLowerCase())
      const next = exists ? current.filter(b => b.toLowerCase() !== brokerName.toLowerCase()) : [...current, brokerName]
      return { ...prev, order_punch_access: { ...prev.order_punch_access, broker_name: next } }
    })
  }

  // Toggle allowed salesperson name for Order Punch access
  const toggleSalespersonNameAccess = (salespersonName: string) => {
    setFormData(prev => {
      const current = prev.order_punch_access.salesperson_name
      const exists = current.some(s => s.toLowerCase() === salespersonName.toLowerCase())
      const next = exists ? current.filter(s => s.toLowerCase() !== salespersonName.toLowerCase()) : [...current, salespersonName]
      return { ...prev, order_punch_access: { ...prev.order_punch_access, salesperson_name: next } }
    })
  }

  // Toggle allowed "Order Type" value for Order Punch access
  const toggleOrderTypeAccess = (value: string) => {
    setFormData(prev => {
      const current = prev.order_punch_access.order_type
      const next = current.includes(value) ? current.filter(v => v !== value) : [...current, value]
      return { ...prev, order_punch_access: { ...prev.order_punch_access, order_type: next } }
    })
  }

  // Toggle allowed "Order Category" value for Order Punch access
  const toggleOrderCategoryAccess = (value: string) => {
    setFormData(prev => {
      const current = prev.order_punch_access.order_category
      const next = current.includes(value) ? current.filter(v => v !== value) : [...current, value]
      return { ...prev, order_punch_access: { ...prev.order_punch_access, order_category: next } }
    })
  }

  const customerOptions = useMemo(
    () => buildUniqueOptions(customers, (c) => c.id, (c) => c.customer_name, (c) => c.customer_id),
    [customers]
  )
  const brokerOptions = useMemo(
    () => buildUniqueOptions(brokers, (b) => b.id, (b) => b.salesman_name, (b) => b.broker_id),
    [brokers]
  )
  const salespersonOptions = useMemo(
    () => buildUniqueOptions(salespersons, (s) => s.id, (s) => s.salesman_name, (s) => s.broker_id),
    [salespersons]
  )
  const depotOptions = useMemo(
    () => buildUniqueOptions(sortDepotsBanariFirst(depots), (d) => d.id, (d) => d.depot_name, (d) => d.depot_id),
    [depots]
  )
  const vehicleOptions = useMemo(
    () => buildUniqueOptions(vehicles, (v) => v.id, (v) => v.registration_no, (v) => v.vehicle_master_id),
    [vehicles]
  )
  const driverOptions = useMemo(
    () => buildUniqueOptions(drivers, (d) => d.id, (d) => d.driver_name, (d) => d.driver_master_id),
    [drivers]
  )
  const transporterOptions = useMemo(
    () => buildUniqueOptions(transporters, (t) => t.id, (t) => t.transporter_name, (t) => t.transport_master_id),
    [transporters]
  )
  const skuOptions = useMemo(
    () => buildUniqueOptions(finishedGoods, (s) => s.id, (s) => s.sku_name, (s) => s.sku_code),
    [finishedGoods]
  )
  const departmentOptions = useMemo(
    () => buildUniqueOptions(departmentsList, (d) => d.id, (d) => d.name),
    [departmentsList]
  )

  const departmentNameById = useMemo(() => {
    const map = new Map<number, string>()
    for (const d of departmentsList) {
      if (d?.id != null && d?.name) map.set(Number(d.id), String(d.name))
    }
    return map
  }, [departmentsList])

  const getUserDepartmentSummary = (u: User) => {
    if (isAdminRoleName(u.role) || u.departments?.all) return "All Departments"
    const ids = u.departments?.ids || []
    if (!ids.length) return "—"
    return ids.map((id) => departmentNameById.get(Number(id)) || `#${id}`).join(", ")
  }

  const departmentSelectedValues = useMemo(() => {
    if (isAdminRoleName(formData.role) || formData.departments.all) {
      return departmentOptions.map((o) => o.value)
    }
    return formData.departments.ids.map(String)
  }, [formData.role, formData.departments, departmentOptions])

  const handleRoleChange = (roleValue: string) => {
    setFormData((prev) => ({
      ...prev,
      role: roleValue,
      departments: isAdminRoleName(roleValue)
        ? { all: true, ids: [] }
        : prev.departments,
    }))
  }

  const handleDepartmentValuesChange = (nextStrIds: string[]) => {
    if (isAdminRoleName(formData.role)) return
    const allSelected = departmentOptions.length > 0 && departmentOptions.every((o) => nextStrIds.includes(o.value))
    const ids = nextStrIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)
    setFormData((prev) => ({
      ...prev,
      departments: allSelected ? { all: true, ids: [] } : { all: false, ids },
    }))
  }

  const optionsByKey: Record<MappedToKey, MultiComboboxOption[]> = useMemo(
    () => ({
      customer: customerOptions,
      broker: brokerOptions,
      salesperson: salespersonOptions,
      depot: depotOptions,
    }),
    [customerOptions, brokerOptions, salespersonOptions, depotOptions]
  )

  const dropdownOptionsByKey: Record<DropdownAccessKey, MultiComboboxOption[]> = useMemo(
    () => ({
      customer: customerOptions,
      broker: brokerOptions,
      salesperson: salespersonOptions,
      depot: depotOptions,
      vehicle: vehicleOptions,
      driver: driverOptions,
      transporter: transporterOptions,
      sku: skuOptions,
    }),
    [customerOptions, brokerOptions, salespersonOptions, depotOptions, vehicleOptions, driverOptions, transporterOptions, skuOptions]
  )

  const getMappedValues = (key: MappedToKey): string[] => {
    const bucket = formData.mapped_to[key]
    if (!bucket.enabled) return []
    const opts = optionsByKey[key]
    if (formData.mapped_to.all_dos || bucket.all) {
      return opts.map((o) => o.value)
    }
    return bucket.ids.map(String)
  }

  const updateDropdownAccess = (key: DropdownAccessKey, selectedStrIds: string[]) => {
    dropdownTouchedRef.current = true
    const opts = dropdownOptionsByKey[key]
    // "All" is stored as a flag so records added later stay visible too
    const all = opts.length > 0 && opts.every((o) => selectedStrIds.includes(o.value))
    setFormData((prev) => ({
      ...prev,
      dropdown_access: {
        ...prev.dropdown_access,
        [key]: { all, ids: all ? [] : selectedStrIds.map(Number).filter((n) => Number.isInteger(n) && n > 0) },
      },
    }))
  }

  const toggleAllDos = (checked: boolean) => {
    setFormData((prev) => {
      if (checked) {
        return {
          ...prev,
          mapped_to: {
            all_dos: true,
            customer: { enabled: true, all: true, ids: customerOptions.map((o) => Number(o.value)) },
            broker: { enabled: true, all: true, ids: brokerOptions.map((o) => Number(o.value)) },
            salesperson: { enabled: true, all: true, ids: salespersonOptions.map((o) => Number(o.value)) },
            depot: { enabled: true, all: true, ids: depotOptions.map((o) => Number(o.value)) },
          },
        }
      }
      return { ...prev, mapped_to: emptyMappedTo() }
    })
  }

  const toggleMappedCategory = (key: MappedToKey, checked: boolean) => {
    setFormData((prev) => {
      const nextBucket: MappedToBucket = checked
        ? { enabled: true, all: false, ids: prev.mapped_to[key].ids }
        : emptyBucket()
      const nextMapped: MappedToConfig = {
        ...prev.mapped_to,
        [key]: nextBucket,
      }
      nextMapped.all_dos =
        nextMapped.customer.enabled && nextMapped.customer.all &&
        nextMapped.broker.enabled && nextMapped.broker.all &&
        nextMapped.salesperson.enabled && nextMapped.salesperson.all &&
        nextMapped.depot.enabled && nextMapped.depot.all
      return { ...prev, mapped_to: nextMapped }
    })
  }

  const updateMappedSelection = (key: MappedToKey, selectedStrIds: string[]) => {
    const opts = optionsByKey[key]
    const allSelected = opts.length > 0 && opts.every((o) => selectedStrIds.includes(o.value))
    const ids = selectedStrIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)
    setFormData((prev) => {
      const nextMapped: MappedToConfig = {
        ...prev.mapped_to,
        [key]: {
          enabled: true,
          all: allSelected,
          ids,
        },
      }
      nextMapped.all_dos =
        nextMapped.customer.enabled && nextMapped.customer.all &&
        nextMapped.broker.enabled && nextMapped.broker.all &&
        nextMapped.salesperson.enabled && nextMapped.salesperson.all &&
        nextMapped.depot.enabled && nextMapped.depot.all
      return { ...prev, mapped_to: nextMapped }
    })
  }

  // Toggle page access on/off (default to 'modify' when first enabled)
  const togglePageAccess = (page: string) => {
    setFormData(prev => {
      const pa = { ...(prev.page_access as PageAccessMap) }
      if (pa[page]) {
        delete pa[page]
      } else {
        pa[page] = 'modify'
      }
      return { ...prev, page_access: pa }
    })
  }

  // Set access level for a page
  const setPageAccessLevel = (page: string, level: AccessLevel) => {
    setFormData(prev => ({
      ...prev,
      page_access: { ...(prev.page_access as PageAccessMap), [page]: level }
    }))
  }

  // Select all pages (all as 'modify')
  const selectAllPages = () => {
    const pa: PageAccessMap = {}
    PAGE_ACCESS_OPTIONS.forEach(p => { pa[p] = 'modify' })
    setFormData(prev => ({ ...prev, page_access: pa }))
  }

  // Deselect all pages
  const deselectAllPages = () => {
    setFormData(prev => ({ ...prev, page_access: {} }))
  }

  // Master tab access helpers
  const toggleMasterTab = (key: string) => {
    setFormData(prev => {
      const current = { ...prev.master_tab_access } as MasterTabAccessMap
      if (current[key]) {
        delete current[key]
      } else {
        current[key] = 'modify'
      }
      return { ...prev, master_tab_access: current }
    })
  }
  const setMasterTabLevel = (key: string, level: AccessLevel) => {
    setFormData(prev => ({
      ...prev,
      master_tab_access: { ...prev.master_tab_access, [key]: level } as MasterTabAccessMap
    }))
  }
  const selectAllMasterTabs = () => {
    const all: MasterTabAccessMap = {}
    MASTER_TABS.forEach(t => { all[t.key] = 'modify' })
    setFormData(prev => ({ ...prev, master_tab_access: all }))
  }
  const deselectAllMasterTabs = () => {
    setFormData(prev => ({ ...prev, master_tab_access: {} as MasterTabAccessMap }))
  }

  // Helper: is a page enabled in the form
  const isPageEnabled = (page: string) => {
    return !!(formData.page_access as PageAccessMap)[page]
  }

  // Helper: get level for a page in the form
  const getPageLevel = (page: string): AccessLevel => {
    return (formData.page_access as PageAccessMap)[page] || 'modify'
  }

  // Helper: count enabled pages for display in table
  const getPageAccessCount = (user: User): number => {
    if (!user.page_access) return 0
    let parsed: any = user.page_access
    if (typeof parsed === 'string') {
      try { parsed = JSON.parse(parsed) } catch { return 0 }
    }
    if (Array.isArray(parsed)) return parsed.length
    if (parsed && typeof parsed === 'object') return Object.keys(parsed).length
    return 0
  }

  const allPagesSelected = PAGE_ACCESS_OPTIONS.every(isPageEnabled)
  // "Master" is excluded from page-wise view/modify: its access is binary (the checkbox
  // grants access), and per-tab view/modify is controlled in the Accessible Master Tabs section.
  const enabledPages = PAGE_ACCESS_OPTIONS.filter(p => p !== "Master" && isPageEnabled(p))
  const enabledDepotPages = DEPOT_SCOPED_PAGES.filter(isPageEnabled)

  const roleBadgeClass = (role: string) =>
    role === "super_admin"
      ? "border-purple-300 text-purple-700 bg-purple-50"
      : role === "admin"
        ? "border-blue-300 text-blue-700 bg-blue-50"
        : "border-slate-200 text-slate-600 bg-slate-50"

  return (
    <div className="space-y-6 p-4 md:p-6 max-w-[1400px] mx-auto">
      {/* Gradient Header Banner */}
      <div className="bg-gradient-to-br from-blue-100 via-purple-50 to-blue-50 rounded-xl border border-blue-100/60">
        <div className="flex justify-between items-center p-5">
          <div className="flex gap-3 items-center">
            <div className="h-12 w-12 rounded-xl bg-white/70 border border-white flex items-center justify-center shadow-sm">
              <Settings className="h-6 w-6 text-primary" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Settings</h1>
              <p className="text-xs sm:text-sm text-muted-foreground">Manage system configuration and user access</p>
            </div>
          </div>
          <SidebarTrigger />
        </div>
      </div>


      {/* User Access Management Header */}
      <div className="pt-2">
        <h2 className="text-base font-bold text-slate-900">User Access Management</h2>
        <p className="text-xs text-slate-500">Configure user credentials, roles, and granular page permissions</p>
      </div>

      {/* Toolbar: search + actions */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div className="relative w-full sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <Input
            placeholder="Search by name, email, role..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9"
          />
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <Button variant="outline" onClick={() => refetchUsers()} disabled={isUsersLoading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${isUsersLoading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button
            onClick={openCreateDialog}
            disabled={isReadOnly}
            title={isReadOnly ? "View Only Access" : "Create User"}
          >
            <UserPlus className="mr-2 h-4 w-4" />
            Create User
          </Button>
        </div>
      </div>

      {/* Users Table */}
      <ScrollArea className="rounded-md border bg-white h-[64dvh]">
        <table className="w-full caption-bottom text-sm min-w-[760px]">
          <thead className="[&_tr]:border-b">
            <tr className="border-b bg-slate-50/70">
              <th className="h-11 px-4 text-left align-middle font-semibold text-slate-600 w-[70px]">ID</th>
              <th className="h-11 px-4 text-left align-middle font-semibold text-slate-600">Username</th>
              <th className="h-11 px-4 text-left align-middle font-semibold text-slate-600">Email</th>
              <th className="h-11 px-4 text-left align-middle font-semibold text-slate-600">Role</th>
              <th className="h-11 px-4 text-left align-middle font-semibold text-slate-600">Department</th>
              <th className="h-11 px-4 text-center align-middle font-semibold text-slate-600">Status</th>
              <th className="h-11 px-4 text-center align-middle font-semibold text-slate-600">Permissions</th>
              <th className="h-11 px-4 text-center align-middle font-semibold text-slate-600 w-[120px]">Actions</th>
            </tr>
          </thead>
          <tbody className="[&_tr:last-child]:border-0">
            {isUsersLoading && users.length === 0 ? (
              [...Array(6)].map((_, i) => (
                <tr key={i} className="border-b">
                  {[...Array(8)].map((_, j) => (
                    <td key={j} className="px-4 py-3">
                      <div className="h-4 w-full bg-slate-100 animate-pulse rounded" />
                    </td>
                  ))}
                </tr>
              ))
            ) : filteredUsers.length === 0 ? (
              <tr>
                <td colSpan={8} className="text-center py-20">
                  <div className="flex flex-col items-center justify-center gap-3 text-muted-foreground">
                    <Users className="h-12 w-12 text-slate-300" />
                    <div>
                      <p className="font-semibold text-slate-600">No users found</p>
                      <p className="text-sm text-slate-400">
                        {searchQuery ? "Try a different keyword." : 'Click "Create User" to add one.'}
                      </p>
                    </div>
                  </div>
                </td>
              </tr>
            ) : (
              filteredUsers.map((user) => (
                <tr key={user.id} className="border-b hover:bg-slate-50/60 transition-colors">
                  <td className="px-4 py-3 align-middle font-medium text-slate-500">{user.id}</td>
                  <td className="px-4 py-3 align-middle font-semibold text-slate-800">{user.username}</td>
                  <td className="px-4 py-3 align-middle text-slate-600 max-w-[220px] truncate">{user.email || "—"}</td>
                  <td className="px-4 py-3 align-middle">
                    <Badge variant="outline" className={`rounded-full ${roleBadgeClass(user.role)}`}>
                      <Shield className="h-3 w-3 mr-1" />
                      {roleLabel(user.role)}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 align-middle text-xs text-slate-600 max-w-[200px] truncate" title={getUserDepartmentSummary(user)}>
                    {getUserDepartmentSummary(user)}
                  </td>
                  <td className="px-4 py-3 align-middle text-center">
                    <Badge
                      variant={user.status === "active" ? "default" : "secondary"}
                      className={`rounded-full ${user.status === "active" ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-100" : ""}`}
                    >
                      {user.status}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 align-middle">
                    <div className="grid place-items-center">
                      <Button
                        variant="secondary"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => openEditDialog(user)}
                      >
                        <Eye className="w-3 h-3 mr-1.5" />
                        View Permissions
                        <span className="ml-1.5 text-[10px] text-slate-500">({getPageAccessCount(user)})</span>
                      </Button>
                    </div>
                  </td>
                  <td className="px-4 py-3 align-middle">
                    <div className="flex items-center justify-center gap-1">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 px-2"
                        onClick={() => openEditDialog(user)}
                        disabled={isReadOnly}
                        title={isReadOnly ? "View Only Access" : "Edit User"}
                      >
                        <Pencil className="h-3.5 w-3.5 sm:mr-1" />
                        <span className="hidden sm:inline">Edit</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 px-2 text-destructive hover:text-destructive hover:bg-destructive/10"
                        onClick={() => openDeleteDialog(user)}
                        disabled={isReadOnly}
                        title={isReadOnly ? "View Only Access" : "Delete User"}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        <div ref={loadMoreRef} className="py-4 flex justify-center">
          {isFetchingNextPage && (
            <div className="flex items-center gap-2 text-primary text-xs font-semibold">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Loading more users…</span>
            </div>
          )}
          {!hasNextPage && users.length > 0 && (
            <span className="text-xs text-muted-foreground">All {users.length} users loaded</span>
          )}
        </div>
      </ScrollArea>

      {/* Footer */}
      <div className="flex items-center justify-center pt-6">
        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-[0.3em]">
          Powered by Botivate
        </p>
      </div>

      {/* Create / Edit Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={(open) => {
        setIsDialogOpen(open)
        if (!open) {
          resetForm()
          setSelectedUser(null)
        }
      }}>
        <DialogContent className="w-full max-w-[95vw] sm:max-w-6xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-lg">
              {selectedUser ? "Edit" : "Create"} User Access
            </DialogTitle>
            <DialogDescription>
              {selectedUser
                ? `Update details and permissions for ${selectedUser.username}.`
                : "Create a new user account with role and page access permissions."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-7 py-2">
            {/* Basic details */}
            <div className="grid md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="user-username">Username *</Label>
                <Input
                  id="user-username"
                  value={formData.username}
                  onChange={(e) => setFormData(prev => ({ ...prev, username: e.target.value }))}
                  placeholder="Enter username"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="user-email">Email</Label>
                <Input
                  id="user-email"
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData(prev => ({ ...prev, email: e.target.value }))}
                  placeholder="Enter email"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="user-password">Password {selectedUser ? "" : "*"}</Label>
                <div className="relative">
                  <Input
                    id="user-password"
                    type={showPassword ? "text" : "password"}
                    value={formData.password}
                    onChange={(e) => setFormData(prev => ({ ...prev, password: e.target.value }))}
                    placeholder={selectedUser ? "Leave blank to keep current" : "Enter password"}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent"
                    onClick={() => setShowPassword(!showPassword)}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </Button>
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="user-phone">Phone Number</Label>
                <Input
                  id="user-phone"
                  value={formData.phone_no}
                  onChange={(e) => setFormData(prev => ({ ...prev, phone_no: e.target.value }))}
                  placeholder="Enter phone number"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="user-role">Role *</Label>
                <Select
                  value={formData.role}
                  onValueChange={handleRoleChange}
                >
                  <SelectTrigger id="user-role">
                    <SelectValue placeholder="Select role" />
                  </SelectTrigger>
                  <SelectContent>
                    {availableRoles.map((role) => (
                      <SelectItem key={role} value={role}>
                        {roleLabel(role)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Department</Label>
                {isDepartmentsLoading ? (
                  <div className="flex items-center gap-1.5 h-10 text-xs text-slate-400">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading departments…
                  </div>
                ) : (
                  <MultiCombobox
                    options={departmentOptions}
                    values={departmentSelectedValues}
                    onValuesChange={handleDepartmentValuesChange}
                    placeholder={isAdminRoleName(formData.role) ? "All Departments" : "Select departments..."}
                    searchPlaceholder="Search departments..."
                    emptyText="No departments found."
                    allLabel="All Departments"
                    disabled={isAdminRoleName(formData.role)}
                    showSelectedList={!isAdminRoleName(formData.role) && !formData.departments.all && departmentSelectedValues.length <= 8}
                    className="h-10 text-sm"
                  />
                )}
                {isAdminRoleName(formData.role) && (
                  <p className="text-[11px] text-muted-foreground">
                    Super Admin &amp; Admin have all departments selected by default and cannot be modified.
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="user-status">Status</Label>
                <Select
                  value={formData.status}
                  onValueChange={(value) => setFormData(prev => ({ ...prev, status: value }))}
                >
                  <SelectTrigger id="user-status">
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUSES.map((status) => (
                      <SelectItem key={status} value={status}>
                        {status.charAt(0).toUpperCase() + status.slice(1)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Page Access */}
            <div className="space-y-2">
              <div className="flex justify-between items-end">
                <Label className="text-md">Page Access</Label>
                <div className="flex items-center gap-2 pb-1">
                  <Checkbox
                    id="select-all-pages"
                    checked={allPagesSelected}
                    onCheckedChange={(checked) => (checked ? selectAllPages() : deselectAllPages())}
                  />
                  <label htmlFor="select-all-pages" className="text-sm font-bold cursor-pointer">
                    Select All
                  </label>
                </div>
              </div>
              <div
                className="grid md:grid-flow-col md:grid-cols-5 gap-2 p-3 border rounded-md max-h-[340px] overflow-y-auto"
                style={{ gridTemplateRows: `repeat(${Math.ceil(PAGE_ACCESS_SORTED.length / 5)}, minmax(0, auto))` }}
              >
                {PAGE_ACCESS_SORTED.map((page) => (
                  <div
                    key={page}
                    className={`flex h-full items-start gap-2 rounded-md border px-2.5 py-2 transition-colors ${
                      isPageEnabled(page) ? "border-blue-200 bg-blue-50/60" : "border-slate-200 bg-white/60 hover:bg-slate-50"
                    }`}
                  >
                    <Checkbox
                      id={`page-${page}`}
                      className="mt-0.5"
                      checked={isPageEnabled(page)}
                      onCheckedChange={() => togglePageAccess(page)}
                    />
                    <span className="w-6 shrink-0 text-right text-xs tabular-nums text-muted-foreground pt-0.5">
                      {PAGE_STAGE_NUMBER[page] !== undefined ? PAGE_STAGE_NUMBER[page] : ""}
                    </span>
                    <Label htmlFor={`page-${page}`} className="font-normal cursor-pointer text-sm leading-snug">
                      {page}
                    </Label>
                  </div>
                ))}
              </div>
            </div>

            {/* Page-wise Access Level (View / Modify) */}
            {enabledPages.length > 0 && (
              <div className="space-y-2">
                <Label className="text-md">Page-wise Access Level</Label>
                <div className="grid md:grid-cols-2 gap-3 p-4 border rounded-md max-h-[240px] overflow-y-auto">
                  {enabledPages.map((page) => (
                    <div key={page} className="flex items-center justify-between gap-2">
                      <span className="text-sm font-light truncate">{page}</span>
                      <Select
                        clearable={false}
                        value={getPageLevel(page)}
                        onValueChange={(val) => setPageAccessLevel(page, val as AccessLevel)}
                      >
                        <SelectTrigger className="w-28 h-7 text-xs shrink-0">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="modify">Modify</SelectItem>
                          <SelectItem value="view_only">View Only</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Location (Depot) Access */}
            {enabledDepotPages.length > 0 && (
              <div className="space-y-2">
                <Label className="text-md">Location Access</Label>
                <div className="space-y-4 p-4 border rounded-md max-h-[280px] overflow-y-auto">
                  {enabledDepotPages.map((page) => (
                    <div key={page} className="space-y-2">
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-500">{page}</p>
                      {isDepotsLoading ? (
                        <div className="flex items-center gap-1 text-xs text-slate-400">
                          <Loader2 className="h-3 w-3 animate-spin" /> Fetching depots…
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                          {Array.isArray(depots) && depots.map((depo, idx) => (
                            <div key={`${depo.depot_id || idx}-${page}`} className="flex items-center gap-2">
                              <Checkbox
                                id={`depo-${page}-${depo.depot_id}`}
                                checked={(formData.depo_access[page] || []).some(d => d.toLowerCase() === depo.depot_name.toLowerCase())}
                                onCheckedChange={() => toggleDepoAccess(page, depo.depot_name)}
                              />
                              <Label htmlFor={`depo-${page}-${depo.depot_id}`} className="text-xs font-normal cursor-pointer uppercase">
                                {depo.depot_name}
                              </Label>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Order Punch Field Access (Is This Order Through / Broker Name) */}
            {isPageEnabled('Order Punch') && (
              <div className="space-y-2">
                <Label className="text-md">Order Punch Field Access</Label>
                <div className="space-y-4 p-4 border rounded-md max-h-[320px] overflow-y-auto">
                  <div className="space-y-2">
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Order Category</p>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                      {ORDER_CATEGORY_OPTIONS.map(opt => (
                        <div key={opt.value} className="flex items-center gap-2">
                          <Checkbox
                            id={`order-category-${opt.value}`}
                            checked={formData.order_punch_access.order_category.includes(opt.value)}
                            onCheckedChange={() => toggleOrderCategoryAccess(opt.value)}
                          />
                          <Label htmlFor={`order-category-${opt.value}`} className="text-xs font-normal cursor-pointer">
                            {opt.label}
                          </Label>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-2">
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Order Type</p>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                      {ORDER_TYPE_OPTIONS.map(opt => (
                        <div key={opt.value} className="flex items-center gap-2">
                          <Checkbox
                            id={`order-type-${opt.value}`}
                            checked={formData.order_punch_access.order_type.includes(opt.value)}
                            onCheckedChange={() => toggleOrderTypeAccess(opt.value)}
                          />
                          <Label htmlFor={`order-type-${opt.value}`} className="text-xs font-normal cursor-pointer">
                            {opt.label}
                          </Label>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-2">
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Is This Order Through</p>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                      {ORDER_THROUGH_OPTIONS.map(opt => (
                        <div key={opt} className="flex items-center gap-2">
                          <Checkbox
                            id={`order-through-${opt}`}
                            checked={formData.order_punch_access.is_order_through.includes(opt)}
                            onCheckedChange={() => toggleOrderThroughAccess(opt)}
                          />
                          <Label htmlFor={`order-through-${opt}`} className="text-xs font-normal cursor-pointer">
                            {opt}
                          </Label>
                        </div>
                      ))}
                    </div>
                  </div>
                  {formData.order_punch_access.is_order_through.includes("Broker") && (
                    <div className="space-y-2">
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Broker Name</p>
                      {isBrokersLoading ? (
                        <div className="flex items-center gap-1 text-xs text-slate-400">
                          <Loader2 className="h-3 w-3 animate-spin" /> Fetching brokers…
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                          {brokers.map((b, idx) => (
                            <div key={b.id || idx} className="flex items-center gap-2">
                              <Checkbox
                                id={`broker-access-${b.id || idx}`}
                                checked={formData.order_punch_access.broker_name.some(n => n.toLowerCase() === (b.salesman_name || "").toLowerCase())}
                                onCheckedChange={() => toggleBrokerNameAccess(b.salesman_name)}
                              />
                              <Label htmlFor={`broker-access-${b.id || idx}`} className="text-xs font-normal cursor-pointer truncate">
                                {b.salesman_name}
                              </Label>
                              <StatusBadge status={b.status} />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {formData.order_punch_access.is_order_through.includes("Salesperson") && (
                    <div className="space-y-2">
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Salesperson Name</p>
                      {isSalespersonsLoading ? (
                        <div className="flex items-center gap-1 text-xs text-slate-400">
                          <Loader2 className="h-3 w-3 animate-spin" /> Fetching salespersons…
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                          {salespersons.map((s, idx) => (
                            <div key={s.id || idx} className="flex items-center gap-2">
                              <Checkbox
                                id={`salesperson-access-${s.id || idx}`}
                                checked={formData.order_punch_access.salesperson_name.some(n => n.toLowerCase() === (s.salesman_name || "").toLowerCase())}
                                onCheckedChange={() => toggleSalespersonNameAccess(s.salesman_name)}
                              />
                              <Label htmlFor={`salesperson-access-${s.id || idx}`} className="text-xs font-normal cursor-pointer truncate">
                                {s.salesman_name}
                              </Label>
                              <StatusBadge status={s.status} />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Master Tabs */}
            {isPageEnabled('Master') && (
              <div className="space-y-2">
                <div className="flex justify-between items-end">
                  <Label className="text-md">Accessible Master Tabs</Label>
                  <div className="flex gap-2 pb-1">
                    <button type="button" onClick={selectAllMasterTabs} className="text-xs text-primary hover:underline">All</button>
                    <span className="text-xs text-slate-300">|</span>
                    <button type="button" onClick={deselectAllMasterTabs} className="text-xs text-primary hover:underline">None</button>
                  </div>
                </div>
                <div className="grid md:grid-cols-2 gap-3 p-4 border rounded-md max-h-[260px] overflow-y-auto">
                  {MASTER_TABS.map(tab => {
                    const tabEnabled = !!formData.master_tab_access[tab.key]
                    const tabLevel = (formData.master_tab_access as MasterTabAccessMap)[tab.key] || 'modify'
                    return (
                      <div key={tab.key} className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <Checkbox
                            id={`master-${tab.key}`}
                            checked={tabEnabled}
                            onCheckedChange={() => toggleMasterTab(tab.key)}
                          />
                          <Label htmlFor={`master-${tab.key}`} className="text-sm font-normal cursor-pointer truncate">{tab.label}</Label>
                        </div>
                        {tabEnabled && (
                          <Select
                            clearable={false}
                            value={tabLevel}
                            onValueChange={(val) => setMasterTabLevel(tab.key, val as AccessLevel)}
                          >
                            <SelectTrigger className="w-28 h-7 text-xs shrink-0">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="modify">Modify</SelectItem>
                              <SelectItem value="view_only">View Only</SelectItem>
                            </SelectContent>
                          </Select>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Features */}
            <div className="space-y-2">
              <Label className="text-md">Features</Label>
              <div className="grid md:grid-cols-2 gap-3 p-4 border rounded-md">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="feature-can_reorder_columns"
                    checked={!!formData.features.can_reorder_columns}
                    onCheckedChange={(checked) =>
                      setFormData(prev => ({ ...prev, features: { ...prev.features, can_reorder_columns: !!checked } }))
                    }
                  />
                  <Label htmlFor="feature-can_reorder_columns" className="text-sm cursor-pointer font-normal">
                    Can reorder columns
                  </Label>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="feature-can_approve_transport_bills"
                    checked={!!formData.features.can_approve_transport_bills}
                    onCheckedChange={(checked) =>
                      setFormData(prev => ({ ...prev, features: { ...prev.features, can_approve_transport_bills: !!checked } }))
                    }
                  />
                  <Label htmlFor="feature-can_approve_transport_bills" className="text-sm cursor-pointer font-normal">
                    Can approve Transport Bills
                  </Label>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="feature-can_approve_diesel_bills"
                    checked={!!formData.features.can_approve_diesel_bills}
                    onCheckedChange={(checked) =>
                      setFormData(prev => ({ ...prev, features: { ...prev.features, can_approve_diesel_bills: !!checked } }))
                    }
                  />
                  <Label htmlFor="feature-can_approve_diesel_bills" className="text-sm cursor-pointer font-normal">
                    Can approve Diesel Bills
                  </Label>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="feature-can_toggle_columns"
                    checked={!!formData.features.can_toggle_columns}
                    onCheckedChange={(checked) =>
                      setFormData(prev => ({ ...prev, features: { ...prev.features, can_toggle_columns: !!checked } }))
                    }
                  />
                  <Label htmlFor="feature-can_toggle_columns" className="text-sm cursor-pointer font-normal">
                    Can toggle columns
                  </Label>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="feature-can_sort_columns"
                    checked={!!formData.features.can_sort_columns}
                    onCheckedChange={(checked) =>
                      setFormData(prev => ({ ...prev, features: { ...prev.features, can_sort_columns: !!checked } }))
                    }
                  />
                  <Label htmlFor="feature-can_sort_columns" className="text-sm cursor-pointer font-normal">
                    Can sort columns (ascending / descending)
                  </Label>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="feature-gate_in_photos_mandatory"
                    checked={!!formData.features.gate_in_photos_mandatory}
                    onCheckedChange={(checked) =>
                      setFormData(prev => ({ ...prev, features: { ...prev.features, gate_in_photos_mandatory: !!checked } }))
                    }
                  />
                  <Label htmlFor="feature-gate_in_photos_mandatory" className="text-sm cursor-pointer font-normal">
                    Vehicle &amp; Driver Photos Compulsory at Gate-In
                  </Label>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="feature-can_revert"
                    checked={formData.role === "super_admin" || !!formData.features.can_revert}
                    disabled={!isSuperAdmin || formData.role === "super_admin"}
                    onCheckedChange={(checked) =>
                      setFormData(prev => ({ ...prev, features: { ...prev.features, can_revert: !!checked } }))
                    }
                  />
                  <Label
                    htmlFor="feature-can_revert"
                    className={`text-sm font-normal ${!isSuperAdmin ? "text-slate-400 cursor-not-allowed" : "cursor-pointer"}`}
                    title={!isSuperAdmin ? "Only Super Admin can grant or revoke revert authority" : undefined}
                  >
                    Can revert stages to previous page
                    {!isSuperAdmin && <span className="ml-1 text-[10px] text-slate-400">(Super Admin only)</span>}
                  </Label>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="feature-can_master_import_export"
                    checked={formData.role === "super_admin" || !!formData.features.can_master_import_export}
                    disabled={!isSuperAdmin || formData.role === "super_admin"}
                    onCheckedChange={(checked) =>
                      setFormData(prev => ({ ...prev, features: { ...prev.features, can_master_import_export: !!checked } }))
                    }
                  />
                  <Label
                    htmlFor="feature-can_master_import_export"
                    className={`text-sm font-normal ${!isSuperAdmin ? "text-slate-400 cursor-not-allowed" : "cursor-pointer"}`}
                    title={!isSuperAdmin ? "Only Super Admin can grant or revoke Master Import/Export access" : undefined}
                  >
                    Can import &amp; export in Masters
                    {!isSuperAdmin && <span className="ml-1 text-[10px] text-slate-400">(Super Admin only)</span>}
                  </Label>
                </div>
              </div>
            </div>

            {/* Plan Vehicle — Digital Documents Required */}
            <div className="space-y-2">
              {(() => {
                const enabledCount = PLAN_VEHICLE_DOC_OPTIONS.filter((opt) =>
                  isPlanVehicleDocRequired(formData.features, opt.key)
                ).length
                const setAllDocs = (val: boolean) => {
                  setFormData((prev) => {
                    const next = { ...prev.features }
                    for (const opt of PLAN_VEHICLE_DOC_OPTIONS) next[opt.key] = val
                    return { ...prev, features: next }
                  })
                }
                return (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-start gap-2.5">
                        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
                          <FileCheck2 className="h-4 w-4" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <Label className="text-sm font-semibold text-slate-900">
                              Plan Vehicle — Digital Documents
                            </Label>
                            <Badge
                              variant="outline"
                              className="h-5 rounded-full border-blue-200 bg-blue-50 px-2 text-[11px] font-semibold text-blue-700"
                            >
                              {enabledCount} / {PLAN_VEHICLE_DOC_OPTIONS.length} Compulsory
                            </Badge>
                          </div>
                          <p className="text-xs text-slate-500">
                            Toggle each vehicle document individually: checked documents are required/checked in Stage 5 (Plan Vehicle); unchecked documents are skipped for this user.
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 px-2.5 text-xs"
                          onClick={() => setAllDocs(true)}
                        >
                          Select All
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 px-2.5 text-xs text-slate-600"
                          onClick={() => setAllDocs(false)}
                        >
                          Clear All
                        </Button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {PLAN_VEHICLE_DOC_OPTIONS.map((doc) => {
                        const checked = isPlanVehicleDocRequired(formData.features, doc.key)
                        return (
                          <label
                            key={doc.key}
                            htmlFor={`feature-${doc.key}`}
                            className={`flex items-start gap-2.5 rounded-lg border p-3 cursor-pointer transition-all select-none ${
                              checked
                                ? "border-blue-200 bg-white shadow-2xs ring-1 ring-blue-100"
                                : "border-slate-200 bg-slate-50/80 hover:bg-white"
                            }`}
                          >
                            <Checkbox
                              id={`feature-${doc.key}`}
                              checked={checked}
                              className="mt-0.5 shrink-0"
                              onCheckedChange={(c) =>
                                setFormData((prev) => ({
                                  ...prev,
                                  features: { ...prev.features, [doc.key]: !!c },
                                }))
                              }
                            />
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="text-xs font-semibold text-slate-900 leading-tight">
                                  {doc.label}
                                </span>
                                <Badge
                                  variant="outline"
                                  className={`shrink-0 px-1.5 py-0 text-[10px] font-semibold ${
                                    checked
                                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                      : "border-slate-200 bg-slate-100 text-slate-500"
                                  }`}
                                >
                                  {checked ? "Required" : "Skipped"}
                                </Badge>
                              </div>
                              <p className="text-[11px] text-slate-500 leading-snug">
                                {doc.description}
                              </p>
                            </div>
                          </label>
                        )
                      })}
                    </div>
                  </div>
                )
              })()}
            </div>

            {/* Mapped to */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-md">Mapped to</Label>
                {!formData.mapped_to.all_dos &&
                  !formData.mapped_to.customer.enabled &&
                  !formData.mapped_to.broker.enabled &&
                  !formData.mapped_to.salesperson.enabled &&
                  !formData.mapped_to.depot.enabled && (
                    <span className="text-xs text-muted-foreground">
                      Not configured (defaults to All DOs until options are selected)
                    </span>
                  )}
              </div>
              <div className="space-y-3 p-4 border rounded-md">
                {/* 1. all DOs */}
                <div className="grid md:grid-cols-2 gap-3 items-center py-1">
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="mapped-all-dos"
                      checked={formData.mapped_to.all_dos}
                      onCheckedChange={(checked) => toggleAllDos(!!checked)}
                    />
                    <Label htmlFor="mapped-all-dos" className="text-sm cursor-pointer font-medium">
                      1. all DOs
                    </Label>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Auto-selects all customers, brokers, salespersons &amp; depots
                  </div>
                </div>

                {(
                  [
                    {
                      key: "customer" as MappedToKey,
                      label: "2. all DOs of one or more customer(s)",
                      allLabel: "all customers",
                      placeholder: "Select customers...",
                      searchPlaceholder: "Search customers...",
                      loading: isCustomersLoading,
                    },
                    {
                      key: "broker" as MappedToKey,
                      label: "3. all DOs of one or more broker(s)",
                      allLabel: "all brokers",
                      placeholder: "Select brokers...",
                      searchPlaceholder: "Search brokers...",
                      loading: isBrokersLoading,
                    },
                    {
                      key: "salesperson" as MappedToKey,
                      label: "4. all DOs of one or more salesperson(s)",
                      allLabel: "all salespersons",
                      placeholder: "Select salespersons...",
                      searchPlaceholder: "Search salespersons...",
                      loading: isSalespersonsLoading,
                    },
                    {
                      key: "depot" as MappedToKey,
                      label: "5. all DOs of one or more depot(s)",
                      allLabel: "all depots",
                      placeholder: "Select depots...",
                      searchPlaceholder: "Search depots...",
                      loading: isDepotsLoading,
                    },
                  ] as const
                ).map((row) => {
                  const bucket = formData.mapped_to[row.key]
                  const checked = formData.mapped_to.all_dos || bucket.enabled
                  const opts = optionsByKey[row.key]
                  const vals = getMappedValues(row.key)
                  const showChips = checked && !bucket.all && !formData.mapped_to.all_dos && vals.length <= 10
                  return (
                    <div key={row.key} className="grid md:grid-cols-2 gap-3 items-start pt-2 border-t border-slate-100">
                      <div className="flex items-center gap-2 pt-2">
                        <Checkbox
                          id={`mapped-${row.key}`}
                          checked={checked}
                          onCheckedChange={(c) => toggleMappedCategory(row.key, !!c)}
                        />
                        <Label htmlFor={`mapped-${row.key}`} className="text-sm cursor-pointer font-normal">
                          {row.label}
                        </Label>
                      </div>
                      <div className="min-w-0">
                        {row.loading ? (
                          <div className="flex items-center gap-1.5 h-9 text-xs text-slate-400">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading {row.key}s…
                          </div>
                        ) : (
                          <MultiCombobox
                            options={opts}
                            values={vals}
                            onValuesChange={(next) => updateMappedSelection(row.key, next)}
                            placeholder={row.placeholder}
                            searchPlaceholder={row.searchPlaceholder}
                            allLabel={row.allLabel}
                            disabled={!checked}
                            showSelectedList={showChips}
                            className="h-9 text-xs"
                          />
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Dropdown & Master Visibility */}
            <div className="space-y-2">
              <Label className="text-md">Dropdown & Master Visibility</Label>
              <div className="space-y-3 p-4 border rounded-md">
                <p className="text-xs text-muted-foreground">
                  {isAdminRoleName(formData.role)
                    ? "Admins always see every record in dropdowns and masters."
                    : "This user will see only the records selected here in dropdowns and Master pages across the project. If nothing is selected, both stay empty."}
                </p>
                {!isAdminRoleName(formData.role) &&
                  DROPDOWN_ACCESS_ROWS.map((row) => {
                    const bucket = formData.dropdown_access[row.key]
                    const opts = dropdownOptionsByKey[row.key]
                    const vals = bucket.all ? opts.map((o) => o.value) : bucket.ids.map(String)
                    const loading = {
                      customer: isCustomersLoading,
                      broker: isBrokersLoading,
                      salesperson: isSalespersonsLoading,
                      depot: isDepotsLoading,
                      vehicle: isVehiclesLoading,
                      driver: isDriversLoading,
                      transporter: isTransportersLoading,
                      sku: isFinishedGoodsLoading,
                    }[row.key]
                    return (
                      <div key={row.key} className="grid md:grid-cols-2 gap-3 items-start pt-2 border-t border-slate-100">
                        <Label className="text-sm font-normal pt-2">{row.label}</Label>
                        <div className="min-w-0">
                          {loading ? (
                            <div className="flex items-center gap-1.5 h-9 text-xs text-slate-400">
                              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading {row.plural}…
                            </div>
                          ) : (
                            <MultiCombobox
                              options={opts}
                              values={vals}
                              onValuesChange={(next) => updateDropdownAccess(row.key, next)}
                              placeholder={`No ${row.plural} selected`}
                              searchPlaceholder={`Search ${row.plural}...`}
                              allLabel={`All ${row.plural}`}
                              showSelectedList={!bucket.all && vals.length <= 10}
                              className="h-9 text-xs"
                            />
                          )}
                        </div>
                      </div>
                    )
                  })}
              </div>
            </div>

          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
              Close
            </Button>
            <Button onClick={handleSubmit} disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {selectedUser ? "Save Changes" : "Create User"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Are you sure?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete the user "{selectedUser?.username}". This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteUser}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={isSubmitting}
            >
              {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
