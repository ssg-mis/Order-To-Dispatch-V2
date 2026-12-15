"use client"

import { useQuery } from "@tanstack/react-query"

import { lookupApi } from "@/lib/api-service"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

export type GpsLookupType = "gps_company" | "gps_type" | "gps_installed_by"

/**
 * Dropdown for the vehicle GPS fields (GPS Company / GPS Type / GPS Installed By). Options come from the
 * matching Reference Data master (Active rows only). A value already saved on the vehicle that is no longer
 * an active option (renamed / made inactive / typed before this became a dropdown) is still listed so the
 * record can be viewed and saved without silently losing it.
 */
export function GpsLookupSelect({
  type,
  value,
  onChange,
  placeholder = "Select",
  id,
  className,
}: {
  type: GpsLookupType
  value: string | null | undefined
  onChange: (val: string) => void
  placeholder?: string
  id?: string
  className?: string
}) {
  const { data } = useQuery({
    queryKey: ["small-masters", type],
    queryFn: async () => {
      const res = await lookupApi.getAll(type, { all: "true" })
      return res.success ? (res.data?.items || []).map((item: any) => ({ ...item, id: item.id ?? item.lookup_id })) : []
    },
    staleTime: 0,
  })

  const names: string[] = Array.from(
    new Set<string>(
      (data || [])
        .filter((r: any) => String(r?.status || "").trim().toLowerCase() === "active")
        .map((r: any) => String(r?.name || "").trim())
        .filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }))

  const raw = String(value || "").trim()
  const matched = names.find((n) => n.toLowerCase() === raw.toLowerCase())
  const selectValue = matched || raw
  const hasLegacy = Boolean(raw && !matched)

  return (
    <Select
      value={selectValue}
      onValueChange={(val) => {
        if (val !== selectValue) onChange(val)
      }}
    >
      <SelectTrigger id={id} className={className || "w-full text-xs"}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {names.length === 0 && !hasLegacy && (
          <SelectItem value="__none__" disabled>
            No options - add them in Reference Data
          </SelectItem>
        )}
        {names.map((n) => (
          <SelectItem key={n} value={n}>
            {n}
          </SelectItem>
        ))}
        {hasLegacy && <SelectItem value={raw}>{raw}</SelectItem>}
      </SelectContent>
    </Select>
  )
}
