(function () {
  const forms = Array.from(document.querySelectorAll("[data-demo-role]"));

  function setMessage(message, text, isError) {
    message.textContent = text;
    message.classList.toggle("error", Boolean(isError));
  }

  forms.forEach((form) => {
    const role = form.dataset.demoRole;
    const phoneInput = form.querySelector('input[type="tel"]');
    const submitButton = form.querySelector('button[type="submit"]');
    const message = form.querySelector("[data-login-message]");

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const phone = phoneInput.value.trim();
      if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
        setMessage(message, "Enter a demo phone number with country code, such as +919876543210.", true);
        phoneInput.focus();
        return;
      }

      submitButton.disabled = true;
      setMessage(message, "Opening the demo…", false);
      try {
        const response = await fetch("/api/demo/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "The demo could not be opened.");
        window.location.href = `index.html?role=${encodeURIComponent(result.role)}#simulator`;
      } catch (error) {
        setMessage(message, error.message, true);
      } finally {
        submitButton.disabled = false;
      }
    });
  });
})();
