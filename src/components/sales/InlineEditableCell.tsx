import React, { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';

export interface InlineEditableCellProps {
  value: string;
  displayValue?: React.ReactNode;
  isAdmin: boolean;
  inputType?: 'text' | 'number' | 'select';
  selectOptions?: Array<{ value: string; label: string }>;
  align?: 'left' | 'right';
  tdClassName?: string;
  inputClassName?: string;
  placeholder?: string;
  onSave: (newValue: string) => Promise<void> | void;
}

export const InlineEditableCell: React.FC<InlineEditableCellProps> = ({
  value,
  displayValue,
  isAdmin,
  inputType = 'text',
  selectOptions,
  align = 'left',
  tdClassName = 'py-1.5 px-2',
  inputClassName = '',
  placeholder,
  onSave,
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement | HTMLSelectElement | null>(null);
  const cancelledRef = useRef(false);

  useEffect(() => {
    if (!editing) {
      setDraft(value);
    }
  }, [value, editing]);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      if (inputRef.current instanceof HTMLInputElement) {
        inputRef.current.select();
      }
    }
  }, [editing]);

  const commit = async (nextVal: string) => {
    if (cancelledRef.current) {
      cancelledRef.current = false;
      setEditing(false);
      return;
    }
    setEditing(false);
    if (nextVal.trim() === value.trim()) return;
    setSaving(true);
    try {
      await onSave(nextVal);
    } finally {
      setSaving(false);
    }
  };

  if (!isAdmin) {
    return (
      <td className={`${tdClassName} ${align === 'right' ? 'text-right' : 'text-left'}`}>
        {displayValue !== undefined ? displayValue : value || '-'}
      </td>
    );
  }

  if (editing) {
    return (
      <td className={`py-0.5 px-1 ${align === 'right' ? 'text-right' : 'text-left'}`}>
        {inputType === 'select' && selectOptions ? (
          <select
            ref={(el) => {
              inputRef.current = el;
            }}
            value={draft}
            onChange={(e) => {
              const v = e.target.value;
              setDraft(v);
              void commit(v);
            }}
            onBlur={() => setEditing(false)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                cancelledRef.current = true;
                setDraft(value);
                setEditing(false);
              }
            }}
            className={`w-full min-w-[110px] px-1.5 py-0.5 text-[11px] font-semibold bg-amber-50 border border-[#18231C] rounded-xs outline-none text-[#18231C] ${inputClassName}`}
          >
            {selectOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        ) : (
          <input
            ref={(el) => {
              inputRef.current = el;
            }}
            type="text"
            inputMode={inputType === 'number' ? 'decimal' : 'text'}
            value={draft}
            placeholder={placeholder}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => void commit(draft)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void commit(draft);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                cancelledRef.current = true;
                setDraft(value);
                setEditing(false);
              }
            }}
            className={`w-full min-w-[72px] px-1.5 py-0.5 text-[11px] bg-amber-50 border border-[#18231C] rounded-xs outline-none text-[#18231C] ${
              align === 'right' ? 'text-right tabular-nums' : 'text-left'
            } ${inputClassName}`}
          />
        )}
      </td>
    );
  }

  return (
    <td
      onClick={() => {
        if (!saving) {
          setDraft(value);
          setEditing(true);
        }
      }}
      title="Clic para editar celda"
      className={`${tdClassName} ${
        align === 'right' ? 'text-right' : 'text-left'
      } cursor-pointer hover:bg-amber-100/80 hover:outline hover:outline-1 hover:outline-amber-500/70 transition-colors`}
    >
      {saving ? (
        <span className="inline-flex items-center gap-1 text-[10px] text-amber-800 font-bold">
          <Loader2 className="w-3 h-3 animate-spin" />
          <span>...</span>
        </span>
      ) : displayValue !== undefined ? (
        displayValue
      ) : (
        value || '-'
      )}
    </td>
  );
};
