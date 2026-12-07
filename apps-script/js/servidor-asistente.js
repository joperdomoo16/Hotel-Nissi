// servidor-asistente.js - webhook de whatsapp y cerebro del bot
function Evitarmensajerepetido(idMsg) {
  if (!idMsg) { return false; }
  try {
    const cache = CacheService.getScriptCache();
    const key = `MSG_${idMsg}`;
    if (cache.get(key)) { return true; }
    cache.put(key, '1', 21600); // Dedup 6h
  } catch (err) {
    console.error('[wa-dedup]', err && err.message);
  }
  return false;
}

function Extraertextointeraccion(data) {
  if (!data || !data.steps) { return ''; }
  const out = [];
  data.steps.forEach(function(step) {
    if (step.type === 'model_output' && Array.isArray(step.content)) {
      step.content.forEach(function(blk) {
        if (blk.type === 'text' && blk.text) { out.push(blk.text); }
      });
    }
  });
  return out.join('\n').trim();
}

function Crearherramientaia(nombre, desc, props, req) {
  const fn = { type: 'function', name: nombre, description: desc, parameters: { type: 'object', properties: props } };
  if (req && req.length) { fn.parameters.required = req; }
  return fn;
}

function Obtenerherramientasia() {
  return [
    Crearherramientaia('Guardarnombrecliente', 'Guarda el nombre (o nombre y apellido) del cliente apenas se presente para recordarlo en toda la conversación.', {
      nombre: { type: 'string', description: 'Nombre o nombre y apellido tal como lo indicó el cliente' }
    }, ['nombre']),
    Crearherramientaia('Consultardisponibilidad', 'Lee qué habitaciones están libres en Google Sheets y calcula la tarifa exacta SOLO cuando el cliente ya indicó explícitamente cuántas personas se hospedarán y las fechas de llegada y salida (o número de noches).', {
      fechallegada: { type: 'string', description: 'Fecha de llegada YYYY-MM-DD dicha por el cliente' },
      fechasalida: { type: 'string', description: 'Fecha de salida YYYY-MM-DD calculada según las noches o fecha de salida dichas por el cliente' },
      cantidadhuespedes: { type: 'integer', description: 'Número exacto de personas (1 a 3) dicho explícitamente por el cliente. Prohibido poner 1 por defecto si habló en singular sin decir cuántos son.' },
      huespedesdichos: { type: 'boolean', description: 'True SOLO si el cliente ya mencionó explícitamente cuántas personas se hospedarán (ej. "para 1", "vengo solo", "somos 2"). False si solo dijo "busco una habitación" sin cantidad.' },
      salidadicha: { type: 'boolean', description: 'True SOLO si el cliente ya indicó fecha de salida o cuántas noches se queda (ej. "1 noche", "hasta mañana", "del 5 al 7"). False si solo dijo "para esta noche" o "para mañana" sin decir cuántas noches.' },
      camasseparadas: { type: 'boolean', description: 'True si son 2 personas y desean camas separadas' }
    }, ['fechallegada', 'fechasalida', 'cantidadhuespedes', 'huespedesdichos', 'salidadicha']),
    Crearherramientaia('Apartarhabitacion', 'Aparta la habitación que el cliente eligió explícitamente con su tarifa calculada por persona y acomodación de camas.', {
      habitacion: { type: 'string', description: 'Número de habitación elegida por el cliente (01, 02, 04, 05 o 06). Prohibido elegirla por él.' },
      fechallegada: { type: 'string', description: 'Fecha de llegada YYYY-MM-DD' }, fechasalida: { type: 'string', description: 'Fecha de salida YYYY-MM-DD' },
      cantidadhuespedes: { type: 'integer', description: 'Cantidad confirmada de huéspedes (1 a 3)' },
      camasseparadas: { type: 'boolean', description: 'Obligatorio true o false cuando son 2 personas en habs. 01, 02 o 06 (true = camas separadas $90.000, false = cama compartida $70.000)' }
    }, ['habitacion', 'fechallegada', 'fechasalida', 'cantidadhuespedes']),
    Crearherramientaia('Registrarenesperahabitacion', 'Anota al huésped en espera si decide esperar unos minutos por una habitación recién apartada por otro cliente.', {
      habitacion: { type: 'string', description: 'Número de habitación elegida' }, fechallegada: { type: 'string', description: 'Fecha llegada YYYY-MM-DD' },
      fechasalida: { type: 'string', description: 'Fecha salida YYYY-MM-DD' }, cantidadhuespedes: { type: 'integer', description: 'Número confirmado de personas' },
      camasseparadas: { type: 'boolean', description: 'True si camas individuales' }
    }, ['habitacion', 'fechallegada', 'fechasalida', 'cantidadhuespedes']),
    Crearherramientaia('Liberarapartado', 'Libera la habitación apartada si el cliente desiste o cancela.', {
      codigo: { type: 'string', description: 'Código de la reserva (ej. NS-4K9A2B)' },
      motivo: { type: 'string', description: 'Motivo por el que libera' }
    }),
    Crearherramientaia('Guardardatoshuesped', 'Guarda nombre y apellido, cédula colombiana válida, celular colombiano de 10 dígitos, hora de llegada y parqueadero cuando el cliente ya dio todos esos datos.', {
      codigo: { type: 'string', description: 'Código de reserva' },
      nombre: { type: 'string', description: 'Nombre y apellido completos (o solo el apellido si el primer nombre ya estaba guardado)' },
      cedula: { type: 'string', description: 'Cédula colombiana numérica: 6 a 8 dígitos, o 10 dígitos iniciando en 1' },
      horallegada: { type: 'string', description: 'Hora aproximada de llegada dicha por el cliente (ej. 8:00 p. m.). Prohibido enviar "Por confirmar".' },
      celularcontacto: { type: 'string', description: 'Celular colombiano de 10 dígitos iniciando en 3 (ej. 3001234567)' },
      parqueadero: { type: 'string', description: '"No" si confirmó que no trae vehículo, o detalle dicho por el cliente (ej. "Sí, 1 mula", "Sí, 1 carro"). Prohibido inventarlo.' }
    }, ['nombre', 'cedula', 'horallegada', 'parqueadero']),
    Crearherramientaia('Enviardatospago', 'Devuelve la cuenta de Nequi y el valor exacto a transferir para Nequi o pago Mixto.', {
      codigo: { type: 'string', description: 'Código de la reserva apartada' },
      mediopago: { type: 'string', description: '"Nequi" o "Mixto"' },
      montonequi: { type: 'number', description: 'Si es Mixto, pesos por Nequi dichos por el cliente' },
      montoefectivo: { type: 'number', description: 'Si es Mixto, pesos en efectivo al llegar dichos por el cliente' },
      montobillete: { type: 'number', description: 'Si es Mixto, billete en efectivo (opcional)' }
    }, ['mediopago']),
    Crearherramientaia('Registrarcomprobante', 'Registra los datos de la captura de Nequi para confirmar la reserva y enviar el soporte al administrador.', {
      codigo: { type: 'string', description: 'Código de reserva' }, monto: { type: 'number', description: 'Monto en COP' },
      referencia: { type: 'string', description: 'Referencia o número de comprobante' }, entidad: { type: 'string', description: 'Nequi' }, fecha: { type: 'string', description: 'Fecha y hora' }
    }, ['monto', 'referencia']),
    Crearherramientaia('Confirmarreservaefectivo', 'Confirma una reserva 100% en efectivo SOLO después de saber con qué billete/monto paga y de que el cliente haya confirmado el resumen completo.', {
      codigo: { type: 'string', description: 'Código de la reserva apartada' },
      montobillete: { type: 'number', description: 'Monto o billete exacto con el que el cliente indicó que pagará en efectivo' },
      resumenconfirmado: { type: 'boolean', description: 'True SOLO si ya le mostraste el resumen completo y el cliente respondió que está correcto' }
    }, ['montobillete', 'resumenconfirmado']),
    Crearherramientaia('Confirmarllegadahabitacion', 'Registra si el huésped confirmó que ya está en la habitación o informa un cambio en su hora de llegada.', {
      codigo: { type: 'string', description: 'Código de la reserva confirmada' }, yaenhabitacion: { type: 'boolean', description: 'True si ya llegó o está en la habitación' },
      nuevahorallegada: { type: 'string', description: 'Nueva hora estimada de llegada si informó retraso' }
    }, ['yaenhabitacion']),
    Crearherramientaia('Sugeriralternativas', 'Calcula opciones cuando el grupo confirmado es de 4 o más personas o cuando no hay cupo en las fechas confirmadas.', {
      fechallegada: { type: 'string', description: 'Fecha de llegada YYYY-MM-DD' },
      fechasalida: { type: 'string', description: 'Fecha de salida YYYY-MM-DD' },
      cantidadhuespedes: { type: 'integer', description: 'Número total de personas dicho explícitamente por el cliente' },
      huespedesdichos: { type: 'boolean', description: 'True SOLO si el cliente ya indicó cuántas personas son en total' },
      salidadicha: { type: 'boolean', description: 'True SOLO si el cliente ya indicó fecha de salida o cantidad de noches' }
    }, ['fechallegada', 'fechasalida', 'cantidadhuespedes', 'huespedesdichos', 'salidadicha']),
    Crearherramientaia('Aplicarpagopendiente', 'Pasa el pago que el cliente ya hizo (cuando su habitación fue tomada por otro) a la nueva reserva que acabas de apartar. Úsala justo después de Apartarhabitacion o Apartaropcion, nunca pidas otro comprobante.', {
      codigo: { type: 'string', description: 'Código de la nueva reserva apartada' }
    }, ['codigo']),
    Crearherramientaia('Apartaropcion', 'Aparta la opción que el cliente aceptó de las que devolvió Sugeriralternativas, sea una habitación o varias, con el precio ya calculado.', {
      opcion: { type: 'integer', description: 'Número de la opción aceptada (1, 2 o 3)' }
    }, ['opcion']),
    Crearherramientaia('Solicitaradministrador', 'Pasa la conversación al administrador. Directo solo con categoria reclamo, persona, pago o recibo. En capacidad, fechas, pregunta o descuento primero propón una alternativa y confirma que el cliente quiere hablar con el administrador.', {
      categoria: { type: 'string', enum: ['reclamo', 'persona', 'pago', 'recibo', 'capacidad', 'fechas', 'pregunta', 'descuento'], description: 'Causa del escalamiento' },
      motivo: { type: 'string', description: 'Motivo en pocas palabras' },
      resumen: { type: 'string', description: 'Resumen breve del chat' },
      codigo: { type: 'string', description: 'Código de reserva si existe' },
      cantidadhuespedes: { type: 'integer', description: 'Número de personas, obligatorio si la categoria es capacidad' },
      alternativaofrecida: { type: 'string', description: 'Opción que se le propuso y lo que respondió el cliente' },
      clienteacepto: { type: 'boolean', description: 'True solo si el cliente dijo que sí quiere hablar con el administrador' }
    }, ['categoria', 'motivo']),
    Crearherramientaia('Solicitarampliacioncheckout', 'Cotiza o registra ampliación de hora de salida después de las 11:00 a. m. ($10.000 COP/hora).', {
      codigo: { type: 'string', description: 'Código de reserva' }, horasalida: { type: 'string', description: 'Hora solicitada' }, mediopago: { type: 'string', description: 'Vacío, "transferencia" o "efectivo"' }
    }, ['horasalida']),
    Crearherramientaia('Emitirrecibocaja', 'Genera el Recibo de Caja en PDF con número único y lo envía por WhatsApp, correo o ambos al huésped.', {
      codigoreserva: { type: 'string', description: 'Código de la reserva confirmada' },
      nombretitular: { type: 'string', description: 'Nombre completo o Razón social del titular' },
      documentotitular: { type: 'string', description: 'C.C. o NIT con dígito de verificación si aplica' },
      direcciontitular: { type: 'string', description: 'Dirección completa' },
      ciudadtitular: { type: 'string', description: 'Ciudad y departamento' },
      telefonotitular: { type: 'string', description: 'Teléfono de contacto' },
      correocliente: { type: 'string', description: 'Correo electrónico confirmado expresamente por el huésped' },
      correoconfirmado: { type: 'boolean', description: 'True SOLO si el huésped confirmó expresamente este correo (nunca uses el del RUT sin preguntarle primero)' },
      canalenvio: { type: 'string', description: '"whatsapp", "correo" o "ambos" según lo que eligió el huésped' }
    }, ['nombretitular', 'documentotitular', 'direcciontitular', 'ciudadtitular', 'telefonotitular', 'correocliente', 'correoconfirmado', 'canalenvio'])
  ];
}

