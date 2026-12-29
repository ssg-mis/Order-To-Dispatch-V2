"use client"

import * as React from "react"
import { Combobox } from "@/components/ui/combobox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useAddressLocationMasters } from "@/hooks/use-address-masters"
import { cn } from "@/lib/utils"

export interface AddressLocationValue {
  state_id?: number | string | null
  district?: string | null
  sub_district?: string | null
  thana?: string | null
  post?: string | null
  city?: string | null
}

export type AddressLocationPatch = Partial<{
  state_id: number | null
  state: string
  district: string
  sub_district: string
  thana: string
  post: string
  city: string
}>

const sameId = (a: number | null | undefined, b: number | null | undefined) => a == null || b == null || a === b

/**
 * State -> District -> Sub-District are searchable dropdowns fed by the Reference Data masters.
 * Thana, Post, and City are plain free-text inputs disconnected from Reference Data masters.
 */
export function AddressLocationFields({
  value,
  activeStates,
  onChange,
  fieldClassName,
}: {
  value: AddressLocationValue
  activeStates: any[]
  onChange: (patch: AddressLocationPatch, changedLabel: string) => void
  /** extra classes for every input/dropdown trigger (e.g. "bg-white" on a tinted card) */
  fieldClassName?: string
}) {
  const { districts, subDistricts } = useAddressLocationMasters()

  const stateId = value.state_id ? Number(value.state_id) : null
  const selState = activeStates.find((s: any) => Number(s.id) === stateId)

  const selDistrict = districts.find((d) => d.name === value.district && sameId(d.state_id, stateId))

  const toOptions = (names: string[], current?: string | null) => {
    const uniq = Array.from(new Set(names.filter(Boolean))).sort((a, b) => a.localeCompare(b))
    // keep a saved value that is not in the master list visible
    if (current && !uniq.includes(current)) uniq.unshift(current)
    return uniq.map((n) => ({ value: n, label: n }))
  }

  const districtOptions = toOptions(
    districts.filter((d) => sameId(d.state_id, stateId)).map((d) => d.name),
    value.district
  )

  const districtIdsOfState = new Set(districts.filter((d) => sameId(d.state_id, stateId)).map((d) => d.id))
  const subOptions = toOptions(
    subDistricts
      .filter((s) => (selDistrict ? s.district_id === selDistrict.id : stateId ? s.district_id != null && districtIdsOfState.has(s.district_id) : true))
      .map((s) => s.name),
    value.sub_district
  )

  // District and Sub-District unlock sequentially from State (a saved value keeps its own field editable)
  const canDistrict = !!stateId || !!value.district
  const canSub = !!value.district || !!value.sub_district

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1.5">
          <Label className="text-xs font-medium text-slate-800">State</Label>
          <Combobox
            options={activeStates.map((s: any) => ({
              value: String(s.id),
              label: [s.gst_state_code, s.short_name, s.state_name].filter(Boolean).join(" "),
            }))}
            value={value.state_id ? String(value.state_id) : ""}
            onValueChange={(val) => {
              const picked = activeStates.find((s: any) => String(s.id) === val)
              onChange(
                { state_id: val ? parseInt(val, 10) : null, state: picked?.state_name || "", district: "", sub_district: "" },
                "State"
              )
            }}
            placeholder="Select State"
            className={fieldClassName}
            searchPlaceholder="Search state..."
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-medium text-slate-800">District</Label>
          <Combobox
            options={districtOptions}
            value={value.district || ""}
            onValueChange={(val) => onChange({ district: val, sub_district: "" }, "District")}
            placeholder={canDistrict ? "Select District" : "Select State first"}
            disabled={!canDistrict}
            className={fieldClassName}
            searchPlaceholder="Search district..."
            emptyText="No district found."
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-medium text-slate-800">Sub-District</Label>
          <Combobox
            options={subOptions}
            value={value.sub_district || ""}
            onValueChange={(val) => onChange({ sub_district: val }, "Sub-District")}
            placeholder={canSub ? "Select Sub-District" : "Select District first"}
            disabled={!canSub}
            className={fieldClassName}
            searchPlaceholder="Search sub-district..."
            emptyText="No sub-district found."
          />
        </div>
      </div>

      {selState && (
        <p className="text-[11px] text-slate-500">
          State Code: <span className="font-semibold text-slate-700">{selState.gst_state_code}</span>
          {" · "}Short Name: <span className="font-semibold text-slate-700">{selState.short_name || "—"}</span>
        </p>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1.5">
          <Label className="text-xs font-medium text-slate-800">Thana</Label>
          <Input
            className={cn("text-xs", fieldClassName)}
            value={value.thana ?? ""}
            onChange={(e) => onChange({ thana: e.target.value }, "Thana")}
            placeholder="Enter thana"
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-medium text-slate-800">Post</Label>
          <Input
            className={cn("text-xs", fieldClassName)}
            value={value.post ?? ""}
            onChange={(e) => onChange({ post: e.target.value }, "Post")}
            placeholder="Enter post"
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-medium text-slate-800">City</Label>
          <Input
            className={cn("text-xs", fieldClassName)}
            value={value.city ?? ""}
            onChange={(e) => onChange({ city: e.target.value }, "City")}
            placeholder="Enter city"
          />
        </div>
      </div>
    </>
  )
}
