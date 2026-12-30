'use client'
/** Feature: master-customers, Task 8.1 */
import { useState, useEffect, useCallback, startTransition } from 'react'
import { apiFetch } from '@/core/auth/client'
import type { CustomerRow, SortField } from '../types'

interface UseCustomersParams {
  q: string
  page: number
  pageSize: number
  sort: SortField
  order: 'asc' | 'desc'
  customerGroupId?: string
}

interface UseCustomersResult {
  data: CustomerRow[]
  total: number
  totalPages: number
  isLoading: boolean
  isError: boolean
}

/**
 * Loads paginated customers with search and sorting and exposes loading, error, and refetch state.
 *
 * @param params - Pagination, search, sort, and order parameters.
 * @returns Customer list state and refetch helper.
 */
export function useCustomers(params: UseCustomersParams): UseCustomersResult {
  const { q, page, pageSize, sort, order, customerGroupId } = params

  const [debouncedQ, setDebouncedQ] = useState(q)
  const [data, setData] = useState<CustomerRow[]>([])
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(0)
  const [isLoading, setIsLoading] = useState(false)
  const [isError, setIsError] = useState(false)

  // Debounce q by 300ms
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(q), 300)
    return () => clearTimeout(timer)
  }, [q])

  const fetchCustomers = useCallback(async () => {
    setIsLoading(true)
    setIsError(false)
    try {
      const qs = new URLSearchParams({
        q: debouncedQ,
        page: String(page),
        pageSize: String(pageSize),
        sort,
        order,
      })
      if (customerGroupId) qs.set('customerGroupId', customerGroupId)
      const res = await apiFetch(`/api/customers?${qs.toString()}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json = await res.json() as {
        data: CustomerRow[]
        total: number
        totalPages: number
      }
      setData(json.data)
      setTotal(json.total)
      setTotalPages(json.totalPages)
    } catch {
      setIsError(true)
      setData([])
      setTotal(0)
      setTotalPages(0)
    } finally {
      setIsLoading(false)
    }
  }, [debouncedQ, page, pageSize, sort, order, customerGroupId])

  useEffect(() => {
    startTransition(() => {
      void fetchCustomers()
    });
  }, [fetchCustomers])

  return { data, total, totalPages, isLoading, isError }
}
