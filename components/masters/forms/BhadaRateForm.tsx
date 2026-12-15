"use client"
import { useScrollRestoration } from "@/hooks/use-scroll-restoration";

import React from "react"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { MultiCombobox } from "@/components/ui/multi-combobox"
import { MapPin, Route } from "lucide-react"
import { useQuery } from "@tanstack/react-query"
import { depotApi, transportMasterApi } from "@/lib/api-service"
import { STATUS_OPTIONS } from "../types"
import { useAddressMasters } from "@/hooks/use-address-masters"
import { RouteEndpointFields } from "./RouteEndpointFields"
import { BhadaRateSectionalHistoryTable, type BhadaRateSectionType } from "@/components/bhada-rate-sectional-history-table"

export interface BhadaRateFormProps {
  bhadaRateForm: any
  setBhadaRateForm: React.Dispatch<React.SetStateAction<any>>
  editingItem?: any | null
  handleBhadaRateFieldChangeAttempt?: (fieldName: string, section: BhadaRateSectionType, applyChange: () => void) => void
  setBhadaRateEffectiveDatesSection?: (section: BhadaRateSectionType | null) => void
}

export function BhadaRateForm({
  bhadaRateForm,
  setBhadaRateForm,
  editingItem,
  handleBhadaRateFieldChangeAttempt,
  setBhadaRateEffectiveDatesSection,
}: BhadaRateFormProps) {
  const handleOpenEffectiveDatesView = useScrollRestoration();
  const { cities, posts } = useAddressMasters();

  const attemptChange = (fieldName: string, section: BhadaRateSectionType, applyChange: () => void) => {
    if (handleBhadaRateFieldChangeAttempt) {
      handleBhadaRateFieldChangeAttempt(fieldName, section, applyChange)
    } else {
      applyChange()
    }
  }

  // Where the rate applies (all optional): from-depot and transporter come from their masters
  const { data: depots = [] } = useQuery({
    queryKey: ["bhada-form-depots"],
    queryFn: async () => {
      const res = await depotApi.getAll({ all: "true" })
      return res.success ? (res.data?.depots || []) : []
    },
  })
  const { data: transporters = [] } = useQuery({
    queryKey: ["bhada-form-transporters"],
    queryFn: async () => {
      const res = await transportMasterApi.getAll({ all: "true" })
      return res.success ? (res.data?.transporters || []) : []
    },
  })
  const NONE = "__any__"

  // Transporters the rate applies to: null = All Transporter (also covers transporters added later).
  // Older rates only have a single transporter_id.
  const transporterOptions = transporters.map((t: any) => ({ value: String(t.id), label: t.transporter_name || t.transporterName }))
  const savedTransporterIds: number[] | null = Array.isArray(bhadaRateForm.transporter_ids)
    ? bhadaRateForm.transporter_ids.map(Number)
    : bhadaRateForm.transporter_id ? [Number(bhadaRateForm.transporter_id)] : null
  const transporterValues = savedTransporterIds === null ? transporterOptions.map((o: any) => o.value) : savedTransporterIds.map(String)

  // From Depot: same checklist as Transporter. Only Active depots are offered (a depot that is already
  // selected stays listed even if it was made inactive later). null = All Depot.
  const savedDepotIds: number[] | null = Array.isArray(bhadaRateForm.depot_ids)
    ? bhadaRateForm.depot_ids.map(Number)
    : bhadaRateForm.depot_id ? [Number(bhadaRateForm.depot_id)] : null
  const depotOptions = depots
    .filter((d: any) => d.status === "Active" || (savedDepotIds ?? []).includes(Number(d.id)))
    .map((d: any) => ({ value: String(d.id), label: d.depot_name || d.depotName }))
  const depotValues = savedDepotIds === null ? depotOptions.map((o: any) => o.value) : savedDepotIds.map(String)
  const handleDepotsChange = (vals: string[]) => {
    const ids = vals.map(Number)
    const all = depotOptions.length > 0 && ids.length === depotOptions.length
    attemptChange("From Depot", "details", () => setBhadaRateForm((prev: any) => ({
      ...prev,
      depot_ids: all ? null : ids,                       // [] while the user is still picking; saved as All
      depot_id: !all && ids.length === 1 ? ids[0] : null, // single depot keeps the old column in step
    })))
  }
  const handleTransportersChange = (vals: string[]) => {
    const ids = vals.map(Number)
    const all = transporterOptions.length > 0 && ids.length === transporterOptions.length
    attemptChange("Transporter", "details", () => setBhadaRateForm((prev: any) => ({
      ...prev,
      transporter_ids: all ? null : ids,                       // [] while the user is still picking; saved as All
      transporter_id: !all && ids.length === 1 ? ids[0] : null, // single transporter keeps the old column in step
    })))
  }

  return (
    <div className="space-y-5 py-2">
      {/* 1. Bhada Rate Details */}
      <div className="space-y-3">
        <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
          <Label className="text-slate-900 font-bold text-base flex items-center gap-2">
            <Route className="h-4.5 w-4.5 text-blue-600" />
            <span>Bhada Rate Details</span>
          </Label>
          <BhadaRateSectionalHistoryTable
              section="details"
              bhadaRateId={editingItem?.id}
              onOpenView={handleOpenEffectiveDatesView((sec: BhadaRateSectionType) => setBhadaRateEffectiveDatesSection?.(sec))}
            />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="br_code" className="text-xs font-semibold text-slate-800">Bhada Rate Code *</Label>
            <Input
              id="br_code"
              value={bhadaRateForm.bhada_rate_code || ""}
              readOnly
              className="bg-slate-100 font-mono text-xs cursor-not-allowed"
              placeholder="Auto-generated"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="br_wef_date" className="text-xs font-semibold text-slate-800">W.E.F. Date</Label>
            <Input
              id="br_wef_date"
              type="date"
              className="text-xs font-medium"
              value={bhadaRateForm.wef_date ? bhadaRateForm.wef_date.split('T')[0] : ""}
              onChange={e => {
                const val = e.target.value
                attemptChange("W.E.F. Date", "details", () => setBhadaRateForm((prev: any) => ({ ...prev, wef_date: val })))
              }}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="br_rate" className="text-xs font-semibold text-slate-800">Bhada Rate (₹ per MT)</Label>
            <Input
              id="br_rate"
              type="number"
              step="0.01"
              className="text-xs font-medium"
              value={bhadaRateForm.rate ?? ""}
              onChange={e => {
                const val = e.target.value
                attemptChange("Rate", "details", () => setBhadaRateForm((prev: any) => ({ ...prev, rate: val, rate_type: "Bhada Rate" })))
              }}
              placeholder="e.g. 1500.00"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="br_fixed_bhada" className="text-xs font-semibold text-slate-800">Fixed Bhada (₹ per trip)</Label>
            <Input
              id="br_fixed_bhada"
              type="number"
              step="0.01"
              className="text-xs font-medium"
              value={bhadaRateForm.fixed_bhada ?? ""}
              onChange={e => {
                const val = e.target.value
                attemptChange("Fixed Bhada", "details", () => setBhadaRateForm((prev: any) => ({ ...prev, fixed_bhada: val, rate_type: "Bhada Rate" })))
              }}
              placeholder="e.g. 25000.00"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="br_destination" className="text-xs font-semibold text-slate-800">Destination</Label>
            <Input
              id="br_destination"
              className="text-xs font-medium"
              value={bhadaRateForm.destination || ""}
              onChange={e => {
                const val = e.target.value
                attemptChange("Destination", "details", () => setBhadaRateForm((prev: any) => ({ ...prev, destination: val })))
              }}
              placeholder="Town / district / state in the delivery address (optional)"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="br_status" className="text-xs font-semibold text-slate-800">Status</Label>
            <Select
              value={bhadaRateForm.status || "Active"}
              onValueChange={val => attemptChange("Status", "details", () => setBhadaRateForm((prev: any) => ({ ...prev, status: val })))}
            >
              <SelectTrigger id="br_status" className="w-full text-xs">
                <SelectValue placeholder="Select status" />
              </SelectTrigger>
              <SelectContent>
                {STATUS_OPTIONS.map(opt => (
                  <SelectItem key={opt} value={opt}>{opt}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="br_depot" className="text-xs font-semibold text-slate-800">From Depot</Label>
            <MultiCombobox
              options={depotOptions}
              values={depotValues}
              onValuesChange={handleDepotsChange}
              allLabel="All Depot"
              placeholder="Select depots"
              searchPlaceholder="Search depot..."
              emptyText="No depot found."
              className="text-xs"
              showSelectedList={savedDepotIds !== null && savedDepotIds.length > 0 && savedDepotIds.length < 8}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="br_transporter" className="text-xs font-semibold text-slate-800">Transporter</Label>
            <MultiCombobox
              options={transporterOptions}
              values={transporterValues}
              onValuesChange={handleTransportersChange}
              allLabel="All Transporter"
              placeholder="Select transporters"
              searchPlaceholder="Search transporter..."
              emptyText="No transporter found."
              className="text-xs"
              showSelectedList={savedTransporterIds !== null && savedTransporterIds.length > 0 && savedTransporterIds.length < 8}
            />
          </div>
        </div>
        <p className="text-[11px] text-slate-500">
          Leave a field empty to match anything. When a transport bill is made, the most specific matching rate in force on the dispatch date is shown as its Planned Bhada Rate.
        </p>
      </div>

      {/* 2. Route Details */}
      <div className="border-t border-slate-200 pt-4 space-y-3">
        <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
          <Label className="text-slate-900 font-bold text-base flex items-center gap-2">
            <MapPin className="h-4.5 w-4.5 text-blue-600" />
            <span>Route Details</span>
          </Label>
          <BhadaRateSectionalHistoryTable
              section="route"
              bhadaRateId={editingItem?.id}
              onOpenView={handleOpenEffectiveDatesView((sec: BhadaRateSectionType) => setBhadaRateEffectiveDatesSection?.(sec))}
            />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="br_name" className="text-xs font-semibold text-slate-800">Bhada Route Name *</Label>
          <Input
            id="br_name"
            className="text-xs font-medium"
            value={bhadaRateForm.name || ""}
            onChange={e => {
              const val = e.target.value
              attemptChange("Bhada Route Name", "route", () => setBhadaRateForm((prev: any) => ({ ...prev, name: val })))
            }}
            placeholder="e.g. Raipur to Bilaspur Route"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          <RouteEndpointFields
            title="From (Source)"
            cityId={bhadaRateForm.from_city_id}
            postId={bhadaRateForm.from_post_id}
            pincode={bhadaRateForm.from_pincode}
            cities={cities}
            posts={posts}
            fieldClassName="bg-transparent hover:bg-transparent"
            cardClassName="rounded-lg border border-slate-200 bg-transparent p-3.5 space-y-3"
            onCityChange={(nextCityId, shouldClearPost) =>
              attemptChange("From City", "route", () =>
                setBhadaRateForm((prev: any) => ({
                  ...prev,
                  from_city_id: nextCityId,
                  ...(shouldClearPost ? { from_post_id: null } : {}),
                }))
              )
            }
            onPostChange={(nextPostId) =>
              attemptChange("From Post", "route", () =>
                setBhadaRateForm((prev: any) => ({ ...prev, from_post_id: nextPostId }))
              )
            }
            onPincodeChange={(nextPin) =>
              attemptChange("From Pincode", "route", () =>
                setBhadaRateForm((prev: any) => ({ ...prev, from_pincode: nextPin }))
              )
            }
          />

          <RouteEndpointFields
            title="To (Destination)"
            cityId={bhadaRateForm.to_city_id}
            postId={bhadaRateForm.to_post_id}
            pincode={bhadaRateForm.to_pincode}
            cities={cities}
            posts={posts}
            fieldClassName="bg-transparent hover:bg-transparent"
            cardClassName="rounded-lg border border-slate-200 bg-transparent p-3.5 space-y-3"
            onCityChange={(nextCityId, shouldClearPost) =>
              attemptChange("To City", "route", () =>
                setBhadaRateForm((prev: any) => ({
                  ...prev,
                  to_city_id: nextCityId,
                  ...(shouldClearPost ? { to_post_id: null } : {}),
                }))
              )
            }
            onPostChange={(nextPostId) =>
              attemptChange("To Post", "route", () =>
                setBhadaRateForm((prev: any) => ({ ...prev, to_post_id: nextPostId }))
              )
            }
            onPincodeChange={(nextPin) =>
              attemptChange("To Pincode", "route", () =>
                setBhadaRateForm((prev: any) => ({ ...prev, to_pincode: nextPin }))
              )
            }
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="br_approx_distance_km" className="text-xs font-semibold text-slate-800">Approximate Distance (in KM)</Label>
            <Input
              id="br_approx_distance_km"
              type="number"
              step="0.01"
              min="0"
              className="text-xs font-medium"
              value={bhadaRateForm.approx_distance_km ?? ""}
              onChange={e => {
                const val = e.target.value
                attemptChange("Approximate Distance (in KM)", "route", () =>
                  setBhadaRateForm((prev: any) => ({ ...prev, approx_distance_km: val }))
                )
              }}
              placeholder="e.g. 120"
            />
          </div>
        </div>
      </div>
    </div>
  )
}
