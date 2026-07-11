const destinations = {
  imperial: 'SW7 2AZ',
  guys: 'SE1 1UL',
  church: 'W1D 6QF',
}

function distanceMetres(a, b) {
  const rad = x => x * Math.PI / 180
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon)
  const q = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return Math.round(6371000 * 2 * Math.atan2(Math.sqrt(q), Math.sqrt(1 - q)))
}

async function verifyUser(request) {
  const token = request.headers.authorization?.replace(/^Bearer\s+/i, '')
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.VITE_SUPABASE_ANON_KEY
  if (!token || !url || !key) return false
  const response = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: key } })
  return response.ok
}

async function geocode(address) {
  const url = new URL('https://nominatim.openstreetmap.org/search')
  url.searchParams.set('q', `${address}, London, UK`)
  url.searchParams.set('format', 'jsonv2')
  url.searchParams.set('limit', '1')
  const response = await fetch(url, { headers: { 'User-Agent': 'LondonHomeScout/1.0' } })
  if (!response.ok) throw new Error('Address lookup failed')
  const [place] = await response.json()
  if (!place) throw new Error('Address not found')
  return { lat: Number(place.lat), lon: Number(place.lon), display_name: place.display_name }
}

async function nearby(origin) {
  const query = `[out:json][timeout:20];(nwr[shop=supermarket](around:1400,${origin.lat},${origin.lon});nwr[shop=convenience](around:900,${origin.lat},${origin.lon});nwr[shop~"asian|greengrocer"](around:1800,${origin.lat},${origin.lon});nwr[cuisine~"chinese|thai|japanese|korean|vietnamese"](around:1200,${origin.lat},${origin.lon}););out center tags 30;`
  const response = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ data: query }) })
  if (!response.ok) return []
  const data = await response.json()
  const seen = new Set()
  return data.elements.map(x => {
    const name = x.tags?.name
    if (!name) return null
    const point = { lat: Number(x.lat ?? x.center?.lat), lon: Number(x.lon ?? x.center?.lon) }
    const type = x.tags.shop === 'supermarket' ? 'Supermarket' : x.tags.shop ? 'Shop' : 'Asian food'
    return { name, type, distance_m: distanceMetres(origin, point), asian: Boolean(x.tags.cuisine || /asian|chinese|thai|korean|japanese|vietnam/i.test(`${name} ${x.tags.shop || ''}`)) }
  }).filter(Boolean).filter(x => { const key = x.name.toLowerCase(); if (seen.has(key)) return false; seen.add(key); return true }).sort((a, b) => a.distance_m - b.distance_m).slice(0, 12)
}

async function journey(from, to) {
  const url = new URL(`https://api.tfl.gov.uk/Journey/JourneyResults/${encodeURIComponent(from)}/to/${encodeURIComponent(to)}`)
  url.searchParams.set('mode', 'tube,bus,overground,dlr,elizabeth-line,national-rail')
  url.searchParams.set('journeyPreference', 'leasttime')
  if (process.env.TFL_APP_KEY) url.searchParams.set('app_key', process.env.TFL_APP_KEY)
  const response = await fetch(url)
  if (!response.ok) return null
  const data = await response.json()
  const result = data.journeys?.[0]
  return result ? { minutes: result.duration, start: result.startDateTime, arrival: result.arrivalDateTime } : null
}

export default async function handler(request, response) {
  if (request.method !== 'POST') return response.status(405).json({ error: 'Method not allowed' })
  try {
    if (!(await verifyUser(request))) return response.status(401).json({ error: 'Sign in required' })
    const address = String(request.body?.address || '').trim().slice(0, 240)
    if (!address) return response.status(400).json({ error: 'Address required' })
    const origin = await geocode(address)
    const [places, imperial, guys, church] = await Promise.all([
      nearby(origin), journey(address, destinations.imperial), journey(address, destinations.guys), journey(address, destinations.church),
    ])
    return response.status(200).json({ location: origin, nearby: places, commutes: { imperial, guys, church } })
  } catch (error) {
    return response.status(502).json({ error: error.message || 'Lookup failed' })
  }
}
