// Exercise the actual UI and model services against a disposable bookmark tree.
import React from 'react';
import { createRoot } from 'react-dom/client';
import LocalModelSettings from '../../src/pages/newtab/components/LocalModelSettings';
import AddBookmarkForm from '../../src/pages/newtab/components/AddBookmarkForm';
import { organizeBookmarksBatch } from '../../src/services/bookmarkOrganizeService';
import { getLLMSettings, saveLLMSettings } from '../../src/lib/llmUtils';

const examples = [
  ['快速入门 – React 中文文档','https://zh-hans.react.dev/learn'],
  ['通义千问 Qwen3-ASR：多语言语音识别模型','https://github.com/QwenLM/Qwen3-ASR'],
  ['故宫博物院 · 清明上河图卷','https://www.dpm.org.cn/collection/paint/228226.html'],
  ['下厨房｜番茄炒蛋的家常做法','https://www.xiachufang.com/recipe/'],
  ['人人都是产品经理｜如何做好用户访谈？','https://www.woshipm.com/user-research/'],
];
const dirs = ['编程开发','人工智能','艺术与历史','美食烹饪','产品与设计','旅行']
  .map((title,i) => ({id:String(i+10),title,children:[],syncing:false}));
const rows = examples.map(([title,url],i)=>({id:String(i+100),title,url,parentId:'1',syncing:false}));
const roots = [{id:'1',title:'书签栏',children:[...dirs,...rows],syncing:false}];
if (location.hostname !== '127.0.0.1' || chrome.bookmarks) throw new Error('Use an isolated loopback page');
Object.assign(chrome, {bookmarks: {
  getTree(callback?: Function) {const tree=[{id:'0',children:roots}];callback?.(tree);return Promise.resolve(tree);},
  create: async () => {throw new Error('Read-only fixture');},
}});
saveLLMSettings({...getLLMSettings(),prioritizeGeminiNano:true});
function Demo(){
  const [report,setReport] = React.useState('');
  const [busy,setBusy]=React.useState(false);
  const [enabled,setEnabled]=React.useState(true);
  async function batch(){
    const t=performance.now();
    setBusy(true);
    try{
      const lines:string[]=[];
      await organizeBookmarksBatch(roots,roots,p=>setReport(p.currentStatus),async plan=>{
        for(const item of plan)lines.push([rows.find(b=>b.id===item.bookmarkId)?.title,
          dirs.find(d=>d.id===item.newParentId)?.title ?? '未匹配',item.tags?.join(' · '),item.originalTags?.join(' · ')].join(' | '));
      });
      setReport(lines.join('\n')+'\n用时 '+Math.round(performance.now()-t)+' ms');
    }catch(e){setReport(String(e));}finally{setBusy(false);}
  }
  return <>
    <LocalModelSettings enabled={enabled} onChange={value=>{
      saveLLMSettings({...getLLMSettings(),prioritizeGeminiNano:value});setEnabled(value);
    }}/>
    {enabled && <>
      <AddBookmarkForm initialTitle={examples[0][0]} initialUrl={examples[0][1]}/>
      <button disabled={busy} onClick={batch}>批量分析五条示例</button><pre>{report}</pre>
    </>}
  </>;
}
createRoot(document.querySelector('main')!).render(<Demo/>);