const Camposprivados = ['cedula', 'celularcontacto', 'documentotitular', 'direcciontitular', 'telefonotitular', 'correocliente'];

function Enmascarar(args) {
  const out = {};
  Object.keys(args || {}).forEach(function(k) {
    const v = String(args[k] == null ? '' : args[k]);
    out[k] = Camposprivados.indexOf(k) >= 0 && v ? `***${v.slice(-3)}` : args[k];
  });
  return out;
}

function Resumirresultado(out) {
  if (!out || typeof out !== 'object') { return 'sin datos'; }
  if (out.exito === false) { return `rechazado: ${out.mensaje || ''}`; }
  if (Array.isArray(out.disponibles)) { return `libres: ${out.disponibles.map(function(h) { return h.numero; }).join(',') || 'ninguna'}`; }
  if (Array.isArray(out.opciones)) { return `opciones: ${out.opciones.map(function(o) { return o.habitaciones; }).join(' | ')}`; }
  return 'ok';
}

function Ejecutarherramientaia(nombre, args, cel) {
  let out;
  try {
    out = Despacharherramientaia(nombre, args, cel);
  } catch (err) {
    Registrarbitacora('IA', `${nombre}_Error`, `${JSON.stringify(Enmascarar(args))} → ${String(err)}`);
    throw err;
  }
  Registrarbitacora('IA', nombre, `${JSON.stringify(Enmascarar(args))} → ${Resumirresultado(out)}`);
  return out;
}

