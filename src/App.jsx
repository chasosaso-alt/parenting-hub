import { useState, useEffect, useCallback, useRef } from "react";
import { getConfig, setConfig, clearConfig, sha256, verifyAccess, fetchData, saveData } from "./storage";

const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 60 * 1000;
const SESSION_KEY = "parenting-pin-session";

const TABS = ["일정", "할일", "구매목록", "놀이장소", "울산준비"];
const EMOJI_MAP = { "일정":"📅", "할일":"✅", "구매목록":"🛒", "놀이장소":"🗺️", "울산준비":"🧳" };
const TAG_COLORS = {
  외출:"#FF8FAB", 병원:"#80CBC4", 교육:"#81D4FA", 기타:"#C5E1A5",
  위생:"#FFE082", 식품:"#A5D6A7", 장난감:"#FFAB91",
  공원:"#A5D6A7", 실내:"#80CBC4", 문화:"#CE93D8", 자연:"#80CBC4",
};
const getTagColor = t => TAG_COLORS[t] || "#ccc";

const PRIORITY_CONFIG = {
  high:   { label:"높음 🔴", color:"#FF6B6B", bg:"#FFF0F0", short:"높음" },
  medium: { label:"중간 🟡", color:"#FFA500", bg:"#FFF8EC", short:"중간" },
  low:    { label:"낮음 🟢", color:"#69C97A", bg:"#F0FFF4", short:"낮음" },
};

const DEFAULT_DATA = {
  events: [
    { id:"e1", date:"2026-05-10", time:"10:00", title:"소아과 예방접종", tag:"병원", done:false },
  ],
  todos: [
    { id:"t1", title:"어린이집 서류 제출", term:"short", priority:"high", done:false, memo:"" },
    { id:"t2", title:"돌잔치 장소 알아보기", term:"long", priority:"medium", done:false, memo:"6개월 후" },
  ],
  items: [
    { id:"i1", name:"기저귀 (M사이즈)", qty:"2팩", cat:"위생", done:false, urgent:true, link:"" },
  ],
  places: [
    { id:"p1", name:"서울어린이대공원", area:"서울 광진구", tag:"공원", memo:"입장 무료 🌸", visited:false, rating:0, link:"" },
  ],
};

// 울산 방문 준비물 초기값 (Firestore에 ulsan 필드가 없을 때만 사용)
const mk = (prefix, cat, names, withDone) => names.map((name,i)=>({ id:`${prefix}_${cat}_${i}`, cat, name, ...(withDone?{done:false}:{}) }));
const ULSAN_DEFAULT = {
  have: [
    ...mk("h","위생·세면",["가제수건","엉덩이 수건","샤워타월","아기 샴푸","로션 (몸)","쁘리마주 (얼굴)","살균소독제","욕조살균제","물티슈"]),
    ...mk("h","식사",["실리콘 식기","수저","식기세제"]),
    ...mk("h","놀이·외출",["장난감 다수","자석블록 (배송 완료)"]),
    ...mk("h","의류",["파카 1개"]),
    ...mk("h","수면·생활",["담요 (깔개/덮개)","옷세제"]),
    ...mk("h","기저귀·건강",["챔프 해열제","비판텐 연고","코뻥","체온계","기저귀 없음"]),
  ],
  bring: [
    ...mk("b","기본",["물병","치약칫솔","이유식 (이동 중 필요)","간식·과자","기저귀 낮밤"],true),
    ...mk("b","약 등",["알러지 피부연고 (라도맥스)","안연고","밴드","해열시트"],true),
    ...mk("b","의류",["윗도리 3개","런닝 2개","바지 3개","내복 3벌","신발 1켤레","양말 3켤레","모자 1개","목도리 1개","장갑 1개"],true),
  ],
};

// ── PIN 화면 ──────────────────────────────────────────────────────
function PinScreen({ onUnlock, verify, onReset }) {
  const [pin, setPin] = useState("");
  const [shake, setShake] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [lockedUntil, setLockedUntil] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const isLocked = lockedUntil && now < lockedUntil;
  const remainSec = isLocked ? Math.ceil((lockedUntil - now) / 1000) : 0;

  function pressKey(k) {
    if (isLocked || pin.length >= 4) return;
    const next = pin + k;
    setPin(next);
    if (next.length === 4) setTimeout(() => checkPin(next), 120);
  }
  function checkPin(p) {
    Promise.resolve(verify(p)).then(ok => {
      if (ok) { setSuccess(true); setTimeout(() => onUnlock(), 600); }
      else {
        const n = attempts + 1; setAttempts(n); setShake(true); setPin("");
        setTimeout(() => setShake(false), 500);
        if (n >= MAX_ATTEMPTS) { setLockedUntil(Date.now() + LOCKOUT_MS); setAttempts(0); }
      }
    });
  }
  function del() { if (!isLocked) setPin(p => p.slice(0, -1)); }
  const keys = ["1","2","3","4","5","6","7","8","9","","0","⌫"];

  return (
    <div style={{ minHeight:"100vh", background:"linear-gradient(160deg,#FFB7C5 0%,#FFCBA4 50%,#FFE4E1 100%)", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", fontFamily:"'Apple SD Gothic Neo','Noto Sans KR',sans-serif", padding:"0 24px", userSelect:"none" }}>
      <div style={{ marginBottom:40, textAlign:"center" }}>
        <div style={{ fontSize:72, marginBottom:6, animation:"bounce 2s ease-in-out infinite", filter:"drop-shadow(0 6px 16px rgba(255,150,150,0.35))" }}>🐻</div>
        <div style={{ fontSize:24, marginBottom:10 }}>🌸✨🍑✨🌸</div>
        <div style={{ color:"#7B4F5E", fontSize:22, fontWeight:800, letterSpacing:-0.5 }}>우리 아이 육아노트</div>
        <div style={{ color:"rgba(123,79,94,0.6)", fontSize:13, marginTop:6 }}>부부만의 아늑한 공간 🍑</div>
      </div>
      {isLocked ? (
        <div style={{ textAlign:"center", marginBottom:32 }}>
          <div style={{ fontSize:40, marginBottom:12 }}>🔒</div>
          <div style={{ color:"#D64F6A", fontWeight:700, fontSize:16 }}>잠시 잠겼어요</div>
          <div style={{ color:"rgba(123,79,94,0.6)", fontSize:13, marginTop:6 }}>{remainSec}초 후 다시 시도하세요</div>
        </div>
      ) : (
        <>
          <div style={{ display:"flex", gap:18, marginBottom:14, animation:shake?"shake 0.4s ease":"none" }}>
            {[0,1,2,3].map(i => (
              <div key={i} style={{ width:18, height:18, borderRadius:"50%", background:i<pin.length?(success?"#A8FF78":"#FF85A1"):"rgba(255,255,255,0.6)", border:`2px solid ${i<pin.length?(success?"#A8FF78":"#FF85A1"):"rgba(255,255,255,0.8)"}`, transition:"all 0.15s", transform:i<pin.length?"scale(1.2)":"scale(1)", boxShadow:i<pin.length?`0 0 12px ${success?"#A8FF78":"#FF85A1"}88`:"none" }} />
            ))}
          </div>
          <div style={{ height:22, marginBottom:28, textAlign:"center" }}>
            {attempts>0&&attempts<MAX_ATTEMPTS&&<div style={{ color:"#D64F6A", fontSize:13, fontWeight:600 }}>PIN이 틀렸어요 ({MAX_ATTEMPTS-attempts}번 남음)</div>}
            {attempts===0&&pin.length===0&&<div style={{ color:"rgba(123,79,94,0.6)", fontSize:13 }}>PIN 4자리를 입력하세요</div>}
          </div>
        </>
      )}
      <div style={{ display:"grid", gridTemplateColumns:"repeat(3,1fr)", gap:14, width:"100%", maxWidth:280, opacity:isLocked?0.3:1, pointerEvents:isLocked?"none":"auto" }}>
        {keys.map((k,idx) => k===""?<div key={idx}/>:(
          <button key={idx} onClick={()=>k==="⌫"?del():pressKey(k)} style={{ height:72, borderRadius:20, background:k==="⌫"?"rgba(255,133,161,0.3)":"rgba(255,255,255,0.55)", border:k==="⌫"?"1.5px solid rgba(255,133,161,0.5)":"1.5px solid rgba(255,255,255,0.8)", color:k==="⌫"?"#D64F6A":"#7B4F5E", fontSize:k==="⌫"?22:26, fontWeight:700, cursor:"pointer", backdropFilter:"blur(10px)", fontFamily:"inherit" }}
            onMouseDown={e=>e.currentTarget.style.transform="scale(0.92)"} onMouseUp={e=>e.currentTarget.style.transform="scale(1)"} onMouseLeave={e=>e.currentTarget.style.transform="scale(1)"}
          >{k}</button>
        ))}
      </div>
      <div style={{ marginTop:36, color:"rgba(123,79,94,0.4)", fontSize:12, textAlign:"center" }}>🔐 PIN을 5회 틀리면 1분간 잠깁니다</div>
      <button onClick={()=>{ if (window.confirm("이 기기의 설정(토큰·PIN)을 지우고 처음부터 다시 설정할까요? 저장소의 데이터는 지워지지 않아요.")) onReset(); }} style={{ marginTop:14, background:"none", border:"none", color:"rgba(123,79,94,0.55)", fontSize:12, textDecoration:"underline", cursor:"pointer", fontFamily:"inherit" }}>PIN을 잊었어요 (설정 다시 하기)</button>
      <style>{`@keyframes shake{0%,100%{transform:translateX(0)}20%{transform:translateX(-10px)}40%{transform:translateX(10px)}60%{transform:translateX(-8px)}80%{transform:translateX(8px)}} @keyframes bounce{0%,100%{transform:translateY(0) rotate(-5deg)}50%{transform:translateY(-12px) rotate(5deg)}}`}</style>
    </div>
  );
}

function SetupScreen({ onDone }) {
  const [token, setToken] = useState("");
  const [repo, setRepo] = useState("");
  const [pin, setPin] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    const r = repo.trim().replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/\/$/, "");
    if (!/^[\w.-]+\/[\w.-]+$/.test(r)) return setErr("저장소는 '아이디/저장소이름' 형식으로 적어주세요. 예: chasosaso-alt/parenting-data");
    if (!token.trim()) return setErr("토큰을 붙여넣어주세요.");
    if (!/^\d{4}$/.test(pin)) return setErr("PIN은 숫자 4자리로 정해주세요.");
    setBusy(true); setErr("");
    const cfg = { token: token.trim(), repo: r };
    const problem = await verifyAccess(cfg);
    if (problem) { setErr(problem); setBusy(false); return; }
    const pinHash = await sha256(pin);
    onDone({ ...cfg, pinHash });
  }
  const inp = { width:"100%", padding:"12px 14px", borderRadius:14, border:"1.5px solid #FFD6DF", fontSize:14, outline:"none", boxSizing:"border-box", fontFamily:"inherit", background:"#FFF8FA", color:"#7B4F5E" };
  const lab = { fontSize:11, fontWeight:700, color:"#C4A0AA", margin:"12px 0 4px", textAlign:"left" };
  return (
    <div style={{ minHeight:"100vh", display:"flex", alignItems:"center", justifyContent:"center", background:"linear-gradient(135deg,#FFB7C5,#FFCBA4)", fontFamily:"'Apple SD Gothic Neo','Noto Sans KR',sans-serif", padding:"24px 0" }}>
      <div style={{ background:"#fff", borderRadius:28, padding:"32px 26px", textAlign:"center", boxShadow:"0 20px 60px rgba(255,150,150,0.25)", maxWidth:340, width:"90%" }}>
        <div style={{ fontSize:60, animation:"bounce 2s ease-in-out infinite" }}>🐻</div>
        <div style={{ fontSize:20, fontWeight:800, color:"#7B4F5E", margin:"4px 0 4px" }}>우리 아이 육아노트</div>
        <div style={{ fontSize:13, color:"#C4A0AA", marginBottom:8 }}>이 기기에서 처음 한 번만 설정해요</div>
        {err && <div style={{ background:"#FFF0F0", color:"#FF6B6B", borderRadius:12, padding:"10px 14px", fontSize:12.5, margin:"10px 0", fontWeight:600, textAlign:"left" }}>{err}</div>}
        <div style={lab}>데이터 저장소 (비공개)</div>
        <input style={inp} placeholder="아이디/저장소이름" value={repo} onChange={e=>setRepo(e.target.value)} autoCapitalize="none" autoCorrect="off" />
        <div style={lab}>GitHub 토큰</div>
        <input style={inp} type="password" placeholder="github_pat_..." value={token} onChange={e=>setToken(e.target.value)} autoCapitalize="none" autoCorrect="off" />
        <div style={lab}>이 기기용 PIN 4자리</div>
        <input style={inp} type="password" inputMode="numeric" maxLength={4} placeholder="••••" value={pin} onChange={e=>setPin(e.target.value.replace(/\D/g,""))} />
        <button onClick={submit} disabled={busy} style={{ width:"100%", marginTop:20, padding:"14px 0", borderRadius:16, border:"none", background:"linear-gradient(135deg,#FFB7C5,#FFCBA4)", color:"#7B4F5E", fontSize:16, fontWeight:700, cursor:"pointer", opacity:busy?0.6:1, fontFamily:"inherit" }}>{busy?"확인 중...":"시작하기 🌸"}</button>
        <div style={{ fontSize:11, color:"#C4A0AA", marginTop:14, lineHeight:1.5 }}>토큰과 PIN은 이 기기의 브라우저에만 저장돼요.</div>
      </div>
      <style>{`@keyframes bounce{0%,100%{transform:translateY(0) rotate(-5deg)}50%{transform:translateY(-12px) rotate(5deg)}}`}</style>
    </div>
  );
}

