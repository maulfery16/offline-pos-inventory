/**
 * React hook that captures keyboard-emulator barcode scans and restores focused inputs.
 */

'use client';
import { useEffect, useRef } from 'react';

const MAX_GAP_MS = 120;
const INPUT_MAX_GAP_MS = 50;
const INPUT_MAX_DURATION_MS = 300;
const DEFAULT_IGNORE_SELECTOR =
  '[data-scan-input="true"], [data-scan-ignore="true"], [role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]';

interface KeyboardScannerOptions {
  enabled?: boolean;
  /** Allow the scanner while focus is in regular inputs (qty/date). The input is restored if it turns out to be a scan. */
  captureInputs?: boolean;
  minLength?: number;
  ignoreSelector?: string;
}

function restoreInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Detects rapid keyboard-emulation barcode scans ending with Enter. */
export function useKeyboardScanner(
  onScan: (_code: string) => void,
  options: KeyboardScannerOptions = {},
): void {
  const {
    enabled = true,
    captureInputs = false,
    minLength = 3,
    ignoreSelector = DEFAULT_IGNORE_SELECTOR,
  } = options;
  const onScanRef = useRef(onScan);
  useEffect(() => {
    onScanRef.current = onScan;
  });

  useEffect(() => {
    if (!enabled) return;
    let buffer = '';
    let firstAt = 0;
    let lastAt = 0;
    let inputTarget: HTMLInputElement | null = null;
    let originalValue = '';
    let fromInput = false;

    const reset = () => {
      buffer = '';
      firstAt = 0;
      lastAt = 0;
      inputTarget = null;
      originalValue = '';
      fromInput = false;
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest(ignoreSelector)) return;
      if (target?.isContentEditable) return;
      const tag = target?.tagName;
      if (tag === 'TEXTAREA' || tag === 'SELECT') return;
      const input = target instanceof HTMLInputElement ? target : null;
      if (input && !captureInputs) return;
      if (
        input &&
        ['checkbox', 'radio', 'file', 'submit', 'button', 'color', 'range'].includes(input.type)
      ) {
        return;
      }

      const now = performance.now();
      if (buffer && now - lastAt > (fromInput ? INPUT_MAX_GAP_MS : MAX_GAP_MS)) reset();

      if (!buffer) {
        if (event.key === 'Enter') return;
        if (event.key.length !== 1) return;
        firstAt = now;
        lastAt = now;
        fromInput = Boolean(input);
        inputTarget = input;
        originalValue = input?.value ?? '';
        buffer = event.key;
        return;
      }

      lastAt = now;
      if (event.key === 'Enter') {
        const qualifies =
          buffer.length >= minLength &&
          (!fromInput || now - firstAt <= INPUT_MAX_DURATION_MS);
        const code = buffer;
        const targetInput = inputTarget;
        const previous = originalValue;
        const wasInput = fromInput;
        reset();
        if (!qualifies) return;
        if (wasInput) {
          event.preventDefault();
          event.stopPropagation();
          if (targetInput?.isConnected && targetInput.value !== previous) {
            restoreInputValue(targetInput, previous);
          }
        } else {
          event.preventDefault();
        }
        onScanRef.current(code);
        return;
      }

      if (event.key.length === 1) buffer += event.key;
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [enabled, captureInputs, minLength, ignoreSelector]);
}
