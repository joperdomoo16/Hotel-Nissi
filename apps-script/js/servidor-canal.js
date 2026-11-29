// servidor-canal.js - puente de chat en vivo entre cliente y admin
function Formatearnumerocomando(raw) {
  const id = Normalizaridwhatsapp(raw);
  const diez = Normalizarcelularcolombiano(id);
  if (diez) { return diez; }
  const conv = Obtenerestadoconversacion(id);
  return Normalizarcelularcolombiano(conv.telefonocontacto) || id;
}

function Buscaridclientepornumero(entrada) {
  const limpio = Normalizaridwhatsapp(String(entrada || '').replace(/^\+/, ''));
  if (!limpio) { return ''; }
  const diez = Normalizarcelularcolombiano(limpio);
  const libro = SpreadsheetApp.getActiveSpreadsheet();
  const hoja = libro.getSheetByName('Conversaciones');
  if (hoja && hoja.getLastRow() >= 2) {
    const nCols = Math.min(Math.max(hoja.getLastColumn(), 1), 14);
    const filas = hoja.getRange(2, 1, hoja.getLastRow() - 1, nCols).getValues();
    for (let i = filas.length - 1; i >= 0; i--) {
      const id = Normalizaridwhatsapp(filas[i][0]);
      const tel = nCols >= 14 ? Normalizarcelularcolombiano(filas[i][13]) : '';
      if (!id) { continue; }
      if (id === limpio || id === `57${limpio}` || (`57${id}` === limpio) || (diez && (tel === diez || Normalizarcelularcolombiano(id) === diez))) {
        return id;
      }
    }
  }
  const hRes = typeof Obtenerhojareservas === 'function' ? Obtenerhojareservas() : libro.getSheetByName('Reservas');
  if (diez && hRes && hRes.getLastRow() >= 2) {
    const filas = hRes.getDataRange().getValues();
    for (let r = filas.length - 1; r >= 1; r--) {
      if (Normalizarcelularcolombiano(filas[r][4]) === diez) { return Obtenerdestinowhatsappreserva(filas[r]); }
    }
  }
  return diez ? `57${diez}` : limpio;
}

function Peticionwhatsapp(payload, modErr) {
  const cred = Obtenercredenciales();
  if (!cred.tokenwhatsapp || !cred.idtelefonowhatsapp) {
    Registrarbitacora('WhatsApp', 'CredencialesFaltantes', 'Falta TOKENWHATSAPP o IDTELEFONOWHATSAPP');
    return '';
  }
  const dest = Normalizaridwhatsapp(payload.to || payload.recipient);
  if (!dest) { return ''; }
  const esBsuid = /[A-Za-z]/.test(dest); // Meta BSUID alfanumerico requiere campo recipient
  delete payload.to; delete payload.recipient;
  if (esBsuid) { payload.recipient = dest; } else { payload.to = dest; }
  const url = `https://graph.facebook.com/v25.0/${cred.idtelefonowhatsapp}/messages`;
  const opts = { method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { Authorization: `Bearer ${cred.tokenwhatsapp}` }, payload: JSON.stringify(payload) };
  let res = UrlFetchApp.fetch(url, opts);
  if (esBsuid && res.getResponseCode() >= 400) {
    delete payload.recipient; payload.to = dest;
    opts.payload = JSON.stringify(payload);
    res = UrlFetchApp.fetch(url, opts);
  }
  try {
    const txt = res.getContentText();
    if (res.getResponseCode() >= 300) { Registrarbitacora(modErr || 'WhatsApp', `HTTP_${res.getResponseCode()}`, txt); }
    const data = JSON.parse(txt);
    return (data.messages && data.messages[0] && data.messages[0].id) || '';
  } catch (err) {
    console.error('Error leyendo respuesta Meta (' + (modErr || 'wa') + '):', err.message);
    return '';
  }
}

function Enviarmensajewhatsapp(dest, texto) {
  return Peticionwhatsapp({ messaging_product: 'whatsapp', to: Normalizaridwhatsapp(dest), type: 'text', text: { body: String(texto || '') } }, 'WhatsApp');
}

function Ultimomensajeadminms() {
  const conv = Obtenerestadoconversacion(Obtenercredenciales().celularadmin);
  const ms = conv.ultimomensajecliente ? new Date(conv.ultimomensajecliente).getTime() : 0;
  return isNaN(ms) ? 0 : ms;
}

function Ventanaadminabierta() {
  if (_Memo.ventanaadmin !== undefined) { return _Memo.ventanaadmin; }
  const ms = Ultimomensajeadminms();
  return _Memo.ventanaadmin = ms > 0 && (Date.now() - ms) < 23.5 * 3600000;
}

