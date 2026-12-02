// MaquiPro - Control por voz, gestos con MediaPipe y visor 3D
// Todas las acciones son simuladas dentro de la web

const $ = (id) => document.getElementById(id);

// --- Registro de tareas y acciones ---
let tasks = [];

const ACTION_FEEDBACK = {
  "Abrir puerta": "Acceso de carga: apertura registrada.",
  "Cerrar puerta": "Acceso de carga: cierre registrado.",
  "Iniciar carga": "Operación de carga iniciada.",
  "Pausar operación": "Operación pausada.",
  "Detener equipos": "Orden de parada registrada.",
  "Confirmar tarea": "Tarea confirmada.",
  "Cancelar acción": "Acción cancelada."
};

function notify(message) {
  const toast = $("toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(notify._timer);
  notify._timer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function renderTasks() {
  const countEl = $("taskCount");
  const list = $("taskList");
  if (!countEl || !list) return;

  countEl.textContent = `${tasks.length} ${tasks.length === 1 ? "tarea" : "tareas"}`;
  list.innerHTML = "";

  if (!tasks.length) {
    list.innerHTML =
      '<p class="hint">Todavía no hay tareas registradas. Utiliza la voz, los gestos o los botones de prueba.</p>';
    return;
  }

  tasks.forEach((task) => {
    const row = document.createElement("div");
    row.className = `taskrow${task.done ? " done" : ""}`;

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = task.done;
    checkbox.setAttribute("aria-label", `Marcar ${task.action} como completada`);
    checkbox.addEventListener("change", () => {
      task.done = checkbox.checked;
      renderTasks();
    });

    const label = document.createElement("span");
    label.innerHTML = `<strong>${task.action}</strong> · ${task.feedback} <em>(${task.source})</em>`;

    const time = document.createElement("small");
    time.className = "tasktime";
    time.textContent = task.time;

    row.appendChild(checkbox);
    row.appendChild(label);
    row.appendChild(time);
    list.appendChild(row);
  });
}

function executeAction(action, source = "Interfaz") {
  const allowed = Object.keys(ACTION_FEEDBACK);
  if (!allowed.includes(action)) {
    notify("Acción no válida");
    return null;
  }

  // Marca como hecha la última tarea pendiente al confirmar
  if (action === "Confirmar tarea") {
    for (let i = tasks.length - 1; i >= 0; i--) {
      if (!tasks[i].done) {
        tasks[i].done = true;
        break;
      }
    }
  }

  const feedback = ACTION_FEEDBACK[action];
  const time = new Date().toLocaleTimeString("es-ES");

  tasks.push({
    action,
    source,
    feedback,
    time,
    done: action === "Confirmar tarea"
  });

  renderTasks();
  notify(`${feedback} (${source})`);
  return feedback;
}

// Botones manuales
document.querySelectorAll("[data-action]").forEach((btn) => {
  btn.addEventListener("click", () => executeAction(btn.dataset.action, "Botón"));
});

// Cambio entre pestañas de voz y gestos
document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t === tab));
    document.querySelectorAll(".modepanel").forEach((p) => p.classList.remove("active"));
    const isVoice = tab.dataset.tab === "voice";
    $(isVoice ? "voicePanel" : "handsPanel").classList.add("active");

    if (isVoice && cameraRunning) {
      stopCamera("Cámara detenida al cambiar al modo de voz.");
    }
  });
});

// --- Control por voz (Web Speech API) ---
const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let wantListening = false;

