import React, { useEffect, useRef, useState } from 'react';
import { modelState, testLocalModel, ModelState } from '../../../services/localModel';

import { prepareTranslation, translationState } from '../../../services/bookmarkTranslation';

const labels = {
  checking: '正在检测…', unsupported: '当前浏览器没有提供 Prompt API',
  unavailable: '当前设备或浏览器配置不可用', available: '已就绪',
  downloading: '正在下载', downloadable: '首次使用需要下载模型（可能占用数 GB）',
};

export default function LocalModelSettings({ enabled, onChange }: {
  enabled: boolean; onChange: (next: boolean) => void;
}) {
  const [state, setState] = useState<ModelState | 'checking'>('checking');
  const [languages, setLanguages] = useState<Record<'zh' | 'en', ModelState | 'checking'>>({zh:'checking',en:'checking'});
  const [message, setMessage] = useState('');
  const [translationMessages, setTranslationMessages] = useState({ zh: '', en: '' });
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const current = useRef<AbortController | null>(null);
  async function refresh() {
    const direction = (from: 'en' | 'zh') => translationState(from).catch(() => 'unavailable' as const);
    const [zh, en] = await Promise.all([direction('zh'), direction('en')]);
    setLanguages({zh, en});
    try { setState(await modelState()); }
    catch { setState('unavailable'); }
  }
  useEffect(() => {
    refresh();
    return () => current.current?.abort();
  }, []);

  async function run(from?: 'zh' | 'en') {
    const controller = new AbortController();
    current.current = controller;
    setBusy(true);
    function report(text: string) {
      if (from) setTranslationMessages(prev => ({ ...prev, [from]: text }));
      else setMessage(text);
    }
    report(from ? '正在准备翻译包…' : '正在加载本地模型…');
    try {
      if (from) {
        const sample = await prepareTranslation(from, controller.signal);
        report('翻译成功 · ' + sample);
        return;
      }
      const reply = await testLocalModel(controller.signal, percent =>
        report(percent === 100 ? '正在测试推理，首次加载可能需要几十秒…' : '下载进度 ' + percent + '%'));
      report('英文推理成功 · React 文档标签为 ' + reply);
    } catch (error) {
      report(controller.signal.aborted ? '已停止等待' : '测试失败 · ' + (error as Error).message);
    } finally {
      await refresh();
      setBusy(false);
      current.current = null;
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
      {enabled && <p className="text-xs text-gray-600">仅本地模式已生效，失败时不会回退到 API。中文书签在本机翻译并生成中文标签，保留专业术语。</p>}
      <div id="local-model-check" hidden={!enabled && !expanded && !busy}>
        <div className="mt-3 rounded-xl bg-gray-50 p-3 space-y-2">
          <p className="font-medium">中文书签翻译</p>
          <p className="text-xs text-gray-600">{languages.zh === 'available' && languages.en === 'available'
            ? '两个方向的翻译包均已就绪。'
            : '处理中文标题和文件夹前，请分别准备两个方向。下方模型测试只验证英文推理。'}</p>
          {(['zh','en'] as const).map(from => {
            const name = from === 'zh' ? '中译英' : '英译中';
            const value = languages[from];
            const ready = value === 'available';
            const supported = ready || value === 'downloadable' || value === 'downloading';
            return <div key={from}>
              <div className="flex items-center justify-between gap-2">
                <span>{name} · {value === 'downloadable' ? '待准备' : value === 'unsupported' ? '未提供翻译接口' : labels[value]}</span>
                {supported && <button type="button" className="text-link" disabled={busy}
                  onClick={() => run(from)}>{ready ? '测试' : '准备'}{name}</button>}
              </div>
              <p role="status" className="text-xs break-words">{translationMessages[from]}</p>
            </div>;
          })}
        </div>
        <p className="mt-3 font-medium">Gemini Nano · {state === 'available' ? '模型可用' : labels[state]}</p>
        <p role="status" className="break-words">{message}</p>
        <div className="flex flex-wrap gap-4 mt-2">
          {busy ? <button type="button" onClick={() => current.current?.abort()}>停止等待</button> :
            <>
              {['downloadable','downloading','available'].includes(state) &&
                <button type="button" onClick={() => run()} className="rounded-full bg-black text-white px-4 py-2">
                  {state === 'downloadable' ? '下载并测试' : state === 'downloading' ? '查看进度并测试' : '测试本地模型'}
                </button>}
              <button type="button" onClick={() => { setMessage(''); setTranslationMessages({ zh: '', en: '' }); setState('checking'); refresh(); }}>重新检测</button>
            </>}
        </div>
      </div>
    </section>
  );
}
