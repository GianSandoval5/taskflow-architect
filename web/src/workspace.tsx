import { useState, useEffect, useRef, useCallback, ReactNode } from 'react';
import {
  ChartNoAxesCombined,
  Search,
  Check,
  Plus,
  LogOut,
  Pencil,
  Trash2,
  ChevronDown,
  ClipboardList,
  CircleDashed,
  CircleCheck,
  Clock3,
  Inbox,
  RotateCw,
} from 'lucide-react';
import { api, Task, Session, Status, explain, states, priorities } from './api';
import { Edit, Metrics, Dialog } from './dialogs';

type Filter = Status | 'ALL';
type Modal = { kind: 'edit'; task?: Task } | { kind: 'remove'; task: Task } | { kind: 'report' };
const tabs = { ALL: 'Todas', PENDING: 'Pendientes', IN_PROGRESS: 'En curso', DONE: 'Completadas' };
const icons = [ClipboardList, CircleDashed, Clock3, CircleCheck];
const colors = ['purple', 'slate', 'amber', 'green'];
type Props = { session: Session; logout: () => void; brand: ReactNode; theme: ReactNode };
export function Workspace({ session, logout, brand, theme }: Props) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<Filter>('ALL');
  const [query, setQuery] = useState('');
  const [modal, setModal] = useState<Modal>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [live, setLive] = useState(false);
  const request = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++request.current;
    try {
      const all = await api.list();
      if (id === request.current) {
        setTasks(all);
        setError('');
      }
    } catch (e) {
      if (id === request.current) setError(explain(e));
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
    const stream = new EventSource('/api/events');
    let timer: number;
    stream.onopen = () => {
      setLive(true);
      void refresh();
    };
    stream.onerror = () => {
      setLive(false);
      void refresh();
    };
    stream.onmessage = (e) => {
      const event = JSON.parse(e.data);
      setNotice(
        event.action === 'deleted'
          ? 'Tarea eliminada'
          : event.action === 'created'
            ? 'Tarea creada'
            : event.status === 'DONE'
              ? 'Tarea completada'
              : 'Tarea actualizada',
      );
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setNotice(''), 2700);
      void refresh();
    };
    window.addEventListener('focus', refresh);
    return () => {
      stream.close();
      window.clearTimeout(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);
  const close = () => setModal(undefined);
  const perform = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      close();
      await refresh();
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  };
  const select = (task: Task, status: Status) => void perform(() => api.patch(task.id, { status }));
  const visible = tasks.filter(
    (t) =>
      (filter === 'ALL' || filter === t.status) &&
      (t.title + ' ' + t.description).toLowerCase().includes(query.toLowerCase().trim()),
  );
  const completed = tasks.filter((t) => t.status === 'DONE').length;
  const reset = () => {
    setFilter('ALL');
    setQuery('');
  };
  const add = () => setModal({ kind: 'edit' });
  return (
    <>
      <nav>
        <div className="wrap">
          {brand}
          <div className="actions">
            <span className="online">
              <i className={live ? 'live' : ''} />
              {live ? 'En línea' : 'Reconectando'}
            </span>
            {theme}
            <span className="account">
              <b>{session.email[0].toUpperCase()}</b>
              <span>{session.email}</span>
            </span>
            <button
              className="icon"
              title="Cerrar sesión"
              aria-label="Cerrar sesión"
              onClick={async () => {
                try {
                  await api.logout();
                  logout();
                } catch (e) {
                  setError(explain(e));
                }
              }}
            >
              <LogOut />
            </button>
          </div>
        </div>
      </nav>
      <main className="wrap dashboard">
        <header>
          <div>
            <small className="date">
              {new Date().toLocaleDateString('es-PE', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              })}
            </small>
            <h1>Mis tareas</h1>
          </div>
          <div className="actions">
            <button className="secondary" onClick={() => setModal({ kind: 'report' })}>
              <ChartNoAxesCombined />
              Reporte
            </button>
            <button className="primary" onClick={add}>
              <Plus />
              Nueva tarea
            </button>
          </div>
        </header>
        <section className="stats" aria-label="Resumen de tareas">
          {(Object.keys(tabs) as Filter[]).map((key, i) => {
            const Icon = icons[i];
            const count = i === 0 ? tasks.length : tasks.filter((t) => t.status === key).length;
            return (
              <button
                key={key}
                className={'stat ' + (filter === key ? 'active' : '')}
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
              >
                <span className={'tile ' + colors[i]}>
                  <Icon />
                </span>
                <span>
                  {i === 0 ? 'Total de tareas' : tabs[key]}
                  <strong>{loading ? '–' : count}</strong>
                </span>
              </button>
            );
          })}
        </section>
        <section className="panel">
          <header>
            <div className="summary">
              <h2>{filter === 'ALL' ? 'Todas las tareas' : tabs[filter]}</h2>
              <span>
                {completed} de {tasks.length} completadas
              </span>
            </div>
            <label className="input search">
              <Search />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Buscar tareas"
                placeholder="Buscar tareas…"
              />
            </label>
          </header>
          {error && modal?.kind !== 'remove' && (
            <div className="error" role="alert">
              {error}
              <button className="link" onClick={refresh}>
                <RotateCw />
                Reintentar
              </button>
            </div>
          )}
          {loading ? (
            <p className="empty" role="status">
              Cargando tareas…
            </p>
          ) : !visible.length && !error ? (
            <div className="empty">
              <div className="illustration">
                <Inbox />
              </div>
              <h3>{query || filter !== 'ALL' ? 'Sin coincidencias' : 'Tu lista está vacía'}</h3>
              {query || filter !== 'ALL' ? (
                <button className="link" onClick={reset}>
                  Ver todas las tareas
                </button>
              ) : (
                <>
                  <p>Crea tu primera tarea y sigue el avance desde aquí.</p>
                  <button className="link" onClick={add}>
                    <Plus />
                    Crear primera tarea
                  </button>
                </>
              )}
            </div>
          ) : (
            <ul>
              {visible.map((t) => (
                <li key={t.id}>
                  <button
                    className={'check ' + t.status}
                    aria-label={t.status === 'DONE' ? 'Reabrir ' + t.title : 'Completar ' + t.title}
                    disabled={busy}
                    onClick={() => select(t, t.status === 'DONE' ? 'PENDING' : 'DONE')}
                  >
                    {t.status === 'DONE' && <Check />}
                  </button>
                  <button
                    className={'details ' + t.status}
                    onClick={() => setModal({ kind: 'edit', task: t })}
                  >
                    <strong>{t.title}</strong>
                    {t.description && <span>{t.description}</span>}
                  </button>
                  <span className={'priority ' + t.priority}>
                    <i />
                    {priorities[t.priority]}
                  </span>
                  <div className={'status ' + t.status}>
                    <select
                      aria-label={'Estado de ' + t.title}
                      value={t.status}
                      disabled={busy}
                      onChange={(e) => select(t, e.target.value as Status)}
                    >
                      {Object.entries(states).map(([key, value]) => (
                        <option key={key} value={key}>
                          {value}
                        </option>
                      ))}
                    </select>
                    <ChevronDown />
                  </div>
                  <div className="row-actions">
                    <button
                      className="icon"
                      aria-label={'Editar ' + t.title}
                      onClick={() => setModal({ kind: 'edit', task: t })}
                    >
                      <Pencil />
                    </button>
                    <button
                      className="icon danger"
                      aria-label={'Eliminar ' + t.title}
                      onClick={() => {
                        setError('');
                        setModal({ kind: 'remove', task: t });
                      }}
                    >
                      <Trash2 />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
      {notice && (
        <div role="status" className="toast">
          <CircleCheck />
          {notice}
        </div>
      )}
      {modal?.kind === 'edit' && (
        <Edit
          task={modal.task}
          close={close}
          refresh={() => {
            if (!modal.task) reset();
            void refresh();
          }}
        />
      )}
      {modal?.kind === 'report' && <Metrics tasks={tasks} close={close} />}
      {modal?.kind === 'remove' && (
        <Dialog title="Eliminar tarea" close={close} busy={busy}>
          <p>
            Se eliminará «{modal.task.title}» de tu lista y del reporte. Esta acción es permanente.
          </p>
          {error && <p role="alert">{error}</p>}
          <footer>
            <button className="secondary" onClick={close} disabled={busy}>
              Cancelar
            </button>
            <button
              className="primary delete"
              disabled={busy}
              onClick={() => perform(() => api.remove(modal.task.id))}
            >
              Eliminar
            </button>
          </footer>
        </Dialog>
      )}
    </>
  );
}
