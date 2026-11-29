// servidor-correos.js - plantillas html y envios de correo para cuentas web
// Servidor de correos en Google Apps Script para Hospedaje Nissi: bienvenida, informe diario y recuperacion de contraseña
// Las plantillas HTML residen localmente en apps-script/html/ y como archivos HTML dentro de Google Apps Script

const Datoscorreo = {
  remitente: 'Hospedaje Nissi',
  urlsitio: 'https://hospedaje-nissi-mingueo.web.app',
  // Enlace completo (no acortado): los filtros de spam penalizan los enlaces acortados
  urlmaps: 'https://www.google.com/maps/dir/?api=1&destination=11.216310,-73.392264',
  urlwaze: 'https://waze.com/ul?ll=11.216310,-73.392264&navigate=yes',
  whatsapp: '573123757015',
  proyectofirebase: 'hotel-nissi-mingueo',
  zonahoraria: 'America/Bogota',
  diasvalidezbienvenida: 2,
  reservacuotacorreo: 5
};

const Diassemanacorreo = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const Mesescorreo = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const Fuentesans = "'Hanken Grotesk','Helvetica Neue',Helvetica,Arial,sans-serif";
const Fuenteserif = "'Newsreader',Georgia,'Times New Roman',serif";

// Utilidades de plantillas

const Aliasplantillas = {
  'correo-bienvenida': 'Correobienvenida',
  'correo-contacto-pendiente': 'Correocontactopendiente',
  'correo-recuperacion': 'Correorecuperacion',
  'correo-reserva-confirmada': 'Correoreservaconfirmada',
  'informe-diario': 'Informediario',
  'recibo-caja': 'Recibocaja'
};

