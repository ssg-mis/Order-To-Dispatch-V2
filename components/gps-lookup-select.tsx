"use client"

import { ReferenceLookupSelect } from "@/components/ui/reference-lookup-select"

export type GpsLookupType = "gps_company" | "gps_type" | "gps_installed_by"

/**
 * Dropdown for the vehicle GPS fields (GPS Company / GPS Type / GPS Installed By) with inline Add/Edit.
 */
export function GpsLookupSelect({
  type,
  value,
  onChange,
  placeholder = "Select",
  className,
}: {
  type: GpsLookupType
  value: string | null | undefined
  onChange: (val: string) => void
  placeholder?: string
  id?: string
  className?: string
}) {
  const raw = String(value || "").trim()

  return (
    <ReferenceLookupSelect
      type={type}
      valueKey="name"
      value={raw}
      legacyValue={raw}
      onValueChange={(val) => onChange(val)}
      placeholder={placeholder}
      className={className || "w-full text-xs"}
    />
  )
}
