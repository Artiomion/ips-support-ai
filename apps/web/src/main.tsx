import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import "@astryxdesign/theme-neutral/theme.css";
import "@fontsource-variable/manrope";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./workspace.css";

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