// Pasa el texto a minúsculas y quita tildes y signos
function normalizeText(text) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[.,;:!?¿¡"«»]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Comprueba si la frase coincide con algún comando
function interpretVoiceCommand(rawTranscript) {
  const clean = normalizeText(rawTranscript);

  const rules = [
    { action: "Abrir puerta", patterns: ["abrir puerta", "abre puerta", "abrir la puerta", "abre la puerta"] },
    { action: "Cerrar puerta", patterns: ["cerrar puerta", "cierra puerta", "cerrar la puerta", "cierra la puerta"] },
    { action: "Iniciar carga", patterns: ["iniciar carga", "inicia carga", "empezar carga", "comenzar carga"] },
    { action: "Pausar operación", patterns: ["pausar operacion", "pausar", "pausa operacion", "pausa la operacion"] },
    {
      action: "Detener equipos",
      patterns: [
        "detener maquina",
        "detener la maquina",
        "detener equipos",
        "detener los equipos",
        "parar maquina",
        "parar equipos"
      ]
    },
    { action: "Confirmar tarea", patterns: ["confirmar tarea", "confirma tarea", "confirmar la tarea"] }
  ];

  for (const rule of rules) {
    if (rule.patterns.some((p) => clean.includes(p))) {
      return rule.action;
    }
  }
  return null;
}

function initVoiceControl() {
  const micBtn = $("micBtn");
  const voiceStatus = $("voiceStatus");
  const voiceTranscript = $("voiceTranscript");
  const stateVoice = $("stateVoice");

  if (!micBtn || !voiceStatus || !voiceTranscript) return;

  if (!SpeechRecognitionAPI) {
    micBtn.disabled = true;
    voiceStatus.textContent = "Reconocimiento de voz no compatible en este navegador";
    voiceTranscript.textContent =
      "Este navegador no soporta Web Speech API. Utiliza los botones manuales inferiores como alternativa.";
    if (stateVoice) stateVoice.textContent = "Voz: no compatible";
    return;
  }

  recognition = new SpeechRecognitionAPI();
  recognition.lang = "es-ES";
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  recognition.onstart = () => {
    micBtn.classList.add("listening");
    voiceStatus.textContent = "Escuchando... Di un comando en español";
    if (stateVoice) stateVoice.textContent = "Voz: escuchando (micrófono activo)";
  };

  recognition.onresult = (event) => {
    let interimText = "";
    let finalText = "";

    for (let i = event.resultIndex; i < event.results.length; i++) {
      const transcript = event.results[i][0].transcript;
      if (event.results[i].isFinal) {
        finalText += transcript;
      } else {
        interimText += transcript;
      }
    }

    if (interimText) {
      voiceTranscript.textContent = `Escuchando: «${interimText.trim()}»`;
    }

    if (finalText.trim()) {
      const spoken = finalText.trim();
      const matchedAction = interpretVoiceCommand(spoken);

      if (matchedAction) {
        const feedback = executeAction(matchedAction, "Voz");
        voiceStatus.textContent = `Comando reconocido: «${matchedAction}»`;
        voiceTranscript.textContent = `Entendido: «${spoken}» → ${feedback}`;
      } else {
        voiceStatus.textContent = "Comando no reconocido";
        voiceTranscript.textContent = `Entendido: «${spoken}» — No coincide con ningún comando válido.`;
        notify("Comando de voz no reconocido");
      }
    }
  };

  recognition.onerror = (event) => {
    if (event.error === "no-speech") {
      voiceStatus.textContent = "Escuchando... (no se detectó voz todavía)";
      return;
    }

    wantListening = false;
    micBtn.classList.remove("listening");

    if (event.error === "not-allowed" || event.error === "service-not-allowed") {
      voiceStatus.textContent = "Permiso de micrófono denegado";
      voiceTranscript.textContent =
        "Has bloqueado el acceso al micrófono. Habilítalo en el navegador o utiliza los botones manuales.";
      if (stateVoice) stateVoice.textContent = "Voz: permiso denegado";
    } else if (event.error === "audio-capture") {
      voiceStatus.textContent = "No se encontró ningún micrófono";
      voiceTranscript.textContent =
        "Conecta un micrófono o utiliza los botones manuales de control.";
      if (stateVoice) stateVoice.textContent = "Voz: sin micrófono";
    } else if (event.error === "network") {
      voiceStatus.textContent = "Error de red en el servicio de voz";
      voiceTranscript.textContent =
        "El servicio de reconocimiento del navegador requiere conexión. Usa los botones manuales como respaldo.";
      if (stateVoice) stateVoice.textContent = "Voz: error de red";
    } else {
      voiceStatus.textContent = `Error de reconocimiento (${event.error})`;
      if (stateVoice) stateVoice.textContent = "Voz: error";
    }
  };

  recognition.onend = () => {
    // Si se corta solo en silencio, vuelve a escuchar
    if (wantListening) {
      try {
        recognition.start();
      } catch (_) {
        wantListening = false;
        micBtn.classList.remove("listening");
      }
    } else {
      micBtn.classList.remove("listening");
      if (!voiceStatus.textContent.includes("denegado") && !voiceStatus.textContent.includes("Error")) {
        voiceStatus.textContent = "Reconocimiento detenido";
      }
      if (stateVoice && !stateVoice.textContent.includes("denegado")) {
        stateVoice.textContent = "Voz: detenida";
      }
    }
  };

  micBtn.addEventListener("click", () => {
    if (!wantListening) {
      wantListening = true;
      try {
        recognition.start();
      } catch (_) {}
    } else {
      wantListening = false;
      recognition.stop();
    }
  });
}

// --- Control por gestos (MediaPipe) ---
const MEDIAPIPE_VERSION = "0.10.14";
const WASM_CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

// Líneas para dibujar el esqueleto de la mano
const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17]
];