export default function App() {
  const [cfg, setCfg] = useState(() => getConfig());
  const [unlocked, setUnlocked] = useState(() => { try { return sessionStorage.getItem(SESSION_KEY) === "true"; } catch { return false; } });

  function unlock() { try { sessionStorage.setItem(SESSION_KEY, "true"); } catch {} setUnlocked(true); }
  function lock() { try { sessionStorage.removeItem(SESSION_KEY); } catch {} setUnlocked(false); }
  function reset() { clearConfig(); lock(); setCfg(null); }

  if (!cfg || !cfg.pinHash) return <SetupScreen onDone={c => { setConfig(c); setCfg(c); unlock(); }} />;
  if (!unlocked) return <PinScreen onUnlock={unlock} verify={async p => (await sha256(p)) === cfg.pinHash} onReset={reset} />;
  return <ParentingHub cfg={cfg} onLock={lock} onReset={reset} />;
}

function ParentingHub({ cfg, onLock, onReset }) {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState("일정");
  const [filterTag, setFilterTag] = useState("전체");
  const [showAdd, setShowAdd] = useState(false);
  const [toast, setToast] = useState(null);
  const [syncStatus, setSyncStatus] = useState("syncing");
  const [errMsg, setErrMsg] = useState("");

  const dataRef = useRef(null);     // 화면에 보이는 최신 데이터
  const shaRef = useRef(null);      // 마지막으로 알고 있는 파일 버전
  const pending = useRef([]);       // 아직 GitHub에 저장 안 된 변경들
  const running = useRef(false);
  const gen = useRef(0);            // 내 변경이 생기면 증가 (오래된 pull 결과 버리기용)
  const authFailed = useRef(false);

  function showToast(msg) { setToast(msg); setTimeout(() => setToast(null), 2400); }
  const apply = useCallback(d => { if (d && !d.todos) d.todos = []; dataRef.current = d; setData(d); }, []);

  function handleErr(e) {
    if (e && e.auth) { if (!authFailed.current) { authFailed.current = true; alert("GitHub 토큰이 만료되었거나 권한이 없어요. 설정을 다시 해주세요."); onReset(); } }
    else {
      setSyncStatus("offline");
      setErrMsg(e && e.perm ? "토큰에 쓰기 권한이 없어요. 토큰의 Repository permissions → Contents를 'Read and write'로 바꾸고, 저장소가 parenting-data 하나만 선택돼 있는지 확인해주세요. (" + e.message + ")" : (e && e.message) || "알 수 없는 오류");
    }
  }

  const flush = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      while (pending.current.length) {
        const n = pending.current.length;
        try {
          shaRef.current = await saveData(cfg, dataRef.current, shaRef.current);
          pending.current.splice(0, n);
        } catch (e) {
          if (!e.conflict) throw e;
          // 상대가 먼저 저장함 → 최신본을 받아 내 변경을 그 위에 다시 적용
          const r = await fetchData(cfg);
          let m = r.missing ? dataRef.current : r.data;
          if (!r.missing) for (const u of pending.current) m = u(m);
          shaRef.current = r.missing ? null : r.sha;
          apply(m);
        }
      }
      setSyncStatus("synced"); setErrMsg("");
    } catch (e) { handleErr(e); }
    finally { running.current = false; }
  }, [cfg]);

  const pull = useCallback(async () => {
    if (running.current) return;
    if (pending.current.length) { flush(); return; }
    const g = gen.current;
    try {
      const r = await fetchData(cfg);
      if (g !== gen.current || running.current || pending.current.length) return;
      if (r.missing) {
        const first = JSON.parse(JSON.stringify(DEFAULT_DATA));
        shaRef.current = await saveData(cfg, first, null);
        apply(first);
      } else if (r.sha !== shaRef.current) {
        shaRef.current = r.sha; apply(r.data);
      }
      setSyncStatus("synced"); setErrMsg("");
    } catch (e) { handleErr(e); }
  }, [cfg, flush]);

  useEffect(() => {
    pull();
    const t = setInterval(() => { if (!document.hidden) pull(); }, 10000);
    const vis = () => { if (!document.hidden) pull(); };
    document.addEventListener("visibilitychange", vis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", vis); };
  }, [pull]);

  const mutate = useCallback(async (updater) => {
    if (!dataRef.current) return;
    gen.current++;
    setSyncStatus("syncing");
    pending.current.push(updater);
    apply(updater(dataRef.current));
    flush();
  }, [flush, apply]);

  if (!data) return <div style={{ minHeight:"100vh", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", background:"linear-gradient(135deg,#FFF0F5,#FFF5EE)", fontFamily:"'Apple SD Gothic Neo','Noto Sans KR',sans-serif", padding:"0 24px", textAlign:"center" }}><div style={{ fontSize:60, animation:"bounce 1s ease-in-out infinite" }}>🐻</div>{errMsg && <><div style={{ marginTop:16, color:"#D64F6A", fontSize:13, fontWeight:600, lineHeight:1.6, maxWidth:320, wordBreak:"keep-all" }}>데이터를 불러오지 못했어요<br/>{errMsg}</div><div style={{ display:"flex", gap:10, marginTop:16 }}><button onClick={()=>{setErrMsg("");pull();}} style={{ padding:"10px 18px", borderRadius:14, border:"none", background:"#FFE4E8", color:"#7B4F5E", fontWeight:700, cursor:"pointer", fontFamily:"inherit" }}>다시 시도</button><button onClick={onReset} style={{ padding:"10px 18px", borderRadius:14, border:"none", background:"linear-gradient(135deg,#FFB7C5,#FFCBA4)", color:"#7B4F5E", fontWeight:700, cursor:"pointer", fontFamily:"inherit" }}>설정 다시 하기</button></div></>}<style>{`@keyframes bounce{0%,100%{transform:translateY(0)}50%{transform:translateY(-12px)}}`}</style></div>;

  const todos = data.todos || [];
  const ulsan = data.ulsan || ULSAN_DEFAULT;
  const sortedEvents = [...data.events].sort((a,b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    return (a.date+(a.time||"")).localeCompare(b.date+(b.time||""));
  });
  const filteredEvents = filterTag==="전체"?sortedEvents:sortedEvents.filter(e=>e.tag===filterTag);
  const filteredItems = filterTag==="전체"?data.items:data.items.filter(i=>i.cat===filterTag);
  const filteredPlaces = filterTag==="전체"?data.places:data.places.filter(p=>p.tag===filterTag);
  const eventTags = ["전체",...new Set(data.events.map(e=>e.tag))];
  const itemCats = ["전체",...new Set(data.items.map(i=>i.cat))];
  const placeTags = ["전체",...new Set(data.places.map(p=>p.tag))];
  const tabAccent = tab==="일정"?"#FF85A1":tab==="할일"?"#B39DDB":tab==="구매목록"?"#80CBA4":tab==="울산준비"?"#FFB74D":"#CE93D8";

  return (
    <div style={{ minHeight:"100vh", background:"linear-gradient(135deg,#FFF0F5 0%,#FFF5EE 50%,#FFF9F0 100%)", fontFamily:"'Apple SD Gothic Neo','Noto Sans KR',sans-serif", paddingBottom:90 }}>
      <div style={{ position:"sticky", top:0, zIndex:100 }}>
      <div style={{ background:"linear-gradient(135deg,#FFB7C5,#FFCBA4)", padding:"24px 20px 14px", boxShadow:"0 4px 24px rgba(255,150,150,0.2)" }}>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <span style={{ fontSize:30, animation:"wobble 3s ease-in-out infinite", display:"inline-block" }}>🐻</span>
            <div>
              <div style={{ color:"#7B4F5E", fontSize:19, fontWeight:800, letterSpacing:-0.5 }}>우리 아이 육아노트</div>
              <div style={{ color:"rgba(123,79,94,0.7)", fontSize:11 }}>{cfg.repo} · 빌드 {typeof __BUILD__==="undefined"?"dev":__BUILD__}</div>
            </div>
          </div>
          <div style={{ display:"flex", gap:8, alignItems:"center" }}>
            <div style={{ display:"flex", alignItems:"center", gap:5, background:"rgba(255,255,255,0.45)", borderRadius:20, padding:"5px 10px" }}>
              <div style={{ width:7, height:7, borderRadius:"50%", background:syncStatus==="synced"?"#69C97A":syncStatus==="offline"?"#FF6B6B":"#FFD93D", transition:"all 0.3s" }} />
              <span style={{ color:"#7B4F5E", fontSize:11, fontWeight:600 }}>{syncStatus==="synced"?"동기화됨":syncStatus==="offline"?"연결 끊김":"저장중..."}</span>
            </div>
            <button onClick={onLock} style={{ background:"rgba(255,255,255,0.45)", border:"none", borderRadius:20, padding:"5px 12px", color:"#7B4F5E", fontSize:14, cursor:"pointer", fontWeight:600 }}>🔒</button>
          </div>
        </div>
        <div style={{ display:"flex", gap:8, marginTop:10, flexWrap:"wrap" }}>
          {[
            { icon:"📅", label:`일정 ${data.events.filter(e=>!e.done).length}개` },
            { icon:"✅", label:`할일 ${todos.filter(t=>!t.done).length}개` },
            { icon:"🛒", label:`구매 ${data.items.filter(i=>!i.done).length}건` },
            { icon:"📍", label:`장소 ${data.places.length}곳` },
            { icon:"🧳", label:`울산 ${ulsan.bring.filter(i=>!i.done).length}개 남음` },
          ].map(p=>(
            <div key={p.label} style={{ background:"rgba(255,255,255,0.45)", borderRadius:20, padding:"3px 10px", fontSize:11, color:"#7B4F5E", fontWeight:600 }}>{p.icon} {p.label}</div>
          ))}
        </div>
      </div>

      <div style={{ display:"flex", background:"#fff", borderBottom:"1px solid #FFE4E8", boxShadow:"0 2px 8px rgba(255,150,150,0.08)" }}>
        {TABS.map(t=>(
          <button key={t} onClick={()=>{setTab(t);setFilterTag("전체");setShowAdd(false);}} style={{ flex:1, minWidth:0, padding:"8px 0 9px", border:"none", background:"none", fontSize:11, fontWeight:tab===t?700:500, color:tab===t?tabAccent:"#C4A0AA", borderBottom:tab===t?`2.5px solid ${tabAccent}`:"2.5px solid transparent", cursor:"pointer", fontFamily:"inherit", transition:"all 0.2s" }}>
            <div style={{ fontSize:16, lineHeight:"20px" }}>{EMOJI_MAP[t]}</div><div style={{ whiteSpace:"nowrap" }}>{t}</div>
          </button>
        ))}
      </div>
      </div>

      <div style={{ padding:"18px 16px 0" }}>
        {tab==="일정" && <EventsTab events={data.events} filteredEvents={filteredEvents} tags={eventTags} filterTag={filterTag} setFilterTag={setFilterTag} mutate={mutate} showAdd={showAdd} setShowAdd={setShowAdd} showToast={showToast} />}
        {tab==="할일" && <TodosTab todos={todos} mutate={mutate} showAdd={showAdd} setShowAdd={setShowAdd} showToast={showToast} />}
        {tab==="구매목록" && <ItemsTab items={data.items} filteredItems={filteredItems} cats={itemCats} filterTag={filterTag} setFilterTag={setFilterTag} mutate={mutate} showAdd={showAdd} setShowAdd={setShowAdd} showToast={showToast} />}
        {tab==="울산준비" && <UlsanTab ulsan={ulsan} mutate={mutate} showToast={showToast} />}
        {tab==="놀이장소" && <PlacesTab places={data.places} filteredPlaces={filteredPlaces} tags={placeTags} filterTag={filterTag} setFilterTag={setFilterTag} mutate={mutate} showAdd={showAdd} setShowAdd={setShowAdd} showToast={showToast} />}
      </div>

      {!showAdd && tab!=="울산준비" && <button onClick={()=>setShowAdd(true)} style={{ position:"fixed", bottom:28, right:20, width:58, height:58, borderRadius:"50%", background:tab==="일정"?"linear-gradient(135deg,#FFB7C5,#FF85A1)":tab==="할일"?"linear-gradient(135deg,#CE93D8,#B39DDB)":tab==="구매목록"?"linear-gradient(135deg,#A5D6A7,#80CBC4)":"linear-gradient(135deg,#CE93D8,#B39DDB)", border:"none", color:"#fff", fontSize:30, cursor:"pointer", boxShadow:"0 6px 20px rgba(255,150,150,0.35)", display:"flex", alignItems:"center", justifyContent:"center", zIndex:200, transition:"transform 0.15s" }} onMouseOver={e=>e.currentTarget.style.transform="scale(1.1)"} onMouseOut={e=>e.currentTarget.style.transform="scale(1)"}>+</button>}
      {toast&&<div style={{ position:"fixed", bottom:92, left:"50%", transform:"translateX(-50%)", background:"#7B4F5E", color:"#fff", borderRadius:20, padding:"10px 22px", fontSize:13, fontWeight:600, zIndex:999, whiteSpace:"nowrap", animation:"fadeIn 0.2s", boxShadow:"0 4px 16px rgba(123,79,94,0.3)" }}>{toast}</div>}
      <style>{`@keyframes fadeIn{from{opacity:0;transform:translateX(-50%) translateY(8px)}to{opacity:1;transform:translateX(-50%) translateY(0)}} @keyframes slideUp{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:translateY(0)}} @keyframes wobble{0%,100%{transform:rotate(-5deg)}50%{transform:rotate(5deg)}}`}</style>
    </div>
  );
}

// ── 공통 UI ──────────────────────────────────────────────────────
function FilterBar({ tags, active, onSelect }) {
  return <div style={{ display:"flex", gap:8, overflowX:"auto", paddingBottom:4 }}>{tags.map(t=><button key={t} onClick={()=>onSelect(t)} style={{ padding:"6px 14px", borderRadius:20, border:"none", cursor:"pointer", background:active===t?"linear-gradient(135deg,#FFB7C5,#FFCBA4)":"#FFF0F3", color:active===t?"#7B4F5E":"#C4A0AA", fontWeight:active===t?700:500, fontSize:13, whiteSpace:"nowrap", fontFamily:"inherit", transition:"all 0.18s", boxShadow:active===t?"0 2px 8px rgba(255,150,150,0.25)":"none" }}>{t}</button>)}</div>;
}
function ProgressBar({ done, total, label, color }) {
  const pct = total===0?0:Math.round(done/total*100);
  return <div style={{ marginTop:14, background:"#fff", borderRadius:16, padding:"12px 16px", boxShadow:"0 2px 12px rgba(255,150,150,0.1)" }}><div style={{ display:"flex", justifyContent:"space-between", fontSize:12, color:"#C4A0AA", marginBottom:6 }}><span>{label}</span><span style={{ fontWeight:700, color }}>{done}/{total}</span></div><div style={{ background:"#FFE4E8", borderRadius:10, height:8 }}><div style={{ width:`${pct}%`, background:`linear-gradient(90deg,${color},${color}99)`, height:"100%", borderRadius:10, transition:"width 0.4s" }}/></div></div>;
}
function EmptyState({ msg, sub }) {
  return <div style={{ textAlign:"center", padding:"40px 0" }}><div style={{ fontSize:40, marginBottom:8 }}>🐾</div><div style={{ fontWeight:700, fontSize:15, color:"#D4B0BA" }}>{msg}</div><div style={{ fontSize:12, marginTop:4, color:"#C4A0AA" }}>{sub}</div></div>;
}
function Pill({ text, color }) {
  return <span style={{ marginLeft:6, background:color+"33", color, borderRadius:8, padding:"1px 8px", fontWeight:600, fontSize:11 }}>{text}</span>;
}
function DelBtn({ onClick }) {
  return <button onClick={onClick} style={{ background:"none", border:"none", cursor:"pointer", color:"#DDBBCC", fontSize:20, padding:2 }}>×</button>;
}
function EditBtn({ onClick, active }) {
  return <button onClick={onClick} style={{ background:active?"#FFE4E8":"none", border:"none", cursor:"pointer", fontSize:15, padding:"2px 4px", borderRadius:6, transition:"all 0.15s" }}>✏️</button>;
}
function FInput({ label, placeholder, value, onChange, type="text" }) {
  return <div style={{ marginBottom:10 }}><div style={{ fontSize:11, fontWeight:700, color:"#C4A0AA", marginBottom:4 }}>{label}</div><input type={type} placeholder={placeholder} value={value} onChange={e=>onChange(e.target.value)} style={{ width:"100%", padding:"10px 12px", borderRadius:12, border:"1.5px solid #FFD6DF", fontSize:14, outline:"none", boxSizing:"border-box", fontFamily:"inherit", background:"#FFF8FA", color:"#7B4F5E" }}/></div>;
}
function FSelect({ label, value, onChange, options }) {
  return <div style={{ marginBottom:10 }}><div style={{ fontSize:11, fontWeight:700, color:"#C4A0AA", marginBottom:4 }}>{label}</div><select value={value} onChange={e=>onChange(e.target.value)} style={{ width:"100%", padding:"10px 12px", borderRadius:12, border:"1.5px solid #FFD6DF", fontSize:14, outline:"none", boxSizing:"border-box", fontFamily:"inherit", background:"#FFF8FA", color:"#7B4F5E", cursor:"pointer" }}>{options.map(o=><option key={o.value||o} value={o.value||o}>{o.label||o}</option>)}</select></div>;
}
function ActionRow({ onCancel, onConfirm, accentColor="#FFB7C5", confirmLabel="추가하기" }) {
  return <div style={{ display:"flex", gap:10, marginTop:8 }}><button onClick={onCancel} style={{ flex:1, padding:"12px 0", borderRadius:14, border:"none", background:"#FFE4E8", color:"#C4A0AA", fontWeight:700, fontSize:14, cursor:"pointer", fontFamily:"inherit" }}>취소</button><button onClick={onConfirm} style={{ flex:1, padding:"12px 0", borderRadius:14, border:"none", background:`linear-gradient(135deg,${accentColor},${accentColor}cc)`, color:"#7B4F5E", fontWeight:700, fontSize:14, cursor:"pointer", fontFamily:"inherit", boxShadow:`0 4px 12px ${accentColor}55` }}>{confirmLabel}</button></div>;
}
function AddPanel({ title, children }) {
  return <div style={{ background:"#fff", borderRadius:24, padding:20, marginTop:16, boxShadow:"0 8px 32px rgba(255,150,150,0.15)", animation:"slideUp 0.22s ease", border:"1.5px solid #FFE4E8" }}><div style={{ fontWeight:800, fontSize:16, marginBottom:14, color:"#7B4F5E" }}>{title}</div>{children}</div>;
}

// 인라인 수정 패널 (카드 바로 아래)
function InlineEditPanel({ form, setForm, onCancel, onConfirm, accentColor="#FFB7C5" }) {
  return (
    <div style={{ background:"#FFF8FA", borderRadius:16, padding:"14px 16px", border:`1.5px solid ${accentColor}55`, animation:"slideUp 0.18s ease", marginTop:-4 }}>
      <FInput label="날짜" type="date" value={form.date} onChange={v=>setForm(f=>({...f,date:v}))} />
      <FInput label="시간 (선택)" type="time" value={form.time} onChange={v=>setForm(f=>({...f,time:v}))} />
      <FInput label="제목" placeholder="예: 소아과 방문" value={form.title} onChange={v=>setForm(f=>({...f,title:v}))} />
      <FSelect label="태그" value={form.tag} onChange={v=>setForm(f=>({...f,tag:v}))} options={["외출","병원","교육","기타"]} />
      <ActionRow accentColor={accentColor} onCancel={onCancel} onConfirm={onConfirm} confirmLabel="수정하기" />
    </div>
  );
}

function formatDate(d, t) {
  if (!d) return "";
  const dt = new Date(d+"T00:00:00");
  const day = `${dt.getMonth()+1}월 ${dt.getDate()}일 (${["일","월","화","수","목","금","토"][dt.getDay()]})`;
  return t ? `${day} ${t}` : day;
}

// ── 일정 탭 ──────────────────────────────────────────────────────
function EventsTab({ events, filteredEvents, tags, filterTag, setFilterTag, mutate, showAdd, setShowAdd, showToast }) {
  const blank = { date:"", title:"", time:"", tag:"외출" };
  const [addForm, setAddForm] = useState(blank);
  const [editId, setEditId] = useState(null);
  const [editForm, setEditForm] = useState(blank);

  function startEdit(ev) {
    if (editId === ev.id) { setEditId(null); return; }
    setEditForm({ date:ev.date, time:ev.time||"", title:ev.title, tag:ev.tag });
    setEditId(ev.id);
    setShowAdd(false);
  }

  function handleEditConfirm() {
    mutate(d=>({...d,events:d.events.map(e=>e.id===editId?{...e,...editForm}:e)}));
    showToast("일정 수정됨 ✏️");
    setEditId(null);
  }

  function handleAddConfirm() {
    if (!addForm.title||!addForm.date) return;
    mutate(d=>({...d,events:[...d.events,{...addForm,id:`e${Date.now()}`,done:false}]}));
    showToast("일정 추가됨 📅");
    setAddForm(blank); setShowAdd(false);
  }

  return <>
    <FilterBar tags={tags} active={filterTag} onSelect={setFilterTag} />
    <ProgressBar done={events.filter(e=>e.done).length} total={events.length} label="완료한 일정" color="#FF85A1" />
    <div style={{ display:"flex", flexDirection:"column", gap:10, marginTop:16 }}>
      {filteredEvents.map(ev=>(
        <div key={ev.id}>
          {/* 카드 */}
          <div style={{ background:ev.done?"#FFF5F7":"#fff", borderRadius:editId===ev.id?"18px 18px 0 0":18, padding:"14px 16px", boxShadow:"0 2px 12px rgba(255,150,150,0.08)", display:"flex", alignItems:"center", gap:12, opacity:ev.done?0.65:1, border:editId===ev.id?"1.5px solid #FFB7C5":"1px solid #FFE4E8", borderBottom:editId===ev.id?"none":"1px solid #FFE4E8", transition:"all 0.2s" }}>
            <button onClick={()=>mutate(d=>({...d,events:d.events.map(e=>e.id===ev.id?{...e,done:!e.done}:e)}))} style={{ width:26,height:26,borderRadius:"50%",border:`2px solid ${ev.done?"#FF85A1":"#FFD6DF"}`,background:ev.done?"#FF85A1":"transparent",cursor:"pointer",flexShrink:0,display:"flex",alignItems:"center",justifyContent:"center",color:"#fff",fontSize:14,transition:"all 0.2s" }}>{ev.done?"✓":""}</button>
            <div style={{ flex:1 }}>
              <div style={{ fontWeight:700, fontSize:15, textDecoration:ev.done?"line-through":"none", color:"#7B4F5E" }}>{ev.title}</div>
              <div style={{ fontSize:12, color:"#C4A0AA", marginTop:2 }}>{formatDate(ev.date,ev.time)}<Pill text={ev.tag} color={getTagColor(ev.tag)} /></div>
            </div>
            <EditBtn onClick={()=>startEdit(ev)} active={editId===ev.id} />
            <DelBtn onClick={()=>{mutate(d=>({...d,events:d.events.filter(e=>e.id!==ev.id)}));showToast("일정 삭제됨");if(editId===ev.id)setEditId(null);}} />
          </div>
          {/* 인라인 수정 폼 */}
          {editId===ev.id && (
            <InlineEditPanel
              form={editForm}
              setForm={setEditForm}
              onCancel={()=>setEditId(null)}
              onConfirm={handleEditConfirm}
              accentColor="#FFB7C5"
            />
          )}
        </div>
      ))}
      {filteredEvents.length===0&&<EmptyState msg="일정이 없어요" sub="+ 버튼으로 추가해보세요!" />}
    </div>

    {/* 하단 추가 폼 */}
    {showAdd&&<AddPanel title="📅 일정 추가">
      <FInput label="날짜" type="date" value={addForm.date} onChange={v=>setAddForm(f=>({...f,date:v}))} />
      <FInput label="시간 (선택)" type="time" value={addForm.time} onChange={v=>setAddForm(f=>({...f,time:v}))} />
      <FInput label="제목" placeholder="예: 소아과 방문" value={addForm.title} onChange={v=>setAddForm(f=>({...f,title:v}))} />
      <FSelect label="태그" value={addForm.tag} onChange={v=>setAddForm(f=>({...f,tag:v}))} options={["외출","병원","교육","기타"]} />
      <ActionRow accentColor="#FFB7C5" onCancel={()=>setShowAdd(false)} onConfirm={handleAddConfirm} confirmLabel="추가하기" />
    </AddPanel>}
  </>;
}

// ── 할 일 탭 ─────────────────────────────────────────────────────
function TodosTab({ todos, mutate, showAdd, setShowAdd, showToast }) {
  const blank = { title:"", term:"short", priority:"medium", memo:"" };
  const [form, setForm] = useState(blank);
  const [editId, setEditId] = useState(null);
  const [termFilter, setTermFilter] = useState("전체");
  const [dragIndex, setDragIndex] = useState(null);
  const [dragOverIndex, setDragOverIndex] = useState(null);
  const touchStartY = useRef(null);
  const touchStartIdx = useRef(null);
  const priorityOrder = { high:0, medium:1, low:2 };
  const filtered = termFilter==="전체"?todos:todos.filter(t=>t.term===termFilter);
  const doneCnt = todos.filter(t=>t.done).length;

  function startEdit(todo) {
    setForm({ title:todo.title, term:todo.term, priority:todo.priority, memo:todo.memo||"" });
    setEditId(todo.id); setShowAdd(true);
  }
  function handleConfirm() {
    if (!form.title) return;
    if (editId) { mutate(d=>({...d,todos:(d.todos||[]).map(t=>t.id===editId?{...t,...form}:t)})); showToast("할 일 수정됨 ✏️"); }
    else { mutate(d=>({...d,todos:[...(d.todos||[]),{...form,id:`td${Date.now()}`,done:false}]})); showToast("할 일 추가됨 ✅"); }
    setForm(blank); setEditId(null); setShowAdd(false);
  }
  function handleCancel() { setForm(blank); setEditId(null); setShowAdd(false); }
  function sortByPriority() {
    mutate(d=>({ ...d, todos:[...(d.todos||[])].sort((a,b)=>priorityOrder[a.priority]-priorityOrder[b.priority]) }));
    showToast("우선순위 순으로 정렬됐어요 🔴🟡🟢");
  }
  function handleDragStart(e,idx) { setDragIndex(idx); e.dataTransfer.effectAllowed="move"; }
  function handleDragOver(e,idx) { e.preventDefault(); setDragOverIndex(idx); }
  function handleDrop(e,idx) {
    e.preventDefault();
    if (dragIndex===null||dragIndex===idx) { setDragIndex(null); setDragOverIndex(null); return; }
    mutate(d=>{const arr=[...(d.todos||[])];const[moved]=arr.splice(dragIndex,1);arr.splice(idx,0,moved);return{...d,todos:arr};});
    setDragIndex(null); setDragOverIndex(null); showToast("순서 변경됨 ✅");
  }
  function handleDragEnd() { setDragIndex(null); setDragOverIndex(null); }
  function handleTouchStart(e,idx) { touchStartY.current=e.touches[0].clientY; touchStartIdx.current=idx; }
  function handleTouchEnd(e,idx) {
    if (touchStartIdx.current===null) return;
    const dy=e.changedTouches[0].clientY-touchStartY.current;
    const steps=Math.round(dy/80);
    if (steps!==0) {
      const newIdx=Math.max(0,Math.min(todos.length-1,touchStartIdx.current+steps));
      if (newIdx!==touchStartIdx.current) { mutate(d=>{const arr=[...(d.todos||[])];const[moved]=arr.splice(touchStartIdx.current,1);arr.splice(newIdx,0,moved);return{...d,todos:arr};}); showToast("순서 변경됨 ✅"); }
    }
    touchStartY.current=null; touchStartIdx.current=null;
  }

  const renderTodo = (todo, globalIdx) => {
    const pc = PRIORITY_CONFIG[todo.priority];
    return (
      <div key={todo.id} draggable onDragStart={e=>handleDragStart(e,globalIdx)} onDragOver={e=>handleDragOver(e,globalIdx)} onDrop={e=>handleDrop(e,globalIdx)} onDragEnd={handleDragEnd}
        style={{ background:todo.done?(todo.term==="short"?"#FAF5FF":"#F0FFFE"):"#fff", borderRadius:18, padding:"14px 16px", boxShadow:`0 2px 12px ${todo.term==="short"?"rgba(180,150,220,0.1)":"rgba(128,203,196,0.1)"}`, display:"flex", alignItems:"center", gap:10, opacity:dragIndex===globalIdx?0.4:todo.done?0.65:1, border:dragOverIndex===globalIdx&&dragIndex!==globalIdx?`2px dashed ${todo.term==="short"?"#B39DDB":"#80CBC4"}`:`1px solid ${pc.color}33`, borderLeft:`4px solid ${pc.color}`, transition:"all 0.15s" }}>
        <div onTouchStart={e=>handleTouchStart(e,globalIdx)} onTouchEnd={e=>handleTouchEnd(e,globalIdx)} style={{ color:"#D4B0BA", fontSize:18, cursor:"grab", flexShrink:0, touchAction:"none" }}>☰</div>
        <button onClick={()=>mutate(d=>({...d,todos:(d.todos||[]).map(t=>t.id===todo.id?{...t,done:!t.done}:t)}))} style={{ width:26,height:26,borderRadius:"50%",border:`2px solid ${todo.done?(todo.term==="short"?"#B39DDB":"#80CBC4"):"#E0D0F0"}`,background:todo.done?(todo.term==="short"?"#B39DDB":"#80CBC4"):"transparent",cursor:"pointer",flexShrink:0,display:"flex",alignItems:"center",justifyContent:"center",color:"#fff",fontSize:14 }}>{todo.done?"✓":""}</button>
        <div style={{ flex:1 }}>
          <div style={{ display:"flex", alignItems:"center", gap:6, flexWrap:"wrap" }}>
            <span style={{ fontWeight:700, fontSize:15, textDecoration:todo.done?"line-through":"none", color:"#7B4F5E" }}>{todo.title}</span>
            <span style={{ fontSize:11, background:pc.bg, color:pc.color, borderRadius:8, padding:"1px 8px", fontWeight:700 }}>{pc.short}</span>
          </div>
          {todo.memo&&<div style={{ fontSize:12, color:"#C4A0AA", marginTop:3 }}>{todo.memo}</div>}
        </div>
        <EditBtn onClick={()=>startEdit(todo)} />
        <DelBtn onClick={()=>{mutate(d=>({...d,todos:(d.todos||[]).filter(t=>t.id!==todo.id)}));showToast("할 일 삭제됨");}} />
      </div>
    );
  };

  return <>
    <div style={{ display:"flex", gap:8, alignItems:"center", justifyContent:"space-between", marginBottom:4 }}>
      <div style={{ display:"flex", gap:8 }}>
        {["전체","short","long"].map(v=>(
          <button key={v} onClick={()=>setTermFilter(v)} style={{ padding:"6px 14px", borderRadius:20, border:"none", cursor:"pointer", background:termFilter===v?"linear-gradient(135deg,#CE93D8,#B39DDB)":"#FFF0F3", color:termFilter===v?"#fff":"#C4A0AA", fontWeight:termFilter===v?700:500, fontSize:13, fontFamily:"inherit" }}>
            {v==="전체"?"전체":v==="short"?"📌 단기":"🗓️ 장기"}
          </button>
        ))}
      </div>
      <button onClick={sortByPriority} style={{ padding:"6px 12px", borderRadius:16, border:"1.5px solid #FFD6DF", background:"#FFF8FA", color:"#C4A0AA", fontSize:12, cursor:"pointer", fontFamily:"inherit", fontWeight:600, whiteSpace:"nowrap" }}>🔴 우선순위 정렬</button>
    </div>
    <ProgressBar done={doneCnt} total={todos.length} label="완료한 할 일" color="#B39DDB" />
    <div style={{ display:"flex", alignItems:"center", gap:6, marginTop:12, marginBottom:2, padding:"6px 12px", background:"#F8F0FF", borderRadius:12, fontSize:12, color:"#C4A0AA" }}>
      <span>☰</span><span>핸들을 드래그해서 순서를 바꿀 수 있어요</span>
    </div>
    {(termFilter==="전체"||termFilter==="short")&&(
      <div style={{ marginTop:16 }}>
        {termFilter==="전체"&&<div style={{ fontSize:13, fontWeight:700, color:"#B39DDB", marginBottom:8 }}>📌 단기 할 일 <span style={{ fontSize:11, color:"#C4A0AA", fontWeight:400 }}>곧 해야 할 것들</span></div>}
        <div style={{ display:"flex", flexDirection:"column", gap:10 }}>{filtered.filter(t=>t.term==="short").map((todo)=>renderTodo(todo,todos.findIndex(t=>t.id===todo.id)))}</div>
        {filtered.filter(t=>t.term==="short").length===0&&<div style={{ textAlign:"center", padding:"16px 0", color:"#C4A0AA", fontSize:13 }}>단기 할 일이 없어요 🌸</div>}
      </div>
    )}
    {(termFilter==="전체"||termFilter==="long")&&(
      <div style={{ marginTop:20 }}>
        {termFilter==="전체"&&<div style={{ fontSize:13, fontWeight:700, color:"#80CBC4", marginBottom:8 }}>🗓️ 장기 할 일 <span style={{ fontSize:11, color:"#C4A0AA", fontWeight:400 }}>나중에 할 것들</span></div>}
        <div style={{ display:"flex", flexDirection:"column", gap:10 }}>{filtered.filter(t=>t.term==="long").map((todo)=>renderTodo(todo,todos.findIndex(t=>t.id===todo.id)))}</div>
        {filtered.filter(t=>t.term==="long").length===0&&<div style={{ textAlign:"center", padding:"16px 0", color:"#C4A0AA", fontSize:13 }}>장기 할 일이 없어요 🌿</div>}
      </div>
    )}
    {showAdd&&<AddPanel title={editId?"✏️ 할 일 수정":"✅ 할 일 추가"}>
      <FInput label="할 일" placeholder="예: 어린이집 서류 제출" value={form.title} onChange={v=>setForm(f=>({...f,title:v}))} />
      <FSelect label="기간" value={form.term} onChange={v=>setForm(f=>({...f,term:v}))} options={[{value:"short",label:"📌 단기 (곧 해야 할 것)"},{value:"long",label:"🗓️ 장기 (나중에 할 것)"}]} />
      <FSelect label="우선순위" value={form.priority} onChange={v=>setForm(f=>({...f,priority:v}))} options={[{value:"high",label:"🔴 높음"},{value:"medium",label:"🟡 중간"},{value:"low",label:"🟢 낮음"}]} />
      <FInput label="메모 (선택)" placeholder="예: 마감일 5/15" value={form.memo} onChange={v=>setForm(f=>({...f,memo:v}))} />
      <ActionRow accentColor="#CE93D8" onCancel={handleCancel} onConfirm={handleConfirm} confirmLabel={editId?"수정하기":"추가하기"} />
    </AddPanel>}
  </>;
}

// ── 구매목록 탭 ──────────────────────────────────────────────────
function ItemsTab({ items, filteredItems, cats, filterTag, setFilterTag, mutate, showAdd, setShowAdd, showToast }) {
  const blank = { name:"", qty:"1개", cat:"위생", urgent:false, link:"" };
  const [form, setForm] = useState(blank);
  const [editId, setEditId] = useState(null);
  const [dragIndex, setDragIndex] = useState(null);
  const [dragOverIndex, setDragOverIndex] = useState(null);
  const isFiltered = filterTag!=="전체";
  const touchStartY = useRef(null);
  const touchStartIdx = useRef(null);

  function startEdit(item) { setForm({ name:item.name, qty:item.qty, cat:item.cat, urgent:item.urgent, link:item.link||"" }); setEditId(item.id); setShowAdd(true); }
  function handleConfirm() {
    if (!form.name) return;
    if (editId) { mutate(d=>({...d,items:d.items.map(i=>i.id===editId?{...i,...form}:i)})); showToast("항목 수정됨 ✏️"); }
    else { mutate(d=>({...d,items:[...d.items,{...form,id:`i${Date.now()}`,done:false}]})); showToast("구매항목 추가됨 🛒"); }
    setForm(blank); setEditId(null); setShowAdd(false);
  }
  function handleCancel() { setForm(blank); setEditId(null); setShowAdd(false); }
  function handleDragStart(e,idx) { setDragIndex(idx); e.dataTransfer.effectAllowed="move"; }
  function handleDragOver(e,idx) { e.preventDefault(); setDragOverIndex(idx); }
  function handleDrop(e,idx) {
    e.preventDefault();
    if (dragIndex===null||dragIndex===idx) { setDragIndex(null); setDragOverIndex(null); return; }
    mutate(d=>{const arr=[...d.items];const[moved]=arr.splice(dragIndex,1);arr.splice(idx,0,moved);return{...d,items:arr};});
    setDragIndex(null); setDragOverIndex(null); showToast("순서 변경됨 ✅");
  }
  function handleDragEnd() { setDragIndex(null); setDragOverIndex(null); }
  function handleTouchStart(e,idx) { touchStartY.current=e.touches[0].clientY; touchStartIdx.current=idx; }
  function handleTouchEnd(e,idx) {
    if (touchStartIdx.current===null) return;
    const dy=e.changedTouches[0].clientY-touchStartY.current;
    const steps=Math.round(dy/80);
    if (steps!==0) {
      const newIdx=Math.max(0,Math.min(items.length-1,touchStartIdx.current+steps));
      if (newIdx!==touchStartIdx.current) { mutate(d=>{const arr=[...d.items];const[moved]=arr.splice(touchStartIdx.current,1);arr.splice(newIdx,0,moved);return{...d,items:arr};}); showToast("순서 변경됨 ✅"); }
    }
    touchStartY.current=null; touchStartIdx.current=null;
  }

  return <>
    <FilterBar tags={cats} active={filterTag} onSelect={setFilterTag} />
    <ProgressBar done={items.filter(i=>i.done).length} total={items.length} label="구매 완료" color="#80CBC4" />
    {!isFiltered&&<div style={{ display:"flex", alignItems:"center", gap:6, marginTop:12, marginBottom:2, padding:"6px 12px", background:"#F0FFFE", borderRadius:12, fontSize:12, color:"#C4A0AA" }}><span>☰</span><span>핸들을 드래그해서 순서를 바꿀 수 있어요</span></div>}
    <div style={{ display:"flex", flexDirection:"column", gap:10, marginTop:12 }}>
      {filteredItems.map((item,idx)=>(
        <div key={item.id} draggable={!isFiltered} onDragStart={e=>handleDragStart(e,idx)} onDragOver={e=>handleDragOver(e,idx)} onDrop={e=>handleDrop(e,idx)} onDragEnd={handleDragEnd}
          style={{ background:item.done?"#F5FFFE":"#fff", borderRadius:18, padding:"14px 16px", boxShadow:"0 2px 12px rgba(150,220,200,0.1)", display:"flex", alignItems:"center", gap:12, opacity:dragIndex===idx?0.4:item.done?0.65:1, borderLeft:item.urgent&&!item.done?"4px solid #FF85A1":"4px solid transparent", border:dragOverIndex===idx&&dragIndex!==idx?"2px dashed #80CBC4":"1px solid #E0F5F2", transition:"all 0.15s", cursor:isFiltered?"default":"grab" }}>
          {!isFiltered&&<div onTouchStart={e=>handleTouchStart(e,idx)} onTouchEnd={e=>handleTouchEnd(e,idx)} style={{ color:"#D4B0BA", fontSize:18, cursor:"grab", flexShrink:0, touchAction:"none" }}>☰</div>}
          <button onClick={()=>mutate(d=>({...d,items:d.items.map(i=>i.id===item.id?{...i,done:!i.done}:i)}))} style={{ width:26,height:26,borderRadius:8,border:`2px solid ${item.done?"#80CBC4":"#B2DFDB"}`,background:item.done?"#80CBC4":"transparent",cursor:"pointer",flexShrink:0,display:"flex",alignItems:"center",justifyContent:"center",color:"#fff",fontSize:14 }}>{item.done?"✓":""}</button>
          <div style={{ flex:1 }}>
            <div style={{ display:"flex", alignItems:"center", gap:6 }}>
              <span style={{ fontWeight:700, fontSize:15, textDecoration:item.done?"line-through":"none", color:"#7B4F5E" }}>{item.name}</span>
              {item.urgent&&!item.done&&<span style={{ fontSize:10, background:"#FF85A1", color:"#fff", borderRadius:6, padding:"1px 6px", fontWeight:700 }}>급해요</span>}
            </div>
            <div style={{ fontSize:12, color:"#C4A0AA", marginTop:2 }}>{item.qty}<Pill text={item.cat} color={getTagColor(item.cat)} /></div>
            {item.link&&<a href={item.link} target="_blank" rel="noopener noreferrer" style={{ fontSize:12, color:"#FF85A1", textDecoration:"none", display:"inline-flex", alignItems:"center", gap:3, marginTop:5, background:"#FFF0F3", padding:"3px 10px", borderRadius:10, fontWeight:600 }}>🛍️ 구매 링크</a>}
          </div>
          <EditBtn onClick={()=>startEdit(item)} />
          <DelBtn onClick={()=>{mutate(d=>({...d,items:d.items.filter(i=>i.id!==item.id)}));showToast("항목 삭제됨");}} />
        </div>
      ))}
      {filteredItems.length===0&&<EmptyState msg="구매 항목이 없어요" sub="+ 버튼으로 추가해보세요!" />}
    </div>
    {showAdd&&<AddPanel title={editId?"✏️ 항목 수정":"🛒 구매 항목 추가"}>
      <FInput label="물품명" placeholder="예: 기저귀" value={form.name} onChange={v=>setForm(f=>({...f,name:v}))} />
      <FInput label="수량" placeholder="예: 2팩" value={form.qty} onChange={v=>setForm(f=>({...f,qty:v}))} />
      <FSelect label="카테고리" value={form.cat} onChange={v=>setForm(f=>({...f,cat:v}))} options={["위생","식품","장난감","외출","기타"]} />
      <FInput label="구매 링크 (선택)" placeholder="https://..." value={form.link} onChange={v=>setForm(f=>({...f,link:v}))} />
      <label style={{ display:"flex", alignItems:"center", gap:8, marginBottom:14, cursor:"pointer" }}>
        <input type="checkbox" checked={form.urgent} onChange={e=>setForm(f=>({...f,urgent:e.target.checked}))} />
        <span style={{ fontSize:13, color:"#FF85A1", fontWeight:600 }}>급해요 표시</span>
      </label>
      <ActionRow accentColor="#A5D6A7" onCancel={handleCancel} onConfirm={handleConfirm} confirmLabel={editId?"수정하기":"추가하기"} />
    </AddPanel>}
  </>;
}

// ── 울산 방문 준비물 탭 ───────────────────────────────────────────
// 이름 비교용: 괄호 내용, 수량(3개·2벌 등), 공백 제거
const normName = n => n.toLowerCase().replace(/\(.*?\)/g,"").replace(/\d+\s*(개|벌|켤레|장|팩|세트)?/g,"").replace(/[\s·.,-]/g,"");
const isSimilar = (a,b) => { const x=normName(a), y=normName(b); return x.length>=2 && y.length>=2 && (x===y || x.includes(y) || y.includes(x)); };

function UlsanTab({ ulsan, mutate, showToast }) {
  const ACCENT = "#FFB74D";
  const [form, setForm] = useState({ list:"bring", cat:"", name:"" });
  const [showForm, setShowForm] = useState(false);
  const [openBring, setOpenBring] = useState(true);
  const [openHave, setOpenHave] = useState(false);
  const [edit, setEdit] = useState(null); // { list, id, name, cat }
  const [showDup, setShowDup] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const exportRef = useRef(null);

  function buildText() {
    const group = (list, fmt) => [...new Set(list.map(i=>i.cat))].map(c => `■ ${c}\n` + list.filter(i=>i.cat===c).map(fmt).join("\n")).join("\n\n");
    const done = ulsan.bring.filter(i=>i.done).length;
    return `🧳 구로에서 가져갈 것 (${done}/${ulsan.bring.length})\n\n` + group(ulsan.bring, i=>`${i.done?"☑":"☐"} ${i.name}`)
      + `\n\n\n🏠 울산에 있는 것 (${ulsan.have.length})\n\n` + group(ulsan.have, i=>`- ${i.name}`);
  }
  async function copyText() {
    const text = buildText();
    try { await navigator.clipboard.writeText(text); showToast("복사됨 📋"); }
    catch {
      const el = exportRef.current;
      if (el) { el.focus(); el.select(); try { document.execCommand("copy"); showToast("복사됨 📋"); } catch { showToast("글을 길게 눌러 복사해주세요"); } }
    }
  }

  const bring = ulsan.bring, have = ulsan.have;
  const doneCnt = bring.filter(i=>i.done).length;
  const cats = l => [...new Set(l.map(i=>i.cat))];
  const allCats = [...new Set([...cats(bring), ...cats(have)])];

  const dupOfBring = i => have.filter(h=>isSimilar(i.name,h.name));
  const dupOfHave = i => bring.filter(b=>isSimilar(i.name,b.name));
  const dupPairs = bring.map(b=>({ b, hs:dupOfBring(b) })).filter(x=>x.hs.length);

  // 항상 최신 d.ulsan 기준으로 갱신 (필드가 없으면 초기값에서 시작)
  const upd = fn => mutate(d=>({ ...d, ulsan: fn(d.ulsan || ULSAN_DEFAULT) }));

  function toggle(id) { upd(u=>({ ...u, bring:u.bring.map(i=>i.id===id?{...i,done:!i.done}:i) })); }
  function remove(list, id) { upd(u=>({ ...u, [list]:u[list].filter(i=>i.id!==id) })); showToast("삭제됨 🗑️"); }
  function resetChecks() { upd(u=>({ ...u, bring:u.bring.map(i=>({...i,done:false})) })); showToast("체크 모두 해제 ↺"); }
  function startEdit(list, i) { setEdit(e => e && e.id===i.id ? null : { list, id:i.id, name:i.name, cat:i.cat }); }
  function saveEdit() {
    const name = edit.name.trim(), cat = edit.cat.trim() || "기타";
    if (!name) return;
    const { list, id } = edit;
    upd(u=>({ ...u, [list]:u[list].map(i=>i.id===id?{...i,name,cat}:i) }));
    showToast("수정됨 ✏️"); setEdit(null);
  }
  function add() {
    const name = form.name.trim(), cat = form.cat.trim() || "기타";
    if (!name) return;
    const other = form.list==="bring" ? have : bring;
    const hit = other.find(o=>isSimilar(name,o.name));
    const item = { id:`u${Date.now()}`, cat, name, ...(form.list==="bring"?{done:false}:{}) };
    upd(u=>({ ...u, [form.list]:[...u[form.list], item] }));
    showToast(hit ? `추가됨 · ${form.list==="bring"?"울산에":"가져갈 목록에"} '${hit.name}' 있어요 ⚠️` : (form.list==="bring"?"가져갈 것 추가됨 🧳":"울산에 있는 것 추가됨 🏠"));
    setForm(f=>({ ...f, name:"" }));
  }

  const card = { background:"#fff", borderRadius:16, padding:"10px 14px", boxShadow:"0 2px 12px rgba(255,150,150,0.1)" };
  const catHead = { fontSize:12, fontWeight:800, color:"#C4A0AA", margin:"16px 4px 6px" };
  const badge = { display:"inline-block", marginTop:3, background:"#FFF3E0", color:"#E08A00", borderRadius:8, padding:"1px 8px", fontSize:11, fontWeight:700 };
  const smallBtn = { border:"none", borderRadius:10, padding:"6px 12px", fontSize:12, fontWeight:700, cursor:"pointer", fontFamily:"inherit" };

  function editRow(i) {
    return (
      <div key={i.id} style={{ ...card, border:`1.5px solid ${ACCENT}66`, background:"#FFFBF3" }}>
        <FInput label="이름" value={edit.name} onChange={v=>setEdit(e=>({...e,name:v}))} />
        <FInput label="분류" value={edit.cat} onChange={v=>setEdit(e=>({...e,cat:v}))} />
        <div style={{ display:"flex", gap:8 }}>
          <button onClick={()=>setEdit(null)} style={{ ...smallBtn, flex:1, background:"#FFE4E8", color:"#C4A0AA" }}>취소</button>
          <button onClick={saveEdit} style={{ ...smallBtn, flex:1, background:ACCENT, color:"#fff" }}>저장</button>
        </div>
      </div>
    );
  }

  const Chevron = ({ open }) => <span style={{ color:"#E08A00", fontSize:13, fontWeight:700, whiteSpace:"nowrap", background:"#FFF3E0", borderRadius:10, padding:"2px 10px" }}>{open?"접기 ▲":"펼치기 ▼"}</span>;

  return <>
    <ProgressBar done={doneCnt} total={bring.length} label="🧳 구로에서 챙긴 짐" color={ACCENT} />

    {dupPairs.length>0 && (
      <div style={{ marginTop:12, background:"#FFF3E0", borderRadius:14, padding:"10px 14px" }}>
        <div onClick={()=>setShowDup(o=>!o)} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", cursor:"pointer", fontSize:13, fontWeight:700, color:"#C97B00" }}>
          <span>⚠️ 울산에 이미 있을 수 있는 항목 {dupPairs.length}개</span>
          <span style={{ fontSize:12 }}>{showDup?"닫기 ▲":"보기 ▼"}</span>
        </div>
        {showDup && <div style={{ marginTop:8, display:"flex", flexDirection:"column", gap:6 }}>
          {dupPairs.map(({b,hs})=>(
            <div key={b.id} style={{ fontSize:13, color:"#7B4F5E" }}>🧳 <b>{b.name}</b> ↔ 🏠 {hs.map(h=>h.name).join(", ")}</div>
          ))}
          <div style={{ fontSize:11, color:"#C4A0AA", marginTop:2 }}>이름이 비슷한 항목을 자동으로 찾은 거라, 실제로는 다른 물건일 수도 있어요.</div>
        </div>}
      </div>
    )}

    <div onClick={()=>setOpenBring(o=>!o)} style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap", marginTop:18, cursor:"pointer" }}>
      <span style={{ fontWeight:800, fontSize:15, color:"#7B4F5E" }}>🧳 구로에서 가져갈 것</span>
      <span style={{ fontSize:12, color:"#C4A0AA", fontWeight:600 }}>({doneCnt}/{bring.length})</span>
      <Chevron open={openBring} />
    </div>
    {openBring && <div style={{ marginTop:8 }}><button onClick={resetChecks} style={{ ...smallBtn, background:"#FFF0F3", color:"#C4A0AA" }}>체크 초기화</button></div>}
    {openBring && bring.length===0 && <EmptyState msg="가져갈 것이 없어요" sub="아래 + 항목 추가로 넣어보세요" />}
    {openBring && cats(bring).map(c=>(
      <div key={c}>
        <div style={catHead}>{c}</div>
        <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
          {bring.filter(i=>i.cat===c).map(i=> edit && edit.id===i.id ? editRow(i) : (
            <div key={i.id} style={{ ...card, display:"flex", alignItems:"center", gap:10, opacity:i.done?0.55:1 }}>
              <button onClick={()=>toggle(i.id)} style={{ width:24, height:24, borderRadius:8, border:`2px solid ${i.done?ACCENT:"#FFD6DF"}`, background:i.done?ACCENT:"#fff", color:"#fff", fontSize:14, cursor:"pointer", flexShrink:0, padding:0 }}>{i.done?"✓":""}</button>
              <div style={{ flex:1 }}>
                <div onClick={()=>toggle(i.id)} style={{ fontSize:14, color:"#7B4F5E", fontWeight:600, textDecoration:i.done?"line-through":"none", cursor:"pointer" }}>{i.name}</div>
                {dupOfBring(i).length>0 && <span style={badge}>🏠 울산에도 있음: {dupOfBring(i).map(h=>h.name).join(", ")}</span>}
              </div>
              <EditBtn onClick={()=>startEdit("bring", i)} />
              <DelBtn onClick={()=>remove("bring", i.id)} />
            </div>
          ))}
        </div>
      </div>
    ))}

    <div onClick={()=>setOpenHave(o=>!o)} style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap", marginTop:28, cursor:"pointer" }}>
      <span style={{ fontWeight:800, fontSize:15, color:"#7B4F5E" }}>🏠 울산에 있는 것</span>
      <span style={{ fontSize:12, color:"#C4A0AA", fontWeight:600 }}>({have.length})</span>
      <Chevron open={openHave} />
    </div>
    {openHave && cats(have).map(c=>(
      <div key={c}>
        <div style={catHead}>{c}</div>
        <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
          {have.filter(i=>i.cat===c).map(i=> edit && edit.id===i.id ? editRow(i) : (
            <div key={i.id} style={{ ...card, display:"flex", alignItems:"center", gap:10 }}>
              <div style={{ flex:1 }}>
                <div style={{ fontSize:14, color:"#7B4F5E", fontWeight:600 }}>{i.name}</div>
                {dupOfHave(i).length>0 && <span style={badge}>🧳 가져갈 목록에도 있음: {dupOfHave(i).map(b=>b.name).join(", ")}</span>}
              </div>
              <EditBtn onClick={()=>startEdit("have", i)} />
              <DelBtn onClick={()=>remove("have", i.id)} />
            </div>
          ))}
        </div>
      </div>
    ))}

    <button onClick={()=>setShowExport(o=>!o)} style={{ width:"100%", marginTop:14, padding:"12px 0", borderRadius:16, border:"none", background:"#FFF0F3", color:"#C4A0AA", fontWeight:700, fontSize:14, cursor:"pointer", fontFamily:"inherit" }}>{showExport?"내보내기 닫기 ▲":"📤 텍스트로 내보내기"}</button>
    {showExport && (
      <div style={{ marginTop:10, background:"#fff", borderRadius:16, padding:14, boxShadow:"0 2px 12px rgba(255,150,150,0.1)", border:"1.5px solid #FFE4E8" }}>
        <textarea ref={exportRef} readOnly value={buildText()} style={{ width:"100%", height:260, boxSizing:"border-box", border:"1.5px solid #FFD6DF", borderRadius:12, padding:10, fontSize:13, lineHeight:1.6, fontFamily:"inherit", color:"#7B4F5E", background:"#FFF8FA", resize:"vertical" }} />
        <button onClick={copyText} style={{ ...smallBtn, width:"100%", marginTop:10, padding:"12px 0", fontSize:14, background:ACCENT, color:"#fff" }}>📋 전체 복사</button>
      </div>
    )}

    {!showForm
      ? <button onClick={()=>setShowForm(true)} style={{ width:"100%", marginTop:24, padding:"14px 0", borderRadius:16, border:`2px dashed ${ACCENT}`, background:"#FFFBF3", color:"#C98A1B", fontWeight:700, fontSize:14, cursor:"pointer", fontFamily:"inherit" }}>+ 항목 추가</button>
      : <AddPanel title="항목 추가 🧳">
          <FSelect label="어느 목록?" value={form.list} onChange={v=>setForm(f=>({...f,list:v}))} options={[{value:"bring",label:"구로에서 가져갈 것"},{value:"have",label:"울산에 있는 것"}]} />
          <FInput label="분류 (직접 입력, 비우면 '기타')" placeholder="예: 의류" value={form.cat} onChange={v=>setForm(f=>({...f,cat:v}))} />
          {allCats.length>0 && <div style={{ display:"flex", gap:6, flexWrap:"wrap", marginBottom:10 }}>{allCats.map(c=><button key={c} onClick={()=>setForm(f=>({...f,cat:c}))} style={{ padding:"4px 10px", borderRadius:14, border:"none", background:form.cat===c?ACCENT:"#FFF0F3", color:form.cat===c?"#fff":"#C4A0AA", fontSize:12, fontWeight:600, cursor:"pointer", fontFamily:"inherit" }}>{c}</button>)}</div>}
          <FInput label="이름" placeholder="예: 보온병" value={form.name} onChange={v=>setForm(f=>({...f,name:v}))} />
          <ActionRow accentColor={ACCENT} onCancel={()=>setShowForm(false)} onConfirm={add} />
        </AddPanel>}
  </>;
}

// ── 놀이장소 탭 ──────────────────────────────────────────────────
function PlacesTab({ places, filteredPlaces, tags, filterTag, setFilterTag, mutate, showAdd, setShowAdd, showToast }) {
  const blank = { name:"", area:"", tag:"공원", memo:"", link:"" };
  const [form, setForm] = useState(blank);
  const [editId, setEditId] = useState(null);

  function startEdit(place) { setForm({ name:place.name, area:place.area, tag:place.tag, memo:place.memo, link:place.link }); setEditId(place.id); setShowAdd(true); }
  function handleConfirm() {
    if (!form.name||!form.area) return;
    if (editId) { mutate(d=>({...d,places:d.places.map(p=>p.id===editId?{...p,...form}:p)})); showToast("장소 수정됨 ✏️"); }
    else { mutate(d=>({...d,places:[...d.places,{...form,id:`p${Date.now()}`,visited:false,rating:0}]})); showToast("장소 추가됨 🗺️"); }
    setForm(blank); setEditId(null); setShowAdd(false);
  }
  function handleCancel() { setForm(blank); setEditId(null); setShowAdd(false); }

  return <>
    <FilterBar tags={tags} active={filterTag} onSelect={setFilterTag} />
    <div style={{ display:"flex", flexDirection:"column", gap:12, marginTop:16 }}>
      {filteredPlaces.map(place=>(
        <div key={place.id} style={{ background:"#fff", borderRadius:20, padding:16, boxShadow:"0 2px 16px rgba(200,150,220,0.1)", border:place.visited?"1.5px solid #CE93D855":"1px solid #F3E5F5" }}>
          <div style={{ display:"flex", alignItems:"flex-start", justifyContent:"space-between" }}>
            <div style={{ flex:1 }}>
              <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:4, flexWrap:"wrap" }}>
                <span style={{ fontSize:16, fontWeight:800, color:"#7B4F5E" }}>{place.name}</span>
                <Pill text={place.tag} color={getTagColor(place.tag)} />
                {place.visited&&<Pill text="다녀옴 🐾" color="#CE93D8" />}
              </div>
              <div style={{ fontSize:12, color:"#C4A0AA", marginBottom:6 }}>📍 {place.area}</div>
              {place.memo&&<div style={{ fontSize:13, color:"#7B4F5E", background:"#FDF5FF", borderRadius:12, padding:"8px 12px", marginBottom:8, border:"1px solid #F3E5F5" }}>{place.memo}</div>}
              <div style={{ display:"flex", alignItems:"center", gap:3 }}>
                {[1,2,3,4,5].map(s=><button key={s} onClick={()=>mutate(d=>({...d,places:d.places.map(p=>p.id===place.id?{...p,rating:s}:p)}))} style={{ background:"none", border:"none", cursor:"pointer", fontSize:18, padding:0, color:s<=place.rating?"#FFD93D":"#FFE4E8" }}>★</button>)}
                {place.rating>0&&<span style={{ fontSize:12, color:"#C4A0AA", marginLeft:2 }}>{place.rating}.0</span>}
              </div>
              {place.link&&<a href={place.link} target="_blank" rel="noopener noreferrer" style={{ fontSize:12, color:"#FF85A1", textDecoration:"none", display:"block", marginTop:6 }}>🔗 링크 열기</a>}
            </div>
            <div style={{ display:"flex", flexDirection:"column", gap:6, alignItems:"flex-end", flexShrink:0, marginLeft:10 }}>
              <button onClick={()=>mutate(d=>({...d,places:d.places.map(p=>p.id===place.id?{...p,visited:!p.visited}:p)}))} style={{ fontSize:11, padding:"4px 10px", borderRadius:10, cursor:"pointer", fontWeight:700, border:"none", background:place.visited?"#F3E5F5":"#FFF0F3", color:place.visited?"#CE93D8":"#C4A0AA", fontFamily:"inherit" }}>{place.visited?"✓ 다녀옴":"다녀왔어요"}</button>
              <div style={{ display:"flex", gap:4 }}>
                <EditBtn onClick={()=>startEdit(place)} />
                <DelBtn onClick={()=>{mutate(d=>({...d,places:d.places.filter(p=>p.id!==place.id)}));showToast("장소 삭제됨");}} />
              </div>
            </div>
          </div>
        </div>
      ))}
      {filteredPlaces.length===0&&<EmptyState msg="장소가 없어요" sub="인스타에서 발견한 곳을 추가해보세요!" />}
    </div>
    {showAdd&&<AddPanel title={editId?"✏️ 장소 수정":"🗺️ 장소 추가"}>
      <FInput label="장소명" placeholder="예: 서울대공원" value={form.name} onChange={v=>setForm(f=>({...f,name:v}))} />
      <FInput label="위치" placeholder="예: 경기 과천시" value={form.area} onChange={v=>setForm(f=>({...f,area:v}))} />
      <FSelect label="태그" value={form.tag} onChange={v=>setForm(f=>({...f,tag:v}))} options={["공원","실내","문화","자연","기타"]} />
      <FInput label="메모" placeholder="예: 주차 무료, 유모차 가능" value={form.memo} onChange={v=>setForm(f=>({...f,memo:v}))} />
      <FInput label="인스타/링크 (선택)" placeholder="https://..." value={form.link} onChange={v=>setForm(f=>({...f,link:v}))} />
      <ActionRow accentColor="#CE93D8" onCancel={handleCancel} onConfirm={handleConfirm} confirmLabel={editId?"수정하기":"추가하기"} />
    </AddPanel>}
  </>;
}
