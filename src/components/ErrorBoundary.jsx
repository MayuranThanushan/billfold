import { Component } from 'react';

export default class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="splash">
        <h1>This page stopped working</h1>
        <p>Your saved records are safe. Reload to carry on.</p>
        <button className="primary" onClick={() => window.location.reload()}>Reload</button>
      </main>
    );
  }
}
