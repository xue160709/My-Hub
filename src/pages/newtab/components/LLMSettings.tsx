import React, { useEffect, useRef, useState } from 'react';
import { getLLMSettings, saveLLMSettings, activeModelName, SETTINGS_KEY } from '../../../lib/llmUtils';
import { authorize, endpoint, listModels, protocolFromUrl, testLLMConnection } from '../../../services/modelApi';
import { newProfile, PROVIDERS, PROTOCOLS } from '../../../data/models';
import type { Protocol, ProviderConfig } from '../../../types/llm';
import LocalModelSettings from './LocalModelSettings';

type Task = 'list' | 'test' | 'save';
type Notice = { kind: 'error' | 'ok' | 'info'; text: string };

function preview(profile: ProviderConfig) {
  try { return endpoint(profile); } catch { return null; }
}

export default function LLMSettings() {
  const [saved, setSaved] = useState(getLLMSettings);
  const [id, setId] = useState(saved.selectedProvider);
  const [drafts, setDrafts] = useState(saved.providers);
  const [visible, setVisible] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [filter, setFilter] = useState('');
  const [notice, setNotice] = useState<Notice>();
  const [busy, setBusy] = useState<Task>();
  const current = useRef<AbortController | null>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const profile = drafts[id] ?? newProfile(id);
  const preset = PROVIDERS[id];
  const target = preview(profile);
  const localOnly = saved.prioritizeGeminiNano;
  const choices = preset?.models ?? [];
  const matching = models.filter(model => model.toLowerCase().includes(filter.trim().toLowerCase()));
  const isDraft = !!id && (id !== saved.selectedProvider || JSON.stringify(profile) !== JSON.stringify(saved.providers[id]));
  const custom = Object.keys(drafts).filter(key => key.startsWith('custom:'));

  useEffect(() => {
    if (notice && (!id || window.innerHeight <= 510)) noticeRef.current?.scrollIntoView({ block: 'nearest' });
  }, [notice, id]);

  function reset(clearModels = true) {
    current.current?.abort();
    current.current = null;
    setBusy(undefined);
    setNotice(undefined);
    setVisible(false);
    if (clearModels) {
      setModels([]);
      setFilter('');
    }
  }
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key !== SETTINGS_KEY) return;
      reset();
      const next = getLLMSettings();
      // Keep unsaved work for other providers. Never resurrect a profile removed in another tab.
      const merged = { ...next.providers };
      for (const [key, draft] of Object.entries(drafts)) {
        if (JSON.stringify(saved.providers[key]) === JSON.stringify(next.providers[key])) merged[key] = draft;
      }
      const keepDraft = isDraft && merged[id] === profile;
      setSaved(next);
      setDrafts(merged);
      setId(keepDraft ? id : next.selectedProvider);
      setNotice({ kind: 'info', text: keepDraft ? '其他窗口更新了设置，已保留当前草稿。' : '已同步其他窗口保存的设置。' });
    }
    window.addEventListener('storage', sync);
    return () => {
      current.current?.abort();
      window.removeEventListener('storage', sync);
    };
  }, [saved, drafts, id, isDraft]);

  function select(next: string) {
    reset();
    if (next === 'custom') {
      next = 'custom:' + crypto.randomUUID();
      setDrafts(prev => ({ ...prev, [next]: newProfile(next) }));
    }
    setId(next);
  }

  function edit(change: Partial<ProviderConfig>) {
    setNotice(undefined);
    if ('baseUrl' in change || 'protocol' in change || 'apiKey' in change || 'exactUrl' in change) setModels([]);
    const next = { ...profile, ...change };
    if (change.baseUrl) next.protocol = protocolFromUrl(change.baseUrl) ?? next.protocol;
    if ('baseUrl' in change && profile.apiKey && profile.baseUrl && (!target || preview(next)?.url !== target.url)) {
      next.apiKey = '';
      setVisible(false);
      setNotice({ kind: 'info', text: '接口地址已更改，请重新填写该地址的密钥。' });
    }
    setDrafts(prev => ({ ...prev, [id]: next }));
  }

  function toggleLocal(enabled: boolean) {
    reset();
    try {
      setSaved(saveLLMSettings({ ...getLLMSettings(), prioritizeGeminiNano: enabled }));
    } catch { setNotice({ kind: 'error', text: '未能保存本地模式设置，请检查浏览器存储。' }); }
  }

  async function run(task: Task) {
    reset(false);
    const controller = new AbortController();
    current.current = controller;
    setBusy(task);
    const permissionHint = setTimeout(() => {
      if (current.current === controller && target) {
        setNotice({ kind: 'info', text: '正在等待浏览器授权，请核对站点 ' + new URL(target.url).hostname + '。' });
      }
    }, 400);
    try {
      if (localOnly) throw new Error('请先关闭仅本地模式。');
      await authorize(profile, task === 'list');
      clearTimeout(permissionHint);
      controller.signal.throwIfAborted();
      setNotice(undefined);
      if (task === 'list') {
        const ids = await listModels(profile, controller.signal);
        controller.signal.throwIfAborted();
        setFilter('');
        setModels(ids);
        setNotice({ kind: 'ok', text: '已获取 ' + ids.length + ' 个模型，请选择支持文本生成的模型。' });
      } else if (task === 'test') {
        await testLLMConnection(profile, controller.signal);
        controller.signal.throwIfAborted();
        setNotice({ kind: 'ok', text: '连接成功，已收到模型回复。' });
      } else {
        const previous = getLLMSettings();
        if (previous.prioritizeGeminiNano) throw new Error('仅本地模式已开启。');
        const name = profile.name.trim() || new URL(profile.baseUrl).host;
        const next = saveLLMSettings({ ...previous, selectedProvider: id,
          providers: { ...previous.providers, [id]: { ...profile, name } } });
        setDrafts(prev => ({ ...prev, [id]: next.providers[id] }));
        setSaved(next);
        setNotice({ kind: 'ok', text: '已保存并启用。所有书签 AI 功能将使用此配置。' });
      }
    } catch (error) {
      if (!controller.signal.aborted) setNotice({ kind: 'error', text: error instanceof DOMException
        ? '浏览器未能完成操作，请检查站点权限与本地存储。' : (error as Error).message + (task === 'list' ? ' 也可以手动填写模型 ID。' : '') });
    } finally {
      clearTimeout(permissionHint);
      if (current.current === controller) { setBusy(undefined); current.current = null; }
    }
  }

  function forget() {
    if (saved.providers[id] && !confirm('删除这份配置及其本地密钥？其他服务商不受影响。')) return;
    const previous = getLLMSettings();
    delete previous.providers[id];
    if (id === previous.selectedProvider) previous.selectedProvider = '';
    try {
      const next = saveLLMSettings(previous);
      setSaved(next);
      setDrafts(prev => { const copy = { ...prev }; delete copy[id]; return copy; });
      select(next.selectedProvider);
      setNotice({ kind: 'info', text: '已移除配置。' });
    } catch { setNotice({ kind: 'error', text: '未能删除配置，请检查浏览器存储。' }); }
  }

  const feedback = notice && <p ref={noticeRef} role="status" className={'model-notice ' + notice.kind}>{notice.text}</p>;
  return <div className="model-settings">
    <div className="flex items-center gap-2 mb-3">
      <div className="flex-1 min-w-0 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-base font-semibold">当前模型</h2>
        <p className="text-sm text-gray-600 break-anywhere" data-testid="active-model">
          {activeModelName(saved)}
        </p>
      </div>
      <span className="scope-pill">{localOnly ? '仅本地' : isDraft ? '编辑中 · 尚未启用' : saved.selectedProvider ? 'API 已启用' : '未设置'}</span>
    </div>
    <LocalModelSettings enabled={localOnly} onChange={toggleLocal} />
    {!localOnly && <>
      <fieldset disabled={!!busy} className="model-fields">
        <div className="field full">
          <div className="field-label">
            <label htmlFor="provider">服务商</label>
            <button type="button" className="text-link" onClick={() => select('custom')}>＋ 自定义接口</button>
          </div>
          <select id="provider" value={id} onChange={event => select(event.target.value)}>
            <option value="">请选择服务商</option>
            {Object.entries(PROVIDERS).map(([key, value]) =>
              <option key={key} value={key}>{value.name}{saved.providers[key] ? ' · 已保存' : ''}</option>)}
            {custom.map((key, i) => <option key={key} value={key}>
              {drafts[key].name || '自定义接口 ' + (i + 1)}{saved.providers[key] ? ' · 已保存' : ' · 草稿'}
            </option>)}
            <option value="custom">＋ 新建自定义接口</option>
          </select>
        </div>
        {id && <>
          {!preset && <div className="field">
            <label htmlFor="profile-name">名称（选填）</label>
            <input id="profile-name" value={profile.name} placeholder="例如，公司网关"
              onChange={event => edit({ name: event.target.value })} maxLength={80} />
          </div>}
          {(!preset || id === 'openai') && <div className={preset ? 'field full' : 'field'}>
            <label htmlFor="protocol">接口协议</label>
            <select id="protocol" value={profile.protocol}
              onChange={event => edit({ protocol: event.target.value as Protocol })}>
              {Object.entries(PROTOCOLS).filter(([key]) => !preset || key === profile.protocol || (id === 'openai' && key !== 'messages'))
                .map(([key, value]) => <option key={key} value={key}>{value.name}</option>)}
            </select>
          </div>}
          {!preset && <div className="field full">
            <div className="field-label">
              <label htmlFor="customApiUrl">{profile.exactUrl ? '完整请求地址' : 'API 基础地址'}</label>
              <label className="check"><input type="checkbox" checked={profile.exactUrl}
                onChange={event => edit({ exactUrl: event.target.checked })} />原样使用地址</label>
            </div>
            <input type="url" id="customApiUrl" value={profile.baseUrl} autoComplete="off" spellCheck={false}
              placeholder={'https://api.example.com/v1' + (profile.exactUrl ? PROTOCOLS[profile.protocol].path : '')}
              onChange={event => edit({ baseUrl: event.target.value })} />
          </div>}
          {target ? <p className="full endpoint-preview">
            {preset && id !== 'openai' ? PROTOCOLS[profile.protocol].name : '请求地址'} · <code>{target.url}</code></p> :
            <p className="full endpoint-preview">{profile.exactUrl ? '请填写完整的模型请求地址，不会自动追加路径。' :
              '填写 HTTPS 地址或本机地址，例如 http://localhost:11434/v1。'}</p>}
          <div className="field full">
            <div className="field-label">
              <label htmlFor="apiKey">API Key{target?.local && '（本机可留空）'}</label>
              {preset && <a className="text-link" href={preset.websiteUrl} target="_blank" rel="noopener noreferrer">
                {target?.local ? '服务说明' : '获取密钥'} ↗</a>}
            </div>
            <div className="relative">
              <input id="apiKey" type={visible ? 'text' : 'password'} value={profile.apiKey}
                autoComplete="off" spellCheck={false} style={{ paddingRight: '4rem' }}
                onChange={event => edit({ apiKey: event.target.value })} />
              <button className="absolute inset-y-0 right-3 text-gray-600 text-xs" type="button"
                onClick={() => setVisible(!visible)}>{visible ? '隐藏' : '显示'}</button>
            </div>
          </div>
          <div className="field full">
            <div className="field-label">
              <label htmlFor="model">模型 ID</label>
              {models.length ? <button className="text-link" onClick={() => { setModels([]); setNotice(undefined); }}>手动填写</button> :
                <button className="text-link" onClick={() => run('list')}>{busy === 'list' ? '获取中…' : '获取模型列表'}</button>}
            </div>
            {models.length ? <>
              {models.length > 8 && <input type="search" aria-label="筛选模型" value={filter}
                placeholder={'在 ' + models.length + ' 个模型中搜索'} onChange={event => setFilter(event.target.value)} />}
              <select id="model" aria-label="可用模型" value={profile.model} onChange={event => edit({ model: event.target.value })}>
                <option value="">{matching.length ? '从 ' + matching.length + ' 个模型中选择' : '没有匹配的模型'}</option>
                {profile.model && !matching.includes(profile.model) && <option value={profile.model}>{profile.model}（当前填写）</option>}
                {matching.map(model => <option key={model} value={model}>{model}</option>)}
              </select>
              {filter && <p className="text-xs text-gray-600" role="status">{matching.length ? '匹配 ' + matching.length + ' 个模型' : '没有找到匹配项，可换个关键词或手动填写。'}</p>}
            </> : <>
              <input id="model" list="model-ids" value={profile.model} autoComplete="off" spellCheck={false}
                placeholder={choices.length ? '选择或输入模型 ID' : '输入模型 ID，或从接口获取'}
                onChange={event => edit({ model: event.target.value })} />
              <datalist id="model-ids">{choices.map(model => <option key={model} value={model} />)}</datalist>
            </>}
          </div>
          <label className="check full"><input type="checkbox" checked={profile.stream}
            onChange={event => edit({ stream: event.target.checked })} />启用流式响应（不支持时可关闭）</label>
        </>}
      </fieldset>
      {id ? <p className="model-help">密钥以明文保存在本机扩展中，不随书签导出。整理时会发送相关标题、网址、标签和目录。测试只发一条短指令，可能计费。</p> :
        <p className="model-help">选择服务商或添加兼容接口，测试连接后保存并启用。搜索和收藏无需配置模型。</p>}
    </>}
    {(localOnly || !id) && feedback}
    {!localOnly && id && <div className="model-footer">
      {feedback}
      <div className="model-actions">
      {busy ? <button className="secondary-btn" onClick={() => reset(false)}>取消</button> :
        (saved.providers[id] || !preset) && <button className="text-red-700 text-sm" onClick={forget}>
          {saved.providers[id] ? '删除配置' : '丢弃草稿'}
        </button>}
      <div className="flex gap-2 flex-wrap ml-auto">
        <button disabled={!!busy} className="secondary-btn" onClick={() => run('test')}>
          {busy === 'test' ? '测试中…' : '测试连接'}
        </button>
        <button disabled={!!busy} className="primary-btn" onClick={() => run('save')}>
          {busy === 'save' ? '保存中…' : '保存并启用'}
        </button>
      </div>
      </div>
    </div>}
  </div>;
}
