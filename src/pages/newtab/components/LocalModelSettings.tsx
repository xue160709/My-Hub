import React, { useEffect, useRef, useState } from 'react';
import { modelState, testLocalModel, ModelState } from '../../../services/localModel';

const labels = {
  checking: '正在检测…', unsupported: '当前浏览器没有提供 Prompt API',
  unavailable: '当前设备或浏览器配置不可用', available: '已就绪',
  downloading: '正在下载', downloadable: '首次使用需要下载模型（可能占用数 GB）',
};

export default function LocalModelSettings({ enabled, onChange }: {
  enabled: boolean; onChange: (next: boolean) => void;
}) {
  const [state, setState] = useState<ModelState | 'checking'>('checking');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const current = useRef<AbortController | null>(null);
  async function refresh() {
    try { setState(await modelState()); }
    catch { setState('unavailable'); }
  }
  useEffect(() => {
    refresh();
    return () => current.current?.abort();
  }, []);

  async function run() {
    const controller = new AbortController();
    current.current = controller;
    setBusy(true);
    setMessage('正在准备模型…');
    try {
      const reply = await testLocalModel(controller.signal, percent =>
        setMessage(percent === 100 ? '正在测试推理…' : '下载进度 ' + percent + '%'));
      setMessage('本地测试成功 · React 文档标签为 ' + reply);
    } catch (error) {
      setMessage(controller.signal.aborted ? '已停止等待' : '测试失败 · ' + (error as Error).message);
    } finally {
      await refresh();
      setBusy(false);
    }
  }

  return (
    <section className="mb-4 pb-3 border-b border-gray-200 space-y-2 text-sm">
      <div className="flex items-center justify-between gap-1 flex-wrap">
        <label className="flex gap-2 items-center font-medium">
          <input type="checkbox" checked={enabled} onChange={e => onChange(e.target.checked)} />
          仅使用 Chrome 本地模型
        </label>
        {!enabled && !busy && <button type="button" className="text-link" aria-expanded={expanded}
          aria-controls="local-model-check" onClick={() => setExpanded(!expanded)}>
          {expanded ? '收起检测' : '检测与下载'}
        </button>}
      </div>
      {enabled && <p className="text-xs text-gray-600">仅本地模式已生效，失败时不会回退到 API。仅生成英文标签，部分中文内容可能无法处理。</p>}
      <div id="local-model-check" hidden={!enabled && !expanded && !busy}>
      <p role="status">{labels[state]} {message}</p>
      <div className="flex flex-wrap gap-4 mt-2">
        {busy ? <button onClick={() => current.current?.abort()}>停止等待</button> :
          <>
            {['downloadable','downloading','available'].includes(state) &&
              <button onClick={run} className="rounded-full bg-black text-white px-4 py-2">
                {state === 'downloadable' ? '下载并测试' : state === 'downloading' ? '查看进度并测试' : '测试本地模型'}
              </button>}
            <button onClick={() => { setMessage(''); refresh(); }}>重新检测</button>
          </>}
      </div>
      </div>
    </section>
  );
}
