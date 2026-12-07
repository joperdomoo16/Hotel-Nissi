// servidor-reservas.js - apartados, cupos libres y datos del huesped
// Servidor en Google Apps Script para Hospedaje Nissi: Base de Datos Google Sheets, Apartados e Inventario

const Parametrosistema = {
  modeloia: 'gemini-3.5-flash-lite',
  urlgemini: 'https://generativelanguage.googleapis.com/v1beta/interactions',
  versionapi: '2026-05-20',
  horacheckout: 11,
  horainformediario: 19,
  zonahoraria: 'America/Bogota'
};

function Sanitizarcelda(Valor, Maximo) {
  let Limpio = String(Valor == null ? '' : Valor).replace(/[<>]/g, '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, Maximo || 120);
  return /^[=+\-@]/.test(Limpio) ? "'" + Limpio : Limpio;
}

function Normalizaridwhatsapp(Valor) {
  const Crudo = String(Valor == null ? '' : Valor).trim();
  if (!Crudo) { return ''; }
  return /[A-Za-z]/.test(Crudo) ? Crudo : Crudo.replace(/\D/g, '');
}

function Escaparhtmlservidor(Texto) {
  return String(Texto == null ? '' : Texto).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function Formatearfechahora(Fecha) {
  return Utilities.formatDate(Fecha || new Date(), Parametrosistema.zonahoraria, 'yyyy-MM-dd HH:mm:ss');
}

var _Memo = {};

function Obtenercredenciales() {
  if (_Memo.cred) { return _Memo.cred; }
  const Propiedades = PropertiesService.getScriptProperties().getProperties();
  const Confighoja = Leerconfiguracionhoja();
  let Adminlimpio = String(Confighoja.CELULARADMIN || Propiedades.CELULARADMIN || '573123639298').replace(/\D/g, '');
  if (Adminlimpio.length === 10 && Adminlimpio.indexOf('3') === 0) { Adminlimpio = '57' + Adminlimpio; }
  return _Memo.cred = {
    clavegemini: String(Propiedades.CLAVEGEMINI || '').trim(),
    tokenwhatsapp: String(Propiedades.TOKENWHATSAPP || '').trim(),
    idtelefonowhatsapp: String(Propiedades.IDTELEFONOWHATSAPP || '').trim(),
    tokenverificacion: String(Propiedades.TOKENVERIFICACION || '').trim(),
    llavewebhook: String(Propiedades.LLAVEWEBHOOK || '').trim(),
    celularadmin: Adminlimpio,
    correoadmin: Propiedades.CORREOADMIN || Session.getActiveUser().getEmail(),
    clavefirebase: String(Propiedades.CLAVEFIREBASE || '').trim()
  };
}

function Leerconfiguracionhoja() {
  if (_Memo.config) { return _Memo.config; }
  const Cache = CacheService.getScriptCache();
  const Guardado = Cache.get('CFG_HOJA_V1');
  if (Guardado) {
    try { return _Memo.config = JSON.parse(Guardado); } catch (Errorcache) {}
  }
  const Mapa = {
    PAGOMINIMOPORCENTAJE: 100, MINUTOSAPARTADO: 30, MINUTOSESPERACORREO: 20,
    MINUTOSRECORDATORIOCLIENTE: 3, MINUTOSESPERAADMIN: 15, MINUTOSRECORDATORIOCANAL: 5,
    MINUTOSINACTIVIDADCANAL: 15, MINUTOSCIERREPOSTCANAL: 15, MINUTOSAVISOCANAL: 15,
    MINUTOSCIERREAUTO: 120, CELULARADMIN: '573123639298', MODOSOMBRA: 'NO',
    TARIFA1PERSONA: 55000, TARIFA2PERSONASCAMACOMPARTIDA: 70000, TARIFA2PERSONASCAMASSEPARADAS: 90000,
    TARIFA3PERSONAS: 110000, VALORHORAADICIONAL: 10000, HORACHECKOUT: 11, MINUTOSRECORDATORIOLIMPIEZA: 20,
    CUENTANEQUI: 'Nequi: 3126609214 a nombre de Justa Emilia Murgas Arias',
    NUMERONEQUIDESTINO: '3126609214', TITULARNEQUIDESTINO: 'Justa Emilia Murgas Arias',
    REMITENTESBANCOS: 'nequi.com.co,nequi.com,notificacionesnequi.com,bancolombia.com.co,notificacionesbancolombia.com'
  };
  try {
    const Libro = SpreadsheetApp.getActiveSpreadsheet();
    const Hoja = Libro && Libro.getSheetByName('Configuracion');
    if (!Hoja || Hoja.getLastRow() < 2) { return Mapa; }
    Hoja.getRange(2, 1, Hoja.getLastRow() - 1, 2).getValues().forEach(function(Fila) {
      const Clave = String(Fila[0] || '').trim().toUpperCase();
      const Valor = String(Fila[1] == null ? '' : Fila[1]).trim();
      if (Clave && Valor !== '') {
        Mapa[Clave] = isNaN(Number(Valor)) || Clave === 'CELULARADMIN' ? Valor : Number(Valor);
      }
    });
    Cache.put('CFG_HOJA_V1', JSON.stringify(Mapa), 120);
    return _Memo.config = Mapa;
  } catch (Errorconfig) {}
  return Mapa;
}

function onEdit(Evento) {
  if (Evento && Evento.range && Evento.range.getSheet().getName() === 'Configuracion') {
    CacheService.getScriptCache().remove('CFG_HOJA_V1');
  }
}

var _Cola = {};
var _Enlote = false;

function Obtenerhojacola(Libro, Nombre) {
  let Hoja = Libro.getSheetByName(Nombre);
  if (!Hoja && Nombre === 'Registro') {
    Hoja = Libro.insertSheet('Registro');
    Hoja.appendRow(['Fechahora', 'Modulo', 'Accion', 'Detalle']);
  }
  return Hoja;
}

function Encolarfila(Nombre, Fila) {
  if (!_Enlote) {
    const Hoja = Obtenerhojacola(SpreadsheetApp.getActiveSpreadsheet(), Nombre);
    if (Hoja) { Hoja.appendRow(Fila); }
    return;
  }
  (_Cola[Nombre] = _Cola[Nombre] || []).push(Fila);
}

function Vaciarcolas() {
  const Lotes = _Cola;
  _Cola = {};
  _Enlote = false;
  const Nombres = Object.keys(Lotes);
  if (!Nombres.length) { return; }
  const Candado = LockService.getScriptLock();
  try { Candado.waitLock(5000); } catch (El) {}
  try {
    const Libro = SpreadsheetApp.getActiveSpreadsheet();
    Nombres.forEach(function(Nom) {
      const Lote = Lotes[Nom], Hoja = Obtenerhojacola(Libro, Nom);
      if (!Hoja || !Lote.length) { return; }
      try {
        const Ini = Hoja.getLastRow() + 1, Falta = Ini + Lote.length - 1 - Hoja.getMaxRows();
        if (Falta > 0) { Hoja.insertRowsAfter(Hoja.getMaxRows(), Falta); }
        Hoja.getRange(Ini, 1, Lote.length, Lote[0].length).setValues(Lote);
      } catch (Errorlote) {
        Lote.forEach(function(F) { Hoja.appendRow(F); });
      }
    });
  } catch (Errorcola) {
  } finally {
    try { SpreadsheetApp.flush(); } catch (Ef) {}
    try { Candado.releaseLock(); } catch (Er) {}
  }
}

function Registrarbitacora(Modulo, Accion, Detalle) {
  try {
    Encolarfila('Registro', [
      Formatearfechahora(new Date()), Sanitizarcelda(Modulo, 40), Sanitizarcelda(Accion, 80),
      Sanitizarcelda(typeof Detalle === 'string' ? Detalle : JSON.stringify(Detalle), 500)
    ]);
  } catch (Errorbitacora) {}
}

function Programarrelojesautomaticos() {
  ScriptApp.getProjectTriggers().forEach(function(Disparador) { ScriptApp.deleteTrigger(Disparador); });
  ScriptApp.newTrigger('Revisarcanales').timeBased().everyMinutes(1).create();
  ScriptApp.newTrigger('Revisarapartados').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('Leercorreospago').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('Liberarhabitacionesvencidas').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('Enviarrecordatoriocheckout').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('Enviarinformecorreodiario').timeBased().everyDays(1).atHour(Parametrosistema.horainformediario).create();
}

function Reservaestabloqueando(Filareserva, Ahorams) {
  const Estado = String(Filareserva[15] || '').trim();
  if (Estado === 'Confirmada' || Estado === 'Verificando' || Estado === 'En canal') { return true; }
  if (Estado === 'Apartada') {
    if (!Filareserva[17]) { return true; }
    const Vencems = new Date(Filareserva[17]).getTime();
    return isNaN(Vencems) || Vencems > (Ahorams || Date.now());
  }
  return false;
}

function Leerbasedisponibilidad() {
  const Hojahab = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Habitaciones');
  return {
    hab: Hojahab.getDataRange().getValues().slice(1),
    res: Obtenerhojareservas().getDataRange().getValues().slice(1)
  };
}

function Consultardisponibilidad(Fechallegada, Fechasalida, Cantidadhuespedes, Camasseparadas, Base) {
  const Huespedesminimos = parseInt(Cantidadhuespedes || 1, 10);
  if (Huespedesminimos > 3) {
    return { fechallegada: Fechallegada || 'hoy', fechasalida: Fechasalida || 'por definir', requiereadmin: true, disponibles: [], todas: [], mensaje: 'Para 4 o más personas no consultes habitación por habitación: usa Sugeriralternativas y ofrece las opciones de distribución.' };
  }
  const Datos = Base || Leerbasedisponibilidad();
  const Filashabitaciones = Datos.hab;
  const Filasreservas = Datos.res;

  const Llegadasolicitada = Fechallegada ? new Date(Fechallegada) : null;
  const Salidasolicitada = Fechasalida ? new Date(Fechasalida) : null;

  const Ahorams = Date.now();
  const Habitacionesocupadasenrango = {};
  const Habitacionesenproceso = {};

  Filasreservas.forEach(function(Filareserva) {
    if (Reservaestabloqueando(Filareserva, Ahorams)) {
      const Numerohab = String(Filareserva[5]).padStart(2, '0');
      const Estado = String(Filareserva[15] || '').trim();
      if (Estado === 'Apartada' || Estado === 'Verificando' || Estado === 'En canal') {
        Habitacionesenproceso[Numerohab] = Estado;
      }
      if (Llegadasolicitada && Salidasolicitada) {
        const Llegadaexistente = new Date(Filareserva[6]);
        const Salidaexistente = new Date(Filareserva[7]);
        if (Llegadasolicitada < Salidaexistente && Salidasolicitada > Llegadaexistente) {
          Habitacionesocupadasenrango[Numerohab] = Estado;
        }
      }
    }
  });

  const Config = Leerconfiguracionhoja();
  const Listadodisponibles = [];
  const Listadogeneral = [];

  Filashabitaciones.forEach(function(Filahab) {
    const Numerohab = String(Filahab[0]).padStart(2, '0');
    const Tipohab = String(Filahab[1]);
    const Capacidadtexto = String(Filahab[2]);
    const Maxhuespedes = parseInt(Filahab[3], 10);
    const Estadopestana = String(Filahab[5]);
    const Camastexto = String(Filahab[7] || '');
    const Comodidades = String(Filahab[9] || 'Aire acondicionado, Wi-Fi, TV, parqueadero');
    const Enmantenimiento = Numerohab === '03' || Estadopestana === 'Mantenimiento';
    const Enlimpieza = !Enmantenimiento && (Estadopestana === 'Limpieza' || Estadopestana === 'Pendiente de limpieza');

    const Estadorango = Habitacionesocupadasenrango[Numerohab] || '';
    const Estadoproceso = Habitacionesenproceso[Numerohab] || '';
    const Ocupadahoy = !Llegadasolicitada && Estadopestana === 'Ocupada';
    const Ocupadaconfirmada = Ocupadahoy || Estadorango === 'Confirmada';
    const Enapartado = !Enmantenimiento && !Enlimpieza && !Ocupadaconfirmada && Boolean(Estadoproceso || (Estadorango && Estadorango !== 'Confirmada'));
    const Disponible = !Enmantenimiento && !Enlimpieza && !Ocupadaconfirmada && !Enapartado && Maxhuespedes >= Huespedesminimos;
    const Estadomostrar = Enmantenimiento ? 'Mantenimiento' : (Enlimpieza ? 'Limpieza' : (Ocupadaconfirmada ? 'Ocupada' : (Enapartado ? 'Apartada' : 'Disponible')));

    const Tarifaobj = Calculartarifanoche(Huespedesminimos, Camasseparadas, Numerohab);
    const Objetoestado = {
      numero: Numerohab, tipo: Tipohab, capacidad: Capacidadtexto, huespedesmaximos: Maxhuespedes,
      camas: Camastexto, comodidades: Comodidades, admitecamasseparadas: Habitacionadmitecamasseparadas(Numerohab),
      tarifanoche: Tarifaobj.tarifanoche || Number(Config.TARIFA1PERSONA || 55000),
      tarifacamacompartida: Number(Config.TARIFA2PERSONASCAMACOMPARTIDA || 70000),
      tarifacamasseparadas: Number(Config.TARIFA2PERSONASCAMASSEPARADAS || 90000),
      estadoactual: Estadomostrar, disponible: Disponible
    };
    Listadogeneral.push(Objetoestado);
    if (Disponible) { Listadodisponibles.push(Objetoestado); }
  });

  return { fechallegada: Fechallegada || 'hoy', fechasalida: Fechasalida || 'por definir', disponibles: Listadodisponibles, todas: Listadogeneral };
}

function Tomarcandado() {
  const Candado = LockService.getScriptLock();
  if (Candado.hasLock()) { return { propio: false, candado: Candado }; }
  return Candado.tryLock(15000) ? { propio: true, candado: Candado } : null;
}

function Soltarcandado(C) {
  if (!C || !C.propio) { return; }
  try { SpreadsheetApp.flush(); } catch (Ef) {}
  try { C.candado.releaseLock(); } catch (Er) {}
}

const Msgocupado = { exito: false, ocupado: true, mensaje: 'En este momento estamos registrando otra reserva. Intenta de nuevo en unos segundos.' };

function Habitacionocupadaporotro(Filas, J, Excluir) {
  const F = Filas[J], Hab = String(F[5]).padStart(2, '0'), L = new Date(F[6]), S = new Date(F[7]), Ahora = Date.now();
  return Filas.some(function(O, K) {
    return K > 0 && K !== J && Excluir.indexOf(K) < 0 && String(O[5]).padStart(2, '0') === Hab &&
      Reservaestabloqueando(O, Ahora) && L < new Date(O[7]) && S > new Date(O[6]);
  });
}

function Apartarhabitacion(Celularcliente, Numerohabitacion, Fechallegada, Fechasalida, Cantidadhuespedes, Canalorigen, Camasseparadas) {
  const Bloq = Tomarcandado();
  if (!Bloq) { return Msgocupado; }
  try {
    const Libro = SpreadsheetApp.getActiveSpreadsheet();
    const Hojareservas = Obtenerhojareservas();
    const Hojahabitaciones = Libro.getSheetByName('Habitaciones');
    const Config = Leerconfiguracionhoja();
    const Numerohab = String(Numerohabitacion || '').padStart(2, '0');
    const Celularlimpio = Normalizaridwhatsapp(Celularcliente);
    const Personas = parseInt(Cantidadhuespedes, 10);
    if (!Numerohabitacion || !Eshabitacionhabilitada(Numerohab)) {
      return { exito: false, mensaje: 'Indica el número exacto de habitación elegida por el cliente (01, 02, 04, 05 o 06).' };
    }
    if (!(Personas >= 1) || !Esfechaisovalida(Fechallegada) || !Esfechaisovalida(Fechasalida) || Fechasalida <= Fechallegada) {
      return { exito: false, mensaje: 'Se requiere cantidad exacta de personas y fechas válidas de llegada y salida para apartar.' };
    }

    if (Personas > 3) {
      return { exito: false, requiereadmin: true, mensaje: 'Una habitación admite máximo 3 personas. Para 4 o más usa Sugeriralternativas y luego Apartaropcion con la opción que acepte el cliente.' };
    }
    if (Celularlimpio) { Liberarapartadosprevioscliente(Hojareservas, Hojahabitaciones, Celularlimpio); }

    const Disponibilidad = Consultardisponibilidad(Fechallegada, Fechasalida, Personas, Camasseparadas);
    const Hablibre = Disponibilidad.disponibles.find(function(H) { return H.numero === Numerohab; });
    if (!Hablibre) {
      const Habestado = Disponibilidad.todas.find(function(H) { return H.numero === Numerohab; });
      const Otras = Disponibilidad.disponibles.map(function(H) { return H.numero; });
      if (Habestado && Habestado.estadoactual === 'Apartada') {
        return {
          exito: false, enproceso: true, habitacion: Numerohab, otrasdisponibles: Otras,
          mensaje: `La habitación ${Numerohab} está apartada por otro cliente que está en proceso de pago. Elige otra habitación o espera a que se libere.`,
          mensajecliente: '¡Qué pena contigo! Acabo de revisar en tiempo real y justo hace un momento otro huésped inició el proceso para reservar esta misma habitación, aunque todavía no la ha confirmado.\n\nSi quieres, podemos esperar unos minutos: si no concreta el pago, te la aparto de una vez y te aviso. O si prefieres no esperar, podemos revisar otra habitación disponible ahora mismo. ¿Cómo te gustaría que sigamos?'
        };
      }
      return { exito: false, enproceso: false, otrasdisponibles: Otras, mensaje: `La habitación ${Numerohab} ya no está disponible para esas fechas.` };
    }

    const B = Datosbaseapartado(Celularlimpio, Config, Fechallegada, Fechasalida, Canalorigen);
    const Calculo = Calculartarifanoche(Personas, Camasseparadas, Numerohab);
    const Montototal = B.noches * Calculo.tarifanoche;
    const Codigo = Generarcodigoreservaservidor();
    Crearfilaapartado(Hojareservas, Object.assign({}, B, { codigo: Codigo, hab: Numerohab, personas: Personas, monto: Montototal, detalle: Calculo.detallecamas, grupo: '' }));

    Cambiarocupacionhabitacion(Hojahabitaciones, Numerohab, 'Apartada');
    if (typeof Actualizarconversacion === 'function' && Celularlimpio) {
      Actualizarconversacion(Celularlimpio, { codigoreserva: Codigo });
    }
    Registrarbitacora('Apartados', 'Apartarhabitacion', `Hab ${Numerohab} apartada (${Codigo}) · ${Calculo.detallecamas} · $${Montototal}`);

    return {
      exito: true, codigo: Codigo, habitacion: Numerohab, tipo: Hablibre.tipo, noches: B.noches,
      tarifanoche: Calculo.tarifanoche, detallecamas: Calculo.detallecamas, montototal: Montototal,
      nombreactual: B.nombre, tieneapellido: Tieneapellidonombre(B.nombre),
      celularregistrado: B.celularvisible !== 'Por confirmar' ? B.celularvisible : '',
      minutosapartado: Number(Config.MINUTOSAPARTADO || 30), venceapartado: B.vence
    };
  } finally {
    Soltarcandado(Bloq);
  }
}

function Datosbaseapartado(Celularlimpio, Config, Fechallegada, Fechasalida, Canal) {
  const Conv = (typeof Obtenerestadoconversacion === 'function' && Celularlimpio) ? Obtenerestadoconversacion(Celularlimpio) : null;
  const Nombre = (Conv && Conv.nombre && !/^(cliente|viajero|por confirmar)$/i.test(Conv.nombre)) ? Conv.nombre.trim() : '';
  const Ahora = new Date();
  return {
    nombre: Nombre,
    celularvisible: Normalizarcelularcolombiano(Celularlimpio) || (Conv && Normalizarcelularcolombiano(Conv.telefonocontacto)) || 'Por confirmar',
    celularlimpio: Celularlimpio, llegada: Fechallegada, salida: Fechasalida, canal: Canal || 'WhatsApp',
    noches: Math.max(1, Math.round((new Date(Fechasalida) - new Date(Fechallegada)) / 86400000)),
    registro: Formatearfechahora(Ahora).slice(0, 16),
    vence: Formatearfechahora(new Date(Ahora.getTime() + Number(Config.MINUTOSAPARTADO || 30) * 60000)),
    horasalida: `${String(Number(Config.HORACHECKOUT || 11)).padStart(2, '0')}:00`
  };
}

function Crearfilaapartado(Hoja, D) {
  const Numfila = Hoja.getLastRow() + 1;
  Hoja.appendRow([
    D.codigo, D.registro, Sanitizarcelda(D.nombre || 'Por confirmar', 80), '',
    D.celularvisible, D.hab, Sanitizarcelda(D.llegada, 15), Sanitizarcelda(D.salida, 15), D.noches,
    D.personas, 'Por confirmar', D.monto, 0, '', '', 'Apartada',
    Sanitizarcelda(D.canal, 20), D.vence, '', '', '', '', '',
    Sanitizarcelda(D.detalle, 100), D.horasalida, 0, 0, Sanitizarcelda(D.celularlimpio, 60), D.grupo || ''
  ]);
  Hoja.getRange(Numfila, 4, 1, 3).setNumberFormat('@');
  Hoja.getRange(Numfila, 5, 1, 2).setValues([[D.celularvisible, D.hab]]);
}

function Apartargrupo(Celularcliente, Detalle, Fechallegada, Fechasalida) {
  const Bloq = Tomarcandado();
  if (!Bloq) { return Msgocupado; }
  try {
    const Hojareservas = Obtenerhojareservas();
    const Hojahabitaciones = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Habitaciones');
    const Config = Leerconfiguracionhoja();
    const Celularlimpio = Normalizaridwhatsapp(Celularcliente);
    if (Celularlimpio) { Liberarapartadosprevioscliente(Hojareservas, Hojahabitaciones, Celularlimpio); }

    const Libres = Consultardisponibilidad(Fechallegada, Fechasalida, 1).disponibles.map(function(H) { return H.numero; });
    const Tomadas = Detalle.filter(function(D) { return Libres.indexOf(D.numero) < 0; }).map(function(D) { return D.numero; });
    if (Tomadas.length) {
      return { exito: false, cambio: true, mensaje: `La habitación ${Tomadas.join(' y ')} se acaba de ocupar. Ejecuta Sugeriralternativas otra vez y ofrécele las opciones nuevas.` };
    }

    const B = Datosbaseapartado(Celularlimpio, Config, Fechallegada, Fechasalida, 'WhatsApp');
    const Lider = Generarcodigoreservaservidor();
    let Total = 0;
    const Partes = [];
    Detalle.forEach(function(D, I) {
      const Calc = Calculartarifanoche(D.personas, false, D.numero);
      const Monto = B.noches * Calc.tarifanoche;
      Total += Monto;
      Partes.push(`Hab ${D.numero} (${D.personas} ${D.personas === 1 ? 'persona' : 'personas'})`);
      Crearfilaapartado(Hojareservas, Object.assign({}, B, {
        codigo: I === 0 ? Lider : Generarcodigoreservaservidor(), hab: D.numero, personas: D.personas, monto: Monto,
        detalle: `${Calc.detallecamas} · Grupo ${Lider}`, grupo: Lider
      }));
      Cambiarocupacionhabitacion(Hojahabitaciones, D.numero, 'Apartada');
    });
    if (typeof Actualizarconversacion === 'function' && Celularlimpio) {
      Actualizarconversacion(Celularlimpio, { codigoreserva: Lider });
    }
    Registrarbitacora('Apartados', 'Apartargrupo', `${Lider}: ${Partes.join(' + ')} · $${Total}`);

    return {
      exito: true, grupo: true, codigo: Lider, habitaciones: Partes.join(' + '), noches: B.noches, montototal: Total,
      nombreactual: B.nombre, tieneapellido: Tieneapellidonombre(B.nombre),
      celularregistrado: B.celularvisible !== 'Por confirmar' ? B.celularvisible : '',
      minutosapartado: Number(Config.MINUTOSAPARTADO || 30), venceapartado: B.vence,
      nota: 'Pide los datos del titular una sola vez y el pago es por el total del grupo.'
    };
  } finally {
    Soltarcandado(Bloq);
  }
}

function Grupofila(F) {
  return String((F && F[28]) || '').trim();
}

function Esseguidorgrupo(F) {
  const G = Grupofila(F);
  return Boolean(G) && G !== String(F[0]);
}

function Indicesgrupo(Filas, I) {
  const G = Grupofila(Filas[I]);
  if (!G) { return [I]; }
  const Est = String(Filas[I][15]);
  const Lista = [];
  Filas.forEach(function(F, J) { if (Grupofila(F) === G && String(F[15]) === Est) { Lista.push(J); } });
  return Lista.length ? Lista : [I];
}

function Liderdelista(Filas, Lista) {
  for (let K = 0; K < Lista.length; K++) {
    if (!Esseguidorgrupo(Filas[Lista[K]])) { return Lista[K]; }
  }
  return Lista[0];
}

function Resumengrupo(Filas, Lista) {
  const Habs = Lista.map(function(J) { return String(Filas[J][5]).padStart(2, '0'); });
  return {
    habitaciones: Habs,
    etiqueta: Habs.length > 1 ? `Habitaciones ${Habs.slice(0, -1).join(', ')} y ${Habs[Habs.length - 1]}` : `Habitación ${Habs[0]}`,
    detalle: Lista.map(function(J) { const P = Number(Filas[J][9] || 1); return `Hab ${String(Filas[J][5]).padStart(2, '0')} (${P} ${P === 1 ? 'persona' : 'personas'})`; }).join(' + '),
    personas: Lista.reduce(function(S, J) { return S + Number(Filas[J][9] || 0); }, 0),
    total: Lista.reduce(function(S, J) { return S + Number(Filas[J][11] || 0); }, 0)
  };
}

function Liberarapartadosprevioscliente(Hojareservas, Hojahabitaciones, Celularlimpio) {
  const Filas = Hojareservas.getDataRange().getValues();
  for (let I = 1; I < Filas.length; I++) {
    if (Coincidereservacliente(Filas[I], '', Celularlimpio) && String(Filas[I][15] || '') === 'Apartada') {
      Hojareservas.getRange(I + 1, 16).setValue('Vencida');
      Hojareservas.getRange(I + 1, 24).setValue('Liberada por cambio de habitación');
      if (Hojahabitaciones) { Cambiarocupacionhabitacion(Hojahabitaciones, Filas[I][5], 'Disponible'); }
    }
  }
}

function Liberarapartado(Celularcliente, Codigoreserva, Motivo) {
  const Libro = SpreadsheetApp.getActiveSpreadsheet();
  const Hojareservas = Obtenerhojareservas();
  const Hojahabitaciones = Libro.getSheetByName('Habitaciones');
  const Filas = Hojareservas.getDataRange().getValues();
  const Celularlimpio = Normalizaridwhatsapp(Celularcliente);
  for (let I = Filas.length - 1; I >= 1; I--) {
    const Est = String(Filas[I][15]);
    if (Coincidereservacliente(Filas[I], Codigoreserva, Celularlimpio) && (Est === 'Apartada' || Est === 'Confirmada' || Est === 'En canal')) {
      const Nuevoest = Est === 'Confirmada' ? 'Cancelada' : 'Vencida';
      const Lista = Indicesgrupo(Filas, I), Lider = Liderdelista(Filas, Lista), Res = Resumengrupo(Filas, Lista);
      const Codigo = String(Filas[Lider][0]);
      Lista.forEach(function(J) {
        Hojareservas.getRange(J + 1, 16).setValue(Nuevoest);
        Hojareservas.getRange(J + 1, 24).setValue(Sanitizarcelda(Motivo || 'Cancelada por el cliente', 120));
        if (Hojahabitaciones) { Cambiarocupacionhabitacion(Hojahabitaciones, Filas[J][5], 'Disponible'); }
      });
      if (Est === 'Confirmada' && typeof Enviarmensajeinteligente === 'function') {
        Enviarmensajeinteligente(Obtenercredenciales().celularadmin, `Reserva cancelada por el cliente · ${Codigo} (${Res.etiqueta} · ${Filas[Lider][2]}). Motivo: ${Motivo || 'Solicitado en chat'}.`);
      }
      Registrarbitacora('Apartados', 'Liberarapartado', `Reserva ${Codigo} -> ${Nuevoest} (${Res.etiqueta})`);
      if (typeof Notificaresperahabitacion === 'function') { Lista.forEach(function(J) { Notificaresperahabitacion(Filas[J][5]); }); }
      return { exito: true, codigo: Codigo, estado: Nuevoest, mensaje: `Reserva ${Nuevoest.toLowerCase()} correctamente (${Res.etiqueta}).` };
    }
  }
  return { exito: false, mensaje: 'No se encontró una reserva activa para cancelar o liberar.' };
}

function Restaurarencanalpendiente(Celularcliente, Codigoreserva) {
  const Libro = SpreadsheetApp.getActiveSpreadsheet();
  const Hojareservas = Obtenerhojareservas();
  const Hojahabitaciones = Libro.getSheetByName('Habitaciones');
  const Filas = Hojareservas.getDataRange().getValues();
  const Celularlimpio = Normalizaridwhatsapp(Celularcliente);
  const Ahorams = Date.now();
  let Primero = null;
  for (let I = Filas.length - 1; I >= 1; I--) {
    if (!Coincidereservacliente(Filas[I], Codigoreserva, Celularlimpio) || String(Filas[I][15]) !== 'En canal') { continue; }
    const Numhab = String(Filas[I][5] || '').padStart(2, '0');
    const Tienecomprobante = Number(Filas[I][19] || 0) > 0 || Boolean(String(Filas[I][20] || '').trim());
    if (Tienecomprobante) { return { estadofinal: 'En canal', habitacion: Numhab }; }
    const Vencems = Filas[I][17] ? new Date(Filas[I][17]).getTime() : 0;
    const Expirada = Boolean(Vencems && !isNaN(Vencems) && Ahorams > Vencems);
    const Nuevoest = Expirada ? 'Vencida' : 'Apartada';
    const Obsactual = String(Filas[I][23] || '').replace(/\s*·?\s*En canal\s*\([^)]*\)/gi, '').trim();
    const Nota = Expirada ? 'Vencida tras espera de administrador sin pago' : 'Devuelta a apartado temporal tras espera';
    Hojareservas.getRange(I + 1, 16).setValue(Nuevoest);
    Hojareservas.getRange(I + 1, 24).setValue(Sanitizarcelda(Obsactual ? `${Obsactual} · ${Nota}` : Nota, 140));
    const Bloqueada = Filas.some(function(R, Idx) { return Idx > 0 && Idx !== I && String(R[5]).padStart(2, '0') === Numhab && Reservaestabloqueando(R, Ahorams); });
    if (Hojahabitaciones && !Bloqueada) { Cambiarocupacionhabitacion(Hojahabitaciones, Numhab, Expirada ? 'Disponible' : 'Apartada'); }
    if (!Primero) { Primero = { estadofinal: Nuevoest, habitacion: Numhab }; }
  }
  return Primero || { estadofinal: '', habitacion: '' };
}

function Cambiarocupacionhabitacion(Hojahabitaciones, Numerohabitacion, Nuevoestado) {
  const Num = String(Numerohabitacion).padStart(2, '0');
  if (Num === '03' && Nuevoestado !== 'Mantenimiento') { return; }
  const Ult = Hojahabitaciones.getLastRow();
  if (Ult < 2) { return; }
  const Pos = Hojahabitaciones.getRange(2, 1, Ult - 1, 1).getValues().findIndex(function(R) { return String(R[0]).padStart(2, '0') === Num; });
  if (Pos < 0) { return; }
  const Ahora = Formatearfechahora(new Date()).slice(0, 16);
  Conbloqueo(function() { Hojahabitaciones.getRange(Pos + 2, 6, 1, 2).setValues([[Nuevoestado, Ahora]]); });
}

function Conbloqueo(Fn) {
  const Candado = LockService.getScriptLock();
  if (Candado.hasLock()) { return Fn(); }
  try { Candado.waitLock(5000); } catch (El) {}
  try { return Fn(); } finally { try { SpreadsheetApp.flush(); } catch (Ef) {} try { Candado.releaseLock(); } catch (Er) {} }
}

function Editarsegmentofila(Hoja, Fila, Col, Cant, Editar) {
  Conbloqueo(function() {
    const Rango = Hoja.getRange(Fila, Col, 1, Cant), Seg = Rango.getValues()[0];
    Editar(Seg);
    Rango.setValues([Seg]);
  });
}

function Guardardatoshuesped(Celularcliente, Codigoreserva, Nombre, Cedula, Horallegada, Celularcontacto, Parqueadero) {
  const Hojareservas = Obtenerhojareservas();
  const Filas = Hojareservas.getDataRange().getValues();
  const Celularlimpio = Normalizaridwhatsapp(Celularcliente);
  const Estadoconv = (typeof Obtenerestadoconversacion === 'function' && Celularlimpio) ? Obtenerestadoconversacion(Celularlimpio) : null;

  const Cedulavalida = Normalizarcedulacolombiana(Cedula);
  if (!Cedulavalida) {
    return {
      exito: false,
      errorcampo: 'cedula',
      mensaje: 'El número de cédula no es válido en Colombia. Debe contener solo números: entre 6 y 8 dígitos (cédulas antiguas) o exactamente 10 dígitos iniciando por 1 (cédulas NUIP). Pídele amablemente al huésped verificar su cédula.'
    };
  }

  const Contactodigitado = String(Celularcontacto || '').trim();
  const Celularvalidado = Contactodigitado ? Normalizarcelularcolombiano(Contactodigitado) : '';
  if (Contactodigitado && !Celularvalidado) {
    return {
      exito: false,
      errorcampo: 'celular',
      mensaje: 'El número de celular no es válido en Colombia. Debe tener exactamente 10 dígitos y comenzar por 3 (rango 300 a 399, por ejemplo 3001234567). Pídele amablemente al huésped verificar su celular.'
    };
  }

  for (let I = Filas.length - 1; I >= 1; I--) {
    const Estado = String(Filas[I][15]);
    if (Coincidereservacliente(Filas[I], Codigoreserva, Celularlimpio) && (Estado === 'Apartada' || Estado === 'Verificando' || Estado === 'En canal')) {
      const Nombrefinal = Combinarnombreyapellido(Estadoconv ? Estadoconv.nombre : Filas[I][2], Nombre);
      if (!Tieneapellidonombre(Nombrefinal)) {
        return {
          exito: false,
          errorcampo: 'apellido',
          mensaje: `Solo tenemos el primer nombre ("${Nombrefinal || 'huésped'}"). Pídele únicamente su apellido para completar el registro.`
        };
      }
      const Celularfinal = Celularvalidado || Normalizarcelularcolombiano(Filas[I][4]) || Normalizarcelularcolombiano(Celularlimpio) || (Estadoconv && Normalizarcelularcolombiano(Estadoconv.telefonocontacto)) || '';
      if (!Celularfinal) {
        return {
          exito: false,
          errorcampo: 'celular',
          mensaje: 'Falta el número de celular colombiano de 10 dígitos del huésped (su WhatsApp envía un identificador oculto). Pídele su número de celular de 10 dígitos iniciando en 3.'
        };
      }

      const Lista = Indicesgrupo(Filas, I), Lider = Liderdelista(Filas, Lista);
      Lista.forEach(function(J) {
        Hojareservas.getRange(J + 1, 4, 1, 2).setNumberFormat('@');
        Hojareservas.getRange(J + 1, 3, 1, 3).setValues([[Sanitizarcelda(Nombrefinal, 80), Cedulavalida, Celularfinal]]);
        if (!Filas[J][27] && Celularlimpio) { Hojareservas.getRange(J + 1, 28).setValue(Celularlimpio); }
        if (Horallegada) { Hojareservas.getRange(J + 1, 11).setValue(Sanitizarcelda(Horallegada, 40)); }
      });

      const Obslimpia = String(Filas[Lider][23] || '').replace(/\s*·?\s*Parqueadero:[^·]*/gi, '').trim();
      const Detalles = [Obslimpia].filter(Boolean);
      if (Parqueadero) { Detalles.push(`Parqueadero: ${Parqueadero}`); }
      if (Detalles.length) { Hojareservas.getRange(Lider + 1, 24).setValue(Sanitizarcelda(Detalles.join(' · '), 140)); }

      const Codigo = String(Filas[Lider][0]);
      if (typeof Actualizarconversacion === 'function' && Celularlimpio) {
        Actualizarconversacion(Celularlimpio, { nombre: Nombrefinal, codigoreserva: Codigo, telefonocontacto: Celularfinal });
      }
      return { exito: true, codigo: Codigo, nombre: Nombrefinal, cedula: Cedulavalida, celular: Celularfinal, horallegada: Horallegada || 'Por confirmar', parqueadero: Parqueadero || 'No especificado' };
    }
  }
  return { exito: false, mensaje: 'Primero debes apartar una habitación antes de guardar los datos del huésped.' };
}
