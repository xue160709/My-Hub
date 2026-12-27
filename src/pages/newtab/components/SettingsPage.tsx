import React, { useState } from 'react';
import GeneralSettings from './GeneralSettings';
import LLMSettings from './LLMSettings';
import './settings.css';

export default function SettingsPage() {
  const [active, setActive] = useState('model');
  return (
    <div className="settings-layout">
      <nav aria-label="设置分类">
        <button aria-pressed={active === 'model'} onClick={() => setActive('model')}>AI 模型</button>
        <button aria-pressed={active === 'general'} onClick={() => setActive('general')}>通用与数据</button>
      </nav>
      <section className="settings-panel">
        <div hidden={active !== 'model'}><LLMSettings /></div>
        <div hidden={active !== 'general'}><GeneralSettings /></div>
      </section>
    </div>
  );
}
