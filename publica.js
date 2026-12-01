const SUPABASE_URL = 'https://dlkkvoqfdteuxehmisaj.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_CSnJooQK9ZboUxwbvsRO1w_ZpG3yKRI';
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const TIMEZONE = 'America/Mexico_City';
const BASE_SLOTS = ['10:00', '11:00', '12:00', '13:00', '15:00', '16:00', '17:00', '18:00', '19:00'];

let servicesCache = [];
let barbersCache = [];
let bookingState = {
  serviceId: null,
  barberId: 'any',
  date: new Date().toISOString().split('T')[0],
  time: ''
};

document.addEventListener('DOMContentLoaded', async () => {
  await loadCatalogFromDB();
  renderPublicCatalogs();
  initBookingFlow();
  initManagePage();
});

async function loadCatalogFromDB() {
  const [{ data: srvs }, { data: brbs }] = await Promise.all([
    sb.from('services').select('*').eq('is_active', true).order('sort_order'),
    sb.from('barbers').select('*').eq('is_active', true).order('created_at')
  ]);

  servicesCache = srvs || [];
  barbersCache = [
    {
      id: 'any',
      name: 'Cualquier barbero disponible',
      specialty: 'Asignación automática',
      bio: 'El sistema asignará al especialista disponible en el horario elegido.',
      avatar_url: ''
    },
    ...(brbs || [])
  ];

  if (servicesCache.length && !bookingState.serviceId) {
    bookingState.serviceId = servicesCache[0].id;
  }
}

function renderPublicCatalogs() {
  const servicesGrid = document.getElementById('servicesGrid');
  if (servicesGrid) {
    servicesGrid.innerHTML = servicesCache.map(s => `
      <div class="card">
        <div>
          <h3>${s.name}</h3>
          <p class="small-muted" style="margin-top:8px;">${s.description}</p>
        </div>
        <div class="card-meta mono">
          <span>${s.duration_minutes} min</span>
          <strong>$${Number(s.price_demo).toFixed(0)} MXN (Demo)</strong>
        </div>
      </div>
    `).join('');
  }

  const barbersGrid = document.getElementById('barbersGrid');
  if (barbersGrid) {
    barbersGrid.innerHTML = barbersCache.filter(b => b.id !== 'any').map(b => `
      <div class="card">
        <div>
          <img class="barber-photo" src="${b.avatar_url || 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=500&q=80'}" alt="${b.name}" />
          <h3>${b.name}</h3>
          <span class="eyebrow mono" style="margin-top:4px;">${b.specialty}</span>
          <p class="small-muted">${b.bio}</p>
        </div>
        <div style="margin-top:18px;">
          <a href="#reservar" class="btn btn-secondary btn-sm" onclick="preselectBarber('${b.id}')">Reservar con ${b.name.split(' ')[0]}</a>
        </div>
      </div>
    `).join('');
  }
}

function preselectBarber(barberId) {
  bookingState.barberId = barberId;
  bookingState.time = '';
  renderBookingOptions();
  renderAvailableSlots();
}

function initBookingFlow() {
  const dateInput = document.getElementById('bookingDate');
  const form = document.getElementById('bookingForm');
  if (!dateInput || !form) return;

  dateInput.min = bookingState.date;
  dateInput.value = bookingState.date;
  dateInput.addEventListener('change', (e) => {
    bookingState.date = e.target.value;
    bookingState.time = '';
    renderAvailableSlots();
  });

  renderBookingOptions();
  renderAvailableSlots();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!bookingState.time || !bookingState.serviceId) {
      alert('Selecciona servicio, fecha y horario disponible.');
      return;
    }

    const startIso = buildIsoFromLocalDateAndTime(bookingState.date, bookingState.time);
    const barberParam = bookingState.barberId === 'any' ? null : bookingState.barberId;

    const { data, error } = await sb.rpc('create_public_booking', {
      p_client_name: document.getElementById('clientName').value.trim(),
      p_client_phone: document.getElementById('clientPhone').value.trim(),
      p_client_email: document.getElementById('clientEmail').value.trim(),
      p_service_id: bookingState.serviceId,
      p_barber_id: barberParam,
      p_start_at: startIso
    });

    if (error) {
      alert('No se pudo completar la reserva: ' + error.message);
      renderAvailableSlots();
      return;
    }

    const created = Array.isArray(data) ? data[0] : data;
    const service = servicesCache.find(s => s.id === bookingState.serviceId);
    const barber = barbersCache.find(b => b.id === created.assigned_barber_id);

    try {
      await sb.functions.invoke('booking-emails', {
        body: {
          mode: 'booking_created',
          booking_code: created.booking_code
        }
      });
    } catch (emailErr) {
      console.warn('Aviso de correo pendiente de Edge Function:', emailErr);
    }

    form.style.display = 'none';
    document.getElementById('bookingSuccess').style.display = 'block';
    document.getElementById('confirmationDetails').innerText =
      `Código: ${created.booking_code} | ${service?.name || ''} con ${barber?.name || 'Especialista'} — ${bookingState.date} a las ${bookingState.time}`;
    document.getElementById('manageDirectLink').href = `gestionar.html?token=${created.manage_token}`;
  });
}

