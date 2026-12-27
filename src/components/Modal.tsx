import React, { useId, useEffect, useRef } from 'react';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  widthClass?: string;
}

export const Modal: React.FC<ModalProps> = ({ isOpen, onClose, title, children, widthClass = 'max-w-md' }) => {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!isOpen || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [isOpen]);

  if (!isOpen) return null;
  return (
    <dialog ref={ref} aria-labelledby={titleId} className={'hub-dialog ' + widthClass}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="dialog-inner">
        <div className="dialog-header">
          <h3 id={titleId} className="text-lg font-semibold">{title}</h3>
          <button type="button" aria-label="关闭" onClick={onClose} className="dialog-close">×</button>
        </div>
        <div className="dialog-body">{children}</div>
      </div>
    </dialog>
  );
};
