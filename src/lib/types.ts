import type { DestinationCode } from './utils'

export interface Profile {
  id: string
  username: string
  pin_code: string
  role: 'admin' | 'driver'
  excluded_destinations: string[] | null
  allowed_collection_countries: string[] | null
  shared_pickup_counter: boolean
  created_at: string
}

export interface DriverRouteRange {
  id: string
  driver_id: string
  origin: string
  destination: string
  range_start: number
  range_end: number
}

// Ruta + range-ul unui sofer, fara id-uri — folosita la creare/editare din admin
export interface DriverRouteInput {
  origin: DestinationCode
  destination: DestinationCode
  range_start: number
  range_end: number
}

export interface ContactDetails {
  name: string
  phone: string
  phone2?: string   // numar de rezerva (optional) — unii clienti dau 2 numere
  address: string
  city?: string     // oras (normalizat din lista de orase) — pt filtrare in Excel
  // Campurile de mai jos sunt la nivel de COLET dar traiesc in receiver_details
  // (jsonb) ca sa nu ceara migrare de schema in Supabase:
  home_delivery?: boolean // livrare la domiciliu in MD (+10) — doar pe receiver_details
  price_note?: string     // motivul pretului manual (ex: "telefon +20") — doar pe receiver_details
  creator_driver_id?: string // soferul care a creat/colectat coletul (dare de seama) — doar pe receiver_details
  is_price_outlier?: boolean // pret atipic: exclus din sumele darii de seama — doar pe receiver_details
}

export interface Parcel {
  id: string
  human_id: string
  numeric_id: number
  driver_id: string
  week_id: string
  status: 'pending' | 'delivered'
  is_archived: boolean
  origin_code: DestinationCode        // de unde vine coletul
  delivery_destination: DestinationCode // unde se livreaza
  sender_details: ContactDetails
  receiver_details: ContactDetails
  content_description: string | null
  appearance: 'box' | 'bag' | 'envelope' | 'other' | null  // legacy, nu mai folosit
  nr_bucati: number
  weight: number
  price: number
  currency: 'GBP' | 'EUR'
  paid_mdl_amount: number | null  // suma achitata in lei MDL (optional)
  photo_url: string | null      // legacy
  photo_urls: string[]          // new (1-3 poze)
  route_order: number
  labels: string[]
  payment_status: 'paid' | 'cod' | 'transfer'
  transfer_recipient: string | null
  cash_collected: boolean
  client_satisfied: boolean | null
  delivery_note: string | null
  delivered_at: string | null
  created_at: string
  record_type: 'parcel' | 'collection'
  client_id: string | null
  client_address_id: string | null
  updated_at: string
  is_price_outlier?: boolean | null // nu e coloana azi; marcajul real: receiver_details.is_price_outlier
}

export interface NewParcelData {
  origin_code: DestinationCode           // UK/BE/NL/MD — de unde vine
  delivery_destination: DestinationCode  // unde se livreaza efectiv
  sender_details: ContactDetails
  receiver_details: ContactDetails
  content_description: string
  nr_bucati: number
  payment_status: 'paid' | 'cod' | 'transfer'
  transfer_recipient?: string
  weight: number
  manual_price?: number
  price_note?: string                    // motivul pretului manual (obligatoriu cand se scoate AUTO)
  paid_mdl_amount?: number               // suma in lei daca au platit in MDL
  photos: File[]
}

export interface NewCollectionData {
  country_code: DestinationCode
  phone: string
  address: string
  notes: string
}

export interface Client {
  id: string
  client_number: number
  name: string
  phone: string
  phone_digits: string
  notes: string | null
  created_at: string
  updated_at: string
}

export interface ClientAddress {
  id: string
  client_id: string
  recipient_name: string
  recipient_phone: string
  recipient_phone_digits: string
  recipient_address: string
  destination_country: DestinationCode
  label: string | null
  usage_count: number
  last_used_at: string
  created_at: string
}
