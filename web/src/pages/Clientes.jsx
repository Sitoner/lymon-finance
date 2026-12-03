import { useEffect, useMemo, useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, LabelList } from 'recharts';
import { api } from '../api.js';
import { Stat, Leyenda, useColores } from '../ui.jsx';
import { fEur, fMes, fMesLargo, fNum } from '../format.js';
import { Editable } from './tratos.jsx';

// Clientes: cuántos nuevos y cuántas bajas hay cada mes y por qué canal llegan (directo de Lymon, distribuidor de TPV
// o consultora), en el periodo que se elija. Desde aquí se dice con quién va cada cliente.
const CANALES = [
  ['directo', 'Directo Lymon', 'series-1'],
  ['distribuidor', 'Distribuidor TPV', 'series-2'],
  ['consultora', 'Consultora', 'series-3'],
  ['referido', 'Referido', 'series-4'],
];
const nombreCanal = Object.fromEntries(CANALES.map(([k, v]) => [k, v]));
const nombreMes = (m) => (m ? `${fMesLargo(m)} ${m.slice(0, 4)}` : '');
const mesCorto = (m) => (m ? `${fMes(m).toLowerCase()} ${m.slice(2, 4)}` : '');
// ¿Pagaba cuota a fin de ese mes?
const pagaEn = (x, m) => !!x.alta && x.alta <= m && (!x.baja || x.baja > m);

