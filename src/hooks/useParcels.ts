import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import type { Parcel, NewParcelData, NewCollectionData, Profile, DriverRouteInput, ContactDetails } from '../lib/types'
import { getParcelAllPhotoPaths, batchPrefetchSignedUrls } from './usePhotoUrl'
import { compressImage } from '../lib/compressImage'
import {
  calcAutoPrice,
  getCurrency,
  buildHumanId,
  getCurrentWeekId,
} from '../lib/utils'
import { getContinuationFloor } from '../lib/numbering'
import { pinToPassword } from '../lib/pin'

// Coletele active (nearhivate) ale unui sofer
export function useDriverParcels(driverId: string | undefined) {
  const queryClient = useQueryClient()
  return useQuery({
    queryKey: ['parcels', 'driver', driverId],
    queryFn: async () => {
      if (!driverId) return []
      const { data, error } = await supabase
        .from('parcels')
        .select('*')
        .eq('driver_id', driverId)
        .eq('is_archived', false)
        .order('route_order', { ascending: true })

      if (error) throw error
      const parcels = data as Parcel[]
      const photoPaths = parcels.flatMap((p) => p.photo_urls?.length ? p.photo_urls : p.photo_url ? [p.photo_url] : [])
      batchPrefetchSignedUrls(queryClient, photoPaths)
      return parcels
    },
    enabled: !!driverId,
  })
}

// ADMIN: toate coletele active (de la toti soferii)
export function useAllParcels(excludedDestinations?: string[] | null) {
  const queryClient = useQueryClient()
  return useQuery({
    queryKey: ['parcels', 'all', excludedDestinations ?? []],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('parcels')
        .select('*')
        .eq('is_archived', false)
        .order('route_order', { ascending: true })

      if (error) throw error
      let parcels = data as Parcel[]
      if (excludedDestinations && excludedDestinations.length > 0) {
        parcels = parcels.filter(
          (p) =>
            !excludedDestinations.includes(p.origin_code) &&
            !excludedDestinations.includes(p.delivery_destination)
        )
      }
      const photoPaths = parcels.flatMap((p) => p.photo_urls?.length ? p.photo_urls : p.photo_url ? [p.photo_url] : [])
      batchPrefetchSignedUrls(queryClient, photoPaths)
      return parcels
    },
  })
}

// ADMIN: lista tuturor profilelor (soferi + admini) — folosit si pentru lookup de nume
export function useAllDrivers() {
  return useQuery({
    queryKey: ['drivers'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .order('username', { ascending: true })

      if (error) throw error
      return data as Profile[]
    },
  })
}

// ADMIN: schimba numele (username) si/sau PIN-ul unui sofer.
// PIN-ul e si parola de login si username-ul formeaza email-ul, deci nu pot fi
// schimbate doar in tabela `profiles` — endpoint-ul Vercel actualizeaza
// auth.users + profiles cu service role.
export function useUpdateDriver() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({
      driverId,
      username,
      pin,
    }: {
      driverId: string
      username?: string
      pin?: string
    }) => {
      // Cand adminul isi schimba propriul PIN/nume, serverul de auth ii inchide
      // toate sesiunile (si pe cea curenta). Citim datele finale inainte si
      // il logam din nou imediat dupa, ca sa nu fie dat afara.
      const { data: { user } } = await supabase.auth.getUser()
      let relogin: { email: string; pin: string } | null = null
      if (user?.id === driverId) {
        const { data: me } = await supabase
          .from('profiles')
          .select('username, pin_code')
          .eq('id', driverId)
          .single()
        if (me) {
          relogin = {
            email: `${username ?? me.username}@colete.local`,
            pin: pin ?? me.pin_code,
          }
        }
      }

      const result = await invokeAdminApi<{ success: true }>('update', { driverId, username, pin })

      if (relogin) {
        const { error } = await supabase.auth.signInWithPassword({
          email: relogin.email,
          password: pinToPassword(relogin.pin),
        })
        if (error) {
          await supabase.auth.signOut()
          throw new Error('Salvat. Intră din nou cu PIN-ul nou.')
        }
      }
      return result
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['drivers'] })
    },
  })
}