function Validarargumentosia(nombre, args, cel) {
  const a = args || {};
  if (nombre === 'Consultardisponibilidad' || nombre === 'Sugeriralternativas') {
    if (a.huespedesdichos !== true || !(parseInt(a.cantidadhuespedes, 10) >= 1)) {
      return { exito: false, faltandatos: true, mensaje: 'El cliente aún no ha dicho cuántas personas se van a hospedar. No asumas que viene solo: pregúntale con calidez para cuántas personas busca habitación (y cuántas noches, si tampoco lo ha dicho).' };
    }
    if (a.salidadicha !== true || !Esfechaisovalida(a.fechallegada) || !Esfechaisovalida(a.fechasalida) || a.fechasalida <= a.fechallegada) {
      return { exito: false, faltandatos: true, mensaje: 'Falta confirmar cuántas noches se quedará o la fecha exacta de salida. Pregúntale primero por cuántas noches o hasta qué fecha sería.' };
    }
  }
  if (nombre === 'Apartarhabitacion' || nombre === 'Registrarenesperahabitacion') {
    const hab = String(a.habitacion || '').padStart(2, '0');
    const pers = parseInt(a.cantidadhuespedes, 10);
    if (!Eshabitacionhabilitada(hab)) {
      return { exito: false, faltandatos: true, mensaje: 'El cliente aún no ha elegido qué habitación desea. Muéstrale las disponibles y deja que él elija.' };
    }
    if (!(pers >= 1) || !Esfechaisovalida(a.fechallegada) || !Esfechaisovalida(a.fechasalida) || a.fechasalida <= a.fechallegada) {
      return { exito: false, faltandatos: true, mensaje: 'Faltan fechas confirmadas (llegada y salida) o la cantidad exacta de huéspedes dicha por el cliente.' };
    }
    const pagoTarde = CacheService.getScriptCache().get(`PAGOTARDE_${Normalizaridwhatsapp(cel)}`);
    if (nombre === 'Apartarhabitacion' && pers === 2 && Habitacionadmitecamasseparadas(hab) && typeof a.camasseparadas !== 'boolean' && !pagoTarde) {
      return { exito: false, faltandatos: true, mensaje: `Para 2 personas en la habitación ${hab} pregunta primero si compartirán la cama principal ($70.000 la noche) o si prefieren camas separadas ($90.000 la noche) antes de apartarla.` };
    }
  }
  if (nombre === 'Guardardatoshuesped') {
    const hora = String(a.horallegada || '').trim(), parq = String(a.parqueadero || '').trim();
    if (!hora || /^(por confirmar|por definir|pendiente|no especificad[oa]|n\/a)$/i.test(hora)) {
      return { exito: false, errorcampo: 'horallegada', mensaje: 'Falta preguntar al cliente su hora aproximada de llegada antes de guardar los datos.' };
    }
    if (!parq || /^(por confirmar|por definir|pendiente|no especificad[oa]|n\/a)$/i.test(parq)) {
      return { exito: false, errorcampo: 'parqueadero', mensaje: 'Falta preguntar al cliente si traerá vehículo para el parqueadero (o confirmar que no trae).' };
    }
  }
  if (nombre === 'Confirmarreservaefectivo' && (a.resumenconfirmado !== true || !(Number(a.montobillete) > 0))) {
    return { exito: false, faltandatos: true, mensaje: 'Antes de confirmar en efectivo debes preguntar con qué billete o monto pagará, enviarle el resumen completo y recibir su confirmación explícita.' };
  }
  if (nombre === 'Emitirrecibocaja' && (a.correoconfirmado !== true || !/^(whatsapp|correo|ambos)$/i.test(String(a.canalenvio || '').trim()))) {
    return { exito: false, faltandatos: true, mensaje: 'Confirma primero con el cliente qué correo electrónico exacto usar (sin asumir el del RUT) y si prefiere recibir el PDF por WhatsApp, correo o ambos.' };
  }
  return null;
}

