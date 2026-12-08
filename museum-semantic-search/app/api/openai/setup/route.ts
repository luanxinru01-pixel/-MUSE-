import { NextResponse } from 'next/server';
import { usesOpenAI, indexBatch, openAIStatus, ProviderError, requireLocalRequest, saveKey } from '@/lib/embeddings/openai-server';

export const dynamic = 'force-dynamic';
function failure(error: unknown) {
  return NextResponse.json({error: error instanceof ProviderError ? error.message : '无法访问本机馆藏索引。'}, {status: error instanceof ProviderError ? error.status : 503});
}
export async function GET(request: Request) {
  try {
    requireLocalRequest(request);
    if (!usesOpenAI()) return new Response(null,{status:404});
    return NextResponse.json(await openAIStatus(),{headers:{'Cache-Control':'no-store'}});
  } catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  try {
    requireLocalRequest(request);
    if (!usesOpenAI()) return new Response(null,{status:404});
    if (!request.headers.get('content-type')?.startsWith('application/json')) return new Response(null,{status:415});
    const body = await request.json();
    if (body.action === 'index') return NextResponse.json(await indexBatch());
    if (body.action !== 'key') return new Response(null,{status:400});
    await saveKey(body.key);
    return NextResponse.json(await openAIStatus());
  } catch (error) { return failure(error); }
}
