"use client"

import React from "react"
import { cn } from "@/lib/utils"
import {
  DriverStageValidityState,
  DriverValidUptoField,
  resolveDriverValidUptoField,
} from "@/lib/dropdown-masters"

function formatValidityDate(dateStr?: string | null): string {
  if (!dateStr) return "---"
  const s = String(dateStr).trim()
  if (!s) return "---"
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split("-")
    return `${d}/${m}/${y}`
  }
  const d = new Date(s)
  if (isNaN(d.getTime())) return s
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" })
}

function isDateExpired(dateStr?: string | null): boolean {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false
  const now = new Date()
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000)
  const today = ist.toISOString().slice(0, 10)
  return dateStr < today
}

interface DriverDetailsBadgesProps {
  driverData: DriverStageValidityState
  vehicleType?: string | null
  vehicleTypeLookups?: any[]
}

export function DriverDetailsBadges({
  driverData,
  vehicleType,
  vehicleTypeLookups = [],
}: DriverDetailsBadgesProps) {
  const hasVehicleType = String(vehicleType || "").trim() !== ""
  const applicableField: DriverValidUptoField | null = hasVehicleType
    ? resolveDriverValidUptoField(vehicleType, vehicleTypeLookups)
    : null

  const validityCards: { key: "trans_valid_upto" | "lmv_valid_upto"; label: string; value: string }[] = [
    { key: "trans_valid_upto", label: "Trans Valid Upto", value: driverData.trans_valid_upto },
    { key: "lmv_valid_upto", label: "LMV Valid Upto", value: driverData.lmv_valid_upto },
  ]

  return (
    <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2">
      <div className="bg-white border-2 border-slate-100 rounded-xl px-3 py-1.5 shadow-sm">
        <p className="text-[8px] font-black uppercase text-slate-400 leading-none mb-1">Contact</p>
        <p className="text-[11px] font-black text-slate-700 uppercase leading-none">{driverData.contact_no || "---"}</p>
      </div>
      <div className="bg-white border-2 border-slate-100 rounded-xl px-3 py-1.5 shadow-sm">
        <p className="text-[8px] font-black uppercase text-slate-400 leading-none mb-1">License No</p>
        <p className="text-[11px] font-black text-slate-700 uppercase leading-none">{driverData.license_no || "---"}</p>
      </div>

      {validityCards.map((card) => {
        const isApplicable = applicableField === card.key
        const expired = isDateExpired(card.value)
        return (
          <div
            key={card.key}
            className={cn(
              "border-2 rounded-xl px-3 py-1.5 shadow-sm transition-colors",
              expired && isApplicable
                ? "bg-rose-50/70 border-rose-200"
                : isApplicable
                ? "bg-purple-50/40 border-purple-200"
                : "bg-white border-slate-100"
            )}
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <p className={cn(
                "text-[8px] font-black uppercase leading-none",
                isApplicable ? "text-purple-700" : "text-slate-400"
              )}>
                {card.label}
              </p>
              {isApplicable && (
                <span className="text-[7px] font-black uppercase px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 leading-none">
                  For {String(vehicleType).trim()}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <p className={cn(
                "text-[11px] font-black uppercase leading-none",
                expired ? "text-rose-600" : "text-slate-700"
              )}>
                {formatValidityDate(card.value)}
              </p>
              {expired && (
                <span className="text-[7px] font-black uppercase px-1 py-0.5 rounded bg-rose-100 text-rose-700 leading-none">
                  Expired
                </span>
              )}
            </div>
          </div>
        )
      })}

      {driverData.legacy_valid_upto && (
        <div className="min-[380px]:col-span-2 bg-amber-50/50 border-2 border-amber-200/80 rounded-xl px-3 py-1.5 shadow-sm">
          <p className="text-[8px] font-black uppercase text-amber-700 leading-none mb-1">
            Valid Upto (Legacy — update Trans/LMV in Driver Master)
          </p>
          <p className="text-[11px] font-black text-slate-700 uppercase leading-none">
            {formatValidityDate(driverData.legacy_valid_upto)}
          </p>
        </div>
      )}
    </div>
  )
}
