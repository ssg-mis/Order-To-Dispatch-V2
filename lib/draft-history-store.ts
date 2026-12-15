"use client"

import { useSyncExternalStore } from "react"
import type { HistoryVersionEntry } from "./history-version-submit"

export interface DraftHistoryVersion {
  draftVersionId: number
  masterType: string
  section: string
  applicableFrom: string // YYYY-MM-DD
  entries: HistoryVersionEntry[]
  /** Structured payload used by Customer sections (`mailing`, `gst`, `msme`, `fssai`) or masterUpdatePayload */
  structuredData?: Record<string, any>
  masterUpdatePayload?: Record<string, any>
  depotStocks?: Array<{ depotName: string; openingQty: number }>
  skuName?: string
  rowIds: number[]
}

const EMPTY_ROWS: any[] = []
let _nextDraftId = -1
let _versionCounter = 0

// Key: `${masterType}::${section || 'default'}` -> DraftHistoryVersion[]
const _store = new Map<string, DraftHistoryVersion[]>()
// Memoized projected row arrays per key so useSyncExternalStore gets stable snapshots.
const _rowCache = new Map<string, any[]>()
const _listeners = new Set<() => void>()

function emitChange() {
  _versionCounter++
  _rowCache.clear()
  for (const l of _listeners) l()
}

function subscribe(listener: () => void) {
  _listeners.add(listener)
  return () => {
    _listeners.delete(listener)
  }
}

export function getDraftKey(masterType: string, section?: string | null) {
  return `${masterType}::${section || "default"}`
}

function normalizeDay(raw: string): string {
  const s = String(raw || "").trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10)
  const d = new Date(s)
  return !isNaN(d.getTime())
    ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
    : s
}

/** Projects a key's DraftHistoryVersion[] into the row shape expected by modal views & badges. */
function projectRows(key: string): any[] {
  if (_rowCache.has(key)) return _rowCache.get(key)!
  const list = _store.get(key) || []
  if (list.length === 0) {
    _rowCache.set(key, EMPTY_ROWS)
    return EMPTY_ROWS
  }

  const rows: any[] = []
  const nowIso = new Date().toISOString()

  for (const v of list) {
    const wefIso = `${v.applicableFrom}T00:00:00.000Z`
    if (v.structuredData && ["mailing", "gst", "msme", "fssai"].includes(v.section)) {
      rows.push({
        ...v.structuredData,
        id: v.draftVersionId,
        wefDate: v.applicableFrom,
        wef_date: v.applicableFrom,
        applicableFrom: wefIso,
        createdAt: nowIso,
        changedByName: "Draft (Unsaved)",
        approvedByName: null,
        approvedAt: null,
      })
      continue
    }

    v.entries.forEach((e, idx) => {
      const rowId = v.rowIds[idx] ?? v.draftVersionId
      rows.push({
        id: rowId,
        masterType: v.masterType,
        section: v.section,
        fieldName: e.fieldName,
        oldValue: e.oldValue ?? "—",
        newValue: e.newValue ?? "—",
        applicableFrom: wefIso,
        wefDate: wefIso,
        createdAt: nowIso,
        changedByName: "Draft (Unsaved)",
        approvedByName: null,
        approvedAt: null,
        ...(v.structuredData ? { newValue: v.entries[0]?.newValue ?? "—" } : {}),
      })
    })
  }

  _rowCache.set(key, rows)
  return rows
}