let handLandmarker = null;
let mediaStream = null;
let cameraRunning = false;
let rafId = null;
let lastVideoTime = -1;
let lastProcessTime = 0;

// Tiempos de espera para evitar repeticiones y falsos positivos
const FRAME_INTERVAL_MS = 45;
const COOLDOWN_MS = 1800;
const STATIC_HOLD_MS = 650;
const CROSS_HOLD_MS = 500;

let lastTriggerTimestamp = 0;
let wristHistory = [];
let currentStaticCandidate = null;
let staticCandidateStart = 0;

async function loadHandLandmarker() {
  if (handLandmarker) return handLandmarker;

  let visionModule;
  try {
    visionModule = await import(`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/+esm`);
  } catch (_) {
    visionModule = await import(
      `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/vision_bundle.mjs`
    );
  }

  const { FilesetResolver, HandLandmarker } = visionModule;
  const filesetResolver = await FilesetResolver.forVisionTasks(WASM_CDN);

  try {
    handLandmarker = await HandLandmarker.createFromOptions(filesetResolver, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
      runningMode: "VIDEO",
      numHands: 2,
      minHandDetectionConfidence: 0.6,
      minHandPresenceConfidence: 0.6,
      minTrackingConfidence: 0.6
    });
  } catch (_) {
    // Si falla la GPU, usa CPU
    handLandmarker = await HandLandmarker.createFromOptions(filesetResolver, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: "CPU" },
      runningMode: "VIDEO",
      numHands: 2,
      minHandDetectionConfidence: 0.6,
      minHandPresenceConfidence: 0.6,
      minTrackingConfidence: 0.6
    });
  }

  return handLandmarker;
}

function dist2D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function getPalmCenter(lm) {
  const indices = [0, 5, 9, 13, 17];
  let x = 0;
  let y = 0;
  for (const idx of indices) {
    x += lm[idx].x;
    y += lm[idx].y;
  }
  return { x: x / indices.length, y: y / indices.length };
}

