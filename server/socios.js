// Socios (distribuidores de TPV y consultoras): a quién pertenece cada cliente y cuánto hay que pagarles.
//
// Contrato general de distribuidor: 100 € (sin IVA) por cada cliente cerrado que trae → partida Ventas,
// y, si además lleva el soporte de primer nivel, un % de los ingresos netos de ese cliente → partida Soporte.
// Se liquida por trimestres. Cada socio tiene su trato: venta (€ por alta) o instalación + soporte (% de la cuota). Sin carencia.
//
// El dinero sale de las facturas reales (Beel), no del importe del trato en Pipedrive: si un cliente cambia de plan
// o se da de baja, la liquidación cambia sola. Para los meses del trimestre que aún no tienen facturas, se prevé
// con la cuota del último mes facturado de cada cliente.
import { q, one, run } from './db.js';
import { claveCliente, nombreLocal, mesDe, sumarMeses, rangoMeses } from './metrics.js';

const r2 = (n) => Math.round(n * 100) / 100;
// Dos modalidades: solo venta → 100 € por alta; instalación + soporte → solo su % (nunca los 100 €)
const cobraAlta = (a) => !!a.cobra_alta && a.soporte !== 'socio';
export const PARTIDAS = {
  ventas: { nombre: 'Ventas', categoria: 'Marketing › Comisión distribuidor/consultoría' },
  soporte: { nombre: 'Soporte', categoria: 'Producción › Soporte' },
};
// % de soporte por defecto: el distribuidor de TPV instala, cobra la instalación y lleva todo el soporte (30 %);
// la consultora no instala hardware pero también lleva todo el soporte de sus clientes (20 %)
// Referido: solo recomienda al cliente → venta (€ por alta); no instala ni da soporte y no cuenta como canal
export const PCT_POR_TIPO = { distribuidor: 30, consultora: 20, referido: 0 };
export const TIPOS_SOCIO = ['distribuidor', 'consultora', 'referido'];

// Socios de partida (Pipedrive, 2026-10-29). Solo se cargan si la tabla está vacía.
const SOCIOS_INICIALES = [
  ...['Jumper Ingenieros', 'Regismatic', 'Euro-Reg', 'Sistemas Albacete', 'Morales Gispert', 'Comput-PRO', 'RamtSoft', 'Shoftore',
    'Frinsec', 'Chirino Registradoras', 'ITS Informática', 'Viladomat', 'TECO', 'Regna Murcia', 'Conil Informática', 'Gestión Táctil',
    'NosoloPC', 'Regysistem'].map((nombre) => ({ nombre, tipo: 'distribuidor', modelo: 'fijo', pct: 30, carencia: 0 })),
  { nombre: 'Digifud', tipo: 'consultora', modelo: 'fijo', pct: 20, carencia: 0,
    notas: 'Instalación + soporte: 20 % de los ingresos netos de sus clientes.' },
];

export async function sembrarSocios() {
  const n = await one('SELECT COUNT(*)::int n FROM socios');
  if (n.n > 0) return;
  for (const s of SOCIOS_INICIALES) {
    await run('INSERT INTO socios (nombre, tipo, modelo, pct, escala, carencia, notas) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
      [s.nombre, s.tipo, s.modelo, s.pct, JSON.stringify(s.escala || []), s.carencia, s.notas || null]);
  }
  // SAO Medialunas: varias sociedades, una sola cuenta, traída por Digifud que lleva el soporte
  const dig = await one("SELECT id FROM socios WHERE nombre = 'Digifud'");
  const sao = await q("SELECT DISTINCT cliente FROM facturas WHERE cliente ILIKE 'SAO MEDIALUNAS%'");
  for (const f of sao) {
    await run(`INSERT INTO asignaciones (clave, cliente, socio_id, soporte, cuenta) VALUES (?, ?, ?, 'socio', 'SAO Medialunas')
      ON CONFLICT (clave) DO NOTHING`, [claveCliente(f.cliente), f.cliente, dig.id]);
  }
}

