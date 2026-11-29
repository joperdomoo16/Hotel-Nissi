// servidor-hojas.js - lee y escribe en el excel con cache para no colgarse
const Encabezadosreservas = [
  'Codigo', 'Fecharegistro', 'Nombre', 'Cedula', 'Celular', 'Habitacion', 'Fechallegada', 'Fechasalida',
  'Noches', 'Huespedes', 'Horallegada', 'Montototal', 'Montopagado', 'Referenciapago', 'Entidadpago',
  'Estado', 'Canal', 'Venceapartado', 'Mediopago', 'Montocomprobante', 'Referenciacomprobante',
  'Fechacomprobante', 'Idpagobanco', 'Observaciones', 'Horasalida', 'Horasadicionales', 'Valoradicional', 'Idwhatsapp', 'Grupo'
];

const Configuracionbase = [
  ['PAGOMINIMOPORCENTAJE', '100', 'Porcentaje mínimo exigido para confirmar por transferencia (100%)'],
  ['MINUTOSAPARTADO', '30', 'Minutos para enviar el comprobante después de apartar'],
  ['MINUTOSESPERACORREO', '20', 'Minutos máximos esperando el correo del banco antes de pasar a administrador'],
  ['MINUTOSRECORDATORIOCLIENTE', '3', 'Minutos para el único aviso de espera al cliente mientras busca al admin'],
  ['MINUTOSESPERAADMIN', '15', 'Tiempo máximo (min) esperando al admin antes de enviar informe pendiente'],
  ['MINUTOSRECORDATORIOCANAL', '5', 'Minutos entre recordatorios al administrador mientras espera'],
  ['MINUTOSINACTIVIDADCANAL', '15', 'Minutos de inactividad para cerrar automáticamente un canal abierto'],
  ['MINUTOSCIERREPOSTCANAL', '15', 'Minutos esperando respuesta del cliente tras cierre del canal'],
  ['MINUTOSAVISOCANAL', '15', 'Compatibilidad: minutos para avisar al cliente si el canal sigue abierto'],
  ['MINUTOSCIERREAUTO', '120', 'Compatibilidad: minutos máximos de seguridad para canal abierto'],
  ['CELULARADMIN', '573123639298', 'WhatsApp personal del administrador (recibe canales y avisos)'],
  ['MODOSOMBRA', 'NO', 'SI para pedir confirmación al admin antes de validar transferencia; NO para automático'],
  ['CUENTANEQUI', 'Nequi: 3126609214 a nombre de Justa Emilia Murgas Arias', 'Datos de pago Nequi que la IA envía al huésped'],
  ['NUMERONEQUIDESTINO', '3126609214', 'Número Nequi oficial que debe coincidir en los comprobantes'],
  ['TITULARNEQUIDESTINO', 'Justa Emilia Murgas Arias', 'Nombre del titular Nequi que debe coincidir en los comprobantes'],
  ['REMITENTESBANCOS', 'nequi.com.co,nequi.com,notificacionesnequi.com,bancolombia.com.co,notificacionesbancolombia.com', 'Dominios de correo autorizados de Nequi'],
  ['TARIFA1PERSONA', '55000', 'Tarifa por noche para 1 persona en cualquier habitación'],
  ['TARIFA2PERSONASCAMACOMPARTIDA', '70000', 'Tarifa por noche para 2 personas compartiendo cama doble o queen'],
  ['TARIFA2PERSONASCAMASSEPARADAS', '90000', 'Tarifa por noche para 2 personas usando cada uno su propia cama'],
  ['TARIFA3PERSONAS', '110000', 'Tarifa por noche para 3 personas ($110.000 COP)'],
  ['VALORHORAADICIONAL', '10000', 'Costo en COP por cada hora adicional después del check-out'],
  ['HORACHECKOUT', '11', 'Hora estándar de check-out en formato 24h (11 = 11:00 a. m.)'],
  ['MINUTOSRECORDATORIOLIMPIEZA', '20', 'Minutos entre avisos al admin por habitación pendiente de limpieza']
];

