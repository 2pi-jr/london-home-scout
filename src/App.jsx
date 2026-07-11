import { useEffect, useMemo, useState } from 'react'
import {
  Building2, Check, ChevronRight, CircleAlert, ClipboardPaste, Clock3,
  ExternalLink, Home, ListFilter, Loader2, LogOut, Map, MapPin, Plus,
  Search, SlidersHorizontal, Sparkles, TrainFront, Trash2, Users, X
} from 'lucide-react'
import { isConfigured, supabase } from './supabase'

const DESTINATIONS = [
  { key: 'imperial', label: 'Imperial South Kensington', postcode: 'SW7 2AZ', tone: 'blue' },
  { key: 'guys', label: "KCL Guy's Campus", postcode: 'SE1 1UL', tone: 'coral' },
  { key: 'church', label: 'Chinese church, Soho', postcode: 'W1D 6QF', tone: 'gold' },
]
const STATUSES = ['Shortlisted', 'Contacted', 'Viewing booked', 'Viewed', 'Offer made', 'Rejected']
const blankDraft = {
  title: '', address: '', postcode: '', source_url: '', rent_pcm: '', bedrooms: '', bathrooms: '',
  deposit: '', available_from: '', furnished: '', council_tax_band: '', epc_rating: '', floor: '',
  building_age: '', flooring: '', size_sqft: '', lift: false, balcony: false, status: 'Shortlisted',
  notes: '', research_notes: '', nearby: [], commutes: {}, missing_fields: [], raw_text: ''
}

