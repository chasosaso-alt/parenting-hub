// GitHub 비공개 저장소의 data.json 파일을 데이터베이스처럼 사용합니다.
const API = "https://api.github.com";
const CFG_KEY = "parenting-gh-config";

export function getConfig() { try { return JSON.parse(localStorage.getItem(CFG_KEY)); } catch { return null; } }
export function setConfig(c) { localStorage.setItem(CFG_KEY, JSON.stringify(c)); }
export function clearConfig() { localStorage.removeItem(CFG_KEY); }

export async function sha256(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}
function b64enc(str) {
  const bytes = new TextEncoder().encode(str); let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64dec(b64) {
  const bin = atob(b64.replace(/\s/g, ""));
  return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
}
const hdr = cfg => ({ Authorization: `Bearer ${cfg.token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" });
const fileUrl = cfg => `${API}/repos/${cfg.repo}/contents/data.json`;
async function httpErr(r) {
  let detail = "";
  try { detail = (await r.json()).message || ""; } catch {}
  const e = new Error(`GitHub 응답 오류 ${r.status}${detail ? " – " + detail : ""}`);
  e.status = r.status;
  if (r.status === 403 && /resource not accessible|permission/i.test(detail)) e.perm = true;
  return e;
}
function authErr() { const e = new Error("auth"); e.auth = true; return e; }

// 토큰/저장소 확인: 공개 저장소면 거부 (데이터가 누구에게나 보이므로)
export async function verifyAccess(cfg) {
  let r;
  try { r = await fetch(`${API}/repos/${cfg.repo}`, { headers: hdr(cfg), cache: "no-store" }); }
  catch { return "인터넷 연결을 확인해주세요."; }
  if (r.status === 401) return "토큰이 올바르지 않거나 만료됐어요.";
  if (r.status === 404 || r.status === 403) return "저장소를 찾을 수 없거나 토큰에 권한이 없어요. 저장소 이름과 토큰 권한(Contents: Read and write)을 확인해주세요.";
  if (!r.ok) return `GitHub 응답 오류 (${r.status})`;
  const j = await r.json();
  if (!j.private) return "이 저장소는 공개(Public)예요. 데이터가 모두에게 보이므로 반드시 비공개(Private) 저장소를 쓰세요.";
  if (j.permissions && !j.permissions.push) return "이 토큰에는 쓰기 권한이 없어요. Contents: Read and write 권한이 필요해요.";
  return null;
}

export async function fetchData(cfg) {
  const r = await fetch(`${fileUrl(cfg)}?t=${Date.now()}`, { headers: hdr(cfg), cache: "no-store" });
  if (r.status === 404) return { missing: true };
  if (r.status === 401) throw authErr();
  if (!r.ok) throw await httpErr(r);
  const j = await r.json();
  return { data: JSON.parse(b64dec(j.content)), sha: j.sha };
}

// sha가 어긋나면(상대방이 먼저 저장) e.conflict = true 로 던집니다.
export async function saveData(cfg, data, sha) {
  const body = { message: "update " + new Date().toISOString(), content: b64enc(JSON.stringify(data, null, 1)) };
  if (sha) body.sha = sha;
  const r = await fetch(fileUrl(cfg), { method: "PUT", headers: { ...hdr(cfg), "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (r.status === 409 || r.status === 422) { const e = new Error("conflict"); e.conflict = true; throw e; }
  if (r.status === 401) throw authErr();
  if (!r.ok) throw await httpErr(r);
  const j = await r.json();
  return j.content.sha;
}