// Apeleaza endpoint-ul serverless de pe Vercel (`api/admin-drivers.ts`), care
// face operatiile ce ating auth.users cu service role.
// Nota: in `npm run dev` (Vite) ruta /api nu exista — pentru test local: `npx vercel dev`.
export async function invokeAdminApi<T>(
  action: string,
  payload: Record<string, unknown>,
  retried = false
): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Sesiune expirată — autentifică-te din nou')

  const res = await fetch('/api/admin-drivers', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ action, ...payload }),
  })

  const raw = await res.text()
  let body: { error?: string } | null = null
  try {
    body = raw ? JSON.parse(raw) : null
  } catch {
    // Raspuns non-JSON (ex. index.html cand ruta /api nu exista in dev)
  }

  if (res.status === 401) {
    // Sesiunea a fost inchisa pe server (ex. PIN schimbat). Incercam o data cu
    // un token nou; daca nici asa nu merge, il ducem la ecranul de PIN.
    if (!retried) {
      const { error } = await supabase.auth.refreshSession()
      if (!error) return invokeAdminApi<T>(action, payload, true)
    }
    await supabase.auth.signOut()
    throw new Error('Sesiunea a expirat. Intră din nou cu PIN-ul.')
  }
  if (!res.ok || body?.error) {
    throw new Error(body?.error || `Eroare server (${res.status})`)
  }
  if (!body) {
    throw new Error('Endpoint /api indisponibil (local rulează cu `npx vercel dev`)')
  }
  return body as T
}

// ADMIN: adauga un sofer nou (auth user + profil + rute)
export function useCreateDriver() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      username,
      pin,
      role,
      routes,
    }: {
      username: string
      pin: string
      role: 'admin' | 'driver'
      routes: DriverRouteInput[]
    }) =>
      invokeAdminApi<{ success: true; driverId: string }>('create', {
        username,
        pin,
        role,
        routes,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['drivers'] })
      queryClient.invalidateQueries({ queryKey: ['driver-routes'] })
    },
  })
}

// ADMIN: sterge definitiv un sofer.
// `deleteParcels` trebuie true daca soferul are colete (parcels.driver_id nu
// cascadeaza) — coletele lui + pozele lor se sterg si ele.
export function useDeleteDriver() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ driverId, deleteParcels }: { driverId: string; deleteParcels?: boolean }) =>
      invokeAdminApi<{ success: true; deletedParcels: number }>('delete', {
        driverId,
        deleteParcels,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['drivers'] })
      queryClient.invalidateQueries({ queryKey: ['driver-routes'] })
      queryClient.invalidateQueries({ queryKey: ['parcels'] })
      queryClient.invalidateQueries({ queryKey: ['driver-parcel-stats'] })
    },
  })
}

// ADMIN: inlocuieste rutele + range-urile unui sofer.
// Merge direct pe tabela (RLS: `route_ranges_admin_all`), fara Edge Function.
export function useSetDriverRoutes() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ driverId, routes }: { driverId: string; routes: DriverRouteInput[] }) => {
      const { error: delError } = await supabase
        .from('driver_route_ranges')
        .delete()
        .eq('driver_id', driverId)
      if (delError) throw delError

      if (routes.length > 0) {
        const { error: insError } = await supabase
          .from('driver_route_ranges')
          .insert(routes.map((r) => ({ ...r, driver_id: driverId })))
        if (insError) throw insError
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['driver-routes'] })
    },
  })
}

