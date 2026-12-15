"use client"

import { useEffect, useRef, useState } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { setStageOpenedAt, setStageSelectedDate } from "@/lib/api-service"

const localDateStr = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

/**
 * Editable "<label> Date" calendar picker (date-only, no time shown) shown in stage confirmation dialogs.
 * - Supports both controlled (`dateValue` + `onDateChange`) and uncontrolled (defaults to today's local date) usage.
 * - Sends `X-Stage-Date` (chosen date) and `X-Form-Opened-At` (dialog open time) with every write so the backend
 *   records exact Time Taken, exact server completion timestamp for TAT/Time Delayed, and the chosen stage date.
 * - Time Taken is intentionally never displayed in the UI.
 */
export function StageTimestampBar({
  label = "Actual",
  open = true,
  dateValue,
  onDateChange,
}: {
  label?: string
  open?: boolean
  dateValue?: string
  onDateChange?: (value: string) => void
}) {
  const openedAt = useRef<number>(Date.now())
  const [internalDate, setInternalDate] = useState<string>(() => localDateStr(new Date()))
  const isControlled = Boolean(onDateChange)
  const effectiveDate = isControlled ? (dateValue ?? "") : internalDate

  useEffect(() => {
    if (!open) return
    const now = new Date()
    openedAt.current = now.getTime()
    // Reset timer and date header when dialog opens; actual write timestamps remain server-clock on backend.
    setStageOpenedAt(now.toISOString())
    if (!isControlled) {
      const today = localDateStr(now)
      setInternalDate(today)
      setStageSelectedDate(today)
    }
    return () => {
      setStageOpenedAt(null)
      setStageSelectedDate(null)
    }
  }, [open, isControlled])

  useEffect(() => {
    if (!open) return
    setStageSelectedDate(effectiveDate || null)
  }, [open, effectiveDate])

  const displayLabel = /date/i.test(label) ? label : `${label} Date`

  return (
    <div className="flex flex-wrap items-center justify-end gap-x-6 gap-y-2 mb-4">
      <div className="flex items-center gap-2">
        <Label className="text-[9px] font-black uppercase text-slate-400 tracking-widest leading-none whitespace-nowrap">
          {displayLabel}
        </Label>
        <Input
          type="date"
          className="h-8 w-[155px] text-xs border-slate-200 rounded-lg px-2.5 font-bold bg-white text-slate-800 shadow-sm tabular-nums"
          value={effectiveDate}
          onChange={(e) => {
            const val = e.target.value
            if (onDateChange) onDateChange(val)
            else setInternalDate(val)
          }}
        />
      </div>
      {/* "Actual Completion (Time Taken)" is intentionally not shown: it is still measured from openedAt and
          saved by the backend (X-Form-Opened-At → stage_completion_times). */}
    </div>
  )
}