/** Infer section from field labels when a shared modal saves without passing `section` explicitly. */
export function inferDraftSection(masterType: string, entries: HistoryVersionEntry[]): string {
  const names = new Set((entries || []).map((e) => e.fieldName))
  if (masterType === "bhada_rates") {
    return names.has("Bhada Route Name") || names.has("From City") ? "route" : "details"
  }
  if (masterType === "brokers") {
    if (names.has("Retail Packaging Brokerage") || names.has("Brokerage Stage")) return "brokerage"
    if (names.has("GSTIN") || names.has("PAN")) return "gst"
    if (names.has("MSME Registration No")) return "msme"
    if (names.has("FSSAI No")) return "fssai"
    if (names.has("Aadhaar Card") || names.has("PAN Card")) return "documents"
    return "basic"
  }
  if (masterType === "salespersons" || masterType === "petrol_pumps") {
    if (names.has("GSTIN") || names.has("PAN")) return "gst"
    if (names.has("MSME Registration No")) return "msme"
    if (names.has("FSSAI No")) return "fssai"
    if (names.has("Aadhaar Card") || names.has("PAN Card")) return "documents"
    return "basic"
  }
  if (masterType === "depots") {
    if (names.has("Salesman / Broker Tags")) return "tags"
    if (names.has("Assigned To")) return "assigned"
    if (names.has("Agreement Paper") || names.has("Aadhaar Card")) return "documents"
    return "basic"
  }
  if (masterType === "driver_master") {
    if (names.has("Driving Licence No")) return "license_rto"
    if (names.has("Aadhaar No") || names.has("PAN No") || names.has("Address Line")) return "identity_address"
    return "basic"
  }
  if (masterType === "transport_master") {
    if (names.has("Address Line")) return "address"
    if (names.has("GSTIN") || names.has("PAN")) return "gst"
    if (names.has("MSME Registration No")) return "msme"
    if (names.has("FSSAI No")) return "fssai"
    if (names.has("Bank Accounts")) return "bank"
    if (names.has("Aadhaar Card") || names.has("Bilty Copy")) return "documents"
    return "basic"
  }
  if (masterType === "vehicle_master") {
    if (names.has("GVW (KGS)")) return "weights"
    if (names.has("Road Tax Expiry") || names.has("Insurance Expiry")) return "compliance"
    if (names.has("GPS Company")) return "gps"
    return "basic"
  }
  if (masterType === "raw_materials") {
    if (names.has("Opening Stock by Depot")) return "depots"
    if (names.has("Type of Supply") || names.has("GST Rate")) return "tax_compliance"
    if (names.has("Default Accounting Ledger") || names.has("Batch Tracking Enabled")) return "accounting"
    return "basic"
  }
  if (masterType === "semi_finished_goods") {
    if (names.has("Opening Stock by Depot")) return "depots"
    if (names.has("Oil Filling per Unit") || names.has("Standard Weight")) return "weight_conversion"
    if (names.has("Type of Supply") || names.has("GST Rate")) return "tax_compliance"
    if (names.has("Default Accounting Ledger") || names.has("Batch Tracking Enabled")) return "accounting"
    return "basic"
  }
  if (masterType === "sku_details") {
    if (names.has("Main UOM") || names.has("Nos per Main UOM")) return "uom"
    if (names.has("Oil Filling per Unit") || names.has("SKU Weight")) return "weights"
    if (names.has("Stock Category") || names.has("GST Rate")) return "tax"
    if ([...names].some((n) => n.startsWith("Opening Stock"))) return "depots"
    return "basic"
  }
  if (masterType === "customers") {
    if (names.has("Belongs to Godown")) return "godown"
    if (names.has("Bank Accounts")) return "bank"
    if (names.has("Ledger Group ID")) return "ledger"
    if (names.has("Document Uploads")) return "documents"
    return "basic"
  }
  return "default"
}

