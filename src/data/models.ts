import type { Protocol, ProviderConfig } from '../types/llm';

export const PROTOCOLS = {
  chat: { name: 'OpenAI Chat Completions', path: '/chat/completions' },
  responses: { name: 'OpenAI Responses', path: '/responses' },
  messages: { name: 'Anthropic Messages', path: '/messages' },
};

interface Preset {
  name: string;
  baseUrl: string;
  websiteUrl: string;
  protocol?: Protocol;
  models?: string[];
}

// Suggestions only. The provider's model list and manual IDs are both supported.
export const PROVIDERS: Record<string, Preset> = {
  openai: {
    name: 'OpenAI', baseUrl: 'https://api.openai.com/v1',
    websiteUrl: 'https://platform.openai.com/api-keys', models: ['gpt-5-mini', 'gpt-4.1-mini'],
  },
  deepseek: {
    name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1',
    websiteUrl: 'https://platform.deepseek.com/api_keys',
  },
  anthropic: {
    name: 'Anthropic · Claude', baseUrl: 'https://api.anthropic.com/v1',
    websiteUrl: 'https://console.anthropic.com/settings/keys', protocol: 'messages',
  },
  gemini: {
    name: 'Google · Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    websiteUrl: 'https://aistudio.google.com/apikey',
  },
  dashscope: {
    name: '阿里云百炼 · 北京', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    websiteUrl: 'https://bailian.console.aliyun.com/', models: ['qwen-plus', 'qwen-flash'],
  },
  siliconflow: {
    name: '硅基流动 · SiliconFlow', baseUrl: 'https://api.siliconflow.cn/v1',
    websiteUrl: 'https://cloud.siliconflow.cn/account/ak',
    models: ['Qwen/Qwen3-30B-A3B-Instruct-2507', 'Qwen/Qwen3-Coder-30B-A3B-Instruct'],
  },
  openrouter: {
    name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1',
    websiteUrl: 'https://openrouter.ai/settings/keys',
    models: ['anthropic/claude-sonnet-4', 'openai/gpt-5-mini', 'google/gemini-2.5-flash', 'google/gemini-2.5-flash-lite', 'x-ai/grok-code-fast-1'],
  },
  ollama: {
    name: 'Ollama · 本机', baseUrl: 'http://localhost:11434/v1',
    websiteUrl: 'https://ollama.com/',
  },
};

export function newProfile(id: string): ProviderConfig {
  const preset = Object.hasOwn(PROVIDERS, id) ? PROVIDERS[id] : undefined;
  return {
    name: preset?.name ?? '', baseUrl: preset?.baseUrl ?? '', protocol: preset?.protocol ?? 'chat',
    exactUrl: false, apiKey: '', model: '', stream: true,
  };
}
