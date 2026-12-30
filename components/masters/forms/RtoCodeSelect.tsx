"use client"

import React from "react"
import { useQuery } from "@tanstack/react-query"
import { lookupApi } from "@/lib/api-service"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

/**
 * Resolves active `rto_code` Reference Data rows, falling back to a direct lookup query
 * when a form/modal is mounted without preloaded `activeRtoCodes` (e.g. Plan Vehicle).
 */
export function useActiveRtoCodes(providedRtoCodes: any[] = []) {
  const { data: fetchedRtoCodes } = useQuery({
    queryKey: ["small-masters", "rto_code"],
    queryFn: async () => {
      const res = await lookupApi.getAll("rto_code", { all: "true" })
      return res.success
        ? (res.data?.items || []).map((item: any) => ({ ...item, id: item.id ?? item.lookup_id }))
        : []
    },
    enabled: providedRtoCodes.length === 0,
    staleTime: 0,
  })

  return React.useMemo(() => {
    const source = providedRtoCodes.length > 0 ? providedRtoCodes : (fetchedRtoCodes || [])
    return source
      .map((item: any) => ({ ...item, id: item?.id ?? item?.lookup_id }))
      .filter((r: any) => r?.id != null && String(r?.status || "").trim().toLowerCase() === "active")
  }, [providedRtoCodes, fetchedRtoCodes])
}

interface RtoCodeSelectProps {
  id?: string
  value?: string | number | null
  onValueChange: (val: string) => void
  activeRtoCodes?: any[]
  placeholder?: string
  triggerClassName?: string
}

import { ReferenceLookupSelect } from "@/components/ui/reference-lookup-select"

/** Shared RTO Code (Reference) dropdown used by Vehicle Master, Driver Master, and their History modals. */
export function RtoCodeSelect({
  value,
  onValueChange,
  placeholder = "Select RTO code",
  triggerClassName = "w-full text-xs",
}: RtoCodeSelectProps) {
  const stringValue = value ? String(value) : ""

  return (
    <ReferenceLookupSelect
      type="rto_code"
      valueKey="id"
      value={stringValue}
      onValueChange={(val) => onValueChange(val)}
      placeholder={placeholder}
      searchPlaceholder="Search RTO code or city..."
      className={triggerClassName}
    />
  )
}
