import { Icon } from '../../../components/Icon';
import React, { useState, useEffect } from 'react';
import { WebCombo } from '../types';

import { uniqueLinks, webUrl } from '../../../lib/home';

interface WebComboFormProps {
  combo?: WebCombo | null;
  onSave: (combo: Omit<WebCombo, 'id'> & { id?: string }) => void;
  onCancel: () => void;
}

const WebComboForm: React.FC<WebComboFormProps> = ({ combo, onSave, onCancel }) => {
  const [message, setMessage] = useState('');
  const [title, setTitle] = useState('');
  const [urls, setUrls] = useState(['']);

  useEffect(() => {
    if (combo) {
      setTitle(combo.title);
      setUrls(combo.urls.length > 0 ? combo.urls : ['']);
    }
  }, [combo]);

  const handleUrlChange = (index: number, value: string) => {
    const newUrls = [...urls];
    newUrls[index] = value;
    setUrls(newUrls);
  };

  const addUrlInput = () => {
    setUrls([...urls, '']);
  };

  const removeUrlInput = (index: number) => {
    const newUrls = urls.filter((_, i) => i !== index);
    setUrls(newUrls);
  };

  const importWindow = async () => {
    try {
      if (!await chrome.permissions.request({ permissions: ['tabs'] })) {
        setMessage('未授权访问标签页，可以手动粘贴链接。');
        return;
      }
      const tabs = await chrome.tabs.query({ currentWindow: true });
      const links = uniqueLinks(tabs.map(tab => tab.url || ''));
      if (!links.length) return setMessage('当前窗口中没有可导入的网页。');
      setUrls(previous => [...new Set([...previous.filter(url => url.trim()), ...links])]);
      setMessage('已导入网页，保存前可以删改链接。');
    } catch { setMessage('无法获取标签页，请手动粘贴链接。'); }
  };

  const handleSave = () => {
    if (!title.trim()) return setMessage('请填写组合名称。');
    const invalid = urls.findIndex(url => url.trim() && !webUrl(url));
    if (invalid >= 0) return setMessage('第 ' + (invalid + 1) + ' 行需要有效的 HTTP 或 HTTPS 链接。');
    const links = uniqueLinks(urls);
    if (!links.length) return setMessage('请至少添加一个链接。');
    const comboToSave = {
      title: title.trim(),
      urls: links,
    };
    if (combo && combo.id) {
        onSave({ ...comboToSave, id: combo.id });
    } else {
        onSave(comboToSave);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <label htmlFor="combo-title" className="block text-sm font-medium text-gray-700">
          组合名称
        </label>
        <input
          type="text"
          id="combo-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="mt-1 block w-full px-4 py-2 bg-secondary rounded-lg focus:outline-none focus:ring-2 focus:ring-gray-300"
          placeholder="例如，周一例会"
        />
      </div>

      <div>
        <div className="flex justify-between text-sm">
          <span>链接 · {uniqueLinks(urls).length}</span>
          <button onClick={importWindow} className="underline">导入当前窗口</button>
        </div>
        <div className="space-y-2 mt-1 max-h-[35vh] overflow-auto">
          {urls.map((url, index) => (
            <div key={index} className="flex items-center space-x-2">
              <input
                type="text"
                aria-label={'链接 ' + (index + 1)}
                value={url}
                onChange={(e) => handleUrlChange(index, e.target.value)}
                className="block w-full px-4 py-2 bg-secondary rounded-lg focus:outline-none focus:ring-2 focus:ring-gray-300"
                placeholder="https://example.com"
              />
              <button
                aria-label={'删除链接 ' + (index + 1)} onClick={() => removeUrlInput(index)}
                className="p-2 rounded-full hover:bg-gray-200 transition"
                disabled={urls.length === 1}
              >
                <Icon name="delete" className="" />
              </button>
            </div>
          ))}
        </div>
        <button
          onClick={addUrlInput}
          className="mt-2 flex items-center text-sm text-gray-600 hover:text-black"
        >
          <Icon name="add" className="mr-2" />
          添加链接
        </button>
      </div>

      {message && <p role="status" className="text-sm">{message}</p>}
      <div className="flex justify-end space-x-4">
        <button
          onClick={onCancel}
          className="px-5 py-2 rounded-full text-main bg-secondary hover:bg-gray-200 transition"
        >
          取消
        </button>
        <button
          onClick={handleSave}
          className="px-5 py-2 rounded-full text-white bg-black hover:bg-gray-800 transition"
        >
          保存
        </button>
      </div>
    </div>
  );
};

export default WebComboForm;
