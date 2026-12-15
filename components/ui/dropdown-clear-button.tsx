"use client"

import * as React from "react"
import { X } from "lucide-react"

import { cn } from "@/lib/utils"

interface DropdownClearButtonProps {
  onClear: () => void
  className?: string
  iconClassName?: string
}

/** Handles keyboard Delete on a dropdown trigger or open menu without hijacking active search text edits. */
export function handleDropdownClearKeyDown(
  e: React.KeyboardEvent,
  canClear: boolean,
  onClear: () => void
) {
  if (e.key !== "Delete" || !canClear) return
  if (
    (e.target instanceof HTMLInputElement && e.target.value !== "") ||
    (e.target instanceof HTMLTextAreaElement && e.target.value !== "")
  ) {
    return
  }
  e.preventDefault()
  e.stopPropagation()
  onClear()
}

/** Inline clear (×) button for dropdown triggers without nesting a native <button>. */
export function DropdownClearButton({
  onClear,
  className,
  iconClassName,
}: DropdownClearButtonProps) {
  return (
    <span
      role="button"
      tabIndex={-1}
      aria-label="Clear selection"
      title="Clear"
      className={cn(
        "flex h-4 w-4 shrink-0 items-center justify-center rounded-sm text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-700",
        className
      )}
      onPointerDown={(e) => {
        // Prevent the outer Trigger (Select/Popover) from opening on pointer down
        e.preventDefault()
        e.stopPropagation()
      }}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onClear()
      }}
    >
      <X className={cn("h-3.5 w-3.5", iconClassName)} />
    </span>
  )
}
