import { useEffect, useRef } from 'react';

interface Props {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  extraText?: string;
  danger?: boolean;
  onConfirm(): void;
  onCancel(): void;
  onExtra?(): void;
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function ConfirmDialog({
  title,
  message,
  confirmText = '确定',
  cancelText = '取消',
  extraText,
  danger,
  onConfirm,
  onCancel,
  onExtra,
}: Props) {
  const cardRef = useRef<HTMLDivElement>(null);
  // 只有「在遮罩上按下、也在遮罩上松开」才算取消，避免拖动选中文字时误触
  const maskDown = useRef(false);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const first = cardRef.current?.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCancel();
        return;
      }
      if (e.key !== 'Tab') return;
      const nodes = Array.from(cardRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter(
        (n) => n.offsetParent !== null,
      );
      if (nodes.length === 0) return;
      const firstNode = nodes[0];
      const lastNode = nodes[nodes.length - 1];
      if (!e.shiftKey && document.activeElement === lastNode) {
        e.preventDefault();
        firstNode.focus();
      } else if (e.shiftKey && document.activeElement === firstNode) {
        e.preventDefault();
        lastNode.focus();
      }
    };

    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      previous?.focus?.();
    };
  }, [onCancel]);

  return (
    <div
      className="confirm-mask"
      role="presentation"
      onMouseDown={() => { maskDown.current = true; }}
      onMouseUp={() => { if (maskDown.current) { maskDown.current = false; onCancel(); } }}
    >
      <div
        ref={cardRef}
        className={`confirm-card ${danger ? 'danger' : ''}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-message"
        onMouseDown={(e) => { maskDown.current = false; e.stopPropagation(); }}
        onMouseUp={(e) => e.stopPropagation()}
      >
        <div className="confirm-icon" aria-hidden="true">{danger ? '!' : '?'}</div>
        <h3 id="confirm-title">{title}</h3>
        <p id="confirm-message">{message}</p>
        <div className={`confirm-actions ${extraText ? 'three' : ''}`}>
          <button className="btn btn-ghost" onClick={onCancel}>{cancelText}</button>
          {extraText && onExtra && <button className="btn btn-ghost" onClick={onExtra}>{extraText}</button>}
          <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm}>{confirmText}</button>
        </div>
      </div>
    </div>
  );
}
