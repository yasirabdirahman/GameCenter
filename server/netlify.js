import serverless from 'serverless-http'
import { isIP } from 'node:net'

// Both the public rewrite and the direct function URL enter the same Express router.
export function netlifyAdapter(app) {
  const invoke = serverless(app)
  return (event, context) => {
    const path = event.path.replace(/^\/\.netlify\/functions\/api(?=\/|$)/, '/api')
    if (path !== '/api' && !path.startsWith('/api/')) {
      return { statusCode: 404, body: JSON.stringify({ error: 'API route not found.' }) }
    }
    // Use Netlify's client address for the PIN limiter instead of client-supplied proxy chains.
    const headers = Object.fromEntries(
      Object.entries(event.headers || {}).map(([k, v]) => [k.toLowerCase(), v]),
    )
    const ip = headers['x-nf-client-connection-ip']
    const requestContext = { identity: { sourceIp: isIP(ip) ? ip : '127.0.0.1' } }
    delete headers['x-forwarded-for']
    delete headers.forwarded
    return invoke({ ...event, requestContext, path, headers, multiValueHeaders: undefined }, context)
  }
}
