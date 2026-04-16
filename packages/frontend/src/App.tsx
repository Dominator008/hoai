import { useState, useEffect, useRef } from 'react'
import axios from 'axios'
import MapComponent from './components/Map'
import { registerPasskey } from './utils/auth'
import { Shield, TrendingUp, Target, ChevronRight, ChevronDown, Swords, Globe, Newspaper, Volume2, VolumeX, AlertOctagon, ArrowLeftRight, Flag } from 'lucide-react'

const API_BASE = "http://localhost:3001/api"
const BGM_URL = "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3"; 

function App() {
  const [gameState, setGameState] = useState<any>({ countries: [], provinces: {}, battles: {}, events: [], trades: [] })
  const [user, setUser] = useState<any>(null)
  const [observer, setObserver] = useState<string>("GOD_MODE")
  const [selectedProvinceId, setSelectedProvinceId] = useState<string | null>(null)
  const [selectedUnitId, setSelectedUnitId] = useState<number | null>(null)
  const [selectedBattleId, setSelectedBattleId] = useState<string | null>(null)
  const [selectedCountry, setSelectedCountry] = useState<string | null>(null)
  const [muted, setMuted] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const audioRef = useRef<HTMLAudioElement>(null)
  const autoFocusedBattleRef = useRef(false)

  const fetchState = async () => {
    try {
      const res = await axios.get(`${API_BASE}/state?observer=${observer}`)
      console.log("Strategic State Received:", { 
        unitCount: (res.data.countries || []).reduce((acc: number, c: any) => acc + (c.units?.length || 0), 0),
        firstUnit: res.data.countries?.[0]?.units?.[0]
      });
      setGameState({
        countries: res.data.countries || [],
        provinces: res.data.provinces || {},
        battles: res.data.battles || {},
        events: res.data.events || [],
        trades: res.data.trades || []
      })
      setError(null)
    } catch (e: any) {
      console.error("SIA Connection Failure:", e);
      setError(e.message)
    }
  }

  useEffect(() => {
    fetchState()
    const interval = setInterval(fetchState, 2000) 
    return () => clearInterval(interval)
  }, [observer])

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = 0.3;
      if (!muted) {
        audioRef.current.play().catch(() => {});
      } else {
        audioRef.current.pause();
      }
    }
  }, [muted])

  useEffect(() => {
    if (muted) return;
    const resumeAudio = () => {
      audioRef.current?.play().catch(() => {});
    };
    window.addEventListener('pointerdown', resumeAudio, { once: true })
    return () => window.removeEventListener('pointerdown', resumeAudio)
  }, [muted])

  const handleRegister = async () => {
    try {
      const reg = await registerPasskey("Human Commander")
      setUser(reg)
    } catch (e) {
      console.error("Auth Failure:", e)
    }
  }

  if (error) {
    return (
      <div className="w-screen h-screen bg-slate-950 flex flex-col items-center justify-center text-white font-mono p-10">
        <AlertOctagon className="w-16 h-16 text-red-500 mb-6 animate-pulse" />
        <h1 className="text-2xl font-black mb-2 uppercase">Command Link Severed</h1>
        <p className="text-slate-500 max-w-md text-center text-sm">{error}</p>
        <button onClick={() => window.location.reload()} className="mt-8 px-10 py-3 bg-blue-600 rounded-xl font-black uppercase text-xs">Re-Initialize Link</button>
      </div>
    );
  }

  const countries = [...(gameState.countries || [])].sort((a: any, b: any) => {
    const hasUnitsA = (a.units?.length || 0) > 0 ? 0 : 1;
    const hasUnitsB = (b.units?.length || 0) > 0 ? 0 : 1;
    if (hasUnitsA !== hasUnitsB) return hasUnitsA - hasUnitsB;
    return a.name.localeCompare(b.name);
  });
  const provinces = gameState.provinces || {};
  const battles = gameState.battles || {};
  const events = gameState.events || [];
  const trades = gameState.trades || [];
  const effectiveBattleId = selectedBattleId ?? (selectedProvinceId && battles[selectedProvinceId] ? selectedProvinceId : null);

  const selectedProvData = selectedProvinceId
    ? (provinces[selectedProvinceId]
        ?? (selectedProvinceId.startsWith('GEO_')
            ? { name: selectedProvinceId.replace('GEO_', ''), owner: 'NEUTRAL', type: 'TERRITORY' }
            : null))
    : null;

  const selectedUnitData = selectedUnitId !== null ?
    countries.flatMap((c: any) => (c.units || []).map((u: any) => ({ ...u, country: c.name }))).find((u: any) => u.id === selectedUnitId) : null;

  const selectedBattleData = effectiveBattleId !== null ? battles[effectiveBattleId] : null;

  useEffect(() => {
    if (autoFocusedBattleRef.current) return;
    const firstBattleId = Object.keys(battles)[0];
    if (!firstBattleId) return;
    autoFocusedBattleRef.current = true;
    setSelectedBattleId(firstBattleId);
    setSelectedProvinceId(null);
    setSelectedUnitId(null);
  }, [battles]);

  return (
    <div className="w-full h-full bg-slate-950 text-slate-100 p-6 font-mono flex flex-col overflow-hidden">
      <audio ref={audioRef} src={BGM_URL} loop autoPlay />

      <header className="flex justify-between items-center mb-6 shrink-0 bg-slate-900/50 p-4 rounded-2xl border border-slate-800">
        <div className="flex items-center gap-4">
          <div className="bg-blue-600 p-2 rounded-xl shadow-[0_0_20px_rgba(37,99,235,0.4)]">
            <Shield className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-black tracking-tighter italic uppercase">HOI Agents</h1>
            <div className="text-[10px] text-slate-500 uppercase tracking-widest font-bold">Tactical Command v4.3</div>
          </div>
        </div>

        <div className="flex bg-slate-950 rounded-xl p-1 border border-slate-800">
          {["USA", "Germany", "Poland", "USSR", "China", "GOD_MODE"].map((mode) => (
            <button key={mode} onClick={() => setObserver(mode)} className={`px-4 py-1.5 rounded-lg text-[10px] font-black transition-all ${observer === mode ? 'bg-blue-600 text-white shadow-lg' : 'text-slate-500 hover:text-slate-300'}`}>
              {mode.replace('_', ' ')}
            </button>
          ))}
        </div>
        
        <div className="flex items-center gap-4">
          <button onClick={() => setMuted(!muted)} className={`p-2 rounded-xl border transition-all ${!muted ? 'bg-orange-500/20 border-orange-500 text-orange-500 shadow-lg' : 'bg-slate-950 border-slate-800 text-slate-600'}`}>
            {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5 animate-pulse" />}
          </button>
          <button onClick={handleRegister} className="bg-white text-slate-950 px-6 py-2 rounded-xl font-black text-xs uppercase tracking-tighter shadow-xl italic">{user ? `CMDR: ${user.user.name}` : 'Login'}</button>
        </div>
      </header>

      <div className="flex flex-row gap-6 flex-1 min-h-0 w-full overflow-hidden">
        <div className="flex flex-col gap-6 flex-1 min-w-0 h-full">
          <div className="flex-[2] min-h-0 bg-slate-900/20 rounded-[2rem] border border-slate-800 overflow-hidden shadow-2xl relative">
            <MapComponent 
              provinces={provinces} countries={countries} battles={battles}
              selectedProvinceId={selectedProvinceId} onProvinceSelect={(id) => { setSelectedProvinceId(id); setSelectedUnitId(null); setSelectedBattleId(null); }}
              selectedUnitId={selectedUnitId} onUnitSelect={(id) => { setSelectedUnitId(id); setSelectedProvinceId(null); setSelectedBattleId(null); }}
              selectedBattleId={selectedBattleId} onBattleSelect={(id) => { setSelectedBattleId(id); setSelectedProvinceId(null); setSelectedUnitId(null); }}
            />
          </div>
          
          <div className="flex-1 flex gap-6 min-h-0">
            <div className="flex-1 bg-slate-900/50 rounded-3xl border border-blue-500/20 overflow-hidden flex flex-col min-h-0 shadow-xl">
              <div className="flex items-center gap-2 p-4 bg-slate-900/80 border-b border-slate-800 shrink-0">
                <Newspaper className="w-4 h-4 text-orange-500 animate-pulse" />
                <span className="text-xs font-black uppercase tracking-widest text-slate-400">Global Strategic Dispatch</span>
              </div>
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {events.map((event: any, i: number) => (
                  <div key={i} className="bg-slate-950/50 p-4 rounded-2xl border border-slate-800">
                    <div className="flex justify-between items-start mb-2">
                      <h4 className="text-sm font-black text-orange-400 uppercase tracking-tighter italic">{event.title}</h4>
                      <span className="text-[8px] text-slate-600 font-mono">[{new Date(event.timestamp).toLocaleTimeString()}]</span>
                    </div>
                    <p className="text-[10px] text-slate-400 leading-relaxed italic">"{event.description}"</p>
                  </div>
                ))}
                {events.length === 0 && <div className="flex h-full items-center justify-center opacity-20 text-[10px] uppercase font-black font-sans tracking-[0.3em]">No Global Events Recorded</div>}
              </div>
            </div>

            <div className="w-[340px] bg-slate-900/50 rounded-3xl border border-purple-500/20 overflow-hidden flex flex-col min-h-0 shadow-xl shrink-0">
              <div className="flex items-center gap-2 p-4 bg-slate-900/80 border-b border-slate-800 shrink-0">
                <ArrowLeftRight className="w-4 h-4 text-purple-400 animate-pulse" />
                <span className="text-xs font-black uppercase tracking-widest text-slate-400">Trade Activity</span>
              </div>
              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {trades.map((t: any, i: number) => (
                  <div key={i} className="bg-slate-950/50 p-3 rounded-xl border border-slate-800">
                    <div className="flex justify-between items-center mb-1">
                      <span className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded ${t.type === 'DEX' ? 'bg-purple-500/20 text-purple-400' : t.type === 'LIQUIDITY' ? 'bg-amber-500/20 text-amber-400' : 'bg-cyan-500/20 text-cyan-400'}`}>{t.type === 'ATOMIC_SWAP' ? 'SWAP' : t.type === 'LIQUIDITY' ? 'LP' : t.type}</span>
                      <span className="text-[8px] text-slate-600 font-mono">[{new Date(t.timestamp).toLocaleTimeString()}]</span>
                    </div>
                    {t.type === 'DEX' ? (
                      <div className="text-[10px] text-slate-300">
                        <span className="font-black text-white">{t.from}</span>
                        <span className="text-slate-500"> sold </span>
                        <span className="font-black text-orange-400">{t.amountIn} {t.resourceIn}</span>
                        <span className="text-slate-500"> for </span>
                        <span className="font-black text-emerald-400">{t.amountOut} {t.resourceOut}</span>
                        {t.price && <span className="text-slate-600"> @{t.price}</span>}
                      </div>
                    ) : t.type === 'LIQUIDITY' ? (
                      <div className="text-[10px] text-slate-300">
                        <span className="font-black text-white">{t.from}</span>
                        <span className="text-slate-500"> added </span>
                        <span className="font-black text-amber-400">{t.amountA} {t.resourceA}</span>
                        <span className="text-slate-500"> + </span>
                        <span className="font-black text-amber-400">{t.amountB} {t.resourceB}</span>
                      </div>
                    ) : (
                      <div className="text-[10px] text-slate-300">
                        <span className="font-black text-white">{t.from}</span>
                        <span className="text-slate-500"> traded </span>
                        <span className="font-black text-orange-400">{t.amountGive} {t.resourceGive}</span>
                        <span className="text-slate-500"> with </span>
                        <span className="font-black text-white">{t.to}</span>
                        <span className="text-slate-500"> for </span>
                        <span className="font-black text-emerald-400">{t.amountGet} {t.resourceGet}</span>
                      </div>
                    )}
                  </div>
                ))}
                {trades.length === 0 && <div className="flex h-full items-center justify-center opacity-20 text-[10px] uppercase font-black font-sans tracking-[0.3em]">No Trades Yet</div>}
              </div>
            </div>
          </div>
        </div>

        <div className="w-[400px] flex flex-col gap-6 h-full shrink-0 overflow-hidden">
          <div className="bg-slate-900/80 p-6 rounded-3xl border border-blue-500/30 shadow-[0_0_30px_rgba(37,99,235,0.1)] space-y-4">
            {selectedUnitData ? (
              <div className="space-y-4">
                <div className="flex items-center gap-3 text-blue-400"><Target className="w-5 h-5" /><h3 className="font-black uppercase text-lg italic tracking-tight font-sans text-blue-400">Division Intel</h3></div>
                <div className="text-2xl font-black text-white uppercase italic tracking-tighter">{selectedUnitData.name || `${selectedUnitData.type}-${selectedUnitData.id}`}</div>
                <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-2">
                  <div className="flex justify-between text-[10px]"><span>CLASS</span><span className="font-black text-slate-300 uppercase">{selectedUnitData.type}</span></div>
                  <div className="flex justify-between text-[10px]"><span>COUNTRY</span><span className="font-black text-orange-300 uppercase">{selectedUnitData.country}</span></div>
                  <div className="flex justify-between text-[10px]"><span>LOCATION</span><span className="font-black text-white uppercase">{provinces[selectedUnitData.battleId || selectedUnitData.location]?.name}</span></div>
                  <div className="flex justify-between text-[10px] items-center"><span>STRENGTH</span><div className="flex items-center gap-2"><span className={`font-black uppercase ${selectedUnitData.strength > 80 ? 'text-emerald-400' : selectedUnitData.strength > 40 ? 'text-yellow-400' : 'text-red-400'}`}>{selectedUnitData.strength ?? '?'}</span><div className="w-16 bg-slate-900 h-1.5 rounded-full overflow-hidden"><div className={`h-full rounded-full transition-all ${selectedUnitData.strength > 80 ? 'bg-emerald-500' : selectedUnitData.strength > 40 ? 'bg-yellow-500' : 'bg-red-500'}`} style={{ width: `${Math.min(100, selectedUnitData.strength ?? 0)}%` }} /></div></div></div>
                  <div className="flex justify-between text-[10px]"><span>MISSION</span><span className="font-black text-blue-400 uppercase">{selectedUnitData.status === 'engaged' ? 'COMMITTED TO BATTLE' : (selectedUnitData.target ? 'ADVANCING' : 'FORTIFIED')}</span></div>
                  {selectedUnitData.battleId && battles[selectedUnitData.battleId] && (
                    <div className="flex justify-between text-[10px]"><span>BATTLE</span><span className="font-black text-red-400 uppercase">{provinces[selectedUnitData.battleId]?.name}</span></div>
                  )}
                </div>
              </div>
            ) : selectedBattleData ? (
              <div className="space-y-4">
                <div className="flex items-center gap-3 text-red-500"><Swords className="w-5 h-5 animate-bounce" /><h3 className="font-black uppercase text-xl italic text-red-500">Battle Intel</h3></div>
                <div className="text-2xl font-black text-white uppercase italic tracking-tighter">{provinces[effectiveBattleId!]?.name}</div>
                <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-4 font-black text-[10px]">
                  <div className="flex justify-between"><span>{selectedBattleData.attacker} (ATK)</span><span>{Math.floor(selectedBattleData.strengthAttacker)}%</span></div>
                  <div className="w-full bg-slate-900 h-1.5 rounded-full overflow-hidden"><div className="bg-red-500 h-full transition-all" style={{ width: `${selectedBattleData.strengthAttacker}%` }} /></div>
                  <div className="flex justify-between text-slate-500"><span>UNITS</span><span>{selectedBattleData.attackerCount || 0}</span></div>
                  <div className="flex justify-between"><span>{selectedBattleData.defender} (DEF)</span><span>{Math.floor(selectedBattleData.strengthDefender)}%</span></div>
                  <div className="w-full bg-slate-900 h-1.5 rounded-full overflow-hidden"><div className="bg-blue-500 h-full transition-all" style={{ width: `${selectedBattleData.strengthDefender}%` }} /></div>
                  <div className="flex justify-between text-slate-500"><span>UNITS</span><span>{selectedBattleData.defenderCount || 0}</span></div>
                </div>
              </div>
            ) : selectedProvData ? (
              <div className="space-y-4">
                <div className="flex items-center gap-3 text-emerald-400"><Globe className="w-5 h-5" /><h3 className="font-black uppercase text-lg italic tracking-tight font-sans text-emerald-400">Territory Intel</h3></div>
                <div className="text-2xl font-black text-white uppercase italic tracking-tighter">{selectedProvData.name}</div>
                <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-2">
                  <div className="flex justify-between text-[10px]"><span>OWNER</span><span className="font-black text-white uppercase">{selectedProvData.owner || 'NEUTRAL'}</span></div>
                  <div className="flex justify-between text-[10px]"><span>TYPE</span><span className="font-black text-emerald-400 uppercase">{selectedProvData.type || 'TERRITORY'}</span></div>
                  {selectedProvData.neighborCount > 0 && (
                    <div className="flex justify-between text-[10px]">
                      <span>{selectedProvData.type === 'SEA' ? 'SEA LINKS' : 'BORDERS'}</span>
                      <span className="font-black text-slate-300 uppercase">{selectedProvData.neighborCount} adjacent</span>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="py-10 text-center text-slate-600 italic text-xs border-2 border-dashed border-slate-800 rounded-3xl px-6 uppercase tracking-widest font-black opacity-50 font-sans leading-relaxed">Select Tactical Target.</div>
            )}
          </div>

          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            <div className="bg-slate-900/80 rounded-2xl border border-yellow-500/30 shrink-0">
              <div className="flex items-center gap-3 px-4 pt-3 pb-1">
                <Flag className="w-4 h-4 text-yellow-400" />
                <h3 className="font-black uppercase text-sm italic tracking-tight font-sans text-yellow-400">Country Intel</h3>
              </div>
              <div className="relative px-3 pb-3">
                <select
                  value={selectedCountry || ''}
                  onChange={(e) => setSelectedCountry(e.target.value || null)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-4 pr-8 py-2.5 text-xs font-black uppercase tracking-wider text-slate-300 appearance-none cursor-pointer focus:outline-none focus:border-yellow-500/50"
                >
                  <option value="">— Select Power —</option>
                  {countries.map((c: any) => (
                    <option key={c.name} value={c.name}>{c.name}{c.faction ? ` — ${c.faction}` : ''} ({(c.units || []).length} units)</option>
                  ))}
                </select>
                <ChevronDown className="absolute right-6 top-1/2 -translate-y-1/2 w-4 h-4 text-yellow-400 pointer-events-none" />
              </div>
            </div>
            {(() => {
              const c = countries.find((c: any) => c.name === selectedCountry);
              if (!c) return <div className="flex-1 flex items-center justify-center opacity-20 text-[10px] uppercase font-black tracking-[0.3em]">No Country Selected</div>;
              return (
                <div className="flex-1 overflow-y-auto mt-4 space-y-4 pr-1 scrollbar-hide">
                  <div className="grid grid-cols-3 gap-2 font-black text-[8px]">
                    <div className="bg-slate-950 p-2 rounded-xl border border-slate-800 text-orange-400">OIL: {c.resources?.OIL}</div>
                    <div className="bg-slate-950 p-2 rounded-xl border border-slate-800 text-gray-300">STL: {c.resources?.STEEL}</div>
                    <div className="bg-slate-950 p-2 rounded-xl border border-slate-800 text-green-400">MAN: {c.resources?.MANPOWER}</div>
                  </div>
                  <div className="space-y-2">
                    {(c.units || []).map((u: any) => (
                      <button key={u.id} onClick={() => { setSelectedUnitId(u.id); setSelectedProvinceId(null); setSelectedBattleId(null); }} className={`w-full flex items-center justify-between p-3 rounded-xl border transition-all ${selectedUnitId === u.id ? 'bg-blue-500/20 border-blue-600' : 'bg-slate-950/50 border-slate-800 hover:border-slate-600'}`}>
                        <div className="flex items-center gap-3 min-w-0"><div className={`w-2 h-2 rounded-full ${c.name === 'USA' ? 'bg-blue-500' : c.name === 'Germany' ? 'bg-red-500' : 'bg-green-500'}`} /><span className="text-[10px] font-black uppercase italic tracking-tighter truncate">{u.name || `${u.type}-${u.id}`}</span></div>
                        <ChevronRight className="w-3 h-3 text-slate-700" />
                      </button>
                    ))}
                    {(c.units || []).length === 0 && <div className="text-center text-slate-600 text-[10px] uppercase font-black py-4">No Units Deployed</div>}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      </div>
    </div>
  )
}

export default App
