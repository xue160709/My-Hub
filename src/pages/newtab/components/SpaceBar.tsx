import React from 'react';
import { spaces, viewNames, type HomeView } from '../../../lib/spaces';
import { Icon } from '../../../components/Icon';
import type { useSpaces } from '../hooks/useSpaces';

type Props = {
  model: ReturnType<typeof useSpaces>;
  searching: boolean;
  onSelect: (view: HomeView) => void;
};

export function SpaceBar({ model, searching, onSelect }: Props) {
  const { view, cards, dragging, target, notice, undo } = model;
  return (
    <div className="space-bar" data-dragging={dragging || undefined}>
      <div className="space-switch" role="group" aria-label="首页空间">
        <button aria-pressed={!searching && view === 'overview'} onClick={() => onSelect('overview')}>
          <Icon name="overview" size={16} />总览
        </button>
        {spaces.map(space => (
          <button key={space} data-space={space} data-target={target === space || undefined}
            aria-label={viewNames[space]} aria-pressed={!searching && view === space}
            onClick={() => onSelect(space)} {...model.dropProps(space)}>
            <Icon name={space} size={17} />{viewNames[space]}
            <span className="space-count">{cards[space].length}</span>
          </button>
        ))}
      </div>
      <div role="status" className="space-feedback" data-error={notice?.error || undefined}>
        {dragging ? (target ? '松开，放入「' + viewNames[target] + '」' : '拖到「工作」或「休息」')
          : notice ? <>{notice.message}{undo && <button onClick={undo}>撤销</button>}</>
          : searching || view === 'overview' ? '拖动卡片到「工作」或「休息」' : null}
      </div>
    </div>
  );
}
