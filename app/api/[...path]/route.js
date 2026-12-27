import { handler } from '../../../server/runtime.js'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30
export { handler as GET, handler as POST, handler as PATCH, handler as DELETE }
