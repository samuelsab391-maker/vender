import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from './api'
import type { Me } from './types'

export function useMe() {
  return useQuery<Me | null>({
    queryKey: ['me'],
    queryFn: async () => {
      try { return await api.get<Me>('/auth/me') } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null
        throw e
      }
    },
    staleTime: 60_000,
    retry: false,
  })
}

/** Acesso garantido ao usuário logado dentro do painel (o layout só renderiza com sessão válida). */
export function useSession() {
  const { data } = useMe()
  const me = data as Me
  const perms = new Set(me.user.permissions)
  return {
    me,
    tz: me.tenant.timezone,
    can: (p: string) => perms.has(p),
    feature: (f: string) => Boolean(me.plan.features?.[f]),
  }
}

export function useLogout() {
  const qc = useQueryClient()
  return async () => {
    await api.post('/auth/logout').catch(() => {})
    qc.clear()
    window.location.href = '/login'
  }
}
