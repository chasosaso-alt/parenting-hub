import { useState, useEffect, useCallback, useRef } from "react";
import { getConfig, setConfig, clearConfig, sha256, verifyAccess, fetchData, saveData } from "./storage";

const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 60 * 1000;
const SESSION_KEY = "parenting-pin-session";

const TABS = ["일정", "할일", "구매목록", "놀이장소", "울산준비", "남편할일"];
const EMOJI_MAP = { "일정":"📅", "할일":"✅", "구매목록":"🛒", "놀이장소":"🗺️", "울산준비":"🧳", "남편할일":"💝" };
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

// 남편이 할 일 초기값 (Firestore/GitHub 데이터에 husband 필드가 없을 때만 사용)
const hk = (id, name, note) => ({ id, name, ...(note ? { note } : {}), done:false });
const HUSBAND_DEFAULT = {
  pregnancy: [
    hk("p1","검진 일정 직접 챙기기",'"같이 갈까?" 묻지 말고 일정 맞춰 예약하고 동행하기'),
    hk("p2","병원 함께 가기","결과도 같이 듣기"),
    hk("p3","집안일 먼저 하기","말해야 하는 도우미가 아니라 보이는 것부터 알아서"),
    hk("p4","무거운 것·허리 숙이는 일 대신하기","장보기, 분리수거, 바닥 청소 등"),
    hk("p5","입덧·피로 가볍게 보지 않기",'"조금만 참아" 대신 휴식과 음식 먼저 챙기기'),
    hk("p6","먹고 싶은 음식·필요한 것 먼저 챙기기"),
    hk("p7","다리·허리 마사지, 튼살크림 발라주기"),
    hk("p8","감정기복 이해하고 들어주기","해결책보다 공감 먼저"),
    hk("p9","태담하기","20주 전후부터 일상 얘기 정도로"),
    hk("p10","임신·출산·육아 같이 공부하기"),
    hk("p11","출산 준비 미루지 않기"),
    hk("p12","배우자 출산휴가 계획 공유하기"),
    hk("p13","주차별 필요사항 챙기기","매주 현재 주차에 맞는 검사, 영양제, 준비물, 아내 몸 변화를 확인하고 미리 준비하기"),
    hk("p14","검진 가서 남편이 할 일 물어보기","아래 '검진 가서 물어볼 것' 참고"),
  ],
  birth: [
    hk("b1","카시트 미리 설치하기"),
    hk("b2","출산가방 같이 싸기"),
    hk("b3","수술·마취 동의와 통증 관리 미리 논의하기"),
    hk("b4","출산 직후 아내 상태 먼저 확인하기"),
    hk("b5","조리원 연락·입소 일정 확인하기"),
    hk("b6","퇴원 서류 챙기고 퇴원 교육 같이 듣기"),
    hk("b7","행정 처리 맡기","출생신고(1개월 이내), 행복출산 원스톱, 지원금, 건강보험 피부양자 등록, 태아보험 전환"),
    hk("b8","집 환경 미리 준비하기","청소, 아기 침대, 수유 공간, 온도·습도"),
    hk("b9","주차별 필요사항 챙기기"),
  ],
  weekly: [
    hk("w1","이번 주차 검사·검진 일정"),
    hk("w2","영양제·약 복용 여부","의사 지시 기준"),
    hk("w3","아내 몸 변화와 불편한 점"),
    hk("w4","이번 주차에 준비할 물품·서류"),
    hk("w5","다음 검진까지 물어볼 것 메모"),
  ],
  questions: [
    hk("q1","지금 주차에서 남편이 특히 챙길 것은 무엇인가요?"),
    hk("q2","아내가 피해야 할 음식·활동·약은 무엇인가요?"),
    hk("q3","어떤 증상이 있으면 바로 병원에 와야 하나요?"),
    hk("q4","다음 검진 전까지 준비할 검사·서류는 무엇인가요?"),
    hk("q5","출산 방식과 통증 관리 선택지는 언제 정하면 되나요?"),
    hk("q6","남편이 집에서 도울 수 있는 운동·자세·마사지 방법이 있나요?"),
  ],
  weeks: [],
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
  const husband = data.husband || HUSBAND_DEFAULT;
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
  const tabAccent = tab==="일정"?"#FF85A1":tab==="할일"?"#B39DDB":tab==="구매목록"?"#80CBA4":tab==="울산준비"?"#FFB74D":tab==="남편할일"?"#7FB5E8":"#CE93D8";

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
        {tab==="남편할일" && <HusbandTab husband={husband} mutate={mutate} showToast={showToast} />}
        {tab==="울산준비" && <UlsanTab ulsan={ulsan} mutate={mutate} showToast={showToast} />}
        {tab==="놀이장소" && <PlacesTab places={data.places} filteredPlaces={filteredPlaces} tags={placeTags} filterTag={filterTag} setFilterTag={setFilterTag} mutate={mutate} showAdd={showAdd} setShowAdd={setShowAdd} showToast={showToast} />}
      </div>

      {!showAdd && tab!=="울산준비" && tab!=="남편할일" && <button onClick={()=>setShowAdd(true)} style={{ position:"fixed", bottom:28, right:20, width:58, height:58, borderRadius:"50%", background:tab==="일정"?"linear-gradient(135deg,#FFB7C5,#FF85A1)":tab==="할일"?"linear-gradient(135deg,#CE93D8,#B39DDB)":tab==="구매목록"?"linear-gradient(135deg,#A5D6A7,#80CBC4)":"linear-gradient(135deg,#CE93D8,#B39DDB)", border:"none", color:"#fff", fontSize:30, cursor:"pointer", boxShadow:"0 6px 20px rgba(255,150,150,0.35)", display:"flex", alignItems:"center", justifyContent:"center", zIndex:200, transition:"transform 0.15s" }} onMouseOver={e=>e.currentTarget.style.transform="scale(1.1)"} onMouseOut={e=>e.currentTarget.style.transform="scale(1)"}>+</button>}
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

// ── 남편이 할 일 탭 ──────────────────────────────────────────────
// 접고 펼치기·이름 수정·추가·삭제가 되는 체크리스트 한 묶음 (최상위 컴포넌트여야 입력 중 포커스가 유지됨)
function ChecklistSection({ title, items, accent, onToggle, onRemove, onEdit, onAdd, onReset, defaultOpen=true, hint }) {
  const [open, setOpen] = useState(defaultOpen);
  const [editId, setEditId] = useState(null);
  const [ef, setEf] = useState({ name:"", note:"" });
  const [adding, setAdding] = useState(false);
  const [af, setAf] = useState({ name:"", note:"" });
  const done = items.filter(i=>i.done).length;
  const smallBtn = { border:"none", borderRadius:10, padding:"6px 12px", fontSize:12, fontWeight:700, cursor:"pointer", fontFamily:"inherit" };

  return (
    <div style={{ marginTop:22 }}>
      <div onClick={()=>setOpen(o=>!o)} style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap", cursor:"pointer" }}>
        <span style={{ fontWeight:800, fontSize:15, color:"#7B4F5E" }}>{title}</span>
        <span style={{ fontSize:12, color:"#C4A0AA", fontWeight:600 }}>({done}/{items.length})</span>
        <span style={{ color:"#4A8FD0", fontSize:13, fontWeight:700, whiteSpace:"nowrap", background:"#E8F2FC", borderRadius:10, padding:"2px 10px" }}>{open?"접기 ▲":"펼치기 ▼"}</span>
      </div>
      {open && <>
        {hint && <div style={{ fontSize:12, color:"#C4A0AA", margin:"6px 2px 0" }}>{hint}</div>}
        {onReset && <div style={{ marginTop:8 }}><button onClick={onReset} style={{ ...smallBtn, background:"#FFF0F3", color:"#C4A0AA" }}>체크 초기화</button></div>}
        <div style={{ display:"flex", flexDirection:"column", gap:8, marginTop:10 }}>
          {items.map(i => editId===i.id ? (
            <div key={i.id} style={{ background:"#F6FAFE", borderRadius:16, padding:"12px 14px", border:`1.5px solid ${accent}77` }}>
              <FInput label="내용" value={ef.name} onChange={v=>setEf(f=>({...f,name:v}))} />
              <FInput label="설명 (선택)" value={ef.note} onChange={v=>setEf(f=>({...f,note:v}))} />
              <div style={{ display:"flex", gap:8 }}>
                <button onClick={()=>setEditId(null)} style={{ ...smallBtn, flex:1, background:"#FFE4E8", color:"#C4A0AA" }}>취소</button>
                <button onClick={()=>{ if(!ef.name.trim()) return; onEdit(i.id, ef.name.trim(), ef.note.trim()); setEditId(null); }} style={{ ...smallBtn, flex:1, background:accent, color:"#fff" }}>저장</button>
              </div>
            </div>
          ) : (
            <div key={i.id} style={{ background:"#fff", borderRadius:16, padding:"10px 14px", boxShadow:"0 2px 12px rgba(127,181,232,0.15)", display:"flex", alignItems:"center", gap:10, opacity:i.done?0.55:1 }}>
              <button onClick={()=>onToggle(i.id)} style={{ width:24, height:24, borderRadius:8, border:`2px solid ${i.done?accent:"#D6E6F5"}`, background:i.done?accent:"#fff", color:"#fff", fontSize:14, cursor:"pointer", flexShrink:0, padding:0 }}>{i.done?"✓":""}</button>
              <div onClick={()=>onToggle(i.id)} style={{ flex:1, minWidth:0, cursor:"pointer" }}>
                <div style={{ fontSize:14, color:"#7B4F5E", fontWeight:600, textDecoration:i.done?"line-through":"none", wordBreak:"keep-all" }}>{i.name}</div>
                {i.note && <div style={{ fontSize:12, color:"#B0909A", marginTop:2, lineHeight:1.5, wordBreak:"keep-all" }}>{i.note}</div>}
              </div>
              <EditBtn onClick={()=>{ setEf({ name:i.name, note:i.note||"" }); setEditId(i.id); }} />
              <DelBtn onClick={()=>onRemove(i.id)} />
            </div>
          ))}
        </div>
        {!adding
          ? <button onClick={()=>setAdding(true)} style={{ width:"100%", marginTop:10, padding:"10px 0", borderRadius:14, border:`1.5px dashed ${accent}`, background:"#F6FAFE", color:"#4A8FD0", fontWeight:700, fontSize:13, cursor:"pointer", fontFamily:"inherit" }}>+ 항목 추가</button>
          : <div style={{ marginTop:10, background:"#fff", borderRadius:16, padding:"12px 14px", border:`1.5px solid ${accent}77` }}>
              <FInput label="내용" value={af.name} onChange={v=>setAf(f=>({...f,name:v}))} />
              <FInput label="설명 (선택)" value={af.note} onChange={v=>setAf(f=>({...f,note:v}))} />
              <div style={{ display:"flex", gap:8 }}>
                <button onClick={()=>{ setAdding(false); setAf({ name:"", note:"" }); }} style={{ ...smallBtn, flex:1, background:"#FFE4E8", color:"#C4A0AA" }}>취소</button>
                <button onClick={()=>{ if(!af.name.trim()) return; onAdd(af.name.trim(), af.note.trim()); setAf({ name:"", note:"" }); setAdding(false); }} style={{ ...smallBtn, flex:1, background:accent, color:"#fff" }}>추가</button>
              </div>
            </div>}
      </>}
    </div>
  );
}

function HusbandTab({ husband, mutate, showToast }) {
  const ACCENT = "#7FB5E8";
  const blankWeek = { week:"", exam:"", prep:"", memo:"" };
  const [weekForm, setWeekForm] = useState(blankWeek);
  const [weekEditId, setWeekEditId] = useState(null);
  const [showWeekForm, setShowWeekForm] = useState(false);
  const [openWeeks, setOpenWeeks] = useState(true);

  const upd = fn => mutate(d=>({ ...d, husband: fn(d.husband || HUSBAND_DEFAULT) }));
  const handlers = key => ({
    onToggle: id => upd(h=>({ ...h, [key]:h[key].map(i=>i.id===id?{...i,done:!i.done}:i) })),
    onRemove: id => { upd(h=>({ ...h, [key]:h[key].filter(i=>i.id!==id) })); showToast("삭제됨 🗑️"); },
    onEdit: (id,name,note) => { upd(h=>({ ...h, [key]:h[key].map(i=>{ if(i.id!==id) return i; const n={...i,name}; if(note) n.note=note; else delete n.note; return n; }) })); showToast("수정됨 ✏️"); },
    onAdd: (name,note) => { upd(h=>({ ...h, [key]:[...h[key], { id:`h${Date.now()}`, name, ...(note?{note}:{}), done:false }] })); showToast("추가됨 💝"); },
  });
  const resetWeekly = () => { upd(h=>({ ...h, weekly:h.weekly.map(i=>({...i,done:false})) })); showToast("이번 주 확인 초기화 ↺"); };

  const total = husband.pregnancy.length + husband.birth.length;
  const doneAll = husband.pregnancy.filter(i=>i.done).length + husband.birth.filter(i=>i.done).length;
  const weeks = [...(husband.weeks||[])].sort((a,b)=>(Number(a.week)||0)-(Number(b.week)||0));

  function saveWeek() {
    if (!String(weekForm.week).trim()) return;
    if (weekEditId) { upd(h=>({ ...h, weeks:h.weeks.map(w=>w.id===weekEditId?{...w,...weekForm}:w) })); showToast("수정됨 ✏️"); }
    else { upd(h=>({ ...h, weeks:[...(h.weeks||[]), { id:`wk${Date.now()}`, ...weekForm }] })); showToast("주차 기록 추가됨 📝"); }
    setWeekForm(blankWeek); setWeekEditId(null); setShowWeekForm(false);
  }
  function startWeekEdit(w) {
    setWeekForm({ week:w.week, exam:w.exam||"", prep:w.prep||"", memo:w.memo||"" }); setWeekEditId(w.id); setShowWeekForm(true);
  }
  const smallBtn = { border:"none", borderRadius:10, padding:"6px 12px", fontSize:12, fontWeight:700, cursor:"pointer", fontFamily:"inherit" };

  return <>
    <ProgressBar done={doneAll} total={total} label="💝 임신·출산 준비 체크" color={ACCENT} />

    <ChecklistSection title="🤰 임신 중" items={husband.pregnancy} accent={ACCENT} {...handlers("pregnancy")} />
    <ChecklistSection title="👶 출산 전후" items={husband.birth} accent={ACCENT} {...handlers("birth")} />
    <ChecklistSection title="📅 매주 한 번 확인" hint="주차가 바뀔 때마다 초기화하고 다시 체크해요." items={husband.weekly} accent={ACCENT} onReset={resetWeekly} {...handlers("weekly")} />

    <div style={{ marginTop:22 }}>
      <div onClick={()=>setOpenWeeks(o=>!o)} style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap", cursor:"pointer" }}>
        <span style={{ fontWeight:800, fontSize:15, color:"#7B4F5E" }}>📝 주차별 기록</span>
        <span style={{ fontSize:12, color:"#C4A0AA", fontWeight:600 }}>({weeks.length})</span>
        <span style={{ color:"#4A8FD0", fontSize:13, fontWeight:700, whiteSpace:"nowrap", background:"#E8F2FC", borderRadius:10, padding:"2px 10px" }}>{openWeeks?"접기 ▲":"펼치기 ▼"}</span>
      </div>
      {openWeeks && <>
        {weeks.length===0 && !showWeekForm && <div style={{ fontSize:12, color:"#C4A0AA", margin:"8px 2px 0" }}>주차별 검사·검진, 준비할 것, 아내 상태를 기록해보세요.</div>}
        <div style={{ display:"flex", flexDirection:"column", gap:8, marginTop:10 }}>
          {weeks.map(w=>(
            <div key={w.id} style={{ background:"#fff", borderRadius:16, padding:"12px 14px", boxShadow:"0 2px 12px rgba(127,181,232,0.15)" }}>
              <div style={{ display:"flex", alignItems:"center", gap:8 }}>
                <span style={{ background:"#E8F2FC", color:"#4A8FD0", borderRadius:10, padding:"2px 10px", fontWeight:800, fontSize:13 }}>{w.week}주차</span>
                <div style={{ flex:1 }} />
                <EditBtn onClick={()=>startWeekEdit(w)} />
                <DelBtn onClick={()=>{ upd(h=>({ ...h, weeks:h.weeks.filter(x=>x.id!==w.id) })); showToast("삭제됨 🗑️"); }} />
              </div>
              {[["검사·검진",w.exam],["준비할 것",w.prep],["아내 상태 메모",w.memo]].map(([l,v])=> v ? (
                <div key={l} style={{ marginTop:6, fontSize:13, color:"#7B4F5E", lineHeight:1.5, wordBreak:"keep-all" }}><b style={{ color:"#B0909A", fontSize:11 }}>{l}</b><br/>{v}</div>
              ) : null)}
            </div>
          ))}
        </div>
        {!showWeekForm
          ? <button onClick={()=>{ setWeekForm(blankWeek); setWeekEditId(null); setShowWeekForm(true); }} style={{ width:"100%", marginTop:10, padding:"10px 0", borderRadius:14, border:`1.5px dashed ${ACCENT}`, background:"#F6FAFE", color:"#4A8FD0", fontWeight:700, fontSize:13, cursor:"pointer", fontFamily:"inherit" }}>+ 주차 기록 추가</button>
          : <div style={{ marginTop:10, background:"#fff", borderRadius:16, padding:"12px 14px", border:`1.5px solid ${ACCENT}77` }}>
              <FInput label="주차 (숫자)" type="number" placeholder="예: 20" value={weekForm.week} onChange={v=>setWeekForm(f=>({...f,week:v}))} />
              <FInput label="검사·검진" value={weekForm.exam} onChange={v=>setWeekForm(f=>({...f,exam:v}))} />
              <FInput label="준비할 것" value={weekForm.prep} onChange={v=>setWeekForm(f=>({...f,prep:v}))} />
              <FInput label="아내 상태 메모" value={weekForm.memo} onChange={v=>setWeekForm(f=>({...f,memo:v}))} />
              <div style={{ display:"flex", gap:8 }}>
                <button onClick={()=>{ setShowWeekForm(false); setWeekEditId(null); }} style={{ ...smallBtn, flex:1, background:"#FFE4E8", color:"#C4A0AA" }}>취소</button>
                <button onClick={saveWeek} style={{ ...smallBtn, flex:1, background:ACCENT, color:"#fff" }}>{weekEditId?"수정":"추가"}</button>
              </div>
            </div>}
      </>}
    </div>

    <ChecklistSection title="🩺 검진 가서 물어볼 것" hint="물어봤으면 체크해요." items={husband.questions} accent={ACCENT} defaultOpen={false} {...handlers("questions")} />

    <div style={{ marginTop:24, fontSize:11, color:"#C4A0AA", lineHeight:1.6, textAlign:"center", wordBreak:"keep-all" }}>
      인스타그램 게시물·릴스에서 반복되는 내용을 정리한 목록 (2026-12-23 작성)입니다.<br/>검사·영양제·약 등 의학적인 내용은 병원 의사의 지시를 따르세요.
    </div>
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