const Encabezadosconv = [
  'Celular', 'Nombre', 'Modo', 'Codigoreserva', 'Ultimomensajecliente', 'Ultimomensajeadmin',
  'Aperturacanal', 'Avisodemoracanal', 'Ultimorecordatorioadmin', 'Idinteraccionia',
  'Ultimorecordatoriocliente', 'Motivorequerimiento', 'Resumencontexto', 'Telefonocontacto'
];

const Colsconv = 14;

function Conversacionvacia(cel) {
  return { fila: -1, celular: cel, modo: 'IA', codigoreserva: '', ultimomensajecliente: '', ultimorecordatoriocliente: '', motivorequerimiento: '', resumencontexto: '', telefonocontacto: '' };
}

function Mapearfilaconv(fila, v, cel) {
  return {
    fila: fila, celular: cel, nombre: String(v[1] || ''), modo: String(v[2] || 'IA'),
    codigoreserva: String(v[3] || ''), ultimomensajecliente: v[4], ultimomensajeadmin: v[5],
    aperturacanal: v[6], avisodemoracanal: String(v[7] || ''), ultimorecordatorioadmin: v[8],
    idinteraccionia: String(v[9] || ''), ultimorecordatoriocliente: v[10] || '',
    motivorequerimiento: String(v[11] || ''), resumencontexto: String(v[12] || ''),
    telefonocontacto: String(v[13] || '')
  };
}

function Obtenerhojaconversaciones() {
  if (_Memo.hojaconv) { return _Memo.hojaconv; }
  const libro = SpreadsheetApp.getActiveSpreadsheet();
  const cache = CacheService.getScriptCache();
  let hoja = libro.getSheetByName('Conversaciones');
  if (!hoja) {
    hoja = libro.insertSheet('Conversaciones');
    hoja.appendRow(Encabezadosconv);
    cache.remove('ESQUEMA_CONV_OK');
  }
  if (!cache.get('ESQUEMA_CONV_OK')) {
    for (let c = hoja.getLastColumn(); c < Colsconv; c++) { hoja.getRange(1, c + 1).setValue(Encabezadosconv[c]); }
    const nFilas = Math.max(hoja.getMaxRows() - 1, 1);
    hoja.getRange(2, 1, nFilas, 1).setNumberFormat('@');
    hoja.getRange(2, Colsconv, nFilas, 1).setNumberFormat('@');
    cache.put('ESQUEMA_CONV_OK', '1', 21600); // TTL esquema 6h
  }
  return _Memo.hojaconv = hoja;
}

function Leerfilaconversacion(hoja, cel) {
  const ult = hoja.getLastRow();
  if (ult < 2) { return { fila: -1 }; }
  const cache = CacheService.getScriptCache(), key = 'CVROW_' + cel;
  const hint = Number(cache.get(key)) || 0;
  if (hint >= 2 && hint <= ult) {
    const v = hoja.getRange(hint, 1, 1, Colsconv).getValues()[0];
    if (Normalizaridwhatsapp(v[0]) === cel) { return { fila: hint, valores: v }; }
  }
  const col = hoja.getRange(2, 1, ult - 1, 1).getValues();
  for (let i = 0; i < col.length; i++) {
    if (Normalizaridwhatsapp(col[i][0]) === cel) {
      cache.put(key, String(i + 2), 21600);
      return { fila: i + 2, valores: hoja.getRange(i + 2, 1, 1, Colsconv).getValues()[0] };
    }
  }
  return { fila: -1 };
}

function Obtenerestadoconversacion(celRaw) {
  const cel = Normalizaridwhatsapp(celRaw);
  const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Conversaciones');
  if (!hoja || !cel) { return Conversacionvacia(cel); }
  _Memo.conv = _Memo.conv || {};
  if (_Memo.conv[cel]) { return _Memo.conv[cel]; }
  const r = Leerfilaconversacion(hoja, cel);
  return r.fila < 0 ? Conversacionvacia(cel) : _Memo.conv[cel] = Mapearfilaconv(r.fila, r.valores, cel);
}

