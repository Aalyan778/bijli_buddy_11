const healthEl = document.getElementById('healthStatus');
const authStatusEl = document.getElementById('authStatus');
const demoBannerEl = document.getElementById('demoBanner');
const integrationsListEl = document.getElementById('integrationsList');
const researchFactsListEl = document.getElementById('researchFactsList');
const householdSummaryBannerEl = document.getElementById('householdSummaryBanner');
const dashboardUnitsSummaryEl = document.getElementById('dashboardUnitsSummary');
const dashboardUnitsBadgeEl = document.getElementById('dashboardUnitsBadge');
const dashboardPowerSummaryEl = document.getElementById('dashboardPowerSummary');
const dashboardBillSummaryEl = document.getElementById('dashboardBillSummary');
const dashboardBillBadgeEl = document.getElementById('dashboardBillBadge');
const dashboardUpsSummaryEl = document.getElementById('dashboardUpsSummary');
const dashboardUpsBadgeEl = document.getElementById('dashboardUpsBadge');

const backupForm = document.getElementById('backupForm');
const upsAddLoadBtn = document.getElementById('upsAddLoadBtn');
const upsClearLoadsBtn = document.getElementById('upsClearLoadsBtn');
const upsLoadListEl = document.getElementById('upsLoadList');
const upsErrorEl = document.getElementById('upsError');
const upsResultsCard = document.getElementById('upsResultsCard');
const upsEnergySummaryEl = document.getElementById('upsEnergySummary');
const upsAllRuntimeEl = document.getElementById('upsAllRuntime');
const upsCriticalRuntimeEl = document.getElementById('upsCriticalRuntime');
const upsWarningsListEl = document.getElementById('upsWarningsList');
const upsSafetyNoticeEl = document.getElementById('upsSafetyNotice');

const scoreForm = document.getElementById('scoreForm');
const scoreErrorEl = document.getElementById('scoreError');
const scoreResultsCard = document.getElementById('scoreResultsCard');
const scoreGradeBadgeEl = document.getElementById('scoreGradeBadge');
const scoreDimensionsListEl = document.getElementById('scoreDimensionsList');
const scoreDisclaimerEl = document.getElementById('scoreDisclaimer');

const adminAuthForm = document.getElementById('adminAuthForm');
const adminAuthStatusEl = document.getElementById('adminAuthStatus');
const adminErrorEl = document.getElementById('adminError');
const adminSignOutBtn = document.getElementById('adminSignOutBtn');
const adminRefreshBtn = document.getElementById('adminRefreshBtn');
const adminSourceForm = document.getElementById('adminSourceForm');
const adminSourcesListEl = document.getElementById('adminSourcesList');
const adminTariffForm = document.getElementById('adminTariffForm');
const tarSourceIdSelect = document.getElementById('tarSourceId');
const adminTariffsListEl = document.getElementById('adminTariffsList');
const adminAuditLogsListEl = document.getElementById('adminAuditLogsList');

let upsLoads = [];
let firebaseWebApiKey = null;
let adminIdToken = sessionStorage.getItem('bijliBuddyFirebaseIdToken') || '';

const billFileInput = document.getElementById('billFileInput');
const billExtractBtn = document.getElementById('billExtractBtn');
const billExtractStatusEl = document.getElementById('billExtractStatus');
const billConfirmForm = document.getElementById('billConfirmForm');
const billErrorEl = document.getElementById('billError');
const billReconcileCard = document.getElementById('billReconcileCard');
const billReconcileStatusEl = document.getElementById('billReconcileStatus');
const billFindingsListEl = document.getElementById('billFindingsList');
const billReconcileDisclaimerEl = document.getElementById('billReconcileDisclaimer');

let lastBillSourceType = 'USER_ENTERED';

const powerScheduleForm = document.getElementById('powerScheduleForm');
const powerProviderBadgeEl = document.getElementById('powerProviderBadge');
const powerProviderMessageEl = document.getElementById('powerProviderMessage');
const powerErrorEl = document.getElementById('powerError');
const powerReminderBtn = document.getElementById('powerReminderBtn');
const powerReminderStatusEl = document.getElementById('powerReminderStatus');
const powerLoadSheddingListEl = document.getElementById('powerLoadSheddingList');
const powerMaintenanceListEl = document.getElementById('powerMaintenanceList');
const powerOutagesListEl = document.getElementById('powerOutagesList');

let localManualSchedules = [];

const simulatorForm = document.getElementById('simulatorForm');
const simPresetSelect = document.getElementById('simPreset');
const simNameInput = document.getElementById('simName');
const simCategorySelect = document.getElementById('simCategory');
const simWattsInput = document.getElementById('simWatts');
const simQuantityInput = document.getElementById('simQuantity');
const simHoursInput = document.getElementById('simHours');
const simDaysInput = document.getElementById('simDays');
const simAnnualKwhInput = document.getElementById('simAnnualKwh');
const simErrorEl = document.getElementById('simError');
const simClearBtn = document.getElementById('simClearBtn');
const simResultsCard = document.getElementById('simResultsCard');
const simTotalDailyEl = document.getElementById('simTotalDaily');
const simTotalMonthlyEl = document.getElementById('simTotalMonthly');
const simCostStatusEl = document.getElementById('simCostStatus');
const simTariffNoticeEl = document.getElementById('simTariffNotice');
const simRankedListEl = document.getElementById('simRankedList');
const simRecommendationsListEl = document.getElementById('simRecommendationsList');

let simulatorItems = [];
let simulatorPresets = [];

const navLinks = Array.from(document.querySelectorAll('.nav-link[data-view]'));
const viewSections = Array.from(document.querySelectorAll('.view-section'));

