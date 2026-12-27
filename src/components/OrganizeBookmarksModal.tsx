import React from 'react';
import ActiveModel from './ActiveModel';
import { Modal } from './Modal';

interface OrganizeBookmarksModalProps {
  onClose: () => void;
  onConfirm: (action: 'export' | 'organize') => void;
  isLoading?: boolean;
}

export function OrganizeBookmarksModal({ onClose, onConfirm, isLoading }: OrganizeBookmarksModalProps) {
  return (
    <Modal isOpen onClose={onClose} widthClass="max-w-lg" title="AI 整理书签">
      <ActiveModel />
      <p className="text-gray-700">将根目录下的书签标题、网址、已有标签和文件夹信息交给当前模型。每批最多 20 个书签，核对并确认后才会修改。</p>
      <div className="flex justify-between gap-3 flex-wrap items-center mt-6">
        <button className="text-sm underline underline-offset-2" onClick={() => onConfirm('export')} disabled={isLoading}>导出 HTML 备份</button>
        <div className="flex flex-wrap gap-2 ml-auto">
          <button onClick={onClose} disabled={isLoading} className="secondary-btn">取消</button>
          <button onClick={() => onConfirm('organize')} disabled={isLoading} className="primary-btn">生成整理建议</button>
        </div>
      </div>
    </Modal>
  );
}
