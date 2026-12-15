import type { QueryClient } from "@tanstack/react-query"

// After any successful write (POST/PUT/PATCH/DELETE) every cached list / detail is marked stale and the
// ones on screen are refetched, so a save shows up immediately without a manual page refresh.
//  - This tab: refreshed right after its own save.
//  - Other tabs of the same browser: told through a BroadcastChannel.
//  - Other users / computers: told by the server through Server-Sent Events (/api/v1/events).
// Pages that load data without react-query can listen to DATA_CHANGED_EVENT on `window`.
export const DATA_CHANGED_EVENT = "app:data-changed"

// Sent with every write so the server's "changed" signal can be recognised by the tab that made the save.
export const CLIENT_ID =
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random()).slice(2)

let _queryClient: QueryClient | null = null
let _timer: ReturnType<typeof setTimeout> | null = null
let _channel: BroadcastChannel | null = null
let _events: EventSource | null = null
let _retryDelay = 3000

// One debounced refresh no matter how many signals arrive (many requests per save, tab message + server event, ...).
function scheduleRefresh() {
  if (typeof window === "undefined") return
  if (_timer) clearTimeout(_timer)
  _timer = setTimeout(() => {
    _timer = null
    _queryClient?.invalidateQueries()
    window.dispatchEvent(new Event(DATA_CHANGED_EVENT))
  }, 250)
}

function getChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return null
  if (!_channel) {
    _channel = new BroadcastChannel("app-data-changed")
    _channel.onmessage = () => scheduleRefresh()
  }
  return _channel
}

function connectEvents() {
  if (typeof window === "undefined" || typeof EventSource === "undefined" || _events) return
  if (window.location.pathname === "/login") {
    // Not signed in yet - try again shortly (covers the move from login to the app).
    setTimeout(connectEvents, 5000)
    return
  }
  const es = new EventSource("/api/v1/events", { withCredentials: true })
  _events = es
  es.onopen = () => { _retryDelay = 3000 }
  es.onmessage = (e) => {
    try {
      const msg = JSON.parse(e.data)
      if (msg?.origin === CLIENT_ID) return // this tab already refreshed after its own save
    } catch { /* ignore malformed */ }
    scheduleRefresh()
  }
  es.onerror = () => {
    // Browser retries a dropped stream by itself; if it was closed for good (e.g. 401), retry with a back-off.
    if (es.readyState === EventSource.CLOSED) {
      _events = null
      setTimeout(connectEvents, _retryDelay)
      _retryDelay = Math.min(_retryDelay * 2, 60000)
    }
  }
}

export function registerQueryClient(client: QueryClient) {
  _queryClient = client
  getChannel()
  connectEvents()
}

// Call after this tab's own successful write.
export function notifyDataChanged() {
  scheduleRefresh()
  getChannel()?.postMessage("changed")
}

// For a manual "Refresh" button: refetch everything on screen right now (no debounce, not broadcast to others).
export function refreshAllNow() {
  if (typeof window === "undefined") return
  _queryClient?.invalidateQueries()
  window.dispatchEvent(new Event(DATA_CHANGED_EVENT))
}