export function saveDraftHistoryVersion(params: {
  masterType: string
  section?: string
  applicableFrom: string
  entries: HistoryVersionEntry[]
  deleteOldIds?: Array<number | string>
  masterUpdatePayload?: Record<string, any>
  depotStocks?: Array<{ depotName: string; openingQty: number }>
  skuName?: string
  structuredData?: Record<string, any>
}): DraftHistoryVersion {
  const section = params.section || inferDraftSection(params.masterType, params.entries)
  const key = getDraftKey(params.masterType, section)
  const wef = normalizeDay(params.applicableFrom)

  const deleteSet = new Set((params.deleteOldIds || []).map(Number))
  let current = [...(_store.get(key) || [])]

  // Remove old versions referenced by deleteOldIds or matching the target W.E.F. date
  if (deleteSet.size > 0) {
    current = current.filter(
      (v) => !deleteSet.has(v.draftVersionId) && !v.rowIds.some((id) => deleteSet.has(id))
    )
  }
  current = current.filter((v) => v.applicableFrom !== wef)

  const draftVersionId = _nextDraftId--
  const rowCount = Math.max(1, params.entries.length)
  const rowIds = Array.from({ length: rowCount }, () => _nextDraftId--)

  const created: DraftHistoryVersion = {
    draftVersionId,
    masterType: params.masterType,
    section,
    applicableFrom: wef,
    entries: params.entries.map((e) => ({
      fieldName: e.fieldName,
      oldValue: e.oldValue ?? "—",
      newValue: e.newValue ?? "—",
    })),
    structuredData: params.structuredData,
    masterUpdatePayload: params.masterUpdatePayload,
    depotStocks: params.depotStocks,
    skuName: params.skuName,
    rowIds,
  }

  current.push(created)
  _store.set(key, current)
  emitChange()
  return created
}

export function deleteDraftHistoryIds(masterType: string, ids: Array<number | string>, section?: string) {
  const idSet = new Set(ids.map(Number))
  let removed = false
  for (const [key, list] of _store.entries()) {
    if (!key.startsWith(`${masterType}::`)) continue
    if (section && key !== getDraftKey(masterType, section)) continue
    const next = list.filter(
      (v) => !idSet.has(v.draftVersionId) && !v.rowIds.some((rid) => idSet.has(rid))
    )
    if (next.length !== list.length) {
      removed = true
      if (next.length > 0) _store.set(key, next)
      else _store.delete(key)
    }
  }
  if (removed) emitChange()
}

export function getDraftVersionsForMaster(masterType: string): DraftHistoryVersion[] {
  const out: DraftHistoryVersion[] = []
  for (const [key, list] of _store.entries()) {
    if (key.startsWith(`${masterType}::`)) {
      out.push(...list)
    }
  }
  return out
}

export function clearDraftHistory(masterType?: string) {
  let changed = false
  if (!masterType) {
    if (_store.size > 0) {
      _store.clear()
      changed = true
    }
  } else {
    for (const key of [..._store.keys()]) {
      if (key.startsWith(`${masterType}::`)) {
        _store.delete(key)
        changed = true
      }
    }
  }
  if (changed) emitChange()
}

/**
 * Merges active draft versions per section on top of `baseForm` so the Main Add Form
 * stays populated when filling a record starting from History Tables in Add Mode.
 */
function localTodayStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