const onboardingForm = document.getElementById('onboardingForm');
const onboardingStepLabel = document.getElementById('onboardingStepLabel');
const onboardingSteps = Array.from(document.querySelectorAll('.onboarding-step'));
const prevStepBtn = document.getElementById('prevStepBtn');
const nextStepBtn = document.getElementById('nextStepBtn');
const skipOnboardingBtn = document.getElementById('skipOnboardingBtn');
const saveOnboardingBtn = document.getElementById('saveOnboardingBtn');
const startOnboardingBtn = document.getElementById('startOnboardingBtn');
const onboardingErrorEl = document.getElementById('onboardingError');

let currentStep = 1;

function showView(viewName) {
  for (const section of viewSections) {
    section.hidden = section.id !== `view-${viewName}`;
  }
  for (const link of navLinks) {
    const isActive = link.dataset.view === viewName;
    link.classList.toggle('active', isActive);
    if (isActive) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  }
}

function setOnboardingStep(stepNumber) {
  currentStep = Math.min(Math.max(stepNumber, 1), 3);
  onboardingStepLabel.textContent = `Step ${currentStep} of 3`;
  for (const stepEl of onboardingSteps) {
    stepEl.hidden = Number(stepEl.dataset.step) !== currentStep;
  }
  prevStepBtn.hidden = currentStep === 1;
  nextStepBtn.hidden = currentStep === 3;
  saveOnboardingBtn.hidden = currentStep !== 3;
  onboardingErrorEl.hidden = true;
}

function renderHouseholdSummary(profile) {
  if (!profile) {
    householdSummaryBannerEl.hidden = true;
    return;
  }
  const feederText = profile.feederNameUserText ? ` • Feeder: ${profile.feederNameUserText}` : ' • Feeder: Not set';
  const areaText = profile.areaName ? `, ${profile.areaName}` : '';
  householdSummaryBannerEl.textContent = `Active Household: ${profile.householdName} (${profile.utilityCode} — ${profile.city}${areaText}${feederText})`;
  householdSummaryBannerEl.hidden = false;
}

function createIntegrationRow(item) {
  const row = document.createElement('div');
  row.className = 'integration-row';

  const info = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = `${item.provider} — ${item.service}`;

  const desc = document.createElement('div');
  desc.className = 'muted';
  desc.textContent = item.message;

  info.appendChild(title);
  info.appendChild(desc);

  const badge = document.createElement('span');
  badge.className = 'badge badge-warn';
  badge.textContent = item.status;

  row.appendChild(info);
  row.appendChild(badge);
  return row;
}

function createResearchRow(record) {
  const row = document.createElement('div');
  row.className = 'integration-row';

  const info = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = record.id;

  const desc = document.createElement('div');
  desc.className = 'muted';
  desc.textContent = record.fact;

  info.appendChild(title);
  info.appendChild(desc);

  const link = document.createElement('a');
  link.className = 'text-link';
  link.href = record.url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = 'Source ↗';

  row.appendChild(info);
  row.appendChild(link);
  return row;
}

for (const link of navLinks) {
  link.addEventListener('click', (event) => {
    event.preventDefault();
    const targetView = link.dataset.view;
    window.location.hash = targetView;
    showView(targetView);
  });
}

startOnboardingBtn.addEventListener('click', () => {
  window.location.hash = 'onboarding';
  showView('onboarding');
  setOnboardingStep(1);
});

prevStepBtn.addEventListener('click', () => setOnboardingStep(currentStep - 1));

nextStepBtn.addEventListener('click', () => {
  if (currentStep === 1) {
    const name = document.getElementById('householdName').value.trim();
    if (!name) {
      onboardingErrorEl.textContent = 'Please enter a household name to continue (or click Skip for now).';
      onboardingErrorEl.hidden = false;
      return;
    }
  }
  setOnboardingStep(currentStep + 1);
});

skipOnboardingBtn.addEventListener('click', () => {
  window.location.hash = 'home';
  showView('home');
});

onboardingForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const householdName = document.getElementById('householdName').value.trim();
  if (!householdName) {
    setOnboardingStep(1);
    onboardingErrorEl.textContent = 'Household name is required.';
    onboardingErrorEl.hidden = false;
    return;
  }

  const profile = {
    householdName,
    utilityCode: document.getElementById('utilityCode').value,
    city: document.getElementById('cityInput').value.trim() || 'Karachi',
    areaName: document.getElementById('areaInput').value.trim(),
    feederNameUserText: document.getElementById('feederInput').value.trim(),
    meteringType: document.getElementById('meteringSelect').value || null,
    reminderOptIn: document.getElementById('reminderOptIn').checked,
  };

  sessionStorage.setItem('bijliBuddyPreviewHousehold', JSON.stringify(profile));
  renderHouseholdSummary(profile);
  window.location.hash = 'home';
  showView('home');
});

