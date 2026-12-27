import { PROTOCOLS } from '../data/models';
import type { ProviderConfig, Protocol } from '../types/llm';

export type Message = { role: string; content: string };
const protocolIds = Object.keys(PROTOCOLS) as Protocol[];

export function protocolFromUrl(input: string) {
  try {
    const path = new URL(input.trim()).pathname.replace(/\/+$/, '');
    return protocolIds.find(id => path.endsWith(PROTOCOLS[id].path));
  } catch { return undefined; }
}

export function endpoint(profile: ProviderConfig, list = false) {
  let url: URL;
  try { url = new URL(profile.baseUrl.trim()); }
  catch { throw new Error('请填写完整的 API 地址，包括 https:// 或本机的 http://。'); }
  const local = ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new Error('远程接口需要 HTTPS。本机服务可使用 http://localhost 或 http://127.0.0.1。');
  }
  if (url.username || url.password || url.hash || url.search) {
    throw new Error('请移除地址中的凭据、查询参数和片段。密钥请填入 API Key。');
  }
  const path = url.pathname.replace(/\/+$/, '');
  const detected = protocolFromUrl(url.href);
  const suffix = detected && PROTOCOLS[detected].path;
  if (profile.exactUrl && list && !suffix) throw new Error('非标准接口无法推断模型列表地址，请手动填写模型 ID。');
  if (!profile.exactUrl || list) {
    const base = suffix ? path.slice(0, -suffix.length) : (path || '/v1');
    url.pathname = base + (list ? '/models' : PROTOCOLS[profile.protocol].path);
  }
  return { url: url.href, local, originPattern: url.protocol + '//' + url.hostname + '/*' };
}

export function validateProfile(profile: ProviderConfig, list = false) {
  const target = endpoint(profile, list);
  if (!target.local && !profile.apiKey.trim()) throw new Error('请填写此服务商的 API Key。');
  if (!list && !profile.model.trim()) throw new Error('请填写或选择模型 ID。');
  return target;
}

// Call only from a user gesture. Background tasks never open a permission prompt.
export async function authorize(profile: ProviderConfig, list = false) {
  const { originPattern } = validateProfile(profile, list);
  if (!await chrome.permissions.request({ origins: [originPattern] })) {
    throw new Error('未获得该站点的访问权限。可重新授权或选择其他接口。');
  }
}

function headersFor(profile: ProviderConfig) {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  const key = profile.apiKey.trim();
  if (profile.protocol === 'messages') {
    headers.set('anthropic-version', '2023-06-01');
    headers.set('anthropic-dangerous-direct-browser-access', 'true');
    if (key) headers.set('x-api-key', key);
  } else if (key) headers.set('Authorization', 'Bearer ' + key);
  return headers;
}

function requestBody(profile: ProviderConfig, messages: Message[], stream: boolean, test: boolean) {
  const common = { model: profile.model.trim(), stream };
  if (profile.protocol === 'messages') {
    const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
    return { ...common, max_tokens: test ? 256 : 4096, system: system || undefined,
      messages: messages.filter(m => m.role !== 'system') };
  }
  if (profile.protocol === 'responses') return { ...common, input: messages, store: false };
  return { ...common, messages };
}

function statusError(status: number) {
  const hints: Record<number, string> = {
    400: '请检查模型是否支持此协议和请求格式。', 401: '请核对 API Key。', 402: '请检查服务商账户余额。',
    403: '请检查密钥权限、服务区域或本机服务的来源限制。', 404: '请检查接口路径、模型 ID 和协议。',
    405: '请检查 API 地址，确认没有使用控制台网页地址。', 422: '模型不支持当前请求格式，请检查协议。',
    429: '请求过多或额度不足，请稍后重试或检查配额。',
  };
  return new Error('HTTP ' + status + ' · ' + (hints[status] || '服务暂不可用，请稍后重试。'));
}

