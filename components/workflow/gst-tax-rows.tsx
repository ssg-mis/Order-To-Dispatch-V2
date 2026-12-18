"use client"

import React from "react"
import type { GstSummary } from "@/lib/gst"
import { fmtAmount } from "@/lib/table-format"

const pctText = (n: number) => `${+n.toFixed(2)}%`

/**
 * The GST lines of an invoice summary: either CGST + SGST (same state) or IGST only (other state),
 * never all three, each at the rate carried from the earlier stages (SKU master). When an invoice
 * mixes GST rates, every rate gets its own lines.
 *
 * Nothing is assumed: if the master has no GST rate, or no state for the depot / customer, the tax
 * lines show "—" with a note saying what is missing.
 */
export function GstTaxRows({ summary }: { summary: GstSummary }) {
  const { stateKnown, isIgst, groups, missingRate, missingProducts, missingHsnProducts, depotStateMissing, customerStateMissing, complete } = summary

  const line = (key: string, label: string, amount: number | null) => (
    <div key={key} className="flex justify-between items-center text-xs">
      <span className="font-black uppercase text-slate-500 text-[10px]">{label}</span>
      <span className="font-mono font-bold text-slate-700">{amount === null ? "—" : `₹${fmtAmount(amount)}`}</span>
    </div>
  )

  // Why the tax summary / amount cannot be calculated - said plainly, with the product / party named.
  const problems: string[] = []
  if (missingRate) {
    problems.push(
      `GST rate not set for ${missingProducts.length ? missingProducts.join(", ") : "a product"} in the SKU master. Set it there first - the tax summary and the amount cannot be calculated without it.`,
    )
  }
  if (!stateKnown) {
    const who = [depotStateMissing && "the depot", customerStateMissing && "the customer"].filter(Boolean).join(" and ")
    problems.push(`GST state is not set in the master for ${who || "the depot / customer"}. Set it there first - CGST + SGST or IGST cannot be decided without it.`)
  }

  return (
    <>
      {missingHsnProducts.length > 0 && (
        <p className="mb-1 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold normal-case text-amber-700">
          HSN code not set for {missingHsnProducts.join(", ")} in the SKU master. It does not change the amount, but it is needed on the invoice - set it there.
        </p>
      )}
      {problems.map((m) => (
        <p key={m} className="mb-1 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold normal-case text-red-700">
          {m}
        </p>
      ))}
      <div className="flex flex-wrap items-center gap-1.5 pb-1">
        {stateKnown && (
          <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">
            {isIgst ? "Other state · IGST" : "Same state · CGST + SGST"}
          </span>
        )}
      </div>

      {!complete
        ? line("gst", "GST", null)
        : groups.flatMap((g) =>
            isIgst
              ? [line(`igst-${g.pct}`, `IGST (${pctText(g.pct)})`, g.tax)]
              : [
                  line(`cgst-${g.pct}`, `CGST (${pctText(g.pct / 2)})`, g.half),
                  line(`sgst-${g.pct}`, `SGST (${pctText(g.pct / 2)})`, g.half),
                ],
          )}
    </>
  )
}
