const SYSTEM_GROUP_ORDER = ["primary", "unknown", "not applicable"]

const systemRank = (g: any): number => {
  const idx = SYSTEM_GROUP_ORDER.indexOf(String(g?.group_name ?? "").trim().toLowerCase())
  if (idx !== -1) return idx
  return g?.is_system ? SYSTEM_GROUP_ORDER.length : SYSTEM_GROUP_ORDER.length + 1
}

/** Puts system-generated groups (Primary, Unknown, Not Applicable, other is_system rows) first; keeps the rest in their original order. */
export function sortGroupsSystemFirst<T>(groups: T[]): T[] {
  return groups
    .map((g, i) => ({ g, i }))
    .sort((a, b) => systemRank(a.g) - systemRank(b.g) || a.i - b.i)
    .map(({ g }) => g)
}
