import type { LLMSettings, ProviderConfig } from '../types/llm';
import { newProfile, PROVIDERS, PROTOCOLS } from '../data/models';

export const SETTINGS_KEY = 'llm_settings';
const text = (input: unknown) => typeof input === 'string' ? input.trim() : '';

export function normalizeSettings(raw: unknown): LLMSettings {
  const settings: LLMSettings = { version: 2, prioritizeGeminiNano: false, selectedProvider: '', providers: {} };
  if (!raw || typeof raw !== 'object') return settings;
  const data = raw as Record<string, unknown>;
  settings.prioritizeGeminiNano = data.prioritizeGeminiNano === true;
  const selected = text(data.selectedProvider);
  const stored = (data.providers && typeof data.providers === 'object' ? data.providers : {}) as Record<string, Partial<ProviderConfig>>;
  const saved = settings.providers;
  if (data.version === 2) {
    for (const [id, profile] of Object.entries(stored)) {
      if (!profile || !(Object.hasOwn(PROVIDERS, id) || id.startsWith('custom:'))) continue;
      const defaults = newProfile(id);
      saved[id] = {
        name: defaults.name || text(profile.name),
        baseUrl: defaults.baseUrl || text(profile.baseUrl),
        protocol: profile.protocol && Object.hasOwn(PROTOCOLS, profile.protocol) ? profile.protocol : defaults.protocol,
        exactUrl: !defaults.baseUrl && profile.exactUrl === true,
        apiKey: text(profile.apiKey), model: text(profile.model), stream: profile.stream !== false,
      };
    }
    if (Object.hasOwn(saved, selected)) settings.selectedProvider = selected;
    return settings;
  }

  // Legacy settings stored the active values twice and keyed custom profiles by URL.
  // Keep the exact endpoint used by the previous version, including nonstandard paths.
  function legacy(value: unknown) {
    const config = (value ?? {}) as Record<string, unknown>;
    const model = text(config.selectedModel);
    return { apiKey: text(config.apiKey), model: model && model !== 'custom' ? model : text(config.customModel) };
  }
  const active = legacy(data);
  function migrate(id: string, old: unknown, current: boolean, url?: string) {
    const prior = legacy(old);
    const apiKey = (current && active.apiKey) || prior.apiKey;
    const model = (current && active.model) || prior.model;
    if (!current && !apiKey && !model) return;
    saved[id] = { ...newProfile(id), apiKey, model };
    if (url) {
      const name = (() => { try { return new URL(url).host; } catch { return '自定义接口'; } })();
      Object.assign(saved[id], { name, baseUrl: url, exactUrl: true });
    }
    if (current) settings.selectedProvider = id;
  }
  for (const id of Object.keys(PROVIDERS)) {
    if (stored[id] || selected === id) migrate(id, stored[id], selected === id);
  }
  const currentUrl = selected === 'custom' ? text(data.customApiUrl) : '';
  const urls = new Set(Object.keys(stored).filter(key => /^https?:\/\//i.test(key)));
  if (currentUrl) urls.add(currentUrl);
  let index = 0;
  for (const url of urls) migrate('custom:legacy-' + ++index, stored[url], currentUrl === url, url);
  return settings;
}

export function getLLMSettings(): LLMSettings {
  try { return normalizeSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null')); }
  catch { return normalizeSettings(null); }
}

export function saveLLMSettings(settings: LLMSettings) {
  const normalized = normalizeSettings(settings);
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(normalized));
  return normalized;
}

export function activeModelName(settings = getLLMSettings()) {
  if (settings.prioritizeGeminiNano) return 'Chrome 本地模型';
  const profile = settings.providers[settings.selectedProvider];
  return profile?.model ? profile.name + ' · ' + profile.model : '尚未配置模型';
}

// 从 LLM 输出中提取 JSON 字符串（兼容 ```json 代码块与带前后杂讯的文本）
export function extractJsonString(text: string): string | null {
  if (!text) return null;
  const fencedMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1] : text;
  const trimmed = candidate.trim();
  try {
    JSON.parse(trimmed);
    return trimmed;
  } catch {}
  // Start with the outer container. In a one-item batch, the inner object is also valid JSON.
  const candidates = ['{}', '[]'].map(pair => ({
    start: trimmed.indexOf(pair[0]), end: trimmed.lastIndexOf(pair[1]),
  })).filter(({ start, end }) => start >= 0 && end > start).sort((a, b) => a.start - b.start);
  for (const { start, end } of candidates) {
    const slice = trimmed.slice(start, end + 1);
    try {
      JSON.parse(slice);
      return slice;
    } catch {}
  }
  return null;
}

// 去除任意代码块围栏，返回内部纯文本
export function unwrapCodeFence(text: string): string {
  if (!text) return '';
  const fenced = text.match(/```(?:\w+)?\s*([\s\S]*?)```/);
  return (fenced ? fenced[1] : text).trim();
}