function Actualizarconversacion(celRaw, campos) {
  const cel = Normalizaridwhatsapp(celRaw);
  if (!cel) { return; }
  const base = typeof LockService !== 'undefined' ? LockService.getScriptLock() : null;
  const lock = base && !base.hasLock() ? base : null;
  if (lock) {
    try { lock.waitLock(5000); } catch (err) { console.error('Timeout lock conv (' + cel + '):', err.message); }
  }
  try {
    const hoja = Obtenerhojaconversaciones();
    const r = Leerfilaconversacion(hoja, cel);
    const act = r.fila > 0 ? Mapearfilaconv(r.fila, r.valores, cel) : Conversacionvacia(cel);
    const tel = campos.telefonocontacto !== undefined
      ? (Normalizarcelularcolombiano(campos.telefonocontacto) || '')
      : (Normalizarcelularcolombiano(act.telefonocontacto) || Normalizarcelularcolombiano(cel) || '');
    const row = [
      act.celular, campos.nombre !== undefined ? Sanitizarcelda(campos.nombre, 60) : (act.nombre || ''),
      campos.modo !== undefined ? campos.modo : (act.modo || 'IA'),
      campos.codigoreserva !== undefined ? campos.codigoreserva : (act.codigoreserva || ''),
      campos.ultimomensajecliente !== undefined ? campos.ultimomensajecliente : (act.ultimomensajecliente || ''),
      campos.ultimomensajeadmin !== undefined ? campos.ultimomensajeadmin : (act.ultimomensajeadmin || ''),
      campos.aperturacanal !== undefined ? campos.aperturacanal : (act.aperturacanal || ''),
      campos.avisodemoracanal !== undefined ? campos.avisodemoracanal : (act.avisodemoracanal || ''),
      campos.ultimorecordatorioadmin !== undefined ? campos.ultimorecordatorioadmin : (act.ultimorecordatorioadmin || ''),
      campos.idinteraccionia !== undefined ? campos.idinteraccionia : (act.idinteraccionia || ''),
      campos.ultimorecordatoriocliente !== undefined ? campos.ultimorecordatoriocliente : (act.ultimorecordatoriocliente || ''),
      campos.motivorequerimiento !== undefined ? Sanitizarcelda(campos.motivorequerimiento, 120) : (act.motivorequerimiento || ''),
      campos.resumencontexto !== undefined ? Sanitizarcelda(campos.resumencontexto, 400) : (act.resumencontexto || ''),
      tel
    ];
    if (r.fila > 0) {
      hoja.getRange(r.fila, 1, 1, row.length).setValues([row]);
    } else {
      hoja.appendRow(row);
      const nf = hoja.getLastRow();
      if (tel) { hoja.getRange(nf, Colsconv).setNumberFormat('@').setValue(tel); }
      CacheService.getScriptCache().put('CVROW_' + cel, String(nf), 21600);
    }
    if (_Memo.conv) { delete _Memo.conv[cel]; }
    _Memo.convtabla = null;
  } finally {
    if (lock) {
      try { SpreadsheetApp.flush(); } catch (ef) {}
      try { lock.releaseLock(); } catch (err) { console.error('[lock-release]', err && err.message); }
    }
  }
}

function Obtenerhojareservas() {
  if (_Memo.hojares) { return _Memo.hojares; }
  const libro = SpreadsheetApp.getActiveSpreadsheet();
  const hoja = libro.getSheetByName('Reservas') || libro.insertSheet('Reservas');
  const cache = CacheService.getScriptCache();
  if (!cache.get('ESQUEMA_RES_OK')) {
    Asegurarcolumnasreservas(hoja);
    cache.put('ESQUEMA_RES_OK', '1', 21600);
  }
  return _Memo.hojares = hoja;
}

