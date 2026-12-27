import { getLLMSettings } from '../lib/llmUtils';
import { runModel, type Message } from './modelApi';

import { modelState } from './localModel';

type SendMessageCallbacks = {
    onUpdate: (chunk: string) => void;
    onFinish: (fullText?: string) => void; // Can receive the full text in non-stream mode
    onError: (error: Error) => void;
};

type SendMessageOptions = {
    stream?: boolean;
    localSystem?: string;
    localInput?: string;
    localSchema?: object;
};

async function tryGeminiNano(
    messages: Message[],
    callbacks: SendMessageCallbacks,
    abortSignal: AbortSignal | undefined,
    options: SendMessageOptions
) {
    abortSignal?.throwIfAborted();
    const state = await modelState();
    if (state !== 'available') throw new Error('本地模型尚未就绪，请在设置中下载或检测。状态 ' + state);
    const session = await LanguageModel.create({
      signal: abortSignal,
      initialPrompts: [{ role: 'system', content: options.localSystem ?? messages[0].content }],
    });
    try {
      const input = options.localInput ?? messages[messages.length - 1].content;
      const result = await session.prompt(input, { signal: abortSignal, responseConstraint: options.localSchema });
      abortSignal?.throwIfAborted();
      if (!result.trim()) throw new Error('本地模型返回空内容');
      if (options.stream !== false) {
        callbacks.onUpdate(result);
        callbacks.onFinish();
      } else {
        callbacks.onFinish(result);
      }
    } finally {
      session.destroy();
    }
}

/**
 * 向 LLM 发送消息并获取流式响应
 * @param messages 聊天消息列表
 * @param callbacks 事件回调函数
 * @param abortSignal AbortSignal to abort the request
 */
export async function sendMessage(
  messages: Message[],
  callbacks: SendMessageCallbacks,
  abortSignal?: AbortSignal,
  options: SendMessageOptions = { stream: true }
) {
  const settings = getLLMSettings();
  if (settings.prioritizeGeminiNano) {
    try {
      await tryGeminiNano(messages, callbacks, abortSignal, options);
    } catch (error) {
      callbacks.onError(error as Error);
    }
    return;
  }

  const profile = settings.providers[settings.selectedProvider];
  if (!profile) return callbacks.onError(new Error('请先在「设置 → AI 模型」中配置服务商，或启用 Chrome 本地模型。'));

  try {
    const stream = options.stream !== false;
    const result = await runModel(profile, messages, abortSignal, stream ? callbacks.onUpdate : undefined);
    callbacks.onFinish(stream ? undefined : result);
  } catch (error) {
    callbacks.onError(error as Error);
  }
}
