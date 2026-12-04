import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "../shared/styles/tokens.css";
import "../shared/styles/base.css";
import "../shared/styles/charts.css";
import "./app.css";
import "./document.css";
import { ToastProvider } from "../shared/components/Toast.jsx";
import App from "./App.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <App />
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);
