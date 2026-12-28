"use client"
import Link from "next/link"
import {
  LayoutDashboard,
  PieChart,
  ClipboardPen,
  BadgeCheck,
  FileSearch,
  BookMarked,
  Truck,
  ShieldCheck,
  FileText,
  Gauge as Gate,
  PackageCheck,
  AlertCircle,
  FileCheck,
  Receipt,
  FileSignature,
  Factory,
  Car,
  Send,
  Settings2,
  LogOut,
  ChevronRight,
  BarChart2,
  Calculator,
  Save,
  Calendar,
  Handshake,
  Undo2,
  PackageOpen,
  Clock,
  Workflow,
  Warehouse,
  MapPin,
  Fuel,
  Tag,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react"
import { usePathname } from "next/navigation"
import { useMemo } from "react"
import { useToast } from "@/hooks/use-toast"
import { userApi } from "@/lib/api-service"
import { flushAllColumnPrefs } from "@/lib/column-prefs"
import { useAuth } from "@/hooks/use-auth"

import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarFooter,
  useSidebar,
} from "@/components/ui/sidebar"

const modules = [
  { title: "Dashboard", icon: LayoutDashboard, url: "/" },
  { title: "Owner Dashboard", icon: PieChart, url: "/owner-dashboard" },
  { title: "System Flow", icon: Workflow, url: "/system-flow" },
  { title: "Commitment Punch", icon: Handshake, url: "/commitment-punch" },
  { title: "Order Punch", icon: ClipboardPen, url: "/order-punch" },
  { title: "Pre Approval", icon: BadgeCheck, url: "/pre-approval" },
  { title: "Approval of Order", icon: FileSearch, url: "/approval-of-order" },
  { title: "Dispatch Planning", icon: PackageCheck, url: "/dispatch-material" },
  { title: "Plan Vehicle", icon: Truck, url: "/plan-vehicle" },
  { title: "Gate In", icon: Car, url: "/gate-in" },
  { title: "Actual Dispatch", icon: Send, url: "/actual-dispatch" },
  { title: "Security Guard Approval", icon: ShieldCheck, url: "/security-approval" },
  { title: "Make Invoice (Proforma)", icon: FileText, url: "/make-invoice" },
  { title: "Check Invoice", icon: FileCheck, url: "/check-invoice" },
  { title: "Make Final Invoice", icon: FileText, url: "/final-invoice" },
  { title: "Gate Out", icon: Gate, url: "/gate-out" },
  { title: "Reach Vehicle", icon: MapPin, url: "/reach-vehicle" },
  { title: "Unloading", icon: FileSignature, url: "/unloading" },
  { title: "Damage Adjustment", icon: AlertCircle, url: "/damage-adjustment" },
  { title: "Collection", icon: Receipt, url: "/collection" },
  { title: "CD Exceptions", icon: AlertCircle, url: "/cd-exceptions" },
  { title: "Return", icon: Undo2, url: "/return" },
  { title: "Unload Returned Stock", icon: PackageOpen, url: "/unload-returned-stock" },
  { title: "Issue Documents Against Returned Stock", icon: FileCheck, url: "/issue-return-documents" },
  { title: "Transport Bills", icon: Truck, url: "/transport-bills" },
  { title: "Diesel Bills", icon: Fuel, url: "/diesel-bills" },
  { title: "Variable Parameters", icon: Calculator, url: "/variable-parameters" },
  { title: "Set Turn Around Time", icon: Clock, url: "/set-turn-around-time" },
  { title: "Production", icon: Factory, url: "/production" },
  { title: "Price Level", icon: Tag, url: "/price-level" },
  { title: "Master", icon: BookMarked, url: "/master" },
  { title: "Inventory", icon: Warehouse, url: "/inventory" },
  { title: "Reports", icon: BarChart2, url: "/reports" },
  { title: "Settings", icon: Settings2, url: "/settings" },
]