// ADMIN: cate colete are un sofer (folosit inainte de stergere)
export function useDriverParcelStats(driverId: string | undefined) {
  return useQuery({
    queryKey: ['driver-parcel-stats', driverId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('parcels')
        .select('is_archived')
        .eq('driver_id', driverId!)
      if (error) throw error
      const rows = data as { is_archived: boolean }[]
      return {
        total: rows.length,
        active: rows.filter((r) => !r.is_archived).length,
        archived: rows.filter((r) => r.is_archived).length,
      }
    },
    enabled: !!driverId,
  })
}

// Rutele disponibile ale unui sofer (din driver_route_ranges)
// ADMIN: toate rutele tuturor soferilor (pentru filtrare in AddParcel)
export function useAllDriverRoutes() {
  return useQuery({
    queryKey: ['driver-routes', 'all'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('driver_route_ranges')
        .select('driver_id, origin, destination')
      if (error) throw error
      return data as { driver_id: string; origin: string; destination: string }[]
    },
  })
}

export function useDriverRoutes(driverId: string | undefined) {
  return useQuery({
    queryKey: ['driver-routes', driverId],
    queryFn: async () => {
      if (!driverId) return []
      const { data, error } = await supabase
        .from('driver_route_ranges')
        .select('origin, destination, range_start, range_end')
        .eq('driver_id', driverId)
      if (error) throw error
      return data as DriverRouteInput[]
    },
    enabled: !!driverId,
  })
}

// Adauga colet nou — accepta optional client_id / client_address_id (atribuit dinainte de upsert_client_with_address)
export function useAddParcel(driverId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (
      parcelData: NewParcelData & { client_id?: string; client_address_id?: string }
    ) => {
      const weekId = getCurrentWeekId()

      // 1. Ia urmatorul numeric_id
      const { data: nextId, error: idError } = await supabase.rpc(
        'get_next_numeric_id',
        {
          p_driver_id: driverId,
          p_week_id: weekId,
          p_origin_code: parcelData.origin_code,
          p_delivery_destination: parcelData.delivery_destination,
        }
      )

      if (idError) {
        console.error('[ADD] get_next_numeric_id failed:', idError)
        throw idError
      }

      let numericId = nextId as number

      // Exceptie W43: coletele din MD continua numerotarea din W42 (vezi utils)
      const floor = await getContinuationFloor(
        driverId,
        weekId,
        parcelData.origin_code,
        parcelData.delivery_destination
      )
      if (floor !== null && floor > numericId) numericId = floor

      const humanId = buildHumanId(parcelData.origin_code, parcelData.delivery_destination, numericId)
      const price = parcelData.manual_price ?? calcAutoPrice(
        parcelData.weight,
        parcelData.origin_code,
        parcelData.delivery_destination,
        parcelData.receiver_details.home_delivery
      )
      const currency = getCurrency(parcelData.origin_code, parcelData.delivery_destination)

      // Motivul pretului manual traieste in receiver_details (jsonb) — nu exista
      // coloana separata in tabela si nu vrem migrare de schema
      const receiverDetails = {
        ...parcelData.receiver_details,
        // cine l-a colectat (dare de seama) — ramane si dupa transfer la alt sofer
        creator_driver_id: driverId,
        is_price_outlier: undefined, // nu se mosteneste dintr-un colet copiat
        ...(parcelData.price_note?.trim() ? { price_note: parcelData.price_note.trim() } : {}),
      }

      // 2. Upload poze (1-3) — fiecare cu UUID unic ca nume de fisier
      const parcelId = crypto.randomUUID()
      const photoUrls: string[] = []

      for (let i = 0; i < parcelData.photos.length; i++) {
        const photo = parcelData.photos[i]
        const filePath = `${driverId}/${weekId}/${parcelId}_${i + 1}.jpg`

        const { error: uploadError } = await supabase.storage
          .from('parcels')
          .upload(filePath, photo, { upsert: true })

        if (uploadError) {
          console.error('[ADD] photo upload failed:', uploadError)
          throw uploadError
        }

        photoUrls.push(filePath)
      }

      // 3. Insert colet
      const insertData = {
        id: parcelId,
        human_id: humanId,
        numeric_id: numericId,
        driver_id: driverId,
        week_id: weekId,
        origin_code: parcelData.origin_code,
        delivery_destination: parcelData.delivery_destination,
        sender_details: parcelData.sender_details,
        receiver_details: receiverDetails,
        content_description: parcelData.content_description || null,
        nr_bucati: parcelData.nr_bucati,
        payment_status: parcelData.payment_status,
        transfer_recipient: parcelData.transfer_recipient ?? null,
        weight: parcelData.weight,
        price,
        currency,
        paid_mdl_amount: parcelData.paid_mdl_amount ?? null,
        photo_url: photoUrls[0] ?? null,
        photo_urls: photoUrls,
        labels: [],
        client_id: parcelData.client_id ?? null,
        client_address_id: parcelData.client_address_id ?? null,
      }

      console.log('[ADD] inserting parcel:', insertData)

      const { data, error } = await supabase
        .from('parcels')
        .insert(insertData)
        .select()
        .single()

      if (error) {
        console.error('[ADD] insert failed:', error)
        throw error
      }
      return data as Parcel
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['parcels'] })
      // Contactele abia scrise trebuie sa apara la urmatorul colet adaugat
      queryClient.invalidateQueries({ queryKey: ['contacts'] })
    },
  })
}

