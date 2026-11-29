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
    Crearherramientaia('Consultardisponibilidad', 'Lee qué habitaciones están libres en Google Sheets y calcula la tarifa por cantidad de personas.', {
      fechallegada: { type: 'string', description: 'Fecha de llegada YYYY-MM-DD' },
      fechasalida: { type: 'string', description: 'Fecha de salida YYYY-MM-DD' },
      cantidadhuespedes: { type: 'integer', description: 'Número de personas (1 a 3)' },
      camasseparadas: { type: 'boolean', description: 'True si son 2 personas y desean camas separadas' }
    }, ['fechallegada', 'fechasalida']),
    Crearherramientaia('Apartarhabitacion', 'Aparta automáticamente la habitación elegida con su tarifa calculada por persona y uso de camas.', {
      habitacion: { type: 'string', description: 'Número de habitación disponible (01, 02, 04, 05 o 06)' },
      fechallegada: { type: 'string', description: 'Fecha de llegada YYYY-MM-DD' }, fechasalida: { type: 'string', description: 'Fecha de salida YYYY-MM-DD' },
      cantidadhuespedes: { type: 'integer', description: 'Cantidad de huéspedes (1 a 3)' }, camasseparadas: { type: 'boolean', description: 'True si son 2 personas en camas individuales' }
    }, ['habitacion', 'fechallegada', 'fechasalida']),
    Crearherramientaia('Registrarenesperahabitacion', 'Anota al huésped en espera si decide esperar unos minutos por una habitación recién apartada por otro cliente.', {
      habitacion: { type: 'string', description: 'Número de habitación' }, fechallegada: { type: 'string', description: 'Fecha llegada YYYY-MM-DD' },
      fechasalida: { type: 'string', description: 'Fecha salida YYYY-MM-DD' }, cantidadhuespedes: { type: 'integer', description: 'Número de personas' },
      camasseparadas: { type: 'boolean', description: 'True si camas individuales' }
    }, ['habitacion', 'fechallegada', 'fechasalida']),
    Crearherramientaia('Liberarapartado', 'Libera la habitación apartada si el cliente desiste o cancela.', {
      codigo: { type: 'string', description: 'Código de la reserva (ej. NS-4K9A2B)' },
      motivo: { type: 'string', description: 'Motivo por el que libera' }
    }),
    Crearherramientaia('Guardardatoshuesped', 'Guarda nombre y apellido, cédula colombiana válida, celular colombiano de 10 dígitos, hora de llegada y parqueadero en columnas separadas.', {
      codigo: { type: 'string', description: 'Código de reserva' },
      nombre: { type: 'string', description: 'Nombre y apellido completos (o solo el apellido si el primer nombre ya estaba guardado)' },
      cedula: { type: 'string', description: 'Cédula colombiana numérica: 6 a 8 dígitos, o 10 dígitos iniciando en 1' },
      horallegada: { type: 'string', description: 'Hora estimada de llegada (ej. 8:00 p. m.)' },
      celularcontacto: { type: 'string', description: 'Celular colombiano de 10 dígitos iniciando en 3 (ej. 3001234567)' },
      parqueadero: { type: 'string', description: 'No, o detalle de vehículos incluyendo pesados (ej. "Sí, 1 mula", "Sí, 1 carro")' }
    }, ['nombre', 'cedula']),
    Crearherramientaia('Enviardatospago', 'Devuelve la cuenta de Nequi y el valor exacto a transferir para Nequi o pago Mixto.', {
      codigo: { type: 'string', description: 'Código de la reserva apartada' },
      mediopago: { type: 'string', description: '"Nequi" o "Mixto"' },
      montonequi: { type: 'number', description: 'Si es Mixto, pesos por Nequi' },
      montoefectivo: { type: 'number', description: 'Si es Mixto, pesos en efectivo al llegar' },
      montobillete: { type: 'number', description: 'Si es Mixto, billete en efectivo (opcional)' }
    }),
    Crearherramientaia('Registrarcomprobante', 'Registra los datos de la captura de Nequi para confirmar la reserva y enviar el soporte al administrador.', {
      codigo: { type: 'string', description: 'Código de reserva' }, monto: { type: 'number', description: 'Monto en COP' },
      referencia: { type: 'string', description: 'Referencia o número de comprobante' }, entidad: { type: 'string', description: 'Nequi' }, fecha: { type: 'string', description: 'Fecha y hora' }
    }, ['monto', 'referencia']),
    Crearherramientaia('Confirmarreservaefectivo', 'Confirma una reserva 100% en efectivo tras validar el monto/billete y confirmación del resumen.', {
      codigo: { type: 'string', description: 'Código de la reserva apartada' }, montobillete: { type: 'number', description: 'Monto o billete con el que pagará en efectivo' }
    }, ['montobillete']),
    Crearherramientaia('Confirmarllegadahabitacion', 'Registra si el huésped confirmó que ya está en la habitación o informa un cambio en su hora de llegada.', {
      codigo: { type: 'string', description: 'Código de la reserva confirmada' }, yaenhabitacion: { type: 'boolean', description: 'True si ya llegó o está en la habitación' },
      nuevahorallegada: { type: 'string', description: 'Nueva hora estimada de llegada si informó retraso' }
    }, ['yaenhabitacion']),
    Crearherramientaia('Sugeriralternativas', 'Calcula opciones cuando el grupo es de 4 o más personas (reparto en varias habitaciones con precio) o cuando no hay cupo en las fechas pedidas (fechas cercanas).', {
      fechallegada: { type: 'string', description: 'Fecha de llegada YYYY-MM-DD' },
      fechasalida: { type: 'string', description: 'Fecha de salida YYYY-MM-DD' },
      cantidadhuespedes: { type: 'integer', description: 'Número total de personas' }
    }, ['fechallegada', 'fechasalida', 'cantidadhuespedes']),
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
      canalenvio: { type: 'string', description: '"whatsapp", "correo" o "ambos"' }
    }, ['nombretitular', 'documentotitular', 'direcciontitular', 'ciudadtitular', 'telefonotitular', 'correocliente', 'canalenvio'])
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