function Avisaradminporcorreo(texto) {
  const cred = Obtenercredenciales();
  if (!cred.correoadmin) { return; }
  try {
    MailApp.sendEmail({
      to: cred.correoadmin,
      subject: 'Hospedaje Nissi · Aviso que no llegó por WhatsApp',
      body: `${texto}\n\n--\nEste aviso no se pudo entregar por WhatsApp, normalmente porque pasaron más de 24 horas desde tu último mensaje al bot. Escríbele cualquier cosa al bot para volver a recibir los avisos por allá.`
    });
  } catch (err) {
    Registrarbitacora('Correos', 'ErrorAvisoAdmin', String(err));
  }
}

function Enviarmensajeinteligente(dest, texto, conCorreo) {
  const esAdmin = Normalizaridwhatsapp(dest) === Obtenercredenciales().celularadmin;
  if (esAdmin && !Ventanaadminabierta()) {
    if (conCorreo !== false) { Avisaradminporcorreo(texto); }
    return '';
  }
  const id = Enviarmensajewhatsapp(dest, texto);
  if (!id && esAdmin && conCorreo !== false) { Avisaradminporcorreo(texto); }
  return id;
}

function Revisarventanaadmin() {
  const cache = CacheService.getScriptCache();
  if (cache.get('VENTANA_CHK')) { return; }
  cache.put('VENTANA_CHK', '1', 900);
  const ms = Ultimomensajeadminms();
  const horas = (Date.now() - ms) / 3600000;
  if (!ms || horas < 22 || horas >= 23.5) { return; }
  const clave = 'AVISO_VENTANA_' + ms;
  if (cache.get(clave)) { return; }
  cache.put(clave, '1', 21600);
  Enviarmensajewhatsapp(Obtenercredenciales().celularadmin, 'Hola, para que te sigan llegando por aquí los avisos de Hospedaje Nissi, respóndeme cualquier cosa, con un "ok" basta. Si no, en un par de horas empiezo a mandártelos al correo.');
  Registrarbitacora('WhatsApp', 'AvisoVentanaAdmin', `${horas.toFixed(1)} h desde el último mensaje del administrador`);
}

function Registrarestadoswhatsapp(estados) {
  estados.forEach(function(s) {
    if (s.status !== 'failed') { return; }
    const err = (s.errors && s.errors[0]) || {};
    Registrarbitacora('WhatsApp', `Fallo_${err.code || 'desconocido'}`, `${s.recipient_id || ''} · ${err.title || err.message || ''} · ${s.id || ''}`);
  });
}

function Reenviarmediawhatsapp(dest, tipo, mediaId, caption) {
  const media = { id: mediaId };
  if (caption && (tipo === 'image' || tipo === 'document')) { media.caption = caption; }
  const body = { messaging_product: 'whatsapp', to: Normalizaridwhatsapp(dest), type: tipo };
  body[tipo] = media;
  return Peticionwhatsapp(body, 'WhatsAppMedia');
}

function Guardarmapeomensajecanal(metaId, cel, codigo, dir) {
  if (!metaId) { return; }
  const c = Normalizaridwhatsapp(cel);
  if (c) { try { CacheService.getScriptCache().put('MC_' + metaId, c, 21600); } catch (er) {} }
  Encolarfila('Mensajescanal', [metaId, c, codigo || '', dir || 'cliente->admin', Formatearfechahora(new Date())]);
}

function Notificaradministradorwhatsapp(resumen) {
  const cred = Obtenercredenciales();
  if (cred.celularadmin) {
    Enviarmensajeinteligente(cred.celularadmin, resumen);
  }
}

function Enviartarjetaadminpendiente(celCliente, fila, conv, motivo, totalCola, etqTurno) {
  const cred = Obtenercredenciales(), cel = Normalizaridwhatsapp(celCliente);
  const cod = fila ? String(fila[0]) : (conv.codigoreserva || 'SIN-CODIGO'), nomRes = fila ? String(fila[2]) : '';
  const nom = (nomRes && nomRes !== 'Por confirmar') ? nomRes : (conv.nombre || 'Cliente');
  const cc = fila && fila[3] ? ` · C.C. ${fila[3]}` : '', hab = fila ? String(fila[5]).padStart(2, '0') : '--';
  const llegada = fila ? Normalizarfecha(fila[6]) : 'Por definir', pers = fila ? Number(fila[9] || 2) : (conv.personas || 2);
  const hora = fila ? String(fila[10] || 'Por confirmar') : 'Por confirmar', total = fila ? Number(fila[11] || 0) : 0;
  const obs = fila ? String(fila[23] || '').trim() : '', numCmd = (fila && Normalizarcelularcolombiano(fila[4])) || Formatearnumerocomando(cel);
  const titulo = motivo === 'efectivo' ? 'Pago en efectivo' : `Atención requerida (${motivo || conv.motivorequerimiento || 'Atención solicitada'})`;
  const pref = etqTurno || (totalCola > 1 ? `Turno 1 de ${totalCola} en espera · ` : '');
  const txt = `${pref}${titulo} · ${cod}\nCliente: ${nom}${cc} (${numCmd})\nHabitación: ${hab} · Personas: ${pers} · Llegada: ${llegada} ${hora}` +
    `${obs ? `\nDetalles: ${obs}` : ''}${conv.resumencontexto ? `\nResumen del chat: ${conv.resumencontexto}` : ''}\nMonto: $${total.toLocaleString('es-CO')} COP\n\n¿Comenzar atención con "${nom}"?\nResponde: SI (o escribe: abrir canal con ${numCmd})`;
  Guardarmapeomensajecanal(Enviarmensajeinteligente(cred.celularadmin, txt), cel, cod, 'sistema->admin');
}