// Adauga colectare noua
export function useAddCollection(driverId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (data: NewCollectionData) => {
      const parcelId = crypto.randomUUID()
      const weekId = getCurrentWeekId()

      const insertData = {
        id: parcelId,
        human_id: 'C',
        numeric_id: 0,
        driver_id: driverId,
        week_id: weekId,
        record_type: 'collection',
        origin_code: data.country_code,
        delivery_destination: 'MD',
        sender_details: { name: '', phone: data.phone, address: data.address },
        receiver_details: { name: '', phone: '', address: '' },
        content_description: data.notes || null,
        nr_bucati: 1,
        payment_status: 'cod',
        weight: 0,
        price: 0,
        currency: 'EUR',
        photo_url: null,
        photo_urls: [],
        labels: [],
      }

      const { error } = await supabase
        .from('parcels')
        .insert(insertData)

      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['parcels'] })
    },
  })
}

// Reorder parcels (drag & drop) — update route_order
export function useReorderParcels(_driverId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (orderedIds: string[]) => {
      const updates = orderedIds.map((id, index) =>
        supabase
          .from('parcels')
          .update({ route_order: index })
          .eq('id', id)
      )
      const results = await Promise.all(updates)
      const failed = results.find((r) => r.error)
      if (failed?.error) throw failed.error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['parcels'] })
    },
  })
}

// Transfer parcels to another driver (admin) — adds "L" label
export function useTransferParcels() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({
      parcelIds,
      targetDriverId,
    }: {
      parcelIds: string[]
      targetDriverId: string
    }) => {
      // Get current parcels to preserve existing labels
      const { data: currentParcels, error: fetchErr } = await supabase
        .from('parcels')
        .select('id, labels, record_type')
        .in('id', parcelIds)

      if (fetchErr) throw fetchErr

      const updates = (currentParcels || []).map((p) => {
        // Collections don't get the 'L' label — only parcels do
        const isCollection = p.record_type === 'collection'
        const newLabels = isCollection
          ? (p.labels || [])
          : p.labels?.includes('L')
            ? p.labels
            : [...(p.labels || []), 'L']
        return supabase
          .from('parcels')
          .update({ driver_id: targetDriverId, labels: newLabels })
          .eq('id', p.id)
      })

      const results = await Promise.all(updates)
      const failed = results.find((r) => r.error)
      if (failed?.error) throw failed.error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['parcels'] })
    },
  })
}

