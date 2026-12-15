"use client"

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { useState } from "react"
import { WeightDecimalsSync } from "@/components/weight-decimals-sync"
import { registerQueryClient } from "@/lib/data-refresh"

export function QueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60 * 1000,
        refetchOnWindowFocus: false,
      },
    },
  }))

  registerQueryClient(queryClient)

  return (
    <QueryClientProvider client={queryClient}>
      <WeightDecimalsSync />
      {children}
    </QueryClientProvider>
  )
}
