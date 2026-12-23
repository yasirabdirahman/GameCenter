export interface Report {
  billed: number
  collected: number
  after: number
  matches: number
  debt: number
  byMethod: Record<string, number>
  byActivity: Record<string, number>
  expenses: { id: string; amount: number; description: string; incurred_at: string }[]
  audit: {
    id: string
    actor: string
    action: string
    reason: string
    created_at: string
    before_data: unknown
    after_data: unknown
  }[]
}
export interface Bill {
  id: string
  version: number
  customer: string
  activity: string
  created_at: string
  gross: number
  discount: number
  total: number
  paid: number
  balance: number
  frozen: boolean | null
  payments: {
    id: string
    method: string
    amount: number
    posted_at: string
    reversed_at?: string
    reason?: string
  }[]
  discounts: { id: string; amount: number; reason: string }[]
}
