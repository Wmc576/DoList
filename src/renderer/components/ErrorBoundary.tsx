import React from 'react';

interface State { error: Error | null }

export default class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State { return { error }; }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[RenderError]', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 24, fontFamily: 'system-ui', color: '#33445a' }}>
          <h2 style={{ fontSize: 16, marginBottom: 8 }}>界面加载出现异常</h2>
          <p style={{ fontSize: 12, lineHeight: 1.7 }}>数据未受影响。请重启软件；如反复出现，可在设置中导出日志反馈。</p>
          <pre style={{ fontSize: 10, background: '#f5f7fa', padding: 10, borderRadius: 8, overflow: 'auto' }}>{this.state.error.message}</pre>
          <button className="btn btn-primary" onClick={() => window.location.reload()}>重新加载</button>
        </div>
      );
    }
    return this.props.children;
  }
}
