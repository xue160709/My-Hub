import React from 'react';
import { Modal } from './Modal';
import ActiveModel from './ActiveModel';
import type { OrganizeProgress } from '../services/bookmarkOrganizeService';

interface OrganizeProgressModalProps extends OrganizeProgress {
  isOpen: boolean;
  onClose: () => void;
  progress: number;
  busy: boolean;
  retry?: () => void;
}

export function OrganizeProgressModal({
  isOpen, onClose, progress, currentBatch, totalBatches, processedCount, totalCount,
  currentStatus, busy, retry,
}: OrganizeProgressModalProps) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title={retry ? '未能生成整理建议' : '整理书签与标签'}>
      {retry && <ActiveModel />}
      {busy && totalBatches > 0 && <div className="mb-5">
        <div className="flex flex-wrap gap-2 justify-between text-sm text-gray-600 mb-2">
          <span>第 {currentBatch} / {totalBatches} 批</span>
          <span>已处理 {processedCount} / {totalCount} 个书签</span>
        </div>
        <progress aria-label="整理进度" max={100} value={progress} className="w-full accent-black h-2" />
      </div>}
      <p role={retry ? 'alert' : 'status'} className={retry ? 'text-red-700' : ''}>{currentStatus}</p>
      <p className="mt-2 text-sm text-gray-500">尚未改动任何书签。{retry && '重试会从第一批重新生成。'}</p>
      <div className="flex justify-end gap-3 mt-6">
        <button className="secondary-btn" onClick={onClose}>{busy ? '取消生成' : '关闭'}</button>
        {retry && <button className="primary-btn" onClick={retry}>重试</button>}
      </div>
    </Modal>
  );
}
