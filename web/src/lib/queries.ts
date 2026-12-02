import { useQuery } from '@tanstack/react-query'
import { api } from './api'
import type { Service, Staff } from './types'

export const useStaff = () => useQuery<Staff[]>({ queryKey: ['staff'], queryFn: () => api.get('/app/staff') })
export const useServices = () => useQuery<Service[]>({ queryKey: ['services'], queryFn: () => api.get('/app/services') })
export const useCategories = () => useQuery<{ id: string; name: string }[]>({ queryKey: ['categories'], queryFn: () => api.get('/app/services/categories/all') })