const leerSocio = (s) => ({ ...s, escala: JSON.parse(s.escala || '[]') });
export async function listarSocios() {
  await sembrarSocios();
  return (await q('SELECT * FROM socios ORDER BY activo DESC, tipo, nombre')).map(leerSocio);
}

// % que corresponde a un socio para una cuenta con n locales activos ese mes
export function pctSocio(socio, locales) {
  if (socio.modelo !== 'escala' || !socio.escala?.length) return socio.pct;
  const tramos = [...socio.escala].sort((a, b) => a.desde - b.desde);
  let pct = tramos[0].pct;
  for (const t of tramos) if (locales >= t.desde) pct = t.pct;
  return pct;
}

// Cuota mensual (sin IVA) de cada cliente, mes a mes, a partir de las facturas recurrentes
async function cuotasPorCliente() {
  const fac = await q("SELECT fecha, cliente, concepto, base, meses FROM facturas WHERE clase = 'recurrente' ORDER BY fecha, id");
  if (!fac.length) return { meses: [], clientes: new Map(), ultimoMes: null };
  const meses = rangoMeses(mesDe(fac[0].fecha), mesDe(fac[fac.length - 1].fecha));
  const idx = Object.fromEntries(meses.map((m, i) => [m, i]));
  const clientes = new Map(); // clave -> { nombre, cuotas[], locales: [Set] }
  for (const f of fac) {
    const c = claveCliente(f.cliente);
    if (!clientes.has(c)) clientes.set(c, { clave: c, nombre: f.cliente, cuotas: meses.map(() => 0), locales: meses.map(() => new Set()) });
    const x = clientes.get(c);
    const n = Math.max(1, f.meses || 1);
    const l = nombreLocal(f.concepto) || c;
    for (let k = 0; k < n; k++) {
      const i = idx[mesDe(f.fecha)] + k;
      if (i >= meses.length) break;
      x.cuotas[i] += f.base / n;
      x.locales[i].add(l);
    }
  }
  for (const x of clientes.values()) {
    const i = x.cuotas.findIndex((v) => v > 0.005);
    x.primerMes = i >= 0 ? meses[i] : null;
  }
  return { meses, clientes, ultimoMes: meses[meses.length - 1] };
}

export const trimestreDe = (mes) => `${mes.slice(0, 4)}-T${Math.floor((Number(mes.slice(5, 7)) - 1) / 3) + 1}`;
export const mesesTrimestre = (t) => {
  const [a, n] = [t.slice(0, 4), Number(t.slice(6))];
  return [1, 2, 3].map((k) => `${a}-${String((n - 1) * 3 + k).padStart(2, '0')}`);
};

