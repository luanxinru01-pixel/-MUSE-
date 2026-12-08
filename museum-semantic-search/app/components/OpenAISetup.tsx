'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export type Connection = {configured: boolean; indexed: number; total: number};
export default function OpenAISetup({initial}: {initial: Connection}) {
  const [status, setStatus] = useState(initial);
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const stop = useRef(false);
  const router = useRouter();
  useEffect(() => () => {stop.current = true}, []);
  async function post(body: object): Promise<Connection> {
    const response = await fetch('/api/openai/setup', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || '操作失败，请重试。');
    setStatus(data);
    return data;
  }
  async function connect(event: FormEvent) {
    event.preventDefault();setBusy(true);setMessage('');
    try {
      await post({action:'key',key:secret.trim()});setSecret('');
      setMessage('已验证密钥。可以开始建立馆藏索引。');router.refresh();
    } catch (e) {setMessage(e instanceof Error ? e.message : '连接失败。')}
    finally {setBusy(false)}
  }
  async function build(all: boolean) {
    stop.current=false;setBusy(true);setMessage('正在处理一批馆藏文字…');
    try {
      let next: Connection;
      do {
        next = await post({action: 'index'});
      } while (all && !stop.current && next.indexed < next.total);
      if (status.indexed === 0 && next.indexed > 0) {
        const url = new URL(window.location.href);
        url.searchParams.delete('models');
        url.searchParams.set('preview', '1');
        router.replace(url.pathname + url.search, {scroll: false});
      }
      setMessage(next.indexed === next.total ? '全部馆藏已可用于中文搜索和图片搜索。' : '进度已保存，可以搜索已索引的作品或继续建索引。');
    } catch(e) {setMessage(e instanceof Error ? e.message : '建索引失败。')}
    finally {setBusy(false);router.refresh()}
  }
  return <details id="openai-settings" className="rounded-md border px-4 py-3">
    <summary className="cursor-pointer font-medium">OpenAI 设置 · {status.configured ? '已配置' : '待填写密钥'} · 已索引 {status.indexed.toLocaleString()} / {status.total.toLocaleString()} 幅</summary>
    <form onSubmit={connect} className="mt-3 space-y-2">
      <label className="text-sm" htmlFor="openai-key">OpenAI Platform API Key</label>
      <div className="flex gap-2">
        <Input id="openai-key" type="password" maxLength={512} autoComplete="off" spellCheck={false} value={secret} onChange={e=>setSecret(e.target.value)} placeholder={status.configured?'输入可更换密钥':'sk-…'}/>
        <Button type="submit" disabled={busy||!secret.trim()}>验证并保存</Button>
      </div>
      <p className="text-sm text-muted-foreground">验证会发送一次简短的向量请求。密钥保存在这台 Mac 的本地文件中。</p>
    </form>
    <div className="mt-4 space-y-2">
      <p className="text-sm">建立索引会将作品标题和描述发给 OpenAI，按文本用量计费。可以先试最多 48 幅，随后从已保存的位置继续。</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={busy||!status.configured||status.indexed>=status.total} onClick={()=>build(false)}>索引下一批</Button>
        <Button variant="outline" disabled={busy||!status.configured||status.indexed>=status.total} onClick={()=>build(true)}>索引全部剩余作品</Button>
        {busy && <Button variant="ghost" onClick={()=>{stop.current=true;setMessage('当前批次完成后暂停。')}}>处理完本批后暂停</Button>}
      </div>
      <p role="status" className="text-sm">{message}</p>
    </div>
  </details>;
}