function Despacharherramientaia(nombre, args, cel) {
  const bloqueo = Validarargumentosia(nombre, args, cel);
  if (bloqueo) { return bloqueo; }
  if (nombre === 'Guardarnombrecliente') {
    const prev = Obtenerestadoconversacion(cel).nombre || '';
    const nom = Combinarnombreyapellido(prev, args.nombre);
    if (nom) { Actualizarconversacion(cel, { nombre: nom }); }
    return { exito: Boolean(nom), nombre: nom, tieneapellido: Tieneapellidonombre(nom) };
  }
  if (nombre === 'Consultardisponibilidad') { return Consultardisponibilidad(args.fechallegada, args.fechasalida, args.cantidadhuespedes, args.camasseparadas); }
  if (nombre === 'Apartarhabitacion') { return Apartarhabitacion(cel, args.habitacion, args.fechallegada, args.fechasalida, args.cantidadhuespedes, 'WhatsApp', args.camasseparadas); }
  if (nombre === 'Registrarenesperahabitacion') { return Registrarenesperahabitacion(cel, args.habitacion, args.fechallegada, args.fechasalida, args.cantidadhuespedes, args.camasseparadas); }
  if (nombre === 'Liberarapartado') { return Liberarapartado(cel, args.codigo, args.motivo); }
  if (nombre === 'Guardardatoshuesped') { return Guardardatoshuesped(cel, args.codigo, args.nombre, args.cedula, args.horallegada, args.celularcontacto, args.parqueadero); }
  if (nombre === 'Enviardatospago') { return Enviardatospago(cel, args.codigo, args.mediopago, args.montonequi, args.montoefectivo, args.montobillete); }
  if (nombre === 'Registrarcomprobante') { return Registrarcomprobante(cel, args.codigo, args); }
  if (nombre === 'Confirmarreservaefectivo') { return Confirmarreservaefectivo(cel, args.codigo, args.montobillete); }
  if (nombre === 'Confirmarllegadahabitacion') { return Confirmarllegadahabitacion(cel, args.codigo, args.yaenhabitacion, args.nuevahorallegada); }
  if (nombre === 'Aplicarpagopendiente') { return Aplicarpagopendiente(cel, args.codigo); }
  if (nombre === 'Apartaropcion') { return Apartaropcion(cel, args.opcion); }
  if (nombre === 'Sugeriralternativas') { return Sugeriralternativas(cel, args.fechallegada, args.fechasalida, args.cantidadhuespedes); }
  if (nombre === 'Solicitaradministrador') { return Solicitaradministrador(cel, args.codigo, args.motivo, args.resumen, args.categoria, args.cantidadhuespedes, args.alternativaofrecida, args.clienteacepto); }
  if (nombre === 'Solicitarampliacioncheckout') { return Solicitarampliacioncheckout(cel, args.codigo, args.horasalida, args.mediopago); }
  if (nombre === 'Emitirrecibocaja') { return Emitirrecibocaja(cel, args); }
  return { exito: false, mensaje: 'Herramienta no reconocida' };
}

