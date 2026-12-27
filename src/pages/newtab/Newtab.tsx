import React, { useState } from 'react';
import '@pages/newtab/Newtab.css';
import { HomePage } from './components/HomePage';
import { HistoryPage } from './components/HistoryPage';
import { BookmarkPage } from './components/BookmarkPage';
import { Modal } from '../../components/Modal';
import { Icon } from '../../components/Icon';
import SettingsPage from './components/SettingsPage';

const pages = [
  { id: 'home', label: '首页', icon: 'home', component: HomePage },
  { id: 'bookmarks', label: '书签', icon: 'bookmark', component: BookmarkPage },
  { id: 'history', label: '历史', icon: 'history', component: HistoryPage },
];

export default function Newtab() {
  const [page, setPage] = useState(pages[0]);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  return (
    <div className="hub-shell">
      <nav className="hub-nav" aria-label="主导航">
        <h1>My Hub</h1>
        {pages.map(item => <button key={item.id} aria-current={page === item ? 'page' : undefined}
          onClick={() => setPage(item)}><Icon name={item.icon} />{item.label}</button>)}
        <button className="nav-settings" onClick={() => setIsSettingsOpen(true)}>
          <Icon name="settings" />设置
        </button>
      </nav>
      <div className="hub-content" key={page.id}>
        <page.component />
      </div>
      <Modal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} title="设置" widthClass="max-w-4xl">
        <SettingsPage />
      </Modal>
    </div>
  );
}
