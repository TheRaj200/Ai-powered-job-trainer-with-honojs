import { Component, type ErrorInfo, type ReactNode } from 'react';

export function ApplicationError() {
  return (
    <main className="connection-page">
      <div className="connection-brand">
        <span aria-hidden="true">it</span> Interview Trainer
      </div>
      <section className="connection-card">
        <h1>This screen couldn’t open.</h1>
        <p>Reload to try again. Unsaved changes on this screen may need to be entered again.</p>
        <button className="primary-button" onClick={() => window.location.reload()}>
          Reload page
        </button>
      </section>
    </main>
  );
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Connect to a redacting error-reporting service when one is selected.
  }
  render() {
    if (this.state.failed) return <ApplicationError />;
    return this.props.children;
  }
}