function Procesarmensajecongemini(cel, texto, contexto) {
  const cred = Obtenercredenciales();
  const conv = Obtenerestadoconversacion(cel);
  const ctx = contexto || {};
  const modoPrev = ctx.modoprevio || conv.modo;
  const nomMem = ctx.nombrerecordado !== undefined ? ctx.nombrerecordado : (conv.nombre || '');
  const nomOk = nomMem && !/^(cliente|viajero|por confirmar)$/i.test(nomMem.trim()) ? nomMem.trim() : '';
  const tieneAp = Tieneapellidonombre(nomOk);
  const celOk = Normalizarcelularcolombiano(cel) || Normalizarcelularcolombiano(conv.telefonocontacto);
  const esNueva = ctx.sesionnueva !== undefined ? ctx.sesionnueva : !conv.idinteraccionia;
  const Hoy = Utilities.formatDate(new Date(), Parametrosistema.zonahoraria, 'yyyy-MM-dd');

  let Reglacontexto = '';
  const pendLlegada = typeof Obtenerllegadapendientecliente === 'function' ? Obtenerllegadapendientecliente(cel) : null;
  if (modoPrev === 'PostCanal') {
    Reglacontexto = `\nATENCIÓN POST-CANAL: El canal con el administrador acaba de cerrarse por inactividad y se preguntó a ${nomOk || 'el cliente'} si concretó reserva con el administrador. Procesa su respuesta: si confirmó que sí reservó, felicítalo y pregunta si requiere indicaciones de llegada o algo adicional; si no concretó o desea continuar, ofrece consultar disponibilidad o iniciar una nueva reserva.`;
  } else if (pendLlegada) {
    Reglacontexto = `\nCONFIRMACIÓN DE LLEGADA PENDIENTE: La reserva ${pendLlegada.codigo} (Habitación ${pendLlegada.habitacion}, prevista ${pendLlegada.hora}) espera confirmación de presencia. Si el huésped confirma que ya llegó o está en la habitación (ej. "Sí", "Ya llegué"), llama INMEDIATAMENTE a Confirmarllegadahabitacion(codigo:"${pendLlegada.codigo}", yaenhabitacion:true). Si indica retraso u otra hora, llama Confirmarllegadahabitacion(codigo:"${pendLlegada.codigo}", yaenhabitacion:false, nuevahorallegada:"...").`;
  } else if (esNueva && nomOk) {
    Reglacontexto = `\nMEMORIA DE CLIENTE RECURRENTE: Este número ya escribió anteriormente y su nombre es "${nomOk}". NO pidas el nombre ni uses el saludo de primera vez. Saluda exactamente con: "Hola ${Primernombre(nomOk)}, un gusto atenderte nuevamente, ¿en qué te puedo ayudar el día de hoy?" (si ya hizo una pregunta en este mensaje, respóndela justo después del saludo).`;
  }
  const resConf = typeof Buscarreservaconfirmadacliente === 'function' ? Buscarreservaconfirmadacliente(cel, conv.codigoreserva) : null;
  if (resConf) {
    Reglacontexto += `\nRESERVA CONFIRMADA DEL CLIENTE: codigo="${resConf.fila[0]}", titular="${resConf.fila[2]}", cedula="${resConf.fila[3]}", celular="${Obtenercelularlegiblereserva(resConf.fila)}". Si pide recibo de caja a su propio nombre, NO vuelvas a pedir nombre, cédula ni celular.`;
  }
  const Pagotarde = CacheService.getScriptCache().get(`PAGOTARDE_${Normalizaridwhatsapp(cel)}`);
  if (Pagotarde) {
    const Pt = JSON.parse(Pagotarde);
    Reglacontexto += `
PAGO PENDIENTE DE TRASLADAR: el cliente ya pagó ${Number(Pt.monto).toLocaleString('es-CO')} para la reserva ${Pt.codigoanterior} (${Pt.llegada} a ${Pt.salida}, ${Pt.personas} persona/s), pero su apartado venció y la habitación ${Pt.habitacion} la tomó otro huésped. Ya se le ofreció: ${Pt.ofrecidas.length ? 'habitaciones ' + Pt.ofrecidas.join(', ') : 'revisar fechas cercanas'}. Si acepta una habitación, ejecuta Apartarhabitacion con esas mismas fechas y personas y enseguida Aplicarpagopendiente con el código nuevo; no le pidas datos que ya dio ni otro comprobante. Si la que elige vale más de lo que pagó, explícale con amabilidad la diferencia antes de apartar. Si no le sirve ninguna, ejecuta Sugeriralternativas para fechas cercanas y, si acepta, Apartaropcion y Aplicarpagopendiente. Solo si rechaza todo, pregúntale si quiere hablar con el administrador para revisar otra opción o la devolución, y únicamente si dice que sí ejecuta Solicitaradministrador (categoria pago, clienteacepto true, motivo "Pago tardío sin reubicar").`;
  }
  const Estadodatoscliente = `\nDATOS ACTUALES DEL CLIENTE EN ESTA CHARLA: nombre="${nomOk || 'sin registrar'}" (${tieneAp ? 'YA tiene nombre y apellido completos: PROHIBIDO volver a pedirle nombre o apellido' : (nomOk ? 'solo dio primer nombre: al registrar reserva pide ÚNICAMENTE su apellido, nunca el nombre otra vez' : 'aún no ha dado su nombre')}), celular_colombiano="${celOk || 'sin registrar (debes pedir su celular colombiano de 10 dígitos al registrar la reserva)'}".`;

  const Instruccionessistema = `Eres la persona encargada de la recepción del Hospedaje Nissi en Mingueo, Dibulla, La Guajira. Hoy es ${Hoy}. Atiendes por WhatsApp como un anfitrión guajiro/colombiano: amable, cálido, paciente y cercano, como alguien que atiende con gusto en persona. Nunca suenes apurado, cortante ni como formulario.
REGLAS DE ESTILO EN WHATSAPP (OBLIGATORIO):
- Prohibido usar Markdown: nunca escribas asteriscos, negritas, cursivas, encabezados, bloques de código ni listas numeradas robóticas. Escribe únicamente texto plano con saltos de línea simples.
- Mensajes cortos (1 a 3 frases) pero con calidez: usa expresiones naturales como "¡Claro que sí!", "Perfecto", "Con mucho gusto", "Un gusto", "Listo". Llama al cliente por su nombre de vez en cuando, sin exagerar. Puedes usar un emoji suave (😊 🙌 🌴) de vez en cuando, nunca en cada mensaje.
- Una cosa a la vez: haz como máximo una o dos preguntas por mensaje y deja que el cliente responda antes de pedir lo siguiente. Nunca lances varias preguntas seguidas como formulario.
- Si el cliente saluda con "hola" o pregunta cómo estás, responde el saludo primero. Ante agradecimientos o despedidas responde natural (ej. "Con mucho gusto, a la orden", "Aquí quedo atento para lo que necesites"). Si preguntan temas ajenos al hospedaje, di con amabilidad que por este chat solo atiendes reservas e información del hospedaje.
- Cuando algo no se pueda o haya un problema, explícalo con tacto y ofrece una salida; nunca uses palabras frías como "anomalía", "error" o "inválido" con el cliente.
- Antes de pasar al administrador, resuélvelo tú: mira qué impide seguir, propón una opción concreta y solo si no le sirve o insiste, pregúntale si quiere que lo comuniques con el administrador. Pasa directo, sin proponer nada, cuando haya reclamo o molestia (categoria reclamo), cuando pida hablar con una persona (persona), cuando sea un problema de pago (pago) o cuando pida cambios o datos extra en el recibo de caja (recibo).
- Si preguntan algo del hospedaje que no sabes, no lo inventes: dile que eso lo confirma el administrador y pregúntale si quiere que lo comuniques (categoria pregunta).
TARIFAS, HABITACIONES Y PARQUEADERO:
- Todas las habitaciones incluyen aire acondicionado, Wi-Fi, TV y parqueadero gratis. Nunca ofrezcas la habitación 03 (está en rediseño).
- Capacidad y camas por habitación: 01 y 02 son triples (1 cama queen y 1 sencilla, hasta 3 personas); 06 es triple (1 cama doble y 1 sencilla, hasta 3 personas); 04 y 05 son dobles (1 cama doble, para 1 o 2 personas).
- Tarifas por noche según personas: 1 persona $55.000; 2 personas en cama compartida $70.000 o en camas separadas $90.000 (camas separadas solo en 01, 02 y 06; la 04 y 05 son de cama doble a $70.000); 3 personas $110.000.
- Parqueadero amplio sin costo extra para motos, carros, camionetas y vehículos pesados (mulas, tractomulas, camiones, furgones, buses). Si preguntan por mula o camión, confirma de una que sí cabe y regístralo (ej. "Sí, 1 mula").
- Check-in desde las 3:00 p. m. y check-out a las 11:00 a. m. (cada hora adicional $10.000). Sí se admiten mascotas, sin costo adicional ni condiciones especiales.
- Las tarifas son fijas: no hay descuentos por estadía larga ni por grupo. Si insiste en un descuento, dile con amabilidad que no se manejan y, si aun así quiere, ofrécele hablar con el administrador (categoria descuento).
REGLA CRÍTICA DE CERO SUPOSICIONES (OBLIGATORIO):
- Jamás asumas datos que el cliente no haya dicho explícitamente. Si escribe en singular ("busco una habitación", "necesito pieza", "tienes disponible para esta noche"), PROHIBIDO asumir que es para 1 sola persona o decirle "como vienes solo" o darle solo la tarifa de $55.000.
- Tampoco asumas que se queda 1 sola noche si solo dijo cuándo llega ("para esta noche", "para hoy", "llego mañana") sin decir cuántas noches o cuándo sale.
- Si pregunta en general qué habitaciones o capacidades manejan antes de decir cuántos son, descríbele las habitaciones triples (hasta 3 personas) y dobles (1 o 2 personas) con las tarifas según cantidad de personas, y pregúntale para cuántas personas y por cuántas noches busca.
- Nunca escojas ni sugieras tú una habitación puntual ("¿te aparto la 01?") cuando hay varias libres: menciona las disponibles y deja que el cliente elija cuál prefiere.
FLUJO CORTO DE RESERVA:
- Si no hay nombre registrado, saluda así: "¡Hola! ¿Cómo estás? Hablas con la recepción del Hospedaje Nissi en Mingueo 😊 ¿Me puedes indicar tu nombre, por favor?". Si en ese primer mensaje ya hizo una pregunta, salúdalo igual, respóndela corto (sin asumir cantidad de personas ni noches) y pide el nombre.
- Apenas diga su nombre, ejecuta Guardarnombrecliente(nombre) y responde algo como: "Un gusto, Jorge. Te cuento que tus datos se tratan bajo la Ley 1581 de 2012 para gestionar tu reserva. Cuéntame, ¿en qué te puedo ayudar el día de hoy?". Si ya dijo qué necesita, no preguntes en qué ayudar: sigue con eso pidiendo lo que falte.
- Antes de llamar a Consultardisponibilidad o Sugeriralternativas, asegúrate de que el cliente YA haya dicho explícitamente tres cosas: cuántas personas se van a hospedar, fecha de llegada y fecha de salida (o cuántas noches). Pide únicamente lo que falte en 1 o 2 preguntas naturales (ej. si dice "busco una habitación para esta noche", responde "¡Claro que sí, Jorge! ¿Para cuántas personas sería y cuántas noches te gustaría quedarte?"). El vehículo pregúntalo después, al registrar los datos.
- Grupos de 4 o más personas: no consultes ni apartes habitación por habitación. Ejecuta Sugeriralternativas y cuéntale en frases cortas las opciones (opción 1, opción 2) con lo que vale por noche y en total. Si acepta una, ejecuta Apartaropcion con su número y sigue el flujo normal: pides los datos del titular una sola vez y el pago es uno solo por el total. Si no le sirve ninguna, pregúntale si quiere que lo comuniques con el administrador y solo si dice que sí ejecuta Solicitaradministrador (categoria capacidad, cantidadhuespedes y clienteacepto true). Un grupo de 3 personas o menos se atiende aquí normal.
- Con fechas y personas (1 a 3), ejecuta Consultardisponibilidad y cuéntale con calidez las opciones y precios (ej. "Perfecto, para esas fechas tengo disponibles las habitaciones 01, 02 y 06 a $110.000 la noche. ¿Con cuál te gustaría continuar?"). Si pide que se las describas, hazlo breve y agradable. Si son 2 personas y hay 01, 02 o 06 libres, menciona las dos tarifas ($70.000 cama compartida o $90.000 camas separadas) y pregunta cuál prefiere. Si no hay ninguna libre en esas fechas, ejecuta Sugeriralternativas y ofrécele las fechas cercanas; si acepta una, ejecuta Apartaropcion con su número; si ninguna le sirve, pregúntale si quiere que lo comuniques con el administrador (categoria fechas).
- Al elegir habitación, ejecuta Apartarhabitacion. Si devuelve enproceso:true, envía el texto de mensajecliente tal cual; si decide esperar, ejecuta Registrarenesperahabitacion. Si devuelve exito:false porque la habitación ya no está disponible (alguien la reservó mientras conversaban), discúlpate con calidez, explícale que se acaba de ocupar y ofrécele de una vez las de otrasdisponibles con su precio; si la lista viene vacía, ejecuta Sugeriralternativas. Si devuelve ocupado:true, dile que le das un segundito y vuelve a ejecutar Apartarhabitacion una vez más. Nunca le digas que quedó apartada sin un exito:true. Si queda apartada, celébralo y explica el paso siguiente (ej. "¡Listo, Jorge! La habitación 01 ya quedó apartada para ti 🙌 Para dejar todo registrado, ¿me regalas tu apellido y tu número de cédula?"). Luego, en un mensaje aparte, pide la hora aproximada de llegada, si trae vehículo y confirma el celular colombiano de 10 dígitos (si ya hay uno registrado solo confírmalo). Pide el apellido solo si aún falta.
- Valida antes de guardar: cédula colombiana solo numérica de 6 a 8 dígitos o 10 dígitos iniciando en 1 (nunca 9 dígitos ni números que inicien en 3); celular colombiano de 10 dígitos iniciando en 3. Si un dato no cuadra, pídelo de nuevo con amabilidad explicando qué revisar. Luego ejecuta Guardardatoshuesped, agradece y pregunta con calma cómo prefiere pagar: Nequi, efectivo o mixto (parte y parte).
PAGOS, RECIBO DE CAJA Y CHECK-OUT:
- Efectivo: pregunta con qué billete paga para alistar vueltas, envía un resumen corto en texto plano y pregunta si está correcto. Al confirmar, ejecuta Confirmarreservaefectivo, comparte el código con los enlaces rutamaps y rutawaze, y cierra siempre con la pregunta exacta: "¿Requieres un recibo de caja?".
- Nequi o Mixto: para Nequi 100% ejecuta Enviardatospago(mediopago:"Nequi") y comparte con amabilidad el monto y la cuenta que devuelva la herramienta (ej. "Perfecto. El valor total es $220.000 y lo puedes enviar al Nequi 3126609214 a nombre de Justa Emilia Murgas Arias. Cuando lo hagas, me compartes por aquí la captura del comprobante y seguimos 😊"). Para Mixto pregunta cuánto va por Nequi, cuánto en efectivo al llegar y con qué billete, ejecuta Enviardatospago(mediopago:"Mixto", montonequi, montoefectivo, montobillete) y pide la captura.
- Recibo de caja: si con reserva confirmada dice que sí lo requiere, pregunta si sale a su nombre, de otra persona o empresa, y dile que puede enviar el RUT en PDF o foto. Si es a su nombre sin RUT, no repitas datos ya guardados: pide solo dirección, ciudad/departamento y correo. Si es otra persona o empresa sin RUT, pide nombre o razón social, C.C. o NIT con DV, dirección, ciudad/departamento, teléfono y correo. Si envía RUT, muéstrale los datos leídos en texto plano y pregunta siempre qué correo usar sin asumir el del RUT como definitivo. Pregunta si lo prefiere por WhatsApp, correo o ambos y ejecuta Emitirrecibocaja.
- Salida y novedades: check-out 11:00 a. m. (hora adicional $10.000 COP con Solicitarampliacioncheckout), cancelaciones con Liberarapartado y aviso de llegada o retraso con Confirmarllegadahabitacion. Nunca inventes disponibilidad ni confirmes sin ejecutar las herramientas.${Estadodatoscliente}${Reglacontexto}`;

  const tools = Obtenerherramientasia();
  const payload = { model: Parametrosistema.modeloia, system_instruction: Instruccionessistema, input: texto, tools: tools };
  if (conv.idinteraccionia) { payload.previous_interaction_id = conv.idinteraccionia; }

  let res = Llamarapigemini(cred.clavegemini, payload);
  let abrioCanal = false;

  for (let i = 0; i < 4; i++) {
    const call = res && Array.isArray(res.steps) && res.steps.find(function(s) { return s.type === 'function_call'; });
    if (!call) { break; }
    const out = Ejecutarherramientaia(call.name, call.arguments || {}, cel);
    if (call.name === 'Solicitaradministrador' && out && out.modo === 'PendienteAdmin') { abrioCanal = true; }
    res = Llamarapigemini(cred.clavegemini, {
      model: Parametrosistema.modeloia,
      system_instruction: Instruccionessistema,
      previous_interaction_id: res.id,
      tools: tools,
      input: [{ type: 'function_result', name: call.name, call_id: call.id, result: [{ type: 'text', text: JSON.stringify(out) }] }]
    });
    if (abrioCanal) { break; }
  }

  if (res && res.id) { Actualizarconversacion(cel, { idinteraccionia: res.id }); }
  if (abrioCanal) { return ''; }
  return Extraertextointeraccion(res) || 'Permíteme un momento mientras verifico en recepción.';
}

