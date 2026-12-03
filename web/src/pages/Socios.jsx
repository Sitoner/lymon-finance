import { Fragment, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { ResponsiveContainer, ComposedChart, Bar, Line, Cell, XAxis, YAxis, CartesianGrid, Tooltip, LabelList } from 'recharts';
import { Stat, Leyenda, useColores } from '../ui.jsx';
import { fEur, fEur2, fMes, fMesLargo, fNum, mesActual } from '../format.js';
import { Tratos, NuevoSocio } from './tratos.jsx';
import { usePeriodo, SelectorPeriodo } from '../periodo.jsx';

// Distribuidores de TPV y consultoras: quién trajo cada cliente, quién lleva su soporte y cuánto hay que pagarles cada trimestre.
const trimestreDe = (mes) => `${mes.slice(0, 4)}-T${Math.floor((Number(mes.slice(5, 7)) - 1) / 3) + 1}`;
const moverTrimestre = (t, n) => {
  let [a, k] = [Number(t.slice(0, 4)), Number(t.slice(6)) + n];
  while (k < 1) { k += 4; a -= 1; }
  while (k > 4) { k -= 4; a += 1; }
  return `${a}-T${k}`;
};
const nombreT = (t) => `${t.slice(5)} ${t.slice(0, 4)}`;

export default function Socios({ avisar, recargar, anio }) {
  const [t, setT] = useState(() => trimestreDe(mesActual()));
  const [d, setD] = useState(null);
  const [verAnteriores, setVerAnteriores] = useState(false);
  const [creando, setCreando] = useState(false);
  const [tipoCanal, setTipoCanal] = useState('todos'); // todos | distribuidor | consultora

  useEffect(() => {
    let vivo = true;
    api.get(`/api/socios?t=${t}`).then((r) => { if (vivo) setD(r); }).catch((e) => avisar(e.message, true));
    return () => { vivo = false; };
  }, [t]); // eslint-disable-line react-hooks/exhaustive-deps

  // Todas las escrituras devuelven el panel recalculado
  const guardar = async (metodo, ruta, cuerpo, ok) => {
    try {
      setD(await api[metodo](`/api${ruta}${ruta.includes('?') ? '&' : '?'}t=${t}`, cuerpo));
      if (ok) avisar(ok);
      recargar();
    } catch (e) { avisar(e.message, true); }
  };

  const todosMeses = useMemo(() => (d?.evolucion || []).map((f) => f.mes), [d]);
  const [periodo, setPeriodo, mesesPeriodo] = usePeriodo(todosMeses, anio);
  if (!d) return <div className="empty">Cargando…</div>;
  const { liquidacion: l, pendientes: p, socios } = d;
  const activos = socios.filter((s) => s.activo);
  const nuevos = p.sinAdjudicar.filter((c) => c.nuevo);
  const anteriores = p.sinAdjudicar.filter((c) => !c.nuevo);
  const soporte = l.totales.soporteReal + l.totales.soportePrevisto;

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Canales de venta</h1>
          <div className="sub">Distribuidores, consultoras y referidos, su trato y lo que hay que pagarles cada trimestre. Solo venta: 100 € por cliente (partida Ventas). Instalación + soporte: su % de lo que factura el cliente (partida Soporte). Importes sin IVA salvo donde se indica.</div>
        </div>
        <div className="row" style={{ gap: 10 }}>
          <button className="btn" onClick={() => setCreando(true)}>+ Nuevo socio</button>
          <div className="seg">
            <button onClick={() => setT(moverTrimestre(t, -1))} title="Trimestre anterior">‹</button>
            <button className="on">{nombreT(t)}</button>
            <button onClick={() => setT(moverTrimestre(t, 1))} title="Trimestre siguiente">›</button>
          </div>
        </div>
      </div>

      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <SelectorPeriodo periodo={periodo} onChange={(c) => setPeriodo({ ...periodo, ...c })} anio={anio} todos={todosMeses} meses={mesesPeriodo} />
        <div className="row" style={{ gap: 10 }}>
          <span className="muted" style={{ width: 90 }}>Tipo</span>
          <div className="seg">
            {[['todos', 'Todos'], ['distribuidor', 'Distribuidor TPV'], ['consultora', 'Consultora']].map(([k, v]) => (
              <button key={k} className={tipoCanal === k ? 'on' : ''} onClick={() => setTipoCanal(k)}>{v}</button>
            ))}
          </div>
        </div>
      </div>
      <Evolucion tipo={tipoCanal} filas={(d.evolucion || []).filter((f) => mesesPeriodo.includes(f.mes)).map((f) => ({ ...f, ...f[tipoCanal] }))} />

      {creando && (
        <NuevoSocio onCancelar={() => setCreando(false)}
          onCrear={async (v) => { await guardar('post', '/socios', { nombre: v.nombre, tipo: v.tipo }, `${v.nombre} añadido`); setCreando(false); }} />
      )}

      {nuevos.length > 0 && (
        <div className="card adjudicar">
          <h2 style={{ margin: 0 }}>{nuevos.length === 1 ? 'Hay 1 cliente nuevo sin adjudicar' : `Hay ${nuevos.length} clientes nuevos sin adjudicar`}</h2>
          <p className="muted" style={{ margin: '4px 0 12px' }}>Di quién lo trajo y quién lleva su soporte. Hasta que lo hagas cuenta como cliente directo de Lymon y no entra en lo que se paga a socios.</p>
          <TablaAdjudicar filas={nuevos} socios={activos} guardar={guardar} />
        </div>
      )}

      <div className="grid g-4">
        <Stat label={`A pagar ${nombreT(t)}`} value={fEur(l.totales.total)}>
          <span>{l.hayPrevision ? `incluye ${fEur(l.totales.soportePrevisto)} previstos` : 'todo con facturas reales'}</span>
        </Stat>
        <Stat label="Con IVA (21 %)" value={fEur(l.totales.total * 1.21)}><span>lo que sale del banco</span></Stat>
        <Stat label="Partida Ventas" value={fEur(l.totales.ventas)}><span>altas de clientes de socios</span></Stat>
        <Stat label="Partida Soporte" value={fEur(soporte)}><span>% sobre lo que facturan sus clientes</span></Stat>
      </div>
      {l.hayPrevision && (
        <div className="kpi-foot" style={{ marginTop: -8 }}>
          Lymonero factura a final de mes: hay facturas hasta {fMesLargo(l.ultimoMesFacturado).toLowerCase()} de {l.ultimoMesFacturado.slice(0, 4)}.
          Los meses siguientes se prevén con la última cuota de cada cliente y se corrigen solos al importar las facturas.
        </div>
      )}

      <div className="card">
        <div className="chart-title"><h2 style={{ margin: 0 }}>Liquidación {nombreT(t)}</h2><span className="muted">{l.meses.map(fMes).join(' · ')}</span></div>
        {l.filas.length ? <TablaLiquidacion l={l} /> : <div className="empty">Ningún socio tiene clientes con facturación en este trimestre.</div>}
      </div>

      {anteriores.length > 0 && (
        <div className="card">
          <div className="chart-title">
            <h2 style={{ margin: 0 }}>Clientes anteriores sin revisar ({anteriores.length})</h2>
            <button className="btn sm" onClick={() => setVerAnteriores(!verAnteriores)}>{verAnteriores ? 'Ocultar' : 'Revisar'}</button>
          </div>
          <p className="muted" style={{ margin: '4px 0 0' }}>Facturan y cuentan como directos de Lymon. Si alguno lo trajo un distribuidor, adjudícalo aquí.</p>
          {verAnteriores && <div style={{ marginTop: 12 }}><TablaAdjudicar filas={anteriores} socios={activos} guardar={guardar} /></div>}
        </div>
      )}

      <Tratos socios={socios} contar={(id) => d.asignaciones.filter((a) => a.socio_id === id).length}
        onGuardar={(so, cambios) => guardar('patch', `/socios/${so.id}`, cambios)} />
      <Asignados asig={d.asignaciones} socios={activos} guardar={guardar} />
    </div>
  );
}

