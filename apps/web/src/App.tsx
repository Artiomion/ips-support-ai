import { WidgetPreview } from "./features/admin/WidgetPreview";
import { apiOrigin, Routes, widgetOrigin } from "./routes";

export default function App() {
  if (window.location.pathname === "/widget-preview") {
    return <WidgetPreview apiOrigin={apiOrigin} widgetOrigin={widgetOrigin} />;
  }
  return <Routes />;
}
