import { Icon } from "@astryxdesign/core/Icon";
import { useEffect, useRef, type ReactNode } from "react";
import type { components } from "../../../../../packages/api-client/src/generated";

export type WorkspaceView = "inbox" | "overview" | "knowledge" | "settings";
type Session = components["schemas"]["StaffSession"];

const destinations = {
  inbox: { label: "Обращения", icon: "viewColumns" },
  overview: { label: "Обзор", icon: "calendar" },
  knowledge: { label: "База знаний", icon: "checkDouble" },
  settings: { label: "Настройки компании", icon: "wrench" },
  platform: { label: "Управление платформой", icon: "wrench" },
} as const;

export function Brand() {
  return <h1 className="ips-brand"><span className="ips-mark" aria-hidden="true"><i></i><i></i></span>ИПС — поддержка</h1>;
}

export function WorkspaceShell({ session, view, setView, logout, pending, error, children }: {
  session: Session;
  view: WorkspaceView;
  setView: (view: WorkspaceView) => void;
  logout?: () => void;
  pending: boolean;
  error: string;
  children?: ReactNode;
}) {
  const role = session.scope === "platform" ? "администратор платформы" : session.role === "admin" ? "администратор" : "специалист";
  const active = session.scope === "platform" ? "platform" : view;
  const previousView = useRef(active);
  const main = useRef<HTMLElement>(null);

  useEffect(() => {
    if (previousView.current === active) return;
    previousView.current = active;
    window.scrollTo({ top: 0, behavior: "instant" });
    main.current?.focus({ preventScroll: true });
  }, [active]);

  const items = session.scope === "platform" ? ["platform"] as const
    : session.role === "admin" ? ["inbox", "overview", "knowledge", "settings"] as const
    : ["inbox"] as const;

  return <div className="ips-shell">
    <aside className="ips-sidebar">
      <Brand />
      <nav aria-label="Основное меню">
        <ul>{items.map((item) => <li key={item}><button type="button" aria-current={active === item ? "page" : undefined}
          onClick={() => { if (item !== "platform") setView(item); }}>
          <Icon icon={destinations[item].icon} />{destinations[item].label}
        </button></li>)}</ul>
      </nav>
      {logout && <button className="ips-logout" type="button" onClick={logout} disabled={pending}>
        <Icon icon="externalLink" size="sm" />{pending ? "Выходим…" : "Выйти"}
      </button>}
    </aside>
    <div className="ips-workspace">
      <header className="ips-topbar">
        <span className="ips-breadcrumb" aria-hidden="true">Рабочее пространство <Icon icon="chevronRight" size="sm" /> <b>{active === "platform" ? "Платформа" : destinations[active].label}</b></span>
        <span className="ips-role">Вы вошли как {role}.</span>
      </header>
      <main className="ips-main" ref={main} tabIndex={-1}>
        {error && <p className="ips-notice" role="alert">{error}</p>}
        {children}
      </main>
    </div>
  </div>;
}