function Coincidereservacliente(fila, codigo, celCliente) {
  if (codigo && String(fila[0] || '').toUpperCase() === String(codigo).toUpperCase()) {
    return true;
  }
  const id = Normalizaridwhatsapp(celCliente);
  if (!id) { return false; }
  const idFila = Normalizaridwhatsapp(fila[27]);
  const celFila = Normalizaridwhatsapp(fila[4]);
  if ((idFila && idFila === id) || (celFila && celFila === id)) {
    return true;
  }
  const diez = Normalizarcelularcolombiano(id);
  const diezFila = Normalizarcelularcolombiano(fila[4]) || Normalizarcelularcolombiano(fila[27]);
  return Boolean(diez && diezFila && diez === diezFila);
}

function Obtenerdestinowhatsappreserva(fila) {
  const idWa = Normalizaridwhatsapp(fila[27]);
  if (idWa) { return idWa; }
  const diez = Normalizarcelularcolombiano(fila[4]);
  return diez ? `57${diez}` : Normalizaridwhatsapp(fila[4]);
}

function Obtenercelularlegiblereserva(fila) {
  const diez = Normalizarcelularcolombiano(fila[4]) || Normalizarcelularcolombiano(fila[27]);
  if (diez) { return diez; }
  const raw = String(fila[4] || '').trim();
  return (!raw || /[A-Za-z]/.test(raw)) ? 'Por confirmar' : raw;
}

function Inicializarhojas() {
  const libro = SpreadsheetApp.getActiveSpreadsheet();
  let hHab = libro.getSheetByName('Habitaciones');
  if (!hHab) {
    hHab = libro.insertSheet('Habitaciones');
    hHab.appendRow(['Numero', 'Tipo', 'Capacidad', 'Huespedesmaximos', 'Tarifanoche', 'Estadoactual', 'Ultimaactualizacion', 'Camas', 'Camasindividuales', 'Comodidades']);
    const hoy = Formatearfechahora(new Date()).slice(0, 16);
    const filasHab = Catalogoreal.map(function(f) { return [f[0], f[1], f[2], f[3], f[4], f[5], hoy, f[6], f[7], f[8]]; });
    hHab.getRange(2, 1, filasHab.length, 10).setValues(filasHab);
  }
  Obtenerhojareservas();

  let hCfg = libro.getSheetByName('Configuracion');
  if (!hCfg) {
    hCfg = libro.insertSheet('Configuracion');
    hCfg.appendRow(['Parametro', 'Valor', 'Descripcion']);
    hCfg.getRange(2, 1, Configuracionbase.length, 3).setValues(Configuracionbase);
  } else {
    const exist = hCfg.getLastRow() >= 2 ? hCfg.getRange(2, 1, hCfg.getLastRow() - 1, 1).getValues().map(function(r) { return String(r[0]).trim().toUpperCase(); }) : [];
    const nuevas = Configuracionbase.filter(function(f) { return exist.indexOf(f[0]) === -1; });
    if (nuevas.length) { hCfg.getRange(hCfg.getLastRow() + 1, 1, nuevas.length, 3).setValues(nuevas); }
  }
  let hConv = libro.getSheetByName('Conversaciones');
  if (!hConv) {
    hConv = libro.insertSheet('Conversaciones');
    hConv.appendRow(Encabezadosconv);
  } else {
    const enc = hConv.getRange(1, 1, 1, hConv.getLastColumn()).getValues()[0].map(String);
    const falta = Encabezadosconv.slice(enc.length);
    if (falta.length) { hConv.getRange(1, enc.length + 1, 1, falta.length).setValues([falta]); }
  }
  if (!libro.getSheetByName('Mensajescanal')) { libro.insertSheet('Mensajescanal').appendRow(['Idmensajemeta', 'Celularcliente', 'Codigoreserva', 'Direccion', 'Fechahora']); }
  if (!libro.getSheetByName('Pagosrecibidos')) { libro.insertSheet('Pagosrecibidos').appendRow(['Idpago', 'Fechacorreo', 'Entidad', 'Monto', 'Referencia', 'Pagador', 'Remitente', 'Dkimvalido', 'Estado']); }
  if (!libro.getSheetByName('Registro')) { libro.insertSheet('Registro').appendRow(['Fechahora', 'Modulo', 'Accion', 'Detalle']); }
  if (typeof Obtenerhojausuarios === 'function') { Obtenerhojausuarios(); }
  Programarrelojesautomaticos();
  Aplicardisenoempresarialhojas();
  CacheService.getScriptCache().removeAll(['CFG_HOJA_V1', 'ESQUEMA_RES_OK', 'ESQUEMA_CONV_OK']);
  _Memo = {};
  Registrarbitacora('Sistema', 'Inicializarhojas', 'Pestañas, columnas y relojes verificados correctamente.');
}