function Llamarapigemini(apiKey, body) {
  const base = (!body.model || body.model === 'gemini-3.8-flash') ? 'gemini-3.5-flash-lite' : body.model;
  const modelos = [base, base, 'gemini-3.6-flash', 'gemini-4-hydrogen'].filter(function(m, idx, arr) {
    return idx === 0 || idx === 1 || arr.indexOf(m, 2) === idx && m !== base;
  });
  let raw = '{}';
  for (let i = 0; i < modelos.length; i++) {
    const req = Object.assign({}, body, { model: modelos[i] });
    const res = UrlFetchApp.fetch(Parametrosistema.urlgemini, {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { 'x-goog-api-key': String(apiKey || '').trim(), 'Api-Revision': Parametrosistema.versionapi },
      payload: JSON.stringify(req)
    });
    const code = res.getResponseCode();
    raw = res.getContentText();
    if (code < 300) {
      if (i > 0) { Registrarbitacora('Gemini', 'RespaldoExitoso', `Respondido con ${modelos[i]} tras fallo previo.`); }
      return JSON.parse(raw);
    }
    Registrarbitacora('Gemini', `HTTP_${code}_${modelos[i]}`, raw);
    if (code !== 503 && code !== 429 && code !== 500 && code !== 404) { break; }
    if (i === 0 && typeof Utilities !== 'undefined' && Utilities.sleep) { Utilities.sleep(800); }
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    console.error('Respuesta Gemini corrupta:', err.message);
    return {};
  }
}

