"use client"

import * as React from "react"
import { Eye } from "lucide-react"

/**
 * Banner for a form a view-only user has opened: they can look through it and try it, but nothing is saved.
 * Pass children to replace the default text.
 */
export function ViewOnlyNotice({ className = "", children }: { className?: string; children?: React.ReactNode }) {
  return (
    <div
      className={`flex w-full items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 ${className}`}
      role="status"
    >
      <Eye className="h-4 w-4 shrink-0" />
      <span>{children ?? "View only: you can fill in this form to look around, but it cannot be saved."}</span>
    </div>
  )
}
