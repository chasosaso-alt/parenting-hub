import { build } from "esbuild";
await build({ entryPoints:["src/main.jsx"], bundle:true, minify:true, outfile:"docs/app.js", format:"iife",
  loader:{".js":"jsx",".jsx":"jsx"}, define:{"process.env.NODE_ENV":'"production"'}, jsx:"automatic", target:["es2019"], logLevel:"info" });