export function computeMergedDraftMasterData(
  masterType: string,
  baseForm: Record<string, any> = {},
  todayStr: string = localTodayStr()
): Record<string, any> {
  const drafts = getDraftVersionsForMaster(masterType)
  const merged: Record<string, any> = { ...(baseForm || {}) }
  if (drafts.length === 0) return merged

  const bySection = new Map<string, DraftHistoryVersion[]>()
  for (const d of drafts) {
    const sec = d.section || "default"
    if (!bySection.has(sec)) bySection.set(sec, [])
    bySection.get(sec)!.push(d)
  }

  for (const [sec, list] of bySection.entries()) {
    const sorted = [...list].sort((a, b) =>
      normalizeDay(a.applicableFrom).localeCompare(normalizeDay(b.applicableFrom))
    )
    const due = sorted.filter((v) => normalizeDay(v.applicableFrom) <= todayStr)
    const active = due.length > 0 ? due[due.length - 1] : sorted[0]
    if (!active) continue

    if (masterType === "customers" && active.structuredData) {
      const sd = active.structuredData
      if (sec === "mailing") {
        Object.assign(merged, {
          customer_name: sd.customer_name ?? merged.customer_name ?? "",
          address_line_1: sd.address_line_1 ?? merged.address_line_1 ?? "",
          address_line_2: sd.address_line_2 ?? merged.address_line_2 ?? "",
          state_id: sd.state_id ?? merged.state_id ?? null,
          state: sd.state ?? sd.stateName ?? merged.state ?? "",
          pincode: sd.pincode ?? merged.pincode ?? "",
          district: sd.district ?? merged.district ?? "",
          sub_district: sd.sub_district ?? sd.subDistrict ?? merged.sub_district ?? "",
          thana: sd.thana ?? merged.thana ?? "",
          post: sd.post ?? merged.post ?? "",
          city: sd.city ?? merged.city ?? "",
          country: sd.country ?? merged.country ?? "India",
          primary_address_status: sd.status ?? merged.primary_address_status ?? "Active",
        })
      } else if (sec === "gst") {
        Object.assign(merged, {
          gst_registered: sd.is_gst_registered ?? sd.isGstRegistered ?? merged.gst_registered,
          gst_registration_type: sd.gst_registration_type ?? sd.gstRegistrationType ?? merged.gst_registration_type,
          gstin: sd.gstin ?? merged.gstin ?? "",
          pan: sd.pan ?? merged.pan ?? "",
          gst_status: sd.gst_status ?? sd.gstStatus ?? merged.gst_status ?? "Active",
          aadhaar_number: sd.aadhaar_number ?? sd.aadhaarNumber ?? merged.aadhaar_number ?? "",
          aadhaar_upload: sd.aadhaar_upload ?? sd.aadhaarUpload ?? merged.aadhaar_upload ?? "",
          pan_upload: sd.pan_upload ?? sd.panUpload ?? merged.pan_upload ?? "",
          gst_certificate_upload: sd.gst_certificate_upload ?? sd.gstCertificateUpload ?? merged.gst_certificate_upload ?? "",
          gst_registration_wef: active.applicableFrom,
        })
      } else if (sec === "msme") {
        Object.assign(merged, {
          msme_registration_no: sd.msme_registration_no ?? sd.msmeRegistrationNo ?? merged.msme_registration_no ?? "",
          msme_registration_type: sd.msme_registration_type ?? sd.msmeRegistrationType ?? merged.msme_registration_type ?? "",
          msme_activity_type: sd.msme_activity_type ?? sd.msmeActivityType ?? merged.msme_activity_type ?? "",
          msme_status: sd.msme_status ?? sd.msmeStatus ?? merged.msme_status ?? "Active",
          msme_certificate_upload: sd.msme_certificate_upload ?? sd.msmeCertificateUpload ?? merged.msme_certificate_upload ?? "",
        })
      } else if (sec === "fssai") {
        Object.assign(merged, {
          fssai_no: sd.fssai_no ?? sd.fssaiNo ?? merged.fssai_no ?? "",
          fssai_licence_type: sd.fssai_licence_type ?? sd.fssaiLicenceType ?? merged.fssai_licence_type ?? "",
          fssai_valid_upto: sd.fssai_valid_upto ?? sd.fssaiValidUpto ?? merged.fssai_valid_upto ?? "",
          fssai_certificate_upload: sd.fssai_certificate_upload ?? sd.fssaiCertificateUpload ?? merged.fssai_certificate_upload ?? "",
        })
      }
      continue
    }

    if (active.masterUpdatePayload && typeof active.masterUpdatePayload === "object") {
      Object.assign(merged, active.masterUpdatePayload)
    }

    if (masterType === "sku_details" && Array.isArray(active.depotStocks) && active.depotStocks.length > 0) {
      const stockMap: Record<string, number> = {}
      for (const ds of active.depotStocks) {
        if (ds?.depotName) stockMap[ds.depotName] = ds.openingQty ?? 0
      }
      merged.pending_opening_stock = stockMap
    }
  }

  return merged
}

export function useDraftHistoryRows(masterType: string, section?: string | null): any[] {
  const key = getDraftKey(masterType, section)
  return useSyncExternalStore(
    subscribe,
    () => projectRows(key),
    () => EMPTY_ROWS
  )
}

export function useDraftVersionToken(): number {
  return useSyncExternalStore(
    subscribe,
    () => _versionCounter,
    () => 0
  )
}