function Buscarreservacanallista(hRes, codigo, cel) {
  const filas = hRes.getDataRange().getValues();
  for (let i = filas.length - 1; i >= 1; i--) {
    const est = String(filas[i][15]);
    if (!Esseguidorgrupo(filas[i]) && Coincidereservacliente(filas[i], codigo, cel) && (est === 'Apartada' || est === 'Verificando' || est === 'En canal')) {
      const lista = Indicesgrupo(filas, i);
      return {
        fila: filas[i], indice: i + 1,
        filas: lista.map(function(j) { return j + 1; }),
        habs: lista.map(function(j) { return String(filas[j][5]).padStart(2, '0'); }),
        resumen: lista.length > 1 ? Resumengrupo(filas, lista) : null
      };
    }
  }
  return { fila: null, indice: -1, filas: [], habs: [], resumen: null };
}

function Filatarjeta(busq) {
  if (!busq.fila || !busq.resumen) { return busq.fila; }
  const f = busq.fila.slice();
  f[5] = busq.resumen.detalle; f[9] = busq.resumen.personas; f[11] = busq.resumen.total;
  return f;
}

const Msgescalamiento = {
  capacidad: 'Listo, le paso tu cotización al administrador para que te deje apartadas las habitaciones. Quédate pendiente por aquí que ya se conecta contigo.',
  fechas: 'Listo, le paso tus fechas al administrador para que revise contigo qué se puede hacer. Quédate pendiente por aquí.',
  reclamo: 'Qué pena contigo por lo ocurrido. Ya le aviso al administrador para que te atienda personalmente, quédate pendiente por aquí.'
};

function Abrircanaladministrador(celCliente, codRes, motivo, detalle, resumenChat, personas) {
  const hRes = Obtenerhojareservas();
  const cel = Normalizaridwhatsapp(celCliente);
  const ahora = Formatearfechahora(new Date());
  const convPrev = Obtenerestadoconversacion(cel);
  const busq = Buscarreservacanallista(hRes, codRes, cel);
  const fila = busq.fila, idx = busq.indice;
  const cod = fila ? String(fila[0]) : (codRes || 'SIN-CODIGO');
  const nomRes = fila ? String(fila[2]) : '';
  const nom = (nomRes && nomRes !== 'Por confirmar') ? nomRes : (convPrev.nombre || 'Cliente');
  const obsPrev = fila ? String(fila[23] || '').trim() : '';

  if (idx > 0) {
    busq.filas.forEach(function(r) {
      Editarsegmentofila(hRes, r, 16, 9, function(s) {
        const obs = String(s[8] || '').trim();
        s[0] = 'En canal';
        if (motivo === 'efectivo') { s[3] = 'Efectivo'; }
        s[8] = Sanitizarcelda(obs ? `${obs} · En canal (${motivo})` : `En canal (${motivo})`, 120);
      });
    });
  }

  const motivoFin = detalle || motivo || 'Atención solicitada';
  const resumenFin = [resumenChat, obsPrev].filter(Boolean).join(' · ');
  const tel = fila ? Normalizarcelularcolombiano(fila[4]) : '';
  const apertura = (convPrev.modo === 'PendienteAdmin' && convPrev.aperturacanal) ? convPrev.aperturacanal : ahora;
  Actualizarconversacion(cel, { nombre: nom, modo: 'PendienteAdmin', codigoreserva: cod, aperturacanal: apertura, avisodemoracanal: '', ultimorecordatorioadmin: ahora, ultimorecordatoriocliente: ahora, motivorequerimiento: motivoFin, resumencontexto: resumenFin, telefonocontacto: tel || convPrev.telefonocontacto });

  const ocupado = Obtenercanalesabiertos('Canal').length > 0;
  const pend = Obtenercanalesabiertos('PendienteAdmin');
  const pos = pend.findIndex(function(c) { return c.celular === cel; });
  const turno = pos >= 0 ? pos + 1 : Math.max(1, pend.length);

  let msgCli = '';
  if (ocupado) {
    msgCli = motivo === 'efectivo'
      ? `Debido a que es pago en efectivo, necesitas atención con un administrador. En este momento está ocupado atendiendo a otro huésped; tienes el turno #${turno} en espera. Apenas termine le llegará el aviso para atenderte por este chat.`
      : (motivo === 'tiempo_correo' || motivo === 'comprobante'
        ? `Encontramos una anomalía al validar tu comprobante de pago, por lo cual te transferiré con un administrador. En este momento está ocupado atendiendo a otro huésped; tienes el turno #${turno} en espera y te atenderá apenas se desocupe.`
        : `En este momento el administrador está ocupado atendiendo a otro huésped. Tienes el turno #${turno} en espera; apenas finalice esa conversación le llegará el aviso para conectarse contigo por este mismo chat.`);
  } else {
    msgCli = motivo === 'efectivo'
      ? 'Debido a que es pago en efectivo, te voy a comunicar con un administrador. Por favor permanece en línea en el chat mientras se conecta contigo.'
      : (motivo === 'comprobante'
        ? 'Encontramos una anomalía al validar los datos de tu comprobante de pago, por lo cual te voy a transferir con un administrador para revisarlo contigo. Por favor permanece en línea en el chat.'
        : (motivo === 'tiempo_correo' ? 'Un administrador revisará tu comprobante en breve y se conectará por este medio. Por favor permanece en línea en el chat.' : (Msgescalamiento[motivo] || 'Perfecto, ya te comunico con el administrador, por favor espera en el chat.')));
    Enviartarjetaadminpendiente(cel, Filatarjeta(busq), { nombre: nom, codigoreserva: cod, resumen: resumenFin, resumencontexto: resumenFin, motivorequerimiento: motivoFin, personas: personas }, motivo, pend.length, turno > 1 ? `Turno #${turno} · ` : '');
  }
  Enviarmensajewhatsapp(cel, msgCli);
  Registrarbitacora('Canal', ocupado ? 'EnColaPorCanalOcupado' : 'Solicitaradmin', `${cod} (${motivo}) · Turno ${turno}`);
  return { exito: true, codigo: cod, modo: 'PendienteAdmin', turno: turno, adminocupado: ocupado, mensaje: ocupado ? `En espera por canal ocupado (turno #${turno}).` : 'Solicitud enviada al administrador.' };
}

