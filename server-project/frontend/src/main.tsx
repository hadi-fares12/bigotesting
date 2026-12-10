import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

const nativeFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const res = await nativeFetch(input, init);
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (res.status === 401 && url.includes('/api/') && !url.includes('/api/admin/')) {
    window.dispatchEvent(new Event('admin-session-expired'));
  }
  return res;
};

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: any) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[ErrorBoundary] Caught:', error.message);
    console.error('[ErrorBoundary] Stack:', error.stack);
    console.error('[ErrorBoundary] Component tree:', info.componentStack);
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 32, fontFamily: 'sans-serif', background: '#F8FAFC', minHeight: '100vh' }}>
          <h2 style={{ color: '#EF4444', marginBottom: 8 }}>Application Error</h2>
          <p style={{ color: '#475569', marginBottom: 16 }}>
            Check the browser console for the full source-mapped stack trace.
          </p>
          <pre style={{ background: '#fff', padding: 16, borderRadius: 8, fontSize: 11, overflow: 'auto', border: '1px solid #E2E8F0', maxHeight: 400, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
            {String(this.state.error)}
          </pre>
          <button
            onClick={() => { this.setState({ error: null }); window.location.reload(); }}
            style={{ marginTop: 16, padding: '8px 24px', background: '#6366F1', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 14 }}
          >
            Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const FALLBACK_IMG = new URL('/logo.png', window.location.href).href;
window.addEventListener('error', (e) => {
  const img = e.target as HTMLImageElement | null;
  if (!img || img.tagName !== 'IMG' || img.dataset.fallbackApplied || img.src === FALLBACK_IMG) return;
  img.dataset.fallbackApplied = '1';
  img.src = FALLBACK_IMG;
}, true);

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>
);
