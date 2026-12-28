import { readFile, writeFile } from 'node:fs/promises'
const output = new URL('../site/jinshi/quote.json', import.meta.url)
const fromSite = 'https://jingziccc.github.io/jinshi/quote.json'
const url = 'https://www.sge.com.cn/sjzx/yshqbg'
const options = {
  signal: AbortSignal.timeout(18000),
  redirect: 'error',
  headers: { 'Cache-Control': 'no-cache' },
}
const matchesDate = (d) => /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d))
const verified = (q) => {
  if (
    !matchesDate(q?.tradeDate) ||
    !Number.isSafeInteger(q.price) ||
    q.price <= 0 ||
    q.price > 100000000 ||
    !Number.isFinite(Date.parse(q.collected))
  )
    return
  return { price: q.price, tradeDate: q.tradeDate, collected: q.collected }
}
const saved = async () => {
  let best
  try {
    best = verified(JSON.parse(await readFile(output, 'utf8')))
  } catch {}
  // A new build directory is empty even when the public demo has a valid last quote.
  if (!best || process.env.GITHUB_ACTIONS === 'true') {
    try {
      const resp = await fetch(fromSite, { ...options, signal: AbortSignal.timeout(7000) })
      if (resp.ok) {
        const q = verified(await resp.json())
        if (q && (!best || q.collected > best.collected)) best = q
      }
    } catch {}
  }
  return best
}
export function getMarket(text) {
  const date = text.match(/上海黄金交易所\s*(\d{4})年(\d{1,2})月(\d{1,2})日延时行情/)
  const row = text.match(/<td\b[^>]*>\s*Au99\.99\s*<\/td>([\s\S]*?)<\/tr>/i)
  if (!date || !row) throw Error('Missing Au99.99 quote')
  const tradeDate = [date[1], date[2].padStart(2, '0'), date[3].padStart(2, '0')].join('-')
  const prices = Array.from(row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi), (m) =>
    m[1].replace(/<[^>]*>/g, '').trim(),
  )
  const [price, high, low] = prices.map((s) =>
    /^\d+(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : 0,
  )
  if (!matchesDate(tradeDate) || !price || !low || !high || price > 100000000 || price < low || price > high)
    throw Error('Invalid quote')
  return { tradeDate, price, collected: new Date().toISOString() }
}
async function latest() {
  const r = await fetch(url, options)
  if (!r.ok) throw Error('Source HTTP ' + r.status)
  return getMarket(await r.text())
}
const [previous, fresh] = await Promise.all([
  saved(),
  latest().catch((e) => {
    console.warn('Quote not updated:', e.message)
    return null
  }),
])
let selected = fresh
if (previous && (!fresh || fresh.tradeDate < previous.tradeDate)) selected = previous
if (!selected) throw Error('No validated quote')
const unchanged =
  previous &&
  selected.tradeDate === previous.tradeDate &&
  selected.price === previous.price &&
  Date.now() - Date.parse(previous.collected) < 3600000
if (unchanged) selected = previous
await writeFile(output, JSON.stringify(selected) + '\n')
console.log('Public Au99.99 quote', selected)
if (process.env.GITHUB_OUTPUT)
  await writeFile(
    process.env.GITHUB_OUTPUT,
    'publish=' +
      (process.env.GITHUB_EVENT_NAME !== 'schedule' || (!!fresh && !unchanged && selected === fresh)) +
      '\n',
    { flag: 'a' },
  )
