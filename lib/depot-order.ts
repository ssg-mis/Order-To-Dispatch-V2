// Depot list for "Opening Stock by Depot": active depots only, Banari first, the rest A-Z.
export function sortDepotsBanariFirst<T extends { depot_name?: string; status?: string }>(depots: T[] = []): T[] {
  const isBanari = (d: T) => String(d.depot_name || "").trim().toLowerCase() === "banari"
  return depots
    .filter((d) => !d.status || d.status === "Active")
    .slice()
    .sort((a, b) => {
      if (isBanari(a) !== isBanari(b)) return isBanari(a) ? -1 : 1
      return String(a.depot_name || "").localeCompare(String(b.depot_name || ""), undefined, { sensitivity: "base" })
    })
}

export type OpeningStockRow = { depot_id: number | string; opening_qty: number | string }

// History value for "Opening Stock by Depot": "Banari - 124 (#5:124), Raigarh - 10 (#2:10)". The "(#depotId:qty)"
// tag lets a past version be restored exactly; the screen strips it for display.
export function getOpeningStocksLabel(items: OpeningStockRow[] = [], depots: any[] = []): string {
  const rows = (items || []).filter((i) => i && i.depot_id && i.opening_qty !== "" && i.opening_qty != null)
  if (rows.length === 0) return "—"
  const named = rows.map((r) => {
    const d = depots.find((x: any) => String(x.id) === String(r.depot_id))
    return { id: r.depot_id, qty: Number(r.opening_qty), name: d?.depot_name || `#${r.depot_id}` }
  })
  named.sort((a, b) => {
    const ba = a.name.toLowerCase() === "banari"
    const bb = b.name.toLowerCase() === "banari"
    if (ba !== bb) return ba ? -1 : 1
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
  })
  return named.map((r) => `${r.name} - ${r.qty} (#${r.id}:${r.qty})`).join(", ")
}

export function parseOpeningStocksFromLabel(label: string): OpeningStockRow[] {
  if (!label) return []
  return [...label.matchAll(/\(#(\d+):([\d.]+)\)/g)].map((m) => ({ depot_id: m[1], opening_qty: m[2] }))
}

export function cleanOpeningStocks(items: OpeningStockRow[] = []): { depot_id: number; opening_qty: number }[] {
  return (items || [])
    .filter((i) => i && i.depot_id && i.opening_qty !== "" && i.opening_qty != null)
    .map((i) => ({ depot_id: Number(i.depot_id), opening_qty: Number(i.opening_qty) }))
}
