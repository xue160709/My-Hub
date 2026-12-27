import React, { useEffect, useState } from 'react';
import { activeModelName, SETTINGS_KEY } from '../lib/llmUtils';

export default function ActiveModel() {
  const [name, setName] = useState(() => activeModelName());
  useEffect(() => {
    const reload = (event: StorageEvent) => { if (event.key === SETTINGS_KEY) setName(activeModelName()); };
    window.addEventListener('storage', reload);
    return () => window.removeEventListener('storage', reload);
  }, []);
  return <div className="flex items-center justify-between gap-3 text-xs text-gray-600 my-3">
    <span className="min-w-0 truncate" title={name}>AI · {name}</span>
    <button className="shrink-0 underline underline-offset-2" onClick={() => chrome.runtime.openOptionsPage()}>模型设置</button>
  </div>;
}
