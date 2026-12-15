import * as React from "react"
import { cn } from "@/lib/utils"

export const isPrimaryGroupName = (name?: string | null) =>
  String(name ?? "").trim().toLowerCase() === "primary"

export function PrimaryDiamond({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 10 14" className={cn("h-3.5 w-2 shrink-0 text-slate-900", className)} aria-hidden="true">
      <path d="M5 0 L10 7 L5 14 L0 7 Z" fill="currentColor" />
    </svg>
  )
}

/** Group name text; "Primary" (the Tally root group) gets a diamond icon in front. */
export function GroupNameLabel({ name }: { name: React.ReactNode }) {
  if (typeof name === "string" && isPrimaryGroupName(name)) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <PrimaryDiamond />
        <span>{name}</span>
      </span>
    )
  }
  return <>{name}</>
}