// Liquidación de un trimestre (p. ej. '2026-T4'): real con lo facturado y previsión para los meses sin facturas
export async function liquidacion(trimestre) {
  const socios = await listarSocios();
  const porId = new Map(socios.map((s) => [s.id, s]));
  const asign = await q('SELECT * FROM asignaciones');
  const { meses, clientes, ultimoMes } = await cuotasPorCliente();
  const idx = Object.fromEntries(meses.map((m, i) => [m, i]));
  const mesesT = mesesTrimestre(trimestre);
  const ultimo = ultimoMes || '0000-00';

  // Cuota de un cliente en un mes: real si hay facturas, si no la del último mes facturado (previsión)
  const cuota = (cli, m) => {
    if (!cli) return { v: 0, previsto: false };
    if (m <= ultimo) return { v: idx[m] !== undefined ? cli.cuotas[idx[m]] : 0, previsto: false };
    return { v: cli.cuotas[meses.length - 1] || 0, previsto: true };
  };
  const localesMes = (cli, m) => {
    if (!cli) return 0;
    const i = m <= ultimo ? idx[m] : meses.length - 1;
    return i === undefined || !(cli.cuotas[i] > 0.005) ? 0 : Math.max(1, cli.locales[i].size);
  };

  // Cuentas: clientes agrupados (para la escala por locales)
  const cuentas = new Map();
  for (const a of asign) {
    const k = `${a.socio_id}|${a.cuenta || a.clave}`;
    if (!cuentas.has(k)) cuentas.set(k, []);
    cuentas.get(k).push(a);
  }

  const res = new Map(socios.map((s) => [s.id, { socio: s, ventas: 0, soporteReal: 0, soportePrevisto: 0, altas: [], clientes: [], cuotaClientes: 0 }]));
  for (const grupo of cuentas.values()) {
    const socio = porId.get(grupo[0].socio_id);
    if (!socio) continue;
    const r = res.get(socio.id);
    const primeros = grupo.map((a) => a.inicio || clientes.get(a.clave)?.primerMes).filter(Boolean).sort();
    const inicioCuenta = primeros[0] || null;
    // 100 € por alta si el mes de alta cae en el trimestre. Una cuenta con varias sociedades (SAO) cuenta como una sola alta.
    if (grupo[0].cuenta && socio.alta && grupo.some(cobraAlta) && inicioCuenta && mesesT.includes(inicioCuenta)) {
      r.ventas += socio.alta;
      r.altas.push({ cliente: grupo[0].cuenta, mes: inicioCuenta });
    }
    for (const a of grupo) {
      const cli = clientes.get(a.clave);
      const alta = a.inicio || cli?.primerMes || null;
      if (!a.cuenta && socio.alta && cobraAlta(a) && alta && mesesT.includes(alta)) {
        r.ventas += socio.alta;
        r.altas.push({ cliente: a.cliente, mes: alta });
      }
      const fila = { clave: a.clave, cliente: a.cliente, cuenta: a.cuenta, soporte: a.soporte, meses: [], total: 0 };
      for (const m of mesesT) {
        const c = cuota(cli, m);
        let pct = 0, importe = 0, nota = null;
        if (a.soporte === 'socio' && c.v > 0.005) {
          const locales = grupo.reduce((n, b) => n + localesMes(clientes.get(b.clave), m), 0);
          pct = a.pct ?? pctSocio(socio, locales);
          importe = (c.v * pct) / 100;
        }
        fila.meses.push({ mes: m, cuota: r2(c.v), pct, importe: r2(importe), previsto: c.previsto, nota });
        fila.total += importe;
        if (c.previsto) r.soportePrevisto += importe; else r.soporteReal += importe;
      }
      fila.total = r2(fila.total);
      r.cuotaClientes += cuota(cli, ultimo).v;
      r.clientes.push(fila);
    }
  }

  const filas = [...res.values()].filter((r) => r.clientes.length || r.ventas).map((r) => ({
    socio: { id: r.socio.id, nombre: r.socio.nombre, tipo: r.socio.tipo },
    ventas: r2(r.ventas), soporteReal: r2(r.soporteReal), soportePrevisto: r2(r.soportePrevisto),
    total: r2(r.ventas + r.soporteReal + r.soportePrevisto), cuotaClientes: r2(r.cuotaClientes),
    altas: r.altas, clientes: r.clientes.sort((a, b) => b.total - a.total),
  })).sort((a, b) => b.total - a.total);
  const suma = (k) => r2(filas.reduce((x, f) => x + f[k], 0));
  const hayPrevision = mesesT.some((m) => m > ultimo);
  return {
    trimestre, meses: mesesT, ultimoMesFacturado: ultimoMes, hayPrevision,
    totales: { ventas: suma('ventas'), soporteReal: suma('soporteReal'), soportePrevisto: suma('soportePrevisto'), total: suma('total') },
    partidas: PARTIDAS, filas,
  };
}