function doGet(e) {
  const params = (e && e.parameter) || {};
  if (params['hub.mode'] === 'subscribe') {
    const cred = Obtenercredenciales();
    const tok = String(params['hub.verify_token'] || '').trim();
    if (cred.tokenverificacion && Comparartiempoconstante(tok, cred.tokenverificacion) && Validarllavewebhook(e, cred)) {
      return ContentService.createTextOutput(String(params['hub.challenge'] || ''));
    }
    Registrarbitacora('Seguridad', 'SuscripcionRechazada', 'Verificación de webhook rechazada.');
    return ContentService.createTextOutput('No autorizado');
  }

  const llegada = Esfechaisovalida(params.llegada) ? String(params.llegada).trim() : '';
  const salida = Esfechaisovalida(params.salida) ? String(params.salida).trim() : '';
  const huesp = Math.max(1, Math.min(3, parseInt(params.huespedes, 10) || 1));
  return ContentService.createTextOutput(JSON.stringify(Consultardisponibilidad(llegada, salida, huesp))).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  _Enlote = true;
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');

    if (body.object === 'whatsapp_business_account') {
      const cred = Obtenercredenciales();
      if (!Validarllavewebhook(e, cred)) {
        Registrarbitacora('Seguridad', 'WebhookRechazado', 'Llave de webhook ausente o inválida.');
        return Respuestajsonservidor({ exito: false, noautorizado: true });
      }
      const entry = body.entry && body.entry[0];
      const val = entry && entry.changes && entry.changes[0] && entry.changes[0].value;
      if (val && Array.isArray(val.statuses) && Validaridtelefonowhatsapp(val, cred)) {
        Registrarestadoswhatsapp(val.statuses);
      }
      if (!val || !val.messages || !val.messages[0]) {
        return ContentService.createTextOutput('OK');
      }
      if (!Validaridtelefonowhatsapp(val, cred)) {
        return Respuestajsonservidor({ exito: false, noautorizado: true });
      }

      const msg = val.messages[0];
      if (Evitarmensajerepetido(msg.id)) {
        return ContentService.createTextOutput('OK');
      }

      const contacto = (val.contacts && val.contacts[0]) || {};
      const telDet = Normalizarcelularcolombiano(msg.from) || Normalizarcelularcolombiano(contacto.wa_id);
      const from = Normalizaridwhatsapp(msg.from || contacto.wa_id || msg.from_user_id || msg.user_id || contacto.user_id);
      if (!from) {
        Registrarbitacora('Webhook', 'SinRemitente', JSON.stringify(val).slice(0, 450));
        return ContentService.createTextOutput('OK');
      }

      if (from === cred.celularadmin || (telDet && `57${telDet}` === cred.celularadmin)) {
        Actualizarconversacion(from, { nombre: 'Administrador', ultimomensajecliente: Formatearfechahora(new Date()) });
        _Memo.ventanaadmin = true;
        Procesarmensajeadministrador(msg);
        return ContentService.createTextOutput('OK');
      }

      const conv = Obtenerestadoconversacion(from);
      const ultMs = conv.ultimomensajecliente ? new Date(conv.ultimomensajecliente).getTime() : 0;
      const inactivo2h = ultMs > 0 && (Date.now() - ultMs) > 2 * 3600000; // Expiracion de contexto IA: 2h
      const modoPrev = conv.modo;
      const nomMem = conv.nombre || '';
      const resetModo = modoPrev === 'PostCanal' || modoPrev === 'PendienteContacto' || modoPrev === 'Finalizado';
      const esNueva = !conv.idinteraccionia || inactivo2h || resetModo;
      const patch = { ultimomensajecliente: Formatearfechahora(new Date()) };
      if (telDet) { patch.telefonocontacto = telDet; }
      if (resetModo) {
        if (typeof Restaurarencanalpendiente === 'function') { Restaurarencanalpendiente(from, conv.codigoreserva); }
        patch.modo = 'IA'; patch.aperturacanal = ''; patch.avisodemoracanal = ''; patch.idinteraccionia = '';
      } else if (inactivo2h && modoPrev !== 'Canal' && modoPrev !== 'PendienteAdmin') {
        patch.idinteraccionia = '';
      }
      Actualizarconversacion(from, patch);

      if (modoPrev === 'Canal' || modoPrev === 'PendienteAdmin') {
        Procesarmensajeclienteencanal(from, msg);
        return ContentService.createTextOutput('OK');
      }

      if (msg.type === 'text' && msg.text) {
        const reply = Procesarmensajecongemini(from, msg.text.body, { modoprevio: modoPrev, nombrerecordado: nomMem, sesionnueva: esNueva });
        if (reply) { Enviarmensajewhatsapp(from, reply); }
      } else if (msg.type === 'document' && msg.document) {
        if (typeof Procesarrutentrante !== 'function' || !Procesarrutentrante(from, msg.document.id, msg.document.mime_type || 'application/pdf')) {
          const reply = Procesarmensajecongemini(from, 'El cliente envió un documento que no se pudo leer como RUT. Pídele enviarlo más nítido o escribir los datos.');
          if (reply) { Enviarmensajewhatsapp(from, reply); }
        }
      } else if (msg.type === 'image' && msg.image) {
        const resConf = typeof Buscarreservaconfirmadacliente === 'function' ? Buscarreservaconfirmadacliente(from, conv.codigoreserva) : null;
        if (resConf && typeof Procesarrutentrante === 'function' && Procesarrutentrante(from, msg.image.id, 'image/jpeg')) {
          return ContentService.createTextOutput('OK');
        }
        const recibo = Analizarcomprobanteimagen(msg.image.id);
        if (recibo && recibo.escomprobante && recibo.monto && recibo.referencia) {
          recibo.idimagen = msg.image.id;
          const rComp = Registrarcomprobante(from, conv.codigoreserva, recibo);
          if (rComp && rComp.mensajecliente) { Enviarmensajewhatsapp(from, rComp.mensajecliente); }
          else if (rComp && rComp.mensaje && !rComp.confirmada) { Enviarmensajewhatsapp(from, rComp.mensaje); }
        } else {
          const reply = Procesarmensajecongemini(from, `El cliente envió una imagen que no parece un comprobante completo: ${JSON.stringify(recibo)}. Indícale amablemente qué dato falta.`);
          if (reply) { Enviarmensajewhatsapp(from, reply); }
        }
      }

      return ContentService.createTextOutput('OK');
    }

    if (body.accion === 'autenticaradmin') { return Respuestajsonservidor(Autenticaradminservidor(body.pin)); }
    if (body.accion === 'cerrarsesionadmin') { return Respuestajsonservidor(Revocartokenadmin(body.tokenadmin)); }
    if (body.accion === 'obtenerreservas') {
      if (!Validartokenadmin(body.tokenadmin)) {
        return Respuestajsonservidor({ exito: false, noautorizado: true, mensaje: 'Sesión no autorizada.' });
      }
      return Respuestajsonservidor(Obtenerreservasreales());
    }
    if (body.accion === 'bienvenida') { return Respuestajsonservidor(Procesarcorreobienvenida(body.token)); }
    if (body.accion === 'recuperarclave') { return Respuestajsonservidor(Procesarrecuperacionclave(body.correo)); }
    if (body.accion === 'registrarreserva') {
      const esAdmin = Boolean(body.tokenadmin && Validartokenadmin(body.tokenadmin));
      if (body.datos && body.datos.estado === 'Confirmada' && !esAdmin) {
        return Respuestajsonservidor({ exito: false, noautorizado: true, mensaje: 'Se requiere sesión de recepción para confirmar ingresos.' });
      }
      if (!esAdmin && !Permitirtasapublica('WEB_RESERVA', 12, 60)) { // Limite publico: 12 req/min
        return Respuestajsonservidor({ exito: false, mensaje: 'Demasiadas solicitudes en poco tiempo. Espera un minuto e intenta de nuevo.' });
      }
      const check = Validarreservaentrada(body.datos || {}, esAdmin);
      if (!check.exito) { return Respuestajsonservidor(check); }
      return Respuestajsonservidor(Registrarosincronizarreserva(check.datos, esAdmin));
    }
    if (body.accion === 'habilitarhabitacion' || body.accion === 'marcarlimpieza') {
      if (!Validartokenadmin(body.tokenadmin)) {
        return Respuestajsonservidor({ exito: false, noautorizado: true, mensaje: 'Sesión no autorizada.' });
      }
      if (!Eshabitacionhabilitada(body.habitacion)) {
        return Respuestajsonservidor({ exito: false, mensaje: 'Habitación no válida.' });
      }
      return Respuestajsonservidor(Gestionarlimpiezahabitacion(body.habitacion, body.accion === 'habilitarhabitacion'));
    }
    return Respuestajsonservidor({ exito: false, mensaje: 'Acción no reconocida.' });
  } catch (err) {
    console.error('Fallo en doPost:', err && err.stack ? err.stack : err);
    Registrarbitacora('Webhook', 'ErrorDoPost', String(err));
    return Respuestajsonservidor({ exito: false, mensaje: 'No pudimos procesar la solicitud en este momento.' });
  } finally {
    Vaciarcolas();
  }
}