async function initDashboard() {
  const initialHash = window.location.hash.replace('#', '') || 'home';
  const validViews = new Set(navLinks.map((l) => l.dataset.view));
  showView(validViews.has(initialHash) ? initialHash : 'home');

  const savedPreview = sessionStorage.getItem('bijliBuddyPreviewHousehold');
  if (savedPreview) {
    try {
      renderHouseholdSummary(JSON.parse(savedPreview));
    } catch {
      sessionStorage.removeItem('bijliBuddyPreviewHousehold');
    }
  }

  try {
    const healthRes = await fetch('/api/health');
    if (!healthRes.ok) {
      throw new Error('Health check failed');
    }
    const health = await healthRes.json();
    healthEl.textContent = `Server Online (${health.environment})`;
    firebaseWebApiKey = health.firebaseWebApiKey || null;
    authStatusEl.textContent = health.firebaseConfigured ? 'Firebase Ready' : 'Guest Preview';
    if (health.demoMode) {
      demoBannerEl.hidden = false;
    }
    if (adminIdToken) {
      await verifyAdminSessionAndLoad();
    }
  } catch {
    healthEl.textContent = 'Server Unavailable';
    healthEl.classList.add('error');
  }

  try {
    const intRes = await fetch('/api/integrations/status');
    if (!intRes.ok) {
      throw new Error('Integration status fetch failed');
    }
    const payload = await intRes.json();
    integrationsListEl.replaceChildren();
    for (const item of payload.integrations) {
      integrationsListEl.appendChild(createIntegrationRow(item));
    }
  } catch {
    integrationsListEl.textContent = 'Unable to load integration statuses.';
  }

  try {
    const factsRes = await fetch('/api/research/facts');
    if (!factsRes.ok) {
      throw new Error('Research facts fetch failed');
    }
    const factsPayload = await factsRes.json();
    researchFactsListEl.replaceChildren();
    for (const record of factsPayload.records.slice(0, 4)) {
      researchFactsListEl.appendChild(createResearchRow(record));
    }
  } catch {
    researchFactsListEl.textContent = 'Unable to load verified research sources.';
  }

  try {
    const presetsRes = await fetch('/api/simulator/appliances');
    if (presetsRes.ok) {
      const presetsPayload = await presetsRes.json();
      simulatorPresets = presetsPayload.appliances || [];
      for (const preset of simulatorPresets) {
        const opt = document.createElement('option');
        opt.value = preset.id;
        opt.textContent = `${preset.name} (~${preset.illustrativeWatts}W illustrative)`;
        simPresetSelect.appendChild(opt);
      }
    }
  } catch {
    // Custom appliance entry still works without presets.
  }

  updateReminderStatusText();
  await loadPowerPlanner();
}

function updateReminderStatusText() {
  if (!('Notification' in window)) {
    powerReminderStatusEl.textContent =
      'Reminder status: Browser notifications unsupported here. Schedules remain visible in-app only.';
    return;
  }
  const perm = Notification.permission;
  if (perm === 'granted') {
    powerReminderStatusEl.textContent =
      'Reminder status: Browser notifications enabled (in-tab alerts while open; no SMS/WhatsApp).';
  } else if (perm === 'denied') {
    powerReminderStatusEl.textContent =
      'Reminder status: Browser notifications blocked by user/browser. In-app schedule view only.';
  } else {
    powerReminderStatusEl.textContent =
      'Reminder status: Not enabled yet. Click "Check / Enable Browser Reminder" to opt in.';
  }
}

powerReminderBtn.addEventListener('click', async () => {
  if ('Notification' in window && Notification.permission === 'default') {
    await Notification.requestPermission();
  }
  updateReminderStatusText();
});

function createScheduleRow(item) {
  const row = document.createElement('div');
  row.className = 'integration-row';

  const info = document.createElement('div');
  const title = document.createElement('strong');
  const whenText = item.weekday ? `Every ${item.weekday}` : item.eventDate;
  const overnightTag = item.crossesMidnight ? ' (+1 day)' : '';
  title.textContent = `${item.feederName || item.areaName} — ${whenText} (${item.startTime}–${item.endTime}${overnightTag} PKT)`;

  const meta = document.createElement('div');
  meta.className = 'muted';
  const verifiedText = item.verifiedAt ? new Date(item.verifiedAt).toLocaleString() : 'Not utility-verified';
  meta.textContent = `Source: ${item.sourceLabel} • Verified: ${verifiedText} • Confidence: ${item.confidence}`;

  info.appendChild(title);
  info.appendChild(meta);

  const badge = document.createElement('span');
  badge.className = item.isStale ? 'badge badge-warn' : 'badge badge-neutral';
  badge.textContent = item.freshness;

  row.appendChild(info);
  row.appendChild(badge);
  return row;
}

function renderPowerLists(payload) {
  powerProviderBadgeEl.textContent = payload.providerStatus.status;
  powerProviderMessageEl.textContent = payload.providerStatus.message;

  const allLoadShedding = [
    ...(payload.scheduledLoadShedding || []),
    ...localManualSchedules.filter((s) => s.scheduleType === 'SCHEDULED_LOAD_SHEDDING'),
  ];
  const allMaintenance = [
    ...(payload.plannedMaintenance || []),
    ...localManualSchedules.filter((s) => s.scheduleType === 'PLANNED_MAINTENANCE'),
  ];

  powerLoadSheddingListEl.replaceChildren();
  if (allLoadShedding.length === 0) {
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = 'No scheduled load-shedding entries yet. Add your feeder schedule above.';
    powerLoadSheddingListEl.appendChild(p);
  } else {
    allLoadShedding.forEach((s) => powerLoadSheddingListEl.appendChild(createScheduleRow(s)));
  }

  powerMaintenanceListEl.replaceChildren();
  if (allMaintenance.length === 0) {
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = 'No planned maintenance entries yet.';
    powerMaintenanceListEl.appendChild(p);
  } else {
    allMaintenance.forEach((s) => powerMaintenanceListEl.appendChild(createScheduleRow(s)));
  }

  powerOutagesListEl.replaceChildren();
  if (!payload.unplannedOutages || payload.unplannedOutages.length === 0) {
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = 'Live unplanned outage feed is unavailable (API_NOT_AVAILABLE). Bijli Buddy never fabricates outage or restoration times.';
    powerOutagesListEl.appendChild(p);
  } else {
    for (const o of payload.unplannedOutages) {
      const row = document.createElement('div');
      row.className = 'integration-row';
      const info = document.createElement('div');
      const t = document.createElement('strong');
      t.textContent = `${o.feederName} (${o.areaName}) — ${o.sourceLabel}`;
      const d = document.createElement('div');
      d.className = 'muted';
      d.textContent = `Started: ${o.startedAt} • Confirmations: ${o.confirmationCount}`;
      info.appendChild(t);
      info.appendChild(d);
      row.appendChild(info);
      powerOutagesListEl.appendChild(row);
    }
  }

  const totalUserCount = allLoadShedding.length + allMaintenance.length;
  if (totalUserCount > 0) {
    dashboardPowerSummaryEl.textContent = `${totalUserCount} manual/sample schedule entry(ies) tracked in Power Planner (Asia/Karachi).`;
  }
}