const Catdirectas = ['reclamo', 'persona', 'pago', 'recibo'];
const Catvalidas = Catdirectas.concat(['capacidad', 'fechas', 'pregunta', 'descuento']);

function Rechazarescalamiento(msg) {
  return { exito: false, rechazado: true, mensaje: msg };
}

function Solicitaradministrador(cel, codRes, motivo, resumen, categoria, personas, alternativa, acepto) {
  const cat = Catvalidas.indexOf(String(categoria || '').toLowerCase()) >= 0 ? String(categoria).toLowerCase() : 'persona';
  const n = parseInt(personas || 0, 10);
  if (cat === 'capacidad' && n > 0 && n <= 3) {
    return Rechazarescalamiento(`Con ${n} personas no hace falta el administrador: usa Consultardisponibilidad y ofrece las habitaciones libres.`);
  }
  if (Catdirectas.indexOf(cat) < 0) {
    const propuso = (cat === 'capacidad' || cat === 'fechas') ? Boolean(CacheService.getScriptCache().get('ALT_' + Normalizaridwhatsapp(cel))) : true;
    if (!propuso) { return Rechazarescalamiento('Primero ejecuta Sugeriralternativas y muéstrale las opciones al cliente.'); }
    if (acepto !== true) { return Rechazarescalamiento('Pregúntale primero si quiere que lo comuniques con el administrador y espera su respuesta.'); }
  }
  const res = [resumen, alternativa ? `Opción elegida: ${alternativa}` : '', n > 0 ? `Personas: ${n}` : ''].filter(Boolean).join(' · ');
  return Abrircanaladministrador(cel, codRes, cat, motivo || 'Solicitud de hablar con una persona', res, n > 0 ? n : 0);
}