function getBoundingBox(lm) {
  let minX = 1, minY = 1, maxX = 0, maxY = 0;
  for (const p of lm) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

// Detecta mano abierta, pulgar arriba o puño cerrado
function classifySingleHandPose(lm) {
  const wrist = lm[0];

  // Comprueba si los 4 dedos están estirados o doblados
  const fingerPairs = [
    { tip: 8, pip: 6 },
    { tip: 12, pip: 10 },
    { tip: 16, pip: 14 },
    { tip: 20, pip: 18 }
  ];

  let extendedCount = 0;
  let foldedCount = 0;

  for (const { tip, pip } of fingerPairs) {
    const dTip = dist2D(lm[tip], wrist);
    const dPip = dist2D(lm[pip], wrist);
    if (dTip > dPip * 1.14) extendedCount++;
    if (dTip < dPip * 1.03) foldedCount++;
  }

  const thumbTip = lm[4];
  const thumbIp = lm[3];
  const thumbMcp = lm[2];
  const indexMcp = lm[5];
  const middleMcp = lm[9];

  // Pulgar arriba: pulgar levantado y dedos doblados
  const thumbPointingUp =
    thumbTip.y < thumbIp.y - 0.035 &&
    thumbTip.y < thumbMcp.y - 0.06 &&
    thumbTip.y < indexMcp.y - 0.03;

  if (thumbPointingUp && foldedCount >= 3) {
    return { gestureName: "Pulgar arriba", action: "Confirmar tarea" };
  }

  // Mano abierta: 4 dedos estirados y pulgar separado
  const thumbOpen = dist2D(thumbTip, indexMcp) > 0.095;
  if (extendedCount === 4 && thumbOpen) {
    return { gestureName: "Mano abierta", action: "Iniciar carga" };
  }

  // Puño cerrado: dedos doblados y pulgar recogido
  const thumbTucked = dist2D(thumbTip, middleMcp) < 0.145 && !thumbPointingUp;
  if (foldedCount === 4 && thumbTucked) {
    return { gestureName: "Puño cerrado", action: "Pausar operación" };
  }

  return null;
}

// Comprueba si hay dos manos juntas o cruzadas en el centro
function detectTwoHandsCrossedOrTogether(hands) {
  if (hands.length < 2) return false;

  const h1 = hands[0];
  const h2 = hands[1];

  const c1 = getPalmCenter(h1);
  const c2 = getPalmCenter(h2);

  const inCenter1 = c1.x >= 0.22 && c1.x <= 0.78 && c1.y >= 0.18 && c1.y <= 0.85;
  const inCenter2 = c2.x >= 0.22 && c2.x <= 0.78 && c2.y >= 0.18 && c2.y <= 0.85;
  if (!inCenter1 || !inCenter2) return false;

  const palmDist = dist2D(c1, c2);
  const b1 = getBoundingBox(h1);
  const b2 = getBoundingBox(h2);
  const boxesOverlap =
    b1.minX <= b2.maxX && b1.maxX >= b2.minX && b1.minY <= b2.maxY && b1.maxY >= b2.minY;

  return palmDist < 0.23 || (boxesOverlap && palmDist < 0.28);
}

// Detecta deslizamiento horizontal (invertimos X por el modo espejo)
function detectHorizontalSwipe(lm, now) {
  const mx = 1 - lm[0].x;
  const my = lm[0].y;

  wristHistory.push({ mx, my, t: now });
  wristHistory = wristHistory.filter((item) => now - item.t <= 480);

  if (wristHistory.length < 4) return null;

  const oldest = wristHistory[0];
  const dx = mx - oldest.mx;
  const dy = Math.abs(my - oldest.my);

  if (Math.abs(dx) >= 0.24 && dy < 0.16) {
    wristHistory = [];
    if (dx < 0) {
      return { gestureName: "Deslizamiento derecha → izquierda", action: "Abrir puerta" };
    } else {
      return { gestureName: "Deslizamiento izquierda → derecha", action: "Cerrar puerta" };
    }
  }
  return null;
}

// Dibuja los puntos y líneas de la mano en el canvas
function drawHandsOverlay(ctx, canvas, hands) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!hands || !hands.length) return;

  for (const lm of hands) {
    ctx.strokeStyle = "#f2b51d";
    ctx.lineWidth = 3;
    for (const [startIdx, endIdx] of HAND_CONNECTIONS) {
      const a = lm[startIdx];
      const b = lm[endIdx];
      ctx.beginPath();
      ctx.moveTo(a.x * canvas.width, a.y * canvas.height);
      ctx.lineTo(b.x * canvas.width, b.y * canvas.height);
      ctx.stroke();
    }

    for (let i = 0; i < lm.length; i++) {
      const p = lm[i];
      ctx.beginPath();
      ctx.arc(p.x * canvas.width, p.y * canvas.height, i === 0 ? 6 : 4, 0, Math.PI * 2);
      ctx.fillStyle = i === 0 ? "#ffffff" : "#101c29";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#ffd15a";
      ctx.stroke();
    }
  }
}