function Asegurarcolumnasreservas(hoja) {
  if (!hoja) { return null; }
  const ultCol = hoja.getLastColumn();
  if (ultCol === 0) {
    hoja.appendRow(Encabezadosreservas);
    return hoja;
  }

  let enc = hoja.getRange(1, 1, 1, ultCol).getValues()[0].map(function(c) { return String(c || '').trim(); });
  const faltaCedula = enc[3] !== 'Cedula'; // Migracion de esquema legacy sin columna Cedula

  if (faltaCedula) {
    hoja.insertColumnAfter(3);
    hoja.getRange(1, 4).setValue('Cedula');
    enc = hoja.getRange(1, 1, 1, hoja.getLastColumn()).getValues()[0].map(function(c) { return String(c || '').trim(); });
  }

  Encabezadosreservas.forEach(function(nom, idx) {
    if (idx >= enc.length || !enc[idx]) { hoja.getRange(1, idx + 1).setValue(nom); }
  });

  if (faltaCedula && hoja.getLastRow() >= 2) {
    const nFilas = hoja.getLastRow() - 1;
    const rango = hoja.getRange(2, 1, nFilas, 28);
    const datos = rango.getValues();
    hoja.getRange(2, 4, nFilas, 3).setNumberFormat('@');
    hoja.getRange(2, 28, nFilas, 1).setNumberFormat('@');

    for (let i = 0; i < datos.length; i++) {
      const nomRaw = String(datos[i][2] || '').trim();
      const mCc = nomRaw.match(/^(.+?)\s*\(C\.C\.\s*([^)]+)\)$/i);
      if (mCc) {
        datos[i][2] = mCc[1].trim();
        datos[i][3] = mCc[2].replace(/\D/g, '');
      }
      const celRaw = String(datos[i][4] || '').trim();
      const obs = String(datos[i][23] || '').trim();
      if (!datos[i][27] && celRaw) { datos[i][27] = Normalizaridwhatsapp(celRaw); }
      const mTel = obs.match(/Contacto:\s*(\+?\d[\d\s\-]{7,14})/i);
      const telOk = Normalizarcelularcolombiano(celRaw) || (mTel ? Normalizarcelularcolombiano(mTel[1]) : '');
      if (telOk) {
        datos[i][4] = telOk;
        if (mTel) { datos[i][23] = obs.replace(/\s*·?\s*Contacto:\s*\+?\d[\d\s\-]{7,14}/i, '').replace(/^·\s*/, '').trim(); }
      } else if (/[A-Za-z]/.test(celRaw)) {
        datos[i][4] = 'Por confirmar';
      }
      if (datos[i][5] !== '') { datos[i][5] = String(datos[i][5]).padStart(2, '0'); }
    }
    rango.setValues(datos);
  }
  return hoja;
}

