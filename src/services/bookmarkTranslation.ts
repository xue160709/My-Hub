import type { ModelState } from './localModel';

type Direction = 'zh' | 'en';
type Engine = {
  translate(text: string, options?: { signal?: AbortSignal }): Promise<string>;
  destroy(): void;
};
type Pair = {sourceLanguage: Direction; targetLanguage: Direction};
type TranslatorAPI = {
  availability(pair: Pair): Promise<Exclude<ModelState, 'unsupported'>>;
  create(options: Pair & { signal?: AbortSignal }): Promise<Engine>;
};

const api = () => (globalThis as typeof globalThis & { Translator?: TranslatorAPI }).Translator;
const pair = (from: Direction): Pair => ({sourceLanguage: from, targetLanguage: from === 'zh' ? 'en' : 'zh'});
export const hasHan = (value: string) => /\p{Script=Han}/u.test(value);

export async function translationState(from: Direction): Promise<ModelState> {
  return api()?.availability(pair(from)) ?? 'unsupported';
}

// Chrome may consume a separate user activation for each direction.
export async function prepareTranslation(from: Direction, signal: AbortSignal) {
  const translator = await api()?.create({ ...pair(from), signal });
  if (!translator) throw new Error('当前浏览器没有提供内置翻译。');
  try {
    const text = await translator.translate(from === 'zh' ? '用户研究' : 'User research', {signal});
    if (!text.trim()) throw new Error('翻译未返回结果。');
    return text;
  } finally {
    translator.destroy();
  }
}

const terms = new Map([
  'React','React Native','JavaScript','TypeScript','Node.js','Next.js','Vue','Vue.js','Angular','Swift',
  'Python','Rust','Java','Go','C++','C#','GitHub','Git','Docker','Kubernetes','OpenAI','ChatGPT',
  'DeepSeek','Claude','VS Code','Visual Studio Code','OpenAI Codex','WebGL','CUDA','PyTorch','Whisper','Qwen','Qwen3-ASR','Gemini Nano','Chrome','macOS','iOS','Android','Figma','My Hub','RAG','MCP','GPU','CPU','LLMs','APIs',
  'AI','ML','ASR','LLM','NLP','API','SDK','SQL','HTML','CSS','JSON','HTTP','UX','UI','HCI','SEO',
].map(term => [term.toLowerCase(), term]));

// Match compound names before individual words so "React Native" stays intact in longer tags.
const compoundTerms = [...terms.values()].filter(name => name.includes(' '));
const tagTokens = new RegExp('(' + compoundTerms.join('|') + '|[a-zA-Z][\\w.+#-]*)', 'gi');

const glossary = new Map(Object.entries({
  'palace museum':'故宫博物院', 'chinese painting':'中国画',
  'documentation':'文档', 'chinese documentation':'中文文档', 'chinese':'中文',
  'speech recognition':'语音识别', 'multilingual':'多语言', 'artificial intelligence':'人工智能',
  'user interviews':'用户访谈', 'user interview':'用户访谈', 'user research':'用户研究',
  'product management':'产品管理', 'web development':'Web 开发', 'machine learning':'机器学习',
  'programming':'编程', 'open source':'开源', 'open-source':'开源', 'chinese art':'中国艺术',
}));

function vocabulary(title: string, prior: string[]) {
  const names = new Map(terms);
  // Preserve product names, acronyms and mixed-case identifiers found in the source.
  for (const token of title.match(/[a-zA-Z][\w.+#-]*/g) ?? []) {
    if (/[A-Z].*[A-Z]|[a-z][A-Z]|\d|[+#]/.test(token) && !names.has(token.toLowerCase())) {
      names.set(token.toLowerCase(), token);
    }
  }
  for (const tag of prior) if (!hasHan(tag) && !names.has(tag.toLowerCase())) names.set(tag.toLowerCase(), tag);
  return names;
}

export async function localizeTag(raw: string, title: string, prior: string[], translate: (s: string) => Promise<string>) {
  const key = raw.toLowerCase();
  const names = vocabulary(title, prior);
  if (/^interviews?$/.test(key)) {
    if (/访谈|用户研究|用户调研/.test(title)) return '访谈';
    if (/招聘|面试|求职/.test(title)) return '面试';
    if (/采访/.test(title)) return '采访';
    return raw;
  }
  if (hasHan(raw)) return raw;
  const art = /画卷|图卷|卷轴|博物|书画|绘画|故宫|山水画|清明上河图/.test(title);
  if (/^(?:hand\s*)?scrolls?$/.test(key)) {
    if (art) return '画卷';
    if (/滚动|网页|前端|浏览器|鼠标|屏幕/.test(title)) return '滚动';
    return raw;
  }
  if (key === 'chinese' && art) return '中国艺术';
  if (names.has(key)) return names.get(key)!;
  if (glossary.has(key)) return glossary.get(key)!;
  if (/^[A-Z]{2,8}$/.test(raw) || /^[\w.-]*\d[\w.-]*[a-zA-Z][\w.-]*$/.test(raw)) return raw;
  // Translate only the surrounding words, never an identifier embedded in a phrase.
  const pieces = raw.split(tagTokens);
  let pending = '';
  const parts: string[] = [];
  async function flush() {
    const text = pending.trim();
    if (text) parts.push(glossary.get(text.toLowerCase()) ?? await translate(text));
    pending = '';
  }
  for (const piece of pieces) {
    const name = names.get(piece.toLowerCase()) ?? (/^[A-Z]{2,8}$/.test(piece) ? piece : undefined);
    if (name) { await flush(); parts.push(name); }
    else pending += piece;
  }
  await flush();
  return parts.join(' ').trim() || raw;
}

const translations = new Map<string, string>();
export function remember<T>(cache: Map<string, T>, key: string, value: T, limit: number) {
  if (cache.size >= limit) cache.delete(cache.keys().next().value!);
  cache.set(key, value);
}

export async function withTranslation<T>(signal: AbortSignal | undefined, work: (
  english: (text: string) => Promise<string>, chinese: (text: string) => Promise<string>
) => Promise<T>) {
  const engines = new Map<Direction, Engine>();
  async function translate(from: Direction, text: string) {
    signal?.throwIfAborted();
    const key = from + ':' + text;
    const hit = translations.get(key);
    if (hit) return hit;
    let engine = engines.get(from);
    if (!engine) {
      const translator = api();
      if (!translator || await translationState(from) !== 'available') {
        throw new Error('请先到「设置 → AI 模型」准备' + (from === 'zh' ? '中译英' : '英译中') + '翻译包。');
      }
      signal?.throwIfAborted();
      engine = await translator.create({...pair(from), signal});
      engines.set(from, engine);
    }
    const value = (await engine.translate(text, {signal})).trim();
    signal?.throwIfAborted();
    if (!value) throw new Error('本地翻译没有返回结果。');
    remember(translations, key, value, 512);
    return value;
  }
  async function english(text: string) {
    if (!hasHan(text)) return text;
    // Keep Latin runs intact, including unfamiliar model names and versions.
    const output: string[] = [];
    for (const part of text.split(/([a-zA-Z][\w.+#-]*)/g)) {
      if (part.trim()) output.push(hasHan(part) ? await translate('zh', part.trim()) : part.trim());
    }
    return output.join(' ');
  }
  try {
    return await work(english, text => translate('en', text));
  } finally {
    engines.forEach(engine => engine.destroy());
  }
}