// Bucle principal de análisis de vídeo
function processVideoFrame(now) {
  if (!cameraRunning) return;
  rafId = requestAnimationFrame(processVideoFrame);

  if (now - lastProcessTime < FRAME_INTERVAL_MS) return;
  lastProcessTime = now;

  const video = $("cameraVideo");
  const canvas = $("handCanvas");
  const handStatus = $("handStatus");

  if (!video || !canvas || !handLandmarker || video.readyState < 2) return;
  if (video.currentTime === lastVideoTime) return;
  lastVideoTime = video.currentTime;

  if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
  }

  const results = handLandmarker.detectForVideo(video, now);
  const hands = results.landmarks || [];
  const ctx = canvas.getContext("2d");

  drawHandsOverlay(ctx, canvas, hands);

  if (!hands.length) {
    wristHistory = [];
    currentStaticCandidate = null;
    if (now - lastTriggerTimestamp > COOLDOWN_MS && handStatus) {
      handStatus.textContent =
        "Cámara activa · Ninguna mano detectada. Sitúa tu mano frente a la cámara.";
    }
    return;
  }

  if (now - lastTriggerTimestamp < COOLDOWN_MS) {
    return;
  }

  // 1. Parada con dos manos juntas/cruzadas
  if (hands.length >= 2 && detectTwoHandsCrossedOrTogether(hands)) {
    wristHistory = [];
    if (currentStaticCandidate !== "Detener equipos") {
      currentStaticCandidate = "Detener equipos";
      staticCandidateStart = now;
    }
    const elapsed = now - staticCandidateStart;
    if (elapsed >= CROSS_HOLD_MS) {
      lastTriggerTimestamp = now;
      currentStaticCandidate = null;
      const feedback = executeAction("Detener equipos", "Gesto (Manos cruzadas/juntas)");
      if (handStatus) {
        handStatus.textContent = `Gesto detectado: Manos cruzadas/juntas → ${feedback}`;
      }
    } else if (handStatus) {
      handStatus.textContent = "Dos manos detectadas en el centro · Mantén para detener equipos...";
    }
    return;
  }

  // 2. Deslizamiento o pose estática con una mano
  if (hands.length === 1) {
    const swipe = detectHorizontalSwipe(hands[0], now);
    if (swipe) {
      lastTriggerTimestamp = now;
      currentStaticCandidate = null;
      const feedback = executeAction(swipe.action, `Gesto (${swipe.gestureName})`);
      if (handStatus) {
        handStatus.textContent = `Gesto detectado: ${swipe.gestureName} → ${feedback}`;
      }
      return;
    }

    const pose = classifySingleHandPose(hands[0]);
    if (pose) {
      if (currentStaticCandidate !== pose.action) {
        currentStaticCandidate = pose.action;
        staticCandidateStart = now;
      }
      const elapsed = now - staticCandidateStart;
      if (elapsed >= STATIC_HOLD_MS) {
        lastTriggerTimestamp = now;
        currentStaticCandidate = null;
        wristHistory = [];
        const feedback = executeAction(pose.action, `Gesto (${pose.gestureName})`);
        if (handStatus) {
          handStatus.textContent = `Gesto detectado: ${pose.gestureName} → ${feedback}`;
        }
      } else if (handStatus) {
        const pct = Math.min(100, Math.round((elapsed / STATIC_HOLD_MS) * 100));
        handStatus.textContent = `Detectando «${pose.gestureName}» (${pct}%) · Mantén el gesto...`;
      }
      return;
    }
  }

  currentStaticCandidate = null;
  if (handStatus) {
    handStatus.textContent = `Cámara activa · ${hands.length} ${
      hands.length === 1 ? "mano detectada" : "manos detectadas"
    }. Realiza un gesto de la guía.`;
  }
}