// Never include raw response bodies, request headers or bookmark data in errors.
async function request<T>(profile: ProviderConfig, body: object | undefined, signal: AbortSignal | undefined,
  timeout: number, read: (response: Response) => Promise<T>) {
  const { url, originPattern } = validateProfile(profile, !body);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.throwIfAborted();
  signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, timeout);
  try {
    // An endpoint may accept cross-origin requests even after the user revoked site access.
    if (globalThis.chrome?.permissions?.contains && !await chrome.permissions.contains({ origins: [originPattern] })) {
      throw new Error('此接口尚未授权，请在「设置 → AI 模型」中测试连接并允许访问该站点。');
    }
    controller.signal.throwIfAborted();
    const response = await fetch(url, {
      method: body ? 'POST' : 'GET', headers: headersFor(profile), body: body && JSON.stringify(body),
      credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer', signal: controller.signal,
    });
    if (!response.ok) throw statusError(response.status);
    const result = await read(response);
    controller.signal.throwIfAborted();
    return result;
  } catch (error) {
    signal?.throwIfAborted();
    if (controller.signal.aborted) throw new Error('请求超时，请检查网络或更换模型后重试。');
    if (error instanceof SyntaxError) throw new Error('返回内容不是有效的 JSON，请核对 API 地址和协议。');
    if (error instanceof TypeError) throw new Error('无法连接接口，请检查地址、网络及站点权限，在设置中重新测试连接。');
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

export function listModels(profile: ProviderConfig, signal?: AbortSignal) {
  return request(profile, undefined, signal, 20000, async response => {
    const json = await response.json();
    const ids = Array.isArray(json?.data) ? json.data.map((m: {id?: string}) => m?.id)
      .filter((id: unknown): id is string => typeof id === 'string' && !!id.trim()) : [];
    if (!ids.length) throw new Error('没有找到可用的模型列表，可手动填写模型 ID。');
    return [...new Set<string>(ids.map((id: string) => id.trim()))].sort();
  });
}

function textParts(content: unknown) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter(part => ['text', 'output_text'].includes(part?.type) && typeof part.text === 'string')
    .map(part => part.text).join('');
}

function readText(protocol: Protocol, data: any) {
  if (data?.error || ['error', 'response.failed', 'response.incomplete'].includes(data?.type)
    || ['failed', 'incomplete'].includes(data?.status)) throw new Error('模型请求失败或输出不完整，请检查模型权限和输入长度。');
  if (['length', 'content_filter'].includes(data?.choices?.[0]?.finish_reason)
    || (data?.delta?.stop_reason ?? data?.stop_reason) === 'max_tokens') {
    throw new Error('模型输出被截断，请减小输入或更换模型。');
  }
  if (protocol === 'messages') {
    if (data?.delta?.type === 'text_delta') return textParts(data.delta.text);
    return textParts(data?.content);
  }
  if (protocol === 'responses') {
    if (data?.type === 'response.output_text.delta') return textParts(data.delta);
    if (Array.isArray(data?.output)) return data.output.map((item: any) => textParts(item?.content)).join('');
    return textParts(data?.output_text);
  }
  const choice = data?.choices?.[0];
  return textParts(choice?.delta?.content ?? choice?.message?.content);
}

async function receive(response: Response, protocol: Protocol, emit: (text: string) => void) {
  if (!response.body) throw new Error('接口没有返回内容。');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let json = '';
  let streaming = false;
  let complete = false;
  let hasText = false;
  function append(part: string) {
    if (part) emit(part);
    if (part.trim()) hasText = true;
  }
  function consume(line: string) {
    if (!line.trim() || /^(event:|id:|retry:|:)/.test(line)) return false;
    if (!line.startsWith('data:')) {
      if (!streaming) json += line + '\n';
      return false;
    }
    streaming = true;
    const raw = line.slice(5).trim();
    if (raw === '[DONE]') {
      complete = true;
      return true;
    }
    if (!raw) return false;
    const data = JSON.parse(raw);
    append(readText(protocol, data));
    if (protocol === 'responses' && data.type === 'response.completed') {
      // Some gateways send only a final snapshot. A snapshot following deltas must not be appended twice.
      const snapshot = readText(protocol, data.response);
      if (!hasText) append(snapshot);
      complete = true;
    } else if (protocol === 'messages' && data.type === 'message_stop') {
      complete = true;
    } else if (protocol === 'chat' && data.choices?.[0]?.finish_reason === 'stop') {
      complete = true;
    }
    return complete;
  }
  try {
    // Accept JSON-only gateways even when a streaming response was requested.
    let finished = false;
    while (!finished) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split(/\r?\n/);
      buffer = done ? '' : lines.pop()!;
      finished = lines.some(consume) || done;
    }
    if (!streaming && json.trim()) append(readText(protocol, JSON.parse(json)));
    if (streaming && !complete) throw new Error('流式响应提前中断，请重试或关闭流式响应。');
    if (!hasText) throw new Error('模型没有返回可用文本，请核对协议和模型 ID。');
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function runModel(profile: ProviderConfig, messages: Message[], signal?: AbortSignal,
  onUpdate?: (part: string) => void, test = false) {
  const stream = profile.stream && !!onUpdate;
  return request(profile, requestBody(profile, messages, stream, test), signal, test ? 45000 : 120000, async response => {
    let result = '';
    await receive(response, profile.protocol, part => {
      result += part;
      onUpdate?.(part);
    });
    return result;
  });
}

export async function testLLMConnection(profile: ProviderConfig, signal?: AbortSignal) {
  await runModel(profile, [{ role: 'user', content: 'Reply only with OK.' }], signal, () => {}, true);
}
