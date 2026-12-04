interface Props {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  onConfirm(): void;
  onCancel(): void;
}

export default function ConfirmDialog({ title, message, confirmText = '确定', cancelText = '取消', danger, onConfirm, onCancel }: Props) {
  return (
    <div className="confirm-mask" role="presentation" onMouseDown={onCancel}>
      <div className={`confirm-card ${danger ? 'danger' : ''}`} role="dialog" aria-modal="true" aria-labelledby="confirm-title"
        onMouseDown={e => e.stopPropagation()}>
        <div className="confirm-icon">{danger ? '!' : '?'}</div>
        <h3 id="confirm-title">{title}</h3>
        <p>{message}</p>
        <div className="confirm-actions">
          <button className="btn btn-ghost" onClick={onCancel} autoFocus>{cancelText}</button>
          <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm}>{confirmText}</button>
        </div>
      </div>
    </div>
  );
}
