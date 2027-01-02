/**
 * API Service
 * Centralized API calls for the application
 */

import { sortDepotsBanariFirst } from "./depot-sort"
import { notifyDataChanged, CLIENT_ID } from './data-refresh';
import { API_CONFIG, API_ENDPOINTS } from './api-config';
import { compressImageForUpload } from './image-compression';
import { toast as showToast } from '@/hooks/use-toast';
import {
  adaptList,
  flattenOrderItemStage,
  flattenDispatchStage,
  flattenSecurityStage,
  flattenInvoiceStage,
  flattenGateOutStage,
  flattenUnloadingStage,
  flattenDamageStage,
  flattenGroupedOrderApproval,
} from './v2-adapter';

// Types
export interface ApiResponse<T = any> {
  success: boolean;
  message: string;
  data: T;
  pending?: boolean;
  timestamp: string;
}

export interface ApiError {
  success: false;
  message: string;
  errors?: Array<{ field: string; message: string }>;
  timestamp: string;
}

/**
 * Build a query string from params, omitting null/undefined/empty values.
 * Avoids the URLSearchParams pitfall where `undefined` serializes to the
 * literal string "undefined" (which would break server-side filters).
 */
function buildQuery(params?: Record<string, any>): string {
  if (!params) return '';
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    if (Array.isArray(value)) {
      value.forEach((v) => {
        if (v !== undefined && v !== null && v !== '') sp.append(key, String(v));
      });
    } else {
      sp.append(key, String(value));
    }
  });
  const s = sp.toString();
  return s ? `?${s}` : '';
}

// v2 schema: one order_items row per SKU line. Real FK ids, not name strings.
export interface OrderItem {
  skuId: number;
  uom?: string;
  orderQuantity?: number;
  rateOfMaterial?: number;
  alternateUom?: string;
  alternateQtyKg?: number;
  oilType?: string;
  ratePer15kg?: number;
  ratePerLtr?: number;
}

export interface CreateOrderRequest {
  /** Extra taxable ledger lines (e.g. Transporting Expenses): [{ ledgerId, amount }] */
  charges?: { ledgerId: number; amount: number }[];
  customerId: number;
  orderType: 'regular' | 'pre-approval';
  depotId?: number;
  brokerId?: number;
  salespersonId?: number;
  orderCategory?: 'Sales' | 'Stock Transfer' | 'Sales Return';
  deliveryPurpose?: 'week-on-week' | 'future-period';
  orderThrough?: 'Direct' | 'Broker' | 'Salesperson';
  isSaved?: boolean;
  confirm?: boolean;
  items: OrderItem[];
  [key: string]: any;
}

export interface CreateOrderResponse {
  order: any;
  items: any[];
}

/**
 * Active master tab context — set by the Master page so the backend
 * middleware can enforce tab-level permissions. Null when outside the master page.
 */
let _masterTabContext: string | null = null;

export function setMasterTabContext(tab: string | null): void {
  _masterTabContext = tab;
}

/**
 * ISO time the open stage dialog was opened & user-selected calendar date (YYYY-MM-DD) — set by StageTimestampBar.
 * Sent as X-Form-Opened-At and X-Stage-Date on writes so the backend records "Time Taken" and chosen business date
 * while keeping actual_at / confirmed_at as the exact server timestamp for TAT & delay calculation.
 */
let _stageOpenedAt: string | null = null;
let _stageSelectedDate: string | null = null;

export function setStageOpenedAt(iso: string | null): void {
  _stageOpenedAt = iso;
}

export function setStageSelectedDate(date: string | null): void {
  _stageSelectedDate = date;
}

// View-only safety net. A view-only user may open every form and fill it in to look around, but nothing may be
// saved: while this is on, every write request (POST / PUT / PATCH / DELETE) is refused here, before it leaves the
// browser. The pages also disable their own Save / Confirm buttons; this catches anything they miss (a save button
// on a dialog, a customer / vehicle add-edit popup, an upload...). It is switched on by <ViewOnlyApiGuard />.
let _viewOnlyApi = false;
const VIEW_ONLY_ALLOWED_WRITES = ['/users/login', '/users/logout'];

export function setViewOnlyApiGuard(on: boolean): void {
  _viewOnlyApi = on;
}

// A save that fires many requests at once (e.g. one history row per field) would otherwise show the
// "Submitted for approval" toast once per request. Wrap such a save in batchPendingToast() and the
// toast is shown a single time when the whole batch finishes.
let _pendingToastDepth = 0;
let _pendingToastMessage: string | null = null;

export async function batchPendingToast<T>(fn: () => Promise<T>): Promise<T> {
  _pendingToastDepth++;
  try {
    return await fn();
  } finally {
    _pendingToastDepth--;
    if (_pendingToastDepth === 0 && _pendingToastMessage !== null) {
      const description = _pendingToastMessage;
      _pendingToastMessage = null;
      showToast({ title: 'Submitted for approval', description });
    }
  }
}

// Writes that do not change shown data (login/logout, UI preferences) - no refresh after them.
const NO_REFRESH_WRITES = ['/users/login', '/users/logout', '/column-prefs', '/drafts'];

/**
 * Make HTTP request
 */
async function request<T = any>(
  endpoint: string,
  options: RequestInit = {},
  baseUrl: string = API_CONFIG.baseURL
): Promise<T> {
  const url = `${baseUrl}${endpoint}`;

  const method = String(options.method || 'GET').toUpperCase();
  if (_viewOnlyApi && method !== 'GET' && method !== 'HEAD' && !VIEW_ONLY_ALLOWED_WRITES.some((p) => endpoint.startsWith(p))) {
    const message = 'View only access: changes cannot be saved.';
    showToast({ title: 'View only', description: message, variant: 'destructive' });
    throw { success: false, code: 'VIEW_ONLY', message };
  }

  const headers: any = {
    ...options.headers,
  };

  // Inject master tab context so backend can enforce tab-level permissions.
  // Only present for master-page requests; workflow pages never set this.
  if (_masterTabContext) {
    headers['X-Master-Tab'] = _masterTabContext;
  }

  if (method !== 'GET' && method !== 'HEAD') {
    headers['X-Client-Id'] = CLIENT_ID;
  }

  if (_stageOpenedAt && method !== 'GET' && method !== 'HEAD') {
    headers['X-Form-Opened-At'] = _stageOpenedAt;
  }

  if (_stageSelectedDate && method !== 'GET' && method !== 'HEAD') {
    headers['X-Stage-Date'] = _stageSelectedDate;
  }

  // Only set Content-Type to application/json if not FormData
  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const config: RequestInit = {
    ...options,
    credentials: 'include',
    headers,
  };

  try {
    const response = await fetch(url, config);

    // Not every response is JSON. A reverse proxy (nginx) rejecting an
    // oversized upload returns a 413 with an HTML/text body — calling
    // response.json() on that throws a SyntaxError and masks the real
    // cause. Parse defensively and fall back to a meaningful message.
    let data: any;
    try {
      data = await response.json();
    } catch {
      if (response.status === 413) {
        data = { success: false, message: 'File too large — the server rejected the upload. Please use a smaller file.' };
      } else {
        data = { success: false, message: `Request failed (${response.status} ${response.statusText || 'error'})` };
      }
    }

    // Token expired or invalid — force logout (skip redirect if already on login page)
    if (response.status === 401) {
      if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
      throw data;
    }

    if (!response.ok) {
      throw data;
    }

    // A non-admin's history add / edit / delete is queued for admin approval instead of being applied -
    // tell the user once, here, for every screen that triggers one.
    if (data && data.pending === true && typeof window !== 'undefined') {
      const description = data.message || 'An admin must approve this change before it is applied.';
      if (_pendingToastDepth > 0) _pendingToastMessage = description;
      else showToast({ title: 'Submitted for approval', description });
    }

    if (method !== 'GET' && method !== 'HEAD' && !NO_REFRESH_WRITES.some((p) => endpoint.includes(p))) {
      notifyDataChanged();
    }

    return data;
  } catch (error: any) {
    // Expected, already-formatted API errors (validation failures, business rules)
    // are handled by callers via toast — don't pollute the console with them.
    if (error?.success === false || error?.message !== undefined) {
      throw error;
    }
    // Only log genuinely unexpected failures (network/parse errors)
    console.error('API request failed:', error);
    throw error;
  }
}

/**
 * Order Dispatch API
 */
