import { Component, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import Workbench from "./Workbench";
import { recover } from "./startup";

function RouteFailure() {
  useEffect(recover, []);
  return null;
}

// Keep the timer, provider and project selection mounted across navigation.
const router = createBrowserRouter([
  { path: "/*", Component: Workbench, ErrorBoundary: RouteFailure },
]);

class StartupBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    recover();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export default function App() {
  return (
    <StartupBoundary>
      <RouterProvider router={router} />
    </StartupBoundary>
  );
}

export function mount() {
  createRoot(document.getElementById("root")).render(<App />);
}
