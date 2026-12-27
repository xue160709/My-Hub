import React from 'react';
import SettingsPage from '../newtab/components/SettingsPage';
import '@assets/styles/tailwind.css';
import '../newtab/Newtab.css';
import './Options.css';

export default function Options() {
  return <main className="options-page">
    <h1 className="mb-6 font-semibold text-xl">My Hub · 设置</h1>
    <SettingsPage />
  </main>;
}
