import { useQuery } from '@tanstack/react-query'
import { api } from './api'

export interface PlatformInfo { name: string; purchaseRequired: boolean; checkoutUrl: string | null }

/** Informações públicas da plataforma (ex.: se o cadastro exige compra e o link do checkout). */
export const usePlatform = () => useQuery<PlatformInfo>({ queryKey: ['platform'], queryFn: () => api.get('/platform'), staleTime: 5 * 60_000 })
