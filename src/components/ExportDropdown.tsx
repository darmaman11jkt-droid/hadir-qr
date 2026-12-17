import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download } from 'lucide-react';

export interface ExportMenuItem {
  id: string;
  label: string;
  sublabel?: string;
  icon: React.ReactNode;
  disabled?: boolean;
  onClick: () => void;
}

interface ExportDropdownProps {
  label?: string;
  items: ExportMenuItem[];
  disabled?: boolean;
}

export const ExportDropdown: React.FC<ExportDropdownProps> = ({
  label = 'Unduh',
  items,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const allDisabled = disabled || items.every((i) => i.disabled);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        disabled={allDisabled}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
      >
        <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
        <span>{label}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-1.5 w-52 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg shadow-slate-900/10 dark:shadow-black/40 py-1.5 z-50"
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                setOpen(false);
                item.onClick();
              }}
              className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80 disabled:opacity-40 transition-colors"
            >
              <span className="shrink-0 text-slate-500 dark:text-slate-400">
                {item.icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-slate-900 dark:text-slate-100 truncate">
                  {item.label}
                </span>
                {item.sublabel && (
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {item.sublabel}
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
