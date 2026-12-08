import { NextResponse } from 'next/server';
import { getArtworkById } from '@/lib/elasticsearch/client';
import { officialGuide, ProviderError, requireLocalRequest, usesOpenAI } from '@/lib/embeddings/openai-server';
import { z } from 'zod';

const image = (max: number) => z.string().max(max).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/);
const inquiry = z.object({
  work: z.string().regex(/^\d{1,10}$/),
  question: z.string().trim().min(1).max(750),
  observation: z.string().max(450),
  prior: z.array(z.object({role:z.enum(['user','assistant']),text:z.string().max(750)})).max(8),
  image: image(1600000),
  crop_image: z.union([z.literal(''),image(800000)]),
});
export async function POST(request: Request) {
  try {
    requireLocalRequest(request);
    if (!usesOpenAI()) return new Response(null, {status:404});
    if (!request.headers.get('content-type')?.startsWith('application/json')) return new Response(null,{status:415});
    if (Number(request.headers.get('content-length'))>2500000) return new Response(null,{status:413});
    const data=inquiry.safeParse(await request.json());
    if (!data.success) throw new ProviderError('请等待原图显示后再提问。',400);
    const q=data.data;
    const w=await getArtworkById('met_'+q.work);
    if(!w) throw new ProviderError('未找到馆藏作品。',404);
    const context={title:w.title,artist:w.artist,date:w.date,medium:w.medium,description:w.visual_description?.alt_text,
      points:q.observation,history:q.prior,question:q.question};
    const content=[{type:'input_text',text:JSON.stringify(context)}, {type:'input_image',image_url:q.image,detail:'low'}];
    if(q.crop_image)content.push({type:'input_image',image_url:q.crop_image,detail:'high'});
    const reply=await officialGuide({model:'gpt-4o-mini',store:false,max_output_tokens:320,
      instructions:'用中文陪观众看当前原画。第一张是全画，第二张（若有）是观众指出的局部 A。先回应观众自己的看法、疑问或更正，再结合图像中一个具体细节。B 是软件按色彩对比推荐的位置或观众重新指定的位置。区分画面所见、可信馆藏事实和开放解读。避免揣测心理或补写史实。需要时只给一个值得看的动作。两至四句。',
      input:[{role:'user',content}]});
    return NextResponse.json({reply,evidence:'OpenAI · 原画、选中局部与馆藏记录'});
  } catch(error) {
    return NextResponse.json({error:error instanceof ProviderError?error.message:'馆藏读图服务暂时不可用。'},{status:error instanceof ProviderError?error.status:503});
  }
}
