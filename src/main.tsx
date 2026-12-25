import { Component, StrictMode, type ErrorInfo, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles/global.css";

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Prevent silent white screens on unexpected mobile browser errors
  }

  render() {
    if (this.state.hasError) {
      return (
        <main
          style={{
            minHeight: "100dvh",
            display: "grid",
            placeItems: "center",
            padding: "24px",
            background: "#faf7f0",
            color: "#1a1c1e",
            fontFamily: "Georgia, serif",
            textAlign: "center"
          }}
        >
          <div>
            <p style={{ fontSize: "1.25rem", margin: "0 0 12px" }}>salt &amp; pixels</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                padding: "10px 20px",
                borderRadius: "999px",
                border: "1px solid rgba(26,28,30,0.22)",
                background: "#1a1c1e",
                color: "#faf7f0",
                fontSize: "0.9rem",
                cursor: "pointer"
              }}
            >
              Reload page
            </button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>
);
