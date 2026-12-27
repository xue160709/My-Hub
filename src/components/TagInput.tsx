import React, { useState, KeyboardEvent } from 'react';

export function useTagInput(initial: string[] = []) {
  const [tags, setTags] = useState(initial);
  const [input, setInput] = useState('');
  const pending = input.split(/[,，、\n]/).map(value => value.trim()).filter(Boolean);
  // Include the final uncommitted tag when the user clicks Save directly.
  const allTags = [...new Set([...tags, ...pending])];
  return { tags, setTags, input, setInput, allTags };
}

export default function TagInput({ tags, setTags, input, setInput, allTags }: ReturnType<typeof useTagInput>) {
  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (['Enter', ',', '，'].includes(event.key)) {
      event.preventDefault();
      setTags(allTags);
      setInput('');
    }
  }

  return (
    <div className="bg-secondary rounded-lg">
      <div className="flex flex-wrap gap-2 px-3 not-empty:pt-3">
        {tags.map(tag => (
          <span key={tag} className="bg-white text-main text-sm max-w-full break-all font-medium px-3 py-1 rounded-full flex items-center">
            {tag}
            <button aria-label={'移除标签 ' + tag} onClick={() => setTags(tags.filter(value => value !== tag))}
              className="ml-2 text-gray-500 hover:text-gray-700 font-bold">&times;</button>
          </span>
        ))}
      </div>
      <input aria-label="标签" type="text" value={input} onChange={e => setInput(e.target.value)}
        onKeyDown={handleKeyDown} placeholder="输入标签，按回车或逗号添加"
        className="w-full px-4 py-3 bg-secondary rounded-lg" />
    </div>
  );
}