// ADMIN: edit parcel details (fix mistakes)
// Accepta optional `newPhotos` — poze adaugate ulterior (la editare). Sunt
// incarcate in folderul coletului si adaugate la photo_urls existente.
export function useUpdateParcel() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({
      parcel,
      updates,
      newPhotos,
    }: {
      parcel: Parcel
      updates: {
        sender_details?: ContactDetails
        receiver_details?: ContactDetails
        content_description?: string | null
        nr_bucati?: number
        weight?: number
        price?: number
        payment_status?: 'paid' | 'cod' | 'transfer'
        transfer_recipient?: string | null
      }
      newPhotos?: File[]
    }) => {
      const finalUpdates: Record<string, unknown> = { ...updates }

      if (newPhotos && newPhotos.length > 0) {
        const photoUrls = parcel.photo_urls?.length
          ? [...parcel.photo_urls]
          : parcel.photo_url
            ? [parcel.photo_url]
            : []

        for (const file of newPhotos) {
          const compressed = file.size > 200_000 ? await compressImage(file) : file
          // Numele e unic (uuid) ca sa nu se ciocneasca cu pozele existente
          const filePath = `${parcel.driver_id}/${parcel.week_id}/${parcel.id}_add_${crypto.randomUUID()}.jpg`
          const { error: uploadError } = await supabase.storage
            .from('parcels')
            .upload(filePath, compressed, { upsert: true })
          if (uploadError) throw uploadError
          photoUrls.push(filePath)
        }

        finalUpdates.photo_urls = photoUrls
        finalUpdates.photo_url = photoUrls[0] ?? null
      }

      const { error } = await supabase
        .from('parcels')
        .update(finalUpdates)
        .eq('id', parcel.id)

      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['parcels'] })
    },
  })
}

// ADMIN: archived parcels (grouped by week)
export function useArchivedParcels(excludedDestinations?: string[] | null) {
  const queryClient = useQueryClient()
  return useQuery({
    queryKey: ['parcels', 'archived', excludedDestinations ?? []],
    queryFn: async () => {
      // Supabase/PostgREST returneaza maxim 1000 randuri per cerere.
      // Paginam in batch-uri de 1000 ca sa luam toata arhiva.
      const PAGE_SIZE = 1000
      const all: Parcel[] = []
      let from = 0
      while (true) {
        const { data, error } = await supabase
          .from('parcels')
          .select('*')
          .eq('is_archived', true)
          .order('created_at', { ascending: false })
          .range(from, from + PAGE_SIZE - 1)

        if (error) throw error
        const batch = (data ?? []) as Parcel[]
        all.push(...batch)
        if (batch.length < PAGE_SIZE) break
        from += PAGE_SIZE
      }
      let parcels = all
      if (excludedDestinations && excludedDestinations.length > 0) {
        parcels = parcels.filter(
          (p) =>
            !excludedDestinations.includes(p.origin_code) &&
            !excludedDestinations.includes(p.delivery_destination)
        )
      }
      const photoPaths = parcels.flatMap((p) => p.photo_urls?.length ? p.photo_urls : p.photo_url ? [p.photo_url] : [])
      batchPrefetchSignedUrls(queryClient, photoPaths)
      return parcels
    },
  })
}

// ADMIN: sterge un colet
export function useDeleteParcel() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ parcelId, photoUrl, photoUrls }: { parcelId: string; photoUrl?: string | null; photoUrls?: string[] }) => {
      // Sterge TOATE pozele (nou + legacy) din storage
      const allPaths = getParcelAllPhotoPaths({ photo_url: photoUrl, photo_urls: photoUrls })
      if (allPaths.length > 0) {
        await supabase.storage.from('parcels').remove(allPaths)
      }

      const { error } = await supabase
        .from('parcels')
        .delete()
        .eq('id', parcelId)

      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['parcels'] })
    },
  })
}

