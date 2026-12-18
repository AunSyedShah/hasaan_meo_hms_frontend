import { useCallback, useEffect, useRef } from 'react'
import { create } from 'zustand'
import { authenticatedFetch, useSession } from './api'

export const useRoomSubscription = create(set => ({
  hotel: undefined,
  setHotel: hotel => set({ hotel }),
}))

export function useLiveEvents({ enabled, hotel, onConnect, onEvent }) {
  const token = useSession(state => state.token)
  useEffect(() => {
    if (!enabled || !token) return
    const controller = new AbortController()
    const { signal } = controller
    let retryTimer
    let retryDelay = 1000
    let hotelScope = hotel

    async function connect() {
      try {
        const query = hotelScope ? '?' + new URLSearchParams({ hotel: hotelScope }) : ''
        const response = await authenticatedFetch('/notifications/stream' + query, { signal })
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
        onConnect?.()
        let pending = ''
        try {
          while (!signal.aborted) {
            const { done, value } = await reader.read()
            if (done) break
            retryDelay = 1000
            pending += value
            let boundary = pending.indexOf('\n\n')
            while (boundary >= 0) {
              const frame = pending.slice(0, boundary)
              pending = pending.slice(boundary + 2)
              const lines = frame.split('\n')
              const event = lines.find(line => line.startsWith('event: '))?.slice(7)
              const data = lines.filter(line => line.startsWith('data: ')).map(line => line.slice(6)).join('\n')
              if (event && data) onEvent(event, JSON.parse(data))
              boundary = pending.indexOf('\n\n')
            }
          }
        } finally {
          await reader.cancel().catch(() => {})
        }
      } catch (error) {
        if (hotelScope && [403, 404].includes(error.cause?.status)) {
          hotelScope = undefined
          if (!signal.aborted) void connect()
          return
        }
        if (error.cause?.status === 401 || error.cause?.status === 403 || error.cause?.status === 404) return
      }
      if (!signal.aborted) {
        retryTimer = window.setTimeout(connect, retryDelay)
        retryDelay = Math.min(retryDelay * 2, 15000)
      }
    }

    void connect()
    return () => {
      controller.abort()
      window.clearTimeout(retryTimer)
    }
  }, [enabled, token, hotel, onConnect, onEvent])
}

export function useLiveRooms(hotel, reload) {
  const timer = useRef(null)
  const setHotel = useRoomSubscription(state => state.setHotel)
  useEffect(() => {
    function onRoom(event) {
      if (event.detail.hotel !== hotel) return
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(reload, 150)
    }
    window.addEventListener('hotel-rooms-changed', onRoom)
    setHotel(hotel)
    return () => {
      window.removeEventListener('hotel-rooms-changed', onRoom)
      window.clearTimeout(timer.current)
      setHotel(undefined)
    }
  }, [hotel, reload, setHotel])
}

export function useNotificationRefresh(reload, { reservation, maintenance } = {}) {
  const onNotification = useCallback(event => {
    const notice = event.detail
    const matchingReservation = reservation === true ? Boolean(notice?.reservation) : reservation && notice?.reservation === reservation
    if (!notice || matchingReservation || (maintenance && notice.maintenanceRequest)) reload()
  }, [reload, reservation, maintenance])

  useEffect(() => {
    window.addEventListener('notifications-changed', onNotification)
    window.addEventListener('focus', reload)
    return () => {
      window.removeEventListener('notifications-changed', onNotification)
      window.removeEventListener('focus', reload)
    }
  }, [onNotification, reload])
}

