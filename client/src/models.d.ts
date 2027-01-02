export interface Report {
  billed: number
  collected: number
  after: number
  matches: number
  plays: {
    activity: string
    station: string
    played_at: string
    kind: 'hour' | 'match' | 'entry' | 'round'
    position: number
    amount: number
    status: string
  }[]
  debt: number
  byMethod: Record<string, number>
  byActivity: Record<string, number>
  expenses: { id: string; amount: number; description: string; incurred_at: string }[]
  audit: {
    id: string
    operator_name: string | null
    station: string | null
    activity: string | null
    game_number: number | null
    games_before: number | null
    charge_reduction?: number
    reference: number | null
    action: string
    reason: string
    created_at: string
    before_data: CorrectionValues | null
    after_data: CorrectionValues | null
  }[]
}
interface CorrectionValues {
  name?: string
  played_at?: string
  description?: string
  amount?: number
  gross?: number
  method?: string
  voided_at?: string
  loser?: string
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