export const orderApi = {
  create: async (orderData: CreateOrderRequest): Promise<ApiResponse<CreateOrderResponse>> => {
    return request(API_ENDPOINTS.orders.create, {
      method: 'POST',
      body: JSON.stringify(orderData),
    });
  },

  updateSaved: async (id: number, orderData: CreateOrderRequest): Promise<ApiResponse<CreateOrderResponse>> => {
    return request(`/orders/saved/${id}`, {
      method: 'PUT',
      body: JSON.stringify(orderData),
    });
  },

  // `original` (optional): untouched file when `file` was already compressed client-side;
  // the backend keeps it in S3 (under originals/) so it can be retrieved later.
  // Images without an explicit `original` are compressed client-side to <= 750 KB so
  // uploads stay fast and below strict reverse-proxy limits; any > 750 KB payload
  // (e.g. large PDFs or originals) streams via 650 KB chunks so up to 20 MB works
  // cleanly behind a 1 MB Nginx / Vercel proxy limit.
  uploadFile: async (file: File, original?: File): Promise<ApiResponse<{ url: string; original_url?: string }>> => {
    const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
    if (file.size > MAX_UPLOAD_BYTES || (original && original.size > MAX_UPLOAD_BYTES)) {
      throw { success: false, message: 'File size must be 20 MB or less' };
    }

    const mainFile = !original && file.type?.startsWith('image/')
      ? await compressImageForUpload(file)
      : file;

    const SINGLE_REQUEST_LIMIT = 750 * 1024;
    const CHUNK_SIZE = 650 * 1024;
    const totalBytes = mainFile.size + (original && original !== mainFile ? original.size : 0);

    const sendSingle = () => {
      const formData = new FormData();
      formData.append('file', mainFile);
      if (original && original !== mainFile) formData.append('original', original);
      return request(API_ENDPOINTS.orders.upload, {
        method: 'POST',
        body: formData,
      });
    };

    if (totalBytes <= SINGLE_REQUEST_LIMIT) {
      return sendSingle();
    }

    const uploadId = `u_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    const uploadChunks = async (target: File, role: 'file' | 'original') => {
      const total = Math.max(1, Math.ceil(target.size / CHUNK_SIZE));
      for (let index = 0; index < total; index++) {
        const slice = target.slice(index * CHUNK_SIZE, Math.min(target.size, (index + 1) * CHUNK_SIZE));
        const fd = new FormData();
        fd.append('uploadId', uploadId);
        fd.append('role', role);
        fd.append('index', String(index));
        fd.append('total', String(total));
        fd.append('chunk', slice, target.name);
        await request(`${API_ENDPOINTS.orders.upload}/chunk`, { method: 'POST', body: fd });
      }
      return { name: target.name, type: target.type || 'application/octet-stream', total };
    };

    try {
      const fileMeta = await uploadChunks(mainFile, 'file');
      const originalMeta = original && original !== mainFile
        ? await uploadChunks(original, 'original')
        : null;

      return await request(`${API_ENDPOINTS.orders.upload}/complete`, {
        method: 'POST',
        body: JSON.stringify({ uploadId, file: fileMeta, original: originalMeta }),
      });
    } catch (err: any) {
      // Fallback if backend hasn't deployed chunk routes yet
      if (String(err?.message || '').includes('(404')) {
        return sendSingle();
      }
      throw err;
    }
  },

  getAll: async (params?: {
    page?: number;
    limit?: number;
    order_no?: string;
    customer_name?: string;
    order_type?: string;
  }): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';

    return request(API_ENDPOINTS.orders.getAll + queryString);
  },

  getByOrderNumber: async (orderNo: string): Promise<ApiResponse> => {
    return request(API_ENDPOINTS.orders.getByOrderNumber(orderNo));
  },

  /** Order Punch screen's DO list - computed totals + Stage 3 rollup + 48h visibility rule, all server-side. */
  getPunchList: async (params?: {
    search?: string;
    do_date?: string;
    start_date?: string;
    end_date?: string;
    depot_id?: number;
    customer_id?: number;
    page?: number;
    limit?: number;
  }): Promise<ApiResponse> => {
    return request(`/orders/punch-list${buildQuery(params)}`);
  },

  /** Before/after modification history for orders returned to Order Punch. */
  getModificationHistory: async (params?: {
    search?: string;
    order_no?: string;
    order_id?: number;
    action?: string;
    start_date?: string;
    end_date?: string;
    page?: number;
    limit?: number;
  }): Promise<ApiResponse> => {
    return request(`/orders/modification-history${buildQuery(params)}`);
  },

  /** One order's full header + line items, by orders.id (numeric PK) - for the detail/Modify view. */
  getById: async (id: number): Promise<ApiResponse> => {
    return request(`/orders/${id}`);
  },

  update: async (id: number, updateData: Partial<CreateOrderRequest>): Promise<ApiResponse> => {
    return request(API_ENDPOINTS.orders.update(id), {
      method: 'PUT',
      body: JSON.stringify(updateData),
    });
  },

  /** Ledger charges of an order (single source) + whether it was already invoiced, looked up by DO number. */
  getChargesByNo: async (orderNo: string): Promise<ApiResponse> => {
    return request(`/orders/charges-by-no?order_no=${encodeURIComponent(orderNo)}`);
  },

  /** Set the ledger charges of an order that has none yet (refused if it already has charges or is invoiced). */
  initCharges: async (id: number, charges: { ledgerId: number; amount: number }[]): Promise<ApiResponse> => {
    return request(`/orders/${id}/charges`, {
      method: 'POST',
      body: JSON.stringify({ charges }),
    });
  },

  /** Order Punch Modify: replace the order's line items. items: [{ id?, sku_id, order_quantity, rate_of_material }] */
  updateItems: async (id: number, items?: any[], charges?: any[]): Promise<ApiResponse> => {
    return request(`/orders/${id}/items`, {
      method: 'PUT',
      body: JSON.stringify({ items, charges }),
    });
  },

  delete: async (id: number): Promise<ApiResponse> => {
    return request(API_ENDPOINTS.orders.delete(id), {
      method: 'DELETE',
    });
  },

  getSuffixes: async (prefix: string): Promise<ApiResponse<string[]>> => {
    return request(API_ENDPOINTS.orders.getSuffixes(prefix));
  },
};

export const orderLookupApi = {
  lookup: async (search: string): Promise<ApiResponse<{
    orderNo: string;
    customerName: string;
    depoName: string;
    manualSaudaNo: string | null;
    createdAt: string;
    currentStage: string;
    isCompleted: boolean;
  }[]>> => {
    return request(`/order-lookup${buildQuery({ search })}`);
  },
};

export const preApprovalApi = {
  getPending: async (params?: {
    page?: number;
    limit?: number;
    order_no?: string;
    customer_name?: string;
    start_date?: string;
    end_date?: string;
  }): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';

    return adaptList(await request(`/pre-approval/pending${queryString}`), 'orders', flattenOrderItemStage);
  },

  getHistory: async (params?: {
    page?: number;
    limit?: number;
    order_no?: string;
    customer_name?: string;
    start_date?: string;
    end_date?: string;
  }): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';

    return adaptList(await request(`/pre-approval/history${queryString}`), 'orders', flattenOrderItemStage);
  },

  submit: async (id: number, data?: any): Promise<ApiResponse> => {
    return request(`/pre-approval/submit/${id}`, {
      method: 'POST',
      body: JSON.stringify(data || {}),
    });
  },

  deductBudget: async (id: number, data: { orderQuantity: number }): Promise<ApiResponse> => {
    return request(`/pre-approval/deduct-budget/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  submitBatch: async (payload: {
    approvals: Array<{ id: number; [key: string]: any }>;
    cascadeBudgets?: Array<{ base_do: string; oil_type: string; qty: number }>;
    deductions?: Array<{ id: number; orderQuantity: number }>;
    skipIds?: number[];
    newItems?: Array<{ orderId: number; skuId: number; [key: string]: any }>;
  }): Promise<ApiResponse> => {
    return request(`/pre-approval/submit-batch`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  revert: async (orderId: number, remarks: string): Promise<ApiResponse> => {
    return request(`/pre-approval/revert/${orderId}`, {
      method: 'POST',
      body: JSON.stringify({ remarks }),
    });
  },
};

export const approvalApi = {
  getPending: async (params?: {
    page?: number;
    limit?: number;
    order_no?: string;
    customer_name?: string;
    start_date?: string;
    end_date?: string;
    search?: string;
  }): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';

    // Pending is grouped one row per DO (order), not per order_item - see
    // orderApprovalService._groupRowsByOrder on the backend.
    return adaptList(await request(`/approval/pending${queryString}`), 'orders', flattenGroupedOrderApproval);
  },

  getHistory: async (params?: {
    page?: number;
    limit?: number;
    order_no?: string;
    customer_name?: string;
    start_date?: string;
    end_date?: string;
    search?: string;
  }): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';

    return adaptList(await request(`/approval/history${queryString}`), 'orders', flattenGroupedOrderApproval);
  },

  getFilters: async (): Promise<ApiResponse> => {
    return request('/approval/filters');
  },

  getById: async (id: number): Promise<ApiResponse> => {
    return request(`/approval/${id}`);
  },

  // One full order (all items + invoice-style tax breakdown) for the
  // single-DO Approval detail form.
  getByOrderId: async (orderId: number): Promise<ApiResponse> => {
    return request(`/approval/order/${orderId}`);
  },

  // Replace an order's extra taxable-amount charge lines (e.g. Transporting
  // Expenses). Call once per order submit, not once per item.
  setOrderCharges: async (orderId: number, charges: Array<{ ledgerId: number; amount: number }>, userId?: number | null): Promise<ApiResponse> => {
    return request(`/approval/order/${orderId}/charges`, {
      method: 'PUT',
      body: JSON.stringify({ charges, userId }),
    });
  },

  submit: async (id: number, data?: any): Promise<ApiResponse> => {
    return request(`/approval/submit/${id}`, {
      method: 'POST',
      body: JSON.stringify(data || {}),
    });
  },

  revert: async (orderId: number, remarks: string): Promise<ApiResponse> => {
    return request(`/approval/revert/${orderId}`, {
      method: 'POST',
      body: JSON.stringify({ remarks }),
    });
  },
};

export const dispatchPlanningApi = {
  getPending: async (params?: {
    page?: number;
    limit?: number;
    order_no?: string;
    customer_name?: string;
    start_date?: string;
    end_date?: string;
    manual_sauda_no?: string;
    depo_names?: string[];
  }): Promise<ApiResponse> => {
    return adaptList(await request(`/dispatch-planning/pending${buildQuery(params)}`), 'dispatches', flattenOrderItemStage);
  },

  getHistory: async (params?: {
    page?: number;
    limit?: number;
    order_no?: string;
    customer_name?: string;
    start_date?: string;
    end_date?: string;
    manual_sauda_no?: string;
    depo_names?: string[];
  }): Promise<ApiResponse> => {
    return adaptList(await request(`/dispatch-planning/history${buildQuery(params)}`), 'dispatches', flattenOrderItemStage);
  },

  submit: async (id: number, data?: any): Promise<ApiResponse> => {
    return request(`/dispatch-planning/submit/${id}`, {
      method: 'POST',
      body: JSON.stringify(data || {}),
    });
  },

  revert: async (id: number, userId: number | null, remarks?: string): Promise<ApiResponse> => {
    return request(`/dispatch-planning/revert/${id}`, {
      method: 'POST',
      body: JSON.stringify({ userId, remarks }),
    });
  },

  revertToApproval: async (id: number, userId: number | null, remarks?: string): Promise<ApiResponse> => {
    return request(`/dispatch-planning/revert-to-approval/${id}`, {
      method: 'POST',
      body: JSON.stringify({ userId, remarks }),
    });
  },

  cancel: async (id: number, userId: number | null, remarks: string): Promise<ApiResponse> => {
    return request(`/dispatch-planning/cancel/${id}`, {
      method: 'POST',
      body: JSON.stringify({ userId, remarks }),
    });
  },

  updateTransferDetails: async (id: number, data: any): Promise<ApiResponse> => {
    return request(`/dispatch-planning/update-transfer/${id}`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  preclose: async (id: number, data: { precloseQty: number, userId: number | null, action: string, precloseRemarks: string }): Promise<ApiResponse> => {
    return request(`/dispatch-planning/preclose/${id}`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
};

export const actualDispatchApi = {
  getPending: async (params?: {
    page?: number;
    limit?: number;
    search?: string;
    party_name?: string;
    depo_names?: string[];
    manual_sauda_no?: string;
    do_date_from?: string;
    do_date_to?: string;
  }): Promise<ApiResponse> => {
    return adaptList(await request(`/actual-dispatch/pending${buildQuery(params)}`), 'dispatches', flattenDispatchStage);
  },

  getVehicleTareStats: async (vehicleId: number | string): Promise<ApiResponse> => {
    return request(`/actual-dispatch/vehicle-tare/${vehicleId}`);
  },

  getHistory: async (params?: {
    page?: number;
    limit?: number;
    search?: string;
    party_name?: string;
    depo_names?: string[];
    manual_sauda_no?: string;
    do_date_from?: string;
    do_date_to?: string;
  }): Promise<ApiResponse> => {
    return adaptList(await request(`/actual-dispatch/history${buildQuery(params)}`), 'dispatches', flattenDispatchStage);
  },

  submit: async (id: number, data?: any): Promise<ApiResponse> => {
    return request(`/actual-dispatch/submit/${id}`, {
      method: 'POST',
      body: JSON.stringify(data || {}),
    });
  },

  revert: async (id: number, userId: number | null, remarks?: string): Promise<ApiResponse> => {
    return request(`/actual-dispatch/revert/${id}`, {
      method: 'POST',
      body: JSON.stringify({ userId, remarks }),
    });
  },

  revertToDispatchPlanning: async (id: number, userId: number | null, remarks?: string): Promise<ApiResponse> => {
    return request(`/actual-dispatch/revert-to-planning/${id}`, {
      method: 'POST',
      body: JSON.stringify({ userId, remarks }),
    });
  },

  revertToPrev: async (id: number, userId: number | null, remarks?: string): Promise<ApiResponse> => {
    return request(`/actual-dispatch/revert-to-prev/${id}`, {
      method: 'POST',
      body: JSON.stringify({ userId, remarks }),
    });
  },

  getFilters: async (): Promise<ApiResponse> => {
    return request('/actual-dispatch/filters');
  },

  cancelUnselected: async (dispatchIds: number[]): Promise<ApiResponse> => {
    return request('/actual-dispatch/cancel-unselected', {
      method: 'POST',
      body: JSON.stringify({ dispatchIds }),
    });
  },
};

export const reachVehicleApi = {
  getPending: async (params?: {
    page?: number;
    limit?: number;
    search?: string;
    order_no?: string;
    customer_name?: string;
    start_date?: string;
    end_date?: string;
    party_name?: string;
    depo_names?: string[];
    manual_sauda_no?: string;
    do_date_from?: string;
    do_date_to?: string;
  }): Promise<ApiResponse> => {
    return request(`/reach-vehicle/pending${buildQuery(params)}`);
  },

  getHistory: async (params?: {
    page?: number;
    limit?: number;
    search?: string;
    party_name?: string;
    depo_names?: string[];
    manual_sauda_no?: string;
    do_date_from?: string;
    do_date_to?: string;
  }): Promise<ApiResponse> => {
    return request(`/reach-vehicle/history${buildQuery(params)}`);
  },

  submit: async (id: number, data: any): Promise<ApiResponse> => {
    return request(`/reach-vehicle/submit/${id}`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  revert: async (id: number, userId: number | null, remarks?: string): Promise<ApiResponse> => {
    return request(`/reach-vehicle/revert/${id}`, {
      method: 'POST',
      body: JSON.stringify({ userId, remarks }),
    });
  },

  revertToPrev: async (reachVehicleIds: number[], remarks: string): Promise<ApiResponse> => {
    return request(`/reach-vehicle/revert-to-prev`, {
      method: 'POST',
      body: JSON.stringify({ reachVehicleIds, remarks }),
    });
  },
};

// Stage 5 (carved out of Actual Dispatch): consolidate DOs, assign a vehicle/
// transporter, generate the gate pass. Same row shape as actual-dispatch's
// pending/history rows (dispatches.id space) — reuses flattenDispatchStage as-is.
export const planVehicleApi = {
  getPending: async (params?: {
    page?: number;
    limit?: number;
    search?: string;
    party_name?: string;
    depo_names?: string[];
    manual_sauda_no?: string;
    do_date_from?: string;
    do_date_to?: string;
  }): Promise<ApiResponse> => {
    return adaptList(await request(`/plan-vehicle/pending${buildQuery(params)}`), 'dispatches', flattenDispatchStage);
  },

  getHistory: async (params?: {
    page?: number;
    limit?: number;
    search?: string;
    party_name?: string;
    depo_names?: string[];
    manual_sauda_no?: string;
    do_date_from?: string;
    do_date_to?: string;
  }): Promise<ApiResponse> => {
    return adaptList(await request(`/plan-vehicle/history${buildQuery(params)}`), 'dispatches', flattenDispatchStage);
  },

  submit: async (id: number, data?: any): Promise<ApiResponse> => {
    return request(`/plan-vehicle/submit/${id}`, {
      method: 'POST',
      body: JSON.stringify(data || {}),
    });
  },

  // One stage back: the shipment returns to Dispatch Planning.
  revertToDispatchPlanning: async (id: number, userId: number | null, remarks?: string): Promise<ApiResponse> => {
    return request(`/plan-vehicle/revert-to-planning/${id}`, {
      method: "POST",
      body: JSON.stringify({ userId, remarks }),
    });
  },

  revert: async (id: number, userId: number | null, remarks?: string): Promise<ApiResponse> => {
    return request(`/plan-vehicle/revert/${id}`, {
      method: 'POST',
      body: JSON.stringify({ userId, remarks }),
    });
  },
};

export const gateInApi = {
  getPending: (params?: { page?: number; limit?: number; search?: string }): Promise<ApiResponse> => {
    return request(`/gate-in/pending${buildQuery(params)}`);
  },

  getHistory: (params?: { page?: number; limit?: number }): Promise<ApiResponse> => {
    const qs = params ? '?' + new URLSearchParams(params as any).toString() : '';
    return request(`/gate-in/history${qs}`);
  },

  submit: (data: {
    orderKey: string;
    username: string;
    frontVehicleImage?: string;
    backVehicleImage?: string;
    driverPhoto?: string;
    gatepassPhoto?: string;
    vehicleNumber?: string;
    driverName?: string;
    holdIncident?: any;
  }): Promise<ApiResponse> =>
    request('/gate-in/submit', { method: 'POST', body: JSON.stringify(data) }),

  revertToPlanVehicle: (orderKey: string, remarks: string): Promise<ApiResponse> =>
    request('/gate-in/revert', { method: 'POST', body: JSON.stringify({ orderKey, remarks }) }),

  check: (orderKey: string): Promise<ApiResponse> =>
    request(`/gate-in/check?order_key=${encodeURIComponent(orderKey)}`),

  getSettings: (): Promise<ApiResponse> =>
    request('/gate-in/settings'),

  updateSettings: (data: { photos_mandatory: boolean }): Promise<ApiResponse> =>
    request('/gate-in/settings', { method: 'PUT', body: JSON.stringify(data) }),
};

export const draftApi = {
  save: (username: string, orderKey: string, data: any): Promise<ApiResponse> =>
    request('/drafts', {
      method: 'POST',
      body: JSON.stringify({ username, orderKey, data }),
    }),

  get: (orderKey: string): Promise<ApiResponse> =>
    request(`/drafts?orderKey=${encodeURIComponent(orderKey)}`),

  delete: (orderKey: string): Promise<ApiResponse> =>
    request(`/drafts?orderKey=${encodeURIComponent(orderKey)}`, {
      method: 'DELETE',
    }),
};

export const securityGuardApprovalApi = {
  getPending: async (params?: {
    page?: number;
    limit?: number;
    search?: string;
    customer_name?: string;
    depo_names?: string[];
    manual_sauda_no?: string;
    do_date_from?: string;
    do_date_to?: string;
  }): Promise<ApiResponse> => {
    let url = '/security-approval/pending?';
    if (params) {
      const { page, limit, search, customer_name, depo_names, manual_sauda_no, do_date_from, do_date_to } = params;
      if (page) url += `page=${page}&`;
      if (limit) url += `limit=${limit}&`;
      if (search) url += `search=${encodeURIComponent(search)}&`;
      if (manual_sauda_no) url += `manual_sauda_no=${encodeURIComponent(manual_sauda_no)}&`;
      if (do_date_from) url += `do_date_from=${encodeURIComponent(do_date_from)}&`;
      if (do_date_to) url += `do_date_to=${encodeURIComponent(do_date_to)}&`;
      if (customer_name) url += `customer_name=${encodeURIComponent(customer_name)}&`;
      if (depo_names && depo_names.length > 0) {
        depo_names.forEach(d => url += `depo_names=${encodeURIComponent(d)}&`);
      }
    }
    return adaptList(await request(url.endsWith('&') || url.endsWith('?') ? url.slice(0, -1) : url), 'approvals', flattenSecurityStage);
  },

  getHistory: async (params?: {
    page?: number;
    limit?: number;
    search?: string;
    customer_name?: string;
    depo_names?: string[];
    start_date?: string;
    end_date?: string;
    manual_sauda_no?: string;
    do_date_from?: string;
    do_date_to?: string;
  }): Promise<ApiResponse> => {
    let url = '/security-approval/history?';
    if (params) {
      const { page, limit, search, customer_name, depo_names, start_date, end_date, manual_sauda_no, do_date_from, do_date_to } = params;
      if (page) url += `page=${page}&`;
      if (limit) url += `limit=${limit}&`;
      if (search) url += `search=${encodeURIComponent(search)}&`;
      if (manual_sauda_no) url += `manual_sauda_no=${encodeURIComponent(manual_sauda_no)}&`;
      if (do_date_from) url += `do_date_from=${encodeURIComponent(do_date_from)}&`;
      if (do_date_to) url += `do_date_to=${encodeURIComponent(do_date_to)}&`;
      if (customer_name) url += `customer_name=${encodeURIComponent(customer_name)}&`;
      if (depo_names && depo_names.length > 0) {
        depo_names.forEach(d => url += `depo_names=${encodeURIComponent(d)}&`);
      }
      if (start_date) url += `start_date=${start_date}&`;
      if (end_date) url += `end_date=${end_date}&`;
    }
    return adaptList(await request(url.endsWith('&') || url.endsWith('?') ? url.slice(0, -1) : url), 'approvals', flattenSecurityStage);
  },

  getFilters: async (): Promise<ApiResponse> => {
    return request('/security-approval/filters');
  },

  getById: async (id: number): Promise<ApiResponse> => {
    return request(`/security-approval/${id}`);
  },

  submit: async (id: number | string, data: any): Promise<ApiResponse> => {
    return request(`/security-approval/submit/${id}`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },
};

export const makeInvoiceApi = {
  getPending: async (params?: {
    page?: number;
    limit?: number;
    d_sr_number?: string;
    so_no?: string;
    party_name?: string;
    search?: string;
    manual_sauda_no?: string;
    do_date_from?: string;
    do_date_to?: string;
  }): Promise<ApiResponse> => {
    return adaptList(await request(`/make-invoice/pending${buildQuery(params)}`), 'invoices', flattenInvoiceStage);
  },

  getHistory: async (params?: {
    page?: number;
    limit?: number;
    d_sr_number?: string;
    so_no?: string;
    party_name?: string;
    search?: string;
    manual_sauda_no?: string;
    do_date_from?: string;
    do_date_to?: string;
  }): Promise<ApiResponse> => {
    return adaptList(await request(`/make-invoice/history${buildQuery(params)}`), 'invoices', flattenInvoiceStage);
  },

  getById: async (id: number | string): Promise<ApiResponse> => {
    return request(`/make-invoice/${id}`);
  },

  submit: async (id: number | string, data: any): Promise<ApiResponse> => {
    return request(`/make-invoice/submit/${id}`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  revert: async (invoiceIds: number[], remarks: string): Promise<ApiResponse> => {
    return request(`/make-invoice/revert`, {
      method: "POST",
      body: JSON.stringify({ invoiceIds, remarks }),
    });
  },
};

export const checkInvoiceApi = {
  getPending: async (params?: {
    page?: number;
    limit?: number;
    d_sr_number?: string;
    so_no?: string;
    party_name?: string;
    search?: string;
    manual_sauda_no?: string;
    do_date_from?: string;
    do_date_to?: string;
  }): Promise<ApiResponse> => {
    return adaptList(await request(`/check-invoice/pending${buildQuery(params)}`), 'invoices', flattenInvoiceStage);
  },

  getHistory: async (params?: {
    page?: number;
    limit?: number;
    d_sr_number?: string;
    so_no?: string;
    party_name?: string;
    search?: string;
    manual_sauda_no?: string;
    do_date_from?: string;
    do_date_to?: string;
  }): Promise<ApiResponse> => {
    return adaptList(await request(`/check-invoice/history${buildQuery(params)}`), 'invoices', flattenInvoiceStage);
  },

  submit: async (id: number | string, data: any): Promise<ApiResponse> => {
    return request(`/check-invoice/submit/${id}`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },
};

export const collectionApi = {
  getPending: async (params?: {
    page?: number;
    limit?: number;
    search?: string;
    invoice_no?: string;
    customer_name?: string;
    view?: "receivable" | "disputed" | "all";
    do_date_from?: string;
    do_date_to?: string;
  }): Promise<ApiResponse> => {
    return request(`/collections/pending${buildQuery(params)}`);
  },

  getSuggestion: async (params: {
    invoiceId: number;
    receiptDate?: string;
    tdsRuleId?: number;
    gstPercent?: number;
  }): Promise<ApiResponse> => {
    return request(`/collections/suggestion${buildQuery(params)}`);
  },

  getInvoiceReceipts: async (invoiceId: number): Promise<ApiResponse> => {
    return request(`/collections/receipts/${invoiceId}`);
  },

  getHistory: async (params?: {
    page?: number;
    limit?: number;
    search?: string;
    customer_name?: string;
    from?: string;
    to?: string;
    entry?: "receipts" | "disputes" | "cleared";
  }): Promise<ApiResponse> => {
    return request(`/collections/history${buildQuery(params)}`);
  },

  setDispute: async (data: { invoiceId: number; disputed: boolean; remarks: string }): Promise<ApiResponse> => {
    return request(`/collections/dispute`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  addReceipt: async (data: any): Promise<ApiResponse> => {
    return request(`/collections/add-receipt`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  revert: async (invoiceNo: string, remarks: string): Promise<ApiResponse> => {
    return request(`/collections/revert`, {
      method: "POST",
      body: JSON.stringify({ invoiceNo, remarks }),
    });
  },

  // CD eligibility exceptions (CD given beyond the payment-condition days)
  getCdExceptions: async (params?: { status?: string; from?: string; to?: string }): Promise<ApiResponse> => {
    return request(`/collections/cd-exceptions${buildQuery(params)}`);
  },

  reviewCdException: async (id: number, data: { action: "approve" | "reject"; remarks?: string }): Promise<ApiResponse> => {
    return request(`/collections/cd-exceptions/${id}/review`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  getCdExceptionReport: async (params?: { from?: string; to?: string }): Promise<ApiResponse> => {
    return request(`/collections/cd-exceptions/report${buildQuery(params)}`);
  },
};

export const finalInvoiceApi = {
  getPending: async (params?: {
    page?: number;
    limit?: number;
    order_no?: string;
    customer_name?: string;
    start_date?: string;
    end_date?: string;
  }): Promise<ApiResponse> => {
    return request(`/final-invoice/pending${buildQuery(params)}`);
  },

  getHistory: async (params?: {
    page?: number;
    limit?: number;
    order_no?: string;
    customer_name?: string;
    start_date?: string;
    end_date?: string;
  }): Promise<ApiResponse> => {
    return request(`/final-invoice/history${buildQuery(params)}`);
  },

  submit: async (id: number | string, data: any): Promise<ApiResponse> => {
    return request(`/final-invoice/submit/${id}`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  revert: async (invoiceIds: number[], remarks: string): Promise<ApiResponse> => {
    return request(`/final-invoice/revert`, {
      method: "POST",
      body: JSON.stringify({ invoiceIds, remarks }),
    });
  },
};

export const gateOutApi = {
  getPending: async (params?: {
    page?: number;
    limit?: number;
    d_sr_number?: string;
    so_no?: string;
    party_name?: string;
    search?: string;
    manual_sauda_no?: string;
    do_date_from?: string;
    do_date_to?: string;
  }): Promise<ApiResponse> => {
    return adaptList(await request(`/gate-out/pending${buildQuery(params)}`), 'orders', flattenGateOutStage);
  },

  getHistory: async (params?: {
    page?: number;
    limit?: number;
    d_sr_number?: string;
    so_no?: string;
    party_name?: string;
    search?: string;
    manual_sauda_no?: string;
    do_date_from?: string;
    do_date_to?: string;
  }): Promise<ApiResponse> => {
    return adaptList(await request(`/gate-out/history${buildQuery(params)}`), 'orders', flattenGateOutStage);
  },

  submit: async (id: number | string, data: any): Promise<ApiResponse> => {
    return request(`/gate-out/submit/${id}`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  revert: async (gateOutIds: number[], remarks: string): Promise<ApiResponse> => {
    return request(`/gate-out/revert`, {
      method: "POST",
      body: JSON.stringify({ gateOutIds, remarks }),
    });
  },
};

export const unloadingApi = {
  getPending: async (params?: {
    page?: number;
    limit?: number;
    d_sr_number?: string;
    so_no?: string;
    party_name?: string;
    depo_names?: string[];
    search?: string;
    order_no?: string;
    customer_name?: string;
    start_date?: string;
    end_date?: string;
    manual_sauda_no?: string;
    do_date_from?: string;
    do_date_to?: string;
  }): Promise<ApiResponse> => {
    return adaptList(await request(`/unloading/pending${buildQuery(params)}`), 'orders', flattenUnloadingStage);
  },

  getHistory: async (params?: {
    page?: number;
    limit?: number;
    d_sr_number?: string;
    so_no?: string;
    party_name?: string;
    depo_names?: string[];
    search?: string;
    order_no?: string;
    customer_name?: string;
    start_date?: string;
    end_date?: string;
    manual_sauda_no?: string;
    do_date_from?: string;
    do_date_to?: string;
  }): Promise<ApiResponse> => {
    return adaptList(await request(`/unloading/history${buildQuery(params)}`), 'orders', flattenUnloadingStage);
  },

  submit: async (id: number | string, data: any): Promise<ApiResponse> => {
    return request(`/unloading/submit/${id}`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  revert: async (unloadingIds: number[], remarks: string): Promise<ApiResponse> => {
    return request(`/unloading/revert`, {
      method: "POST",
      body: JSON.stringify({ unloadingIds, remarks }),
    });
  },

  // Losses reported at Unloading that wait for Company Admin approval.
  getApprovals: async (params?: { page?: number; limit?: number }): Promise<ApiResponse> => {
    return adaptList(await request(`/unloading/approvals${buildQuery(params)}`), 'orders', flattenUnloadingStage);
  },

  // Company Admin only. decision: 'approve' | 'reject' (reject needs remarks).
  review: async (id: number | string, data: {
    decision: 'approve' | 'reject';
    remarks?: string;
    shortageBorneBy?: string;
    containerBorneBy?: Record<number, string>;
  }): Promise<ApiResponse> => {
    return request(`/unloading/review/${id}`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },
};

export const returnApi = {
  getOptions: async (): Promise<ApiResponse> => request(`/returns/options`),

  // Order Punch (category = Sales Return)
  getReturnableInvoices: async (customerId: number | string): Promise<ApiResponse> =>
    request(`/returns/invoices${buildQuery({ customer_id: customerId })}`),

  getInvoiceLines: async (customerId: number | string, invoiceNo: string): Promise<ApiResponse> =>
    request(`/returns/invoices/${encodeURIComponent(invoiceNo)}/lines${buildQuery({ customer_id: customerId })}`),

  // Stock Return (Cases I / II): transfers whose stock reached a depot and can still be returned
  getReturnableTransfers: async (depotId: number | string): Promise<ApiResponse> =>
    request(`/returns/stock/transfers${buildQuery({ depot_id: depotId })}`),
  getStockReturns: async (): Promise<ApiResponse> => request(`/returns/stock/list`),
  getSalesReturns: async (): Promise<ApiResponse> => request(`/returns/sales/list`),

  // Main Gate "Stock Return" gate pass
  createGatePass: async (data: any): Promise<ApiResponse> =>
    request(`/returns/gate-pass`, { method: "POST", body: JSON.stringify(data) }),
  getGatePasses: async (params?: Record<string, any>): Promise<ApiResponse> =>
    request(`/returns/gate-pass${buildQuery(params)}`),

  // Stage 17 - Credit Note
  getPendingCreditNotes: async (params?: Record<string, any>): Promise<ApiResponse> =>
    request(`/returns/credit-notes/pending${buildQuery(params)}`),
  getCreditNoteHistory: async (params?: Record<string, any>): Promise<ApiResponse> =>
    request(`/returns/credit-notes/history${buildQuery(params)}`),
  getCreditNoteInvoiceOptions: async (id: number | string): Promise<ApiResponse> =>
    request(`/returns/credit-notes/${id}/invoice-options`),
  submitCreditNote: async (id: number | string, data: any): Promise<ApiResponse> =>
    request(`/returns/credit-notes/submit/${id}`, { method: "POST", body: JSON.stringify(data) }),
  revertCreditNote: async (id: number | string, remarks: string): Promise<ApiResponse> =>
    request(`/returns/credit-notes/revert/${id}`, { method: "POST", body: JSON.stringify({ remarks }) }),

  // Stage 18 - Unload Returned Stock
  getPendingUnloadings: async (params?: Record<string, any>): Promise<ApiResponse> =>
    request(`/returns/unloading/pending${buildQuery(params)}`),
  getUnloadingHistory: async (params?: Record<string, any>): Promise<ApiResponse> =>
    request(`/returns/unloading/history${buildQuery(params)}`),
  submitUnloading: async (id: number | string, data: any): Promise<ApiResponse> =>
    request(`/returns/unloading/submit/${id}`, { method: "POST", body: JSON.stringify(data) }),
  revertUnloading: async (id: number | string, remarks: string): Promise<ApiResponse> =>
    request(`/returns/unloading/revert/${id}`, { method: "POST", body: JSON.stringify({ remarks }) }),
};

// Stage 20 - Transport Bills
export const transportBillApi = {
  getPending: async (params?: Record<string, any>): Promise<ApiResponse> =>
    request(`/transport-bills/pending${buildQuery(params)}`),
  getHistory: async (params?: Record<string, any>): Promise<ApiResponse> =>
    request(`/transport-bills/history${buildQuery(params)}`),
  getAccess: async (): Promise<ApiResponse> => request(`/transport-bills/access`),
  getDetail: async (id: number | string): Promise<ApiResponse> => request(`/transport-bills/${id}`),
  saveActuals: async (id: number | string, data: any): Promise<ApiResponse> =>
    request(`/transport-bills/${id}/actuals`, { method: "POST", body: JSON.stringify(data) }),
  approve: async (id: number | string, data: any): Promise<ApiResponse> =>
    request(`/transport-bills/${id}/approve`, { method: "POST", body: JSON.stringify(data) }),
  recordVoucher: async (id: number | string, data: any): Promise<ApiResponse> =>
    request(`/transport-bills/${id}/voucher`, { method: "POST", body: JSON.stringify(data) }),
  revert: async (id: number | string, remarks: string): Promise<ApiResponse> =>
    request(`/transport-bills/${id}/revert`, { method: "POST", body: JSON.stringify({ remarks }) }),
};

// Stage 21 - Diesel Bills
export const dieselBillApi = {
  getPending: async (params?: Record<string, any>): Promise<ApiResponse> =>
    request(`/diesel-bills/pending${buildQuery(params)}`),
  getHistory: async (params?: Record<string, any>): Promise<ApiResponse> =>
    request(`/diesel-bills/history${buildQuery(params)}`),
  getAccess: async (): Promise<ApiResponse> => request(`/diesel-bills/access`),
  getDetail: async (id: number | string): Promise<ApiResponse> => request(`/diesel-bills/${id}`),
  save: async (id: number | string, data: any): Promise<ApiResponse> =>
    request(`/diesel-bills/${id}/save`, { method: "POST", body: JSON.stringify(data) }),
  approve: async (id: number | string, data: any): Promise<ApiResponse> =>
    request(`/diesel-bills/${id}/approve`, { method: "POST", body: JSON.stringify(data) }),
  createLedger: async (data: any): Promise<ApiResponse> =>
    request(`/diesel-bills/ledger`, { method: "POST", body: JSON.stringify(data) }),
  revert: async (id: number | string, remarks: string): Promise<ApiResponse> =>
    request(`/diesel-bills/${id}/revert`, { method: "POST", body: JSON.stringify({ remarks }) }),
};

export const damageAdjustmentApi = {
  getPending: async (params?: {
    page?: number;
    limit?: number;
    d_sr_number?: string;
    so_no?: string;
    party_name?: string;
    search?: string;
    manual_sauda_no?: string;
    do_date_from?: string;
    do_date_to?: string;
  }): Promise<ApiResponse> => {
    return adaptList(await request(`/damage-adjustment/pending${buildQuery(params)}`), 'orders', flattenDamageStage);
  },

  getHistory: async (params?: {
    page?: number;
    limit?: number;
    d_sr_number?: string;
    so_no?: string;
    party_name?: string;
    search?: string;
    manual_sauda_no?: string;
    do_date_from?: string;
    do_date_to?: string;
  }): Promise<ApiResponse> => {
    return adaptList(await request(`/damage-adjustment/history${buildQuery(params)}`), 'orders', flattenDamageStage);
  },

  submit: async (id: number | string, data: any): Promise<ApiResponse> => {
    return request(`/damage-adjustment/submit/${id}`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  revert: async (damageAdjustmentIds: number[], remarks: string): Promise<ApiResponse> => {
    return request(`/damage-adjustment/revert`, {
      method: "POST",
      body: JSON.stringify({ damageAdjustmentIds, remarks }),
    });
  },
};

export const userApi = {
  getAll: async (params?: {
    page?: number;
    limit?: number;
    role?: string;
    status?: string;
    search?: string;
  }): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';
    return request(`/users${queryString}`);
  },

  getById: async (id: number): Promise<ApiResponse> => {
    return request(`/users/${id}`);
  },

  create: async (userData: any): Promise<ApiResponse> => {
    return request('/users', {
      method: 'POST',
      body: JSON.stringify(userData),
    });
  },

  update: async (id: number, userData: any): Promise<ApiResponse> => {
    return request(`/users/${id}`, {
      method: 'PUT',
      body: JSON.stringify(userData),
    });
  },

  delete: async (id: number): Promise<ApiResponse> => {
    return request(`/users/${id}`, {
      method: 'DELETE',
    });
  },

  me: async (): Promise<ApiResponse> => {
    return request('/users/me');
  },

  login: async (credentials: { username: string; password: string }): Promise<ApiResponse> => {
    return request('/users/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
    });
  },

  logout: async (): Promise<ApiResponse> => {
    return request('/users/logout', {
      method: 'POST',
    });
  },

  getPageAccessOptions: async (): Promise<ApiResponse> => {
    return request('/users/page-access-options');
  },

  getCsvFormats: async (id: number): Promise<ApiResponse> => {
    return request(`/users/${id}/csv-formats`);
  },

  saveCsvFormats: async (id: number, formats: Record<string, string[]>): Promise<ApiResponse> => {
    return request(`/users/${id}/csv-formats`, {
      method: 'PUT',
      body: JSON.stringify({ formats }),
    });
  },

  getColumnPrefs: async (id: number): Promise<ApiResponse> => {
    return request(`/users/${id}/column-prefs`);
  },

  saveColumnPrefs: async (
    id: number,
    stageKey: string,
    partial: { visible?: string[]; order?: string[]; sort?: { field: string; dir: 'asc' | 'desc' } | null; filters?: Record<string, any> | null },
    opts?: { keepalive?: boolean }
  ): Promise<ApiResponse> => {
    return request(`/users/${id}/column-prefs`, {
      method: 'PUT',
      body: JSON.stringify({ stageKey, ...partial }),
      ...(opts?.keepalive ? { keepalive: true } : {}),
    });
  },
};

export const customerApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';
    return request(`/customers${queryString}`);
  },

  getById: async (id: number): Promise<ApiResponse> => {
    return request(`/customers/${id}`);
  },

  getByName: async (name: string): Promise<ApiResponse> => {
    return request(`/customers/name/${encodeURIComponent(name)}`);
  },

  create: async (data: any): Promise<ApiResponse> => {
    return request('/customers', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  update: async (id: number, data: any): Promise<ApiResponse> => {
    return request(`/customers/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  delete: async (id: number): Promise<ApiResponse> => {
    return request(`/customers/${id}`, {
      method: 'DELETE',
    });
  },

  getPending: async (): Promise<ApiResponse> => {
    return request('/customers/pending');
  },

  review: async (id: number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => {
    return request(`/customers/${id}/approval`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  bulkImport: async (rows: any[]): Promise<ApiResponse> => {
    return request('/customers/bulk-import', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    });
  },

  /** Tag EXISTING customers to godown(s). rows: [{ customer_code?, gstin?, customer_name?, godown }]; mode 'add' | 'replace'. */
  bulkTagGodowns: async (rows: any[], mode: 'add' | 'replace' = 'add', dryRun = false): Promise<ApiResponse> => {
    return request('/customers/bulk-godown', {
      method: 'POST',
      body: JSON.stringify({ rows, mode, dry_run: dryRun }),
    });
  },

  /** Every customer with its current godown(s) - feeds the Tag Godown sheet. */
  getGodownTagSheet: async (): Promise<ApiResponse> => {
    return request('/customers/godown-tags');
  },

  getGstHistory: async (id: number): Promise<ApiResponse> => {
    return request(`/customers/${id}/gst-history`);
  },

  getMailingHistory: async (id: number | string): Promise<ApiResponse> => {
    return request(`/customers/${id}/mailing-history`);
  },

  getStructuredGstHistory: async (id: number | string): Promise<ApiResponse> => {
    return request(`/customers/${id}/structured-gst-history`);
  },

  getMsmeHistory: async (id: number | string): Promise<ApiResponse> => {
    return request(`/customers/${id}/msme-history`);
  },

  getFssaiHistory: async (id: number | string): Promise<ApiResponse> => {
    return request(`/customers/${id}/fssai-history`);
  },

  getEffectiveDetails: async (id: number | string, date?: string): Promise<ApiResponse> => {
    const qs = date ? `?date=${encodeURIComponent(date)}` : '';
    return request(`/customers/${id}/effective-details${qs}`);
  },

  addSectionHistory: async (id: number | string, sectionOrData: string | Record<string, any>, data?: any): Promise<ApiResponse> => {
    const payload = typeof sectionOrData === 'string' ? { section: sectionOrData, ...data } : sectionOrData;
    return request(`/customers/${id}/section-history`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};

export const skuApi = {
  getAll: async (params?: {
    all?: string;
    page?: number;
    limit?: number;
    search?: string;
    scope?: string;
  }): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';
    return request(`/skus${queryString}`);
  },

  getById: async (id: number): Promise<ApiResponse> => {
    return request(`/skus/${id}`);
  },

  getRateByName: async (skuName: string): Promise<any> => {
    return request(`/skus/rate/${encodeURIComponent(skuName)}`);
  },

  getAllSkuRates: async (): Promise<ApiResponse> => {
    return request('/skus/rates/all');
  },
};

export const depotApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';
    const res: any = await request(`/depots${queryString}`);
    // Every depot / godown list in the app: Banari first, rest A-Z.
    if (res?.success && Array.isArray(res.data?.depots)) {
      res.data.depots = sortDepotsBanariFirst(res.data.depots);
    }
    return res;
  },

  getById: async (id: string): Promise<ApiResponse> => {
    return request(`/depots/${id}`);
  },

  getByName: async (name: string): Promise<ApiResponse> => {
    return request(`/depots/name/${encodeURIComponent(name)}`);
  },

  create: async (data: any): Promise<ApiResponse> => {
    return request('/depots', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  update: async (id: string | number, data: any): Promise<ApiResponse> => {
    return request(`/depots/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  delete: async (id: string | number): Promise<ApiResponse> => {
    return request(`/depots/${id}`, { method: 'DELETE' });
  },
  getPending: async (): Promise<ApiResponse> => request('/depots/pending'),
  review: async (id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => request(`/depots/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) }),
  bulkImport: async (rows: any[]): Promise<ApiResponse> => {
    return request('/depots/bulk-import', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    });
  },
};

export const stateApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params ? '?' + new URLSearchParams(params as any).toString() : '';
    return request(`/states${queryString}`);
  },
  getById: async (id: string | number): Promise<ApiResponse> => request(`/states/${id}`),
  create: async (data: any): Promise<ApiResponse> => request('/states', { method: 'POST', body: JSON.stringify(data) }),
  update: async (id: string | number, data: any): Promise<ApiResponse> => request(`/states/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: async (id: string | number): Promise<ApiResponse> => request(`/states/${id}`, { method: 'DELETE' }),
  getPending: async (): Promise<ApiResponse> => request('/states/pending'),
  review: async (id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => request(`/states/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) }),
};

export const districtApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params ? '?' + new URLSearchParams(params as any).toString() : '';
    return request(`/districts${queryString}`);
  },
  getById: async (id: string | number): Promise<ApiResponse> => request(`/districts/${id}`),
  create: async (data: any): Promise<ApiResponse> => request('/districts', { method: 'POST', body: JSON.stringify(data) }),
  update: async (id: string | number, data: any): Promise<ApiResponse> => request(`/districts/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: async (id: string | number): Promise<ApiResponse> => request(`/districts/${id}`, { method: 'DELETE' }),
  getPending: async (): Promise<ApiResponse> => request('/districts/pending'),
  review: async (id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => request(`/districts/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) }),
};

export const subDistrictApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params ? '?' + new URLSearchParams(params as any).toString() : '';
    return request(`/sub-districts${queryString}`);
  },
  getById: async (id: string | number): Promise<ApiResponse> => request(`/sub-districts/${id}`),
  create: async (data: any): Promise<ApiResponse> => request('/sub-districts', { method: 'POST', body: JSON.stringify(data) }),
  update: async (id: string | number, data: any): Promise<ApiResponse> => request(`/sub-districts/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: async (id: string | number): Promise<ApiResponse> => request(`/sub-districts/${id}`, { method: 'DELETE' }),
  getPending: async (): Promise<ApiResponse> => request('/sub-districts/pending'),
  review: async (id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => request(`/sub-districts/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) }),
};

export type LookupType =
  | 'is_gst_registered'
  | 'gst_registration_type'
  | 'city'
  | 'post'
  | 'thana'
  | 'sub_district'
  | 'district'
  | 'state'
  | 'msme_registration_type'
  | 'msme_activity_type'
  | 'fssai_licence_type'
  | 'bank_name'
  | 'insurance_company'
  | 'transaction_type'
  | 'uqc'
  | 'gst_rate'
  | 'hsn_code'
  | 'sac_code'
  | 'type_of_supply'
  | 'vehicle_type'
  | 'fuel_type'
  | 'rto_code'
  | 'stock_category'
  | 'oil_type'
  | 'gps_company'
  | 'gps_type'
  | 'gps_installed_by';

export const lookupApi = {
  getAll: async (type: LookupType, params?: any): Promise<ApiResponse> => {
    if (type === 'state') return stateApi.getAll(params);
    if (type === 'district') return districtApi.getAll(params);
    if (type === 'sub_district') return subDistrictApi.getAll(params);
    const queryString = params ? '?' + new URLSearchParams(params as any).toString() : '';
    return request(`/lookups/${type}${queryString}`);
  },
  getById: async (type: LookupType, id: string | number): Promise<ApiResponse> => {
    if (type === 'state') return stateApi.getById(id);
    if (type === 'district') return districtApi.getById(id);
    if (type === 'sub_district') return subDistrictApi.getById(id);
    return request(`/lookups/${type}/${id}`);
  },
  create: async (type: LookupType, data: any): Promise<ApiResponse> => {
    if (type === 'state') return stateApi.create(data);
    if (type === 'district') return districtApi.create(data);
    if (type === 'sub_district') return subDistrictApi.create(data);
    return request(`/lookups/${type}`, { method: 'POST', body: JSON.stringify(data) });
  },
  update: async (type: LookupType, id: string | number, data: any): Promise<ApiResponse> => {
    if (type === 'state') return stateApi.update(id, data);
    if (type === 'district') return districtApi.update(id, data);
    if (type === 'sub_district') return subDistrictApi.update(id, data);
    return request(`/lookups/${type}/${id}`, { method: 'PUT', body: JSON.stringify(data) });
  },
  delete: async (type: LookupType, id: string | number): Promise<ApiResponse> => {
    if (type === 'state') return stateApi.delete(id);
    if (type === 'district') return districtApi.delete(id);
    if (type === 'sub_district') return subDistrictApi.delete(id);
    return request(`/lookups/${type}/${id}`, { method: 'DELETE' });
  },
  getPending: async (type: LookupType): Promise<ApiResponse> => {
    if (type === 'state') return stateApi.getPending();
    if (type === 'district') return districtApi.getPending();
    if (type === 'sub_district') return subDistrictApi.getPending();
    return request(`/lookups/${type}/pending`);
  },
  review: async (type: LookupType, id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => {
    if (type === 'state') return stateApi.review(id, data);
    if (type === 'district') return districtApi.review(id, data);
    if (type === 'sub_district') return subDistrictApi.review(id, data);
    return request(`/lookups/${type}/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) });
  },
};

export const processStageApi = {
  getAll: async (): Promise<ApiResponse> => {
    return request('/process-stages');
  },

  save: async (data: { stage_name: string; total_minutes: number }): Promise<ApiResponse> => {
    return request('/process-stages', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  update: async (id: number, data: { stage_name: string; total_minutes: number }): Promise<ApiResponse> => {
    return request(`/process-stages/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  delete: async (id: number): Promise<ApiResponse> => {
    return request(`/process-stages/${id}`, { method: 'DELETE' });
  },
};

export const brokerApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';
    return request(`/brokers${queryString}`);
  },

  getById: async (id: string): Promise<ApiResponse> => {
    return request(`/brokers/${id}`);
  },

  getByName: async (name: string): Promise<ApiResponse> => {
    return request(`/brokers/name/${encodeURIComponent(name)}`);
  },

  create: async (data: any): Promise<ApiResponse> => {
    return request('/brokers', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  update: async (id: string | number, data: any): Promise<ApiResponse> => {
    return request(`/brokers/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  delete: async (id: string | number): Promise<ApiResponse> => {
    return request(`/brokers/${id}`, { method: 'DELETE' });
  },
  getPending: async (): Promise<ApiResponse> => request('/brokers/pending'),
  review: async (id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => request(`/brokers/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) }),
  bulkImport: async (rows: any[]): Promise<ApiResponse> => {
    return request('/brokers/bulk-import', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    });
  },
};

export const skuDetailsApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';
    return request(`/sku-details${queryString}`);
  },

  getById: async (id: number): Promise<ApiResponse> => {
    return request(`/sku-details/${id}`);
  },

  create: async (data: any): Promise<ApiResponse> => {
    return request('/sku-details', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  update: async (id: number, data: any): Promise<ApiResponse> => {
    return request(`/sku-details/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  delete: async (id: number): Promise<ApiResponse> => {
    return request(`/sku-details/${id}`, { method: 'DELETE' });
  },
  getPending: async (): Promise<ApiResponse> => request('/sku-details/pending'),
  review: async (id: number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => request(`/sku-details/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) }),
  bulkImport: async (rows: any[]): Promise<ApiResponse> => {
    return request('/sku-details/bulk-import', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    });
  },
};

export const skuSellingPriceApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';
    return request(`/skus/sku-selling-price${queryString}`);
  },

  update: async (id: number, data: any): Promise<ApiResponse> => {
    return request(`/skus/sku-selling-price/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  create: async (data: any): Promise<ApiResponse> => {
    return request('/skus/sku-selling-price', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  delete: async (id: number): Promise<ApiResponse> => {
    return request(`/skus/sku-selling-price/${id}`, {
      method: 'DELETE',
    });
  },

  bulkImport: async (rows: any[]): Promise<ApiResponse> => {
    return request('/skus/sku-selling-price/bulk-import', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    });
  },

  getPending: async (): Promise<ApiResponse> => {
    return request('/skus/sku-selling-price/pending');
  },

  review: async (id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => {
    return request(`/skus/sku-selling-price/${id}/approval`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },
};

export const commonApi = {
  getNextId: async (type: 'customer' | 'depot' | 'broker' | 'sku' | 'salesperson' | 'vehicle' | 'driver' | 'transport' | 'state' | 'district' | 'sub_district' | 'ledger_group' | 'stock_group' | 'unit' | 'ledger' | 'raw_material' | 'semi_finished_good' | 'insurance_detail' | 'conversion_formula' | 'price_level' | 'petrol_pump' | 'cd_rule' | 'tds_rule' | 'bhada_rate' | 'department'): Promise<ApiResponse<{ nextId: string; type: string; prefix: string }>> => {
    return request(`/common/next-id?type=${type}`);
  },
};

export const vehicleMasterApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';
    return request(`/vehicle-master${queryString}`);
  },

  getById: async (id: string | number): Promise<ApiResponse> => {
    return request(`/vehicle-master/${id}`);
  },

  create: async (data: any): Promise<ApiResponse> => {
    return request('/vehicle-master', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  update: async (id: string | number, data: any): Promise<ApiResponse> => {
    return request(`/vehicle-master/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  delete: async (id: string | number): Promise<ApiResponse> => {
    return request(`/vehicle-master/${id}`, { method: 'DELETE' });
  },
  bulkImport: async (rows: any[]): Promise<ApiResponse> => {
    return request('/vehicle-master/bulk-import', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    });
  },
  getPending: async (): Promise<ApiResponse> => request('/vehicle-master/pending'),
  review: async (id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => request(`/vehicle-master/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) }),
};

export const driverMasterApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';
    return request(`/driver-master${queryString}`);
  },

  getById: async (id: string | number): Promise<ApiResponse> => {
    return request(`/driver-master/${id}`);
  },

  create: async (data: any): Promise<ApiResponse> => {
    return request('/driver-master', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  update: async (id: string | number, data: any): Promise<ApiResponse> => {
    return request(`/driver-master/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  delete: async (id: string | number): Promise<ApiResponse> => {
    return request(`/driver-master/${id}`, { method: 'DELETE' });
  },
  getPending: async (): Promise<ApiResponse> => request('/driver-master/pending'),
  review: async (id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => request(`/driver-master/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) }),
  bulkImport: async (rows: any[]): Promise<ApiResponse> => {
    return request('/driver-master/bulk-import', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    });
  },
};

export const transportMasterApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';
    return request(`/transport-master${queryString}`);
  },

  getById: async (id: string | number): Promise<ApiResponse> => {
    return request(`/transport-master/${id}`);
  },

  create: async (data: any): Promise<ApiResponse> => {
    return request('/transport-master', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  update: async (id: string | number, data: any): Promise<ApiResponse> => {
    return request(`/transport-master/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  delete: async (id: string | number): Promise<ApiResponse> => {
    return request(`/transport-master/${id}`, { method: 'DELETE' });
  },
  getPending: async (): Promise<ApiResponse> => request('/transport-master/pending'),
  review: async (id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => request(`/transport-master/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) }),
  bulkImport: async (rows: any[]): Promise<ApiResponse> => request('/transport-master/bulk-import', { method: 'POST', body: JSON.stringify({ rows }) }),
};

export const varCalcApi = {
  getLatest: async (): Promise<ApiResponse> => {
    return request('/common/var-calc/latest');
  },

  save: async (data: any): Promise<ApiResponse> => {
    return request('/common/var-calc', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';
    return request(`/common/var-calc/history${queryString}`);
  },
};

export const salespersonApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';
    return request(`/salespersons${queryString}`);
  },

  getById: async (id: string): Promise<ApiResponse> => {
    return request(`/salespersons/${id}`);
  },

  create: async (data: any): Promise<ApiResponse> => {
    return request('/salespersons', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  update: async (id: string | number, data: any): Promise<ApiResponse> => {
    return request(`/salespersons/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  delete: async (id: string | number): Promise<ApiResponse> => {
    return request(`/salespersons/${id}`, { method: 'DELETE' });
  },
  getPending: async (): Promise<ApiResponse> => request('/salespersons/pending'),
  review: async (id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => request(`/salespersons/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) }),
  bulkImport: async (rows: any[]): Promise<ApiResponse> => {
    return request('/salespersons/bulk-import', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    });
  },
};

export const ledgerGroupApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params ? '?' + new URLSearchParams(params as any).toString() : '';
    return request(`/ledger-groups${queryString}`);
  },
  getById: async (id: string): Promise<ApiResponse> => request(`/ledger-groups/${id}`),
  create: async (data: any): Promise<ApiResponse> => request('/ledger-groups', { method: 'POST', body: JSON.stringify(data) }),
  update: async (id: string | number, data: any): Promise<ApiResponse> => request(`/ledger-groups/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: async (id: string | number): Promise<ApiResponse> => request(`/ledger-groups/${id}`, { method: 'DELETE' }),
  getPending: async (): Promise<ApiResponse> => request('/ledger-groups/pending'),
  review: async (id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => request(`/ledger-groups/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) }),
  bulkImport: async (rows: any[]): Promise<ApiResponse> => request('/ledger-groups/bulk-import', { method: 'POST', body: JSON.stringify({ rows }) }),
};

export const stockGroupApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params ? '?' + new URLSearchParams(params as any).toString() : '';
    return request(`/stock-groups${queryString}`);
  },
  getById: async (id: string): Promise<ApiResponse> => request(`/stock-groups/${id}`),
  create: async (data: any): Promise<ApiResponse> => request('/stock-groups', { method: 'POST', body: JSON.stringify(data) }),
  update: async (id: string | number, data: any): Promise<ApiResponse> => request(`/stock-groups/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: async (id: string | number): Promise<ApiResponse> => request(`/stock-groups/${id}`, { method: 'DELETE' }),
  getPending: async (): Promise<ApiResponse> => request('/stock-groups/pending'),
  review: async (id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => request(`/stock-groups/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) }),
  bulkImport: async (rows: any[]): Promise<ApiResponse> => request('/stock-groups/bulk-import', { method: 'POST', body: JSON.stringify({ rows }) }),
};

export const unitApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params ? '?' + new URLSearchParams(params as any).toString() : '';
    return request(`/units${queryString}`);
  },
  getById: async (id: string): Promise<ApiResponse> => request(`/units/${id}`),
  create: async (data: any): Promise<ApiResponse> => request('/units', { method: 'POST', body: JSON.stringify(data) }),
  update: async (id: string | number, data: any): Promise<ApiResponse> => request(`/units/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: async (id: string | number): Promise<ApiResponse> => request(`/units/${id}`, { method: 'DELETE' }),
  getPending: async (): Promise<ApiResponse> => request('/units/pending'),
  review: async (id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => request(`/units/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) }),
  bulkImport: async (rows: any[]): Promise<ApiResponse> => request('/units/bulk-import', { method: 'POST', body: JSON.stringify({ rows }) }),
};

export const ledgerApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params ? '?' + new URLSearchParams(params as any).toString() : '';
    return request(`/ledgers${queryString}`);
  },
  getById: async (id: string): Promise<ApiResponse> => request(`/ledgers/${id}`),
  create: async (data: any): Promise<ApiResponse> => request('/ledgers', { method: 'POST', body: JSON.stringify(data) }),
  update: async (id: string | number, data: any): Promise<ApiResponse> => request(`/ledgers/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: async (id: string | number): Promise<ApiResponse> => request(`/ledgers/${id}`, { method: 'DELETE' }),
  getPending: async (): Promise<ApiResponse> => request('/ledgers/pending'),
  /** Where a ledger is used (blocks deletion): [{ label, n }] */
  getUsage: async (id: string | number): Promise<ApiResponse> => request(`/ledgers/${id}/usage`),
  bulkImport: async (rows: any[]): Promise<ApiResponse> => request('/ledgers/bulk-import', { method: 'POST', body: JSON.stringify({ rows }) }),
  review: async (id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => request(`/ledgers/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) }),
};

export const rawMaterialApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params ? '?' + new URLSearchParams(params as any).toString() : '';
    return request(`/raw-materials${queryString}`);
  },
  getById: async (id: string): Promise<ApiResponse> => request(`/raw-materials/${id}`),
  create: async (data: any): Promise<ApiResponse> => request('/raw-materials', { method: 'POST', body: JSON.stringify(data) }),
  update: async (id: string | number, data: any): Promise<ApiResponse> => request(`/raw-materials/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: async (id: string | number): Promise<ApiResponse> => request(`/raw-materials/${id}`, { method: 'DELETE' }),
  getPending: async (): Promise<ApiResponse> => request('/raw-materials/pending'),
  review: async (id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => request(`/raw-materials/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) }),
  bulkImport: async (rows: any[]): Promise<ApiResponse> => request('/raw-materials/bulk-import', { method: 'POST', body: JSON.stringify({ rows }) }),
  addSectionHistory: async (id: string | number, section: string, data: any, wefDate?: string): Promise<ApiResponse> => request(`/raw-materials/${id}/section-history`, { method: 'POST', body: JSON.stringify({ section, data, wefDate }) }),
};

export const semiFinishedGoodApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params ? '?' + new URLSearchParams(params as any).toString() : '';
    return request(`/semi-finished-goods${queryString}`);
  },
  getById: async (id: string): Promise<ApiResponse> => request(`/semi-finished-goods/${id}`),
  create: async (data: any): Promise<ApiResponse> => request('/semi-finished-goods', { method: 'POST', body: JSON.stringify(data) }),
  update: async (id: string | number, data: any): Promise<ApiResponse> => request(`/semi-finished-goods/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: async (id: string | number): Promise<ApiResponse> => request(`/semi-finished-goods/${id}`, { method: 'DELETE' }),
  getPending: async (): Promise<ApiResponse> => request('/semi-finished-goods/pending'),
  review: async (id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => request(`/semi-finished-goods/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) }),
  bulkImport: async (rows: any[]): Promise<ApiResponse> => request('/semi-finished-goods/bulk-import', { method: 'POST', body: JSON.stringify({ rows }) }),
};

export const insuranceDetailApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params ? '?' + new URLSearchParams(params as any).toString() : '';
    return request(`/insurance-details${queryString}`);
  },
  getById: async (id: string): Promise<ApiResponse> => request(`/insurance-details/${id}`),
  create: async (data: any): Promise<ApiResponse> => request('/insurance-details', { method: 'POST', body: JSON.stringify(data) }),
  update: async (id: string | number, data: any): Promise<ApiResponse> => request(`/insurance-details/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: async (id: string | number): Promise<ApiResponse> => request(`/insurance-details/${id}`, { method: 'DELETE' }),
  getPending: async (): Promise<ApiResponse> => request('/insurance-details/pending'),
  review: async (id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => request(`/insurance-details/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) }),
  bulkImport: async (rows: any[]): Promise<ApiResponse> => request('/insurance-details/bulk-import', { method: 'POST', body: JSON.stringify({ rows }) }),
};

export const conversionFormulaApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params ? '?' + new URLSearchParams(params as any).toString() : '';
    return request(`/conversion-formulas${queryString}`);
  },
  getById: async (id: string): Promise<ApiResponse> => request(`/conversion-formulas/${id}`),
  getHistory: async (id: string | number): Promise<ApiResponse> => request(`/conversion-formulas/${id}/history`),
  create: async (data: any): Promise<ApiResponse> => request('/conversion-formulas', { method: 'POST', body: JSON.stringify(data) }),
  update: async (id: string | number, data: any): Promise<ApiResponse> => request(`/conversion-formulas/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: async (id: string | number): Promise<ApiResponse> => request(`/conversion-formulas/${id}`, { method: 'DELETE' }),
  getPending: async (): Promise<ApiResponse> => request('/conversion-formulas/pending'),
  review: async (id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => request(`/conversion-formulas/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) }),
  bulkImport: async (rows: any[]): Promise<ApiResponse> => request('/conversion-formulas/bulk-import', { method: 'POST', body: JSON.stringify({ rows }) }),
};

export const priceLevelApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params ? '?' + new URLSearchParams(params as any).toString() : '';
    return request(`/price-levels${queryString}`);
  },
  getById: async (id: string): Promise<ApiResponse> => request(`/price-levels/${id}`),
  create: async (data: any): Promise<ApiResponse> => request('/price-levels', { method: 'POST', body: JSON.stringify(data) }),
  update: async (id: string | number, data: any): Promise<ApiResponse> => request(`/price-levels/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: async (id: string | number): Promise<ApiResponse> => request(`/price-levels/${id}`, { method: 'DELETE' }),
  getPending: async (): Promise<ApiResponse> => request('/price-levels/pending'),
  review: async (id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => request(`/price-levels/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) }),
  bulkImport: async (rows: any[]): Promise<ApiResponse> => request('/price-levels/bulk-import', { method: 'POST', body: JSON.stringify({ rows }) }),
};

