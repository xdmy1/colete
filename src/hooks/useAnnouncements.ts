import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { invokeAdminApi } from './useParcels'

// Anunturi pentru soferi — stocate de server (api/admin-drivers.ts) intr-un
// fisier JSON din Storage (bucket privat „announcements”), nu intr-un tabel.

export interface Announcement {
  id: string
  title: string
  message: string
  /** Soferii alesi; gol = toti soferii de pe rutele din `routes` */
  driver_ids: string[]
  /** Rute 'MD>BE' etc.; gol = toate rutele */
  routes: string[]
  /** YYYY-MM-DD, inclusiv (ora Moldovei) */
  starts_on: string
  ends_on: string
  created_at: string
  created_by: string
}

export type AnnouncementInput = Pick<
  Announcement,
  'title' | 'message' | 'driver_ids' | 'routes' | 'starts_on' | 'ends_on'
> & { id?: string }

export type MyAnnouncement = Pick<Announcement, 'id' | 'title' | 'message' | 'starts_on' | 'ends_on'>

// Data de azi (Moldova) ca YYYY-MM-DD
export function todayMoldova(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Chisinau' }).format(new Date())
}

// ADMIN: toate anunturile (active, programate, expirate)
export function useAnnouncements(enabled = true) {
  return useQuery({
    queryKey: ['announcements'],
    queryFn: async () => {
      const res = await invokeAdminApi<{ announcements: Announcement[] }>('announcements_list', {})
      return res.announcements
    },
    enabled,
  })
}

export function useSaveAnnouncement() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (announcement: AnnouncementInput) =>
      invokeAdminApi<{ announcement: Announcement }>('announcements_save', { announcement }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['announcements'] })
      queryClient.invalidateQueries({ queryKey: ['my-announcements'] })
    },
  })
}

export function useDeleteAnnouncement() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => invokeAdminApi('announcements_delete', { id }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['announcements'] })
      queryClient.invalidateQueries({ queryKey: ['my-announcements'] })
    },
  })
}

// SOFER: anunturile active azi care il privesc (filtrate pe server)
export function useMyAnnouncements(userId: string | undefined) {
  return useQuery({
    queryKey: ['my-announcements', userId],
    queryFn: async () => {
      const res = await invokeAdminApi<{ announcements: MyAnnouncement[] }>('announcements_mine', {})
      return res.announcements
    },
    enabled: !!userId,
    staleTime: 1000 * 60 * 5,
    retry: false,
  })
}
