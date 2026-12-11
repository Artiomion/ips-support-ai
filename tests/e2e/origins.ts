export const apiPort = process.env.E2E_API_PORT || "8000";
export const panelPort = process.env.E2E_PANEL_PORT || "5173";
export const widgetPort = process.env.E2E_WIDGET_PORT || "5174";
export const apiOrigin = `http://127.0.0.1:${apiPort}`;
export const panelOrigin = `http://127.0.0.1:${panelPort}`;
export const widgetOrigin = `http://127.0.0.1:${widgetPort}`;
