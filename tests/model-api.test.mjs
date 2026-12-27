import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({
  stdin: { contents: `
    export * from './src/services/modelApi';
    export * from './src/lib/llmUtils';
    export * from './src/data/models';
    export { sendMessage } from './src/services/llmService';
    export { parseTagResponse } from './src/pages/newtab/hooks/useBookmarkAI';
  `, resolveDir: process.cwd() },
  bundle: true, platform: 'node', format: 'esm', write: false,
});
const api = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
const { normalizeSettings, getLLMSettings, saveLLMSettings, newProfile, endpoint, validateProfile, authorize,
  listModels, runModel, testLLMConnection, sendMessage, parseTagResponse } = api;
const profile = (id = 'openai') => ({ ...newProfile(id), model: 'test/model', apiKey: 'test-only-key' });
const messages = [{ role: 'system', content: 'rules' }, { role: 'user', content: 'example' }];
let saved;
globalThis.localStorage = { getItem: () => saved, setItem: (_, value) => { saved = value; } };

test('preserve exact legacy endpoints, provider-specific keys, custom model and local preference on round trip', () => {
  const raw = {
    selectedProvider: 'custom', selectedModel: 'custom', customModel: 'current', apiKey: 'active-key',
    customApiUrl: 'https://test.invalid/endpoint', prioritizeGeminiNano: true,
    providers: {
      siliconflow: { selectedModel: 'sf', apiKey: 'sf-key' },
      openrouter: { selectedModel: 'custom', customModel: 'router', apiKey: 'router-key' },
      'https://test.invalid/endpoint': { selectedModel: 'old', apiKey: 'old' },
      'https://second.invalid/chat': { selectedModel: 'second', apiKey: 'second-key' },
    },
  };
  const settings = normalizeSettings(raw);
  assert.equal(Object.keys(settings.providers).length, 4);
  assert.equal(settings.prioritizeGeminiNano, true);
  assert.equal(settings.providers.openrouter.model, 'router');
  assert.equal(settings.providers.siliconflow.apiKey, 'sf-key');
  const custom = settings.providers[settings.selectedProvider];
  assert.equal(custom.model, 'current');
  assert.equal(custom.apiKey, 'active-key');
  assert.equal(endpoint(custom).url, raw.customApiUrl);
  saveLLMSettings(settings);
  assert.deepEqual(getLLMSettings(), settings);
  assert.equal(saved.includes('"apiKey":"old"'), false);
  assert.equal(raw.providers.openrouter.selectedModel, 'custom');
});

test('legacy active and inactive presets do not share a key or trust stored preset hosts', () => {
  const settings = normalizeSettings({ selectedProvider: 'siliconflow', selectedModel: 'custom', customModel: 'A',
    apiKey: 'A-key', providers: { openrouter: { apiKey: 'B-key', selectedModel: 'B' }, siliconflow: { baseUrl: 'https://wrong.invalid' } } });
  assert.equal(settings.providers.siliconflow.baseUrl, 'https://api.siliconflow.cn/v1');
  assert.equal(settings.providers.siliconflow.model, 'A');
  assert.equal(settings.providers.openrouter.apiKey, 'B-key');
  assert.equal(settings.providers.openrouter.model, 'B');
  saved = '{';
  assert.equal(getLLMSettings().selectedProvider, '');
});

test('preset paths, custom base paths and full endpoint handling', () => {
  const paths = {
    openai: 'https://api.openai.com/v1/chat/completions',
    openrouter: 'https://openrouter.ai/api/v1/chat/completions',
    siliconflow: 'https://api.siliconflow.cn/v1/chat/completions',
    deepseek: 'https://api.deepseek.com/v1/chat/completions',
    gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    dashscope: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    anthropic: 'https://api.anthropic.com/v1/messages',
    ollama: 'http://localhost:11434/v1/chat/completions',
  };
  for (const [id, url] of Object.entries(paths)) assert.equal(endpoint(profile(id)).url, url);
  for (const path of ['', '/', '/v1/', '/v1/chat/completions/']) {
    assert.equal(endpoint({ ...profile(), baseUrl: 'https://test.invalid' + path }).url, 'https://test.invalid/v1/chat/completions');
  }
  const custom = { ...profile(), baseUrl: 'https://test.invalid/a/v1/responses', protocol: 'responses' };
  assert.equal(endpoint(custom, true).url, 'https://test.invalid/a/v1/models');
  assert.equal(endpoint(custom).url, custom.baseUrl);
  assert.throws(() => endpoint({ ...custom, baseUrl: 'https://test.invalid/endpoint', exactUrl: true }, true), /手动/);
});