function money(value) {
  if (value === null || value === undefined || value === '') return '—'
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 }).format(Number(value))
}
function firstMatch(text, patterns) {
  for (const pattern of patterns) {
    const result = text.match(pattern)
    if (result?.[1]) return result[1].trim()
  }
  return ''
}
function parseListing(text, sourceUrl = '') {
  const clean = text.replace(/\r/g, '').replace(/[ \t]+/g, ' ').trim()
  const lines = clean.split('\n').map(x => x.trim()).filter(Boolean)
  const rent = firstMatch(clean, [/£\s?([\d,]+)\s*(?:pcm|per calendar month)/i, /£\s?([\d,]+)\s*monthly/i])
  const postcode = firstMatch(clean, [/\b([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})\b/i]).toUpperCase()
  const addressLine = lines.find(line => postcode && line.toUpperCase().includes(postcode)) || lines.find(line => /London|Street|Road|Avenue|Lane|Square|Gardens|Court|House|Building/i.test(line)) || ''
  const floorValue = firstMatch(clean, [/(?:situated|set|located) on the\s+([^,.\n]+?)\s+floor/i, /\b(ground|lower ground|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|\d+(?:st|nd|rd|th))[- ]floor\b/i])
  const available = firstMatch(clean, [/available\s+(?:from|on)?\s*:?[ ]*([^\n,.]+)/i, /availability\s*:?[ ]*([^\n,.]+)/i])
  const council = firstMatch(clean, [/council tax(?: band)?\s*:?[ ]*([A-H])/i])
  const epc = firstMatch(clean, [/EPC(?: rating)?\s*:?[ ]*([A-G])/i])
  const furnished = /unfurnished/i.test(clean) ? 'Unfurnished' : /part[- ]furnished/i.test(clean) ? 'Part-furnished' : /furnished/i.test(clean) ? 'Furnished' : ''
  const flooring = /\bcarpet(?:ed|ing)?\b/i.test(clean) ? 'Carpet mentioned' : /wood(?:en)? flooring|hardwood|wood floors?/i.test(clean) ? 'Wood flooring mentioned' : ''
  const draft = {
    ...blankDraft,
    raw_text: clean,
    source_url: sourceUrl || firstMatch(clean, [/(https?:\/\/(?:www\.)?rightmove\.co\.uk\/\S+)/i]),
    title: lines[0]?.slice(0, 100) || (postcode ? `Home in ${postcode}` : 'Imported listing'),
    address: addressLine.replace(new RegExp(postcode, 'i'), '').replace(/[,-]\s*$/, '').trim(),
    postcode,
    rent_pcm: rent ? rent.replace(/,/g, '') : '',
    bedrooms: firstMatch(clean, [/(\d+)\s+bed(?:room)?s?/i]),
    bathrooms: firstMatch(clean, [/(\d+)\s+bath(?:room)?s?/i]),
    deposit: firstMatch(clean, [/deposit\s*:?[ ]*£\s?([\d,]+)/i]).replace(/,/g, ''),
    available_from: available,
    furnished,
    council_tax_band: council.toUpperCase(), epc_rating: epc.toUpperCase(), floor: floorValue,
    building_age: firstMatch(clean, [/(?:built|constructed)\s+(?:in|circa|around)\s+(\d{4})/i, /\b(Georgian|Victorian|Edwardian|modern|new build|period)\b/i]),
    flooring,
    size_sqft: firstMatch(clean, [/([\d,]+)\s*(?:sq\.?\s*ft|square feet)/i]).replace(/,/g, ''),
    lift: /\b(lift|elevator)\b/i.test(clean), balcony: /\bbalcony\b/i.test(clean),
  }
  const required = [['address', 'address'], ['postcode', 'postcode'], ['rent_pcm', 'monthly rent'], ['bedrooms', 'bedrooms'], ['deposit', 'deposit'], ['available_from', 'available date'], ['floor', 'floor'], ['building_age', 'building age'], ['flooring', 'flooring'], ['council_tax_band', 'council-tax band'], ['epc_rating', 'EPC']]
  draft.missing_fields = required.filter(([key]) => !draft[key]).map(([, label]) => label)
  return draft
}
function routeLink(from, to) {
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(from)}&destination=${encodeURIComponent(to)}&travelmode=transit`
}
function commuteValue(listing, key) {
  return listing.commutes?.[key]?.minutes || listing.commutes?.[key] || null
}
function score(listing) {
  const a = commuteValue(listing, 'imperial'), b = commuteValue(listing, 'guys'), c = commuteValue(listing, 'church')
  if (!a || !b) return null
  return Math.round((a + b + (c || 0) * .35) / (c ? 2.35 : 2) + Math.abs(a - b) * .4)
}

export default function App() {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)
  if (!isConfigured) return <SetupScreen />
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setLoading(false) })
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => sub.subscription.unsubscribe()
  }, [])
  if (loading) return <FullLoader />
  return session ? <Scout session={session} /> : <Auth />
}

function SetupScreen() {
  return <main className="center-page"><div className="setup-card"><div className="brand-mark"><Home size={22}/></div><p className="eyebrow">London Home Scout</p><h1>Connect this app to Supabase</h1><p>The code is ready, but this deployment needs two public client settings. Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in Vercel, then redeploy.</p><p className="muted">The anon key is designed for browser use. Never add the service-role key.</p></div></main>
}
function FullLoader() { return <main className="center-page"><Loader2 className="spin"/><span>Opening your shortlist…</span></main> }

function Auth() {
  const [mode, setMode] = useState('signin'), [email, setEmail] = useState(''), [password, setPassword] = useState(''), [busy, setBusy] = useState(false), [message, setMessage] = useState('')
  async function submit(e) {
    e.preventDefault(); setBusy(true); setMessage('')
    const action = mode === 'signin' ? supabase.auth.signInWithPassword({ email, password }) : supabase.auth.signUp({ email, password })
    const { data, error } = await action
    setBusy(false)
    if (error) setMessage(error.message)
    else if (mode === 'signup' && !data.session) setMessage('Check your email to confirm your account, then sign in.')
  }
  return <main className="auth-page"><section className="auth-intro"><div className="brand"><span className="brand-mark"><Home size={20}/></span> London Home Scout</div><div><p className="eyebrow light">A shared decision space</p><h1>Find the home that works for both of you.</h1><p>Compare the true monthly cost, three recurring journeys, nearby essentials and the details hidden inside listing descriptions.</p></div><div className="privacy-note"><Users size={18}/><span>Private by design. Only members of your shared search can see its homes.</span></div></section><section className="auth-panel"><form className="auth-card" onSubmit={submit}><p className="eyebrow">{mode === 'signin' ? 'Welcome back' : 'Create an account'}</p><h2>{mode === 'signin' ? 'Sign in to your search' : 'Start your shared search'}</h2><label>Email<input type="email" required value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email"/></label><label>Password<input type="password" required minLength="8" value={password} onChange={e=>setPassword(e.target.value)} autoComplete={mode==='signin'?'current-password':'new-password'}/></label>{message && <div className="form-message"><CircleAlert size={16}/>{message}</div>}<button className="primary wide" disabled={busy}>{busy?<Loader2 className="spin" size={17}/>:mode==='signin'?'Sign in':'Create account'}<ChevronRight size={17}/></button><button type="button" className="text-button" onClick={()=>{setMode(mode==='signin'?'signup':'signin');setMessage('')}}>{mode==='signin'?'New here? Create an account':'Already have an account? Sign in'}</button></form></section></main>
}

function Scout({ session }) {
  const [household, setHousehold] = useState(null), [listings, setListings] = useState([]), [loading, setLoading] = useState(true), [view, setView] = useState('overview'), [modal, setModal] = useState(false), [selected, setSelected] = useState([]), [toast, setToast] = useState('')
  async function load() {
    setLoading(true)
    const { data: memberships } = await supabase.from('household_members').select('household_id, households(*)').limit(1)
    const home = memberships?.[0]?.households || null; setHousehold(home)
    if (home) { const { data } = await supabase.from('listings').select('*').eq('household_id', home.id).order('created_at', { ascending: false }); setListings(data || []) }
    setLoading(false)
  }
  useEffect(() => { load() }, [])
  useEffect(() => {
    if (!household) return
    const channel = supabase.channel(`listings:${household.id}`).on('postgres_changes', { event:'*', schema:'public', table:'listings', filter:`household_id=eq.${household.id}` }, load).subscribe()
    return () => supabase.removeChannel(channel)
  }, [household?.id])
  function notify(text){setToast(text);setTimeout(()=>setToast(''),2600)}
  if (loading) return <FullLoader />
  if (!household) return <HouseholdStart onReady={load}/>
  return <div className="app-shell"><aside><div className="brand"><span className="brand-mark"><Home size={19}/></span><span>London Home<br/><b>Scout</b></span></div><nav>{[
    ['overview', Home, 'Overview'],['listings', ListFilter, 'Listings'],['compare', SlidersHorizontal, 'Compare'],['research', Search, 'Research'],['maps', Map, 'Map links']
  ].map(([id,Icon,label])=><button key={id} className={view===id?'active':''} onClick={()=>setView(id)}><Icon size={18}/>{label}{id==='compare'&&selected.length>0?<i>{selected.length}</i>:null}</button>)}</nav><div className="aside-foot"><div className="workspace-chip"><Users size={15}/><span><small>Shared search</small>{household.name}</span></div><button onClick={()=>supabase.auth.signOut()}><LogOut size={17}/> Sign out</button></div></aside><main className="main"><header><div><p className="eyebrow">Shared London shortlist</p><h1>{view === 'overview' ? 'Good morning—let’s narrow it down.' : ({listings:'All listings',compare:'Side-by-side comparison',research:'Research notebook',maps:'Journey links'})[view]}</h1></div><button className="primary" onClick={()=>setModal(true)}><Plus size={17}/> Add Rightmove listing</button></header>{view==='overview'&&<Overview household={household} listings={listings} onView={setView} onSelect={setSelected} notify={notify}/>} {view==='listings'&&<Listings listings={listings} selected={selected} setSelected={setSelected} reload={load} notify={notify}/>} {view==='compare'&&<Compare listings={listings.filter(x=>selected.includes(x.id))}/>} {view==='research'&&<Research listings={listings}/>} {view==='maps'&&<Maps listings={listings}/>}<footer>Private shared workspace · Routes should be checked before committing to a viewing.</footer></main>{modal&&<ImportModal household={household} session={session} onClose={()=>setModal(false)} onSaved={()=>{setModal(false);load();notify('Listing added to the shared shortlist')}}/>}{toast&&<div className="toast"><Check size={16}/>{toast}</div>}</div>
}

function HouseholdStart({ onReady }) {
  const [tab,setTab]=useState('create'),[name,setName]=useState('Our London search'),[code,setCode]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false)
  async function submit(e){e.preventDefault();setBusy(true);setMessage('');const {error}=tab==='create'?await supabase.rpc('create_household',{household_name:name}):await supabase.rpc('join_household',{code_input:code.trim().toUpperCase()});setBusy(false);if(error)setMessage(error.message);else onReady()}
  return <main className="center-page"><form className="setup-card" onSubmit={submit}><div className="brand-mark"><Users size={22}/></div><p className="eyebrow">One last step</p><h1>{tab==='create'?'Create a shared search':'Join your friend’s search'}</h1><div className="tabs"><button type="button" className={tab==='create'?'active':''} onClick={()=>setTab('create')}>Create</button><button type="button" className={tab==='join'?'active':''} onClick={()=>setTab('join')}>Join with code</button></div>{tab==='create'?<label>Workspace name<input value={name} onChange={e=>setName(e.target.value)} required maxLength="60"/></label>:<label>Invite code<input value={code} onChange={e=>setCode(e.target.value)} required placeholder="e.g. K7M4-P2Q9"/></label>}{message&&<div className="form-message"><CircleAlert size={16}/>{message}</div>}<button className="primary wide" disabled={busy}>{busy?<Loader2 className="spin" size={17}/>:tab==='create'?'Create private search':'Join shared search'}</button></form></main>
}

function Overview({ household, listings, onView, onSelect, notify }) {
  const viable=listings.filter(x=>x.status!=='Rejected'), viewed=listings.filter(x=>x.status==='Viewed').length, best=[...viable].filter(x=>score(x)!==null).sort((a,b)=>score(a)-score(b))[0]
  return <><section className="invite-strip"><div><Users size={18}/><span><small>Invite your housemate</small><b>Share this private workspace code</b></span></div><button onClick={()=>navigator.clipboard.writeText(household.invite_code).then(()=>notify('Invite code copied'))}>{household.invite_code} <ClipboardPaste size={15}/></button></section><section className="stats"><article><small>Active homes</small><strong>{viable.length}</strong><span>{listings.length?`${listings.length} total saved`:'Start with one pasted listing'}</span></article><article><small>Viewings completed</small><strong>{viewed}</strong><span>{listings.filter(x=>x.status==='Viewing booked').length} currently booked</span></article><article className="accent"><small>Best balanced commute</small><strong>{best?best.title:'Not calculated'}</strong><span>{best?`Balance score ${score(best)}`:'Enrich a listing to compare'}</span></article></section><section className="section-head"><div><p className="eyebrow">Current shortlist</p><h2>Homes worth discussing</h2></div><button className="text-button" onClick={()=>onView('listings')}>See all <ChevronRight size={16}/></button></section>{listings.length?<div className="cards">{viable.slice(0,3).map(item=><PropertyCard key={item.id} item={item} onCompare={()=>{onSelect(old=>old.includes(item.id)?old:[...old,item.id]);onView('compare')}}/>)}</div>:<Empty title="Your shortlist is empty" text="Paste a Rightmove listing and the importer will fill the fields it can recognise."/>}<section className="journey-strip"><div><TrainFront size={23}/><span><small>Decision rule</small><b>Compare ordinary weekday journeys—not just distance on a map.</b></span></div>{DESTINATIONS.map(d=><span className={`dot ${d.tone}`} key={d.key}>{d.label}</span>)}</section></>
}
function PropertyCard({item,onCompare}) { return <article className="property-card"><div className="card-top"><span className={`status ${item.status.toLowerCase().replaceAll(' ','-')}`}>{item.status}</span><span className="score">{score(item)?`Balance ${score(item)}`:'Needs routes'}</span></div><h3>{item.title}</h3><p className="address"><MapPin size={15}/>{[item.address,item.postcode].filter(Boolean).join(', ')||'Address needs checking'}</p><div className="price"><strong>{money(item.rent_pcm)}</strong><span>/ month</span></div><div className="facts"><span>{item.bedrooms||'—'} bed</span><span>{item.bathrooms||'—'} bath</span><span>{item.floor||'Floor ?'}</span></div><div className="commutes">{DESTINATIONS.map(d=><div key={d.key}><span className={`route-icon ${d.tone}`}><TrainFront size={14}/></span><small>{d.key==='imperial'?'Imperial':d.key==='guys'?"Guy's":'Church'}</small><b>{commuteValue(item,d.key)?`${commuteValue(item,d.key)} min`:'Check'}</b></div>)}</div><button className="card-action" onClick={onCompare}>Add to comparison <ChevronRight size={16}/></button></article> }

function Listings({listings,selected,setSelected,reload,notify}) {
  const [filter,setFilter]=useState('All')
  const shown=filter==='All'?listings:listings.filter(x=>x.status===filter)
  async function status(id,value){await supabase.from('listings').update({status:value}).eq('id',id);reload();notify('Status updated')}
  async function remove(id){if(!confirm('Delete this listing from the shared search?'))return;await supabase.from('listings').delete().eq('id',id);reload();notify('Listing deleted')}
  return <><div className="toolbar"><div className="filters"><ListFilter size={16}/>{['All',...STATUSES].map(x=><button key={x} className={filter===x?'active':''} onClick={()=>setFilter(x)}>{x}</button>)}</div><span>{shown.length} homes</span></div>{shown.length?<div className="table-wrap"><table><thead><tr><th>Compare</th><th>Home</th><th>Rent</th><th>Imperial</th><th>Guy’s</th><th>Church</th><th>Status</th><th></th></tr></thead><tbody>{shown.map(x=><tr key={x.id}><td><input type="checkbox" checked={selected.includes(x.id)} onChange={()=>setSelected(s=>s.includes(x.id)?s.filter(id=>id!==x.id):[...s,x.id].slice(-4))}/></td><td><b>{x.title}</b><small>{x.postcode||'Postcode missing'} · {x.bedrooms||'?'} bed</small></td><td><b>{money(x.rent_pcm)}</b><small>pcm</small></td>{DESTINATIONS.map(d=><td key={d.key}>{commuteValue(x,d.key)?`${commuteValue(x,d.key)} min`:'—'}</td>)}<td><select value={x.status} onChange={e=>status(x.id,e.target.value)}>{STATUSES.map(s=><option key={s}>{s}</option>)}</select></td><td><button className="icon-button danger" onClick={()=>remove(x.id)} aria-label="Delete"><Trash2 size={16}/></button></td></tr>)}</tbody></table></div>:<Empty title="No matching homes" text="Try another status or add a new listing."/>}</>
}
function Compare({listings}) {
  if(listings.length<2)return <Empty title="Choose at least two homes" text="Tick homes in Listings, then return here for a side-by-side view."/>
  const rows=[['Rent / month',x=>money(x.rent_pcm)],['Bedrooms',x=>x.bedrooms||'—'],['Bathrooms',x=>x.bathrooms||'—'],['Imperial',x=>commuteValue(x,'imperial')?`${commuteValue(x,'imperial')} min`:'Needs check'],["Guy's",x=>commuteValue(x,'guys')?`${commuteValue(x,'guys')} min`:'Needs check'],['Church',x=>commuteValue(x,'church')?`${commuteValue(x,'church')} min`:'Needs check'],['Commute fairness',x=>{const a=commuteValue(x,'imperial'),b=commuteValue(x,'guys');return a&&b?`${Math.abs(a-b)} min gap`:'—'}],['Floor',x=>x.floor||'Needs checking'],['Flooring',x=>x.flooring||'Needs checking'],['Building age',x=>x.building_age||'Needs checking'],['Council tax',x=>x.council_tax_band?`Band ${x.council_tax_band}`:'Needs checking'],['EPC',x=>x.epc_rating||'Needs checking'],['Lift',x=>x.lift?'Yes':'Not mentioned'],['Balcony',x=>x.balcony?'Yes':'Not mentioned']]
  return <div className="compare-grid"><div className="compare-head blank"></div>{listings.map(x=><div className="compare-head" key={x.id}><span className="status">{x.status}</span><h3>{x.title}</h3><small>{x.postcode}</small></div>)}{rows.map(([label,get])=><div className="compare-row" key={label}><b>{label}</b>{listings.map(x=><span key={x.id}>{get(x)}</span>)}</div>)}</div>
}
function Research({listings}) { return <>{listings.length?<div className="research-grid">{listings.map(x=><article className="research-card" key={x.id}><div><p className="eyebrow">{x.postcode||'Location pending'}</p><h3>{x.title}</h3></div><div className="research-section"><b>Building & listing</b><p>{x.research_notes||'No research notes yet. Add findings from the agent, building searches and local forums only when you can verify the source.'}</p></div><div className="tag-row"><span>{x.building_age||'Age unknown'}</span><span>{x.floor||'Floor unknown'}</span><span>{x.flooring||'Flooring unknown'}</span><span>{x.epc_rating?`EPC ${x.epc_rating}`:'EPC unknown'}</span></div><div className="research-section"><b>Nearby essentials</b>{x.nearby?.length?<ul>{x.nearby.slice(0,6).map((n,i)=><li key={i}>{n.name}<small>{n.type||''}{n.distance_m?` · ${n.distance_m}m`:''}</small></li>)}</ul>:<p>Use “Find routes & nearby places” during import, or open the map links.</p>}</div>{x.source_url&&<a className="source-link" href={x.source_url} target="_blank" rel="noreferrer">Original listing <ExternalLink size={14}/></a>}</article>)}</div>:<Empty title="No research records yet" text="Imported homes will appear here with unknown fields clearly labelled."/>}</> }
function Maps({listings}) { return <>{listings.length?<div className="map-list">{listings.map(x=><article key={x.id}><div><span className="map-pin"><MapPin size={18}/></span><span><b>{x.title}</b><small>{[x.address,x.postcode].filter(Boolean).join(', ')}</small></span></div><div className="map-actions">{DESTINATIONS.map(d=><a key={d.key} href={routeLink(x.postcode||x.address,d.postcode)} target="_blank" rel="noreferrer"><span className={`route-icon ${d.tone}`}><TrainFront size={14}/></span>{d.label}<strong>{commuteValue(x,d.key)?`${commuteValue(x,d.key)} min`:'Open route'}</strong><ExternalLink size={14}/></a>)}</div></article>)}</div>:<Empty title="No routes to show" text="Add a listing with an address or postcode first."/>}</> }
function Empty({title,text}) { return <div className="empty"><span><Building2 size={27}/></span><h2>{title}</h2><p>{text}</p></div> }

function ImportModal({household,session,onClose,onSaved}) {
  const [step,setStep]=useState(1),[text,setText]=useState(''),[url,setUrl]=useState(''),[draft,setDraft]=useState(blankDraft),[busy,setBusy]=useState(false),[error,setError]=useState('')
  function extract(){if(text.trim().length<30){setError('Paste more of the listing text so there is enough to extract.');return}setDraft(parseListing(text,url));setError('');setStep(2)}
  async function enrich(){setBusy(true);setError('');try{const response=await fetch('/api/enrich',{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${session.access_token}`},body:JSON.stringify({address:[draft.address,draft.postcode].filter(Boolean).join(', ')})});if(!response.ok)throw new Error('Automatic lookup is temporarily unavailable. You can still save and use the live map links.');const data=await response.json();setDraft(d=>({...d,nearby:data.nearby||[],commutes:data.commutes||{}}))}catch(e){setError(e.message)}finally{setBusy(false)}}
  async function save(){setBusy(true);setError('');const payload={...draft,household_id:household.id,created_by:session.user.id,rent_pcm:draft.rent_pcm?Number(draft.rent_pcm):null,bedrooms:draft.bedrooms?Number(draft.bedrooms):null,bathrooms:draft.bathrooms?Number(draft.bathrooms):null,deposit:draft.deposit?Number(draft.deposit):null,size_sqft:draft.size_sqft?Number(draft.size_sqft):null};const {error:e}=await supabase.from('listings').insert(payload);setBusy(false);if(e)setError(e.message);else onSaved()}
  const fields=[['title','Listing title'],['address','Address'],['postcode','Postcode'],['rent_pcm','Rent per month (£)','number'],['bedrooms','Bedrooms','number'],['bathrooms','Bathrooms','number'],['deposit','Deposit (£)','number'],['available_from','Available from'],['furnished','Furnishing'],['council_tax_band','Council-tax band'],['epc_rating','EPC rating'],['floor','Floor'],['building_age','Building age / year'],['flooring','Flooring'],['size_sqft','Size (sq ft)','number']]
  return <div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&onClose()}><section className="modal"><button className="modal-close" onClick={onClose}><X/></button><div className="modal-head"><div className="brand-mark"><ClipboardPaste size={20}/></div><div><p className="eyebrow">Quick Import</p><h2>{step===1?'Paste the Rightmove listing':step===2?'Review extracted details':'Ready to save'}</h2></div></div><div className="steps"><span className={step>=1?'active':''}>1 Paste</span><i></i><span className={step>=2?'active':''}>2 Review</span><i></i><span className={step>=3?'active':''}>3 Enrich</span></div>{step===1&&<div className="modal-body"><label>Rightmove link <span>optional</span><input value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://www.rightmove.co.uk/properties/…"/></label><label>Copied listing text<textarea rows="12" value={text} onChange={e=>setText(e.target.value)} placeholder="Paste the full visible listing text here…"/></label><div className="privacy-inline"><CircleAlert size={16}/><span>The text is parsed in your browser and saved only when you press Save. Remove agent names or phone numbers if you do not need them.</span></div></div>}{step===2&&<div className="modal-body"><div className="missing-box"><Sparkles size={18}/><div><b>{draft.missing_fields.length?`${draft.missing_fields.length} details need checking`:'All key fields were found'}</b><p>{draft.missing_fields.length?draft.missing_fields.join(' · '):'Review the result before continuing.'}</p></div></div><div className="form-grid">{fields.map(([key,label,type])=><label key={key}>{label}<input type={type||'text'} value={draft[key]??''} onChange={e=>setDraft({...draft,[key]:e.target.value})}/></label>)}</div><div className="checks"><label><input type="checkbox" checked={draft.lift} onChange={e=>setDraft({...draft,lift:e.target.checked})}/> Lift mentioned</label><label><input type="checkbox" checked={draft.balcony} onChange={e=>setDraft({...draft,balcony:e.target.checked})}/> Balcony mentioned</label></div><label>Shared notes<textarea rows="3" value={draft.notes} onChange={e=>setDraft({...draft,notes:e.target.value})} placeholder="Questions for the agent, concerns, viewing notes…"/></label></div>}{step===3&&<div className="modal-body"><div className="enrich-card"><span><MapPin size={22}/></span><div><h3>Routes and nearby essentials</h3><p>Look up public-transport estimates plus nearby supermarkets and Asian grocery shops from the extracted address.</p><button className="secondary" onClick={enrich} disabled={busy||(!draft.postcode&&!draft.address)}>{busy?<Loader2 className="spin" size={16}/>:<Sparkles size={16}/>} Find routes & nearby places</button></div></div><div className="enrich-results"><div><b>Journeys</b>{DESTINATIONS.map(d=><span key={d.key}>{d.label}<strong>{commuteValue(draft,d.key)?`${commuteValue(draft,d.key)} min`:'Not calculated'}</strong></span>)}</div><div><b>Nearby</b>{draft.nearby?.length?draft.nearby.slice(0,5).map((n,i)=><span key={i}>{n.name}<strong>{n.distance_m?`${n.distance_m} m`:n.type}</strong></span>):<p>No nearby results loaded yet.</p>}</div></div></div>}{error&&<div className="form-message"><CircleAlert size={16}/>{error}</div>}<div className="modal-actions"><button className="secondary" onClick={step===1?onClose:()=>setStep(step-1)}>{step===1?'Cancel':'Back'}</button>{step===1?<button className="primary" onClick={extract}>Extract property details <Sparkles size={16}/></button>:step===2?<button className="primary" onClick={()=>setStep(3)}>Continue to enrichment <ChevronRight size={16}/></button>:<button className="primary" onClick={save} disabled={busy}>{busy?<Loader2 className="spin" size={16}/>:<Check size={16}/>} Save to shared shortlist</button>}</div></section></div>
}
