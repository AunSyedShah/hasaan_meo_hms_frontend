import axios from 'axios'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

export const useSession = create(persist(
  (set) => ({
    token: null,
    user: null,
    permissions: null,
    isCustomer: null,
    mustChangePassword: null,
    accessError: '',
    signIn: ({ token, user, mustChangePassword = false }) => set({ token, user, permissions: null, isCustomer: null, mustChangePassword, accessError: '' }),
    signOut: () => set({ token: null, user: null, permissions: null, isCustomer: null, mustChangePassword: null, accessError: '' }),
    setAccess: ({ permissions = null, isCustomer = null, mustChangePassword = null, accessError = '' }) =>
      set({ permissions, isCustomer, mustChangePassword, accessError }),
  }),
  { name: 'luxurystay-session', storage: createJSONStorage(() => sessionStorage),
    partialize: ({ token, user }) => ({ token, user }) },
))

const baseURL = import.meta.env.VITE_API_URL || '/api'
const api = axios.create({
  baseURL,
  timeout: 15000,
})

export async function authenticatedFetch(path, options = {}) {
  const { token } = useSession.getState()
  const headers = new Headers(options.headers)
  if (token) headers.set('Authorization', 'Bearer ' + token)
  const response = await fetch(baseURL.replace(/\/$/, '') + path, { ...options, headers, cache: 'no-store' })
  if (response.ok) return response
  const body = await response.json().catch(() => null)
  if (token && useSession.getState().token === token) {
    if (response.status === 401) useSession.getState().signOut()
    if (body?.code === 'PASSWORD_CHANGE_REQUIRED') useSession.getState().setAccess({ permissions: [], mustChangePassword: true })
  }
  throw new Error(typeof body?.message === 'string' ? body.message : 'Could not reach the hotel service.', { cause: response })
}

api.interceptors.request.use((config) => {
  const { token } = useSession.getState()
  if (token && !config.url.startsWith('/auth/login') && !config.url.startsWith('/auth/register')) {
    config.headers.set('Authorization', 'Bearer ' + token)
  }
  return config
})

api.interceptors.response.use((response) => response.data.message, (error) => {
  const token = useSession.getState().token
  const currentSession = token && error.config?.headers?.get('Authorization') === 'Bearer ' + token
  const status = error.response?.status
  const path = error.config?.url
  if (status === 401 && currentSession) {
    useSession.getState().signOut()
  }
  if (currentSession && error.response?.data?.code === 'PASSWORD_CHANGE_REQUIRED') {
    useSession.getState().setAccess({ permissions: [], mustChangePassword: true })
  }
  if (currentSession && path && path !== '/hotels/workspace' && path !== '/auth/me' &&
      (status === 403 || (status === 404 && error.config.method !== 'get'))) {
    window.dispatchEvent(new Event('workspace-access-denied'))
  }
  const message = error.response?.data?.message
  return Promise.reject(new Error(
    typeof message === 'string' ? message : 'Could not reach the hotel service. Please try again.',
    { cause: error },
  ))
})

export async function getAll(path, { params = {}, signal } = {}) {
  const records = []
  const limit = 100
  for (let page = 1; ; page++) {
    const items = await api.get(path, { params: { ...params, page, limit }, signal })
    records.push(...items)
    if (items.length < limit) return records
  }
}

export default api