export const petrolPumpApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params ? '?' + new URLSearchParams(params as any).toString() : '';
    return request(`/petrol-pumps${queryString}`);
  },
  getById: async (id: string): Promise<ApiResponse> => request(`/petrol-pumps/${id}`),
  create: async (data: any): Promise<ApiResponse> => request('/petrol-pumps', { method: 'POST', body: JSON.stringify(data) }),
  update: async (id: string | number, data: any): Promise<ApiResponse> => request(`/petrol-pumps/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: async (id: string | number): Promise<ApiResponse> => request(`/petrol-pumps/${id}`, { method: 'DELETE' }),
  getPending: async (): Promise<ApiResponse> => request('/petrol-pumps/pending'),
  review: async (id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => request(`/petrol-pumps/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) }),
  bulkImport: async (rows: any[]): Promise<ApiResponse> => request('/petrol-pumps/bulk-import', { method: 'POST', body: JSON.stringify({ rows }) }),
};

export const cdRuleApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params ? '?' + new URLSearchParams(params as any).toString() : '';
    return request(`/cd-rules${queryString}`);
  },
  getById: async (id: string): Promise<ApiResponse> => request(`/cd-rules/${id}`),
  create: async (data: any): Promise<ApiResponse> => request('/cd-rules', { method: 'POST', body: JSON.stringify(data) }),
  update: async (id: string | number, data: any): Promise<ApiResponse> => request(`/cd-rules/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: async (id: string | number): Promise<ApiResponse> => request(`/cd-rules/${id}`, { method: 'DELETE' }),
  getPending: async (): Promise<ApiResponse> => request('/cd-rules/pending'),
  review: async (id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => request(`/cd-rules/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) }),
  bulkImport: async (rows: any[]): Promise<ApiResponse> => request('/cd-rules/bulk-import', { method: 'POST', body: JSON.stringify({ rows }) }),
};