// Lee el HTML crudo de una plantilla ubicada en apps-script/html/ (compatible con Apps Script plano, clasp y nombres previos)
function Cargarplantilla(Rutaarchivo) {
  const Limpio = String(Rutaarchivo || '').replace(/\.html$/i, '');
  const Nombrebase = Limpio.replace(/^apps-script\/html\//i, '').replace(/^correos\//i, '');
  const Candidatos = [Nombrebase, `html/${Nombrebase}`, Aliasplantillas[Nombrebase]].filter(Boolean);
  let Ultimoerror = null;
  for (let I = 0; I < Candidatos.length; I++) {
    try {
      return HtmlService.createTemplateFromFile(Candidatos[I]).getRawContent();
    } catch (E) {
      Ultimoerror = E;
    }
  }
  throw Ultimoerror || new Error(`Plantilla no encontrada: ${Rutaarchivo}`);
}

// Reemplaza {{CLAVE}} con texto escapado y los bloques <!--INICIO:X--> ... <!--FIN:X--> con HTML generado
function Rellenarplantilla(Html, Valores, Bloques) {
  let Resultado = Html.replace(/\{\{([A-Z]+)\}\}/g, function(Coincidencia, Clave) {
    return Object.prototype.hasOwnProperty.call(Valores, Clave)
      ? Escaparhtmlservidor(Valores[Clave])
      : Coincidencia;
  });

  Object.keys(Bloques || {}).forEach(function(Clave) {
    const Patron = new RegExp('<!--INICIO:' + Clave + '-->[\\s\\S]*?<!--FIN:' + Clave + '-->');
    if (!Patron.test(Resultado)) {
      throw new Error('La plantilla no tiene el bloque ' + Clave + '. Pega de nuevo el HTML completo.');
    }
    Resultado = Resultado.replace(Patron, function() {
      return Bloques[Clave];
    });
  });

  return Resultado;
}

function Formatearpesos(Valor) {
  const Numero = Math.round(Number(Valor) || 0);
  return String(Numero).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

// Convierte una celda (Date o texto) al formato yyyy-MM-dd en hora de Colombia
function Normalizarfecha(Valor) {
  if (Valor instanceof Date && !isNaN(Valor.getTime())) {
    return Utilities.formatDate(Valor, Datoscorreo.zonahoraria, 'yyyy-MM-dd');
  }
  const Texto = String(Valor == null ? '' : Valor).trim();
  const Coincidencia = Texto.match(/^\d{4}-\d{2}-\d{2}/);
  if (Coincidencia) {
    return Coincidencia[0];
  }
  const Fecha = new Date(Texto);
  return isNaN(Fecha.getTime()) ? '' : Utilities.formatDate(Fecha, Datoscorreo.zonahoraria, 'yyyy-MM-dd');
}

// Sheets convierte "22:00" en una fecha de 1899; se formatea con la zona horaria del libro
function Formatearhora(Valor, Zonalibro) {
  if (Valor instanceof Date) {
    return isNaN(Valor.getTime())
      ? 'Por confirmar'
      : Utilities.formatDate(Valor, Zonalibro || Datoscorreo.zonahoraria, 'HH:mm');
  }
  return String(Valor || '').trim() || 'Por confirmar';
}

function Primernombre(Nombrecompleto) {
  return String(Nombrecompleto || '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .trim()
    .split(/\s+/)[0]
    .slice(0, 40);
}

function Construirenlacewhatsappservidor(Mensaje) {
  return `https://wa.me/${Datoscorreo.whatsapp}?text=${encodeURIComponent(Mensaje)}`;
}

// Correo para las funciones de prueba: propiedad CORREOPRUEBA o, si no existe, CORREOADMIN
function Obtenercorreoprueba() {
  const Correoprueba = PropertiesService.getScriptProperties().getProperty('CORREOPRUEBA');
  return (Correoprueba && Correoprueba.trim()) || Obtenercredenciales().correoadmin;
}

function Respuestajsonservidor(Objeto) {
  return ContentService
    .createTextOutput(JSON.stringify(Objeto))
    .setMimeType(ContentService.MimeType.JSON);
}

// Registro de usuarios de la web

function Obtenerhojausuarios() {
  const Libro = SpreadsheetApp.getActiveSpreadsheet();
  let Hoja = Libro.getSheetByName('Usuarios');
  if (!Hoja) {
    Hoja = Libro.insertSheet('Usuarios');
    Hoja.appendRow(['Uid', 'Nombre', 'Correo', 'Proveedor', 'Fecharegistro', 'Bienvenida']);
  }
  return Hoja;
}

function Buscarusuarioregistrado(Hoja, Uid) {
  const Ultimafila = Hoja.getLastRow();
  if (Ultimafila < 2) {
    return false;
  }
  const Uids = Hoja.getRange(2, 1, Ultimafila - 1, 1).getValues();
  return Uids.some(function(Fila) {
    return String(Fila[0]) === Uid;
  });
}

// Valida el token de sesion de Firebase contra Google y devuelve los datos reales del usuario
function Verificartokenfirebase(Token) {
  const Credenciales = Obtenercredenciales();
  if (!Credenciales.clavefirebase) {
    Registrarbitacora('Correos', 'ClaveFirebaseFaltante', 'Configura CLAVEFIREBASE en Propiedades del Script.');
    return null;
  }
  const Respuesta = UrlFetchApp.fetch(
    'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + encodeURIComponent(Credenciales.clavefirebase),
    {
      method: 'post',
      contentType: 'application/json',
      muteHttpExceptions: true,
      payload: JSON.stringify({ idToken: String(Token).slice(0, 4096) })
    }
  );

  if (Respuesta.getResponseCode() !== 200) {
    Registrarbitacora('Correos', 'TokenRechazado', `Estado HTTP ${Respuesta.getResponseCode()}`);
    return null;
  }

  const Datos = JSON.parse(Respuesta.getContentText());
  const Usuario = Datos.users && Datos.users[0];
  if (!Usuario || !Usuario.email) {
    return null;
  }

  const Proveedores = (Usuario.providerUserInfo || []).map(function(Proveedor) {
    return Proveedor.providerId;
  });

  return {
    uid: String(Usuario.localId),
    correo: String(Usuario.email),
    nombre: String(Usuario.displayName || ''),
    creado: Number(Usuario.createdAt || 0),
    proveedor: Proveedores.indexOf('google.com') !== -1 ? 'Google' : 'Correo y contraseña'
  };
}

// Correo de bienvenida

// Punto de entrada desde la web: se envia una sola vez por cuenta y solo en su primer ingreso
function Procesarcorreobienvenida(Token) {
  if (!Token) {
    return { exito: false, mensaje: 'Falta la sesión del usuario.' };
  }

  const Usuario = Verificartokenfirebase(Token);
  if (!Usuario) {
    return { exito: false, mensaje: 'Sesión no válida.' };
  }

  const Edadcuenta = Date.now() - Usuario.creado;
  if (!Usuario.creado || Edadcuenta > Datoscorreo.diasvalidezbienvenida * 86400000) {
    return { exito: false, mensaje: 'La bienvenida solo se envía en el primer ingreso.' };
  }

  const Candado = LockService.getScriptLock();
  if (!Candado.tryLock(15000)) {
    return { exito: false, mensaje: 'Servidor ocupado, intenta de nuevo.' };
  }

  try {
    const Hoja = Obtenerhojausuarios();
    if (Buscarusuarioregistrado(Hoja, Usuario.uid)) {
      return { exito: true, yaenviado: true };
    }

    let Estadoenvio = 'Enviada';
    if (MailApp.getRemainingDailyQuota() <= Datoscorreo.reservacuotacorreo) {
      Estadoenvio = 'No enviada: cuota diaria agotada';
    } else {
      Enviarcorreobienvenida(Usuario);
    }

    Hoja.appendRow([
      Sanitizarcelda(Usuario.uid, 64),
      Sanitizarcelda(Usuario.nombre, 80),
      Sanitizarcelda(Usuario.correo, 120),
      Usuario.proveedor,
      Utilities.formatDate(new Date(), Datoscorreo.zonahoraria, 'yyyy-MM-dd HH:mm'),
      Estadoenvio
    ]);

    return { exito: Estadoenvio === 'Enviada', mensaje: Estadoenvio };
  } finally {
    Candado.releaseLock();
  }
}

function Enviarcorreobienvenida(Usuario) {
  const Credenciales = Obtenercredenciales();
  const Nombre = Primernombre(Usuario.nombre) || Primernombre(Usuario.correo.split('@')[0]) || 'viajero';
  const Enlacewhatsapp = Construirenlacewhatsappservidor('Hola Hospedaje Nissi, quiero reservar una habitación.');

  const Html = Rellenarplantilla(
    Cargarplantilla('apps-script/html/correo-bienvenida.html'),
    {
      NOMBRE: Nombre,
      CORREO: Usuario.correo,
      URLSITIO: Datoscorreo.urlsitio,
      URLMAPS: Datoscorreo.urlmaps,
      URLWAZE: Datoscorreo.urlwaze,
      URLWHATSAPP: Enlacewhatsapp,
      ANIO: Utilities.formatDate(new Date(), Datoscorreo.zonahoraria, 'yyyy')
    },
    {}
  );

  const Textoplano =
    `Hola, ${Nombre}.\n\n` +
    `Gracias por crear tu cuenta en Hospedaje Nissi. Te mantendremos informado de la disponibilidad de nuestras habitaciones para que decidas más rápido.\n\n` +
    `Guarda este correo como favorito: aquí tienes la ruta para llegar rápidamente.\n` +
    `Google Maps: ${Datoscorreo.urlmaps}\n` +
    `Waze: ${Datoscorreo.urlwaze}\n\n` +
    `También puedes reservar por WhatsApp: ${Enlacewhatsapp}\n\n` +
    `Hospedaje Nissi · Troncal del Caribe, Mingueo, Dibulla, La Guajira`;

  MailApp.sendEmail({
    to: Usuario.correo,
    subject: `${Nombre}, tu cuenta en Hospedaje Nissi está lista`,
    htmlBody: Html,
    body: Textoplano,
    name: Datoscorreo.remitente,
    replyTo: Credenciales.correoadmin
  });
}

// Ejecuta esta funcion desde el editor para recibir una muestra de la bienvenida en el correo de prueba
function Probarcorreobienvenida() {
  const Correoprueba = Obtenercorreoprueba();
  Enviarcorreobienvenida({
    correo: Correoprueba,
    nombre: 'Viajero de prueba'
  });
  Registrarbitacora('Correos', 'PruebaBienvenida', 'Correo de bienvenida de prueba enviado.');
}

// El informe diario y los correos de reserva confirmada viven en servidor-notificaciones.gs

// Recuperacion de contraseña enviada por el servidor
// Solo se usa si en js/datos-inicial.js activas recuperacionporservidor: true
// Requiere permisos adicionales en el proyecto de Firebase (ver README, seccion Recuperar contraseña)

// Cambia la pagina generica de Firebase por la pagina propia recuperar-clave.html conservando el codigo de seguridad
function Construirenlacerecuperacion(Enlacefirebase) {
  const Coincidencia = String(Enlacefirebase || '').match(/[?&]oobCode=([^&#]+)/);
  if (!Coincidencia) {
    return Enlacefirebase;
  }
  return `${Datoscorreo.urlsitio}/recuperar-clave.html?mode=resetPassword&oobCode=${Coincidencia[1]}`;
}

function Procesarrecuperacionclave(Correo) {
  const Respuestaneutra = { exito: true, mensaje: 'Si el correo tiene una cuenta, recibirá un enlace.' };
  const Correolimpio = String(Correo || '').trim().toLowerCase().slice(0, 120);
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(Correolimpio)) {
    return { exito: false, mensaje: 'Correo no válido.' };
  }

  // Maximo una solicitud cada 10 minutos por correo
  const Cache = CacheService.getScriptCache();
  const Clavecache = 'RECUPERAR_' + Utilities.base64EncodeWebSafe(Correolimpio).slice(0, 200);
  if (Cache.get(Clavecache)) {
    return Respuestaneutra;
  }

  if (MailApp.getRemainingDailyQuota() <= Datoscorreo.reservacuotacorreo) {
    return Respuestaneutra;
  }

  const Respuesta = UrlFetchApp.fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${Datoscorreo.proyectofirebase}/accounts:sendOobCode`,
    {
      method: 'post',
      contentType: 'application/json',
      muteHttpExceptions: true,
      headers: {
        Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
        'X-Goog-User-Project': Datoscorreo.proyectofirebase
      },
      payload: JSON.stringify({
        requestType: 'PASSWORD_RESET',
        email: Correolimpio,
        returnOobLink: true
      })
    }
  );

  if (Respuesta.getResponseCode() !== 200) {
    Registrarbitacora('Correos', 'ErrorEnlaceRecuperacion', `Estado HTTP ${Respuesta.getResponseCode()}`);
    return Respuestaneutra;
  }

  const Datos = JSON.parse(Respuesta.getContentText());
  if (!Datos.oobLink) {
    return Respuestaneutra;
  }

  // El bloqueo de 10 minutos solo se activa cuando el enlace se genero de verdad
  Cache.put(Clavecache, '1', 600);

  const Enlace = Construirenlacerecuperacion(Datos.oobLink);
  const Html = Cargarplantilla('apps-script/html/correo-recuperacion.html')
    .replace(/%LINK%/g, function() { return Escaparhtmlservidor(Enlace); })
    .replace(/%EMAIL%/g, function() { return Escaparhtmlservidor(Correolimpio); });

  MailApp.sendEmail({
    to: Correolimpio,
    subject: 'Restablece tu contraseña · Hospedaje Nissi',
    htmlBody: Html,
    body: `Recibimos una solicitud para cambiar la contraseña de ${Correolimpio}.\nCrea una nueva aquí (vence en 1 hora): ${Enlace}\n\nSi no fuiste tú, ignora este correo.`,
    name: Datoscorreo.remitente,
    replyTo: Obtenercredenciales().correoadmin
  });

  return Respuestaneutra;
}

// Prueba desde el editor: usa CORREOPRUEBA, que debe tener una cuenta creada en la web
function Probarrecuperacionclave() {
  const Correoprueba = Obtenercorreoprueba();
  const Respuesta = UrlFetchApp.fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${Datoscorreo.proyectofirebase}/accounts:sendOobCode`,
    {
      method: 'post',
      contentType: 'application/json',
      muteHttpExceptions: true,
      headers: {
        Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
        'X-Goog-User-Project': Datoscorreo.proyectofirebase
      },
      payload: JSON.stringify({ requestType: 'PASSWORD_RESET', email: Correoprueba, returnOobLink: true })
    }
  );
  Registrarbitacora('Correos', 'PruebaRecuperacion', `Estado HTTP ${Respuesta.getResponseCode()}`);
  if (Respuesta.getResponseCode() === 200) {
    Procesarrecuperacionclave(Correoprueba);
  }
}
