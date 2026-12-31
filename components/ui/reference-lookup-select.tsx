"use client"

import React, { useCallback, useMemo, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Pencil, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { AsyncCombobox, type AsyncComboboxOption } from "@/components/ui/async-combobox"
import { WithdrawEditButton } from "@/components/masters/PendingEditBadge"
import { LOOKUP_META, ReferenceDataQuickDialog } from "@/components/masters/modals/reference-data-quick-dialog"
import { formatDropdownLabel, bankSearchKeywords } from "@/lib/dropdown-masters"
import { districtApi, lookupApi, stateApi, subDistrictApi, type LookupType } from "@/lib/api-service"
import { matchesSearch } from "@/lib/search-utils"
import { useAuth } from "@/hooks/use-auth"
import { useToast } from "@/hooks/use-toast"

const EMPTY_ITEMS: any[] = []

const APPROVAL_BADGE: Record<"pending" | "edit_pending" | "approved", { label: string; className: string }> = {
  pending: { label: "Pending Approval", className: "text-amber-700 border-amber-300 bg-amber-50" },
  edit_pending: { label: "Edit Pending", className: "text-blue-700 border-blue-300 bg-blue-50" },
  approved: { label: "Approved", className: "text-emerald-700 border-emerald-300 bg-emerald-50" },
}

const getApprovalState = (item: any): "pending" | "edit_pending" | "approved" => {
  if (item?.approval_status === "pending" || item?.is_pending_new) return "pending"
  if (item?.has_pending_edit) return "edit_pending"
  return "approved"
}

export interface ReferenceLookupSelectProps {
  type: LookupType
  value?: string | number | null
  onValueChange: (value: string, selectedItem?: any) => void
  /** Whether option values use record `id` (FK dropdowns) or display `name` (text fields). */
  valueKey?: "id" | "name"
  /** Optional parent filters for cascading Location dropdowns (`district` / `sub_district`). */
  parentFilter?: {
    stateId?: number | string | null
    districtId?: number | string | null
  }
  /** Optional extra row filter. */
  filterOption?: (item: any) => boolean
  /** Custom option label formatter (defaults to formatDropdownLabel). */
  formatLabel?: (item: any) => string
  /** Optional custom formatter for the closed trigger label once an option is selected. */
  formatSelectedLabel?: (item: any) => string
  placeholder?: string
  searchPlaceholder?: string
  emptyText?: string
  disabled?: boolean
  className?: string
  /** Legacy saved value still allowed to display if absent from master rows. */
  legacyValue?: string | null
  /** Optional distinct label for a legacy un-listed value inside the open dropdown list. */
  legacyDropdownLabel?: string | null
  allowModify?: boolean
}

export function ReferenceLookupSelect({
  type,
  value,
  onValueChange,
  valueKey = "id",
  parentFilter,
  filterOption,
  formatLabel,
  formatSelectedLabel,
  placeholder,
  searchPlaceholder,
  emptyText,
  disabled = false,
  className,
  legacyValue,
  legacyDropdownLabel,
  allowModify = true,
}: ReferenceLookupSelectProps) {
  const { toast } = useToast()
  const { isReadOnly } = useAuth()
  const canModify = allowModify && !isReadOnly
  const meta = LOOKUP_META[type] || { label: type, withdrawMaster: "lookups" }

  const [reloadToken, setReloadToken] = useState(0)
  const [modalOpen, setModalOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<any | null>(null)

  const stateIdParam = parentFilter?.stateId ? String(parentFilter.stateId) : ""
  const districtIdParam = parentFilter?.districtId ? String(parentFilter.districtId) : ""

  const { data: allItems = EMPTY_ITEMS } = useQuery<any[]>({
    queryKey: ["ref-lookup", type, stateIdParam, districtIdParam, reloadToken],
    staleTime: 60 * 1000,
    queryFn: async () => {
      if (type === "state") {
        const res = await stateApi.getAll({ all: "true", includePending: "true" })
        return res?.success ? (res.data?.states || res.data || []) : []
      }
      if (type === "district") {
        const res = await districtApi.getAll({
          all: "true",
          includePending: "true",
          ...(stateIdParam ? { state_id: stateIdParam } : {}),
        })
        return res?.success ? (res.data?.districts || res.data || []) : []
      }
      if (type === "sub_district") {
        const res = await subDistrictApi.getAll({
          all: "true",
          includePending: "true",
          ...(districtIdParam ? { district_id: districtIdParam } : {}),
        })
        return res?.success ? (res.data?.sub_districts || res.data || []) : []
      }
      const res = await lookupApi.getAll(type, { all: "true", includePending: "true", page: 1, limit: 1000 })
      return res?.success ? (res.data?.items || []).map((i: any) => ({ ...i, id: i.id ?? i.lookup_id })) : []
    },
  })

  const getOptionValue = useCallback(
    (item: any): string => {
      if (valueKey === "name") {
        return String(item.name || item.state_name || item.district_name || item.sub_district_name || item.rto_name || "")
      }
      return String(item.id ?? item.lookup_id ?? "")
    },
    [valueKey]
  )

  const getOptionText = useCallback(
    (item: any): string => {
      if (formatLabel) return formatLabel(item)
      return formatDropdownLabel(type, item)
    },
    [formatLabel, type]
  )

  const getSelectedText = useCallback(
    (item: any): string => {
      if (formatSelectedLabel) return formatSelectedLabel(item)
      if (type === "insurance_company") return String(item.name || "")
      return getOptionText(item)
    },
    [formatSelectedLabel, getOptionText, type]
  )

  const visibleItems = useMemo(() => {
    return allItems.filter((item: any) => {
      const st = String(item?.status || "").trim().toLowerCase()
      const isPending = item?.approval_status === "pending" || item?.is_pending_new
      if (st !== "active" && !isPending) return false
      if (item?.approval_status === "rejected") return false
      if (filterOption && !filterOption(item)) return false
      return true
    })
  }, [allItems, filterOption])

  const stringValue = value != null && value !== "" ? String(value) : ""

  const displayLabel = useMemo(() => {
    if (!stringValue) return ""
    const matched = visibleItems.find((it) => getOptionValue(it) === stringValue)
    if (matched) return getSelectedText(matched)
    const fromAll = allItems.find((it) => getOptionValue(it) === stringValue)
    if (fromAll) return getSelectedText(fromAll)
    return legacyValue || stringValue
  }, [stringValue, visibleItems, allItems, getOptionValue, getSelectedText, legacyValue])

  const fetchOptions = useCallback(
    async (search: string, page: number) => {
      const filtered = visibleItems.filter((item: any) => {
        if (!search) return true
        const hay = [
          getOptionText(item),
          item.name,
          item.state_name,
          item.district_name,
          item.sub_district_name,
          item.short_name,
          item.code,
          item.gst_state_code,
          item.country,
          type === "bank_name" ? bankSearchKeywords(item) : "",
        ]
          .filter(Boolean)
          .join(" ")
        return matchesSearch(hay, search)
      })

      const pageSize = 25
      const slice = filtered.slice((page - 1) * pageSize, page * pageSize)
      const options: AsyncComboboxOption[] = slice.map((item: any) => {
        const label = getOptionText(item)
        const optVal = getOptionValue(item)
        const approvalState = getApprovalState(item)
        const badge = APPROVAL_BADGE[approvalState]
        const extraSub =
          type === "bank_name" && item.short_name
            ? `Short: ${item.short_name}${item.country ? ` · ${item.country}` : ""}`
            : undefined
        return {
          value: optVal,
          label,
          selectedLabel: getSelectedText(item),
          original: item,
          dropdownLabel: (
            <div className="flex flex-col min-w-0 py-0.5 text-left">
              <span className="flex items-center gap-1.5 min-w-0">
                <span className="font-medium text-slate-800 truncate">{label}</span>
                <span className={`shrink-0 rounded-full border px-1.5 text-[9px] font-medium leading-4 ${badge.className}`}>
                  {badge.label}
                </span>
              </span>
              {extraSub && <span className="text-[11px] text-slate-500 truncate">{extraSub}</span>}
            </div>
          ),
        }
      })

      // Ensure legacy un-listed value on an old record stays visible cleanly
      const legacyOptionLabel = legacyDropdownLabel || legacyValue || stringValue
      if (
        page === 1 &&
        stringValue &&
        !visibleItems.some((it) => getOptionValue(it) === stringValue) &&
        !allItems.some((it) => getOptionValue(it) === stringValue) &&
        (!search || matchesSearch(legacyOptionLabel, search))
      ) {
        options.unshift({
          value: stringValue,
          label: legacyOptionLabel,
          selectedLabel: legacyValue || stringValue,
          original: null,
        })
      }

      return {
        options,
        hasMore: page * pageSize < filtered.length,
      }
    },
    [visibleItems, allItems, getOptionText, getSelectedText, getOptionValue, type, stringValue, legacyValue, legacyDropdownLabel]
  )

  const defaultModalFields = useMemo(() => {
    const d: Record<string, any> = {}
    if (stateIdParam) d.state_id = stateIdParam
    if (districtIdParam) d.district_id = districtIdParam
    return d
  }, [stateIdParam, districtIdParam])

  return (
    <>
      <AsyncCombobox
        fetchOptions={fetchOptions}
        value={stringValue}
        displayLabel={displayLabel}
        reloadToken={`${reloadToken}:${visibleItems.length}:${stateIdParam}:${districtIdParam}`}
        onValueChange={(val) => {
          if (!val) {
            onValueChange("", undefined)
            return
          }
          const matched = visibleItems.find((it) => getOptionValue(it) === val)
          onValueChange(val, matched)
        }}
        placeholder={placeholder || `Select ${meta.label}...`}
        searchPlaceholder={searchPlaceholder || `Search ${meta.label.toLowerCase()}...`}
        emptyText={emptyText || `No ${meta.label.toLowerCase()} found.`}
        disabled={disabled}
        className={className}
        onBeforeSelect={(opt) => {
          if (opt.original && getApprovalState(opt.original) === "pending") {
            toast({
              title: "Pending Approval",
              description: `${meta.label} "${opt.label}" is awaiting approver verification and cannot be used yet.`,
              variant: "destructive",
            })
            return false
          }
          return true
        }}
        headerAction={
          canModify
            ? (close) => (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    close()
                    setEditingItem(null)
                    setModalOpen(true)
                  }}
                  className="w-full justify-center gap-1.5 h-8 text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-white border-dashed border-slate-300 bg-white"
                >
                  <Plus className="h-3.5 w-3.5 text-primary" />
                  <span>Add {meta.label}</span>
                </Button>
              )
            : undefined
        }
        renderItemAction={
          canModify
            ? (opt, close) => {
                if (!opt.original) return null
                const isPendingNew = getApprovalState(opt.original) === "pending"
                const hasPendingEdit = Boolean(opt.original?.has_pending_edit)
                return (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {hasPendingEdit && !isPendingNew && (
                      <WithdrawEditButton item={opt.original} master={meta.withdrawMaster} />
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={hasPendingEdit || isPendingNew}
                      title={
                        isPendingNew
                          ? "Awaiting approval"
                          : hasPendingEdit
                            ? "Edit pending approval - it can be edited again once approved, rejected or withdrawn"
                            : `Edit / Modify ${meta.label}`
                      }
                      onClick={() => {
                        if (hasPendingEdit || isPendingNew) return
                        close()
                        setEditingItem(opt.original)
                        setModalOpen(true)
                      }}
                      className="h-6 px-2 text-[11px] font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 rounded gap-1"
                    >
                      <Pencil className="h-3 w-3" />
                      <span>Edit</span>
                    </Button>
                  </div>
                )
              }
            : undefined
        }
      />

      {modalOpen && (
        <ReferenceDataQuickDialog
          open={modalOpen}
          onOpenChange={setModalOpen}
          category={type}
          editingItem={editingItem}
          defaults={defaultModalFields}
          onSaved={() => {
            setReloadToken((t) => t + 1)
          }}
        />
      )}
    </>
  )
}