function renderBookingOptions() {
  const sList = document.getElementById('bookingServicesList');
  if (sList) {
    sList.innerHTML = servicesCache.map(s => `
      <div class="option-card ${bookingState.serviceId === s.id ? 'selected' : ''}" onclick="selectService('${s.id}')">
        <strong>${s.name}</strong>
        <div class="mono small-muted" style="margin-top:6px;">${s.duration_minutes} min · $${Number(s.price_demo).toFixed(0)} MXN</div>
      </div>
    `).join('');
  }

  const bList = document.getElementById('bookingBarbersList');
  if (bList) {
    bList.innerHTML = barbersCache.map(b => `
      <div class="option-card ${bookingState.barberId === b.id ? 'selected' : ''}" onclick="selectBarber('${b.id}')">
        <strong>${b.name}</strong>
        <div class="small-muted" style="margin-top:4px;">${b.specialty}</div>
      </div>
    `).join('');
  }
}

function selectService(id) {
  bookingState.serviceId = id;
  renderBookingOptions();
}

function selectBarber(id) {
  bookingState.barberId = id;
  bookingState.time = '';
  renderBookingOptions();
  renderAvailableSlots();
}

async function renderAvailableSlots() {
  const grid = document.getElementById('timeSlotsGrid');
  if (!grid || !bookingState.date) return;

  grid.innerHTML = '<p class="small-muted mono">Consultando disponibilidad...</p>';

  const barberParam = bookingState.barberId === 'any' ? null : bookingState.barberId;
  const { data: occupiedRows, error } = await sb.rpc('get_occupied_slots', {
    p_date: bookingState.date,
    p_barber_id: barberParam
  });

  if (error) {
    grid.innerHTML = '<p class="small-muted">Error al cargar horarios.</p>';
    return;
  }

  const occupiedTimes = new Set(
    (occupiedRows || []).map(row => formatTimeInZone(row.start_at, TIMEZONE))
  );

  const realBarbersCount = barbersCache.filter(b => b.id !== 'any').length || 1;
  const available = BASE_SLOTS.filter(slot => {
    if (bookingState.barberId === 'any') {
      const countAtSlot = (occupiedRows || []).filter(r => formatTimeInZone(r.start_at, TIMEZONE) === slot).length;
      return countAtSlot < realBarbersCount;
    }
    return !occupiedTimes.has(slot);
  });

  grid.innerHTML = available.length
    ? available.map(slot => `
        <button type="button" class="slot-btn ${bookingState.time === slot ? 'selected' : ''}" onclick="selectTime('${slot}')">${slot}</button>
      `).join('')
    : '<p class="small-muted">No hay horarios libres para esta fecha.</p>';
}

function selectTime(slot) {
  bookingState.time = slot;
  renderAvailableSlots();
}