function Procesarmensajeclienteencanal(celCliente, msg) {
  const cred = Obtenercredenciales();
  const cel = Normalizaridwhatsapp(celCliente);
  const conv = Obtenerestadoconversacion(cel);
  const patch = { ultimomensajecliente: Formatearfechahora(new Date()) };
  if (conv.modo === 'PendienteAdmin') {
    const extra = (msg.type === 'text' && msg.text && msg.text.body) ? msg.text.body.trim() : `[Adjunto: ${msg.type || 'archivo'}]`;
    patch.resumencontexto = conv.resumencontexto ? `${conv.resumencontexto} | Cliente: ${extra}`.slice(-400) : `Cliente: ${extra}`;
    Actualizarconversacion(cel, patch);
    const ocupado = Obtenercanalesabiertos('Canal').length > 0;
    const pend = Obtenercanalesabiertos('PendienteAdmin');
    const idx = pend.findIndex(function(c) { return c.celular === cel; });
    const turno = idx >= 0 ? idx + 1 : 1;
    if (ocupado) {
      Enviarmensajewhatsapp(cel, `El administrador sigue atendiendo a otro huésped (tienes el turno #${turno} en espera). Guardé tu mensaje para mostrárselo apenas se desocupe.`);
      return;
    }
    if (msg.type === 'text' && msg.text && msg.text.body) {
      Guardarmapeomensajecanal(Enviarmensajewhatsapp(cred.celularadmin, `[En espera] ${conv.nombre || 'Cliente'} (${conv.codigoreserva || Formatearnumerocomando(cel)}) escribió: "${extra}"\nResponde SI para iniciar la atención.`), cel, conv.codigoreserva, 'cliente->admin');
    }
    Enviarmensajewhatsapp(cel, 'Estamos buscando a un administrador disponible para atenderte, por favor permanece en línea en el chat.');
    return;
  }
  Actualizarconversacion(cel, patch);
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('CANAL_ACTIVO_ADMIN') || Obtenercanalesabiertos('Canal').length <= 1) {
    props.setProperty('CANAL_ACTIVO_ADMIN', cel);
  }
  const tag = `${conv.nombre || 'Cliente'} (${conv.codigoreserva || 'Canal'}):`;
  let fwdId = '';
  if (msg.type === 'text' && msg.text) { fwdId = Enviarmensajewhatsapp(cred.celularadmin, `${tag} ${msg.text.body}`); }
  else if (msg.type === 'image' && msg.image) { fwdId = Reenviarmediawhatsapp(cred.celularadmin, 'image', msg.image.id, `${tag} [Imagen]`); }
  else if ((msg.type === 'audio' || msg.type === 'voice') && (msg.audio || msg.voice)) { Enviarmensajewhatsapp(cred.celularadmin, `${tag} [Audio adjunto]`); fwdId = Reenviarmediawhatsapp(cred.celularadmin, 'audio', (msg.audio || msg.voice).id, ''); }
  else if (msg.type === 'document' && msg.document) { fwdId = Reenviarmediawhatsapp(cred.celularadmin, 'document', msg.document.id, `${tag} [Documento]`); }
  Guardarmapeomensajecanal(fwdId, cel, conv.codigoreserva, 'cliente->admin');
}

