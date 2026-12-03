// Simulación de caja: el mismo cálculo en el servidor y en la pantalla (para que los controles respondan al momento).
// Todo con IVA, como el banco. Arranca el mes siguiente al último mes real cerrado, con su saldo.

export function sumarMeses(mes, n) {
  const [y, m] = mes.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

// ¿Se aplica un ajuste en un mes? puntual: solo ese mes; mensual: desde ese mes (y hasta «hasta», si lo tiene)
export function ajusteActivo(a, mes) {
  if (a.desactivado) return false;
  if (a.tipo === 'mensual') return mes >= a.desde && (!a.hasta || mes <= a.hasta);
  return mes === a.desde;
}

// Locales que empiezan a pagar cuota en el mes k: los vendidos d = semanas/4,345 meses antes.
// Con d = n + f, de las ventas de cada mes una parte (1 − f) arranca n meses después y el resto (f), n + 1 meses después.
// ventas(j): locales vendidos en el mes j de la simulación (antes del primero, al ritmo real reciente)
function empiezanAPagar(k, ventas, semanas) {
  const d = Math.max(0, semanas) / 4.345;
  const n = Math.floor(d), f = d - n;
  return ventas(k - n) * (1 - f) + ventas(k - n - 1) * f;
}

// Socios: «coste» es la base de la factura o el bruto de la nómina, sin IVA: lo que de verdad cuesta a la empresa.
// Por factura (autónomo) se le paga además el IVA, que se recupera en el trimestre, y se le retiene el IRPF;
// por nómina no hay IVA, se retiene el IRPF y, si la empresa paga su cuota de autónomo, se suma al coste.
// El IRPF retenido se ingresa a Hacienda cada trimestre (modelo 111).
export const IVA_FACTURA_SOCIO = 21;
export const IRPF_POR_DEFECTO = { factura: 7, nomina: 19 };
export function pagoSocio(so) {
  const nomina = so.modalidad === 'nomina';
  const coste = Number(so.coste) || 0;
  const irpf = Number(so.irpf ?? IRPF_POR_DEFECTO[nomina ? 'nomina' : 'factura']) || 0;
  const cuota = nomina ? Number(so.cuota) || 0 : 0;
  const iva = nomina ? 0 : (coste * IVA_FACTURA_SOCIO) / 100;
  const retencion = (coste * irpf) / 100;
  const alSocio = coste + iva - retencion;
  return { coste, iva, retencion, cuota, alSocio, banco: alSocio + cuota, costeReal: coste + cuota };
}
export const socioActivo = (so, mes) => !so.desactivado && (!so.desde || mes >= so.desde) && (!so.hasta || mes <= so.hasta);

/**
 * @param s    supuestos: { restaurantes, nuevosMes (vendidos al mes), semanas (de la venta a la puesta en marcha), bajasMes, ticketMedio, precioPuestaMarcha,
 *             gastos[] (sin socios, sin IVA), horizonte, incluirHacienda, ajustes[], socios[] }
 *             gasto: { id, grupo, subgrupo, coste (€/mes sin IVA), iva, irpf, desactivado? } — sin gastos[], el gastoMensual antiguo (con IVA)
 *             ajuste: { id, concepto, efecto: 'gasto' | 'ingreso', importe (sin IVA), tipo: 'puntual' | 'mensual', desde, hasta? }
 *             socio: { id, nombre, modalidad: 'factura' | 'nomina', coste, irpf?, cuota?, desde?, hasta?, desactivado? }
 * @param base datos reales: { mesInicio, cajaInicial, tipos: { ivaVentas, ivaGastos, irpfGastos },
 *             ivaMesesReales: { 'YYYY-MM': { rep, sop, ret } }, pagosPendientes: { 'YYYY-MM': importe }, compensarIva }
 */
export function simular(s, base) {
  const { ivaVentas, ivaGastos, irpfGastos } = base.tipos;
  const conIvaVentas = (x) => x * (1 + ivaVentas / 100);
  const divGastos = 100 + ivaGastos - irpfGastos;
  const ajustes = s.ajustes || [];
  // Gasto por categorías, sin IVA: cada una con su IVA y su IRPF reales (son los que pasan por la caja y por Hacienda)
  const partidasGasto = Array.isArray(s.gastos) ? s.gastos.filter((g) => !g.desactivado) : null;
  const fijo = (partidasGasto || []).reduce((t, g) => {
    const b = Number(g.coste) || 0;
    return { base: t.base + b, iva: t.iva + (b * (Number(g.iva) || 0)) / 100, irpf: t.irpf + (b * (Number(g.irpf) || 0)) / 100 };
  }, { base: 0, iva: 0, irpf: 0 });
  const filas = [];
  const ivaMes = { ...(base.ivaMesesReales || {}) };
  let compensar = base.compensarIva || 0;
  // Locales e ingreso medio por local: los reales (base) si los hay; si no, los supuestos guardados
  let restaurantes = Number(base.localesHoy ?? s.restaurantes) || 0;
  const ticket = Number(base.ticketReal ?? s.ticketMedio) || 0;
  // Ingreso recurrente (MRR, sin IVA): arranca del MRR real del último mes real. En los meses ya facturados se usan
  // las facturas reales; en el resto, el MRR del mes anterior + los locales que empiezan a pagar − las bajas, a la media por local
  const realMes = base.realMes || {};
  let mrr = base.mrrInicio != null ? Number(base.mrrInicio) || 0 : restaurantes * ticket;
  if (base.mrrInicio != null && ticket > 0) restaurantes = mrr / ticket;
  const meses = Array.from({ length: Number(s.horizonte) || 12 }, (_, k) => sumarMeses(base.mesInicio, k));
  const vendidosMes = (j) => {
    if (j < 0) return Number(base.ritmoActual ?? s.nuevosMes) || 0;
    const r = realMes[meses[j]];
    return r ? Number(r.vendidos) || 0 : Number(s.nuevosMes) || 0;
  };
  let caja = base.cajaInicial;
  // Impuesto de Sociedades: beneficio de cada año (el real hasta hoy + el margen previsto) al tipo elegido.
  // Se paga en julio del año siguiente (modelo 200), menos lo adelantado en los pagos a cuenta (modelo 202: 18 % de la
  // última cuota declarada, en abril, octubre y diciembre)
  const tipoIS = Number(base.sociedades?.tipo ?? 15) / 100;
  const beneficioAnio = { ...(base.sociedades?.beneficio || {}) };
  const cuotaIS = (anio) => Math.max(0, beneficioAnio[anio] || 0) * tipoIS;
  const aCuenta = {};

  for (let k = 0; k < (Number(s.horizonte) || 12); k++) {
    const mes = sumarMeses(base.mesInicio, k);
    // La puesta en marcha se cobra el mes de la venta; la cuota, desde que el local está en marcha
    // («semanas» después de la venta). Las ventas se reparten a lo largo del mes, así que con 3 semanas
    // de una venta de octubre una parte empieza a pagar en octubre y el resto en noviembre.
    // Las ventas de antes de la simulación van al ritmo real reciente (base.ritmoActual).
    const real = realMes[mes];
    const vendidos = vendidosMes(k);
    const nuevos = real ? 0 : empiezanAPagar(k, vendidosMes, Number(s.semanas ?? 4));
    const mrrMes = real ? Number(real.mrr) || 0 : mrr + nuevos * ticket;
    const pagando = real ? (real.locales ?? (ticket > 0 ? mrrMes / ticket : restaurantes)) : restaurantes + nuevos;
    const cuotas = conIvaVentas(mrrMes);
    const puestas = conIvaVentas(real ? Number(real.puntual) || 0 : vendidos * (Number(s.precioPuestaMarcha) || 0));
    const activos = ajustes.filter((a) => ajusteActivo(a, mes));
    const ingresoExtra = activos.filter((a) => a.efecto === 'ingreso').reduce((x, a) => x + Number(a.importe || 0), 0);
    const gastoExtra = activos.filter((a) => a.efecto !== 'ingreso').reduce((x, a) => x + Number(a.importe || 0), 0);
    const ingresos = cuotas + puestas + ingresoExtra;
    // Gasto general (sin socios): base sin IVA, IVA soportado e IRPF retenido. Los ajustes van sin IVA, con los tipos medios
    let g;
    if (partidasGasto) {
      const base = Math.max(0, fijo.base + gastoExtra), extra = base - fijo.base;
      g = { base, iva: fijo.iva + (extra * ivaGastos) / 100, irpf: fijo.irpf + (extra * irpfGastos) / 100 };
    } else { // previsiones antiguas: un gasto mensual con IVA
      const banco = Math.max(0, (Number(s.gastoMensual) || 0) + gastoExtra);
      g = { base: (banco * 100) / divGastos, iva: (banco * ivaGastos) / divGastos, irpf: (banco * irpfGastos) / divGastos };
    }
    const generales = g.base + g.iva - g.irpf; // lo que sale del banco
    const socios = (s.socios || []).filter((so) => socioActivo(so, mes)).map(pagoSocio);
    const deSocios = (k) => socios.reduce((x, p) => x + p[k], 0);
    const gastos = generales + deSocios('banco');

    // IVA y retenciones que van dentro de los importes, para el pago trimestral a Hacienda
    ivaMes[mes] = {
      rep: ((cuotas + puestas) * ivaVentas) / (100 + ivaVentas),
      sop: g.iva + deSocios('iva'),
      ret: g.irpf + deSocios('retencion'),
    };
    // Margen sin IVA: lo que de verdad gana la empresa ese mes (el IVA solo pasa por la caja)
    // (los ajustes de ingreso ya van sin IVA)
    const margen = (cuotas + puestas) / (1 + ivaVentas / 100) + ingresoExtra - g.base - deSocios('costeReal');
    let hacienda = Number(base.pagosPendientes?.[mes] || 0);
    if ([1, 4, 7, 10].includes(Number(mes.slice(5, 7)))) {
      const trimestre = [-3, -2, -1].map((d) => ivaMes[sumarMeses(mes, d)]).filter(Boolean);
      // Si el trimestre ya está cerrado y pendiente de pago, el importe viene en pagosPendientes
      if (!base.pagosPendientes?.[mes] && trimestre.length) {
        const q = trimestre.reduce((x, y) => x + y.rep - y.sop, 0) + compensar;
        compensar = Math.min(0, q);
        hacienda += Math.max(0, q) + trimestre.reduce((x, y) => x + y.ret, 0);
      }
    }
    const anio = Number(mes.slice(0, 4)), numMes = Number(mes.slice(5, 7));
    beneficioAnio[anio] = (beneficioAnio[anio] || 0) + margen;
    let sociedades = 0;
    if (numMes === 7) sociedades += Math.max(0, cuotaIS(anio - 1) - (aCuenta[anio - 1] || 0));
    if ([4, 10, 12].includes(numMes)) {
      const ultimaDeclarada = cuotaIS(numMes === 4 ? anio - 2 : anio - 1); // en abril aún no se ha declarado el año anterior
      if (ultimaDeclarada > 0) { const p = ultimaDeclarada * 0.18; sociedades += p; aCuenta[anio] = (aCuenta[anio] || 0) + p; }
    }
    hacienda += sociedades;
    if (!s.incluirHacienda) { hacienda = 0; sociedades = 0; }

    const resultado = ingresos - gastos;
    caja += resultado - hacienda;
    const bajas = real ? 0 : Math.min(pagando, Number(s.bajasMes) || 0); // en los meses facturados ya van en las facturas
    filas.push({ mes, real: !!real, mrr: mrrMes, restaurantesInicio: pagando, vendidos, nuevos, bajas, cuotas, puestas, ingresoExtra, gastoExtra, ingresos,
      // Sin IVA (cada gasto con el IVA que le corresponde quitado), para la gráfica y la tabla
      recurrente: cuotas / (1 + ivaVentas / 100), puntual: puestas / (1 + ivaVentas / 100) + ingresoExtra,
      gastosSinIva: g.base + deSocios('costeReal'), gastos, generales, costeGenerales: g.base,
      socios: deSocios('banco'), costeSocios: deSocios('costeReal'), margen, resultado, hacienda, sociedades, caja, ajustes: activos.map((a) => a.concepto) });
    restaurantes = pagando - bajas;
    mrr = Math.max(0, mrrMes - bajas * ticket);
  }

  const minimo = filas.reduce((m, f) => (f.caja < m.caja ? f : m), { caja: base.cajaInicial, mes: null });
  const rentable = filas.find((f, i) => f.resultado >= 0 && filas.slice(i).every((g) => g.resultado >= 0));
  return {
    filas,
    resumen: {
      cajaFinal: filas.length ? filas[filas.length - 1].caja : base.cajaInicial,
      mesFinal: filas.length ? filas[filas.length - 1].mes : null,
      minimo: minimo.mes ? { caja: minimo.caja, mes: minimo.mes } : null,
      rentableDesde: rentable ? rentable.mes : null,
      primerMesNegativo: (filas.find((f) => f.caja < 0) || {}).mes || null,
      margenMedio: filas.length ? filas.reduce((a, f) => a + f.margen, 0) / filas.length : 0,
      margenFinal: filas.length ? filas[filas.length - 1].margen : 0,
    },
  };
}

// ¿Cuánto podría costar al mes otro socio (sin IVA) sin que la caja baje nunca de cajaMinima en el horizonte?
// Entra desde el primer mes simulado, por factura o por nómina (la factura adelanta IVA, así que da algo menos).
export function huecoSocio(s, base, { modalidad = 'nomina', cajaMinima = 0 } = {}) {
  const cabe = (coste) => simular({ ...s, socios: [...(s.socios || []), { id: '_hueco', modalidad, coste }] }, base)
    .filas.every((f) => f.caja >= cajaMinima);
  if (!cabe(0)) return 0;
  let lo = 0, hi = 50000;
  if (cabe(hi)) return hi;
  while (hi - lo > 5) { const m = (lo + hi) / 2; if (cabe(m)) lo = m; else hi = m; }
  return Math.floor(lo / 10) * 10;
}