function nextStep(stepNum) {
  if (stepNum === 4 && !bookingState.time) {
    alert('Selecciona una fecha y un horario disponible antes de continuar.');
    return;
  }

  document.querySelectorAll('.booking-step').forEach(el => el.classList.remove('active'));
  document.getElementById('step' + stepNum).classList.add('active');

  document.querySelectorAll('.step-pill').forEach(pill => {
    pill.classList.toggle('active', Number(pill.dataset.step) <= stepNum);
  });

  if (stepNum === 4) {
    const s = servicesCache.find(x => x.id === bookingState.serviceId);
    const b = barbersCache.find(x => x.id === bookingState.barberId);
    document.getElementById('bookingSummaryStrip').innerText =
      `RESUMEN: ${s?.name || ''} (${s?.duration_minutes || ''} min) · ${b?.name || ''} · ${bookingState.date} · ${bookingState.time}`;
  }
}

function resetBooking() {
  bookingState.time = '';
  document.getElementById('bookingForm').reset();
  document.getElementById('bookingForm').style.display = 'block';
  document.getElementById('bookingSuccess').style.display = 'none';
  nextStep(1);
  renderAvailableSlots();
}

/* Autogestión en gestionar.html */
function initManagePage() {
  const tokenInput = document.getElementById('tokenInput');
  if (!tokenInput) return;
  const params = new URLSearchParams(window.location.search);
  const token = params.get('token');
  if (token) {
    tokenInput.value = token;
    lookupBooking();
  }
}

async function lookupBooking() {
  const tokenOrCode = document.getElementById('tokenInput').value.trim();
  const box = document.getElementById('manageResult');
  if (!tokenOrCode || !box) return;

  const { data, error } = await sb.rpc('get_booking_by_token', { p_token: tokenOrCode });
  const item = Array.isArray(data) ? data[0] : data;

  box.style.display = 'block';
  if (error || !item) {
    box.innerHTML = `<p class="small-muted">No se encontró ninguna reservación válida con ese enlace o código.</p>`;
    return;
  }

  const localDate = formatDateInZone(item.start_at, TIMEZONE);
  const localTime = formatTimeInZone(item.start_at, TIMEZONE);

  box.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px;">
      <strong class="mono">${item.booking_code}</strong>
      <span class="badge badge-${item.status}">${item.status}</span>
    </div>
    <p><strong>Cliente:</strong> ${item.client_name}</p>
    <p><strong>Servicio:</strong> ${item.service_name} con ${item.barber_name}</p>
    <p class="mono" style="margin:8px 0 18px;">Fecha: ${localDate} · Hora: ${localTime}</p>
    ${item.status === 'confirmed' ? `
      <div class="form-group">
        <label class="form-label">Reprogramar nueva fecha y hora</label>
        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          <input type="date" id="newDate" class="form-input mono" style="max-width:180px;" value="${localDate}" />
          <select id="newTime" class="form-select mono" style="max-width:140px;">
            ${BASE_SLOTS.map(s => `<option value="${s}" ${s === localTime ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
          <button type="button" class="btn btn-primary btn-sm" onclick="rescheduleBooking('${item.manage_token}')">Guardar Cambio</button>
          <button type="button" class="btn btn-danger btn-sm" onclick="cancelBookingByClient('${item.manage_token}')">Cancelar Cita</button>
        </div>
      </div>
    ` : '<p class="small-muted">Esta cita ya no admite modificaciones.</p>'}
  `;
}

async function rescheduleBooking(manageToken) {
  const newDate = document.getElementById('newDate').value;
  const newTime = document.getElementById('newTime').value;
  const newIso = buildIsoFromLocalDateAndTime(newDate, newTime);

  const { error } = await sb.rpc('reschedule_booking_by_token', {
    p_token: manageToken,
    p_new_start_at: newIso
  });

  if (error) {
    alert('No se pudo reprogramar (verifica que el horario no esté ocupado): ' + error.message);
    return;
  }
  alert('Cita reprogramada correctamente.');
  lookupBooking();
}

async function cancelBookingByClient(manageToken) {
  const { error } = await sb.rpc('cancel_booking_by_token', { p_token: manageToken });
  if (error) {
    alert('Error al cancelar: ' + error.message);
    return;
  }
  alert('Cita cancelada. El horario vuelve a estar disponible.');
  lookupBooking();
}

function buildIsoFromLocalDateAndTime(dateStr, timeStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, 0).toISOString();
}

function formatDateInZone(isoString, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date(isoString));
  const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function formatTimeInZone(isoString, timeZone) {
  return new Intl.DateTimeFormat('es-MX', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(new Date(isoString));
}