export const oilTagApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params ? '?' + new URLSearchParams(params as any).toString() : '';
    return request(`/oil-tags${queryString}`);
  },
  getById: async (id: number | string): Promise<ApiResponse> => request(`/oil-tags/${id}`),
  getPending: async (): Promise<ApiResponse> => request(`/oil-tags/pending`),
  create: async (data: any): Promise<ApiResponse> => request('/oil-tags', { method: 'POST', body: JSON.stringify(data) }),
  update: async (id: number | string, data: any): Promise<ApiResponse> => request(`/oil-tags/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: async (id: number | string): Promise<ApiResponse> => request(`/oil-tags/${id}`, { method: 'DELETE' }),
  review: async (id: number | string, data: any): Promise<ApiResponse> => request(`/oil-tags/${id}/action`, { method: 'POST', body: JSON.stringify(data) }),
  bulkImport: async (rows: any[]): Promise<ApiResponse> => request('/oil-tags/bulk-import', { method: 'POST', body: JSON.stringify({ rows }) }),
};

export const departmentApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params ? '?' + new URLSearchParams(params as any).toString() : '';
    return request(`/departments${queryString}`);
  },
  getById: async (id: number | string): Promise<ApiResponse> => request(`/departments/${id}`),
  getPending: async (): Promise<ApiResponse> => request(`/departments/pending`),
  create: async (data: any): Promise<ApiResponse> => request('/departments', { method: 'POST', body: JSON.stringify(data) }),
  update: async (id: number | string, data: any): Promise<ApiResponse> => request(`/departments/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: async (id: number | string): Promise<ApiResponse> => request(`/departments/${id}`, { method: 'DELETE' }),
  review: async (id: number | string, data: any): Promise<ApiResponse> => request(`/departments/${id}/action`, { method: 'POST', body: JSON.stringify(data) }),
};


