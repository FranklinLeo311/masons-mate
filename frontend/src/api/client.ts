/**
 * HTTP client for the Mason's Mate API.
 * Holds the JWT tokens in localStorage, attaches them to every request, refreshes them
 * transparently on 401 and exposes helpers for error messages, file URLs and multipart uploads.
 */
import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { appConfig } from '../config/app'
import { readStored } from '../utils/storage'

const ACCESS_KEY = 'mm.access'
const REFRESH_KEY = 'mm.refresh'

/** Access / refresh token storage (localStorage-backed). */
export const tokens = {
  get access() { return readStored(ACCESS_KEY) },
  get refresh() { return readStored(REFRESH_KEY) },
  set(access: string, refresh: string) { localStorage.setItem(ACCESS_KEY, access); localStorage.setItem(REFRESH_KEY, refresh) },
  clear() { localStorage.removeItem(ACCESS_KEY); localStorage.removeItem(REFRESH_KEY) },
}

/** Shared axios instance used by every API call; arrays go as repeated keys (status=a&status=b). */
export const api = axios.create({ baseURL: appConfig.apiBase, timeout: 300_000, paramsSerializer: { indexes: null } })

// Adds the bearer token to each outgoing request.
api.interceptors.request.use((config) => {
  const accessToken = tokens.access
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`
  return config
})

/* Transparent JWT refresh: one refresh in flight, queued requests retry with the new token. */
let refreshing: Promise<string> | null = null
let onSessionExpired: () => void = () => {}
/** Registers the callback run when the session cannot be refreshed (signs the user out). */
export const setSessionExpiredHandler = (handler: () => void) => { onSessionExpired = handler }

// On 401: refresh the tokens once and replay the original request; expire the session if that fails.
api.interceptors.response.use(undefined, async (error: AxiosError) => {
  const original = error.config as (InternalAxiosRequestConfig & { _retry?: boolean }) | undefined
  if (error.response?.status !== 401 || !original || original._retry || original.url?.includes('/auth/')) {
    return Promise.reject(error)
  }
  if (!tokens.refresh) { onSessionExpired(); return Promise.reject(error) }
  original._retry = true
  try {
    refreshing ??= axios.post(`${appConfig.apiBase}/auth/refresh`, { refresh_token: tokens.refresh })
      .then((response) => { tokens.set(response.data.access_token, response.data.refresh_token); return response.data.access_token as string })
      .finally(() => { refreshing = null })
    const freshToken = await refreshing
    original.headers.Authorization = `Bearer ${freshToken}`
    return api(original)
  } catch (refreshError) {
    tokens.clear()
    onSessionExpired()
    return Promise.reject(refreshError)
  }
})

/** Turns any thrown error (API validation errors included) into a readable message. */
export function errorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { detail?: unknown } | undefined
    if (typeof data?.detail === 'string') return data.detail
    if (Array.isArray(data?.detail)) return data.detail.map((item: { msg?: string }) => item.msg).join('; ')
    return error.message
  }
  return error instanceof Error ? error.message : String(error)
}

/** URL of a protected file for <iframe>/<a> (token in the query since those cannot send headers). */
export const fileUrl = (path: string) =>
  `${appConfig.apiBase}${path}${path.includes('?') ? '&' : '?'}token=${encodeURIComponent(tokens.access ?? '')}`

/** Builds multipart form data from plain fields and files (undefined / null fields are left out). */
export function toFormData(fields: Record<string, string | number | boolean | Blob | Blob[] | null | undefined>): FormData {
  const formData = new FormData()
  Object.entries(fields).forEach(([key, value]) => {
    if (value == null) return
    if (Array.isArray(value)) value.forEach((file) => formData.append(key, file, (file as File).name))
    else if (value instanceof Blob) formData.append(key, value, (value as File).name)
    else formData.append(key, String(value))
  })
  return formData
}

/** GET returning the response body. */
export const getData = <T,>(url: string, params?: object) => api.get<T>(url, { params }).then((response) => response.data)
/** POST returning the response body. */
export const postData = <T,>(url: string, body?: unknown) => api.post<T>(url, body).then((response) => response.data)
/** PUT returning the response body. */
export const putData = <T,>(url: string, body?: unknown) => api.put<T>(url, body).then((response) => response.data)
/** PATCH returning the response body. */
export const patchData = <T,>(url: string, body?: unknown) => api.patch<T>(url, body).then((response) => response.data)
