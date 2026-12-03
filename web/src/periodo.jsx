import { useMemo, useState } from 'react';

// Filtro de periodo compartido (Clientes, Canales de venta): el año del menú, un trimestre de ese año,
// los últimos n meses o un rango de meses. «todos» son los meses con datos, en orden.
export function usePeriodo(todos, anio) {
  const [periodo, setPeriodo] = useState({ modo: 'anio', trim: 1, n: 6, desde: '', hasta: '' });
  const meses = useMemo(() => {
    const a = String(anio || (todos.length ? todos[todos.length - 1].slice(0, 4) : ''));
    if (periodo.modo === 'trim') {
      const t = [1, 2, 3].map((k) => `${a}-${String((periodo.trim - 1) * 3 + k).padStart(2, '0')}`);
      return todos.filter((m) => t.includes(m));
    }
    if (periodo.modo === 'ult') return todos.slice(-periodo.n);
    if (periodo.modo === 'rango') return todos.filter((m) => (!periodo.desde || m >= periodo.desde) && (!periodo.hasta || m <= periodo.hasta));
    return todos.filter((m) => m.startsWith(a));
  }, [todos, periodo, anio]);
  return [periodo, setPeriodo, meses];
}

export function SelectorPeriodo({ periodo, onChange, anio, todos, meses }) {
  return (
    <div className="row" style={{ gap: 10 }}>
      <span className="muted" style={{ width: 90 }}>Periodo</span>
      <div className="seg">
        <button className={periodo.modo === 'anio' ? 'on' : ''} onClick={() => onChange({ modo: 'anio' })}>Año {anio}</button>
        {[1, 2, 3, 4].map((t) => <button key={t} className={periodo.modo === 'trim' && periodo.trim === t ? 'on' : ''} onClick={() => onChange({ modo: 'trim', trim: t })}>T{t}</button>)}
      </div>
      <div className="seg">
        {[3, 6, 12].map((k) => <button key={k} className={periodo.modo === 'ult' && periodo.n === k ? 'on' : ''} onClick={() => onChange({ modo: 'ult', n: k })}>Últimos {k} meses</button>)}
      </div>
      <div className="seg"><button className={periodo.modo === 'rango' ? 'on' : ''} onClick={() => onChange({ modo: 'rango', desde: periodo.desde || meses[0] || '', hasta: periodo.hasta || meses[meses.length - 1] || '' })}>Fechas…</button></div>
      {periodo.modo === 'rango' && (
        <span className="row" style={{ gap: 6 }}>
          <input type="month" value={periodo.desde} min={todos[0]} max={todos[todos.length - 1]} onChange={(e) => onChange({ desde: e.target.value })} />
          <span className="muted">a</span>
          <input type="month" value={periodo.hasta} min={todos[0]} max={todos[todos.length - 1]} onChange={(e) => onChange({ hasta: e.target.value })} />
        </span>
      )}
    </div>
  );
}