function Obtenerreservasreales() {
  const hoja = typeof Obtenerhojareservas === 'function'
    ? Obtenerhojareservas()
    : Asegurarcolumnasreservas(SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Reservas'));
  if (!hoja || hoja.getLastRow() < 2) { return { exito: true, reservas: [] }; }
  const filas = hoja.getDataRange().getValues().slice(1);
  const lista = [];
  for (let i = filas.length - 1; i >= 0; i--) {
    const f = filas[i];
    const cod = String(f[0] || '').trim();
    if (!cod) { continue; }
    const nomRaw = String(f[2] || '').trim();
    const mCc = nomRaw.match(/^(.+?)\s*\(C\.C\.\s*([^)]+)\)$/i);
    const nom = mCc ? mCc[1].trim() : nomRaw;
    const cc = String(f[3] || (mCc ? mCc[2] : '') || '').trim();
    const cel = Obtenercelularlegiblereserva(f);
    const medio = String(f[18] || f[14] || 'Efectivo').trim();
    const obs = String(f[23] || '').trim();
    const total = Number(f[11] || 0);
    const pagado = Number(f[12] || 0);
    const mMix = obs.match(/\[Mixto Nequi:(\d+)\s+Efectivo:(\d+)/i);
    let mNequi = 0, mEfec = 0;
    if (mMix) {
      mNequi = Number(mMix[1] || 0);
      mEfec = Number(mMix[2] || 0);
    } else if (/nequi/i.test(medio) || /nequi/i.test(String(f[14] || ''))) {
      mNequi = pagado || total;
    } else if (/efectivo/i.test(medio) || /efectivo/i.test(String(f[14] || ''))) {
      mEfec = pagado || total;
    }
    const fReg = f[1] instanceof Date ? Formatearfechahora(f[1]).slice(0, 16) : String(f[1] || '').trim();
    lista.push({
      codigo: cod, fecharegistro: fReg, nombre: nom, cedula: cc,
      celular: cel === 'Por confirmar' ? '' : cel, habitacion: String(f[5] || '').padStart(2, '0'),
      llegada: Normalizarfecha(f[6]), salida: Normalizarfecha(f[7]),
      noches: Number(f[8] || 1), huespedes: Number(f[9] || 1), horallegada: String(f[10] || ''),
      montototal: total, montopagado: pagado, montonequi: mNequi, montoefectivo: mEfec,
      referenciapago: String(f[13] || ''), entidadpago: medio, estado: String(f[15] || ''),
      canal: String(f[16] || ''), observaciones: obs
    });
  }
  return { exito: true, reservas: lista };
}

function Definicionesdisenohojas() {
  return [
    { nombre: 'Reservas', color: '#4F5A2E', anchos: [100, 145, 210, 125, 130, 95, 115, 115, 75, 95, 115, 120, 120, 140, 110, 125, 105, 145, 105, 125, 140, 145, 130, 290, 100, 120, 120, 170, 110], moneda: [12, 13, 20, 27], texto: [4, 5, 6, 28, 29], ocultar: [28], centro: [1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 15, 16, 17, 18, 19, 22, 25, 26, 29], ajuste: [24] },
    { nombre: 'Habitaciones', color: '#4F5A2E', anchos: [85, 200, 130, 145, 125, 130, 155, 225, 135, 300], moneda: [5], texto: [1], ocultar: [], centro: [1, 3, 4, 6, 7, 9], ajuste: [2, 8, 10] },
    { nombre: 'Conversaciones', color: '#8C3B1F', anchos: [165, 185, 145, 120, 155, 155, 155, 145, 165, 220, 170, 220, 320, 130], moneda: [], texto: [1, 14], ocultar: [], centro: [1, 3, 4, 5, 6, 7, 8, 9, 11, 14], ajuste: [12, 13] },
    { nombre: 'Mensajescanal', color: '#8C3B1F', anchos: [260, 165, 120, 145, 165], moneda: [], texto: [2], ocultar: [], centro: [2, 3, 4, 5], ajuste: [1] },
    { nombre: 'Pagosrecibidos', color: '#5A5C4E', anchos: [185, 155, 120, 125, 145, 185, 235, 95, 120], moneda: [4], texto: [5], ocultar: [], centro: [2, 3, 5, 8, 9], ajuste: [7] },
    { nombre: 'Usuarios', color: '#1A1C13', anchos: [225, 200, 245, 120, 155, 110], moneda: [], texto: [], ocultar: [], centro: [4, 5, 6], ajuste: [] },
    { nombre: 'Configuracion', color: '#1A1C13', anchos: [255, 220, 440], moneda: [], texto: [], ocultar: [], centro: [], ajuste: [2, 3] },
    { nombre: 'Registro', color: '#5A5C4E', anchos: [160, 130, 175, 480], moneda: [], texto: [], ocultar: [], centro: [1, 2, 3], ajuste: [4] }
  ];
}

function Construirreglasestado(hoja, col, pares) {
  const rango = hoja.getRange(2, col, Math.max(hoja.getMaxRows() - 1, 200), 1);
  return pares.map(function(p) {
    const rule = SpreadsheetApp.newConditionalFormatRule().setRanges([rango]).setBackground(p[1]).setFontColor(p[2]).setBold(true);
    return p[3] ? rule.whenTextContains(p[0]).build() : rule.whenTextEqualTo(p[0]).build();
  });
}

function Reglashoja(hoja, nombre) {
  if (nombre === 'Habitaciones') {
    return Construirreglasestado(hoja, 6, [['Disponible', '#E6F4EA', '#137333'], ['Ocupada', '#FCE8E6', '#A50E0E'], ['Apartada', '#FEF7E0', '#B06000'], ['Limpieza', '#E8F0FE', '#1967D2'], ['Mantenimiento', '#ECEFF1', '#455A64']]);
  }
  if (nombre === 'Reservas') {
    return Construirreglasestado(hoja, 16, [['Confirmada', '#E6F4EA', '#137333'], ['Apartada', '#FEF7E0', '#B06000'], ['Verificando', '#FEF7E0', '#B06000'], ['En canal', '#E8F0FE', '#1967D2'], ['Finalizada', '#EDF1E6', '#3E4A22'], ['Cancelada', '#FCE8E6', '#A50E0E'], ['Rechazada', '#FCE8E6', '#A50E0E'], ['Vencida', '#FCE8E6', '#A50E0E']]);
  }
  if (nombre === 'Conversaciones') {
    return Construirreglasestado(hoja, 3, [['IA', '#E6F4EA', '#137333'], ['PendienteAdmin', '#FEF7E0', '#B06000'], ['Canal', '#E8F0FE', '#1967D2'], ['PostCanal', '#EFE6D5', '#6B4E2E'], ['PendienteContacto', '#FDECE6', '#8C3B1F'], ['Finalizado', '#ECEFF1', '#455A64']]);
  }
  if (nombre === 'Pagosrecibidos') {
    return Construirreglasestado(hoja, 9, [['Libre', '#FEF7E0', '#B06000'], ['Usado', '#E6F4EA', '#137333'], ['Conciliado', '#E6F4EA', '#137333']]);
  }
  if (nombre === 'Registro') {
    return Construirreglasestado(hoja, 3, [['Error', '#FCE8E6', '#A50E0E', true], ['Timeout', '#FEF7E0', '#B06000', true]]);
  }
  return [];
}

function Aplicardisenoempresarialhojas() {
  const libro = SpreadsheetApp.getActiveSpreadsheet();
  const h1 = libro.getSheetByName('Hoja 1');
  if (h1 && libro.getSheets().length > 1 && h1.getLastRow() <= 1 && h1.getLastColumn() <= 1) {
    libro.deleteSheet(h1);
  }
  Asegurarcolumnasreservas(libro.getSheetByName('Reservas'));

  let pos = 1;
  Definicionesdisenohojas().forEach(function(def) {
    const hoja = libro.getSheetByName(def.nombre);
    if (!hoja) { return; }
    const nCols = Math.max(hoja.getLastColumn(), def.anchos.length);
    const nVis = Math.max(hoja.getLastRow(), def.nombre === 'Habitaciones' ? 7 : 25);

    hoja.setTabColor(def.color);
    hoja.setHiddenGridlines(true);
    hoja.setFrozenRows(1);

    const filtro = hoja.getFilter();
    if (filtro) { filtro.remove(); }
    hoja.getRange(1, 1, Math.max(hoja.getLastRow(), 2), nCols).createFilter();

    hoja.getBandings().forEach(function(b) { b.remove(); });
    hoja.getRange(1, 1, nVis, nCols).applyRowBanding(SpreadsheetApp.BandingTheme.LIGHT_GREY, true, false)
      .setHeaderRowColor('#1A1C13').setFirstRowColor('#FFFFFF').setSecondRowColor('#F7F4EC');

    hoja.getRange(1, 1, 1, nCols)
      .setBackground('#1A1C13').setFontColor('#F2EADB').setFontFamily('Roboto').setFontSize(10).setFontWeight('bold')
      .setVerticalAlignment('middle').setHorizontalAlignment('center').setWrap(true);
    hoja.setRowHeight(1, 36);

    hoja.getRange(2, 1, nVis - 1, nCols)
      .setFontFamily('Roboto').setFontSize(10).setFontColor('#1A1C13').setVerticalAlignment('middle')
      .setHorizontalAlignment('left').setWrap(false)
      .setBorder(true, true, true, true, true, true, '#D9CDB5', SpreadsheetApp.BorderStyle.SOLID);
    hoja.setRowHeights(2, nVis - 1, 28);

    def.anchos.forEach(function(w, idx) { hoja.setColumnWidth(idx + 1, w); });
    def.centro.forEach(function(c) { if (c <= nCols) { hoja.getRange(2, c, nVis - 1, 1).setHorizontalAlignment('center'); } });
    (def.texto || []).forEach(function(c) { if (c <= nCols) { hoja.getRange(2, c, nVis - 1, 1).setNumberFormat('@'); } });
    def.moneda.forEach(function(c) { if (c <= nCols) { hoja.getRange(2, c, nVis - 1, 1).setNumberFormat('$#,##0').setHorizontalAlignment('right'); } });
    def.ajuste.forEach(function(c) { if (c <= nCols) { hoja.getRange(2, c, nVis - 1, 1).setWrap(true); } });
    (def.ocultar || []).forEach(function(c) { if (c <= nCols) { hoja.hideColumns(c); } });

    hoja.setConditionalFormatRules(Reglashoja(hoja, def.nombre));
    libro.setActiveSheet(hoja);
    libro.moveActiveSheet(pos++);
  });
}

function Vaciarfilas(hoja) {
  if (hoja && hoja.getLastRow() > 1) { hoja.getRange(2, 1, hoja.getLastRow() - 1, hoja.getLastColumn()).clearContent(); }
}

function Reiniciarydisenarhojas() {
  const libro = SpreadsheetApp.getActiveSpreadsheet();
  ['Configuracion', 'Usuarios'].forEach(function(nom) { Vaciarfilas(libro.getSheetByName(nom)); });
  Inicializarhojas();
  ['Reservas', 'Conversaciones', 'Mensajescanal', 'Pagosrecibidos', 'Registro'].forEach(function(nom) { Vaciarfilas(libro.getSheetByName(nom)); });
  const hHab = libro.getSheetByName('Habitaciones');
  if (hHab) {
    if (hHab.getLastRow() > 1) { hHab.getRange(2, 1, hHab.getLastRow() - 1, hHab.getLastColumn()).clearContent(); }
    const ahora = Formatearfechahora(new Date()).slice(0, 16);
    const filas = Catalogoreal.map(function(f) { return [f[0], f[1], f[2], f[3], f[4], f[5], ahora, f[6], f[7], f[8]]; });
    hHab.getRange(2, 1, filas.length, 10).setValues(filas);
  }
  const props = PropertiesService.getScriptProperties();
  props.deleteProperty('CANAL_ACTIVO_ADMIN');
  props.getKeys().forEach(function(k) { if (k.indexOf('LLEGADA_') === 0 || k.indexOf('LIMPIEZA_TS_') === 0 || k.indexOf('ESPERA_HAB_') === 0) { props.deleteProperty(k); } });
  Programarrelojesautomaticos();
  Aplicardisenoempresarialhojas();
  Registrarbitacora('Sistema', 'Reiniciarydisenarhojas', 'Hojas reiniciadas, relojes activos y diseño corporativo aplicado.');
}
