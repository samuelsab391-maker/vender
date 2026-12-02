export interface Branding {
  logo_url: string | null
  icon_url: string | null
  cover_url: string | null
  colors: {
    primary: string; secondary: string; button: string; button_text: string
    background: string; surface: string; text: string; menu: string; menu_text: string
  }
  font: string
  button_style: 'solid' | 'outline' | 'soft'
  radius: number
  theme: 'light' | 'dark'
  tagline: string
  about: string
}

export interface Interval { start: string; end: string }
export interface Settings {
  hours: Record<string, Interval[]>
  min_advance_minutes: number
  max_days_ahead: number
  buffer_minutes: number
  slot_step_minutes: number
  cancel_min_hours: number
  cancellation_policy: string
  allow_client_cancel: boolean
  allow_recurring: boolean
  allow_choose_staff: boolean
  auto_confirm: boolean
  currency: 'BRL'
}

export interface Plan {
  code: string
  name: string
  features: Record<string, boolean>
  limits: Record<string, number>
}

export interface Me {
  user: { id: string; name: string; email: string; role: 'owner' | 'admin' | 'manager' | 'staff'; staffId: string | null; permissions: string[] }
  tenant: {
    id: string; slug: string; name: string; email: string | null; phone: string | null; address: string | null
    timezone: string; branding: Branding; settings: Settings; document: string | null; legal_name: string | null
  }
  plan: Plan
  subscription: { status: string; trial_ends_at: string | null; current_period_end: string | null } | null
  permissionCatalog: Record<string, string>
}

export interface Staff {
  id: string; name: string; specialty: string | null; bio: string | null; email: string | null; phone: string | null
  photo_url: string | null; color: string; active: boolean; bookable_online: boolean; sort: number
  service_ids: string[]; hours: { weekday: number; start: string; end: string }[]; user_id: string | null
}

export interface Service {
  id: string; name: string; description: string | null; image_url: string | null; price_cents: number
  duration_min: number; category_id: string | null; category_name?: string | null; active: boolean
  bookable_online: boolean; sort: number; staff_ids: string[]
}

export interface Appointment {
  id: string; code: string; starts_at: string; ends_at: string
  status: 'scheduled' | 'confirmed' | 'completed' | 'canceled' | 'no_show'
  price_cents: number; notes: string | null; source: 'admin' | 'public'; cancel_reason: string | null
  client_id: string; client_name: string; client_phone: string
  service_id: string; service_name: string; duration_min: number
  staff_id: string; staff_name: string; staff_color: string; paid_cents: number
  recurrence_group: string | null
}

export interface Client {
  id: string; name: string; phone: string; email: string | null; birth_date: string | null; notes?: string | null
  status: 'active' | 'inactive' | 'vip' | 'blocked'; whatsapp_opt_in?: boolean
  appointments_count: number; completed_count: number; total_spent_cents: number
  last_visit: string | null; next_visit: string | null
}

export interface Slot { time: string; startsAt: string; staffIds: string[] }
