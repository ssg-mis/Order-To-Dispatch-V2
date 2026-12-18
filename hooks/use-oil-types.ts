import { useQuery } from "@tanstack/react-query"
import { lookupApi } from "@/lib/api-service"

/** Active oil type names from Reference Data (lookup `oil_type`), the single source of truth for oil types. */
export function useOilTypes() {
  const { data, isLoading } = useQuery({
    queryKey: ["lookup-oil_type"],
    queryFn: async () => {
      const res = await lookupApi.getAll("oil_type", { page: 1, limit: 1000, all: "true" })
      return res.success ? (res.data.items || []).map((item: any) => ({ ...item, id: item.id ?? item.lookup_id })) : []
    },
    staleTime: 5 * 60 * 1000,
  })
  const oilTypes: string[] = ((data || []) as any[])
    .filter((r) => r.status === "Active")
    .map((r) => String(r.name))
  return { oilTypes, isLoading }
}
