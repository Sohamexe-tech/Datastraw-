import { NextResponse } from 'next/server'
import { generateRoster, coveragePct } from '@/lib/engine'
import { sample } from '@/data/sample'
// POST {input?} -> roster + conflicts. Defaults to the sample dataset. Wire Supabase loading here (see README "Limitations").
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}))
  const input = body.input ?? sample, r = generateRoster(input)
  return NextResponse.json({ ...r, coverage: coveragePct(input, r.entries) })
}
