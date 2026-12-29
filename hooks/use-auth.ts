"use client"

import { usePathname } from "next/navigation"
import { useAuthContext } from "@/contexts/auth-context"

type PageAccessMap = Record<string, 'view_only' | 'modify'>

// URL path → page name mapping (matches PAGE_ACCESS_OPTIONS in settings)
const URL_TO_PAGE: Record<string, string> = {
  '/': 'Dashboard',
  '/commitment-punch': 'Commitment Punch',
  '/order-punch': 'Order Punch',
  '/order-punch/create': 'Order Punch',
  '/order-punch/modification-history': 'Order Punch',
  '/pre-approval': 'Pre Approval',
  '/approval-of-order': 'Approval of Order',
  '/dispatch-material': 'Dispatch Planning',
  '/plan-vehicle': 'Plan Vehicle',
  '/actual-dispatch': 'Actual Dispatch',
  '/security-approval': 'Security Guard Approval',
  '/make-invoice': 'Make Invoice',
  '/check-invoice': 'Check Invoice',
  '/final-invoice': 'Check Invoice', // Make Final Invoice is governed by the Check Invoice permission (see app-sidebar)
  '/gate-out': 'Gate Out',
  '/reach-vehicle': 'Reach Vehicle',
  '/unloading': 'Unloading',
  '/damage-adjustment': 'Damage Adjustment',
  '/return': 'Return',
  '/return-gate-pass': 'Return',
  '/unload-returned-stock': 'Unload Returned Stock',
  '/issue-return-documents': 'Issue Documents Against Returned Stock',
  '/transport-bills': 'Transport Bills',
  '/diesel-bills': 'Diesel Bills',
  '/collection': 'Collection',
  '/cd-exceptions': 'Collection',
  '/production': 'Production',
  '/inventory': 'Inventory',
  '/owner-dashboard': 'Owner Dashboard',
  '/system-flow': 'System Flow',
  '/gate-in': 'Gate In',
  '/variable-parameters': 'Variable Parameters',
  '/settings': 'Settings',
  '/set-turn-around-time': 'Set Turn Around Time',
  '/price-level': 'Price Level',
  '/master': 'Master',
  '/reports': 'Reports',
}

export function useAuth() {
  const { user, isAuthenticated, isLoading } = useAuthContext()
  const pathname = usePathname()

  /**
   * Returns 'modify' | 'view_only' | 'none' for a given page name.
   * Handles both old string[] format (all treated as 'modify') and
   * new object format { [pageName]: 'view_only' | 'modify' }.
   */
  const getPageAccess = (pageName: string): 'modify' | 'view_only' | 'none' => {
    if (!user || !user.page_access) return 'none'
    const pa = user.page_access
    if (Array.isArray(pa)) {
      return pa.includes(pageName) ? 'modify' : 'none'
    }
    return (pa as PageAccessMap)[pageName] || 'none'
  }

  // exact route first, otherwise the longest parent route (so /order-punch/123 counts as "Order Punch")
  const currentPageName =
    URL_TO_PAGE[pathname] ||
    Object.entries(URL_TO_PAGE)
      .filter(([url]) => url !== '/' && url !== '/master' && pathname.startsWith(url + '/'))
      .sort((a, b) => b[0].length - a[0].length)[0]?.[1] ||
    ''

  const isReadOnly = user?.role === 'pc' || getPageAccess(currentPageName) === 'view_only'
  const isAdmin = user?.role === 'admin' || user?.role === 'super_admin'

  const isFeatureEnabled = (feature: string): boolean => {
    return user?.features?.[feature] === true
  }

  const canRevert = user?.role === 'super_admin' || isFeatureEnabled('can_revert')
  const canMasterImportExport = user?.role === 'super_admin' || isFeatureEnabled('can_master_import_export')

  return {
    user,
    isAuthenticated,
    isLoading,
    isReadOnly,
    isAdmin,
    canRevert,
    canMasterImportExport,
    role: user?.role,
    getPageAccess,
    currentPageName,
    isFeatureEnabled,
  }
}