export default function Clientes({ avisar, recargar, anio }) {
  const c = useColores();
  const [d, setD] = useState(null);
  const [buscar, setBuscar] = useState('');
  const [canal, setCanal] = useState('');
  const [estado, setEstado] = useState('activos');
  const [mesElegido, setMesElegido] = useState(null);
  const [vista, setVista] = useState('altas'); // altas | bajas | ambas
  // Periodo: año (el del menú), un trimestre de ese año, los últimos n meses o un rango de meses
  const [periodo, setPeriodo] = useState({ modo: 'anio', trim: 1, n: 6, desde: '', hasta: '' });

  useEffect(() => { api.get('/api/clientes').then(setD).catch((e) => avisar(e.message, true)); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Guarda el canal de un cliente o de una cuenta entera (todas sus sociedades)
  const guardar = async (fila, cambios) => {
    try {
      let r;
      for (const cli of fila.sociedades || [fila]) {
        const v = { ...cli, ...cambios };
        // Solo venta → 100 € por el alta; la instalación y el soporte son de Lymon.
        // Instalación + soporte (instala, cobra la instalación y atiende) → su % recurrente, sin los 100 €.
        const soporte = v.socio_id ? v.soporte : 'lymon';
        r = await api.put(`/api/clientes/${encodeURIComponent(cli.clave)}`, {
          cliente: cli.cliente, socio_id: v.socio_id || null, soporte, pct: soporte === 'socio' ? v.pct : null,
          cuenta: v.cuenta ? String(v.cuenta).trim() : null, inicio: cli.inicio, cobra_alta: !!v.socio_id && soporte !== 'socio',
        });
      }
      setD(r);
      recargar();
    } catch (e) { avisar(e.message, true); }
  };

  const todos = useMemo(() => (d ? d.porMes.map((m) => m.mes) : []), [d]);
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
  // Clientes nuevos y bajas de cada mes, y cuántos pagaban a fin de mes, de la procedencia elegida
  const serie = useMemo(() => {
    if (!d) return [];
    const cl = d.clientes.filter((x) => !canal || x.canal === canal);
    return meses.map((m) => {
      const altas = cl.filter((x) => x.alta === m), bajas = cl.filter((x) => x.baja === m);
      return { mes: m, altas: altas.length, bajas: bajas.length, neto: altas.length - bajas.length, pagando: cl.filter((x) => pagaEn(x, m)).length,
        nombresAltas: altas.map((x) => x.cliente), nombresBajas: bajas.map((x) => x.cliente) };
    });
  }, [d, meses, canal]);
  if (!d) return <div className="empty">Cargando…</div>;
  if (!d.clientes.length) return <div className="empty">Aún no hay facturas recurrentes: importa las de Beel para ver los clientes.</div>;

  const delCanal = d.clientes.filter((x) => !canal || x.canal === canal);
  const n = serie.length;
  const altas = serie.reduce((a, m) => a + m.altas, 0);
  const bajas = serie.reduce((a, m) => a + m.bajas, 0);
  const antes = n ? (() => { const i = todos.indexOf(serie[0].mes); return i > 0 ? delCanal.filter((x) => pagaEn(x, todos[i - 1])).length : 0; })() : 0;
  const alFinal = n ? serie[n - 1].pagando : 0;
  const media = (v) => (n ? fNum(Math.round((v / n) * 10) / 10) : '—');
  const textoPeriodo = n ? (n === 1 ? nombreMes(serie[0].mes).toLowerCase() : `${mesCorto(serie[0].mes)} – ${mesCorto(serie[n - 1].mes)}`) : 'sin datos';
  const hoy = delCanal.filter((x) => x.activo);

  const filas = agrupar(d.clientes);
  const socios = d.socios.filter((s) => s.activo);
  const q = buscar.trim().toLowerCase();
  // Con un mes elegido se ven sus altas y sus bajas, estén activos o no
  const lista = filas.filter((x) => (mesElegido || estado === 'todos' || (estado === 'activos' ? x.activo : !x.activo))
    && (!canal || x.canal === canal)
    && (!mesElegido || (x.sociedades || [x]).some((y) => (vista !== 'bajas' && y.alta === mesElegido) || (vista !== 'altas' && y.baja === mesElegido)))
    && (!q || `${x.cliente} ${x.socio || ''} ${(x.sociedades || []).map((y) => y.cliente).join(' ')}`.toLowerCase().includes(q)));

  const colorAltas = c[(CANALES.find(([k]) => k === canal) || CANALES[0])[2]];
  const etiqueta = (color) => ({ fill: color, fontSize: 14, fontWeight: 700 });
  const quien = canal ? nombreCanal[canal].toLowerCase() : 'todos los canales';
  const cambiarPeriodo = (cambios) => { setPeriodo({ ...periodo, ...cambios }); setMesElegido(null); };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Clientes</h1>
          <div className="sub">Clientes nuevos y bajas de cada mes. Un cliente es nuevo el mes de su primera cuota y es baja el mes siguiente a la última. Los distribuidores, consultoras y referidos se dan de alta en Canales de venta.</div>
        </div>
      </div>

      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="row" style={{ gap: 10 }}>
          <span className="muted" style={{ width: 90 }}>Periodo</span>
          <div className="seg">
            <button className={periodo.modo === 'anio' ? 'on' : ''} onClick={() => cambiarPeriodo({ modo: 'anio' })}>Año {anio}</button>
            {[1, 2, 3, 4].map((t) => <button key={t} className={periodo.modo === 'trim' && periodo.trim === t ? 'on' : ''} onClick={() => cambiarPeriodo({ modo: 'trim', trim: t })}>T{t}</button>)}
          </div>
          <div className="seg">
            {[3, 6, 12].map((k) => <button key={k} className={periodo.modo === 'ult' && periodo.n === k ? 'on' : ''} onClick={() => cambiarPeriodo({ modo: 'ult', n: k })}>Últimos {k} meses</button>)}
          </div>
          <div className="seg"><button className={periodo.modo === 'rango' ? 'on' : ''} onClick={() => cambiarPeriodo({ modo: 'rango', desde: periodo.desde || meses[0] || '', hasta: periodo.hasta || meses[meses.length - 1] || '' })}>Fechas…</button></div>
          {periodo.modo === 'rango' && (
            <span className="row" style={{ gap: 6 }}>
              <input type="month" value={periodo.desde} min={todos[0]} max={todos[todos.length - 1]} onChange={(e) => cambiarPeriodo({ desde: e.target.value })} />
              <span className="muted">a</span>
              <input type="month" value={periodo.hasta} min={todos[0]} max={todos[todos.length - 1]} onChange={(e) => cambiarPeriodo({ hasta: e.target.value })} />
            </span>
          )}
        </div>
        <div className="row" style={{ gap: 10 }}>
          <span className="muted" style={{ width: 90 }}>Procedencia</span>
          <div className="seg">
            {[['', 'Todos'], ...CANALES.map(([k, v]) => [k, v])].map(([k, v]) => (
              <button key={k || 'todos'} className={canal === k ? 'on' : ''} onClick={() => { setCanal(k); setMesElegido(null); }}>{v}</button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid g-4">
        <Stat label="Clientes nuevos" value={fNum(altas)} tono="pos"><span>{textoPeriodo} · media de {media(altas)} al mes</span></Stat>
        <Stat label="Bajas" value={fNum(bajas)} tono={bajas ? 'neg' : ''}><span>{textoPeriodo} · media de {media(bajas)} al mes</span></Stat>
        <Stat label="Neto" value={`${altas - bajas >= 0 ? '+' : ''}${fNum(altas - bajas)}`} tono={altas - bajas >= 0 ? 'pos' : 'neg'}>
          <span>de {fNum(antes)} a {fNum(alFinal)} clientes pagando</span>
        </Stat>
        <Stat label={n ? `Pagando a fin de ${mesCorto(serie[n - 1].mes)}` : 'Pagando'} value={fNum(alFinal)}>
          <span>media del periodo: {media(serie.reduce((a, m) => a + m.pagando, 0))} · hoy {fNum(hoy.length)} ({fNum(hoy.reduce((a, x) => a + x.locales, 0))} locales, {fEur(hoy.reduce((a, x) => a + x.cuota, 0))}/mes)</span>
        </Stat>
      </div>

      <div className="card">
        <div className="chart-title">
          <h2 style={{ margin: 0 }}>{vista === 'altas' ? 'Clientes nuevos por mes' : vista === 'bajas' ? 'Bajas por mes' : 'Nuevos y bajas por mes'} <span className="muted" style={{ fontWeight: 500, fontSize: 14 }}>· {quien}</span></h2>
          <div className="row" style={{ gap: 10 }}>
            {vista === 'ambas' && <Leyenda items={[{ label: 'Nuevos', color: colorAltas }, { label: 'Bajas', color: c.critical }]} />}
            <div className="seg">
              {[['altas', 'Altas'], ['bajas', 'Bajas'], ['ambas', 'Altas y bajas']].map(([k, v]) => (
                <button key={k} className={vista === k ? 'on' : ''} onClick={() => setVista(k)}>{v}</button>
              ))}
            </div>
          </div>
        </div>
        {n ? (
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={serie} margin={{ top: 26, right: 8, left: -18, bottom: 0 }} barCategoryGap={vista === 'ambas' ? '22%' : '30%'} barGap={4}
              onClick={(e) => e?.activeLabel && setMesElegido(mesElegido === e.activeLabel ? null : e.activeLabel)} style={{ cursor: 'pointer' }}>
              <CartesianGrid vertical={false} stroke={c.grid} />
              <XAxis dataKey="mes" tickFormatter={(m) => `${fMes(m)}${m.endsWith('-01') || n > 12 ? ` ${m.slice(2, 4)}` : ''}`} tick={{ fill: c['text-2'], fontSize: 12 }} axisLine={{ stroke: c.border }} tickLine={false} />
              <YAxis allowDecimals={false} tick={{ fill: c['text-3'], fontSize: 12 }} axisLine={false} tickLine={false} />
              <Tooltip cursor={{ fill: c.grid, opacity: 0.5 }} content={<TipMes c={c} vista={vista} />} />
              {vista !== 'bajas' && (
                <Bar dataKey="altas" fill={colorAltas} radius={[5, 5, 0, 0]} isAnimationActive={false}>
                  <LabelList dataKey="altas" position="top" style={etiqueta(c['text-2'])} />
                </Bar>
              )}
              {vista !== 'altas' && (
                <Bar dataKey="bajas" fill={c.critical} radius={[5, 5, 0, 0]} isAnimationActive={false}>
                  <LabelList dataKey="bajas" position="top" style={etiqueta(c.critical)} />
                </Bar>
              )}
            </BarChart>
          </ResponsiveContainer>
        ) : <div className="empty">No hay meses con datos en este periodo.</div>}
        <div className="kpi-foot">Pulsa un mes para ver esos clientes en la lista de abajo.</div>
      </div>

      <div className="card">
        <div className="chart-title">
          <h2 style={{ margin: 0 }}>
            {mesElegido ? <>{vista === 'altas' ? 'Nuevos' : vista === 'bajas' ? 'Bajas' : 'Nuevos y bajas'} de {nombreMes(mesElegido).toLowerCase()} <button className="btn sm ghost" onClick={() => setMesElegido(null)}>✕ ver todos</button></> : 'Lista de clientes'}
          </h2>
          <div className="row">
            <input type="search" placeholder="Buscar cliente o socio…" value={buscar} onChange={(e) => setBuscar(e.target.value)} style={{ width: 200 }} />
            <div className="seg">
              {[['activos', 'Activos'], ['bajas', 'Bajas'], ['todos', 'Todos']].map(([k, v]) => <button key={k} className={estado === k ? 'on' : ''} onClick={() => setEstado(k)}>{v}</button>)}
            </div>
          </div>
        </div>
        <div className="tbl-wrap" style={{ marginTop: 10 }}>
          <table>
            <thead><tr><th>Cliente</th><th>Alta</th><th className="n">Locales</th><th className="n">Cuota/mes</th><th>Canal</th><th>Modalidad</th><th title="Marca con varias sociedades (p. ej. SAO): pon el mismo nombre en todas y salen juntas">Cuenta</th></tr></thead>
            <tbody>
              {lista.map((x) => <FilaCliente key={x.clave} x={x} socios={socios} onGuardar={(cambios) => guardar(x, cambios)} />)}
              {!lista.length && <tr><td colSpan={7} className="empty">Ningún cliente con estos filtros.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="kpi-foot">
          Solo venta: 100 € por el alta; Lymon instala y da el soporte. Instalación + soporte: el socio instala, cobra la instalación y atiende al cliente, y se lleva su % de la cuota
          (el de su trato en Canales de venta). Para un % distinto con un cliente concreto, escríbelo al lado. Cuota sin IVA del último mes facturado.
        </div>
      </div>
    </div>
  );
}

function FilaCliente({ x, socios, onGuardar }) {
  const s = socios.find((y) => y.id === x.socio_id);
  // Al elegir socio, la modalidad de su trato (venta o instalación + soporte)
  const cambiarSocio = (v) => {
    const nuevo = socios.find((y) => String(y.id) === v);
    onGuardar({ socio_id: v ? Number(v) : null, soporte: nuevo && nuevo.modalidad !== 'venta' ? 'socio' : 'lymon', pct: null });
  };
  return (
    <tr style={{ opacity: x.activo ? 1 : 0.6 }}>
      <td>
        <b style={{ fontWeight: 550 }}>{x.cliente}</b>
        {x.sociedades && (
          <div className="muted" style={{ fontSize: 12 }}>
            {x.sociedades.map((y) => `${y.cliente}${y.activo ? '' : ` (baja ${fMes(y.baja).toLowerCase()})`}`).join(' · ')}
          </div>
        )}
        {!x.activo && <div className="muted" style={{ fontSize: 12 }}>baja en {nombreMes(x.baja).toLowerCase()}</div>}
      </td>
      <td style={{ whiteSpace: 'nowrap' }}>{fMes(x.alta)} {x.alta?.slice(0, 4)}</td>
      <td className="n">{x.activo ? fNum(x.locales) : '—'}</td>
      <td className="n">{x.activo ? fEur(x.cuota) : '—'}</td>
      <td>
        <select value={x.socio_id || ''} style={{ maxWidth: 200 }} onChange={(e) => cambiarSocio(e.target.value)}>
          <option value="">Directo Lymon</option>
          {CANALES.slice(1).map(([k, v]) => (
            <optgroup key={k} label={v}>
              {socios.filter((y) => y.tipo === k).map((y) => <option key={y.id} value={y.id}>{y.nombre}</option>)}
            </optgroup>
          ))}
        </select>
        {x.canal !== 'directo' && <span className={`badge ${x.canal === 'distribuidor' ? 'warn' : ''}`} style={{ marginLeft: 6 }}>{{ distribuidor: 'TPV', consultora: 'consultora', referido: 'referido' }[x.canal]}</span>}
      </td>
      <td>
        {x.socio_id ? (
          <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
            {x.canal === 'referido' ? <span className="muted">Solo venta ({fEur(s?.alta ?? 100)})</span> : (
              <select value={x.soporte} onChange={(e) => onGuardar({ soporte: e.target.value })}>
                <option value="socio">Instalación + soporte</option>
                <option value="lymon">Solo venta ({fEur(s?.alta ?? 100)})</option>
              </select>
            )}
            {x.soporte === 'socio' && (
              <span className="campo" title={`% de la cuota para este cliente. Vacío = el del trato con ${s?.nombre || 'el socio'}`}>
                <Editable valor={x.pct ?? ''} ancho={52} tipo="number" placeholder={s?.modelo === 'escala' ? 'esc.' : String(s?.pct ?? '')}
                  onGuardar={(v) => onGuardar({ pct: v === '' ? null : Number(v) })} />
                <span className="muted">%</span>
                {x.pct !== null && x.pct !== undefined && <span className="badge" title="Distinto del trato general">especial</span>}
              </span>
            )}
          </span>
        ) : <span className="muted">—</span>}
      </td>
      <td><Editable valor={x.cuenta || ''} ancho={120} placeholder="—" titulo="Marca con varias sociedades: pon el mismo nombre en todas" onGuardar={(cuenta) => onGuardar({ cuenta })} /></td>
    </tr>
  );
}

function TipMes({ active, payload, label, c, vista }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="tip">
      <div className="tip-t">{nombreMes(label)}</div>
      {vista !== 'bajas' && <div className="tip-r" style={{ fontWeight: 650 }}><span>Nuevos</span><span>{d.altas}</span></div>}
      {vista !== 'altas' && <div className="tip-r" style={{ fontWeight: 650, color: c.critical }}><span>Bajas</span><span>{d.bajas}</span></div>}
      {vista === 'ambas' && <div className="tip-r"><span>Neto</span><span>{d.neto >= 0 ? '+' : ''}{d.neto}</span></div>}
      <div className="tip-r"><span>Pagando a fin de mes</span><span>{d.pagando}</span></div>
      {vista !== 'bajas' && d.nombresAltas.length > 0 && <div className="muted" style={{ marginTop: 4, maxWidth: 280 }}>{d.nombresAltas.join(', ')}</div>}
      {vista !== 'altas' && d.nombresBajas.length > 0 && <div style={{ marginTop: 4, maxWidth: 280, color: c.critical }}>{d.nombresBajas.join(', ')}</div>}
    </div>
  );
}

// Junta en una fila las sociedades de una misma cuenta (p. ej. las de SAO): locales y cuota suman, alta la primera
function agrupar(clientes) {
  const out = [], cuentas = new Map();
  for (const c of clientes) {
    if (!c.cuenta) { out.push(c); continue; }
    const k = c.cuenta.trim().toLowerCase();
    if (!cuentas.has(k)) { const g = { ...c, clave: `cuenta:${k}`, cliente: c.cuenta, sociedades: [] }; cuentas.set(k, g); out.push(g); }
    cuentas.get(k).sociedades.push(c);
  }
  for (const g of cuentas.values()) {
    const s = g.sociedades, act = s.filter((c) => c.activo);
    if (s.length === 1) { Object.assign(g, { ...s[0], sociedades: undefined }); continue; }
    Object.assign(g, {
      activo: act.length > 0,
      alta: s.map((c) => c.alta).filter(Boolean).sort()[0] || null,
      baja: act.length ? null : s.map((c) => c.baja).sort().pop(),
      locales: act.reduce((a, c) => a + c.locales, 0),
      cuota: Math.round(act.reduce((a, c) => a + c.cuota, 0) * 100) / 100,
    });
  }
  return out;
}