// Pide permiso y enciende la cámara
async function startCamera() {
  const startBtn = $("startCamera");
  const stopBtn = $("stopCamera");
  const video = $("cameraVideo");
  const canvas = $("handCanvas");
  const placeholder = $("cameraPlaceholder");
  const handStatus = $("handStatus");
  const stateCamera = $("stateCamera");

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    if (handStatus) {
      handStatus.textContent =
        "Tu navegador no permite acceso a la cámara (getUserMedia no disponible). Usa los botones manuales.";
    }
    if (stateCamera) stateCamera.textContent = "Cámara: no compatible";
    return;
  }

  startBtn.disabled = true;
  if (handStatus) handStatus.textContent = "Cargando modelo MediaPipe Hand Landmarker y solicitando permiso...";
  if (stateCamera) stateCamera.textContent = "Cámara: solicitando permiso...";

  try {
    await loadHandLandmarker();

    mediaStream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
      audio: false
    });

    video.srcObject = mediaStream;
    await video.play();

    placeholder.hidden = true;
    video.hidden = false;
    canvas.hidden = false;

    cameraRunning = true;
    lastVideoTime = -1;
    wristHistory = [];
    currentStaticCandidate = null;

    stopBtn.disabled = false;
    if (handStatus) {
      handStatus.textContent =
        "Cámara activa (procesamiento local en el navegador). Muestra una mano para comenzar.";
    }
    if (stateCamera) stateCamera.textContent = "Cámara: activa (sensor en uso)";

    rafId = requestAnimationFrame(processVideoFrame);
  } catch (err) {
    startBtn.disabled = false;
    stopBtn.disabled = true;
    cameraRunning = false;

    let msg = "No se pudo iniciar la cámara. Utiliza los botones manuales como alternativa.";
    if (err && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError")) {
      msg =
        "Permiso de cámara denegado por el usuario o política del navegador. Puedes usar los botones manuales inferiores.";
    } else if (err && err.name === "NotFoundError") {
      msg = "No se detectó ninguna cámara conectada en este dispositivo.";
    } else if (err && err.name === "NotReadableError") {
      msg = "La cámara está siendo utilizada por otra aplicación.";
    }

    if (handStatus) handStatus.textContent = msg;
    if (stateCamera) stateCamera.textContent = "Cámara: sin acceso / detenida";
    notify("No se pudo activar la cámara");
  }
}

// Apaga la cámara y libera el sensor
function stopCamera(customMessage) {
  const startBtn = $("startCamera");
  const stopBtn = $("stopCamera");
  const video = $("cameraVideo");
  const canvas = $("handCanvas");
  const placeholder = $("cameraPlaceholder");
  const handStatus = $("handStatus");
  const stateCamera = $("stateCamera");

  cameraRunning = false;
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }

  if (mediaStream) {
    mediaStream.getTracks().forEach((track) => track.stop());
    mediaStream = null;
  }

  if (video) {
    video.pause();
    video.srcObject = null;
    video.hidden = true;
  }

  if (canvas) {
    const ctx = canvas.getContext("2d");
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    canvas.hidden = true;
  }

  if (placeholder) placeholder.hidden = false;
  if (startBtn) startBtn.disabled = false;
  if (stopBtn) stopBtn.disabled = true;

  if (handStatus) {
    handStatus.textContent =
      customMessage || "Cámara apagada y pistas de vídeo liberadas. Pulsa «Activar cámara» para volver a usarla.";
  }
  if (stateCamera) stateCamera.textContent = "Cámara: apagada";
}

if ($("startCamera")) $("startCamera").addEventListener("click", startCamera);
if ($("stopCamera")) $("stopCamera").addEventListener("click", () => stopCamera());

window.addEventListener("beforeunload", () => {
  if (cameraRunning) stopCamera();
  if (wantListening && recognition) {
    wantListening = false;
    recognition.stop();
  }
});