// Una fila por cliente: quién lo trajo, quién lleva el soporte, % especial y cuenta (marca con varias sociedades)
function TablaAdjudicar({ filas, socios, guardar }) {
  return (
    <div className="tbl-wrap">
      <table>
        <thead><tr><th>Cliente</th><th className="n">Cuota/mes</th><th>¿Quién lo trajo?</th><th>Modalidad</th><th>% especial</th><th>Cuenta</th><th /></tr></thead>
        <tbody>{filas.map((c) => <FilaAdjudicar key={c.clave} c={c} socios={socios} guardar={guardar} />)}</tbody>
      </table>
    </div>
  );
}

function FilaAdjudicar({ c, socios, guardar, inicial }) {
  const [socio, setSocio] = useState(inicial?.socio_id ? String(inicial.socio_id) : '');
  const [sop, setSop] = useState(inicial?.soporte || 'lymon');
  const [pct, setPct] = useState(inicial?.pct ?? '');
  const [cuenta, setCuenta] = useState(inicial?.cuenta || '');
  const s = socios.find((x) => String(x.id) === socio);
  const enviar = () => guardar('put', `/asignaciones/${encodeURIComponent(c.clave)}`,
    { cliente: c.cliente, socio_id: socio || null, soporte: socio ? sop : 'lymon', pct: socio && sop === 'socio' ? pct : null, cuenta, cobra_alta: !!socio && sop !== 'socio' },
    `${c.cliente}: ${socio ? `de ${s?.nombre}` : 'directo de Lymon'}`);
  return (
    <tr>
      <td>{c.cliente}{c.primerMes && <div className="muted" style={{ fontSize: 12 }}>desde {fMes(c.primerMes).toLowerCase()} {c.primerMes.slice(0, 4)}</div>}</td>
      <td className="n">{c.cuota !== undefined ? fEur2(c.cuota) : '—'}</td>
      <td>
        <select value={socio} style={{ maxWidth: 160 }} onChange={(e) => { const nuevo = socios.find((x) => String(x.id) === e.target.value); setSocio(e.target.value); setSop(nuevo && nuevo.modalidad !== 'venta' ? 'socio' : 'lymon'); }}>
          <option value="">Lymon (directo)</option>
          {socios.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
        </select>
      </td>
      <td>
        {socio ? (
          <select value={sop} style={{ maxWidth: 170 }} onChange={(e) => setSop(e.target.value)}>
            <option value="lymon">Solo venta</option><option value="socio">Instalación + soporte</option>
          </select>
        ) : <span className="muted">—</span>}
      </td>
      <td>
        <span className="campo">
          <input type="number" min={0} max={100} step={0.5} style={{ width: 60 }} value={pct} disabled={!socio || sop !== 'socio'}
            placeholder={s ? (s.modelo === 'escala' ? 'escala' : String(s.pct)) : ''} onChange={(e) => setPct(e.target.value)} />
          <span className="muted">%</span>
        </span>
      </td>
      <td><input type="text" style={{ width: 100 }} value={cuenta} placeholder="opcional" title="Si es una marca con varias sociedades (p. ej. SAO), pon el mismo nombre en todas: cuenta como un alta y suma sus locales" onChange={(e) => setCuenta(e.target.value)} /></td>
      <td><button className="btn pri sm" onClick={enviar}>Guardar</button></td>
    </tr>
  );
}

function TablaLiquidacion({ l }) {
  const [abierto, setAbierto] = useState(null);
  return (
    <div className="tbl-wrap" style={{ marginTop: 12 }}>
      <table>
        <thead>
          <tr><th>Socio</th><th className="n">Clientes</th><th className="n" title="Lo que facturan al mes sus clientes (último mes)">Facturan/mes</th><th className="n">Ventas</th><th className="n">Soporte</th><th className="n">Total</th><th className="n">Con IVA</th></tr>
        </thead>
        <tbody>
          {l.filas.map((f) => (
            <Fragment key={f.socio.id}>
              <tr className="clic" onClick={() => setAbierto(abierto === f.socio.id ? null : f.socio.id)} style={{ cursor: 'pointer' }}>
                <td><b>{abierto === f.socio.id ? '▾' : '▸'} {f.socio.nombre}</b> <span className="badge">{f.socio.tipo}</span></td>
                <td className="n">{f.clientes.length}</td>
                <td className="n">{fEur(f.cuotaClientes)}</td>
                <td className="n">{fEur(f.ventas)}</td>
                <td className="n">{fEur2(f.soporteReal + f.soportePrevisto)}{f.soportePrevisto > 0 && <span className="muted" title="Parte prevista"> *</span>}</td>
                <td className="n"><b>{fEur2(f.total)}</b></td>
                <td className="n">{fEur2(f.total * 1.21)}</td>
              </tr>
              {abierto === f.socio.id && (
                <tr>
                  <td colSpan={7} style={{ background: 'var(--surface-2)' }}>
                    {f.altas.length > 0 && <div style={{ marginBottom: 8 }}>Altas del trimestre: {f.altas.map((a) => `${a.cliente} (${fMes(a.mes)})`).join(', ')} → {fEur(f.ventas)}</div>}
                    <table>
                      <thead><tr><th>Cliente</th><th>Modalidad</th>{l.meses.map((m) => <th key={m} className="n">{fMes(m)}</th>)}<th className="n">Total</th></tr></thead>
                      <tbody>
                        {f.clientes.map((c) => (
                          <tr key={c.clave}>
                            <td>{c.cliente}{c.cuenta && <span className="muted"> · {c.cuenta}</span>}</td>
                            <td>{c.soporte === 'socio' ? 'Instalación + soporte' : 'Solo venta'}</td>
                            {c.meses.map((m) => (
                              <td key={m.mes} className="n" title={`Cuota ${fEur2(m.cuota)}${m.previsto ? ' (prevista)' : ''}`}>
                                {m.importe ? <>{fEur2(m.importe)} <span className="muted">({fNum(m.pct)} %{m.previsto ? ', prev.' : ''})</span></>
                                  : <span className="muted">—</span>}
                              </td>
                            ))}
                            <td className="n">{fEur2(c.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
          <tr>
            <td><b>Total</b></td><td /><td />
            <td className="n"><b>{fEur(l.totales.ventas)}</b></td>
            <td className="n"><b>{fEur2(l.totales.soporteReal + l.totales.soportePrevisto)}</b></td>
            <td className="n"><b>{fEur2(l.totales.total)}</b></td>
            <td className="n"><b>{fEur2(l.totales.total * 1.21)}</b></td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

// Clientes ya adjudicados: se pueden cambiar (cambio de soporte, de socio…) o devolver a «sin adjudicar»
function Asignados({ asig, socios, guardar }) {
  const [ver, setVer] = useState(false);
  if (!asig.length) return null;
  return (
    <div className="card">
      <div className="chart-title">
        <h2 style={{ margin: 0 }}>Clientes adjudicados ({asig.length})</h2>
        <button className="btn sm" onClick={() => setVer(!ver)}>{ver ? 'Ocultar' : 'Ver y cambiar'}</button>
      </div>
      {ver && (
        <div className="tbl-wrap" style={{ marginTop: 12 }}>
          <table>
            <thead><tr><th>Cliente</th><th /><th>¿Quién lo trajo?</th><th>Modalidad</th><th>% especial</th><th>Cuenta</th><th /></tr></thead>
            <tbody>
              {asig.map((a) => (
                <Fragment key={a.clave}>
                  <FilaAdjudicar c={{ clave: a.clave, cliente: a.cliente, primerMes: a.inicio }} inicial={a} socios={socios} guardar={guardar} />
                  <tr><td colSpan={7} style={{ paddingTop: 0, textAlign: 'right' }}>
                    <button className="btn sm" onClick={() => guardar('del', `/asignaciones/${encodeURIComponent(a.clave)}`, undefined, `${a.cliente} vuelve a sin adjudicar`)}>Quitar adjudicación</button>
                  </td></tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// Visión general del canal: cuántos socios generan, qué peso tiene ya el canal y cuánto cuesta
function Evolucion({ filas, tipo }) {
  const quienes = { todos: 'Distribuidores y consultoras', distribuidor: 'Distribuidores TPV', consultora: 'Consultoras' }[tipo];
  const c = useColores();
  const [mesVer, setMesVer] = useState(null); // mes pinchado en la gráfica
  if (!filas.length) return <div className="card empty">No hay meses con datos en este periodo.</div>;
  const ult = filas[filas.length - 1], pri = filas[0];
  const nuevos = filas.reduce((a, f) => a + f.nuevos, 0);
  const porSocio = ult.activos ? ult.clientesSocios / ult.activos : 0;
  const costePct = ult.mrrSocios ? (ult.coste / ult.mrrSocios) * 100 : 0;
  const cambio = (a, b, suf = '') => { const d = Math.round((a - b) * 10) / 10; return `${d >= 0 ? '+' : ''}${fNum(d)}${suf} desde ${fMes(pri.mes).toLowerCase()}`; };
  return (
    <div className="card">
      <div className="chart-title">
        <h2 style={{ margin: 0 }}>Visión general del canal indirecto</h2>
        <Leyenda items={[{ label: `${quienes} con clientes pagando`, color: c['series-2'] }, { label: '% de vuestra facturación mensual que viene de sus clientes', color: c['series-1'] }]} />
      </div>
      <div className="grid g-4" style={{ margin: '8px 0 6px' }}>
        <Stat label={`${quienes} que generan`} value={fNum(ult.activos)}>
          <span>{tipo === 'todos' ? `${ult.distribuidores} distribuidores · ${ult.consultoras} consultoras · ` : ''}{nuevos} nuevos en el periodo</span>
        </Stat>
        <Stat label="Facturación que viene del canal" value={`${fNum(ult.pctMrr)} %`} tono={ult.pctMrr >= pri.pctMrr ? 'pos' : 'neg'}>
          <span>{fEur(ult.mrrSocios)} de {fEur(ult.mrrTotal)} al mes en cuotas, sin IVA · {cambio(ult.pctMrr, pri.pctMrr, ' pts')}</span>
        </Stat>
        <Stat label="Clientes por distribuidor o consultora" value={fNum(Math.round(porSocio * 10) / 10)}>
          <span>{fNum(ult.clientesSocios)} de {fNum(ult.clientesTotal)} clientes vienen del canal ({fNum(ult.pctClientes)} %)</span>
        </Stat>
        <Stat label="Coste del canal" value={`${fEur(ult.coste)}/mes`}>
          <span>{fNum(Math.round(costePct * 10) / 10)} % de lo que facturan sus clientes · sin IVA, solo instalación + soporte</span>
        </Stat>
      </div>
      <ResponsiveContainer width="100%" height={270}>
        <ComposedChart data={filas} margin={{ top: 24, right: 0, left: -18, bottom: 0 }} barCategoryGap="30%"
          onClick={(e) => e?.activeLabel && setMesVer(mesVer === e.activeLabel ? null : e.activeLabel)} style={{ cursor: 'pointer' }}>
          <CartesianGrid vertical={false} stroke={c.grid} />
          <XAxis dataKey="mes" tickFormatter={(m) => `${fMes(m)}${m.endsWith('-01') ? ` ${m.slice(2, 4)}` : ''}`} tick={{ fill: c['text-2'], fontSize: 12 }} axisLine={{ stroke: c.border }} tickLine={false} />
          <YAxis yAxisId="n" allowDecimals={false} tick={{ fill: c['text-3'], fontSize: 12 }} axisLine={false} tickLine={false} />
          <YAxis yAxisId="p" orientation="right" domain={[0, 100]} tickFormatter={(v) => `${v} %`} tick={{ fill: c['text-3'], fontSize: 12 }} axisLine={false} tickLine={false} width={44} />
          <Tooltip cursor={{ fill: c.grid, opacity: 0.5 }} content={<TipCanal quienes={quienes} tipo={tipo} />} />
          <Bar yAxisId="n" dataKey="activos" fill={c['series-2']} radius={[5, 5, 0, 0]} isAnimationActive={false}>
            {filas.map((f) => <Cell key={f.mes} fillOpacity={!mesVer || mesVer === f.mes ? 1 : 0.35} />)}
            <LabelList dataKey="activos" position="top" style={{ fill: c['text-2'], fontSize: 14, fontWeight: 700 }} />
          </Bar>
          <Line yAxisId="p" dataKey="pctMrr" stroke={c['series-1']} strokeWidth={2.5} dot={{ r: 3, strokeWidth: 0, fill: c['series-1'] }} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
      {(() => {
        const f = mesVer && filas.find((x) => x.mes === mesVer);
        if (!f) return null;
        return (
          <div style={{ marginTop: 10, padding: '10px 12px', background: 'var(--surface-2)', borderRadius: 10 }}>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <b>{quienes} que generan en {fMesLargo(f.mes).toLowerCase()} {f.mes.slice(0, 4)}</b>
              <button className="btn sm ghost" onClick={() => setMesVer(null)}>✕ cerrar</button>
            </div>
            {f.detalle.length ? (
              <table>
                <thead><tr><th>Nombre</th><th>Tipo</th><th className="n">Clientes pagando</th><th className="n">Facturan al mes</th><th className="n">Os cuesta al mes</th></tr></thead>
                <tbody>
                  {f.detalle.map((x) => (
                    <tr key={x.id}>
                      <td><b style={{ fontWeight: 550 }}>{x.nombre}</b>{x.nuevo && <span className="badge" style={{ marginLeft: 6 }}>se estrena</span>}</td>
                      <td>{x.tipo === 'consultora' ? 'Consultora' : 'Distribuidor TPV'}</td>
                      <td className="n">{fNum(x.clientes)}</td>
                      <td className="n">{fEur(x.mrr)}</td>
                      <td className="n">{fEur(x.coste)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <div className="muted">Ninguno ese mes.</div>}
          </div>
        );
      })()}
      <div className="kpi-foot">Pulsa en una barra para ver quiénes son. Barras: cuántos distribuidores y consultoras tienen al menos un cliente pagando ese mes. Línea (eje de la derecha): de todo lo que facturáis ese mes en cuotas, sin IVA, qué % viene de clientes que trajeron ellos. Si sube, el canal indirecto pesa cada vez más. Los referidos no cuentan.</div>
    </div>
  );
}

function TipCanal({ active, payload, label, quienes, tipo }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="tip">
      <div className="tip-t">{fMesLargo(label)} {label.slice(0, 4)}</div>
      <div className="tip-r" style={{ fontWeight: 650 }}><span>{quienes} que generan</span><span>{d.activos}</span></div>
      {tipo === 'todos' && <div className="tip-r"><span>distribuidores / consultoras</span><span>{d.distribuidores} / {d.consultoras}</span></div>}
      <div className="tip-r"><span>Clientes del canal</span><span>{d.clientesSocios} de {d.clientesTotal} ({fNum(d.pctClientes)} %)</span></div>
      <div className="tip-r"><span>Facturación del canal</span><span>{fEur(d.mrrSocios)} ({fNum(d.pctMrr)} %)</span></div>
      <div className="tip-r"><span>Coste del canal</span><span>{fEur(d.coste)}</span></div>
      {d.clientesReferidos > 0 && <div className="tip-r"><span>Clientes de referidos (aparte)</span><span>{d.clientesReferidos}</span></div>}
      {d.nuevos > 0 && <div className="muted" style={{ marginTop: 4, maxWidth: 260 }}>Se estrenan: {d.nombresNuevos.join(', ')}</div>}
    </div>
  );
}
