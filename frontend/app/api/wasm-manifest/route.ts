import { NextResponse } from "next/server";
// A copy of contracts/wasm-manifest.json, written alongside it by
// scripts/bootstrap-network.mjs and checked identical in CI. Imported rather
// than read from disk so it is bundled into the function: a deployment whose
// root is frontend/ (Vercel) has no ../contracts at runtime.
import manifest from "@/lib/wasm-manifest.json";

export function GET() {
  return NextResponse.json(manifest, {
    headers: { "Cache-Control": "public, max-age=300" },
  });
}
