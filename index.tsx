import React from 'react';
import {createRoot} from 'react-dom/client';
import App from './App';

class RootErrorBoundary extends React.Component<
  {children: React.ReactNode},
  {error: Error | null}
> {
  constructor(props: {children: React.ReactNode}) {
    super(props);
    this.state = {error: null};
  }
  static getDerivedStateFromError(error: Error) {
    return {error};
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{padding: 20, color: '#f87171', background: '#111317', minHeight: '100dvh', fontFamily: 'sans-serif'}}>
          <h2 style={{marginBottom: 8}}>Error al iniciar Timbre-TTS</h2>
          <pre style={{whiteSpace: 'pre-wrap', fontSize: 12, color: '#e5e7eb'}}>
            {this.state.error.message}
          </pre>
        </div>
      );
    }
    return this.props.children;
  }
}

const root = createRoot(document.getElementById('root')!);

root.render(
  <RootErrorBoundary>
    <div
      style={{
        position: 'relative',
        width: '100vw',
        height: '100dvh',
        overflow: 'hidden',
      }}>
      <App />
    </div>
  </RootErrorBoundary>,
);
