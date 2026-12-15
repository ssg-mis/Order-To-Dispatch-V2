"use client"

import { useEffect, useRef } from "react"
import { DATA_CHANGED_EVENT } from "@/lib/data-refresh"

/** Runs `callback` after any successful save/update/delete anywhere in the app (for pages that load data without react-query). */
export function useOnDataChanged(callback: () => void) {
  const ref = useRef(callback)
  ref.current = callback
  useEffect(() => {
    const handler = () => ref.current()
    window.addEventListener(DATA_CHANGED_EVENT, handler)
    return () => window.removeEventListener(DATA_CHANGED_EVENT, handler)
  }, [])
}
