import { ReactNode, useRef, useEffect, useState } from 'react';
import { X, Download, RefreshCw } from 'lucide-react';
import { api, explain, Task, Draft, priorities, Report } from './api';

type DialogProps = { close: () => void };
export function Dialog({
  title,
  close,
  children,
  busy = false,
}: DialogProps & { title: string; children: ReactNode; busy?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = ref.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog
      aria-labelledby="dialog-title"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <header>
        <h2 id="dialog-title">{title}</h2>
        <button className="icon" onClick={close} disabled={busy} aria-label="Cerrar">
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function Edit({ task, close, refresh }: DialogProps & { task?: Task; refresh: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <Dialog title={task ? 'Editar tarea' : 'Nueva tarea'} close={close} busy={busy}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const data: Draft = {
            title: String(form.get('title')).trim(),
            description: String(form.get('description')).trim(),
            priority: form.get('priority') as Draft['priority'],
          };
          if (!data.title) {
            setError('Escribe un título para la tarea.');
            return;
          }
          setBusy(true);
          try {
            if (task) await api.patch(task.id, data);
            else await api.add(data);
            close();
            refresh();
          } catch (e) {
            setError(explain(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Título
          <input
            name="title"
            maxLength={120}
            required
            placeholder="¿Qué necesitas hacer?"
            defaultValue={task?.title}
          />
        </label>
        <label>
          Descripción <small>(opcional)</small>
          <textarea
            name="description"
            rows={3}
            maxLength={1000}
            placeholder="Agrega detalles…"
            defaultValue={task?.description}
          />
        </label>
        <label>
          Prioridad
          <select name="priority" defaultValue={task?.priority ?? 'MEDIUM'}>
            {Object.entries(priorities).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" className="secondary" disabled={busy} onClick={close}>
            Cancelar
          </button>
          <button className="primary" disabled={busy}>
            {busy ? 'Guardando…' : task ? 'Guardar cambios' : 'Crear tarea'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
function duration(seconds: number | null) {
  if (seconds === null) return 'Sin datos';
  if (seconds < 1) return '< 1 s';
  if (seconds < 60) return Math.round(seconds) + ' s';
  if (seconds < 3600) return Math.round(seconds / 60) + ' min';
  return (seconds / 3600).toLocaleString('es-PE', { maximumFractionDigits: 1 }) + ' h';
}
export function Metrics({ close, tasks }: DialogProps & { tasks: Task[] }) {
  const [data, setData] = useState<Report>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = async () => {
    setBusy(true);
    setError('');
    try {
      setData(await api.report());
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void load();
  }, []);
  async function download() {
    setBusy(true);
    try {
      const url = URL.createObjectURL(await api.csv());
      const link = document.createElement('a');
      link.href = url;
      link.download = 'taskflow.csv';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  }
  const syncing =
    data &&
    (data.total !== tasks.length ||
      data.completed !== tasks.filter((t) => t.status === 'DONE').length);
  const percent = data && data.total ? Math.round((100 * data.completed) / data.total) : 0;
  return (
    <Dialog title="Reporte de tareas" close={close}>
      {error && <p role="alert">{error}</p>}
      {busy && !data && <p role="status">Calculando métricas…</p>}
      {data && (
        <>
          <p>Generado el {new Date(data.generatedAt).toLocaleString('es-PE')}</p>
          <div className="report">
            <div
              className="ring"
              style={{ background: 'conic-gradient(var(--accent) ' + percent + '%,var(--line) 0)' }}
            >
              <b>{percent}%</b>
            </div>
            <dl>
              <dt>Completadas</dt>
              <dd>{data.completed}</dd>
              <dt>Sin completar</dt>
              <dd>{data.pending}</dd>
              <dt>Tiempo promedio</dt>
              <dd>{duration(data.averageSeconds)}</dd>
            </dl>
          </div>
          <p className="hint">
            {syncing
              ? 'Hay cambios por procesar. Actualiza el reporte en unos segundos.'
              : 'El promedio mide el tiempo desde la creación hasta la última finalización de las tareas completadas.'}
          </p>
        </>
      )}
      <footer>
        <button className="secondary" disabled={busy} onClick={load}>
          <RefreshCw />
          {error ? 'Reintentar' : 'Actualizar'}
        </button>
        <button className="primary" disabled={busy || !data || !!syncing} onClick={download}>
          <Download />
          Descargar CSV
        </button>
      </footer>
    </Dialog>
  );
}