// Clientes que facturan (últimos 3 meses con datos) y aún no están adjudicados, y adjudicados que han dejado de facturar.
// «nuevo» = empezó a facturar en los dos últimos meses con datos: son los que salen en la burbuja.
// Los anteriores sin adjudicar cuentan como Lymon directo hasta que alguien diga otra cosa.
export async function pendientes() {
  await sembrarSocios();
  const { meses, clientes, ultimoMes } = await cuotasPorCliente();
  if (!ultimoMes) return { sinAdjudicar: [], nuevos: 0, bajas: [] };
  const corte = sumarMeses(ultimoMes, -1);
  const asign = new Map((await q('SELECT a.*, s.nombre socio FROM asignaciones a LEFT JOIN socios s ON s.id = a.socio_id')).map((a) => [a.clave, a]));
  const recientes = meses.slice(-3);
  const n = meses.length;
  const sinAdjudicar = [], bajas = [];
  for (const c of clientes.values()) {
    const activo = recientes.some((m) => c.cuotas[meses.indexOf(m)] > 0.005);
    const a = asign.get(c.clave);
    if (activo && !a) sinAdjudicar.push({ clave: c.clave, cliente: c.nombre, cuota: r2(c.cuotas[n - 1] || c.cuotas[n - 2] || 0), primerMes: c.primerMes, nuevo: (c.primerMes || '') >= corte });
    if (a && a.socio_id && !(c.cuotas[n - 1] > 0.005) && c.cuotas.slice(0, -1).some((v) => v > 0.005)) bajas.push({ clave: c.clave, cliente: c.nombre, socio: a.socio });
  }
  sinAdjudicar.sort((a, b) => (b.primerMes || '').localeCompare(a.primerMes || '') || b.cuota - a.cuota);
  return { sinAdjudicar, nuevos: sinAdjudicar.filter((c) => c.nuevo).length, bajas, ultimoMes };
}

export async function asignaciones() {
  return q('SELECT a.*, s.nombre socio FROM asignaciones a LEFT JOIN socios s ON s.id = a.socio_id ORDER BY a.cliente');
}

export async function guardarAsignacion(clave, d) {
  const socioId = d.socio_id ? Number(d.socio_id) : null;
  const esReferido = socioId ? (await one('SELECT tipo FROM socios WHERE id = ?', [socioId]))?.tipo === 'referido' : false;
  const soporte = d.soporte === 'socio' && !esReferido ? 'socio' : 'lymon';
  if (soporte === 'socio' && !socioId) throw new Error('Si el soporte lo lleva un socio, elige cuál');
  const pct = d.pct === '' || d.pct === null || d.pct === undefined ? null : Number(d.pct);
  if (pct !== null && (!Number.isFinite(pct) || pct < 0 || pct > 100)) throw new Error('% no válido');
  const inicio = d.inicio && /^\d{4}-\d{2}$/.test(d.inicio) ? d.inicio : null;
  await run(`INSERT INTO asignaciones (clave, cliente, socio_id, soporte, pct, cuenta, inicio, cobra_alta) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (clave) DO UPDATE SET cliente = excluded.cliente, socio_id = excluded.socio_id, soporte = excluded.soporte, pct = excluded.pct,
      cuenta = excluded.cuenta, inicio = excluded.inicio, cobra_alta = excluded.cobra_alta`,
  [clave, String(d.cliente || clave).trim(), socioId, soporte, pct, d.cuenta ? String(d.cuenta).trim() : null, inicio, !!socioId && soporte !== 'socio']);
}

