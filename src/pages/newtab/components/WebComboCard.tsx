import React, { useState } from 'react';
import { uniqueLinks } from '../../../lib/home';
import { WebCombo } from '../types';
import type { CardSpaceControls } from '../hooks/useSpaces';
import { ItemCard } from './ItemCard';

interface WebComboCardProps {
  space: CardSpaceControls;
  combo: WebCombo;
  onEdit: (combo: WebCombo) => void;
  onDelete: (id: string) => void;
}

const WebComboCard: React.FC<WebComboCardProps> = ({ combo, onEdit, onDelete, space }) => {
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');
  const links = uniqueLinks(combo.urls);
  const handleCardClick = async () => {
    if (opening) return;
    setOpening(true);
    let failed = 0;
    for (const url of links) {
      try { await chrome.tabs.create({ url, active: false }); }
      catch { failed++; }
    }
    setError(!links.length ? '请编辑组合并添加有效链接。' : failed ? failed + ' 个网页未能打开。' : '');
    setOpening(false);
  };

  const actions = [
    {
      label: '编辑',
      icon: 'edit',
      onClick: () => onEdit(combo),
    },
    {
      label: '删除',
      icon: 'delete',
      onClick: () => onDelete(combo.id),
    },
  ];

  return (
    <div>
        <ItemCard
            space={space}
            href="#"
            onOpen={handleCardClick}
            title={combo.title}
            hostname={opening ? '正在打开…' : `${links.length} 个网页`}
            faviconUrl="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.72'%3E%3C/path%3E%3Cpath d='M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.72-1.72'%3E%3C/path%3E%3C/svg%3E"
            actions={actions}
        />
      {error && <p role="alert">{error}</p>}
    </div>
  );
};

export default WebComboCard;
