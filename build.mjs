import { build } from "esbuild";
import { readFileSync, writeFileSync } from "fs";
const now = new Date(Date.now() + 9 * 3600 * 1000).toISOString();           // 한국시간
const ver = now.slice(5, 10).replace("-", "/") + " " + now.slice(11, 16);   // 예: 12/23 15:30
const vq = now.replace(/\D/g, "").slice(0, 12);
await build({ entryPoints:["src/main.jsx"], bundle:true, minify:true, outfile:"docs/app.js", format:"iife",
  loader:{".js":"jsx",".jsx":"jsx"}, jsx:"automatic", define:{"process.env.NODE_ENV":'"production"', "__BUILD__":JSON.stringify(ver)}, target:["es2019"], logLevel:"info" });
// app.js 주소에 버전을 붙여 브라우저 캐시를 우회
const html = readFileSync("docs/index.html","utf8").replace(/app\.js(\?v=\d+)?/, `app.js?v=${vq}`);
writeFileSync("docs/index.html", html);
