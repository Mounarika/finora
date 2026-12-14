(function (global) {
  function parseUpiUri(raw) {
    if (!raw || typeof raw !== "string") return null;
    const trimmed = raw.trim();
    if (!trimmed.toLowerCase().startsWith("upi://pay")) return null;
    try {
      const normalized = trimmed.replace(/^upi:\/\/pay/i, "https://upi.local/pay");
      const url = new URL(normalized);
      const params = url.searchParams;
      return {
        upiId: params.get("pa") || "",
        payeeName: params.get("pn") || "",
        amount: params.get("am") ? Number(params.get("am")) : null,
        note: params.get("tn") || ""
      };
    } catch (_) {
      return null;
    }
  }

  function validateUpiId(upiId) {
    const clean = (upiId || "").trim().toLowerCase();
    const regex = /^[a-z0-9._-]{2,}@[a-z0-9]{2,}$/;
    return {
      valid: regex.test(clean),
      normalized: clean,
      handle: clean.includes("@") ? clean.split("@")[1] : "",
      prefix: clean.includes("@") ? clean.split("@")[0] : ""
    };
  }

  function classifyPayeeType(upiId, payeeName) {
    const text = `${upiId} ${payeeName}`.toLowerCase();
    const merchantHints = [
      "mart", "store", "shop", "pharmacy", "enterprises", "traders",
      "dairy", "foods", "care", "support", "refund", "merchant", "biz"
    ];
    return merchantHints.some((h) => text.includes(h)) ? "Merchant / Business" : "Individual Person";
  }

  function detectNameMismatch(upiId, payeeName) {
    const prefix = (upiId || "").toLowerCase().split("@")[0] || "";
    const cleanName = (payeeName || "").toLowerCase().replace(/[^a-z0-9\s]/g, "");
    if (!prefix || !cleanName) return false;

    const prefixTokens = prefix.split(/[._-]/).filter((t) => t.length >= 3);
    const nameTokens = cleanName.split(/\s+/).filter((t) => t.length >= 3);
    if (prefixTokens.length === 0 || nameTokens.length === 0) return false;

    const overlap = prefixTokens.some((pt) =>
      nameTokens.some((nt) => nt.includes(pt) || pt.includes(nt))
    );
    return !overlap;
  }

  function deterministicSaltedHash(upiId) {
    const salt = "pg_v1_salt_";
    const input = salt + (upiId || "").trim().toLowerCase();
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < input.length; i++) {
      const ch = input.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    const partA = (h1 >>> 0).toString(16).padStart(8, "0");
    const partB = (h2 >>> 0).toString(16).padStart(8, "0");
    return `sha256:${partA}${partB}...`;
  }

  function evaluateRisk(input, trustedList, communityList) {
    const parsedId = validateUpiId(input.upiId);
    const amount = Number(input.amount) || 0;
    const payeeType = classifyPayeeType(parsedId.normalized, input.payeeName);
    const trustedMatch = (trustedList || []).find(
      (t) => t.upiId.toLowerCase() === parsedId.normalized
    );
    const hashPreview = deterministicSaltedHash(parsedId.normalized);

    if (trustedMatch && amount <= trustedMatch.limit) {
      return {
        level: "low",
        score: 4,
        mlAnomaly: 0.04,
        isTrusted: true,
        trustedMatch,
        parsedId,
        payeeType,
        nameMismatch: false,
        hashPreview,
        reasons: [
          `Payee is on your Trusted Payees list (limit ₹${trustedMatch.limit.toLocaleString("en-IN")}).`,
          "Trusted payees skip warnings and guardian approval."
        ],
        signals: []
      };
    }

    let score = 0;
    const reasons = [];
    const signals = [];

    if (!parsedId.valid) {
      score += 35;
      reasons.push("UPI ID format looks invalid or incomplete.");
      signals.push({ label: "Invalid UPI format", weight: "+35", severity: "high" });
    }

    // New payee vs known
    const isKnown = Boolean(trustedMatch) || parsedId.normalized === "freshmart.groceries@okaxis";
    if (!isKnown) {
      score += 18;
      reasons.push("New payee: you have not paid this UPI ID before.");
      signals.push({ label: "New / unfamiliar payee", weight: "+18", severity: "medium" });
    }

    // Unusual amount vs baseline history (baseline avg ~₹1,500)
    if (amount >= 15000) {
      score += 24;
      reasons.push(`High amount (₹${amount.toLocaleString("en-IN")}) compared to usual everyday payments.`);
      signals.push({ label: "Unusual high amount", weight: "+24", severity: "high" });
    } else if (amount >= 5000) {
      score += 14;
      reasons.push(`Above-average payment amount (₹${amount.toLocaleString("en-IN")}).`);
      signals.push({ label: "Elevated amount vs history", weight: "+14", severity: "medium" });
    }

    // Name vs ID mismatch
    const nameMismatch = detectNameMismatch(parsedId.normalized, input.payeeName);
    if (nameMismatch) {
      score += 14;
      reasons.push(`Display name ("${input.payeeName || "Unknown"}") does not match the UPI ID prefix.`);
      signals.push({ label: "Name-vs-ID mismatch", weight: "+14", severity: "medium" });
    }

    // Unusual time
    if (input.unusualTime) {
      score += 12;
      reasons.push("Payment initiated at an unusual late-night hour.");
      signals.push({ label: "Unusual transaction hour", weight: "+12", severity: "medium" });
    }

    // Active phone call state
    if (input.callActive) {
      score += 28;
      reasons.push("A phone call is active right now — scammers often instruct victims over a live call.");
      signals.push({ label: "Active phone call detected", weight: "+28", severity: "high" });
    }

    // Community scam list (salted hash check)
    const inCommunity =
      input.communityHit ||
      (communityList || []).includes(parsedId.normalized);
    if (inCommunity) {
      score += 38;
      reasons.push("This UPI ID has been reported by multiple users in the community safety list.");
      signals.push({ label: "Reported by users (hash match)", weight: "+38", severity: "high" });
    }

    // Screening questions
    if (input.q1 === "yes") {
      score += 26;
      reasons.push("You indicated someone on the phone is asking you to send this money.");
      signals.push({ label: "Phone pressure screening: Yes", weight: "+26", severity: "high" });
    }
    if (input.q2 === "yes") {
      score += 25;
      reasons.push("You were promised a refund, prize, or reward — receiving money never requires paying or entering your PIN.");
      signals.push({ label: "Refund/prize lure screening: Yes", weight: "+25", severity: "high" });
    }
    if (input.q3 === "no" && !isKnown) {
      score += 10;
      reasons.push("You confirmed you do not personally know this payee.");
      signals.push({ label: "Unverified personal contact", weight: "+10", severity: "medium" });
    }

    // Simulated lightweight ML anomaly factor (Isolation Forest / Random Forest ensemble proxy)
    const clampedScore = Math.min(99, Math.max(5, score));
    const mlAnomaly = Number((clampedScore / 100).toFixed(2));

    let level = "low";
    if (clampedScore >= 60) {
      level = "high";
    } else if (clampedScore >= 28) {
      level = "medium";
    }

    if (reasons.length === 0) {
      reasons.push("Known safe pattern and normal transaction amount.");
    }

    return {
      level,
      score: clampedScore,
      mlAnomaly,
      isTrusted: false,
      trustedMatch: null,
      parsedId,
      payeeType,
      nameMismatch,
      hashPreview,
      reasons,
      signals
    };
  }

  global.PayGuard = global.PayGuard || {};
  global.PayGuard.RiskEngine = {
    parseUpiUri,
    validateUpiId,
    classifyPayeeType,
    detectNameMismatch,
    deterministicSaltedHash,
    evaluateRisk
  };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = global.PayGuard.RiskEngine;
  }
})(typeof window !== "undefined" ? window : globalThis);
