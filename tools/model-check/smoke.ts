import { sendMessage } from '../../src/services/llmService';
import { localInstructions, suggestionSchema } from '../../src/services/localModel';

async function check() {
  const report = document.querySelector('pre')!;
  const key = 'llm_settings';
  const previous = localStorage.getItem(key);
  const folders = JSON.stringify([{title:'Development'}, {title:'Music'}]);
  const sample = {title:'React documentation',url:'https://react.dev/'};
  try {
    localStorage.setItem(key, JSON.stringify({ prioritizeGeminiNano: true }));
    for (const batch of [false,true]) {
      const input = batch ? [{id:'1',...sample},{id:'2',title:'Music theory lessons',url:'https://www.musictheory.net/'}] : sample;
      await sendMessage([], {
        onUpdate: text => { report.textContent += text; },
        onFinish: () => {report.textContent += '\n';},
        onError: error => {report.textContent += error.message + '\n';}
      }, undefined, {stream:true,localSystem:localInstructions([],folders,batch),
        localInput:JSON.stringify(input),localSchema:suggestionSchema(batch)});
    }
  } finally {
    if (previous === null) localStorage.removeItem(key);
    else localStorage.setItem(key,previous);
    report.textContent += '检测结束';
  }
}
document.querySelector('button')!.addEventListener('click',check,{once:true});