function Normalizarcomandoadmin(txt) { return String(txt || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim(); }

function Leertablacanales() {
  if (_Memo.convtabla) { return _Memo.convtabla; }
  const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Conversaciones');
  if (!hoja || hoja.getLastRow() < 2) { return []; }
  return _Memo.convtabla = hoja.getRange(2, 1, hoja.getLastRow() - 1, 8).getValues().map(function(f, idx) {
    const ms = f[6] ? new Date(f[6]).getTime() : 0;
    return { celular: Normalizaridwhatsapp(f[0]), nombre: String(f[1] || 'Cliente'), modo: String(f[2]), codigo: String(f[3] || ''), aperturams: isNaN(ms) ? 0 : ms, avisodemora: String(f[7] || ''), orden: idx };
  });
}

function Obtenercanalesabiertos(filtro) {
  const lista = Leertablacanales().filter(function(c) {
    return filtro ? c.modo === filtro : (c.modo === 'Canal' || c.modo === 'PendienteAdmin');
  });
  if (filtro === 'PendienteAdmin') {
    lista.sort(function(a, b) { return (a.aperturams - b.aperturams) || (a.orden - b.orden); });
  }
  return lista;
}

function Buscarcitalistacanal(idCita, lista) {
  if (!idCita) { return ''; }
  const enCache = CacheService.getScriptCache().get('MC_' + idCita);
  if (enCache && lista.some(function(c) { return c.celular === enCache; })) { return enCache; }
  const hMsg = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Mensajescanal');
  const ult = hMsg ? hMsg.getLastRow() : 0;
  if (ult < 2) { return ''; }
  const desde = Math.max(2, ult - 299);
  const filas = hMsg.getRange(desde, 1, ult - desde + 1, 2).getValues();
  for (let i = filas.length - 1; i >= 0; i--) {
    const cel = Normalizaridwhatsapp(filas[i][1]);
    if (String(filas[i][0]) === String(idCita) && lista.some(function(c) { return c.celular === cel; })) { return cel; }
  }
  return '';
}

function Resolverclientedestinoadmin(msg, filtro) {
  const idCita = msg && msg.context && msg.context.id;
  const lista = Obtenercanalesabiertos(filtro);
  const porCita = Buscarcitalistacanal(idCita, lista);
  if (porCita) { return porCita; }
  if (lista.length === 1) { return lista[0].celular; }
  if (filtro === 'PendienteAdmin') { return lista.length ? lista[0].celular : ''; }
  const activo = PropertiesService.getScriptProperties().getProperty('CANAL_ACTIVO_ADMIN');
  return (activo && lista.some(function(c) { return c.celular === activo; })) ? activo : (lista.length ? lista[0].celular : '');
}

function Notificarsiguienteturnoadmin() {
  if (Obtenercanalesabiertos('Canal').length > 0) { return; }
  const libro = SpreadsheetApp.getActiveSpreadsheet();
  const hConv = libro.getSheetByName('Conversaciones');
  const cred = Obtenercredenciales();
  const hRes = Obtenerhojareservas();
  if (hConv && hConv.getLastRow() >= 2) {
    const nCols = Math.min(Math.max(hConv.getLastColumn(), 13), 14);
    const filas = hConv.getRange(2, 1, hConv.getLastRow() - 1, nCols).getValues();
    const marcar = [];
    try {
      filas.forEach(function(f, i) {
        if (String(f[2]) === 'PendienteContacto' && String(f[7]) === 'PENDIENTE_AVISO_ADMIN') {
          const cel = Normalizaridwhatsapp(f[0]), numCmd = Formatearnumerocomando(cel);
          const msgId = Enviarmensajeinteligente(cred.celularadmin, `Espera vencida mientras atendías el canal anterior (${f[3] || 'Chat'}):\nCliente: ${f[1] || 'Cliente'} (${numCmd})\nResumen: ${f[12] || f[11] || 'Solicitó atención'}\nPara contactarlo, escribe: abrir canal con ${numCmd}`);
          Guardarmapeomensajecanal(msgId, cel, String(f[3] || ''), 'sistema->admin');
          marcar.push('H' + (i + 2));
        }
      });
    } finally {
      if (marcar.length) {
        Conbloqueo(function() { hConv.getRangeList(marcar).setValue('TIMEOUT_15M'); }); // Timeout 15m notificado
        _Memo.convtabla = null;
        _Memo.conv = null;
      }
    }
  }
  const pend = Obtenercanalesabiertos('PendienteAdmin');
  if (!pend.length) { return; }
  const sig = pend[0], conv = Obtenerestadoconversacion(sig.celular);
  const busq = Buscarreservacanallista(hRes, conv.codigoreserva, sig.celular);
  const ahoraMs = Date.now(), ahoraTxt = Formatearfechahora(new Date(ahoraMs));
  const limEspera = Number(Leerconfiguracionhoja().MINUTOSESPERAADMIN || 15);
  const minApertura = ahoraMs - Math.max(limEspera - 5, 1) * 60000; // Margen min 5m al promover siguiente en cola
  const apertura = (!sig.aperturams || sig.aperturams < minApertura) ? Formatearfechahora(new Date(minApertura)) : conv.aperturacanal;
  Actualizarconversacion(sig.celular, { ultimorecordatorioadmin: ahoraTxt, aperturacanal: apertura });
  Enviartarjetaadminpendiente(sig.celular, Filatarjeta(busq), conv, '', pend.length, 'Siguiente en turno · ');
}

function Procesarmensajeadministrador(msg) {
  const cred = Obtenercredenciales();
  const raw = (msg.type === 'text' && msg.text && msg.text.body) ? msg.text.body.trim() : '';
  const cmd = Normalizarcomandoadmin(raw);
  const mHab = cmd.match(/^habilitar\s+(?:la\s+)?habitacion\s+(\d{1,2})$/);
  if (mHab) {
    const hab = String(mHab[1]).padStart(2, '0');
    if (!Eshabitacionhabilitada(hab)) { return Enviarmensajewhatsapp(cred.celularadmin, `La habitación ${hab} no está habilitada para operación (solo 01, 02, 04, 05 y 06).`); }
    const res = Gestionarlimpiezahabitacion(hab, true);
    return Enviarmensajewhatsapp(cred.celularadmin, res.exito ? `¡Listo! La habitación ${hab} quedó habilitada como Disponible. Ya puedo volver a ofrecerla y detuve los avisos de limpieza.` : (res.mensaje || `No se pudo habilitar la habitación ${hab}.`));
  }
  if (cmd === 'canales') {
    const pend = Obtenercanalesabiertos('PendienteAdmin'), activos = Obtenercanalesabiertos('Canal');
    if (!pend.length && !activos.length) { return Enviarmensajewhatsapp(cred.celularadmin, 'No hay canales abiertos ni pendientes en este momento.'); }
    const lista = activos.map(function(c) { return `- ${c.codigo}: ${c.nombre} (${Formatearnumerocomando(c.celular)}) · En chat`; })
      .concat(pend.map(function(c, i) { return `- ${c.codigo}: ${c.nombre} (${Formatearnumerocomando(c.celular)}) · Turno #${i + 1} en espera`; })).join('\n');
    return Enviarmensajewhatsapp(cred.celularadmin, `Canales (${activos.length + pend.length}):\n${lista}`);
  }
  const mAbrir = raw.replace(/^-\s*/, '').match(/^abrir\s+canal\s+con\s+(.+)$/i);
  if (mAbrir) {
    const cel = Buscaridclientepornumero(mAbrir[1]);
    if (!cel) { return Enviarmensajewhatsapp(cred.celularadmin, 'Indica un número válido, por ejemplo: abrir canal con 3209014142'); }
    const ahora = Formatearfechahora(new Date()), numCmd = Formatearnumerocomando(cel);
    Actualizarconversacion(cel, { modo: 'Canal', aperturacanal: ahora, ultimomensajeadmin: ahora, avisodemoracanal: '' });
    PropertiesService.getScriptProperties().setProperty('CANAL_ACTIVO_ADMIN', cel);
    Enviarmensajewhatsapp(cred.celularadmin, `Canal con el cliente ${numCmd} establecido. Todo lo que escribas será redirigido directamente.\n\nComandos de cierre:\n- reserva confirmada finalizar\n- reserva rechazada finalizar`);
    Enviarmensajewhatsapp(cel, '¡Hola! Un administrador de Hospedaje Nissi se acaba de conectar a este chat para atender tu solicitud directamente.');
    return Registrarbitacora('Canal', 'AdminAbrioCanalManual', `Admin abrió canal manual con ${cel}`);
  }
  const activos = Obtenercanalesabiertos('Canal'), idCita = msg && msg.context && msg.context.id;
  const citaPend = idCita ? Buscarcitalistacanal(idCita, Obtenercanalesabiertos('PendienteAdmin')) : '';
  if (cmd === 'si' && (activos.length === 0 || citaPend)) {
    const cel = citaPend || Resolverclientedestinoadmin(msg, 'PendienteAdmin');
    if (!cel) { return Enviarmensajewhatsapp(cred.celularadmin, 'No hay ningún cliente pendiente por iniciar atención. Escribe "canales" para verificar.'); }
    const conv = Obtenerestadoconversacion(cel), ahora = Formatearfechahora(new Date());
    Actualizarconversacion(cel, { modo: 'Canal', aperturacanal: ahora, ultimomensajeadmin: ahora, avisodemoracanal: '' });
    PropertiesService.getScriptProperties().setProperty('CANAL_ACTIVO_ADMIN', cel);
    Enviarmensajewhatsapp(cred.celularadmin, `Hablando con "${conv.nombre || 'Cliente'}" (${conv.codigoreserva || 'Canal'}). Todo lo que escribas le llegará directo.\nComandos de cierre:\n- reserva confirmada finalizar\n- reserva rechazada finalizar`);
    Enviarmensajewhatsapp(cel, '¡Listo! Un administrador de Hospedaje Nissi ya se conectó y a partir de este momento te atiende directamente por este mismo chat.');
    return Registrarbitacora('Canal', 'AdminAceptoCanal', `Admin inició atención con ${conv.codigoreserva}`);
  }
  const mCod = raw.match(/^#(NS-[A-Z0-9]+)$/i);
  if (mCod) {
    const cod = mCod[1].toUpperCase(), enc = Obtenercanalesabiertos().find(function(c) { return c.codigo.toUpperCase() === cod; });
    if (!enc) { return Enviarmensajewhatsapp(cred.celularadmin, `No se encontró un canal con el código ${cod}.`); }
    PropertiesService.getScriptProperties().setProperty('CANAL_ACTIVO_ADMIN', enc.celular);
    return Enviarmensajewhatsapp(cred.celularadmin, `Cliente activo cambiado a ${enc.nombre} (${enc.codigo}).`);
  }
  const dest = Resolverclientedestinoadmin(msg, 'Canal');
  if (!dest) {
    const pend = Obtenercanalesabiertos('PendienteAdmin');
    if (pend.length) { const p = pend[0]; return Enviarmensajewhatsapp(cred.celularadmin, `Tienes pendiente atender a "${p.nombre}" (${p.codigo}, Turno #1). Responde SI para iniciar.`); }
    return Enviarmensajewhatsapp(cred.celularadmin, 'No hay ningún canal abierto activo. Escribe "canales" para verificar.');
  }
  if (cmd === 'reserva confirmada finalizar') { return Cerrarcanalyactualizarreserva(dest, true, 'administrador'); }
  if (cmd === 'reserva rechazada finalizar') { return Cerrarcanalyactualizarreserva(dest, false, 'administrador'); }
  PropertiesService.getScriptProperties().setProperty('CANAL_ACTIVO_ADMIN', dest);
  Actualizarconversacion(dest, { ultimomensajeadmin: Formatearfechahora(new Date()) });
  if (msg.type === 'text' && raw) { Enviarmensajewhatsapp(dest, raw); }
  else if (msg.type === 'image' && msg.image) { Reenviarmediawhatsapp(dest, 'image', msg.image.id, ''); }
  else if ((msg.type === 'audio' || msg.type === 'voice') && (msg.audio || msg.voice)) { Reenviarmediawhatsapp(dest, 'audio', (msg.audio || msg.voice).id, ''); }
  else if (msg.type === 'document' && msg.document) { Reenviarmediawhatsapp(dest, 'document', msg.document.id, ''); }
}

function Cerrarcanalyactualizarreserva(celCliente, confirmar, origen) {
  const libro = SpreadsheetApp.getActiveSpreadsheet(), hRes = Obtenerhojareservas(), hHab = libro.getSheetByName('Habitaciones');
  const cred = Obtenercredenciales(), conv = Obtenerestadoconversacion(celCliente);
  const busq = Buscarreservacanallista(hRes, conv.codigoreserva, conv.celular), fila = busq.fila, idx = busq.indice, res = busq.resumen;
  const cod = fila ? String(fila[0]) : (conv.codigoreserva || 'NS-0000'), nom = fila ? String(fila[2]) : (conv.nombre || 'Viajero');
  const cc = fila ? String(fila[3] || '') : '';
  const hab = fila ? String(fila[5]).padStart(2, '0') : '01', llegada = fila ? Normalizarfecha(fila[6]) : '', salida = fila ? Normalizarfecha(fila[7]) : '';
  const hora = fila ? String(fila[10] || 'Por confirmar') : 'Por confirmar', total = res ? res.total : (fila ? Number(fila[11] || 0) : 0);

  if (confirmar && idx > 0) {
    busq.filas.forEach(function(r, k) {
      Editarsegmentofila(hRes, r, 15, 10, function(s) { s[0] = s[0] || 'Efectivo'; s[1] = 'Confirmada'; s[9] = 'Confirmada por el administrador en canal'; });
      Cambiarocupacionhabitacion(hHab, busq.habs[k], 'Ocupada');
    });
    const hOut = Formatearhoradoce(Number(Leerconfiguracionhoja().HORACHECKOUT || 11));
    Notificarreservaconfirmada({
      codigo: cod, habitacion: hab, detallehabs: res ? res.detalle : '', canal: String(fila[16] || 'WhatsApp'), nombre: nom, cedula: cc,
      celular: Obtenercelularlegiblereserva(fila), idwhatsapp: conv.celular, llegada: llegada, salida: salida,
      noches: Number(fila[8] || 1), personas: res ? res.personas : Number(fila[9] || 1), horallegada: hora, horasalida: String(fila[24] || hOut), total: total, pagado: Number(fila[12] || 0),
      entidad: fila[14] || 'Efectivo', referencia: 'Confirmada en canal privado', observaciones: String(fila[23] || ''),
      mensajecliente: `El administrador ha confirmado tu reserva ${cod} en Hospedaje Nissi.\n${res ? res.detalle : `Habitación ${hab}`} · ${llegada} al ${salida} · Llegada ${hora} · Check-out ${hOut} · Total $${total.toLocaleString('es-CO')} COP.`
    });
  } else if (idx > 0) {
    busq.filas.forEach(function(r, k) {
      hRes.getRange(r, 16).setValue('Rechazada'); hRes.getRange(r, 24).setValue(`Cerrada sin confirmar (${origen || 'admin'})`);
      Cambiarocupacionhabitacion(hHab, busq.habs[k], 'Disponible');
    });
    Enviarmensajeinteligente(conv.celular, 'Tu reserva no ha sido confirmada en esta ocasión, pero puedes seguir contando con Hospedaje Nissi. Cuando quieras, vuelve a escribirnos por este mismo chat.');
    if (typeof Notificaresperahabitacion === 'function') { busq.habs.forEach(function(h) { Notificaresperahabitacion(h); }); }
  }
  Actualizarconversacion(conv.celular, { modo: 'IA', aperturacanal: '', avisodemoracanal: '' });
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('CANAL_ACTIVO_ADMIN') === conv.celular) { props.deleteProperty('CANAL_ACTIVO_ADMIN'); }
  Enviarmensajewhatsapp(cred.celularadmin, `Canal ${cod} cerrado: reserva ${confirmar ? 'confirmada' : 'rechazada'}. En espera: ${Obtenercanalesabiertos('PendienteAdmin').length}.`);
  Registrarbitacora('Canal', 'Cerrarcanal', `${cod} -> ${confirmar ? 'Confirmada' : 'Rechazada'}`);
  Notificarsiguienteturnoadmin();
}