export const tdsRuleApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params ? '?' + new URLSearchParams(params as any).toString() : '';
    return request(`/tds-rules${queryString}`);
  },
  getById: async (id: string): Promise<ApiResponse> => request(`/tds-rules/${id}`),
  create: async (data: any): Promise<ApiResponse> => request('/tds-rules', { method: 'POST', body: JSON.stringify(data) }),
  update: async (id: string | number, data: any): Promise<ApiResponse> => request(`/tds-rules/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: async (id: string | number): Promise<ApiResponse> => request(`/tds-rules/${id}`, { method: 'DELETE' }),
  getPending: async (): Promise<ApiResponse> => request('/tds-rules/pending'),
  review: async (id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => request(`/tds-rules/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) }),
  bulkImport: async (rows: any[]): Promise<ApiResponse> => request('/tds-rules/bulk-import', { method: 'POST', body: JSON.stringify({ rows }) }),
};


export const bhadaRateApi = {
  getAll: async (params?: any): Promise<ApiResponse> => {
    const queryString = params ? '?' + new URLSearchParams(params as any).toString() : '';
    return request(`/bhada-rates${queryString}`);
  },
  getById: async (id: string): Promise<ApiResponse> => request(`/bhada-rates/${id}`),
  create: async (data: any): Promise<ApiResponse> => request('/bhada-rates', { method: 'POST', body: JSON.stringify(data) }),
  update: async (id: string | number, data: any): Promise<ApiResponse> => request(`/bhada-rates/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: async (id: string | number): Promise<ApiResponse> => request(`/bhada-rates/${id}`, { method: 'DELETE' }),
  getPending: async (): Promise<ApiResponse> => request('/bhada-rates/pending'),
  review: async (id: string | number, data: { action: string; reason?: string; [key: string]: any }): Promise<ApiResponse> => request(`/bhada-rates/${id}/approval`, { method: 'PATCH', body: JSON.stringify(data) }),
  bulkImport: async (rows: any[]): Promise<ApiResponse> => {
    return request('/bhada-rates/bulk-import', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    });
  },
};

export const dashboardApi = {
  getStats: async (): Promise<ApiResponse> => {
    return request(API_ENDPOINTS.dashboard.stats);
  },
  getOverview: async (): Promise<ApiResponse> => {
    return request(API_ENDPOINTS.dashboard.overview);
  },
};

export const ownerDashboardApi = {
  getFull: async (params?: Record<string, any>): Promise<ApiResponse> => {
    const queryString = params && Object.keys(params).length > 0
      ? '?' + new URLSearchParams(
          Object.fromEntries(
            Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "")
          ) as Record<string, string>
        ).toString()
      : '';
    return request(`${API_ENDPOINTS.ownerDashboard.full}${queryString}`);
  },
  getUserDetail: async (userId: number, params?: Record<string, any>): Promise<ApiResponse> => {
    const queryString = params && Object.keys(params).length > 0
      ? '?' + new URLSearchParams(
          Object.fromEntries(
            Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "")
          ) as Record<string, string>
        ).toString()
      : '';
    return request(`${API_ENDPOINTS.ownerDashboard.userDetail}/${userId}${queryString}`);
  },
  getCustomerOrders: async (customerId: string, params?: Record<string, any>): Promise<ApiResponse> => {
    const qs = new URLSearchParams({ customerId: customerId ?? '', ...Object.fromEntries(Object.entries(params || {}).filter(([,v]) => v)) }).toString();
    return request(`${API_ENDPOINTS.ownerDashboard.customerOrders}?${qs}`);
  },
  getOrderJourney: async (orderNo: string): Promise<ApiResponse> => {
    return request(`${API_ENDPOINTS.ownerDashboard.orderJourney}?orderNo=${encodeURIComponent(orderNo)}`);
  },
  getStageOrders: async (stage: string, params?: Record<string, any>): Promise<ApiResponse> => {
    const qs = new URLSearchParams({ stage, ...Object.fromEntries(Object.entries(params || {}).filter(([,v]) => v)) }).toString();
    return request(`${API_ENDPOINTS.ownerDashboard.stageOrders}?${qs}`);
  },
  getOilTypeOrders: async (oilType: string, params?: Record<string, any>): Promise<ApiResponse> => {
    const qs = new URLSearchParams({ oilType, ...Object.fromEntries(Object.entries(params || {}).filter(([,v]) => v)) }).toString();
    return request(`${API_ENDPOINTS.ownerDashboard.oilTypeOrders}?${qs}`);
  },
};

export const reportsApi = {
  getReport: async (params?: any): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';
    return request(`${API_ENDPOINTS.reports.get}${queryString}`);
  },
  getDispatchReport: async (params?: any): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';
    return request(`${API_ENDPOINTS.reports.dispatchReport}${queryString}`);
  },
  getPendingSauda: async (params?: any): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';
    return request(`${API_ENDPOINTS.reports.pendingSauda}${queryString}`);
  },
  getPendingSaudaCustomer: async (params?: any): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';
    return request(`${API_ENDPOINTS.reports.pendingSaudaCustomer}${queryString}`);
  },
  getPendingSaudaDetailed: async (params?: any): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';
    return request(`${API_ENDPOINTS.reports.pendingSaudaDetailed}${queryString}`);
  },
  getPendingSaudaSku: async (params?: any): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';
    return request(`${API_ENDPOINTS.reports.pendingSaudaSku}${queryString}`);
  },
  getOilDispatchVoucher: async (params?: any): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';
    return request(`${API_ENDPOINTS.reports.oilDispatchVoucher}${queryString}`);
  },
  getDailyDispatch: async (params?: any): Promise<ApiResponse> => {
    const queryString = params
      ? '?' + new URLSearchParams(params as any).toString()
      : '';
    return request(`${API_ENDPOINTS.reports.dailyDispatch}${queryString}`);
  },
  getTransitLoss: async (params?: any): Promise<ApiResponse> => {
    const queryString = params && Object.keys(params).length
      ? '?' + new URLSearchParams(params as any).toString()
      : '';
    return request(`${API_ENDPOINTS.reports.transitLoss}${queryString}`);
  },
};

export const commitmentPunchApi = {
  create: async (data: any): Promise<ApiResponse> =>
    request('/commitment-punch', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Uses buildQuery so undefined values are never serialised to the string "undefined"
  getAll: async (params?: { page?: number; limit?: number; party_name?: string; search?: string }): Promise<ApiResponse> =>
    request(`/commitment-punch${buildQuery(params)}`),

  getPending: async (params?: { page?: number; limit?: number; search?: string; commitment_date?: string; po_date?: string; do_date?: string }): Promise<ApiResponse> =>
    request(`/commitment-punch/pending${buildQuery(params)}`),

  /** Fetch a single commitment with joined names — used as pre-fill source for the Process dialog. */
  getById: async (id: number): Promise<ApiResponse> =>
    request(`/commitment-punch/${id}`),

  /** Update planned values on a commitment (Payment Terms, Transport, Depot, etc.). */
  updateCommitment: async (id: number, data: any): Promise<ApiResponse> =>
    request(`/commitment-punch/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  processCommitment: async (id: number, data: any): Promise<ApiResponse> =>
    request(`/commitment-punch/${id}/process`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  getDetails: async (id: number): Promise<ApiResponse> =>
    request(`/commitment-punch/${id}/details`),
};

export const inventoryApi = {
  getData: async (): Promise<ApiResponse> => {
    return request('/inventory/data');
  },

  upsertOpeningQty: async (data: { depo_name: string; product_name: string; sku_id?: number | string; opening_qty: number; is_staged?: boolean }): Promise<ApiResponse> => {
    return request('/inventory/opening-qty', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  getDetail: async (depot_name: string, product_name: string, type: string, sku_id?: number | string | null): Promise<ApiResponse> => {
    const params = new URLSearchParams({ depot_name, product_name, type });
    if (sku_id !== undefined && sku_id !== null && sku_id !== '') params.set('sku_id', String(sku_id));
    return request(`/inventory/detail?${params}`);
  },
};

export const preApprovalSettingsApi = {
  get: async (): Promise<ApiResponse> => request('/pre-approval-settings'),
  update: async (defaultToleranceRate: number | null): Promise<ApiResponse> =>
    request('/pre-approval-settings', { method: 'PUT', body: JSON.stringify({ default_tolerance_rate: defaultToleranceRate }) }),
};

export const depotPriceApi = {
  getGrid: async (date: string): Promise<ApiResponse> => request(`/depot-prices?date=${date}`),
  lookup: async (depotId: number | string, date: string): Promise<ApiResponse> => request(`/depot-prices/lookup?depot_id=${depotId}&date=${date}`),
  saveGrid: async (data: { date: string; rows: { sku_id: number; depot_id: number; for_price: string | number | null; ex_price: string | number | null }[] }): Promise<ApiResponse> =>
    request('/depot-prices', { method: 'PUT', body: JSON.stringify(data) }),
};

export const productionApi = {
  getByDate: async (date: string): Promise<ApiResponse> => {
    return request(`/production?date=${date}`);
  },
  getByRange: async (from: string, to: string): Promise<ApiResponse> => {
    return request(`/production?from=${from}&to=${to}`);
  },
  bulkUpsert: async (data: { date: string; items: { sku_id?: number | string; sku_name: string; qty: number }[] }): Promise<ApiResponse> => {
    return request('/production/bulk', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
};

/** Pending master edits: while an edit waits for approval the record is locked; withdrawing it unlocks the record. */
export const masterPendingApi = {
  withdraw: async (master: string, id: number | string): Promise<ApiResponse> => {
    return request(`/master-pending/${master}/${id}/withdraw`, { method: 'POST' });
  },
};

export const masterHistoryApi = {
  getHistory: async (masterType: string, recordId: number | string): Promise<ApiResponse> => {
    return request(`/master-history/${masterType}/${recordId}`);
  },
  logHistory: async (data: { masterType: string; recordId: number | string; fieldName: string; oldValue?: string; newValue?: string; applicableFrom?: string; section?: string }): Promise<ApiResponse> => {
    return request(`/master-history/log`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  saveVersion: async (data: {
    masterType: string;
    recordId: number | string;
    section?: string;
    applicableFrom?: string;
    entries: Array<{ fieldName: string; oldValue?: string; newValue?: string }>;
    deleteOldIds?: Array<number | string>;
    masterUpdatePayload?: Record<string, any>;
    depotStocks?: Array<{ depotName: string; openingQty: number }>;
    skuName?: string;
    syncToMaster?: boolean;
    summary?: string;
  }): Promise<ApiResponse> => {
    return request(`/master-history/version`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  deleteVersion: async (data: {
    masterType: string;
    recordId: number | string;
    ids: Array<number | string>;
    section?: string;
    applicableFrom?: string;
  }): Promise<ApiResponse> => {
    return request(`/master-history/version/delete`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  getLockStatus: async (masterType: string, recordId: number | string, section?: string): Promise<ApiResponse> => {
    const query = section ? `?section=${encodeURIComponent(section)}` : '';
    return request(`/master-history/lock-status/${masterType}/${recordId}${query}`);
  },
  deleteHistory: async (id: number | string): Promise<ApiResponse> => {
    return request(`/master-history/${id}`, { method: 'DELETE' });
  },
  // Admin only: history changes waiting for approval, and approve / reject / withdraw one group
  getPendingRequests: async (): Promise<ApiResponse> => request('/master-history/requests/pending'),
  reviewRequest: async (groupKey: string, action: 'approve' | 'reject', reason?: string): Promise<ApiResponse> =>
    request('/master-history/requests/review', { method: 'PATCH', body: JSON.stringify({ groupKey, action, reason }) }),
  withdrawRequest: async (groupKey: string): Promise<ApiResponse> =>
    request('/master-history/requests/withdraw', { method: 'POST', body: JSON.stringify({ groupKey }) }),
  deleteSectionHistory: async (section: string, id: number | string): Promise<ApiResponse> => {
    return request(`/master-history/section/${section}/${id}`, { method: 'DELETE' });
  },
  seedDrafts: async (data: {
    masterType: string;
    recordId: number | string;
    versions: Array<{
      section: string;
      applicableFrom: string;
      entries: Array<{ fieldName: string; oldValue?: string; newValue?: string }>;
      structuredData?: Record<string, any>;
      masterUpdatePayload?: Record<string, any>;
      depotStocks?: Array<{ depotName: string; openingQty: number }>;
      skuName?: string;
    }>;
  }): Promise<ApiResponse> => {
    return request('/master-history/seed-drafts', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
};

export default {
  dashboard: dashboardApi,
  reports: reportsApi,
  order: orderApi,
  preApproval: preApprovalApi,
  approval: approvalApi,
  dispatchPlanning: dispatchPlanningApi,
  actualDispatch: actualDispatchApi,
  planVehicle: planVehicleApi,
  securityGuardApproval: securityGuardApprovalApi,
  makeInvoice: makeInvoiceApi,
  checkInvoice: checkInvoiceApi,
  finalInvoice: finalInvoiceApi,
  gateOut: gateOutApi,
  unloading: unloadingApi,
  returns: returnApi,
  transportBills: transportBillApi,
  dieselBills: dieselBillApi,
  skuDetails: skuDetailsApi,
  skuSellingPrice: skuSellingPriceApi,
  common: commonApi,
  varCalc: varCalcApi,
  salesperson: salespersonApi,
  ledgerGroup: ledgerGroupApi,
  stockGroup: stockGroupApi,
  unit: unitApi,
  commitmentPunch: commitmentPunchApi,
  vehicleMaster: vehicleMasterApi,
  driverMaster: driverMasterApi,
  masterHistory: masterHistoryApi,
};