async function loadPowerPlanner() {
  try {
    const res = await fetch('/api/power/schedules');
    if (!res.ok) return;
    const payload = await res.json();
    renderPowerLists(payload);
  } catch {
    powerProviderMessageEl.textContent = 'Unable to load Power Planner status.';
  }
}

powerScheduleForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  powerErrorEl.hidden = true;

  const weekdayVal = document.getElementById('powerWeekday').value;
  const eventDateVal = document.getElementById('powerEventDate').value.trim();
  const validToVal = document.getElementById('powerValidTo').value.trim();

  const body = {
    utilityCode: 'KE',
    feederName: document.getElementById('powerFeeder').value.trim(),
    areaName: document.getElementById('powerArea').value.trim(),
    scheduleType: document.getElementById('powerType').value,
    weekday: weekdayVal || null,
    eventDate: weekdayVal ? null : eventDateVal || null,
    startTime: document.getElementById('powerStart').value.trim(),
    endTime: document.getElementById('powerEnd').value.trim(),
    validTo: validToVal || null,
  };

  try {
    const res = await fetch('/api/power/schedules/manual', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.message || 'Failed to save schedule.');
    }
    if (!data.persisted) {
      localManualSchedules.unshift(data.schedule);
    }
    await loadPowerPlanner();
  } catch (err) {
    powerErrorEl.textContent = err.message;
    powerErrorEl.hidden = false;
  }
});

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

billExtractBtn.addEventListener('click', async () => {
  billExtractStatusEl.hidden = true;
  billErrorEl.hidden = true;
  const file = billFileInput.files?.[0];
  if (!file) {
    billExtractStatusEl.textContent = 'Please select a JPG, PNG, or PDF bill file first, or enter fields manually below.';
    billExtractStatusEl.hidden = false;
    return;
  }

  try {
    billExtractStatusEl.textContent = 'Processing bill in memory with Gemini…';
    billExtractStatusEl.hidden = false;
    const base64Data = await fileToBase64(file);

    const res = await fetch('/api/bills/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mimeType: file.type, base64Data }),
    });
    const data = await res.json();

    if (!res.ok) {
      lastBillSourceType = 'USER_ENTERED';
      billExtractStatusEl.textContent = `${data.message || 'Extraction unavailable.'} You can enter your bill values manually below.`;
      return;
    }

    lastBillSourceType = 'GEMINI_EXTRACTED_CONFIRMED';
    const c = data.candidate || {};
    if (c.billingMonth) document.getElementById('billMonth').value = c.billingMonth;
    if (c.maskedReference) document.getElementById('billRef').value = c.maskedReference;
    if (c.tariffCategory) document.getElementById('billCategory').value = c.tariffCategory;
    if (c.sanctionedLoadKw !== null) document.getElementById('billLoad').value = String(c.sanctionedLoadKw);
    if (c.previousReading !== null) document.getElementById('billPrevReading').value = String(c.previousReading);
    if (c.presentReading !== null) document.getElementById('billPresReading').value = String(c.presentReading);
    if (c.unitsBilled !== null) document.getElementById('billUnits').value = String(c.unitsBilled);
    if (c.totalDuePkr !== null) document.getElementById('billTotalDue').value = String(c.totalDuePkr);

    const reviewFields = (data.fieldsRequiringReview || []).map((f) => f.field).join(', ');
    billExtractStatusEl.textContent = reviewFields
      ? `Extraction complete (file discarded from memory). Please review/confirm uncertain or missing fields: ${reviewFields}.`
      : 'Extraction complete (file discarded from memory). Please confirm all values below before saving.';
  } catch (err) {
    billExtractStatusEl.textContent = `${err.message} You can enter your bill values manually below.`;
  }
});

billConfirmForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  billErrorEl.hidden = true;

  if (!document.getElementById('billUserConfirmed').checked) {
    billErrorEl.textContent = 'Please check the confirmation box after reviewing your bill fields.';
    billErrorEl.hidden = false;
    return;
  }

  const lineItems = [];
  const energyVal = document.getElementById('billEnergyCharge').value.trim();
  const taxVal = document.getElementById('billTaxes').value.trim();
  if (energyVal !== '') {
    lineItems.push({ code: 'ENERGY', label: 'Energy Charges', amountPkr: Number(energyVal), userConfirmed: true });
  }
  if (taxVal !== '') {
    lineItems.push({ code: 'TAX_ADJ', label: 'Taxes & Adjustments', amountPkr: Number(taxVal), userConfirmed: true });
  }

  const payload = {
    billingMonth: document.getElementById('billMonth').value.trim() || null,
    maskedReference: document.getElementById('billRef').value.trim() || null,
    tariffCategory: document.getElementById('billCategory').value.trim() || null,
    sanctionedLoadKw: document.getElementById('billLoad').value.trim() || null,
    previousReading: document.getElementById('billPrevReading').value.trim() || null,
    presentReading: document.getElementById('billPresReading').value.trim() || null,
    unitsBilled: document.getElementById('billUnits').value.trim() || null,
    totalDuePkr: document.getElementById('billTotalDue').value.trim() || null,
    lineItems,
    userConfirmed: true,
    sourceType: lastBillSourceType,
  };

  try {
    const res = await fetch('/api/bills', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.message || 'Failed to reconcile bill.');
    }

    const rec = data.bill.reconciliation;
    billReconcileCard.hidden = false;
    billReconcileStatusEl.textContent = rec.status;
    billReconcileStatusEl.className = rec.status === 'NEEDS_REVIEW' ? 'badge badge-warn' : 'badge badge-neutral';
    billReconcileDisclaimerEl.textContent = rec.disclaimer;

    billFindingsListEl.replaceChildren();
    if (rec.findings.length === 0) {
      const p = document.createElement('p');
      p.className = 'muted';
      p.textContent = 'No arithmetic mismatches detected in your confirmed bill fields.';
      billFindingsListEl.appendChild(p);
    } else {
      for (const f of rec.findings) {
        const row = document.createElement('div');
        row.className = 'integration-row';
        const info = document.createElement('div');
        const t = document.createElement('strong');
        t.textContent = f.code;
        const d = document.createElement('div');
        d.className = 'muted';
        d.textContent = f.message;
        info.appendChild(t);
        info.appendChild(d);
        row.appendChild(info);
        billFindingsListEl.appendChild(row);
      }
    }

    const unitsTxt = data.bill.unitsBilled !== null ? `${data.bill.unitsBilled} kWh` : 'units N/A';
    const totalTxt = data.bill.totalDuePkr !== null ? `PKR ${data.bill.totalDuePkr}` : 'total N/A';
    dashboardBillSummaryEl.textContent = `Confirmed Bill (${data.bill.billingMonth || 'Unspecified month'}): ${unitsTxt} • ${totalTxt}`;
    dashboardBillBadgeEl.textContent = rec.status;
  } catch (err) {
    billErrorEl.textContent = err.message;
    billErrorEl.hidden = false;
  }
});

simPresetSelect.addEventListener('change', () => {
  const chosen = simulatorPresets.find((p) => p.id === simPresetSelect.value);
  if (!chosen) return;
  simNameInput.value = chosen.name;
  simCategorySelect.value = chosen.category || 'general';
  simWattsInput.value = String(chosen.illustrativeWatts);
});

async function runSimulation() {
  simErrorEl.hidden = true;
  if (simulatorItems.length === 0) {
    simResultsCard.hidden = true;
    dashboardUnitsSummaryEl.textContent = 'No appliances added yet. Use Energy Simulator to estimate your monthly kWh.';
    dashboardUnitsBadgeEl.textContent = 'Estimate Only';
    return;
  }

  try {
    const res = await fetch('/api/simulator/estimate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appliances: simulatorItems }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.message || 'Simulation failed.');
    }

    simResultsCard.hidden = false;
    simTotalDailyEl.textContent = `${data.totalDailyKwh} kWh/day`;
    simTotalMonthlyEl.textContent = `${data.totalMonthlyKwh} kWh/month`;
    simCostStatusEl.textContent = data.costEstimate.available
      ? `PKR ${data.costEstimate.estimatedEnergyChargePkr}`
      : 'Unavailable (kWh only)';
    simTariffNoticeEl.textContent = `${data.costEstimate.reason} ${data.disclaimer}`;

    dashboardUnitsSummaryEl.textContent = `Estimated ${data.totalMonthlyKwh} kWh/month across ${data.applianceCount} appliance entry(ies).`;
    dashboardUnitsBadgeEl.textContent = 'Estimated (Not Meter Reading)';

    simRankedListEl.replaceChildren();
    for (const item of data.appliances) {
      const row = document.createElement('div');
      row.className = 'integration-row';

      const info = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = `#${item.rank} ${item.name} (×${item.quantity})`;
      const detail = document.createElement('div');
      detail.className = 'muted';
      detail.textContent =
        item.calculationMode === 'ANNUAL_LABEL_KWH'
          ? `Labelled ${item.annualKwh} kWh/yr • ${item.dailyKwh} kWh/day • ${item.monthlyKwh} kWh/month (${item.sharePercent}%)`
          : `${item.watts}W × ${item.hoursPerDay}h/day × ${item.daysPerMonth}d • ${item.dailyKwh} kWh/day • ${item.monthlyKwh} kWh/month (${item.sharePercent}%)`;
      info.appendChild(title);
      info.appendChild(detail);

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn btn-secondary';
      removeBtn.textContent = 'Remove';
      removeBtn.addEventListener('click', () => {
        simulatorItems = simulatorItems.filter((_, idx) => idx !== simulatorItems.findIndex((s) => s.name === item.name && s.quantity === item.quantity));
        runSimulation();
      });

      row.appendChild(info);
      row.appendChild(removeBtn);
      simRankedListEl.appendChild(row);
    }

    simRecommendationsListEl.replaceChildren();
    if (data.recommendations.length === 0) {
      const emptyRec = document.createElement('p');
      emptyRec.className = 'muted';
      emptyRec.textContent = 'No major efficiency swaps or runtime trims flagged for the current appliance list.';
      simRecommendationsListEl.appendChild(emptyRec);
    } else {
      for (const rec of data.recommendations) {
        const row = document.createElement('div');
        row.className = 'integration-row';
        const info = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = `${rec.title} — est. ${rec.estimatedMonthlyKwhSaved} kWh/month (${rec.estimatedAnnualKwhSaved} kWh/yr)`;
        const detail = document.createElement('div');
        detail.className = 'muted';
        detail.textContent = `${rec.assumptions} (Confidence: ${rec.confidence})`;
        info.appendChild(title);
        info.appendChild(detail);
        row.appendChild(info);
        simRecommendationsListEl.appendChild(row);
      }
    }
  } catch (err) {
    simErrorEl.textContent = err.message;
    simErrorEl.hidden = false;
  }
}

simulatorForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  simErrorEl.hidden = true;

  const annualRaw = simAnnualKwhInput.value.trim();
  const item = {
    name: simNameInput.value.trim(),
    category: simCategorySelect.value,
    quantity: Number(simQuantityInput.value),
    daysPerMonth: Number(simDaysInput.value),
    ...(annualRaw !== ''
      ? { annualKwh: Number(annualRaw) }
      : { watts: Number(simWattsInput.value), hoursPerDay: Number(simHoursInput.value) }),
  };

  simulatorItems.push(item);
  await runSimulation();
});

simClearBtn.addEventListener('click', () => {
  simulatorItems = [];
  runSimulation();
});

function renderUpsLoads() {
  upsLoadListEl.replaceChildren();
  for (const load of upsLoads) {
    const row = document.createElement('div');
    row.className = 'integration-row';
    const info = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = `${load.name} (×${load.quantity})`;
    const detail = document.createElement('div');
    detail.className = 'muted';
    detail.textContent = `${load.watts * load.quantity}W total • Priority: ${load.priority}`;
    info.appendChild(title);
    info.appendChild(detail);
    row.appendChild(info);
    upsLoadListEl.appendChild(row);
  }
}

upsAddLoadBtn.addEventListener('click', () => {
  upsErrorEl.hidden = true;
  const name = document.getElementById('upsLoadName').value.trim();
  const watts = Number(document.getElementById('upsLoadWatts').value);
  const quantity = Number(document.getElementById('upsLoadQty').value);
  const priority = document.getElementById('upsLoadPriority').value;

  if (!name || !Number.isFinite(watts) || watts <= 0 || !Number.isFinite(quantity) || quantity <= 0) {
    upsErrorEl.textContent = 'Enter a valid load name, positive wattage, and quantity.';
    upsErrorEl.hidden = false;
    return;
  }
  upsLoads.push({ name, watts, quantity, priority });
  document.getElementById('upsLoadName').value = '';
  renderUpsLoads();
});

upsClearLoadsBtn.addEventListener('click', () => {
  upsLoads = [];
  renderUpsLoads();
  upsResultsCard.hidden = true;
});

backupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  upsErrorEl.hidden = true;

  const healthVal = document.getElementById('upsHealth').value.trim();
  const effVal = document.getElementById('upsEfficiency').value.trim();
  const invWattsVal = document.getElementById('upsInverterWatts').value.trim();
  const surgeWattsVal = document.getElementById('upsSurgeWatts').value.trim();

  const payload = {
    chemistry: document.getElementById('upsChemistry').value,
    batteryCount: Number(document.getElementById('upsCount').value),
    voltageV: Number(document.getElementById('upsVoltage').value),
    capacityAh: Number(document.getElementById('upsAh').value),
    inverterContinuousWatts: invWattsVal ? Number(invWattsVal) : null,
    inverterSurgeWatts: surgeWattsVal ? Number(surgeWattsVal) : null,
    healthFactor: healthVal ? Number(healthVal) : null,
    inverterEfficiency: effVal ? Number(effVal) : null,
    loads: upsLoads,
  };

  try {
    const res = await fetch('/api/backup/estimate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.message || 'Backup estimation failed.');
    }

    upsResultsCard.hidden = false;
    upsEnergySummaryEl.textContent = `${data.nominalWh} Wh nominal (${data.usableAcWhRange.min}–${data.usableAcWhRange.max} Wh usable AC)`;
    upsAllRuntimeEl.textContent = data.runtimeRange.minFormatted
      ? `${data.runtimeRange.minFormatted} – ${data.runtimeRange.maxFormatted} (${data.totalLoadWatts}W)`
      : 'Add loads to calculate runtime';
    upsCriticalRuntimeEl.textContent = data.priorityPlan.criticalOnly.minFormatted
      ? `${data.priorityPlan.criticalOnly.minFormatted} – ${data.priorityPlan.criticalOnly.maxFormatted} (${data.priorityPlan.criticalOnly.loadWatts}W)`
      : 'No CRITICAL loads';
    upsSafetyNoticeEl.textContent = data.safetyNotice;

    upsWarningsListEl.replaceChildren();
    for (const w of data.warnings) {
      const row = document.createElement('div');
      row.className = 'integration-row';
      const info = document.createElement('div');
      const t = document.createElement('strong');
      t.textContent = w.code;
      const d = document.createElement('div');
      d.className = 'muted';
      d.textContent = w.message;
      info.appendChild(t);
      info.appendChild(d);
      row.appendChild(info);
      upsWarningsListEl.appendChild(row);
    }

    dashboardUpsSummaryEl.textContent = data.runtimeRange.minFormatted
      ? `Estimated ${data.runtimeRange.minFormatted}–${data.runtimeRange.maxFormatted} at ${data.totalLoadWatts}W`
      : `${data.nominalWh} Wh nominal battery configured`;
    dashboardUpsBadgeEl.textContent = 'Estimated Range';
  } catch (err) {
    upsErrorEl.textContent = err.message;
    upsErrorEl.hidden = false;
  }
});

scoreForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  scoreErrorEl.hidden = true;

  const latestVal = document.getElementById('scoreLatestUnits').value.trim();
  const prevVal = document.getElementById('scorePrevUnits').value.trim();

  const payload = {
    hasHouseholdProfile: Boolean(sessionStorage.getItem('bijliBuddyPreviewHousehold')),
    hasPowerSchedule: localManualSchedules.length > 0,
    applianceCount: Number(document.getElementById('scoreAppliances').value),
    verifiedEfficientApplianceCount: Number(document.getElementById('scoreEfficient').value),
    confirmedBillCount: latestVal ? (prevVal ? 2 : 1) : 0,
    latestBillUnits: latestVal ? Number(latestVal) : null,
    previousBillUnits: prevVal ? Number(prevVal) : null,
    completedActionsCount: Number(document.getElementById('scoreActionsDone').value),
    totalActionsCount: Number(document.getElementById('scoreActionsTotal').value),
  };

  try {
    const res = await fetch('/api/score/calculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.message || 'Score calculation failed.');
    }

    scoreResultsCard.hidden = false;
    scoreGradeBadgeEl.textContent = `${data.score} / ${data.maxScore} — ${data.gradeLabel}`;
    scoreDisclaimerEl.textContent = data.disclaimer;

    scoreDimensionsListEl.replaceChildren();
    for (const dim of data.dimensions) {
      const row = document.createElement('div');
      row.className = 'integration-row';
      const info = document.createElement('div');
      const t = document.createElement('strong');
      t.textContent = `${dim.label}: ${dim.score}/${dim.maxScore}`;
      const d = document.createElement('div');
      d.className = 'muted';
      d.textContent = dim.reason;
      info.appendChild(t);
      info.appendChild(d);
      row.appendChild(info);
      scoreDimensionsListEl.appendChild(row);
    }
  } catch (err) {
    scoreErrorEl.textContent = err.message;
    scoreErrorEl.hidden = false;
  }
});

function adminHeaders() {
  return {
    Authorization: `Bearer ${adminIdToken}`,
    'Content-Type': 'application/json',
  };
}

function showAdminError(msg) {
  adminErrorEl.textContent = msg;
  adminErrorEl.hidden = false;
}

async function verifyAdminSessionAndLoad() {
  adminErrorEl.hidden = true;
  if (!adminIdToken) {
    adminAuthStatusEl.textContent = 'Not signed in as admin.';
    adminSignOutBtn.hidden = true;
    return;
  }

  try {
    const res = await fetch('/api/auth/session-check', { headers: adminHeaders() });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.message || 'Session check failed.');
    }
    adminAuthStatusEl.textContent = `Signed in as ${data.email || data.uid}. Backend RBAC enforces editor/approver permissions.`;
    authStatusEl.textContent = `Signed In (${data.email || data.uid})`;
    adminSignOutBtn.hidden = false;
    await loadAdminData();
  } catch (err) {
    showAdminError(err.message);
  }
}

async function loadAdminData() {
  if (!adminIdToken) return;
  adminErrorEl.hidden = true;

  try {
    const [srcRes, tarRes, logRes] = await Promise.all([
      fetch('/api/admin/sources', { headers: adminHeaders() }),
      fetch('/api/admin/tariffs', { headers: adminHeaders() }),
      fetch('/api/admin/audit-logs', { headers: adminHeaders() }),
    ]);

    const srcData = await srcRes.json();
    if (!srcRes.ok) throw new Error(srcData.message || 'Admin access denied.');
    const tarData = await tarRes.json();
    if (!tarRes.ok) throw new Error(tarData.message || 'Unable to load tariffs.');
    const logData = await logRes.json();
    if (!logRes.ok) throw new Error(logData.message || 'Unable to load audit logs.');

    renderAdminSources(srcData.sources || []);
    renderAdminTariffs(tarData.tariffVersions || []);
    renderAdminAuditLogs(logData.auditLogs || []);
  } catch (err) {
    showAdminError(err.message);
  }
}

function renderAdminSources(sources) {
  adminSourcesListEl.replaceChildren();
  tarSourceIdSelect.replaceChildren();
  const defaultOpt = document.createElement('option');
  defaultOpt.value = '';
  defaultOpt.textContent = '— Select a source —';
  tarSourceIdSelect.appendChild(defaultOpt);

  for (const s of sources) {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = `${s.authority} — ${s.documentTitle || s.id} (${s.verificationStatus})`;
    tarSourceIdSelect.appendChild(opt);

    const row = document.createElement('div');
    row.className = 'integration-row';
    const info = document.createElement('div');
    const t = document.createElement('strong');
    t.textContent = `${s.authority} (${s.sourceType}) — ${s.verificationStatus}`;
    const d = document.createElement('div');
    d.className = 'muted';
    d.textContent = `${s.documentTitle || 'Untitled'} • Valid: ${s.validFrom || '—'} to ${s.validTo || '—'} • Freshness: ${s.freshness}`;
    info.appendChild(t);
    info.appendChild(d);
    row.appendChild(info);

    if (s.verificationStatus === 'PENDING_REVIEW') {
      const actions = document.createElement('div');
      actions.className = 'topbar-status';

      const verifyBtn = document.createElement('button');
      verifyBtn.type = 'button';
      verifyBtn.className = 'btn btn-primary';
      verifyBtn.textContent = 'Verify';
      verifyBtn.addEventListener('click', () => reviewSource(s.id, 'APPROVE'));

      const rejectBtn = document.createElement('button');
      rejectBtn.type = 'button';
      rejectBtn.className = 'btn btn-secondary';
      rejectBtn.textContent = 'Reject';
      rejectBtn.addEventListener('click', () => reviewSource(s.id, 'REJECT'));

      actions.appendChild(verifyBtn);
      actions.appendChild(rejectBtn);
      row.appendChild(actions);
    }

    adminSourcesListEl.appendChild(row);
  }
}