test('deny insecure hosts and inline credentials, and allow keyless loopback only', () => {
  for (const baseUrl of ['http://server.invalid', 'https://user:key@example.org', 'file:///tmp/bad', 'https://test.invalid?key=abc', 'http://localhost.example.com', 'foo']) {
    assert.throws(() => validateProfile({ ...profile(), baseUrl }));
  }
  assert.throws(() => validateProfile({ ...profile(), apiKey: ' ' }), /API Key/);
  assert.throws(() => validateProfile({ ...profile(), model: ' ' }), /模型/);
  assert.equal(validateProfile({ ...profile(), apiKey: '', baseUrl: 'http://127.0.0.1:8080/v1' }).local, true);
});

test('recognize standard pasted endpoints without guessing the protocol for unrelated paths', () => {
  assert.equal(api.protocolFromUrl('https://gateway.invalid/v1/messages/'), 'messages');
  assert.equal(api.protocolFromUrl('https://gateway.invalid/custom/chat/completions'), 'chat');
  assert.equal(api.protocolFromUrl('http://localhost:4000/v1/responses'), 'responses');
  assert.equal(api.protocolFromUrl('https://gateway.invalid/custom'), undefined);
});

test('revoked site access stops the request even if the endpoint supports CORS', async () => {
  let count = 0;
  globalThis.chrome = { permissions: { contains: async () => false } };
  globalThis.fetch = async () => { count++; return Response.json({}); };
  try {
    await assert.rejects(runModel(profile(), messages), /尚未授权/);
    assert.equal(count, 0);
  } finally {
    delete globalThis.chrome;
  }
});

test('site access requested for the chosen host only, permission rejection fails before sending data', async () => {
  let permission;
  globalThis.chrome = { permissions: { request: async value => { permission = value; return false; } } };
  await assert.rejects(authorize(profile('deepseek')), /权限/);
  assert.deepEqual(permission, { origins: ['https://api.deepseek.com/*'] });
});

test('model list discovery handles empty model, deduplication and keyless local service', async () => {
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'http://localhost:11434/v1/models');
    assert.equal(init.method, 'GET');
    assert.equal(init.headers.has('Authorization'), false);
    return Response.json({ data: [{ id: 'z' }, { id: 'a' }, {}, { id: 'a' }] });
  };
  assert.deepEqual(await listModels(newProfile('ollama')), ['a', 'z']);
  globalThis.fetch = async () => Response.json({});
  await assert.rejects(listModels(profile()), /手动/);
});

test('connection probe and Chat Completions use same endpoint, auth and stream setting; no bookmark data in probe', async () => {
  let count = 0;
  globalThis.fetch = async (url, init) => {
    ++count;
    const body = JSON.parse(init.body);
    assert.equal(url, 'https://api.deepseek.com/v1/chat/completions');
    assert.equal(init.headers.get('Authorization'), 'Bearer test-only-key');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    assert.equal(body.model, 'test/model');
    assert.equal(body.stream, true);
    if (count === 1) assert.deepEqual(body.messages, [{ role: 'user', content: 'Reply only with OK.' }]);
    else assert.deepEqual(body.messages, messages);
    return Response.json({ choices: [{ message: { content: 'OK' } }] });
  };
  await testLLMConnection(profile('deepseek'));
  const parts = [];
  assert.equal(await runModel(profile('deepseek'), messages, undefined, chunk => parts.push(chunk)), 'OK');
  assert.deepEqual(parts, ['OK']);
  assert.equal(count, 2);
});

test('Claude native message uses isolated system instruction, correct authentication, text-only deltas', async () => {
  globalThis.fetch = async (url, init) => {
    assert.equal(init.headers.get('x-api-key'), 'test-only-key');
    assert.equal(init.headers.has('authorization'), false);
    assert.ok(init.headers.get('anthropic-version'));
    const body = JSON.parse(init.body);
    assert.equal(body.system, 'rules');
    assert.deepEqual(body.messages, [messages[1]]);
    assert.ok(body.max_tokens > 0);
    if (!body.stream) return Response.json({content:[{type:'text', text:'done'}]});
    return new Response('event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"标签"}}\n\ndata: {"type":"message_stop"}');
  };
  assert.equal(await runModel(profile('anthropic'), messages, undefined, () => {}), '标签');
  assert.equal(await runModel(profile('anthropic'), messages), 'done');
});

