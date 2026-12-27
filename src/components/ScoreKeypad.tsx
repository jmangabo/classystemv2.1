import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronUp,
  CornerDownLeft,
  Delete,
  Keyboard,
  X,
  Check,
  AlertCircle,
  Sparkles,
} from 'lucide-react';

export interface ScoreKeypadTarget {
  id: string;
  studentName: string;
  columnLabel: string;
  currentValue: string;
  maxScore?: number;
  allowDecimal?: boolean;
  inputEl?: HTMLInputElement | null;
  scope: 'table' | 'individual' | 'hps';
  colKey?: string;
  onApply: (val: string) => void;
}

export function isTabletOrTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  const isIPad =
    /ipad/.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
  const isMobileOrTabletUA = /android|iphone|ipod|tablet|silk|kindle|playbook/.test(ua);
  const isCoarsePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const hasTouch = window.navigator.maxTouchPoints > 0;
  return isIPad || isMobileOrTabletUA || ((isCoarsePointer || hasTouch) && window.innerWidth <= 1366);
}

interface ScoreKeypadProps {
  target: ScoreKeypadTarget | null;
  onClose: () => void;
  onNavigate: (direction: 'prev' | 'next') => void;
  onSwitchToSystemKeyboard: () => void;
}

export const ScoreKeypad: React.FC<ScoreKeypadProps> = ({
  target,
  onClose,
  onNavigate,
  onSwitchToSystemKeyboard,
}) => {
  const [draft, setDraft] = useState('');
  const [replaceOnNextInput, setReplaceOnNextInput] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const prevTargetIdRef = useRef<string | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  useEffect(() => {
    if (!target) {
      prevTargetIdRef.current = null;
      setErrorMsg(null);
      return;
    }
    if (prevTargetIdRef.current !== target.id) {
      prevTargetIdRef.current = target.id;
      setDraft(target.currentValue ?? '');
      setReplaceOnNextInput(true);
      setErrorMsg(null);
    } else if (!draftRef.current.endsWith('.')) {
      // Keep keypad readout synced when typing with a physical/Bluetooth keyboard
      setDraft(target.currentValue ?? '');
    }
  }, [target?.id, target?.currentValue]);

  const flushTrailingDecimal = (t: ScoreKeypadTarget) => {
    const cur = draftRef.current;
    if (cur.endsWith('.')) {
      const cleaned = cur.slice(0, -1);
      t.onApply(cleaned);
    }
  };

  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        flushTrailingDecimal(target);
        onClose();
        return;
      }
      if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        flushTrailingDecimal(target);
        const dir: 'prev' | 'next' =
          e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey) ? 'prev' : 'next';
        onNavigate(dir);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [target, onClose, onNavigate]);

  if (!target || typeof document === 'undefined') return null;

  const maxScore = target.maxScore && target.maxScore > 0 ? target.maxScore : 0;
  const allowDecimal = target.allowDecimal !== false;

  const commitDraft = (nextStr: string): boolean => {
    if (nextStr === '') {
      setDraft('');
      setErrorMsg(null);
      target.onApply('');
      return true;
    }

    // Keep trailing dot visible in the keypad display while editing decimals
    if (nextStr === '.') {
      setDraft('0.');
      setErrorMsg(null);
      return true;
    }

    const parsed = parseFloat(nextStr);
    if (Number.isNaN(parsed) || parsed < 0) {
      return false;
    }

    if (maxScore > 0 && parsed > maxScore) {
      setErrorMsg(`Max allowed is ${maxScore}`);
      return false;
    }

    setErrorMsg(null);
    setDraft(nextStr);

    if (!nextStr.endsWith('.')) {
      target.onApply(nextStr);
    }
    return true;
  };

  const handleNavigate = (dir: 'prev' | 'next') => {
    flushTrailingDecimal(target);
    onNavigate(dir);
  };

  const handleDigit = (digit: string) => {
    setReplaceOnNextInput(false);
    let base = replaceOnNextInput ? '' : draft;
    if (base === '0' && digit !== '.') {
      base = '';
    }
    const candidate = `${base}${digit}`;
    if (candidate.length > 7) return;
    commitDraft(candidate);
  };

  const handleDecimal = () => {
    if (!allowDecimal) return;
    setReplaceOnNextInput(false);
    const base = replaceOnNextInput ? '0' : draft === '' ? '0' : draft;
    if (base.includes('.')) return;
    commitDraft(`${base}.`);
  };

  const handleBackspace = () => {
    setReplaceOnNextInput(false);
    if (!draft) {
      commitDraft('');
      return;
    }
    const next = draft.slice(0, -1);
    setDraft(next);
    setErrorMsg(null);
    if (next === '') {
      target.onApply('');
    } else if (!next.endsWith('.')) {
      target.onApply(next);
    } else {
      const stripped = next.slice(0, -1);
      if (stripped !== '') {
        target.onApply(stripped);
      }
    }
  };

  const handleClear = () => {
    setReplaceOnNextInput(false);
    commitDraft('');
  };

  const handleFullScore = () => {
    if (maxScore <= 0) return;
    setReplaceOnNextInput(true);
    commitDraft(String(maxScore));
  };

  const preventFocusLoss = (e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault();
  };

  const keyBtnClass =
    'h-12 sm:h-13 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-xl font-bold shadow-xs hover:bg-slate-50 dark:hover:bg-slate-700 active:scale-[0.96] active:bg-indigo-50 dark:active:bg-indigo-950/60 transition-all cursor-pointer select-none flex items-center justify-center';

  const actionBtnClass =
    'h-12 sm:h-13 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-[0.96] transition-all cursor-pointer select-none flex items-center justify-center gap-1';

  return createPortal(
    <div
      className="fixed inset-x-0 bottom-0 z-[10050] pointer-events-none px-2 sm:px-4 pb-[max(0.5rem,env(safe-area-inset-bottom))] print:hidden"
      role="region"
      aria-label="Numeric score keypad"
    >
      <div className="pointer-events-auto mx-auto w-full max-w-md rounded-2xl bg-slate-50/98 dark:bg-slate-900/98 backdrop-blur-md border border-slate-300/90 dark:border-slate-700 shadow-[0_-10px_40px_rgba(15,23,42,0.22)] overflow-hidden">
        {/* Header Bar */}
        <div className="px-3.5 py-2.5 bg-indigo-900 text-white flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-1.5 py-0.5 rounded bg-white/20 text-[10px] font-black uppercase tracking-wider shrink-0">
                {target.columnLabel}
              </span>
              <span className="text-xs font-semibold truncate">{target.studentName}</span>
            </div>
            <div className="mt-0.5 flex items-center gap-2 text-[11px]">
              <span className="font-mono font-bold text-lg leading-none text-white">
                {draft === '' ? '—' : draft}
              </span>
              {maxScore > 0 && (
                <span className="text-indigo-200 font-medium">/ {maxScore} HPS</span>
              )}
              {errorMsg && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-bold">
                  <AlertCircle size={11} />
                  {errorMsg}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onMouseDown={preventFocusLoss}
              onClick={onSwitchToSystemKeyboard}
              title="Use device keyboard"
              aria-label="Use device keyboard"
              className="p-2 rounded-lg text-indigo-100 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
            >
              <Keyboard size={16} />
            </button>
            <button
              type="button"
              onMouseDown={preventFocusLoss}
              onClick={() => {
                flushTrailingDecimal(target);
                onClose();
              }}
              title="Close number pad"
              aria-label="Close number pad"
              className="p-2 rounded-lg text-indigo-100 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
            >
              <X size={17} />
            </button>
          </div>
        </div>

        {/* Numeric Keypad Grid */}
        <div className="p-2.5 grid grid-cols-4 gap-2">
          {/* Row 1 */}
          <button type="button" onMouseDown={preventFocusLoss} onClick={() => handleDigit('7')} className={keyBtnClass}>7</button>
          <button type="button" onMouseDown={preventFocusLoss} onClick={() => handleDigit('8')} className={keyBtnClass}>8</button>
          <button type="button" onMouseDown={preventFocusLoss} onClick={() => handleDigit('9')} className={keyBtnClass}>9</button>
          <button
            type="button"
            onMouseDown={preventFocusLoss}
            onClick={handleBackspace}
            aria-label="Backspace"
            className={actionBtnClass}
          >
            <Delete size={19} />
          </button>

          {/* Row 2 */}
          <button type="button" onMouseDown={preventFocusLoss} onClick={() => handleDigit('4')} className={keyBtnClass}>4</button>
          <button type="button" onMouseDown={preventFocusLoss} onClick={() => handleDigit('5')} className={keyBtnClass}>5</button>
          <button type="button" onMouseDown={preventFocusLoss} onClick={() => handleDigit('6')} className={keyBtnClass}>6</button>
          <button
            type="button"
            onMouseDown={preventFocusLoss}
            onClick={handleClear}
            className={`${actionBtnClass} text-rose-600 dark:text-rose-400`}
          >
            Clear
          </button>

          {/* Row 3 */}
          <button type="button" onMouseDown={preventFocusLoss} onClick={() => handleDigit('1')} className={keyBtnClass}>1</button>
          <button type="button" onMouseDown={preventFocusLoss} onClick={() => handleDigit('2')} className={keyBtnClass}>2</button>
          <button type="button" onMouseDown={preventFocusLoss} onClick={() => handleDigit('3')} className={keyBtnClass}>3</button>
          <button
            type="button"
            onMouseDown={preventFocusLoss}
            onClick={() => handleNavigate('prev')}
            className={actionBtnClass}
          >
            <ChevronUp size={16} />
            <span>Prev</span>
          </button>

          {/* Row 4 */}
          <button type="button" onMouseDown={preventFocusLoss} onClick={() => handleDigit('0')} className={keyBtnClass}>0</button>
          <button
            type="button"
            onMouseDown={preventFocusLoss}
            onClick={handleDecimal}
            disabled={!allowDecimal}
            className={`${keyBtnClass} disabled:opacity-40`}
          >
            .
          </button>
          {maxScore > 0 ? (
            <button
              type="button"
              onMouseDown={preventFocusLoss}
              onClick={handleFullScore}
              className="h-12 sm:h-13 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-bold hover:bg-emerald-100 dark:hover:bg-emerald-900/60 active:scale-[0.96] transition-all cursor-pointer select-none flex flex-col items-center justify-center leading-tight"
            >
              <Sparkles size={12} className="mb-0.5" />
              <span>Full ({maxScore})</span>
            </button>
          ) : (
            <button
              type="button"
              onMouseDown={preventFocusLoss}
              onClick={() => {
                flushTrailingDecimal(target);
                onClose();
              }}
              className={actionBtnClass}
            >
              <Check size={16} />
              <span>Done</span>
            </button>
          )}
          <button
            type="button"
            onMouseDown={preventFocusLoss}
            onClick={() => handleNavigate('next')}
            aria-label="Enter and move to next row"
            className="h-12 sm:h-13 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs active:scale-[0.96] transition-all cursor-pointer select-none flex flex-col items-center justify-center leading-tight"
          >
            <CornerDownLeft size={15} className="mb-0.5" />
            <span>Enter</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