async function reviewSource(sourceId, decision) {
  adminErrorEl.hidden = true;
  try {
    const res = await fetch('/api/admin/sources', {
      method: 'PATCH',
      headers: adminHeaders(),
      body: JSON.stringify({ sourceId, decision, reason: `Admin UI ${decision.toLowerCase()}` }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Source review failed.');
    await loadAdminData();
  } catch (err) {
    showAdminError(err.message);
  }
}

function renderAdminTariffs(tariffs) {
  adminTariffsListEl.replaceChildren();
  for (const tv of tariffs) {
    const row = document.createElement('div');
    row.className = 'integration-row';
    const info = document.createElement('div');
    const t = document.createElement('strong');
    t.textContent = `${tv.utilityCode} / ${tv.consumerCategory} (${tv.meteringType}) — ${tv.reviewStatus}`;
    const d = document.createElement('div');
    d.className = 'muted';
    d.textContent = `Ref: ${tv.notificationRef} • Effective: ${tv.effectiveFrom} to ${tv.effectiveTo || 'open'} • Slabs: ${(tv.slabs || []).length}`;
    info.appendChild(t);
    info.appendChild(d);
    row.appendChild(info);

    if (tv.reviewStatus === 'DRAFT') {
      const approveBtn = document.createElement('button');
      approveBtn.type = 'button';
      approveBtn.className = 'btn btn-primary';
      approveBtn.textContent = 'Approve & Publish';
      approveBtn.addEventListener('click', async () => {
        adminErrorEl.hidden = true;
        try {
          const res = await fetch('/api/admin/tariffs', {
            method: 'PATCH',
            headers: adminHeaders(),
            body: JSON.stringify({ tariffId: tv.id, reason: 'Approved via Admin Governance UI' }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.message || 'Tariff approval failed.');
          await loadAdminData();
        } catch (err) {
          showAdminError(err.message);
        }
      });
      row.appendChild(approveBtn);
    }

    adminTariffsListEl.appendChild(row);
  }
}

function renderAdminAuditLogs(logs) {
  adminAuditLogsListEl.replaceChildren();
  for (const log of logs) {
    const row = document.createElement('div');
    row.className = 'integration-row';
    const info = document.createElement('div');
    const t = document.createElement('strong');
    t.textContent = `${log.action} (${log.actorRole})`;
    const d = document.createElement('div');
    d.className = 'muted';
    d.textContent = `${log.targetCollection}/${log.targetId} • ${log.reason || 'No reason'} • ${log.timestamp}`;
    info.appendChild(t);
    info.appendChild(d);
    row.appendChild(info);
    adminAuditLogsListEl.appendChild(row);
  }
}

adminAuthForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  adminErrorEl.hidden = true;

  const pastedToken = document.getElementById('adminIdTokenInput').value.trim();
  if (pastedToken) {
    adminIdToken = pastedToken;
    sessionStorage.setItem('bijliBuddyFirebaseIdToken', adminIdToken);
    await verifyAdminSessionAndLoad();
    return;
  }

  const email = document.getElementById('adminEmail').value.trim();
  const password = document.getElementById('adminPassword').value;
  if (!email || !password) {
    showAdminError('Enter email and password, or paste a Firebase ID token.');
    return;
  }
  if (!firebaseWebApiKey) {
    showAdminError('FIREBASE_WEB_API_KEY is not configured on the server; paste a Firebase ID token instead.');
    return;
  }

  try {
    const fbRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(firebaseWebApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
      }
    );
    const fbData = await fbRes.json();
    if (!fbRes.ok || !fbData.idToken) {
      throw new Error(fbData.error?.message || 'Firebase sign-in failed.');
    }
    adminIdToken = fbData.idToken;
    sessionStorage.setItem('bijliBuddyFirebaseIdToken', adminIdToken);
    await verifyAdminSessionAndLoad();
  } catch (err) {
    showAdminError(err.message);
  }
});

adminSignOutBtn.addEventListener('click', () => {
  adminIdToken = '';
  sessionStorage.removeItem('bijliBuddyFirebaseIdToken');
  adminSourcesListEl.replaceChildren();
  adminTariffsListEl.replaceChildren();
  adminAuditLogsListEl.replaceChildren();
  adminAuthStatusEl.textContent = 'Signed out.';
  authStatusEl.textContent = 'Guest Preview';
  adminSignOutBtn.hidden = true;
});

adminRefreshBtn.addEventListener('click', () => loadAdminData());

adminSourceForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  adminErrorEl.hidden = true;
  if (!adminIdToken) {
    showAdminError('Sign in as an admin first.');
    return;
  }

  const payload = {
    authority: document.getElementById('srcAuthority').value.trim(),
    sourceType: document.getElementById('srcType').value,
    documentTitle: document.getElementById('srcTitle').value.trim() || null,
    sourceUrl: document.getElementById('srcUrl').value.trim() || null,
    validFrom: document.getElementById('srcValidFrom').value.trim() || null,
    validTo: document.getElementById('srcValidTo').value.trim() || null,
    confidence: Number(document.getElementById('srcConfidence').value),
    reason: document.getElementById('srcReason').value.trim(),
  };

  try {
    const res = await fetch('/api/admin/sources', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Failed to create source draft.');
    await loadAdminData();
  } catch (err) {
    showAdminError(err.message);
  }
});

adminTariffForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  adminErrorEl.hidden = true;
  if (!adminIdToken) {
    showAdminError('Sign in as an admin first.');
    return;
  }

  let slabs;
  try {
    slabs = JSON.parse(document.getElementById('tarSlabsJson').value);
  } catch {
    showAdminError('Slabs JSON must be a valid JSON array.');
    return;
  }

  const payload = {
    utilityCode: document.getElementById('tarUtility').value.trim(),
    consumerCategory: document.getElementById('tarCategory').value.trim(),
    meteringType: document.getElementById('tarMetering').value,
    effectiveFrom: document.getElementById('tarEffectiveFrom').value.trim(),
    notificationRef: document.getElementById('tarNotificationRef').value.trim(),
    sourceId: tarSourceIdSelect.value,
    slabs,
  };

  try {
    const res = await fetch('/api/admin/tariffs', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Failed to create tariff draft.');
    await loadAdminData();
  } catch (err) {
    showAdminError(err.message);
  }
});

initDashboard();
