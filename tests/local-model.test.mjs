import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({
  stdin: { contents: `
    export { sendMessage } from './src/services/llmService';
    export { generateOrganizePlan } from './src/services/bookmarkOrganizeService';
    export { testLocalModel } from './src/services/localModel';
  `, resolveDir: process.cwd() },
  platform: 'node', format: 'esm', bundle: true, write: false,
});
const { sendMessage, generateOrganizePlan, testLocalModel } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
const settings = { selectedProvider: 'custom', selectedModel: 'test', customApiUrl: 'https://example.invalid', apiKey: 'mock', prioritizeGeminiNano: true };
globalThis.localStorage = { getItem: () => JSON.stringify(settings) };
const messages = [{ role: 'system', content: 'system' }, { role: 'user', content: 'input' }];
const calls = () => {
  const events = [];
  const callbacks = { onUpdate: text => events.push(text), onFinish: () => events.push('done'), onError: e => events.push(e.name) };
  return { events, callbacks };
};

test('local-only model never sends data to configured cloud, even on cancellation or unavailable model', async () => {
  let network = 0;
  globalThis.fetch = () => { network++; throw new Error('unexpected network'); };
  for (const state of ['unavailable', 'downloading', 'downloadable', 'available']) {
    const { events, callbacks } = calls();
    globalThis.LanguageModel = { availability: async () => state, create: async ({signal}) => signal.throwIfAborted() };
    await sendMessage(messages, callbacks, state === 'available' ? AbortSignal.abort() : undefined);
    assert.equal(events.length, 1);
    assert.ok(['Error','AbortError'].includes(events[0]));
  }
  assert.equal(network, 0);
});

test('local prompt separates system and user and releases session', async () => {
  let destroyed = false;
  const { events, callbacks } = calls();
  globalThis.LanguageModel = { availability: async () => 'available', create: async ({initialPrompts}) => {
    assert.deepEqual(initialPrompts, [{role:'system',content:'English'}]);
    return { prompt: async text => { assert.equal(text, 'React'); return 'JS, React'; }, destroy: () => { destroyed = true; } };
  }};
  await sendMessage(messages, callbacks, undefined, {stream:true, localSystem:'English',localInput:'React'});
  assert.deepEqual(events, ['JS, React','done']);
  assert.ok(destroyed);
});

test('download progress and inference failure clean up session', async () => {
  let destroyed = false, progress;
  globalThis.LanguageModel = { create: async ({monitor}) => {
    monitor({ addEventListener: (_, fn) => fn({ loaded: 0.25 }) });
    return {prompt: async () => {throw new Error('failed');},destroy: () => {destroyed=true;}};
  }};
  await assert.rejects(testLocalModel(new AbortController().signal, n => {progress=n;}), /failed/);
  assert.equal(progress,25);
  assert.ok(destroyed);
});

test('cloud handles split UTF-8, fragmented SSE lines and a single finish', async () => {
  settings.prioritizeGeminiNano = false;
  const { events, callbacks } = calls();
  const bytes = new TextEncoder().encode('data: {"choices":[{"delta":{"content":"标签"}}]}\r\n\r\ndata: [DONE]');
  globalThis.fetch = async () => new Response(new ReadableStream({start(c) {
    for (const byte of bytes) c.enqueue(Uint8Array.of(byte));
    c.close();
  }}));
  await sendMessage(messages, callbacks);
  assert.deepEqual(events, ['标签', 'done']);
});

test('reject unknown IDs, repeated moves, ambiguous folders and invalid tags', () => {
  const folders = [{title:'work',id:'1'},{title:'work',id:'2'},{title:'study',id:'3'}];
  const plan = generateOrganizePlan([
    {id:'a',folder:'work',tags:[' React ',null,'React','']},
    {id:'a',folder:'study'},{id:'b',folder:'study'},{id:'c',tags:['no']},
  ], folders, new Map([['a','https://a.test'],['b','https://b.test']]));
  assert.deepEqual(plan,[{bookmarkId:'a',url:'https://a.test',tags:['React']},{bookmarkId:'b',url:'https://b.test',newParentId:'3'}]);
});