export async function guardarSocio(id, d) {
  const campos = {};
  if ('nombre' in d) { if (!String(d.nombre).trim()) throw new Error('Falta el nombre'); campos.nombre = String(d.nombre).trim(); }
  if ('tipo' in d) campos.tipo = TIPOS_SOCIO.includes(d.tipo) ? d.tipo : 'distribuidor';
  if ('modelo' in d) campos.modelo = d.modelo === 'escala' ? 'escala' : 'fijo';
  for (const k of ['pct', 'alta']) if (k in d) { const v = Number(d[k]); if (!Number.isFinite(v) || v < 0) throw new Error(`${k} no válido`); campos[k] = v; }
  if ('carencia' in d) campos.carencia = Math.max(0, Math.round(Number(d.carencia) || 0));
  if ('escala' in d) campos.escala = JSON.stringify((d.escala || []).map((t) => ({ desde: Number(t.desde), pct: Number(t.pct) })).filter((t) => t.desde > 0 && t.pct >= 0));
  if ('activo' in d) campos.activo = !!d.activo;
  if ('modalidad' in d) campos.modalidad = d.modalidad === 'venta' ? 'venta' : 'soporte';
  if (campos.tipo === 'referido') campos.modalidad = 'venta'; // los referidos ni instalan ni dan soporte
  if ('notas' in d) campos.notas = d.notas || null;
  if (id) {
    const ks = Object.keys(campos);
    if (ks.length) await run(`UPDATE socios SET ${ks.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...ks.map((k) => campos[k]), id]);
    return id;
  }
  if (!campos.nombre) throw new Error('Falta el nombre');
  const r = await one(`INSERT INTO socios (nombre, tipo, modelo, pct, escala, carencia, alta, notas, modalidad) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?) RETURNING id`,
    [campos.nombre, campos.tipo || 'distribuidor', campos.modelo || 'fijo', campos.pct ?? PCT_POR_TIPO[campos.tipo || 'distribuidor'], campos.escala || '[]', campos.alta ?? 100, campos.notas || null, campos.modalidad || (campos.tipo === 'referido' ? 'venta' : 'soporte')]);
  return r.id;
}

// Clientes: uno por cliente de las facturas recurrentes, con su alta, si sigue activo y por qué canal llegó
// (directo de Lymon, distribuidor de TPV o consultora). Altas y bajas de cada mes, separadas por canal.
export async function clientes() {
  const socios = await listarSocios();
  const porId = new Map(socios.map((s) => [s.id, s]));
  const asign = new Map((await q('SELECT * FROM asignaciones')).map((a) => [a.clave, a]));
  const { meses, clientes: cli, ultimoMes } = await cuotasPorCliente();
  if (!ultimoMes) return { meses: [], ultimoMes: null, clientes: [], porMes: [], socios };
  const n = meses.length;
  const lista = [...cli.values()].map((c) => {
    const a = asign.get(c.clave);
    const socio = a?.socio_id ? porId.get(a.socio_id) : null;
    const ultimoConCuota = [...c.cuotas.keys()].reverse().find((i) => c.cuotas[i] > 0.005);
    // Lymon factura a mes vencido: un cliente sigue activo si ha facturado en alguno de los dos últimos meses
    const activo = ultimoConCuota !== undefined && ultimoConCuota >= n - 2;
    const i = activo ? (c.cuotas[n - 1] > 0.005 ? n - 1 : n - 2) : ultimoConCuota;
    return {
      clave: c.clave, cliente: c.nombre,
      alta: a?.inicio || c.primerMes,
      baja: activo || ultimoConCuota === undefined ? null : sumarMeses(meses[ultimoConCuota], 1),
      activo,
      cuota: r2(i !== undefined ? c.cuotas[i] : 0),
      locales: i !== undefined ? Math.max(1, c.locales[i].size) : 0,
      canal: socio ? socio.tipo : 'directo',
      socio_id: socio?.id || null, socio: socio?.nombre || null,
      soporte: a?.soporte || 'lymon', pct: a?.pct ?? null, cuenta: a?.cuenta || null, inicio: a?.inicio || null,
      adjudicado: !!a,
    };
  }).sort((x, y) => (y.alta || '').localeCompare(x.alta || '') || x.cliente.localeCompare(y.cliente));

  const CANALES = ['directo', 'distribuidor', 'consultora', 'referido'];
  const porMes = meses.map((m) => {
    const altas = lista.filter((c) => c.alta === m), bajas = lista.filter((c) => c.baja === m);
    const activos = lista.filter((c) => c.alta && c.alta <= m && (!c.baja || c.baja > m));
    return {
      mes: m,
      ...Object.fromEntries(CANALES.map((k) => [k, altas.filter((c) => c.canal === k).length])),
      altas: altas.length, bajas: bajas.length, activos: activos.length,
      clientesAlta: altas.map((c) => c.cliente), clientesBaja: bajas.map((c) => c.cliente),
    };
  });
  return { meses, ultimoMes, clientes: lista, porMes, socios };
}

// Visión general del canal (distribuidores y consultoras; los referidos van aparte), mes a mes: cuántos socios generan (tienen algún cliente pagando), cuántos se estrenan,
// qué parte de los clientes y de la facturación recurrente llega por socios, y cuánto cuesta el canal (su % de soporte).
export async function evolucionSocios() {
  const socios = await listarSocios();
  const porId = new Map(socios.map((s) => [s.id, s]));
  const asign = new Map((await q('SELECT clave, socio_id, soporte, pct FROM asignaciones WHERE socio_id IS NOT NULL')).map((a) => [a.clave, a]));
  const { meses, clientes } = await cuotasPorCliente();
  // Cifras del canal para un grupo de tipos: «todos» (distribuidores y consultoras), solo distribuidores o solo consultoras
  const GRUPOS = { todos: ['distribuidor', 'consultora'], distribuidor: ['distribuidor'], consultora: ['consultora'] };
  const vistos = Object.fromEntries(Object.keys(GRUPOS).map((g) => [g, new Set()]));
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  return meses.map((m, i) => {
    let clientesTotal = 0, mrrTotal = 0, clientesReferidos = 0;
    const acc = Object.fromEntries(Object.keys(GRUPOS).map((g) => [g, { socios: new Set(), clientes: 0, mrr: 0, coste: 0 }]));
    const porSocio = new Map(); // socio → { clientes, mrr, coste } de ese mes (para ver quién genera al pinchar en el mes)
    for (const c of clientes.values()) {
      const cuota = c.cuotas[i] || 0;
      if (cuota <= 0.005) continue;
      clientesTotal++; mrrTotal += cuota;
      const a = asign.get(c.clave), s = a && porId.get(a.socio_id);
      if (!s) continue;
      if (s.tipo === 'referido') { clientesReferidos++; continue; } // los referidos no son canal
      const coste = a.soporte === 'socio' ? (cuota * (a.pct ?? pctSocio(s, 1))) / 100 : 0;
      const ps = porSocio.get(s.id) || { clientes: 0, mrr: 0, coste: 0 };
      porSocio.set(s.id, { clientes: ps.clientes + 1, mrr: ps.mrr + cuota, coste: ps.coste + coste });
      for (const [g, tipos] of Object.entries(GRUPOS)) {
        if (!tipos.includes(s.tipo)) continue;
        acc[g].socios.add(s.id); acc[g].clientes++; acc[g].mrr += cuota; acc[g].coste += coste;
      }
    }
    const fila = { mes: m, clientesTotal, mrrTotal: r2(mrrTotal), clientesReferidos };
    for (const g of Object.keys(GRUPOS)) {
      const x = acc[g];
      const nuevos = [...x.socios].filter((id) => !vistos[g].has(id));
      nuevos.forEach((id) => vistos[g].add(id));
      fila[g] = {
        activos: x.socios.size, nuevos: nuevos.length, nombresNuevos: nuevos.map((id) => porId.get(id)?.nombre || '?'),
        clientesSocios: x.clientes, mrrSocios: r2(x.mrr), coste: r2(x.coste),
        detalle: [...x.socios].map((id) => {
          const s = porId.get(id), ps = porSocio.get(id);
          return { id, nombre: s?.nombre || '?', tipo: s?.tipo, clientes: ps.clientes, mrr: r2(ps.mrr), coste: r2(ps.coste), nuevo: nuevos.includes(id) };
        }).sort((p, q2) => q2.mrr - p.mrr),
        pctClientes: pct(x.clientes, clientesTotal), pctMrr: pct(x.mrr, mrrTotal),
      };
    }
    fila.distribuidores = fila.distribuidor.activos;
    fila.consultoras = fila.consultora.activos;
    return fila;
  });
}
