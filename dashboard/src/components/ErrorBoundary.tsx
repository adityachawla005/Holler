import { Component, type ReactNode } from "react";

interface Props { children: ReactNode; }
interface State { error: Error | null; }

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="p-8 text-red-400 font-mono text-sm whitespace-pre-wrap">
          <p className="text-red-300 font-bold mb-2">Render error</p>
          {this.state.error.message}
          {"\n"}
          {this.state.error.stack}
        </div>
      );
    }
    return this.props.children;
  }
}
