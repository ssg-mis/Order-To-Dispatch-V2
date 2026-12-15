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

/** Shared RTO Code (Reference) dropdown used by Vehicle Master, Driver Master, and their History modals. */
export function RtoCodeSelect({
  id = "rto_id",
  value,
  onValueChange,
  activeRtoCodes = [],
  placeholder = "Select RTO code",
  triggerClassName = "w-full text-xs",
}: RtoCodeSelectProps) {
  const resolvedRtoCodes = useActiveRtoCodes(activeRtoCodes)
  const stringValue = value ? String(value) : ""

  return (
    <Select value={stringValue} onValueChange={onValueChange}>
      <SelectTrigger id={id} className={triggerClassName}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {resolvedRtoCodes.length === 0 ? (
          <SelectItem value="__empty_rto__" disabled>
            No active RTO codes found
          </SelectItem>
        ) : (
          resolvedRtoCodes.map((r: any) => (
            <SelectItem key={String(r.id)} value={String(r.id)}>
              {r.code ? `${r.code} - ${r.rto_name || r.name}` : r.rto_name || r.name}
            </SelectItem>
          ))
        )}
      </SelectContent>
    </Select>
  )
}