// Marcheaza colet ca livrat + feedback client
export function useMarkDelivered(_driverId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({
      parcelId,
      clientSatisfied,
      deliveryNote,
      cashCollected,
      mdlAmount,
      weekId,
    }: {
      parcelId: string
      clientSatisfied: boolean
      deliveryNote?: string
      cashCollected?: boolean
      mdlAmount?: number | null
      weekId?: string
    }) => {
      const shouldArchive = weekId ? weekId < getCurrentWeekId() : false
      const { error } = await supabase
        .from('parcels')
        .update({
          status: 'delivered',
          client_satisfied: clientSatisfied,
          delivery_note: deliveryNote || null,
          cash_collected: cashCollected ?? false,
          paid_mdl_amount: mdlAmount ?? null,
          delivered_at: new Date().toISOString(),
          ...(shouldArchive && { is_archived: true }),
        })
        .eq('id', parcelId)

      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['parcels'] })
      queryClient.invalidateQueries({ queryKey: ['cash-report'] })
    },
  })
}

// Marcheaza TOATE coletele (lista de ID-uri) ca livrate dintr-o data
export function useMarkAllDelivered() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (parcelIds: string[]) => {
      const now = new Date().toISOString()
      const currentWeekId = getCurrentWeekId()

      // Fetch payment_status, week_id si record_type pentru fiecare colet
      const { data: parcelsData, error: fetchErr } = await supabase
        .from('parcels')
        .select('id, payment_status, week_id, record_type')
        .in('id', parcelIds)

      if (fetchErr) throw fetchErr

      const updates = (parcelsData || []).map((p) => {
        const isCollection = p.record_type === 'collection'
        const cashCollected = isCollection ? false : (p.payment_status === 'cod' || p.payment_status === 'paid')
        const shouldArchive = p.week_id < currentWeekId
        return supabase
          .from('parcels')
          .update({
            status: 'delivered',
            client_satisfied: true,
            cash_collected: cashCollected,
            delivered_at: now,
            ...(shouldArchive && { is_archived: true }),
          })
          .eq('id', p.id)
      })

      const results = await Promise.all(updates)
      const failed = results.find((r) => r.error)
      if (failed?.error) throw failed.error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['parcels'] })
      queryClient.invalidateQueries({ queryKey: ['cash-report'] })
    },
  })
}

// Dare de seamă („$”) pe perioada [start, end): coletele achitate / COD
// înregistrate sau livrate în perioadă + COD-urile încă de livrat. Vin prin
// /api/admin-drivers (service role): șoferul trebuie să vadă și coletele
// colectate de el dar transferate altora, pe care RLS nu i le arată. Serverul
// îi dă șoferului doar coletele lui; adminului — toate.
export function useCashReport(opts: {
  start: Date
  end: Date
  excludedDestinations?: string[] | null
  enabled?: boolean
}) {
  const { start, end, excludedDestinations, enabled = true } = opts
  return useQuery({
    queryKey: ['cash-report', start.toISOString(), end.toISOString(), excludedDestinations ?? []],
    queryFn: async () => {
      const { parcels: data } = await invokeAdminApi<{ parcels: Parcel[] }>('cash_report', {
        from: start.toISOString(),
        to: end.toISOString(),
      })
      let parcels = data
      if (excludedDestinations && excludedDestinations.length > 0) {
        parcels = parcels.filter(
          (p) =>
            !excludedDestinations.includes(p.origin_code) &&
            !excludedDestinations.includes(p.delivery_destination)
        )
      }
      return parcels
    },
    enabled,
    staleTime: 0,
  })
}

// Admin: marcheaza / demarcheaza un colet ca pret atipic (is_price_outlier).
// Coloana nu exista — marcajul sta in receiver_details (jsonb), ca price_note.
// Coletul ramane in dare de seama, dar nu intra in sume.
export function useSetPriceOutlier() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ parcel, outlier }: { parcel: Parcel; outlier: boolean }) => {
      const { error } = await supabase
        .from('parcels')
        .update({ receiver_details: { ...parcel.receiver_details, is_price_outlier: outlier } })
        .eq('id', parcel.id)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['parcels'] })
      queryClient.invalidateQueries({ queryKey: ['cash-report'] })
    },
  })
}
