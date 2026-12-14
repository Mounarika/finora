(function (global) {
  const PRESETS = [
    {
      id: "safe-grocery",
      label: "Routine payment",
      badge: "Low Risk",
      badgeClass: "green",
      upiId: "freshmart.groceries@okaxis",
      payeeName: "FreshMart Superstore",
      amount: 450,
      note: "Vegetables & milk",
      callActive: false,
      unusualTime: false,
      communityHit: false,
      q1: "no",
      q2: "no",
      q3: "yes"
    },
    {
      id: "medium-transfer",
      label: "Unfamiliar payee",
      badge: "Medium Risk",
      badgeClass: "amber",
      upiId: "rahul.dispatch99@ybl",
      payeeName: "Rahul Dispatch",
      amount: 8500,
      note: "Urgent courier fee",
      callActive: false,
      unusualTime: true,
      communityHit: false,
      q1: "no",
      q2: "no",
      q3: "no"
    },
    {
      id: "scam-refund",
      label: "High-risk refund example",
      badge: "High Risk",
      badgeClass: "red",
      upiId: "refund.care92@paytm",
      payeeName: "Bank Support Refund",
      amount: 19999,
      note: "Refund verification",
      callActive: true,
      unusualTime: false,
      communityHit: true,
      q1: "yes",
      q2: "yes",
      q3: "no"
    },
    {
      id: "trusted-family",
      label: "Trusted contact",
      badge: "Trusted",
      badgeClass: "green",
      upiId: "ananya.sharma@okhdfcbank",
      payeeName: "Ananya Sharma (Daughter)",
      amount: 5000,
      note: "Monthly medicines",
      callActive: false,
      unusualTime: false,
      communityHit: false,
      q1: "no",
      q2: "no",
      q3: "yes"
    }
  ];

  const INITIAL_TRUSTED = [
    {
      upiId: "ananya.sharma@okhdfcbank",
      name: "Ananya Sharma (Daughter)",
      type: "Person",
      limit: 25000
    },
    {
      upiId: "apollo.pharmacy@icici",
      name: "Apollo Pharmacy Local",
      type: "Merchant",
      limit: 5000
    },
    {
      upiId: "ramesh.milk@okaxis",
      name: "Ramesh Dairy Booth",
      type: "Merchant",
      limit: 1500
    }
  ];

  const SAMPLE_QR_CODES = [
    {
      label: "Routine grocery QR",
      uri: "upi://pay?pa=freshmart.groceries@okaxis&pn=FreshMart%20Superstore&am=450&tn=Vegetables"
    },
    {
      label: "Reported payee QR",
      uri: "upi://pay?pa=refund.care92@paytm&pn=Bank%20Support%20Refund&am=19999&tn=Refund%20verification"
    },
    {
      label: "New merchant QR",
      uri: "upi://pay?pa=fastdeal88@ybl&pn=Aarav%20Electronics&am=12500&tn=Order%20advance"
    }
  ];

  const COMMUNITY_REPORTED_IDS = [
    "refund.care92@paytm",
    "prize.claim77@ybl",
    "kyc.update01@okicici"
  ];

  const EDUCATION_CARDS = [
    {
      title: "Receiving money never needs your PIN",
      summary: "Scammers send fake collect requests or QR codes claiming you will receive a refund or prize. Entering your UPI PIN always sends money out.",
      tag: "Core Rule"
    },
    {
      title: "Fake customer care & remote-access apps",
      summary: "Never install screen-sharing apps or transfer a 'verification amount' while on a call with someone claiming to be bank support.",
      tag: "Active Call Alert"
    },
    {
      title: "Finora never sees your UPI PIN",
      summary: "Finora only checks risk before handoff. Your bank details, UPI PIN, and money settlement remain strictly inside your chosen UPI app.",
      tag: "Privacy Promise"
    }
  ];

  const COMPARISON_ROWS = [
    {
      solution: "Bank / UPI App SMS & Alerts",
      whatItDoes: "Notifies after the transaction completes",
      gap: "Acts after the loss; Finora acts before the UPI PIN is entered"
    },
    {
      solution: "UPI Circle (NPCI)",
      whatItDoes: "Primary user delegates payments; partial delegation approves every payment with primary user's UPI PIN",
      gap: "Built for delegation, not scam detection. Payment leaves primary user's account and every payment needs approval. Finora keeps the user's own account and asks for approval only when risk is detected"
    },
    {
      solution: "DoT Financial Fraud Risk Indicator (FRI)",
      whatItDoes: "Classifies mobile numbers as Medium, High, or Very High fraud risk; shared with banks, NBFCs & UPI providers",
      gap: "Institution-side and number-based, unavailable to individual user apps. Finora is a user & family layer adding context signals and a human decision"
    },
    {
      solution: "Caller-ID Apps (e.g., Truecaller)",
      whatItDoes: "Labels spam and suspected scam callers",
      gap: "No payment context — does not inspect payee UPI ID, amount, or transaction risk"
    }
  ];

  const FEATURE_CATALOG = [
    {
      code: "A",
      category: "user",
      title: "Onboarding & Accounts",
      points: [
        "Phone number OTP sign-in & role selection (User or Guardian)",
        "Clear consent screens explaining what data is used and why",
        "App lock with PIN or biometrics",
        "Language choice (English, Hindi, Tamil) + simple large-text mode for elders"
      ]
    },
    {
      code: "B",
      category: "guardian",
      title: "Guardian Linking",
      points: [
        "Invite by QR or code with mutual consent required on both sides",
        "Support for multiple guardians and a designated backup guardian",
        "Guardian dashboard showing linked users and pending requests",
        "Either side can revoke the link at any time"
      ]
    },
    {
      code: "C",
      category: "user",
      title: "Trusted Payees",
      points: [
        "Add trusted contacts or past safe payments",
        "App suggests adding frequent payees; user confirms",
        "Trusted payees skip warnings and guardian approval for zero friction"
      ]
    },
    {
      code: "D",
      category: "user",
      title: "Payment Entry",
      points: [
        "In-app QR scanner and gallery QR upload",
        "Manual UPI ID entry & open upi:// links shared from other apps",
        "Amount and payment note entry"
      ]
    },
    {
      code: "E",
      category: "risk",
      title: "Parsing & Validation",
      points: [
        "Extract payee UPI ID, display name, and amount",
        "Check UPI ID format validity and name-versus-ID mismatch",
        "Detect whether the payee looks like a person or a merchant"
      ]
    },
    {
      code: "F",
      category: "risk",
      title: "Risk Engine (Rules + ML)",
      points: [
        "Signals: new payee, unusual amount vs history, unusual time, community scam list, name mismatch, screening answers, active call state",
        "Outputs Low, Medium, or High risk with simple-language reasons",
        "Phase 1 transparent rules + lightweight ML (Isolation Forest / Random Forest)"
      ]
    },
    {
      code: "G",
      category: "risk",
      title: "Screening Questions",
      points: [
        "\"Is someone on the phone asking you to send money?\"",
        "\"Were you promised a refund, prize or reward?\"",
        "\"Do you personally know this person?\""
      ]
    },
    {
      code: "H",
      category: "privacy",
      title: "Privacy-First Call Context",
      points: [
        "Uses only phone-state permission to detect if a call is active",
        "Never reads call logs, phone numbers, or call audio"
      ]
    },
    {
      code: "I",
      category: "risk",
      title: "Adaptive Decision Screens",
      points: [
        "Green: proceeds directly to the user's UPI app",
        "Amber: short warning, simple explanation, and confirmation",
        "Red: family guardian approval needed, with clear risk reasons"
      ]
    },
    {
      code: "J",
      category: "guardian",
      title: "Guardian Approval & Fallback",
      points: [
        "Push notification with payee, amount, and risk reasons",
        "Approve, reject, or call the user directly from the request",
        "Request expiry -> notifies backup guardian or allows confirmed override (visible to guardian later)"
      ]
    },
    {
      code: "K",
      category: "user",
      title: "Handoff to UPI Apps",
      points: [
        "Opens user's chosen UPI app with payee and amount prefilled",
        "Payment, UPI PIN, and settlement stay entirely inside the UPI app"
      ]
    },
    {
      code: "L",
      category: "guardian",
      title: "After-Payment Feedback & History",
      points: [
        "Optional post-payment prompt: \"Was this a scam?\"",
        "Simple history of risk checks (zero UPI PINs or bank details stored)"
      ]
    },
    {
      code: "M",
      category: "guardian",
      title: "Community Scam List",
      points: [
        "IDs stored only as salted hashes; shown as \"reported by users\", never \"scammer\"",
        "Requires multiple independent reports before raising risk",
        "Appeal and review process for wrongly reported IDs; seeded from public advisories"
      ]
    },
    {
      code: "N",
      category: "user",
      title: "Scam-Awareness Education",
      points: [
        "Short awareness cards (e.g., \"Receiving money never needs your PIN\")",
        "Timely alerts about common current scam patterns"
      ]
    },
    {
      code: "O",
      category: "privacy",
      title: "Settings & DPDP Privacy Controls",
      points: [
        "Custom amount thresholds, trusted payee management, guardian settings",
        "Withdraw consent, export data, and delete account & data anytime"
      ]
    },
    {
      code: "P",
      category: "privacy",
      title: "Admin & Abuse Control",
      points: [
        "Review queue for community reports and appeals",
        "Rate limiting and fake-report detection"
      ]
    },
    {
      code: "Q",
      category: "privacy",
      title: "Accessibility & Reliability",
      points: [
        "Voice-friendly, large buttons, and regional languages (English, Hindi, Tamil)",
        "Rule-based checks work offline; guardian approval uses network (SMS fallback in future scope)"
      ]
    }
  ];

  global.PayGuard = global.PayGuard || {};
  global.PayGuard.Data = {
    PRESETS,
    INITIAL_TRUSTED,
    SAMPLE_QR_CODES,
    COMMUNITY_REPORTED_IDS,
    EDUCATION_CARDS,
    COMPARISON_ROWS,
    FEATURE_CATALOG
  };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = global.PayGuard.Data;
  }
})(typeof window !== "undefined" ? window : globalThis);
