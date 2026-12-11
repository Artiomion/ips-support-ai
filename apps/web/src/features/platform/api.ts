import { createApiClient } from "../../../../../packages/api-client/src/client";
import type { components } from "../../../../../packages/api-client/src/generated";
import { all, required } from "../admin/api";

type Schema = components["schemas"];

export function createExtensionApi(baseUrl: string, csrfToken: string) {
  const client = createApiClient({ baseUrl, csrfToken });
  const header = { "X-CSRF-Token": csrfToken };
  const query = (cursor?: string) => ({ limit: 100, ...(cursor ? { cursor } : {}) });

  return {
    async capabilities() {
      return required((await client.get("/api/v1/capabilities")).data);
    },
    async askAssistant(ticket_id: string, text: string) {
      return required((await client.post("/api/v1/tickets/{ticket_id}/assistant", {
        params: { path: { ticket_id }, header }, body: { text },
      })).data);
    },
    async suggestKnowledge(ticket_id: string) {
      return required((await client.post("/api/v1/tickets/{ticket_id}/knowledge-suggestions", {
        params: { path: { ticket_id }, header },
      })).data);
    },
    suggestions: () => all(async (cursor) => required((await client.get("/api/v1/knowledge/suggestions", {
      params: { query: query(cursor) },
    })).data)),
    async decideSuggestion(suggestion_id: string, decision: Schema["SuggestionDecision"]["decision"]) {
      return required((await client.post("/api/v1/knowledge/suggestions/{suggestion_id}/decision", {
        params: { path: { suggestion_id }, header }, body: { decision },
      })).data);
    },
    async sla() {
      return required((await client.get("/api/v1/analytics/sla")).data);
    },
    incidents: () => all(async (cursor) => required((await client.get("/api/v1/incidents", {
      params: { query: query(cursor) },
    })).data)),
    async decideIncident(incident_id: string, state: Schema["IncidentDecision"]["state"]) {
      return required((await client.put("/api/v1/incidents/{incident_id}", {
        params: { path: { incident_id }, header }, body: { state },
      })).data);
    },
    complaints: () => all(async (cursor) => required((await client.get("/api/v1/complaints", {
      params: { query: query(cursor) },
    })).data)),
    async complaint(complaint_id: string) {
      return required((await client.get("/api/v1/complaints/{complaint_id}", {
        params: { path: { complaint_id } },
      })).data);
    },
    async reviewComplaint(complaint_id: string, admin_note: string) {
      return required((await client.post("/api/v1/complaints/{complaint_id}/review", {
        params: { path: { complaint_id }, header }, body: { admin_note },
      })).data);
    },
    organizations: () => all(async (cursor) => required((await client.get("/api/v1/platform/organizations", {
      params: { query: query(cursor) },
    })).data)),
    async limits(organization_id: string) {
      return required((await client.get("/api/v1/platform/organizations/{organization_id}/limits", {
        params: { path: { organization_id } },
      })).data);
    },
    async saveLimits(organization_id: string, body: Schema["PlanLimits"]) {
      return required((await client.put("/api/v1/platform/organizations/{organization_id}/limits", {
        params: { path: { organization_id }, header }, body,
      })).data);
    },
  };
}

export type ExtensionApi = ReturnType<typeof createExtensionApi>;
