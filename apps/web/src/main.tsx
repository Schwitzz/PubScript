import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.js";
import "@pubscript/editor/styles";
import "./styles/writing.css";
import "./styles/entities.css";
import "./styles/plot.css";
import "./styles/timeline.css";
import "./styles/whiteboard.css";
import "./styles/export.css";
import "./styles/splash.css";
import "./styles/check.css";
import "./styles/settings.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
