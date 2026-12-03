import { motion } from 'framer-motion';
import { useState, type ReactNode } from 'react';
import type { SecretName } from '../../shared/types';

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} className="toggle" data-on={on} onClick={() => onChange(!on)}>
      <motion.span className="knob" layout transition={{ type: 'spring', stiffness: 500, damping: 32 }} />
    </button>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {options.map((o) => (
        <button key={o.v} data-active={o.v === value} onClick={() => onChange(o.v)}>
          {o.v === value && <motion.span layoutId={`seg-${options.map((x) => x.v).join('')}`} className="seg-bg" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function TextOption({ value, placeholder, onCommit }: { value: string; placeholder?: string; onCommit: (v: string) => void }) {
  const [v, setV] = useState(value);
  return (
    <input
      className="input"
      value={v}
      placeholder={placeholder}
      spellCheck={false}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v !== value && onCommit(v.trim())}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

export function SecretInput({
  name,
  isSet,
  placeholder,
  saveLabel,
  clearLabel,
  setLabel,
  disabled,
  onSave,
}: {
  name: SecretName;
  isSet: boolean;
  placeholder?: string;
  saveLabel: string;
  clearLabel: string;
  setLabel: string;
  disabled?: boolean;
  onSave: (name: SecretName, v: string | null) => void;
}) {
  const [v, setV] = useState('');
  if (isSet && !v) {
    return (
      <div className="secret-set">
        <span className="secret-mask">••••••••••••</span>
        <span className="ok-tag">{setLabel}</span>
        <button className="chip-btn" onClick={() => onSave(name, null)}>
          {clearLabel}
        </button>
      </div>
    );
  }
  return (
    <div className="secret-row">
      <input
        className="input"
        type="password"
        autoComplete="off"
        spellCheck={false}
        value={v}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && v && (onSave(name, v.trim()), setV(''))}
      />
      <button
        className="chip-btn primary"
        disabled={!v || disabled}
        onClick={() => {
          onSave(name, v.trim());
          setV('');
        }}
      >
        {saveLabel}
      </button>
    </div>
  );
}
