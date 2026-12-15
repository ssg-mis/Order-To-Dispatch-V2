"use client"

import { Combobox } from "@/components/ui/combobox"

/**
 * The one Ledger Group dropdown used across the project: searchable, and the selected group can be cleared
 * (unselected) with the x on the field (or by picking the selected group again).
 * `options` are ledger-group rows ({ id, group_name }); the value / onChange are the group id as a string
 * ("" = nothing selected).
 */
export function LedgerGroupSelect({
  options,
  value,
  onChange,
  placeholder = "Select ledger group",
  className,
  disabled,
}: {
  options: any[]
  value: string | number | null | undefined
  onChange: (val: string) => void
  placeholder?: string
  className?: string
  disabled?: boolean
}) {
  return (
    <Combobox
      clearable
      disabled={disabled}
      options={(options || []).map((g: any) => ({ value: String(g.id), label: g.group_name }))}
      value={value ? String(value) : ""}
      onValueChange={onChange}
      placeholder={placeholder}
      searchPlaceholder="Search ledger group..."
      emptyText="No ledger group found."
      className={className}
    />
  )
}