export function AppSidebar() {
  const pathname = usePathname()
  const { user } = useAuth()
  const { toast } = useToast()
  const { state, isMobile, toggleSidebar } = useSidebar()
  const isCollapsed = !isMobile && state === "collapsed"

  const username = user?.username || ""
  const userRole = user?.role || ""

  const allowedModules = useMemo(() => {
    const pageAccess = user?.page_access
    if (!pageAccess) return []

    const permissionMapping: Record<string, string> = {
      "Make Invoice (Proforma)": "Make Invoice",
      "Make Final Invoice": "Check Invoice",
      "CD Exceptions": "Collection", // governed by the Collection permission
      "Confirm Material Receipt": "Confirm Material Receipt",
      "Damage Adjustment": "Damage Adjustment",
      "Owner Dashboard": "Owner Dashboard",
    }

    const hasAccess = (permissionName: string): boolean => {
      if (Array.isArray(pageAccess)) return pageAccess.includes(permissionName)
      return !!pageAccess[permissionName as keyof typeof pageAccess]
    }

    return modules.filter(module => {
      const permissionName = permissionMapping[module.title] || module.title
      // Price Level falls back to the Master permission until it is granted explicitly
      if (module.title === "Price Level") return hasAccess("Price Level") || hasAccess("Master")
      return hasAccess(permissionName)
    })
  }, [user])

  return (
    <Sidebar collapsible="icon" className="border-r-0">
      {/* Header */}
      <SidebarHeader className="p-0">
        <div
          className={`flex items-center transition-all duration-200 ${
            isCollapsed ? "flex-col justify-center gap-2 px-1.5 py-3" : "justify-between gap-2.5 px-4 py-4"
          }`}
          style={{
            background: "linear-gradient(135deg, oklch(0.10 0.05 260) 0%, oklch(0.16 0.06 255) 100%)",
            borderBottom: "1px solid oklch(0.25 0.06 255)",
          }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`flex items-center justify-center rounded-xl shadow-lg shrink-0 transition-all ${
                isCollapsed ? "h-8 w-8" : "h-9 w-9"
              }`}
              style={{
                background: "linear-gradient(135deg, oklch(0.54 0.22 265) 0%, oklch(0.44 0.20 280) 100%)",
                boxShadow: "0 4px 12px oklch(0.42 0.18 265 / 0.4)",
              }}
            >
              <PackageCheck className={isCollapsed ? "h-4 w-4 text-white" : "h-5 w-5 text-white"} />
            </div>
            <div className="flex flex-col min-w-0 group-data-[collapsible=icon]:hidden">
              <span className="font-black text-white text-sm tracking-tight leading-tight truncate">OMS Enterprise</span>
              <span className="text-[10px] font-semibold tracking-widest uppercase truncate" style={{ color: "oklch(0.65 0.12 265)" }}>
                Order Management
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={isCollapsed ? "Open sidebar" : "Close sidebar"}
            title={isCollapsed ? "Open sidebar" : "Close sidebar"}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/12 bg-white/6 text-slate-300 transition-all duration-150 hover:border-white/25 hover:bg-white/15 hover:text-white active:scale-95 cursor-pointer"
          >
            {isCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>
      </SidebarHeader>

      <SidebarContent className="py-3">
        <SidebarGroup>
          <SidebarGroupLabel
            className="px-4 mb-1 text-[9px] font-black uppercase tracking-[0.18em]"
            style={{ color: "oklch(0.50 0.05 255)" }}
          >
            Modules
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="gap-0.5 px-2">
              {allowedModules.map((item) => {
                const isActive = pathname === item.url
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton
                      asChild
                      isActive={isActive}
                      tooltip={item.title}
                      className={`
                        relative h-9 rounded-lg transition-all duration-200 ease-out
                        group-data-[collapsible=icon]:justify-center
                        ${isActive
                          ? "text-white font-semibold shadow-md"
                          : "font-medium hover:text-white"
                        }
                      `}
                      style={isActive ? {
                        background: "linear-gradient(90deg, oklch(0.42 0.18 265) 0%, oklch(0.48 0.20 260) 100%)",
                        boxShadow: "0 2px 10px oklch(0.42 0.18 265 / 0.35)",
                        color: "white",
                      } : {
                        color: "oklch(0.70 0.04 250)",
                      }}
                    >
                      <Link href={item.url} className="flex items-center gap-3 px-3 w-full group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
                        {isActive && (
                          <span
                            className="absolute left-0 inset-y-0 w-[3px] rounded-r-full"
                            style={{ background: "oklch(0.78 0.18 265)" }}
                          />
                        )}
                        <item.icon
                          className="h-4 w-4 shrink-0 transition-transform duration-200 group-hover:scale-105"
                          style={{ color: isActive ? "white" : "oklch(0.60 0.10 260)" }}
                        />
                        <span className="truncate text-[13px]">{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

      </SidebarContent>

      <SidebarFooter
        className="p-2"
        style={{ borderTop: "1px solid oklch(0.22 0.06 255)" }}
      >
        {/* User Info (visible when expanded) */}
        {username && (
          <div
            className="flex items-center gap-3 px-3 py-2 rounded-lg mb-1 group-data-[collapsible=icon]:hidden"
            style={{ background: "oklch(0.20 0.05 255)" }}
          >
            <div
              className="flex h-7 w-7 items-center justify-center rounded-lg shrink-0 text-xs font-black text-white"
              style={{ background: "oklch(0.42 0.18 265)" }}
            >
              {username.charAt(0).toUpperCase()}
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-[12px] font-bold text-white/90 capitalize truncate">{username}</span>
              <span className="text-[10px] capitalize" style={{ color: "oklch(0.55 0.06 255)" }}>{userRole || "user"}</span>
            </div>
          </div>
        )}
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Logout"
              className="h-9 rounded-lg font-medium transition-all duration-200"
              style={{ color: "oklch(0.62 0.12 25)" }}
              onClick={async () => {
                try {
                  await flushAllColumnPrefs()
                  await userApi.logout()
                } catch (e) {
                  console.error("Failed to call logout api:", e)
                } finally {
                  window.location.href = '/login'
                }
              }}
            >
              <LogOut className="h-4 w-4" />
              <span className="text-[13px]">Logout</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
