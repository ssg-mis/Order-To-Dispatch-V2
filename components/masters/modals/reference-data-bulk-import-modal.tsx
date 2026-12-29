"use client"

import React, { useMemo, useRef, useState } from "react"
import * as XLSX from "xlsx"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Upload,
  X,
} from "lucide-react"
import { lookupApi, type LookupType } from "@/lib/api-service"
import { getRefCsvConfig, type ParsedRefCsvRow, type RefCsvLookups } from "@/lib/reference-data-csv"

interface ReferenceDataBulkImportModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  category: LookupType
  categoryLabel: string
  lookups: RefCsvLookups
  existingRecords: any[]
  onSuccess: () => void
}

type Step = 1 | 2 | 3 | 4

export function ReferenceDataBulkImportModal({
  open,
  onOpenChange,
  category,
  categoryLabel,
  lookups,
  existingRecords,
  onSuccess,
}: ReferenceDataBulkImportModalProps) {
  const [step, setStep] = useState<Step>(1)
  const [file, setFile] = useState<File | null>(null)
  const [parsedRows, setParsedRows] = useState<ParsedRefCsvRow[]>([])
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [importResult, setImportResult] = useState<{ imported: number; failed: Array<{ name: string; error: string }> } | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const config = useMemo(() => getRefCsvConfig(category), [category])

  const reset = () => {
    setStep(1)
    setFile(null)
    setParsedRows([])
    setIsSubmitting(false)
    setImportResult(null)
    if (fileInputRef.current) fileInputRef.current.value = ""
  }

  const handleClose = () => {
    reset()
    onOpenChange(false)
  }

  const handleDownloadTemplate = () => {
    const csvEscape = (v: any) => `"${String(v ?? "").replace(/"/g, '""')}"`
    const csv = `\uFEFF${[config.headers.map(csvEscape).join(","), config.sampleRow.map(csvEscape).join(",")].join("\r\n")}\r\n`
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `${category}_bulk_import_template.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const handleFileSelect = async (selectedFile: File) => {
    setFile(selectedFile)
    try {
      const buffer = await selectedFile.arrayBuffer()
      const wb = XLSX.read(buffer, { type: "array" })
      const sheet = wb.Sheets[wb.SheetNames[0]]
      const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: "", raw: false })
      const seen = new Set<string>()
      const validated = rawRows
        .filter((r) => Object.values(r).some((v) => String(v ?? "").trim() !== ""))
        .map((r, idx) => {
          const normalizedMap: Record<string, string> = {}
          for (const [k, v] of Object.entries(r)) {
            normalizedMap[k.trim().toLowerCase()] = String(v ?? "").trim()
          }
          return config.parseRow(normalizedMap, idx + 1, lookups, existingRecords, seen)
        })
      setParsedRows(validated)
      setStep(2)
    } catch (err) {
      setParsedRows([])
      setStep(2)
    }
  }

  const validRows = parsedRows.filter((r) => r.isValid)
  const invalidRows = parsedRows.filter((r) => !r.isValid)

  const handleImport = async () => {
    if (validRows.length === 0) return
    setIsSubmitting(true)
    let imported = 0
    const failed: Array<{ name: string; error: string }> = []
    for (const row of validRows) {
      try {
        const res = await lookupApi.create(category, { ...row.payload, is_bulk_import: true })
        if (res && res.success === false) throw new Error(res.message || "Failed to save")
        imported++
      } catch (err: any) {
        failed.push({ name: row.displayName || `Row #${row.index}`, error: err?.message || "Failed to save" })
      }
    }
    setImportResult({ imported, failed })
    setIsSubmitting(false)
    setStep(4)
    if (imported > 0) onSuccess()
  }

  return (
    <Dialog open={open} onOpenChange={(o) => (!o ? handleClose() : onOpenChange(o))}>
      <DialogContent className="w-[95vw] sm:max-w-[780px] p-0 overflow-hidden bg-white gap-0 rounded-2xl border-none shadow-2xl">
        <div className="bg-slate-50/90 border-b px-6 py-4 flex items-center justify-between">
          <div>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <FileSpreadsheet className="h-4.5 w-4.5 text-emerald-600" />
              Bulk Import {categoryLabel}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 mt-0.5">
              Upload a CSV or Excel file matching the {categoryLabel} columns
            </DialogDescription>
          </div>
          <Button variant="ghost" size="icon" onClick={handleClose} className="h-8 w-8 rounded-full">
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* Step Indicator */}
        <div className="px-6 py-3 border-b bg-white flex items-center gap-2 text-xs">
          {[1, 2, 3, 4].map((s) => (
            <React.Fragment key={s}>
              <div
                className={`flex items-center gap-1.5 font-semibold ${
                  step === s ? "text-primary" : step > s ? "text-emerald-600" : "text-slate-400"
                }`}
              >
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] ${
                    step > s
                      ? "bg-emerald-100 text-emerald-700"
                      : step === s
                      ? "bg-primary text-white"
                      : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {step > s ? <Check className="h-3 w-3" /> : s}
                </span>
                <span>{s === 1 ? "Upload" : s === 2 ? "Validate" : s === 3 ? "Confirm" : "Done"}</span>
              </div>
              {s < 4 && <div className="h-px flex-1 bg-slate-200" />}
            </React.Fragment>
          ))}
        </div>

        <div className="p-6 max-h-[65vh] overflow-y-auto">
          {step === 1 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-100 bg-blue-50/60 p-3.5 text-xs">
                <div>
                  <p className="font-semibold text-blue-900">Required columns for {categoryLabel}:</p>
                  <p className="text-blue-700 mt-0.5 font-mono text-[11px]">{config.headers.join("  |  ")}</p>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={handleDownloadTemplate} className="h-8 text-xs gap-1.5 bg-white">
                  <Download className="h-3.5 w-3.5" /> Download Template
                </Button>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault()
                  setIsDragging(true)
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setIsDragging(false)
                  const dropped = e.dataTransfer.files?.[0]
                  if (dropped) handleFileSelect(dropped)
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`cursor-pointer rounded-2xl border-2 border-dashed p-10 text-center transition ${
                  isDragging ? "border-primary bg-primary/5" : "border-slate-200 hover:border-primary/60 hover:bg-slate-50"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  className="hidden"
                  onChange={(e) => e.target.files?.[0] && handleFileSelect(e.target.files[0])}
                />
                <Upload className="h-9 w-9 mx-auto text-slate-400 mb-3" />
                <p className="text-sm font-semibold text-slate-800">Click to choose or drag &amp; drop CSV / Excel file</p>
                <p className="text-xs text-slate-500 mt-1">Supports .csv, .xlsx, .xls</p>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge variant="outline" className="bg-slate-50">File: {file?.name}</Badge>
                <Badge className="bg-emerald-100 text-emerald-700 border-none">{validRows.length} Valid</Badge>
                {invalidRows.length > 0 && (
                  <Badge className="bg-red-100 text-red-700 border-none">{invalidRows.length} Invalid</Badge>
                )}
              </div>

              {parsedRows.length === 0 ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-center text-xs text-amber-800">
                  No data rows found in this file. Please download the template and add rows below the header.
                </div>
              ) : (
                <div className="rounded-xl border overflow-x-auto max-h-72">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b sticky top-0">
                      <tr>
                        <th className="py-2 px-3 text-left">#</th>
                        {config.headers.map((h) => (
                          <th key={h} className="py-2 px-3 text-left">{h}</th>
                        ))}
                        <th className="py-2 px-3 text-left">Validation</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {parsedRows.map((row) => (
                        <tr key={row.index} className={row.isValid ? "" : "bg-red-50/50"}>
                          <td className="py-2 px-3 text-slate-400 font-mono">{row.index}</td>
                          {row.cells.map((cell, ci) => (
                            <td key={ci} className="py-2 px-3 text-slate-700">{cell || "—"}</td>
                          ))}
                          <td className="py-2 px-3">
                            {row.isValid ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                                <CheckCircle2 className="h-3.5 w-3.5" /> Ready
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-red-600 font-medium">
                                <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {row.errors.join("; ")}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="flex justify-between pt-2">
                <Button type="button" variant="outline" size="sm" onClick={reset} className="gap-1.5 text-xs">
                  <ArrowLeft className="h-3.5 w-3.5" /> Choose Another File
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={validRows.length === 0}
                  onClick={() => setStep(3)}
                  className="gap-1.5 text-xs"
                >
                  Continue ({validRows.length} rows) <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs space-y-1.5">
                <p className="text-sm font-bold text-slate-900">Ready to import into {categoryLabel} Master</p>
                <p className="text-slate-600">
                  <strong>{validRows.length}</strong> valid record(s) will be created.
                  {invalidRows.length > 0 && ` (${invalidRows.length} invalid row(s) will be skipped.)`}
                </p>
              </div>
              <div className="flex justify-between">
                <Button type="button" variant="outline" size="sm" onClick={() => setStep(2)} disabled={isSubmitting} className="gap-1.5 text-xs">
                  <ArrowLeft className="h-3.5 w-3.5" /> Back
                </Button>
                <Button type="button" size="sm" onClick={handleImport} disabled={isSubmitting} className="gap-1.5 text-xs">
                  {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                  {isSubmitting ? "Importing..." : `Import ${validRows.length} Record(s)`}
                </Button>
              </div>
            </div>
          )}

          {step === 4 && importResult && (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs flex items-center gap-3">
                <CheckCircle2 className="h-6 w-6 text-emerald-600 shrink-0" />
                <div>
                  <p className="text-sm font-bold text-emerald-900">Import Completed</p>
                  <p className="text-emerald-700 mt-0.5">
                    Imported <strong>{importResult.imported}</strong> record(s) into {categoryLabel}.
                    {importResult.failed.length > 0 && ` ${importResult.failed.length} failed.`}
                  </p>
                </div>
              </div>
              {importResult.failed.length > 0 && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs space-y-1 max-h-40 overflow-y-auto">
                  {importResult.failed.map((f, idx) => (
                    <p key={idx} className="text-red-700">
                      <strong>{f.name}:</strong> {f.error}
                    </p>
                  ))}
                </div>
              )}
              <div className="flex justify-end">
                <Button type="button" size="sm" onClick={handleClose} className="text-xs">
                  Done
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