test('Responses supports both modes without duplicating the final message', async () => {
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const body = JSON.parse(init.body);
    assert.deepEqual(body.input, messages);
    assert.equal(body.store, false);
    const response = { output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: 'text' }] }] };
    if (!body.stream) return Response.json(response);
    return new Response('data: {"type":"response.output_text.delta","delta":"text"}\n\ndata: ' + JSON.stringify({ type: 'response.completed', response }));
  };
  const config = { ...profile(), protocol: 'responses' };
  assert.equal(await runModel(config, messages, undefined, () => {}), 'text');
  assert.equal(await runModel(config, messages), 'text');
});

test('disabling streaming preserves tag callbacks and complete folder responses', async () => {
  saveLLMSettings({ version: 2, selectedProvider: 'openrouter', providers: { openrouter: { ...profile('openrouter'), stream: false } } });
  globalThis.fetch = async (_, init) => {
    assert.equal(JSON.parse(init.body).stream, false);
    return Response.json({ choices: [{ message: { content: 'text' } }] });
  };
  for (const stream of [true, false]) {
    const events = [];
    await sendMessage(messages, {
      onUpdate: chunk => events.push(chunk), onError: assert.fail, onFinish: text => events.push(['finish', text]),
    }, undefined, { stream });
    assert.deepEqual(events, stream ? ['text', ['finish', undefined]] : [['finish', 'text']]);
  }
});

test('fail clearly on API errors, malformed, empty and truncated output, never echo upstream body or secrets', async () => {
  for (const response of [
    new Response('test-only-key', { status: 401 }), new Response('invalid test-only-key'),
    Response.json({ error: { message: 'test-only-key' } }), Response.json({ choices: [] }),
    new Response('data: {"choices":[{"delta":{"content":"partial"}}]}\ndata: {"choices":[{"finish_reason":"length"}]}'),
    new Response('data: {"type":"response.failed"}'), new Response('data: [DONE]'),
  ]) {
    globalThis.fetch = async () => response;
    await assert.rejects(runModel(profile(), messages), error => error.message.length > 0 && !error.message.includes('test-only-key'));
  }
});

test('abort does not fall back or issue a second call', async () => {
  const controller = new AbortController();
  let calls = 0;
  globalThis.fetch = async (_, { signal }) => {
    calls++;
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  };
  const pending = runModel(profile(), messages, controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  await assert.rejects(runModel(profile(), messages, controller.signal), { name: 'AbortError' });
  assert.equal(calls, 1);
});

test('require an SSE end signal before treating partial text as a usable suggestion', async () => {
  const streams = [
    ['chat', { choices: [{ delta: { content: 'partial' } }] }],
    ['responses', { type: 'response.output_text.delta', delta: 'partial' }],
    ['messages', { type: 'content_block_delta', delta: { type: 'text_delta', text: 'partial' } }],
  ];
  for (const [protocol, delta] of streams) {
    globalThis.fetch = async () => new Response('data: ' + JSON.stringify(delta) + '\n\n');
    await assert.rejects(runModel({ ...profile(), protocol }, messages, undefined, () => {}), /中断/);
  }
  globalThis.fetch = async () => new Response('data: {"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}');
  assert.equal(await runModel(profile(), messages), 'OK');
});

test('extract the outer container from a single suggestion with a preface', () => {
  assert.deepEqual(JSON.parse(api.extractJsonString('建议如下 [{"id":"7","tags":["A"]}]。')), [{id:'7',tags:['A']}]);
  assert.deepEqual(JSON.parse(api.extractJsonString('建议如下 {"tags":["B"]}。')), {tags:['B']});
});

test('tag generation accepts plain tags, JSON lists and fenced folder suggestions, never an invalid folder response', () => {
  assert.deepEqual(parseTagResponse('A， A、B\nC', false).tags, ['A','B','C']);
  assert.deepEqual(parseTagResponse('["one","two",{},null]', false).tags, ['one','two']);
  assert.deepEqual(parseTagResponse('```json\n{"tags":["书签"],"folder":"调研"}\n```', true), { tags:['书签'], folder:'调研' });
  assert.throws(() => parseTagResponse('no JSON', true));
});
