import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import "@astryxdesign/theme-neutral/theme.css";
import "@fontsource-variable/manrope";
import "./widget.css";
import { Text } from "@astryxdesign/core/Text";
import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import type { ReactNode } from "react";

export function WidgetTheme({ children }: { children: ReactNode }) {
  return <Theme theme={neutralTheme} mode="light">{children}</Theme>;
}

export function WidgetStatus({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return (
    <main className="widget-page-status">
      <Text as="p" role={error ? "alert" : "status"}>{children}</Text>
    </main>
  );
}
