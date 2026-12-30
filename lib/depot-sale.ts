// A "depot sale" is a Sales order served from any depot other than Banari (the plant): no Gate Pass,
// no Gate In, and vehicle / driver / transporter are optional. Mirrors the backend's utils/depotSale.js.
export function isDepotSale(depotName?: string | null, orderCategory?: string | null): boolean {
  const depot = String(depotName || "").trim().toUpperCase()
  return depot !== "" && depot !== "BANARI" && (orderCategory || "Sales") === "Sales"
}
