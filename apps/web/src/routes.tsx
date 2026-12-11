/// <reference types="vite/client" />
import { useEffect, useMemo, useState } from "react";
import { createApiClient } from "../../../packages/api-client/src/client";
import type { components } from "../../../packages/api-client/src/generated";
import { Administration } from "./features/admin/Administration";
import { createAdminApis, required } from "./features/admin/api";
import { Overview } from "./features/analytics/Overview";
import { Incidents, SlaReport } from "./features/analytics/ServiceReports";
import { createOverviewLoader } from "./features/analytics/api";
import { Assistant } from "./features/assistant/Assistant";
import { AuthApp, type AuthApi } from "./features/auth/AuthApp";
import type { WorkspaceView } from "./features/auth/WorkspaceShell";
import { Inbox } from "./features/inbox/Inbox";
import { createInboxApi } from "./features/inbox/api";
import { Suggestions } from "./features/knowledge-suggestions/Suggestions";
import { Knowledge } from "./features/knowledge/Knowledge";
import { Complaints } from "./features/platform/Complaints";
import { Platform } from "./features/platform/Platform";
import { createExtensionApi } from "./features/platform/api";
import "./features/platform/extensions.css";

type Capabilities = components["schemas"]["Capabilities"];
export const apiOrigin = import.meta.env.VITE_API_BASE_URL || window.location.origin;
export const widgetOrigin = import.meta.env.VITE_WIDGET_ORIGIN || window.location.origin;

export function createAuthApi(baseUrl: string, siteOrigin: string): AuthApi {
  const client = createApiClient({ baseUrl });
  const params = { header: { Origin: siteOrigin } };
  return {
    async session() { return required((await client.get("/api/v1/auth/me")).data); },
    async login(body) { return required((await client.post("/api/v1/auth/login", { params, body })).data); },
    async register(body) { return required((await client.post("/api/v1/auth/register", { params, body })).data); },
    async logout(csrfToken) {
      await createApiClient({ baseUrl, csrfToken }).post("/api/v1/auth/logout", {
        params: { header: { Origin: siteOrigin, "X-CSRF-Token": csrfToken } },
      });
    },
  };
}

const authApi = createAuthApi(apiOrigin, window.location.origin);
const loadOverview = createOverviewLoader(apiOrigin);

function TenantInbox({ csrfToken, isAdmin, view }: { csrfToken: string; isAdmin: boolean; view: WorkspaceView }) {
  const inbox = useMemo(() => createInboxApi(apiOrigin, csrfToken), [csrfToken]);
  const admin = useMemo(() => createAdminApis(apiOrigin, csrfToken), [csrfToken]);
  const api = useMemo(() => createExtensionApi(apiOrigin, csrfToken), [csrfToken]);
  const [features, setFeatures] = useState<Capabilities["features"]>([]);
  const [suggestionRevision, setSuggestionRevision] = useState(0);
  const [knowledgeRevision, setKnowledgeRevision] = useState(0);

  useEffect(() => {
    let current = true;
    void api.capabilities().then((value) => {
      if (current) setFeatures(value.features);
    }).catch(() => {
      if (current) setFeatures([]);
    });
    return () => { current = false; };
  }, [api]);

  return <>
    <div hidden={view !== "inbox"}>
      <Inbox api={inbox} active={view === "inbox"} renderTools={(ticket) => <Assistant key={ticket.id} ticket={ticket}
        ask={features.includes("staff_assistant") ? api.askAssistant : undefined}
        suggest={features.includes("knowledge_suggestions") ? api.suggestKnowledge : undefined}
        onSuggested={() => setSuggestionRevision((value) => value + 1)}
      />} />
    </div>
    {isAdmin && <>
      <div className="ips-section-page" hidden={view !== "overview"}>
        <Overview load={loadOverview} />
        {features.includes("sla") && <SlaReport load={api.sla} />}
        {features.includes("incidents") && <Incidents api={api} categories={admin.admin.categories} />}
        {features.includes("complaints") && <Complaints api={api} />}
      </div>
      <div className="ips-section-page" hidden={view !== "settings"}>
        <Administration api={admin.admin} apiOrigin={apiOrigin} widgetOrigin={widgetOrigin} />
      </div>
      <div className="ips-section-page" hidden={view !== "knowledge"}>
        <Knowledge api={admin.knowledge} documents={features.includes("document_import")} revision={knowledgeRevision} />
        {features.includes("knowledge_suggestions") && <Suggestions api={api} revision={suggestionRevision}
          onApproved={() => setKnowledgeRevision((value) => value + 1)} />}
      </div>
    </>}
  </>;
}

function PlatformWorkspace({ csrfToken }: { csrfToken: string }) {
  const api = useMemo(() => createExtensionApi(apiOrigin, csrfToken), [csrfToken]);
  return <div className="ips-section-page"><Platform api={api} /></div>;
}

export function Routes() {
  return <AuthApp api={authApi}
    renderTenant={(session, view) => <TenantInbox key={session.tenant_id} csrfToken={session.csrf_token} isAdmin={session.role === "admin"} view={view} />}
    renderPlatform={(session) => <PlatformWorkspace csrfToken={session.csrf_token} />} />;
}
