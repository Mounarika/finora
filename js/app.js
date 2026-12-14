(function (global) {
  const { I18N, Data, RiskEngine } = global.PayGuard;

  const state = {
    lang: "en",
    elderMode: false,
    activePresetId: "safe-grocery",
    userTab: "pay",
    q1: "no",
    q2: "no",
    q3: "yes",
    trustedList: [...Data.INITIAL_TRUSTED],
    communityList: [...Data.COMMUNITY_REPORTED_IDS],
    history: [
      {
        upiId: "apollo.pharmacy@icici",
        amount: 680,
        level: "low",
        outcome: "Direct UPI Handoff",
        time: "Yesterday, 6:15 PM"
      }
    ],
    guardianLogs: [],
    currentResult: null,
    pendingGuardian: null,
    countdownSeconds: 45,
    countdownTimer: null,
    handoffState: null, // null | 'opened' | 'rejected'
    feedbackGiven: null,
    demoRole: null
  };

  function el(id) {
    return document.getElementById(id);
  }

  async function apiRequest(path, options = {}) {
    const response = await fetch(path, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {})
      }
    });
    const body = await response.json();
    if (!response.ok) {
      const error = new Error(body.error || `Request failed (${response.status}).`);
      error.status = response.status;
      throw error;
    }
    return body;
  }

  function saveHistoryEntry(entry) {
    apiRequest("/api/history", {
      method: "POST",
      body: JSON.stringify(entry)
    }).catch((error) => showToast(`Could not save history: ${error.message}`));
  }

  function showToast(msg) {
    const toast = el("toast");
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toast.classList.remove("show"), 2800);
  }

  function t(key) {
    return (I18N[state.lang] && I18N[state.lang][key]) || I18N.en[key] || key;
  }

  function renderComparisonTable() {
    const tbody = el("comparisonBody");
    if (!tbody) return;
    const rowsHtml = Data.COMPARISON_ROWS.map(
      (r) => `
      <tr>
        <td><strong>${escapeHtml(r.solution)}</strong></td>
        <td>${escapeHtml(r.whatItDoes)}</td>
        <td>${escapeHtml(r.gap)}</td>
      </tr>`
    ).join("");

    const payguardRow = `
      <tr class="highlight-row">
        <td><strong>Finora (Proposed Layer)</strong></td>
        <td>Pre-payment user-side risk check + family guardian approval only on risky payments</td>
        <td>Acts before UPI PIN entry, keeps the user's own account, adds device &amp; screening context, and never touches money or PIN</td>
      </tr>`;
    tbody.innerHTML = rowsHtml + payguardRow;
  }

  function renderFeatures(filter = "all") {
    const grid = el("featureGrid");
    if (!grid) return;
    const items =
      filter === "all"
        ? Data.FEATURE_CATALOG
        : Data.FEATURE_CATALOG.filter((f) => f.category === filter);

    grid.innerHTML = items
      .map(
        (f) => `
      <article class="feature-card">
        <div class="feature-head">
          <span class="feature-code">${escapeHtml(f.code)}</span>
          <h3>${escapeHtml(f.title)}</h3>
        </div>
        <ul>
          ${f.points.map((p) => `<li>${escapeHtml(p)}</li>`).join("")}
        </ul>
      </article>`
      )
      .join("");
  }

  function renderPresets() {
    const group = el("presetGroup");
    if (!group) return;
    group.innerHTML = Data.PRESETS.map(
      (p) => `
      <button
        type="button"
        class="preset-btn ${state.activePresetId === p.id ? "active" : ""}"
        data-preset="${p.id}"
      >
        <span class="dot ${p.badgeClass}"></span>
        ${escapeHtml(p.label)}
      </button>`
    ).join("");
  }

  function renderSampleQRs() {
    const container = el("sampleQrButtons");
    if (!container) return;
    container.innerHTML = Data.SAMPLE_QR_CODES.map(
      (qr, idx) =>
        `<button type="button" class="btn btn-outline btn-sm" data-qr-idx="${idx}">${escapeHtml(qr.label)}</button>`
    ).join("");
  }

  function applyPreset(presetId) {
    const preset = Data.PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    state.activePresetId = presetId;
    el("upiIdInput").value = preset.upiId;
    el("payeeNameInput").value = preset.payeeName;
    el("amountInput").value = preset.amount;
    el("noteInput").value = preset.note;
    el("chkCallActive").checked = preset.callActive;
    el("chkUnusualTime").checked = preset.unusualTime;
    el("chkCommunityHit").checked = preset.communityHit;
    state.q1 = preset.q1;
    state.q2 = preset.q2;
    state.q3 = preset.q3;
    el("upiUriInput").value = "";
    resetCurrentDecision();
    syncScreeningButtons();
    renderPresets();
    updateLiveParsePills();
    switchUserTab("pay");
  }

  function resetCurrentDecision() {
    clearInterval(state.countdownTimer);
    state.currentResult = null;
    state.pendingGuardian = null;
    state.handoffState = null;
    state.feedbackGiven = null;
    renderDecision();
    renderGuardianPending();
  }

  function syncScreeningButtons() {
    document.querySelectorAll(".yn-group").forEach((grp) => {
      const q = grp.dataset.q;
      const currentVal = state[q];
      grp.querySelectorAll(".yn-btn").forEach((btn) => {
        btn.classList.remove("selected-yes", "selected-no");
        if (btn.dataset.val === currentVal) {
          btn.classList.add(currentVal === "yes" ? "selected-yes" : "selected-no");
        }
      });
    });
  }

  function getFormInput() {
    return {
      upiId: el("upiIdInput").value.trim(),
      payeeName: el("payeeNameInput").value.trim(),
      amount: Number(el("amountInput").value) || 0,
      note: el("noteInput").value.trim(),
      callActive: el("chkCallActive").checked,
      unusualTime: el("chkUnusualTime").checked,
      communityHit: el("chkCommunityHit").checked,
      q1: state.q1,
      q2: state.q2,
      q3: state.q3
    };
  }

  function updateLiveParsePills() {
    const container = el("liveParsePills");
    if (!container) return;
    const input = getFormInput();
    const parsed = RiskEngine.validateUpiId(input.upiId);
    const payeeType = RiskEngine.classifyPayeeType(parsed.normalized, input.payeeName);
    const mismatch = RiskEngine.detectNameMismatch(parsed.normalized, input.payeeName);
    const isTrusted = state.trustedList.some(
      (item) => item.upiId.toLowerCase() === parsed.normalized
    );

    const pills = [
      `<span class="mini-pill ${parsed.valid ? "good" : "warn"}">${
        parsed.valid ? "Valid UPI Format" : "Check UPI ID Format"
      }</span>`,
      `<span class="mini-pill">${escapeHtml(payeeType)}</span>`
    ];

    if (isTrusted) {
      pills.push(`<span class="mini-pill good">${escapeHtml(t("trustedSkipBadge"))}</span>`);
    } else if (mismatch) {
      pills.push(`<span class="mini-pill warn">Name vs ID Mismatch</span>`);
    }
    container.innerHTML = pills.join("");
  }

  function applyTranslations() {
    el("userAppTitle").textContent = t("appTitle");
    el("elderBadge").textContent = t("elderTag");
    el("tabPayLabel").textContent = t("payTab");
    el("tabTrustedLabel").textContent = t("trustedTab");
    el("tabHistoryLabel").textContent = t("historyTab");
    el("tabLearnLabel").textContent = t("learnTab");
    el("lblPasteUpi").textContent = t("pasteUpiLabel");
    el("parseUriBtn").textContent = t("parseLinkBtn");
    el("lblUpiId").textContent = t("upiIdLabel");
    el("lblPayeeName").textContent = t("payeeNameLabel");
    el("lblAmount").textContent = t("amountLabel");
    el("lblNote").textContent = t("noteLabel");
    el("lblContextTitle").textContent = t("contextTitle");
    el("lblCallActive").textContent = t("callActive");
    el("lblUnusualTime").textContent = t("unusualTime");
    el("lblCommunityHit").textContent = t("communityHit");
    el("lblScreeningTitle").textContent = t("screeningTitle");
    el("lblQ1").textContent = t("q1");
    el("lblQ2").textContent = t("q2");
    el("lblQ3").textContent = t("q3");
    el("runRiskCheckBtn").textContent = t("checkRiskBtn");
    el("voiceReadBtn").textContent = t("voiceBtn");

    document.querySelectorAll(".yn-btn").forEach((btn) => {
      btn.textContent = btn.dataset.val === "yes" ? t("yes") : t("no");
    });

    updateLiveParsePills();
    renderDecision();
  }

  function setElderMode(enabled) {
    state.elderMode = enabled;
    const screen = el("userPhoneScreen");
    screen.classList.toggle("elder-mode", enabled);
    el("elderBadge").style.display = enabled ? "inline-block" : "none";
    el("simElderToggle").classList.toggle("active", enabled);
  }

  function applyDemoRole(role) {
    state.demoRole = role;
    document.body.classList.add("role-view");
    const roleAccessLink = el("roleAccessLink");
    roleAccessLink.textContent = "Exit demo";
    roleAccessLink.href = "#signout";
    const userDashboard = el("userDashboard");
    const guardianDashboard = el("guardianDashboard");
    const showBoth = role === "both";
    userDashboard.hidden = role === "guardian";
    guardianDashboard.hidden = role === "user";
    document.querySelector(".sim-toolbar").hidden = role === "guardian";
    document.querySelector(".dual-phones").classList.toggle("single-dashboard", !showBoth);
    el("simulatorTitle").textContent = showBoth
      ? "User and Guardian demos"
      : role === "guardian" ? "Guardian dashboard" : "Check a payment";
    el("simulatorDescription").textContent = showBoth
      ? "Explore the User and Guardian sample dashboards side by side."
      : role === "guardian"
      ? "Review sample high-risk payment requests in the Guardian demo."
      : "Review sample payment details and risk signals. No real payment is made.";
    el("simulator").scrollIntoView();
  }

  function redirectUnauthenticatedUser() {
    const requestedView = new URLSearchParams(global.location.search).has("role");
    if (requestedView || global.location.hash === "#simulator") {
      global.location.replace("login.html");
      return;
    }
    el("simulator").hidden = true;
    document.querySelectorAll('a[href="#simulator"]').forEach((link) => {
      link.href = "login.html";
    });
  }

  function switchUserTab(tab) {
    state.userTab = tab;
    document.querySelectorAll(".phone-tab").forEach((b) => {
      b.classList.toggle("active", b.dataset.utab === tab);
    });
    el("userTabPay").style.display = tab === "pay" ? "flex" : "none";
    el("userTabTrusted").style.display = tab === "trusted" ? "flex" : "none";
    el("userTabHistory").style.display = tab === "history" ? "flex" : "none";
    el("userTabLearn").style.display = tab === "learn" ? "flex" : "none";
  }

  async function runRiskCheck() {
    const input = getFormInput();
    if (!input.upiId || input.amount <= 0) {
      showToast("Enter a valid UPI ID and positive amount.");
      return;
    }

    const checkButton = el("runRiskCheckBtn");
    checkButton.disabled = true;
    let res;
    try {
      res = await apiRequest("/api/risk-check", {
        method: "POST",
        body: JSON.stringify(input)
      });
    } catch (error) {
      showToast(`Risk check failed: ${error.message}`);
      return;
    } finally {
      checkButton.disabled = false;
    }
    state.currentResult = { ...res, input };
    state.handoffState = null;
    state.feedbackGiven = null;
    clearInterval(state.countdownTimer);

    if (res.level === "high") {
      state.pendingGuardian = {
        status: "pending", // pending | approved | rejected | backup_notified | overridden
        input,
        result: res
      };
      startGuardianCountdown();
      addGuardianLog(
        `High-risk check (₹${input.amount.toLocaleString("en-IN")})`,
        `To ${input.upiId} • Score ${res.score}/100`,
        "Pending"
      );
    } else {
      state.pendingGuardian = null;
    }

    renderDecision();
    renderGuardianPending();
  }

  function startGuardianCountdown() {
    state.countdownSeconds = 45;
    clearInterval(state.countdownTimer);
    state.countdownTimer = setInterval(() => {
      if (!state.pendingGuardian || state.pendingGuardian.status !== "pending") {
        clearInterval(state.countdownTimer);
        return;
      }
      state.countdownSeconds -= 1;
      if (state.countdownSeconds <= 0) {
        clearInterval(state.countdownTimer);
        state.pendingGuardian.status = "expired";
        addGuardianLog(
          "Primary guardian request expired",
          "Backup guardian notified automatically",
          "Backup Alerted"
        );
        renderDecision();
        renderGuardianPending();
      } else {
        const timerEl = el("guardianTimerText");
        if (timerEl) timerEl.textContent = `${state.countdownSeconds}s`;
      }
    }, 1000);
  }

  function renderDecision() {
    const container = el("decisionContainer");
    if (!container) return;

    if (!state.currentResult) {
      container.innerHTML = "";
      return;
    }

    const { level, score, mlAnomaly, reasons, hashPreview, input } = state.currentResult;

    if (state.handoffState === "opened") {
      container.innerHTML = `
        <div class="decision-box green">
          <div class="decision-head">
            <h4>${escapeHtml(t("upiHandoffTitle"))}</h4>
            <span class="score-tag">UPI App Open</span>
          </div>
          <p style="margin:0;font-size:0.84rem;">${escapeHtml(t("upiHandoffDesc"))}</p>
          <div class="hash-box">
            upi://pay?pa=${encodeURIComponent(input.upiId)}&amp;pn=${encodeURIComponent(input.payeeName)}&amp;am=${input.amount}
          </div>
          <div style="margin-top:0.75rem;padding-top:0.65rem;border-top:1px solid rgba(0,0,0,0.08);">
            <div style="font-size:0.82rem;font-weight:700;margin-bottom:0.4rem;">${escapeHtml(t("feedbackQuestion"))}</div>
            ${
              state.feedbackGiven === "safe"
                ? `<div class="mini-pill good">${escapeHtml(t("feedbackThanksSafe"))}</div>`
                : state.feedbackGiven === "scam"
                ? `<div class="mini-pill warn">${escapeHtml(t("feedbackThanksScam"))}</div>`
                : `<div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
                     <button type="button" class="btn btn-green btn-sm" id="fbSafeBtn">${escapeHtml(t("feedbackSafe"))}</button>
                     <button type="button" class="btn btn-danger btn-sm" id="fbScamBtn">${escapeHtml(t("feedbackScam"))}</button>
                   </div>`
            }
          </div>
          <div class="action-stack">
            <button type="button" class="btn btn-outline btn-sm" id="resetDecisionBtn">${escapeHtml(t("resetCheckBtn"))}</button>
          </div>
        </div>`;
      bindDecisionButtons();
      return;
    }

    if (state.handoffState === "rejected") {
      container.innerHTML = `
        <div class="decision-box red">
          <div class="decision-head">
            <h4>${escapeHtml(t("guardianRejectedTitle"))}</h4>
            <span class="score-tag">Blocked</span>
          </div>
          <p style="margin:0;font-size:0.84rem;">${escapeHtml(t("guardianRejectedDesc"))}</p>
          <div class="action-stack">
            <button type="button" class="btn btn-outline btn-sm" id="resetDecisionBtn">${escapeHtml(t("resetCheckBtn"))}</button>
          </div>
        </div>`;
      bindDecisionButtons();
      return;
    }

    // Guardian approved high risk
    if (level === "high" && state.pendingGuardian && state.pendingGuardian.status === "approved") {
      container.innerHTML = `
        <div class="decision-box green">
          <div class="decision-head">
            <h4>${escapeHtml(t("guardianApprovedTitle"))}</h4>
            <span class="score-tag">Approved</span>
          </div>
          <p style="margin:0;font-size:0.84rem;">${escapeHtml(t("guardianApprovedDesc"))}</p>
          <div class="action-stack">
            <button type="button" class="btn btn-green" id="openUpiBtn">${escapeHtml(t("openUpiBtn"))}</button>
          </div>
        </div>`;
      bindDecisionButtons();
      return;
    }

    const boxClass = level === "low" ? "green" : level === "medium" ? "amber" : "red";
    const title =
      level === "low" ? t("greenTitle") : level === "medium" ? t("amberTitle") : t("redTitle");
    const desc =
      level === "low" ? t("greenDesc") : level === "medium" ? t("amberDesc") : t("redDesc");

    let actionsHtml = "";
    if (level === "low") {
      actionsHtml = `<button type="button" class="btn btn-green" id="openUpiBtn">${escapeHtml(t("openUpiBtn"))}</button>`;
    } else if (level === "medium") {
      actionsHtml = `
        <button type="button" class="btn btn-amber" id="openUpiBtn">${escapeHtml(t("proceedAnywayBtn"))}</button>
        <button type="button" class="btn btn-outline btn-sm" id="cancelPayBtn">${escapeHtml(t("cancelPayBtn"))}</button>`;
    } else {
      const expired = state.pendingGuardian && state.pendingGuardian.status === "expired";
      actionsHtml = `
        <div style="font-size:0.82rem;font-weight:700;">
          ${escapeHtml(t("waitingGuardian"))}
          ${
            expired
              ? `<span class="mini-pill warn">Primary expired • Backup notified</span>`
              : `<span class="mini-pill" id="guardianTimerText">${state.countdownSeconds}s</span>`
          }
        </div>
        <button type="button" class="btn btn-outline btn-sm" id="notifyBackupBtn">${escapeHtml(t("backupBtn"))}</button>
        <button type="button" class="btn btn-danger btn-sm" id="overrideBtn">${escapeHtml(t("overrideBtn"))}</button>
        <button type="button" class="btn btn-outline btn-sm" id="cancelPayBtn">${escapeHtml(t("cancelPayBtn"))}</button>`;
    }

    container.innerHTML = `
      <div class="decision-box ${boxClass}">
        <div class="decision-head">
          <h4>${escapeHtml(title)}</h4>
          <span class="score-tag">Risk ${score}/100 • ML ${mlAnomaly}</span>
        </div>
        <p style="margin:0;font-size:0.83rem;">${escapeHtml(desc)}</p>
        <ul class="reason-list">
          ${reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}
        </ul>
        <div class="hash-box">Community Hash Lookup: ${escapeHtml(hashPreview)}</div>
        <div class="action-stack">${actionsHtml}</div>
      </div>`;

    bindDecisionButtons();
  }

  function bindDecisionButtons() {
    const openBtn = el("openUpiBtn");
    if (openBtn) {
      openBtn.onclick = () => {
        const { input, level } = state.currentResult;
        state.handoffState = "opened";
        state.history.unshift({
          upiId: input.upiId,
          amount: input.amount,
          level,
          outcome: "Handed off to UPI App",
          time: "Just now"
        });
        saveHistoryEntry(state.history[0]);
        renderHistory();
        renderDecision();
        showToast("Prefilled UPI app handoff simulated. PIN stays inside UPI app.");
      };
    }

    const cancelBtn = el("cancelPayBtn");
    if (cancelBtn) {
      cancelBtn.onclick = () => {
        const { input, level } = state.currentResult;
        state.history.unshift({
          upiId: input.upiId,
          amount: input.amount,
          level,
          outcome: "Cancelled by user",
          time: "Just now"
        });
        saveHistoryEntry(state.history[0]);
        resetCurrentDecision();
        renderHistory();
        showToast("Payment cancelled safely before opening UPI app.");
      };
    }

    const backupBtn = el("notifyBackupBtn");
    if (backupBtn) {
      backupBtn.onclick = () => {
        if (state.pendingGuardian) {
          state.pendingGuardian.status = "backup_notified";
        }
        addGuardianLog(
          "Backup guardian alerted",
          `Backup guardian notified for ₹${state.currentResult.input.amount.toLocaleString("en-IN")}`,
          "Backup Ping"
        );
        renderGuardianPending();
        showToast("Backup guardian notified.");
      };
    }

    const overrideBtn = el("overrideBtn");
    if (overrideBtn) {
      overrideBtn.onclick = () => {
        const { input } = state.currentResult;
        clearInterval(state.countdownTimer);
        if (state.pendingGuardian) {
          state.pendingGuardian.status = "overridden";
        }
        addGuardianLog(
          "Confirmed User Override",
          `User proceeded with ₹${input.amount.toLocaleString("en-IN")} to ${input.upiId}`,
          "Override Visible"
        );
        state.handoffState = "opened";
        state.history.unshift({
          upiId: input.upiId,
          amount: input.amount,
          level: "high",
          outcome: "Confirmed Override -> UPI App",
          time: "Just now"
        });
        saveHistoryEntry(state.history[0]);
        renderHistory();
        renderGuardianPending();
        renderDecision();
        showToast("Override logged and visible to your family guardian.");
      };
    }

    const fbSafe = el("fbSafeBtn");
    if (fbSafe) {
      fbSafe.onclick = () => {
        state.feedbackGiven = "safe";
        renderDecision();
        showToast("Thank you! Saved as safe in your local check history.");
      };
    }

    const fbScam = el("fbScamBtn");
    if (fbScam) {
      fbScam.onclick = async () => {
        const upi = state.currentResult.input.upiId.toLowerCase();
        try {
          await apiRequest("/api/community-reports", {
            method: "POST",
            body: JSON.stringify({ upiId: upi })
          });
        } catch (error) {
          showToast(`Could not submit report: ${error.message}`);
          return;
        }
        if (!state.communityList.includes(upi)) state.communityList.push(upi);
        state.feedbackGiven = "scam";
        renderCommunityHashes();
        renderDecision();
        showToast("Reported as salted hash to community review queue.");
      };
    }

    const resetBtn = el("resetDecisionBtn");
    if (resetBtn) {
      resetBtn.onclick = () => resetCurrentDecision();
    }
  }

  function renderGuardianPending() {
    const slot = el("guardianPendingSlot");
    if (!slot) return;
    const pending = state.pendingGuardian;

    if (!pending || pending.status === "approved" || pending.status === "rejected" || pending.status === "overridden") {
      slot.innerHTML = `
        <div class="guardian-card">
          <div class="sim-box-title">Pending High-Risk Requests</div>
          <p style="margin:0;font-size:0.86rem;color:var(--muted);">
            ${
              pending && pending.status === "approved"
                ? "Last request approved. The user can continue to their UPI app."
                : pending && pending.status === "rejected"
                ? "Last high-risk request was blocked by you."
                : pending && pending.status === "overridden"
                ? "The user used a confirmed override while you were unavailable (recorded below)."
                : "No pending requests. High-risk payments appear here for review."
            }
          </p>
        </div>`;
      return;
    }

    const { input, result } = pending;
    slot.innerHTML = `
      <div class="guardian-alert">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;margin-bottom:0.45rem;">
          <strong style="color:#991b1b;font-size:0.95rem;">HIGH RISK PAYMENT ALERT</strong>
          <span class="score-tag">Score ${result.score}/100</span>
        </div>
        <div style="font-size:0.86rem;margin-bottom:0.5rem;">
          <div><strong>Amount:</strong> ₹${input.amount.toLocaleString("en-IN")}</div>
          <div><strong>Payee:</strong> ${escapeHtml(input.payeeName || "Unknown")} (<span class="mono">${escapeHtml(input.upiId)}</span>)</div>
          <div><strong>Note:</strong> ${escapeHtml(input.note || "None")}</div>
        </div>
        <div style="font-size:0.78rem;font-weight:700;color:#7f1d1d;">Why Finora flagged this:</div>
        <ul class="reason-list">
          ${result.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}
        </ul>
        <div class="guardian-actions">
          <button type="button" class="btn btn-green btn-sm" id="gApproveBtn">Approve</button>
          <button type="button" class="btn btn-danger btn-sm" id="gRejectBtn">Reject &amp; Stop</button>
          <button type="button" class="btn btn-navy btn-sm full" id="gCallBtn">Call user</button>
        </div>
      </div>`;

    el("gApproveBtn").onclick = () => {
      clearInterval(state.countdownTimer);
      pending.status = "approved";
      addGuardianLog(
        `Approved ₹${input.amount.toLocaleString("en-IN")}`,
        `Payee: ${input.upiId}`,
        "Approved"
      );
      renderGuardianPending();
      renderDecision();
      showToast("Guardian approved! User app unlocked for UPI handoff.");
    };

    el("gRejectBtn").onclick = () => {
      clearInterval(state.countdownTimer);
      pending.status = "rejected";
      state.handoffState = "rejected";
      state.history.unshift({
        upiId: input.upiId,
        amount: input.amount,
        level: "high",
        outcome: "Blocked by Family Guardian",
        time: "Just now"
      });
      saveHistoryEntry(state.history[0]);
      addGuardianLog(
        `Rejected ₹${input.amount.toLocaleString("en-IN")}`,
        `Protected against ${input.upiId}`,
        "Blocked"
      );
      renderHistory();
      renderGuardianPending();
      renderDecision();
      showToast("Payment stopped by Guardian.");
    };

    el("gCallBtn").onclick = () => {
      addGuardianLog(
        "Direct Family Call Triggered",
        "Guardian initiated a call to the linked user",
        "Calling"
      );
      showToast("Calling the user to verify the payment...");
    };
  }

  function addGuardianLog(title, detail, tag) {
    state.guardianLogs.unshift({ title, detail, tag });
    const container = el("guardianLogContainer");
    if (!container) return;
    container.innerHTML = state.guardianLogs
      .slice(0, 5)
      .map(
        (item) => `
      <div class="log-item">
        <div>
          <strong>${escapeHtml(item.title)}</strong>
          <div style="color:var(--muted);">${escapeHtml(item.detail)}</div>
        </div>
        <span class="mini-pill">${escapeHtml(item.tag)}</span>
      </div>`
      )
      .join("");
  }

  function renderTrustedList() {
    const container = el("trustedListContainer");
    if (!container) return;
    container.innerHTML = state.trustedList
      .map(
        (item, idx) => `
      <div class="log-item">
        <div>
          <strong>${escapeHtml(item.name)}</strong>
          <div class="mono" style="color:var(--muted);">${escapeHtml(item.upiId)} • Limit ₹${item.limit.toLocaleString("en-IN")}</div>
        </div>
        <button type="button" class="btn btn-outline btn-sm" data-remove-trusted="${idx}">Remove</button>
      </div>`
      )
      .join("");

    container.querySelectorAll("[data-remove-trusted]").forEach((btn) => {
      btn.onclick = async () => {
        const idx = Number(btn.dataset.removeTrusted);
        const payee = state.trustedList[idx];
        try {
          await apiRequest(`/api/trusted-payees?upiId=${encodeURIComponent(payee.upiId)}`, {
            method: "DELETE"
          });
        } catch (error) {
          showToast(`Could not remove trusted payee: ${error.message}`);
          return;
        }
        state.trustedList.splice(idx, 1);
        renderTrustedList();
        updateLiveParsePills();
        showToast("Removed from Trusted Payees.");
      };
    });
  }

  function renderHistory() {
    const container = el("historyListContainer");
    if (!container) return;
    container.innerHTML = state.history
      .map(
        (h) => `
      <div class="log-item">
        <div>
          <strong class="mono">${escapeHtml(h.upiId)}</strong>
          <div style="color:var(--muted);">₹${h.amount.toLocaleString("en-IN")} • ${escapeHtml(h.outcome)} • ${escapeHtml(h.time)}</div>
        </div>
        <span class="mini-pill ${h.level === "low" ? "good" : "warn"}">${escapeHtml(h.level.toUpperCase())}</span>
      </div>`
      )
      .join("");
  }

  function renderEducationCards() {
    const container = el("educationCardsContainer");
    if (!container) return;
    container.innerHTML = Data.EDUCATION_CARDS.map(
      (c) => `
      <div class="sim-box">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.3rem;">
          <strong style="font-size:0.9rem;color:var(--navy);">${escapeHtml(c.title)}</strong>
          <span class="mini-pill good">${escapeHtml(c.tag)}</span>
        </div>
        <p style="margin:0;font-size:0.82rem;color:var(--muted);">${escapeHtml(c.summary)}</p>
      </div>`
    ).join("");
  }

  function renderCommunityHashes() {
    const container = el("communityHashList");
    if (!container) return;
    container.innerHTML = state.communityList
      .map((id) => {
        const hash = RiskEngine.deterministicSaltedHash(id);
        return `<div style="padding:0.25rem 0;border-bottom:1px dashed var(--border);">${escapeHtml(hash)} — <span style="color:var(--amber);">Reported by users</span></div>`;
      })
      .join("");
  }

  function speakCurrentState() {
    if (!("speechSynthesis" in global)) {
      showToast("Voice read-aloud preview requires browser speech synthesis support.");
      return;
    }
    const text = state.currentResult
      ? `${state.currentResult.level === "high" ? t("redTitle") : state.currentResult.level === "medium" ? t("amberTitle") : t("greenTitle")}. ${state.currentResult.reasons.join(" ")}`
      : `${t("appTitle")}. ${t("checkRiskBtn")}`;
    try {
      global.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = state.lang === "hi" ? "hi-IN" : state.lang === "ta" ? "ta-IN" : "en-IN";
      global.speechSynthesis.speak(utter);
      showToast("Reading Finora status aloud...");
    } catch (_) {
      showToast("Voice read-aloud unavailable in this browser.");
    }
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function initEvents() {
    el("presetGroup").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-preset]");
      if (btn) applyPreset(btn.dataset.preset);
    });

    el("sampleQrButtons").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-qr-idx]");
      if (!btn) return;
      const qr = Data.SAMPLE_QR_CODES[Number(btn.dataset.qrIdx)];
      if (!qr) return;
      el("upiUriInput").value = qr.uri;
      const parsed = RiskEngine.parseUpiUri(qr.uri);
      if (parsed) {
        el("upiIdInput").value = parsed.upiId;
        el("payeeNameInput").value = parsed.payeeName;
        if (parsed.amount) el("amountInput").value = parsed.amount;
        el("noteInput").value = parsed.note;
        resetCurrentDecision();
        updateLiveParsePills();
        showToast(`Scanned ${qr.label}`);
      }
    });

    el("parseUriBtn").addEventListener("click", () => {
      const raw = el("upiUriInput").value;
      const parsed = RiskEngine.parseUpiUri(raw);
      if (!parsed || !parsed.upiId) {
        showToast("Enter a valid upi://pay?pa=...&pn=...&am=... link.");
        return;
      }
      el("upiIdInput").value = parsed.upiId;
      el("payeeNameInput").value = parsed.payeeName;
      if (parsed.amount) el("amountInput").value = parsed.amount;
      el("noteInput").value = parsed.note;
      resetCurrentDecision();
      updateLiveParsePills();
      showToast("Extracted payee UPI ID, name, and amount from link.");
    });

    ["upiIdInput", "payeeNameInput", "amountInput"].forEach((id) => {
      el(id).addEventListener("input", updateLiveParsePills);
    });

    document.querySelectorAll(".yn-group").forEach((grp) => {
      grp.addEventListener("click", (e) => {
        const btn = e.target.closest(".yn-btn");
        if (!btn) return;
        state[grp.dataset.q] = btn.dataset.val;
        syncScreeningButtons();
      });
    });

    document.querySelectorAll(".lang-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.lang = btn.dataset.lang;
        document.querySelectorAll(".lang-btn").forEach((b) =>
          b.classList.toggle("active", b === btn)
        );
        applyTranslations();
      });
    });

    el("simElderToggle").addEventListener("click", () => setElderMode(!state.elderMode));
    el("roleAccessLink").addEventListener("click", async (event) => {
      if (!state.demoRole) return;
      event.preventDefault();
      try {
        await apiRequest("/api/demo/logout", { method: "POST" });
        global.location.href = "login.html";
      } catch (error) {
        showToast(`Could not sign out: ${error.message}`);
      }
    });

    document.querySelectorAll(".phone-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchUserTab(btn.dataset.utab));
    });

    el("runRiskCheckBtn").addEventListener("click", runRiskCheck);
    el("voiceReadBtn").addEventListener("click", speakCurrentState);

    el("addTrustedBtn").addEventListener("click", async () => {
      const upiId = el("newTrustedId").value.trim().toLowerCase();
      const name = el("newTrustedName").value.trim() || upiId;
      const limit = Number(el("newTrustedLimit").value) || 5000;
      if (!RiskEngine.validateUpiId(upiId).valid) {
        showToast("Enter a valid UPI ID (e.g. name@okaxis).");
        return;
      }
      let savedPayee;
      try {
        savedPayee = await apiRequest("/api/trusted-payees", {
          method: "POST",
          body: JSON.stringify({ upiId, name, type: "Person", limit })
        });
      } catch (error) {
        showToast(`Could not add trusted payee: ${error.message}`);
        return;
      }
      state.trustedList.push(savedPayee);
      el("newTrustedId").value = "";
      el("newTrustedName").value = "";
      renderTrustedList();
      updateLiveParsePills();
      showToast(`Added ${name} to Trusted Payees.`);
    });

  }

  document.addEventListener("DOMContentLoaded", async () => {
    const query = new URLSearchParams(global.location.search);
    const directDemoRole = query.get("demo");
    if (["user", "guardian", "both"].includes(directDemoRole)) {
      try {
        const demoSession = await apiRequest("/api/demo/session", {
          method: "POST",
          body: JSON.stringify({ role: directDemoRole })
        });
        global.location.replace(`index.html?role=${encodeURIComponent(demoSession.role)}#simulator`);
      } catch (error) {
        showToast(`Could not open the demo: ${error.message}`);
      }
      return;
    }

    let demoSession;
    try {
      demoSession = await apiRequest("/api/demo/session");
    } catch (error) {
      if (error.status !== 401) showToast(error.message);
      redirectUnauthenticatedUser();
      return;
    }

    const requestedRole = query.get("role");
    if (requestedRole && requestedRole !== demoSession.role) {
      global.location.replace(`index.html?role=${encodeURIComponent(demoSession.role)}#simulator`);
      return;
    }

    try {
      const backendState = await apiRequest("/api/state");
      state.trustedList = backendState.trustedList;
      state.communityList = backendState.communityList;
      state.history = backendState.history;
    } catch (error) {
      if (error.status === 401) {
        global.location.replace("login.html");
        return;
      }
      showToast(`Backend connection failed: ${error.message}`);
      return;
    }
    applyDemoRole(demoSession.role);
    renderComparisonTable();
    renderFeatures("all");
    renderPresets();
    renderSampleQRs();
    renderTrustedList();
    renderHistory();
    renderEducationCards();
    renderCommunityHashes();
    initEvents();
    applyPreset("safe-grocery");
    applyTranslations();
  });
})(window);
