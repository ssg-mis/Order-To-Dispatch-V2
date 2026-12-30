"use client"

import { useQuery, type QueryClient } from "@tanstack/react-query"
import { masterHistoryApi } from "@/lib/api-service"
import { deleteDraftHistoryIds, saveDraftHistoryVersion } from "@/lib/draft-history-store"

export interface HistoryVersionEntry {
  fieldName: string
  oldValue?: string
  newValue?: string
}

export interface HistoryLockState {
  locked: boolean
  lockType: "main" | "history" | "opening_stock" | null
  reason: string | null
  groupKey: string | null
  submittedById: number | null
  submittedByName: string | null
  summary?: string | null
  createdAt?: string | null
}

const EMPTY_LOCK: HistoryLockState = {
  locked: false,
  lockType: null,
  reason: null,
  groupKey: null,
  submittedById: null,
  submittedByName: null,
  summary: null,
  createdAt: null,
}

export const MASTER_TYPE_TO_PENDING_SLUG: Record<string, string> = {
  depots: "depots",
  brokers: "brokers",
  customers: "customers",
  customer: "customers",
  salespersons: "salespersons",
  vehicle_master: "vehicle-master",
  driver_master: "driver-master",
  transport_master: "transport-master",
  sku_details: "sku-details",
  ledger_groups: "ledger-groups",
  stock_groups: "stock-groups",
  units: "units",
  ledgers: "ledgers",
  raw_materials: "raw-materials",
  semi_finished_goods: "semi-finished-goods",
  insurance_details: "insurance-details",
  conversion_formulas: "conversion-formulas",
  price_levels: "price-levels",
  petrol_pumps: "petrol-pumps",
  cd_rules: "cd-rules",
  tds_rules: "tds-rules",
  bhada_rates: "bhada-rates",
  oil_tags: "oil-tags",
  sku_selling_price: "sku-selling-price",
  states: "states",
  districts: "districts",
  sub_districts: "sub-districts",
  simple_lookups: "lookups",
}

/** Pass `section` for masters with several history tables, so only that table's pending change locks it. */
export function useHistoryLockStatus(masterType: string, recordId?: number | string | null, section?: string) {
  const query = useQuery<HistoryLockState>({
    queryKey: ["master-lock-status", masterType, recordId ?? null, section ?? null],
    queryFn: async () => {
      if (!masterType || !recordId) return EMPTY_LOCK
      try {
        const res = await masterHistoryApi.getLockStatus(masterType, recordId, section)
        return res?.success && res?.data ? (res.data as HistoryLockState) : EMPTY_LOCK
      } catch {
        return EMPTY_LOCK
      }
    },
    enabled: !!masterType && !!recordId,
    staleTime: 0,
    refetchOnMount: "always",
  })

  return {
    lockState: query.data || EMPTY_LOCK,
    isLocked: Boolean(query.data?.locked),
    isLoading: query.isLoading,
    refetchLockStatus: query.refetch,
  }
}

export async function invalidateAllHistoryQueries(queryClient: QueryClient) {
  await queryClient.invalidateQueries({
    predicate: (q) => {
      const k = q.queryKey[0]
      return (
        typeof k === "string" &&
        (k.endsWith("-sectional-history") ||
          k.endsWith("-history-modal") ||
          k === "master-edit-history" ||
          k === "master-lock-status" ||
          k === "history-change-requests" ||
          k === "master-pending-counts")
      )
    },
  })
}

export async function invalidateMasterHistoryAndLocks(
  queryClient: QueryClient,
  masterType: string,
  recordId?: number | string | null,
  extraQueryKeys: Array<readonly unknown[]> = []
) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["master-lock-status", masterType, recordId ?? null] }),
    queryClient.invalidateQueries({ queryKey: ["master-edit-history", masterType, recordId] }),
    queryClient.invalidateQueries({ queryKey: ["history-change-requests"] }),
    queryClient.invalidateQueries({ queryKey: ["master-pending-counts"] }),
    invalidateAllHistoryQueries(queryClient),
    ...extraQueryKeys.map((qk) => queryClient.invalidateQueries({ queryKey: [...qk] })),
  ])
}

export type HistorySubmitResult = {
  success: boolean
  draft?: boolean
  pending?: boolean
  data?: any
  message?: string
  [key: string]: any
}

export async function submitHistoryVersion(params: {
  masterType: string
  recordId: number | string
  applicableFrom?: string
  entries: HistoryVersionEntry[]
  deleteOldIds?: Array<number | string>
  masterUpdatePayload?: Record<string, any>
  depotStocks?: Array<{ depotName: string; openingQty: number }>
  skuName?: string
  syncToMaster?: boolean
  summary?: string
  section?: string
  structuredData?: Record<string, any>
}): Promise<HistorySubmitResult> {
  if (!params.recordId || Number(params.recordId) <= 0) {
    const saved = saveDraftHistoryVersion({
      masterType: params.masterType,
      section: params.section,
      applicableFrom: params.applicableFrom || new Date().toISOString().slice(0, 10),
      entries: params.entries,
      deleteOldIds: params.deleteOldIds,
      masterUpdatePayload: params.masterUpdatePayload,
      depotStocks: params.depotStocks,
      skuName: params.skuName,
      structuredData: params.structuredData,
    })
    return { success: true, draft: true, pending: false, data: saved }
  }
  return (await masterHistoryApi.saveVersion(params)) as HistorySubmitResult
}

export async function submitHistoryVersionDelete(params: {
  masterType: string
  recordId: number | string
  ids: Array<number | string>
  section?: string
  applicableFrom?: string
}): Promise<HistorySubmitResult> {
  if (!params.recordId || Number(params.recordId) <= 0) {
    deleteDraftHistoryIds(params.masterType, params.ids, params.section)
    return { success: true, draft: true, pending: false }
  }
  return (await masterHistoryApi.deleteVersion(params)) as HistorySubmitResult
}
