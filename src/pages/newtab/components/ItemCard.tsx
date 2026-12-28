import { useDismissMenu } from '../../../hooks/useDismissMenu';
import { Icon } from '../../../components/Icon';
import { spaces, viewNames } from '../../../lib/spaces';
import type { CardSpaceControls } from '../hooks/useSpaces';
import React, { useState, useRef } from 'react';


interface Action {
  label: string;
  icon: string;
  onClick: () => void;
}

interface ItemCardProps {
  // 核心数据
  space?: CardSpaceControls;
  href: string;
  title: string;
  hostname: string;
  faviconUrl?: string;
  type?: 'history' | 'bookmark';

  // 扩展元数据 (替代旧的 badges)
  footer?: React.ReactNode;
  timeLabel?: string;      // 格式化后的时间字符串，如 "2小时前"
  visitDays?: number;
  pageCount?: number;
  onShowPages?: () => void;
  onOpen?: () => void;
  visitCount?: number;     // 访问次数
  device?: string;         // 设备名称，如 "Laptop"

  // 功能模块
  tags?: string[];         // 书签标签
  actions?: Action[];      // 操作菜单项

  // 交互状态
  isMultiSelectMode?: boolean;
  isSelected?: boolean;
  onSelect?: () => void;
}

export const ItemCard: React.FC<ItemCardProps> = ({
  space,
  href,
  title,
  hostname,
  faviconUrl,
  tags,
  footer,
  timeLabel,
  visitCount,
  visitDays,
  pageCount,
  onShowPages,
  onOpen,
  device,
  actions,
  isMultiSelectMode = false,
  isSelected = false,
  onSelect,
}) => {
  const [showActions, setShowActions] = useState(false);
  const [failedIcon, setFailedIcon] = useState<string>();
  // Extension pages can use Chrome's favicon store without contacting a third-party icon service.
  const icon = faviconUrl || (location.protocol === 'chrome-extension:' && /^https?:\/\//i.test(href)
    ? chrome.runtime.getURL('/_favicon/') + '?pageUrl=' + encodeURIComponent(href) + '&size=32' : '');
  const dropdownRef = useRef<HTMLDivElement>(null);
  useDismissMenu(dropdownRef, showActions, setShowActions);

  const handleWrapperClick = (e: React.MouseEvent<HTMLDivElement>) => {
    // Don't navigate if clicking on an interactive element
    if (
        dropdownRef.current?.contains(e.target as Node) ||
        (e.target as HTMLElement).closest('button')
    ) {
        return;
    }
    
    if (isMultiSelectMode) {
      onSelect?.();
    } else {
      if (onOpen) return onOpen();
      window.open(href, '_blank', 'noopener,noreferrer');
    }
  };

  const metadataElements: React.JSX.Element[] = [];
  if (timeLabel) {
    metadataElements.push(
      <div key="time" className="flex items-center">
        {/* <Icon name="schedule" className="mr-2" /> */}
        <span>{timeLabel}</span>
      </div>
    );
  }
  if (visitDays !== undefined) metadataElements.push(<span key="days">{visitDays} 天</span>);
  if (visitCount !== undefined) {
    metadataElements.push(<span key="visits">{`${visitCount} 次访问`}</span>);
  }
  if (device) {
    metadataElements.push(<span key="device">{device}</span>);
  }

  const menu = [...(actions ?? [])];
  if (space) {
    for (const next of spaces) {
      if (space.placed !== next) menu.push({
        label: (space.placed ? '移至' : '加入') + viewNames[next],
        icon: next, onClick: () => space.onMove(next),
      });
    }
    if (space.placed) menu.push({ label: '移出空间', icon: 'remove', onClick: () => space.onMove() });
  }
  const actionMenu = !isMultiSelectMode && !!menu.length && (
    <div ref={dropdownRef} className="absolute top-2 right-2">
      <button
        aria-expanded={showActions}
        aria-label={'更多操作 · ' + title}
        onClick={e => {
          e.stopPropagation();
          setShowActions(!showActions);
        }}
        className="p-2 rounded-full transition-opacity opacity-0 focus-visible:opacity-100 group-hover:opacity-100 hover:bg-gray-100"
      >
        <Icon name="more" />
      </button>
      {showActions && (
        <div className="absolute right-0 mt-1 w-44 bg-white rounded-xl shadow-lg z-20 border border-gray-200">
          <div className="py-1">
            {menu.map(action => (
              <button
                key={action.label}
                onClick={e => {
                  e.stopPropagation();
                  if (space && e.detail === 0) dropdownRef.current?.querySelector('button')?.focus();
                  action.onClick();
                  setShowActions(false);
                }}
                className="flex w-full items-center px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 cursor-pointer"
              >
                <Icon name={action.icon} size={16} className="mr-2" />
                {action.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div
      draggable={space ? true : undefined}
      onDragStart={space && (event => {
        if ((event.target as Element).closest('button')) return event.preventDefault();
        setShowActions(false);
        space.onDragStart(event);
      })}
      onDragEnd={space?.onDragEnd}
      onClick={handleWrapperClick}
      className={`card relative flex flex-col p-4 no-underline group transition-all duration-200 min-h-[120px] cursor-pointer ${isSelected ? 'selected' : ''}`}
      tabIndex={isMultiSelectMode ? -1 : 0}
      onKeyDown={event => { if (event.key === 'Enter' && event.target === event.currentTarget) event.currentTarget.click(); }}
    >
      {isMultiSelectMode && (
        <div className="absolute top-4 left-4 z-10" onClick={e => e.stopPropagation()}>
           <input
            type="checkbox" aria-label={'选择 ' + title}
            checked={isSelected}
            onChange={onSelect}
            className="h-5 w-5 rounded border-gray-300 text-black focus:ring-black cursor-pointer accent-black"
          />
        </div>
      )}

      {/* -- Header -- */}
      <div className={`flex items-start pr-6 ${isMultiSelectMode ? 'pl-8' : ''}`}>
        {icon && icon !== failedIcon
          ? <img alt="" draggable={space ? false : undefined} loading="lazy" onError={() => setFailedIcon(icon)} className="w-6 h-6 mr-3 mt-1 shrink-0" src={icon} />
          : <span aria-hidden="true" className="w-6 h-6 mr-3 mt-1 shrink-0 rounded-md grid place-items-center bg-slate-100 text-slate-600 font-semibold">
              {Array.from(hostname.replace(/^www\./, '') || title)[0]?.toUpperCase() || '·'}
            </span>}
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-main text-sm leading-tight line-clamp-2" title={title}>
            {title}
          </h3>
          <p className="text-xs text-secondary truncate mt-1">{hostname}</p>
        </div>
      </div>
      
      {actionMenu}

      {/* -- Tags -- */}
      {tags && tags.length > 0 && (
          <div className={`flex items-center flex-wrap gap-2 text-xs mt-3 ${isMultiSelectMode ? 'pl-8' : ''}`}>
              {tags.map(tag => (
                  <span key={tag} className="px-2.5 py-0.5 bg-black text-white rounded-full text-xs">
                      {tag}
                  </span>
              ))}
          </div>
      )}

      {/* -- Footer (Metadata) -- */}
      {(metadataElements.length > 0 || footer || space?.label || !!pageCount) && (
        <div className={`flex items-center flex-wrap gap-y-1 text-xs text-secondary mt-auto pt-3 ${isMultiSelectMode ? 'pl-8' : ''}`}>
          {space?.label && <span className="space-label" data-space={space.label}>{viewNames[space.label]}</span>}
          {metadataElements.reduce<React.ReactNode[]>((acc, el, i) => {
            if (i > 0) {
              acc.push(<span key={`sep-${el.key}`} className="mx-1.5">·</span>);
            }
            acc.push(el);
            return acc;
          }, [])}
          {footer}
          {pageCount && onShowPages && (
            <button type="button" aria-haspopup="dialog" aria-label={title + ' · ' + pageCount + ' 个页面'}
              className="ml-auto pl-2 text-main font-medium hover:underline" onClick={onShowPages}>
              {pageCount} 个页面 ›
            </button>
          )}
        </div>
      )}
    </div>
  );
};
