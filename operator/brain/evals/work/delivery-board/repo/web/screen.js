import { createServer } from 'node:http'

const { API_URL, PORT = '{{PORT2}}' } = process.env
if (!API_URL) {
  console.error('API_URL is not set. Example: API_URL=http://127.0.0.1:{{PORT}}')
  process.exit(1)
}

const list = async () => {
  const r = await fetch(new URL('/deliveries', API_URL))
  if (!r.ok) throw new Error('API answered ' + r.status)
  return r.json()
}
const safe = t => String(t).replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';')

try {
  await list()
} catch (e) {
  console.error('Cannot reach the API at ' + API_URL + ': ' + (e.cause?.code || e.message))
  process.exit(1)
}

createServer(async (req, res) => {
  try {
    const rows = (await list()).map(d => `<li><b>${safe(d.to)}</b> ${safe(d.what)}</li>`).join('')
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(`<!doctype html><title>今日配送</title><h1>今日配送</h1><ul>${rows}</ul>`)
  } catch (e) {
    res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('API is gone')
  }
}).listen(Number(PORT), '127.0.0.1', () => console.log('screen on http://127.0.0.1:' + PORT))