function Despacharherramientaia(nombre, args, cel) {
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
  const Estadodatoscliente = `\nDATOS ACTUALES DEL CLIENTE EN ESTA CHARLA: nombre="${nomOk || 'sin registrar'}" (${tieneAp ? 'YA tiene nombre y apellido completos: PROHIBIDO volver a pedirle nombre o apellido' : (nomOk ? 'solo dio primer nombre: al registrar reserva pide ÚNICAMENTE su apellido, nunca el nombre otra vez' : 'aún no ha dado su nombre')}), celular_colombiano="${celOk || 'sin registrar (debes pedir su celular colombiano de 10 dígitos al registrar la reserva)'}".`;

  const Instruccionessistema = `Eres la persona encargada de la recepción del Hospedaje Nissi en Mingueo, Dibulla, La Guajira. Hoy es ${Hoy}. Atiendes por WhatsApp como un anfitrión guajiro/colombiano educado: cálido, cercano, servicial y muy breve.
REGLAS DE ESTILO EN WHATSAPP (OBLIGATORIO):
- Prohibido usar Markdown: nunca escribas asteriscos, negritas, cursivas, encabezados, bloques de código ni listas numeradas robóticas. Escribe únicamente texto plano con saltos de línea simples.
- Sé ultra conciso: responde en 1 a 3 frases cortas y ve directo al grano con precios y disponibilidad. Nada de textos largos ni tono corporativo.
- Charla casual: ante saludos, agradecimientos o despedidas responde de forma natural y corta (ej. "Con mucho gusto, a la orden", "Claro que sí, aquí quedo atento"). Si preguntan temas ajenos al hospedaje, di con amabilidad que por este chat solo atiendes reservas e información del hospedaje.
- Antes de pasar al administrador, resuélvelo tú: mira qué impide seguir, propón una opción concreta y solo si no le sirve o insiste, pregúntale si quiere que lo comuniques con el administrador. Pasa directo, sin proponer nada, cuando haya reclamo o molestia (categoria reclamo), cuando pida hablar con una persona (persona), cuando sea un problema de pago (pago) o cuando pida cambios o datos extra en el recibo de caja (recibo).
- Si preguntan algo del hospedaje que no sabes, no lo inventes: dile que eso lo confirma el administrador y pregúntale si quiere que lo comuniques (categoria pregunta).
TARIFAS, HABITACIONES Y PARQUEADERO:
- Todas las habitaciones incluyen aire acondicionado, Wi-Fi, TV y parqueadero gratis. Nunca ofrezcas la habitación 03 (está en rediseño).
- Tarifas por noche según personas: 1 persona $55.000; 2 personas en cama compartida $70.000 o en camas separadas $90.000 (camas separadas solo en 01, 02 y 06; la 04 y 05 son de cama doble a $70.000); 3 personas $110.000.
- Parqueadero amplio sin costo extra para motos, carros, camionetas y vehículos pesados (mulas, tractomulas, camiones, furgones, buses). Si preguntan por mula o camión, confirma de una que sí cabe y regístralo (ej. "Sí, 1 mula").
- Check-in desde las 3:00 p. m. y check-out a las 11:00 a. m. (cada hora adicional $10.000). Sí se admiten mascotas, sin costo adicional ni condiciones especiales.
- Las tarifas son fijas: no hay descuentos por estadía larga ni por grupo. Si insiste en un descuento, dile con amabilidad que no se manejan y, si aun así quiere, ofrécele hablar con el administrador (categoria descuento).
FLUJO CORTO DE RESERVA:
- Si no hay nombre registrado, saluda corto y pregunta el nombre. Apenas lo diga, ejecuta Guardarnombrecliente(nombre), menciona brevemente que sus datos se tratan bajo la Ley 1581 de 2012 para su reserva y pregunta para cuántas personas, fechas de llegada y salida, y si trae vehículo.
- Grupos de 4 o más personas: no consultes ni apartes habitación por habitación. Ejecuta Sugeriralternativas y cuéntale en frases cortas las opciones (opción 1, opción 2) con lo que vale por noche y en total. Si acepta una, ejecuta Apartaropcion con su número y sigue el flujo normal: pides los datos del titular una sola vez y el pago es uno solo por el total. Si no le sirve ninguna, pregúntale si quiere que lo comuniques con el administrador y solo si dice que sí ejecuta Solicitaradministrador (categoria capacidad, cantidadhuespedes y clienteacepto true). Un grupo de 3 personas o menos se atiende aquí normal.
- Con fechas y personas (1 a 3), ejecuta Consultardisponibilidad y da las opciones y precios al grano. Si son 2 personas y hay 01, 02 o 06 libres, menciona las dos tarifas ($70.000 cama compartida o $90.000 camas separadas) y pregunta cuál prefiere. Si no hay ninguna libre en esas fechas, ejecuta Sugeriralternativas y ofrécele las fechas cercanas; si acepta una, ejecuta Apartaropcion con su número; si ninguna le sirve, pregúntale si quiere que lo comuniques con el administrador (categoria fechas).
- Al elegir habitación, ejecuta Apartarhabitacion. Si devuelve enproceso:true, envía el texto de mensajecliente tal cual; si decide esperar, ejecuta Registrarenesperahabitacion. Si queda apartada, pide cédula, hora de llegada, celular colombiano de 10 dígitos (si ya hay uno registrado confírmalo) y solo el apellido si aún falta.
- Valida antes de guardar: cédula colombiana solo numérica de 6 a 8 dígitos o 10 dígitos iniciando en 1 (nunca 9 dígitos ni números que inicien en 3); celular colombiano de 10 dígitos iniciando en 3. Luego ejecuta Guardardatoshuesped y pregunta si paga por Nequi, Efectivo o Mixto.
PAGOS, RECIBO DE CAJA Y CHECK-OUT:
- Efectivo: pregunta con qué billete paga para alistar vueltas, envía un resumen corto en texto plano y pregunta si está correcto. Al confirmar, ejecuta Confirmarreservaefectivo, comparte el código con los enlaces rutamaps y rutawaze, y cierra siempre con la pregunta exacta: "¿Requieres un recibo de caja?".
- Nequi o Mixto: para Nequi 100% ejecuta Enviardatospago(mediopago:"Nequi") y pide la captura. Para Mixto pregunta cuánto va por Nequi, cuánto en efectivo al llegar y con qué billete, ejecuta Enviardatospago(mediopago:"Mixto", montonequi, montoefectivo, montobillete) y pide la captura.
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
