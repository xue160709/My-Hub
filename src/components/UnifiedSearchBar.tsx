import React from 'react';
import { Icon } from './Icon';

type SearchBarMode = 'global' | 'history' | 'bookmark';

interface UnifiedSearchBarProps {
  mode: SearchBarMode;
  value: string;
  loading?: boolean;
  onChange: (value: string) => void;
  onSearch?: (value: string) => void;
  placeholder?: string;
}

const UnifiedSearchBar: React.FC<UnifiedSearchBarProps> = ({
  mode,
  value,
  loading = false,
  onChange,
  onSearch,
  placeholder = 'Search...',
}) => {
  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    onChange(event.target.value);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape' && value) { event.preventDefault(); onChange(''); }
    if (event.key === 'Enter' && onSearch) {
      onSearch(value);
    }
  };

  const clearSearch = () => {
    onChange('');
  };

  return (
    <div className="relative w-full">
      <Icon name="search" size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
      <input
        aria-label={placeholder}
        type="text"
        value={value}
        onChange={handleInputChange}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        className="w-full pl-10 pr-16 py-2.5 bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
      />
      {value && (
        <button
          aria-label="清空搜索" onClick={clearSearch}
          className="absolute inset-y-0 right-0 flex items-center pr-3"
        >
          <svg
            className="w-5 h-5 text-gray-400"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M6 18L18 6M6 6l12 12"
            ></path>
          </svg>
        </button>
      )}
      {loading && (
        <div className="pointer-events-none absolute inset-y-0 right-8 flex items-center pr-3">
           <svg className="w-5 h-5 text-gray-400 animate-spin" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
          </svg>
        </div>
      )}
    </div>
  );
};

export default UnifiedSearchBar;