// --- Visor 3D de excavadora (Three.js) ---
async function initOptional3DViewer() {
  const canvas = $("threeCanvas");
  if (!canvas) return;

  try {
    const THREE = await import("https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js");

    const scene = new THREE.Scene();
    const width = canvas.clientWidth || 700;
    const height = canvas.clientHeight || 340;

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    const defaultCamPos = new THREE.Vector3(6.5, 4.4, 7.2);
    camera.position.copy(defaultCamPos);
    camera.lookAt(0, 1.1, 0);

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setSize(width, height, false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.75);
    scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0xfff4d6, 1.35);
    dirLight.position.set(8, 12, 6);
    scene.add(dirLight);

    const grid = new THREE.GridHelper(14, 14, 0xf2b51d, 0x3b5266);
    scene.add(grid);

    const yellowMat = new THREE.MeshStandardMaterial({ color: 0xf2b51d, roughness: 0.38, metalness: 0.25 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x172432, roughness: 0.65, metalness: 0.35 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x8cc8e8,
      roughness: 0.15,
      metalness: 0.1,
      transparent: true,
      opacity: 0.78
    });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x9aa6b2, roughness: 0.3, metalness: 0.7 });

    const excavator = new THREE.Group();

    // Orugas y chasis
    const trackGeo = new THREE.BoxGeometry(3.4, 0.55, 0.62);
    const leftTrack = new THREE.Mesh(trackGeo, darkMat);
    leftTrack.position.set(0, 0.28, 1.05);
    const rightTrack = new THREE.Mesh(trackGeo, darkMat);
    rightTrack.position.set(0, 0.28, -1.05);
    excavator.add(leftTrack, rightTrack);

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.35, 1.6), darkMat);
    chassis.position.set(0, 0.55, 0);
    excavator.add(chassis);

    // Cuerpo y cabina
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.95, 1.85), yellowMat);
    body.position.set(-0.2, 1.2, 0);
    excavator.add(body);

    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.05, 0.95), glassMat);
    cab.position.set(0.45, 2.05, 0.42);
    const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.12, 1.05), yellowMat);
    cabRoof.position.set(0.45, 2.6, 0.42);
    excavator.add(cab, cabRoof);

    // Brazo y pala
    const boom = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.34, 0.32), yellowMat);
    boom.position.set(1.55, 2.15, -0.35);
    boom.rotation.z = 0.62;
    excavator.add(boom);

    const stick = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.26, 0.26), yellowMat);
    stick.position.set(2.95, 2.05, -0.35);
    stick.rotation.z = -0.82;
    excavator.add(stick);

    const bucket = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.55, 0.68), steelMat);
    bucket.position.set(3.45, 1.05, -0.35);
    bucket.rotation.z = 0.35;
    excavator.add(bucket);

    scene.add(excavator);

    // Controles con ratón y botones
    let autoRotate = true;
    let isDragging = false;
    let prevX = 0;

    canvas.addEventListener("pointerdown", (e) => {
      isDragging = true;
      autoRotate = false;
      prevX = e.clientX;
    });
    window.addEventListener("pointerup", () => {
      isDragging = false;
    });
    window.addEventListener("pointermove", (e) => {
      if (!isDragging) return;
      const deltaX = e.clientX - prevX;
      prevX = e.clientX;
      excavator.rotation.y += deltaX * 0.01;
    });

    if ($("rotate3d")) {
      $("rotate3d").addEventListener("click", () => {
        autoRotate = !autoRotate;
        excavator.rotation.y += 0.35;
      });
    }
    if ($("zoomIn3d")) {
      $("zoomIn3d").addEventListener("click", () => {
        camera.position.multiplyScalar(0.88);
        camera.lookAt(0, 1.1, 0);
      });
    }
    if ($("zoomOut3d")) {
      $("zoomOut3d").addEventListener("click", () => {
        camera.position.multiplyScalar(1.14);
        camera.lookAt(0, 1.1, 0);
      });
    }
    if ($("reset3d")) {
      $("reset3d").addEventListener("click", () => {
        camera.position.copy(defaultCamPos);
        camera.lookAt(0, 1.1, 0);
        excavator.rotation.set(0, 0, 0);
        autoRotate = true;
      });
    }

    function animate3D() {
      requestAnimationFrame(animate3D);
      if (autoRotate && !isDragging) {
        excavator.rotation.y += 0.005;
      }
      renderer.render(scene, camera);
    }
    animate3D();
  } catch (_) {}
}

// Arranca todo al cargar
initVoiceControl();
initOptional3DViewer();
renderTasks();
