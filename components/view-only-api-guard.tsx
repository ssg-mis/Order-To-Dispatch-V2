"use client"

import { useEffect } from "react"
import { usePathname } from "next/navigation"
import { useAuth } from "@/hooks/use-auth"
import { setViewOnlyApiGuard } from "@/lib/api-service"

/**
 * Mount once (inside AuthProvider). While the signed-in user is view-only for the page they are on, every write
 * request is refused client-side (see setViewOnlyApiGuard in lib/api-service.ts).
 * The Master page is left out: it has its own per-tab view-only / modify rules.
 */
export function ViewOnlyApiGuard() {
  const { isReadOnly } = useAuth()
  const pathname = usePathname()
  const on = isReadOnly && !(pathname === "/master" || pathname.startsWith("/master/"))

  useEffect(() => {
    setViewOnlyApiGuard(on)
    return () => setViewOnlyApiGuard(false)
  }, [on])

  return null
}
