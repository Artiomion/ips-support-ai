import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { VStack } from "@astryxdesign/core/Layout";
import { TextInput } from "@astryxdesign/core/TextInput";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ApiError } from "../../../../../packages/api-client/src/client";
import type { components } from "../../../../../packages/api-client/src/generated";
import { Brand, WorkspaceShell, type WorkspaceView } from "./WorkspaceShell";

type Session = components["schemas"]["StaffSession"];
type Login = components["schemas"]["LoginInput"];
type Register = components["schemas"]["RegisterInput"];
export type AuthApi = {
  session: () => Promise<Session>;
  login: (body: Login) => Promise<Session>;
  register: (body: Register) => Promise<Session>;
  logout?: (csrfToken: string) => Promise<void>;
};

function SupportFlow() {
  return <aside className="ips-login-story" aria-label="Как работает поддержка">
    <p className="ips-story-kicker"><span aria-hidden="true" /> ПОДДЕРЖКА КЛИЕНТОВ</p>
    <h2>От вопроса<br />до решения.</h2>
    <p>Помощник ищет ответ в базе знаний компании и передаёт диалог специалисту, когда нужна его помощь.</p>
    <ol className="ips-story-flow">
      <li><span><Icon icon="search" /></span>Вопрос клиента</li>
      <li><span><Icon icon="checkDouble" /></span>Поиск в базе знаний</li>
      <li><span><Icon icon="viewColumns" /></span>Диалог со специалистом</li>
    </ol>
  </aside>;
}

export function AuthApp({ api, renderTenant, renderPlatform }: {
  api: AuthApi;
  renderTenant?: (session: components["schemas"]["TenantStaffSession"], view: WorkspaceView) => ReactNode;
  renderPlatform?: (session: components["schemas"]["PlatformSession"]) => ReactNode;
}) {
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(true);
  const [registering, setRegistering] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [company, setCompany] = useState("");
  const [view, setView] = useState<WorkspaceView>("inbox");

  useEffect(() => {
    let current = true;
    api.session().then((value) => { if (current) setSession(value); }).catch((err: unknown) => {
      if (current && (!(err instanceof ApiError) || err.status !== 401)) setError("Не удалось проверить сессию. Попробуйте войти.");
    }).finally(() => { if (current) setChecking(false); });
    return () => { current = false; };
  }, [api]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!email.trim() || !password || (registering && !company.trim())) {
      setError("Заполните все поля.");
      return;
    }
    setPending(true);
    setError("");
    try {
      const result = registering ? await api.register({ organization_name: company, email, password }) : await api.login({ email, password });
      setPassword("");
      setSession(result);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? "Неверная почта или пароль." : "Не удалось выполнить запрос. Проверьте данные и попробуйте ещё раз.");
    } finally { setPending(false); }
  }

  async function logout() {
    if (!session || !api.logout || pending) return;
    setPending(true);
    setError("");
    try {
      await api.logout(session.csrf_token);
      setSession(null);
      setView("inbox");
      setRegistering(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setSession(null);
        setView("inbox");
        setRegistering(false);
      } else {
        setError("Не удалось выйти. Попробуйте ещё раз.");
      }
    } finally {
      setPending(false);
    }
  }

  if (session) return <WorkspaceShell session={session} view={view} setView={setView}
    logout={api.logout ? () => { void logout(); } : undefined} pending={pending} error={error}>
    {session.scope === "tenant" ? renderTenant?.(session, view) : renderPlatform?.(session)}
  </WorkspaceShell>;

  return <main className="ips-login">
    <section className="ips-login-pane">
      <Brand />
      {checking ? <p className="ips-login-form" role="status">Проверяем сессию…</p> : <div className="ips-login-form">
        <h2>{registering ? "Регистрация компании" : "Вход"}</h2>
        <p>{registering ? "Создайте рабочее пространство поддержки." : "Войдите в рабочее пространство поддержки."}</p>
        <form onSubmit={submit}><VStack gap={4} width="100%">
          {error && <p role="alert" className="ips-notice">{error}</p>}
          {registering && <TextInput label="Название компании" htmlName="organization_name" autoComplete="organization" value={company} onChange={setCompany} size="lg" />}
          <TextInput label="Электронная почта" htmlName="email" type="email" autoComplete="email" value={email} onChange={setEmail} size="lg" />
          <TextInput label="Пароль" htmlName="password" type="password" autoComplete={registering ? "new-password" : "current-password"} value={password} onChange={setPassword} size="lg" />
          <Button type="submit" variant="primary" label={registering ? "Зарегистрироваться" : "Войти"} size="lg" width="100%" isLoading={pending} />
        </VStack></form>
        <button className="ips-auth-switch" type="button" disabled={pending}
          onClick={() => { setRegistering(!registering); setError(""); }}>
          {registering ? "Уже есть аккаунт? Войти" : "Создать компанию"}
        </button>
      </div>}
    </section>
    <SupportFlow />
  </main>;
}
