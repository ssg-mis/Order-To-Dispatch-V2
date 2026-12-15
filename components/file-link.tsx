import { FileText } from "lucide-react"

import { cn } from "@/lib/utils"

/** True when a history/table value is an uploaded attachment (stored as a full URL). */
export const isFileUrl = (v: unknown): v is string => typeof v === "string" && /^https?:\/\//i.test(v.trim())

/** Short display name for an uploaded file: last path segment, without the upload's leading timestamp. */
export const fileLabel = (url: string) => {
  try {
    const last = decodeURIComponent(new URL(url.trim()).pathname.split("/").filter(Boolean).pop() || "")
    return last.replace(/^\d{10,}-/, "") || "View file"
  } catch {
    return "View file"
  }
}

/**
 * How an attachment is shown in every history / master table: a clickable file name that opens the file in a
 * new tab - never the raw URL. Empty values render as an em dash.
 */
export function FileLink({ url, className }: { url?: string | null; className?: string }) {
  if (!isFileUrl(url)) return <span className="text-slate-400">—</span>
  const label = fileLabel(url)
  return (
    <a
      href={url.trim()}
      target="_blank"
      rel="noopener noreferrer"
      title={label}
      className={cn(
        "inline-flex max-w-[220px] items-center gap-1.5 text-xs font-medium text-blue-600 hover:text-blue-800 hover:underline",
        className
      )}
    >
      <FileText className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">{label}</span>
    </a>
  )
}
