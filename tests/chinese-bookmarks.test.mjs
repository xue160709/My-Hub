import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({
  stdin: { contents: `
    export { suggestLocal } from './src/services/localBookmarks';
    export { localizeTag } from './src/services/bookmarkTranslation';
  `, resolveDir: process.cwd() },
  platform: 'node', format: 'esm', bundle: true, write: false,
});
const { suggestLocal, localizeTag } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
const row = {id:'1', title:'React 中文文档', url:'https://react.dev/'};
const available = async () => 'available';
function model(reply) {
  globalThis.LanguageModel = { availability: available, create: async () => ({
    prompt: async input => JSON.stringify(reply(JSON.parse(input))), destroy() {},
  }) };
}

test('protect identifiers and disambiguate terms by title', async () => {
  for (const [word, title, expected] of [
    ['react','React 文档','React'], ['ai','AI 工具','AI'], ['Qwen3-ASR','语音模型','Qwen3-ASR'],
    ['scroll','故宫图卷','画卷'], ['Scroll','网页滚动','滚动'], ['Scroll','未知','Scroll'],
    ['Interview','用户访谈','访谈'], ['Interview','面试','面试'], ['Chinese','中文文档','中文'],
    ['React Native Documentation','中文教程','React Native 文档'],
    ['React Documentation','中文教程','React 文档'], ['mySDK2','mySDK2 教程','mySDK2'],
  ]) assert.equal(await localizeTag(word,title,['react','ai'],assert.fail), expected);
});

test('translate both ways, keep original words, validate folder and cache only identical inputs', async () => {
  let calls = 0, closed = 0;
  globalThis.Translator = { availability: available, create: async ({sourceLanguage}) => ({
    translate: async text => {
      assert.doesNotMatch(text,/React|https/);
      return sourceLanguage === 'zh' ? (text === '开发' ? 'Development' : 'Chinese docs') : '教程';
    }, destroy() { closed++; },
  }) };
  model(input => {
    calls++;
    assert.equal(input.url,row.url);
    assert.match(input.title,/React Chinese docs/);
    return {tags:['React','Tutorial'],folder:'Development'};
  });
  const folders = [{id:'7',title:'开发'}];
  const [result] = await suggestLocal([row],{folders});
  assert.equal(result.folderId,'7');
  assert.deepEqual(result.originalTags,['React','Tutorial']);
  assert.deepEqual(result.tags,['React','教程']);
  assert.equal(closed,2);
  result.tags.pop();
  assert.equal((await suggestLocal([row],{folders}))[0].tags.length,2);
  assert.equal(calls,1);
  folders.push({id:'8',title:'Development'});
  assert.equal((await suggestLocal([row],{folders}))[0].folderId,undefined);
  assert.equal(calls,2);
});

test('English works without Translator, batch uses verified IDs and rejects missing rows', async () => {
  delete globalThis.Translator;
  const rows = ['10','11'].map(id => ({...row,id,title:'English'}));
  model(() => rows.slice().reverse().map(({id})=>({id,tags:[id],folder:'unknown'})));
  const result = await suggestLocal(rows);
  assert.deepEqual(result.map(r=>r.tags[0]),['10','11']);
  assert.equal(result[0].folderId,undefined);
  model(()=>[{id:'11',tags:['x']},{id:'11',tags:['y']}]);
  await assert.rejects(suggestLocal(rows,{prior:['new']}),/编号/);
});

test('missing language packs and cancellation stop local processing', async () => {
  globalThis.Translator = { availability: async () => 'downloadable', create: assert.fail };
  globalThis.LanguageModel = { availability: assert.fail };
  await assert.rejects(suggestLocal([{...row,title:'尚未准备'}]),/中译英/);
  await assert.rejects(suggestLocal([row],{signal:AbortSignal.abort()}),{name:'AbortError'});
});

test('translation failure closes both engines, and retry does not reuse a partial suggestion', async () => {
  const closed = [];
  let attempts = 0;
  globalThis.Translator = { availability: available, create: async ({sourceLanguage}) => ({
    translate: async () => {
      if (sourceLanguage === 'zh') return 'New topic';
      if (++attempts === 1) throw new Error('Translation interrupted');
      return '风景';
    },
    destroy() { closed.push(sourceLanguage); },
  }) };
  model(() => ({tags:['Scenery'],folder:null}));
  const rows = [{...row,title:'新的风景'}];
  await assert.rejects(suggestLocal(rows),/interrupted/);
  assert.deepEqual(closed,['zh','en']);
  assert.deepEqual((await suggestLocal(rows))[0].tags,['风景']);
});

test('only disambiguated paths select a folder and managed folders are excluded', async () => {
  const folders = ['Work','Home'].map(id => ({id,title:id,children:[{id:id+'1',title:'Books'}]}));
  folders.push({id:'managed',title:'Restricted',unmodifiable:'managed'});
  for (const [folder,expected] of [['Books',undefined],['Home / Books','Home1'],['Restricted',undefined]]) {
    model(()=>({tags:['Books'],folder}));
    const [result] = await suggestLocal([{...row,title:folder}],{folders});
    assert.equal(result.folderId,expected);
  }
});
