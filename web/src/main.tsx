import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import { ArrowRight, Check, Eye, EyeOff, LockKeyhole, Mail, Moon, Sun } from 'lucide-react';
import '@fontsource-variable/dm-sans/index.css';
import { Workspace } from './workspace';
import { api, ApiError, explain, Session } from './api';
import './style.css';

function Brand() {
  return (
    <div className="brand">
      <img src="/mark.svg" alt="" width={36} height={36} />
      TaskFlow
    </div>
  );
}

function Theme() {
  const [dark, setDark] = useState(localStorage.getItem('theme') === 'dark');
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  }, [dark]);
  return (
    <button
      className="icon"
      onClick={() => setDark(!dark)}
      title={dark ? 'Modo claro' : 'Modo oscuro'}
      aria-label={dark ? 'Modo claro' : 'Modo oscuro'}
    >
      {dark ? <Sun /> : <Moon />}
    </button>
  );
}
function Auth({ onSession, expired }: { onSession: (s: Session) => void; expired: boolean }) {
  const [register, setRegister] = useState(false);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(expired ? 'Tu sesión expiró. Vuelve a ingresar.' : '');
  return (
    <main className="auth">
      <section className="intro">
        <Brand />
        <div className="pitch">
          <h1>
            Tus tareas,
            <br />
            <em>en orden.</em>
          </h1>
          <p>Organiza lo que tienes pendiente y descubre cuánto avanzas cada día.</p>
          <div className="art" aria-hidden="true">
            <div className="orbit" />
            <span className="star">✦</span>
            <div className="sample">
              <span className="tile purple">
                <Check />
              </span>
              <div>
                <b>Preparar la presentación</b>
                <div className="track">
                  <i />
                </div>
              </div>
              <b>75%</b>
            </div>
            <div className="sample done">
              <span className="tile green">
                <Check />
              </span>
              <s>Revisar el prototipo</s>
              <span>Listo</span>
            </div>
          </div>
        </div>
        <small>TaskFlow Architect</small>
      </section>
      <section className="access">
        <header>
          <Brand />
          <Theme />
        </header>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setError('');
            setBusy(true);
            const form = new FormData(e.currentTarget);
            try {
              onSession(
                await api.login(
                  register ? 'register' : 'login',
                  String(form.get('email')),
                  String(form.get('password')),
                ),
              );
            } catch (e) {
              setError(explain(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          <h2>{register ? 'Crea tu cuenta' : 'Inicia sesión'}</h2>
          <p>
            {register
              ? 'Tu espacio de tareas empieza aquí.'
              : 'Ingresa para ver tus tareas y reportes.'}
          </p>
          <label>
            Correo electrónico
            <div className="input">
              <Mail />
              <input
                name="email"
                type="email"
                required
                autoComplete="email"
                placeholder="nombre@ejemplo.com"
                maxLength={254}
              />
            </div>
          </label>
          <label>
            Contraseña
            <div className="input">
              <LockKeyhole />
              <input
                name="password"
                required
                minLength={10}
                maxLength={128}
                type={visible ? 'text' : 'password'}
                autoComplete={register ? 'new-password' : 'current-password'}
                placeholder={register ? 'Mínimo 10 caracteres' : 'Escribe tu contraseña'}
              />
              <button
                type="button"
                className="icon"
                aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff /> : <Eye />}
              </button>
            </div>
          </label>
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={busy}>
            {busy ? 'Un momento…' : register ? 'Crear cuenta' : 'Ingresar'}
            <ArrowRight />
          </button>
          <div className="switch">
            {register ? '¿Ya tienes cuenta?' : '¿Es tu primera vez?'}{' '}
            <button
              type="button"
              className="link"
              disabled={busy}
              onClick={() => {
                setRegister(!register);
                setError('');
              }}
            >
              {register ? 'Inicia sesión' : 'Crear cuenta'}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
function App() {
  const [session, setSession] = useState<Session | null>();
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState('');
  function load() {
    setError('');
    api
      .me()
      .then(setSession)
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) setSession(null);
        else setError(explain(e));
      });
  }
  useEffect(() => {
    load();
    function ended() {
      setExpired(true);
      setSession(null);
    }
    window.addEventListener('session-ended', ended);
    return () => window.removeEventListener('session-ended', ended);
  }, []);
  if (session === undefined)
    return (
      <main className="loading">
        <Brand />
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button className="secondary" onClick={load}>
              Reintentar
            </button>
          </>
        ) : (
          <p>Cargando tu espacio…</p>
        )}
      </main>
    );
  if (!session)
    return (
      <Auth
        onSession={(s) => {
          setSession(s);
          setExpired(false);
        }}
        expired={expired}
      />
    );
  return (
    <Workspace
      session={session}
      logout={() => setSession(null)}
      brand={<Brand />}
      theme={<Theme />}
    />
  );
}
createRoot(document.getElementById('root')!).render(<App />);
