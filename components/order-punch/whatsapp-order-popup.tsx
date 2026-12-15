"use client"

import { useEffect, useState } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Check, Copy, ExternalLink, MessageSquare } from "lucide-react"
import { useToast } from "@/hooks/use-toast"

export interface WhatsAppOrderLine {
  skuCode?: string | null
  skuName: string
  qty: number | string
  mainUom: string
  rate: number | string
}

export interface WhatsAppOrderMessageInput {
  doDate?: string | null
  orderNo: string
  customerCode?: string | null
  customerName: string
  city?: string | null
  stateShortName?: string | null
  depotName?: string | null
  orderThrough?: string | null
  brokerName?: string | null
  salespersonName?: string | null
  items: WhatsAppOrderLine[]
}

function formatDoDate(dateStr?: string | null): string {
  if (!dateStr) return ""
  const s = String(dateStr).split("T")[0].trim()
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (m) return `${m[3]}-${m[2]}-${m[1]}`
  const d = new Date(dateStr)
  if (!isNaN(d.getTime())) {
    const dd = String(d.getDate()).padStart(2, "0")
    const mm = String(d.getMonth() + 1).padStart(2, "0")
    return `${dd}-${mm}-${d.getFullYear()}`
  }
  return s
}

function formatQty(val: number | string): string {
  const n = Number(val)
  if (!Number.isFinite(n)) return String(val ?? "0")
  return Number.isInteger(n) ? String(n) : String(n)
}

function formatRate(val: number | string): string {
  const n = Number(val)
  if (!Number.isFinite(n)) return "0.00"
  return n.toFixed(2)
}

/**
 * Formats an Order Punch DO summary matching Ajay Sir's copy-paste WhatsApp template:
 *   {DO date}
 *   {DO no.}
 *   {customer id} - {customer name}, {city} ({state short name})
 *   {sku id} - {sku name} {qty} {main uom} @ {order rate} per {main uom}
 *   From {dispatch from}
 *   {direct/broker name/salesperson name}
 */
export function buildOrderWhatsAppMessage(input: WhatsAppOrderMessageInput): string {
  const dateLine = formatDoDate(input.doDate)
  const doLine = input.orderNo || ""

  const custPrefix = input.customerCode ? `${input.customerCode} - ` : ""
  const cityPart = input.city ? `, ${input.city}` : ""
  const statePart = input.stateShortName ? ` (${input.stateShortName})` : ""
  const customerLine = `${custPrefix}${input.customerName || ""}${cityPart}${statePart}`.trim()

  const itemLines = (input.items || []).map((it) => {
    const skuPrefix = it.skuCode ? `${it.skuCode} - ` : ""
    const uom = it.mainUom || "UOM"
    return `${skuPrefix}${it.skuName || ""} ${formatQty(it.qty)} ${uom} @ ${formatRate(it.rate)} per ${uom}`.trim()
  })

  const rawDepot = String(input.depotName || "").trim()
  const dispatchFromLine = rawDepot
    ? (/^from\s+/i.test(rawDepot) ? rawDepot : `From ${rawDepot}`)
    : ""

  const throughNorm = String(input.orderThrough || "Direct").trim().toLowerCase()
  const sourceLine =
    throughNorm === "broker"
      ? (input.brokerName || "Broker")
      : throughNorm === "salesperson"
        ? (input.salespersonName || "Salesperson")
        : "Direct"

  return [dateLine, doLine, customerLine, ...itemLines, dispatchFromLine, sourceLine]
    .filter((line) => line !== "")
    .join("\n")
}

interface WhatsAppOrderPopupProps {
  open: boolean
  orderNo: string
  initialMessage: string
  isUpdate?: boolean
  onClose: () => void
}

export function WhatsAppOrderPopup({
  open,
  orderNo,
  initialMessage,
  isUpdate = false,
  onClose,
}: WhatsAppOrderPopupProps) {
  const { toast } = useToast()
  const [message, setMessage] = useState(initialMessage)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    setMessage(initialMessage)
    setCopied(false)
  }, [initialMessage, open])

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(message)
      } else {
        const el = document.createElement("textarea")
        el.value = message
        el.style.position = "fixed"
        el.style.opacity = "0"
        document.body.appendChild(el)
        el.select()
        document.execCommand("copy")
        document.body.removeChild(el)
      }
      setCopied(true)
      toast({
        title: "Copied to Clipboard",
        description: "WhatsApp order message copied. You can now paste and send it on WhatsApp.",
      })
      setTimeout(() => setCopied(false), 2500)
    } catch {
      toast({
        title: "Copy Failed",
        description: "Please select the text and copy manually (Ctrl+C).",
        variant: "destructive",
      })
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent className="sm:max-w-lg bg-white">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-slate-900">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
              <MessageSquare className="h-4 w-4" />
            </span>
            <span>{isUpdate ? "Saved Order Updated" : "Order Saved"} — WhatsApp Message</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            Order <strong className="font-mono text-slate-800">{orderNo}</strong> is saved in Order Punch (not yet confirmed for approval). Copy the formatted message below to share on WhatsApp.
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
              WhatsApp Format Preview
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleCopy}
              className="h-7 gap-1.5 border-emerald-300 bg-white text-emerald-700 hover:bg-emerald-100 text-xs"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied!" : "Copy Message"}
            </Button>
          </div>
          <Textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={Math.max(7, message.split("\n").length + 1)}
            className="bg-white font-mono text-xs leading-relaxed text-slate-900 border-emerald-200 resize-y"
          />
        </div>

        <DialogFooter className="flex flex-wrap items-center justify-between gap-2 sm:justify-between">
          <a
            href={`https://wa.me/?text=${encodeURIComponent(message)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md border border-emerald-600 bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Open WhatsApp
          </a>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" onClick={handleCopy} className="gap-1.5">
              {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
              {copied ? "Copied" : "Copy"}
            </Button>
            <Button type="button" onClick={onClose}>
              Close
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
