/* ============================================================
   ROJAK AI — CS & Tutor (Text-only)
   Fitur: typewriter effect + markdown live render
   Backend: /api/ai (Vercel serverless)
============================================================ */

(function () {
  "use strict";

  const CONFIG = {
    API_ENDPOINT: "/api/ai",
    MAX_MESSAGE_LEN: 2000,
    MAX_HISTORY: 10,
    MAX_IMAGE_BYTES: 8 * 1024 * 1024,
    MAX_IMAGE_DATA_CHARS: 2_400_000,
    STORAGE_KEY: "rojak_ai_history_v1"
  };

  const QUICK_SUGGESTIONS = [
    "Cara pakai DriveK1t untuk tugas Excel",
    "Rumus IF untuk menentukan kelulusan",
    "Kenapa rumus VLOOKUP saya error?",
    "Perbedaan SUM, SUMIF, dan SUMIFS"
  ];

  const state = {
    open: false,
    sending: false,
    history: [],
    scrollY: 0,
    typingTimer: null,
    typingActive: false,
    selectedImage: null
  };

  /* ---------- ICONS ---------- */

  const ICON_CHAT = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 3l1.7 5.3a2 2 0 0 0 1.3 1.3L20.3 11l-5.3 1.7a2 2 0 0 0-1.3 1.3L12 19.3l-1.7-5.3a2 2 0 0 0-1.3-1.3L3.7 11l5.3-1.7a2 2 0 0 0 1.3-1.3L12 3z"/>
    <path d="M19 3.5l.6 1.9 1.9.6-1.9.6-.6 1.9-.6-1.9-1.9-.6 1.9-.6.6-1.9z" fill="currentColor" stroke="none"/>
  </svg>`;

  const ICON_SEND = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <line x1="22" y1="2" x2="11" y2="13"/>
    <polygon points="22 2 15 22 11 13 2 9 22 2"/>
  </svg>`;

  const ICON_IMAGE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>`;

  const ICON_RESET = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M20.49 9A9 9 0 0 0 5.64 5.64L3 8"/>
    <path d="M3 3v5h5"/>
    <path d="M3.51 15a9 9 0 0 0 14.85 3.36L21 16"/>
    <path d="M21 21v-5h-5"/>
  </svg>`;

  /* ---------- HELPERS ---------- */

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const k in attrs) {
        if (k === "class") node.className = attrs[k];
        else if (k === "html") node.innerHTML = attrs[k];
        else if (k === "text") node.textContent = attrs[k];
        else if (k.startsWith("on") && typeof attrs[k] === "function") {
          node.addEventListener(k.slice(2).toLowerCase(), attrs[k]);
        } else {
          node.setAttribute(k, attrs[k]);
        }
      }
    }
    if (children) {
      (Array.isArray(children) ? children : [children]).forEach(c => {
        if (c == null) return;
        node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
      });
    }
    return node;
  }

  function escapeHtml(str) {
    return String(str)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function formatTime(ts) {
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${hh}:${mm}`;
  }

  /* ---------- RENDER RICH TEXT ---------- */

  function renderRichText(raw) {
    if (!raw) return "";

    let safe = escapeHtml(raw);

    const codeBlocks = [];
    safe = safe.replace(/```([\s\S]*?)```/g, (_, code) => {
      const clean = code.replace(/^\n+|\n+$/g, '');
      codeBlocks.push(clean);
      return `\u0000CODEBLOCK${codeBlocks.length - 1}\u0000`;
    });

    safe = safe.replace(/`([^`\n]+)`/g, '<code>$1</code>');
    safe = safe.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    safe = safe.replace(/\n/g, '<br>');

    safe = safe.replace(/\u0000CODEBLOCK(\d+)\u0000/g, (_, idx) => {
      const code = codeBlocks[Number(idx)];
      const escapedCode = escapeHtml(code);
      return `<pre><code>${escapedCode}</code></pre>`;
    });

    return safe;
  }

  function isDesktopPointer() {
    return window.matchMedia && window.matchMedia("(pointer: fine)").matches;
  }

  /* ---------- STORAGE ---------- */

  function loadHistory() {
    try {
      const raw = localStorage.getItem(CONFIG.STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        state.history = parsed.slice(-30).map(m => ({
          role: m.role === "assistant" ? "assistant" : "user",
          content: String(m.content || ""),
          ts: Number(m.ts) || Date.now()
        }));
      }
    } catch (_) { /* ignore */ }
  }

  function saveHistory() {
    try {
      const lightweight = state.history.slice(-30).map(m => ({
        role: m.role,
        content: m.content,
        ts: m.ts
      }));
      localStorage.setItem(CONFIG.STORAGE_KEY, JSON.stringify(lightweight));
    } catch (_) { /* ignore */ }
  }

  /* ---------- TYPEWRITER EFFECT ---------- */

  function stopTyping() {
    if (state.typingTimer) {
      clearTimeout(state.typingTimer);
      state.typingTimer = null;
    }
    state.typingActive = false;
  }

  function typewriterEffect(bubbleEl, fullText, onDone) {
    stopTyping();
    state.typingActive = true;

    const rawText = String(fullText || "");
    const totalChars = rawText.length;

    let charsPerTick = 1;
    let tickDelay = 18;

    if (totalChars > 400) {
      charsPerTick = 3;
      tickDelay = 14;
    } else if (totalChars > 200) {
      charsPerTick = 2;
      tickDelay = 16;
    }

    let i = 0;

    function step() {
      if (!state.typingActive) return;
      if (!bubbleEl.parentNode) return;

      i += charsPerTick;
      if (i > totalChars) i = totalChars;

      const partial = rawText.slice(0, i);

      bubbleEl.innerHTML = renderRichText(partial) +
        (i < totalChars ? '<span class="rojak-ai-cursor"></span>' : '');

      const bodyEl = document.getElementById("rojakAiBody");
      if (bodyEl) bodyEl.scrollTop = bodyEl.scrollHeight;

      if (i < totalChars) {
        const lastChar = rawText.charAt(i - 1);
        let delay = tickDelay;
        if (lastChar === "." || lastChar === "!" || lastChar === "?") delay = tickDelay * 6;
        else if (lastChar === "," || lastChar === ";" || lastChar === ":") delay = tickDelay * 3;
        else if (lastChar === "\n") delay = tickDelay * 4;

        state.typingTimer = setTimeout(step, delay);
      } else {
        bubbleEl.innerHTML = renderRichText(rawText);
        state.typingActive = false;
        state.typingTimer = null;
        if (typeof onDone === "function") onDone();
      }
    }

    bubbleEl.innerHTML = '<span class="rojak-ai-cursor"></span>';
    state.typingTimer = setTimeout(step, 120);
  }

  /* ---------- RENDER ---------- */

  function appendMessageEl(role, content, ts, options) {
    options = options || {};
    const bodyEl = document.getElementById("rojakAiBody");
    if (!bodyEl) return null;

    const msg = el("div", {
      class: "rojak-ai-msg rojak-ai-msg-" + (role === "user" ? "user" : "bot")
    });

    const bubble = el("div", { class: "rojak-ai-bubble" });

    if (options.typewriter && role === "assistant") {
      const inner = el("div", { class: "rojak-ai-bubble-inner" });
      bubble.appendChild(inner);

      msg.appendChild(bubble);
      msg.appendChild(el("div", { class: "rojak-ai-time", text: formatTime(ts) }));
      bodyEl.appendChild(msg);
      scrollToBottom();

      typewriterEffect(inner, content, options.onDone);
      return msg;
    }

    if (options.image) {
      const image = el("img", { class: "rojak-ai-attachment-preview", src: options.image, alt: "Foto yang dikirim" });
      bubble.appendChild(image);
    }
    if (content) {
      bubble.appendChild(el("div", { class: "rojak-ai-bubble-inner", html: renderRichText(content) }));
    }

    msg.appendChild(bubble);
    msg.appendChild(el("div", { class: "rojak-ai-time", text: formatTime(ts) }));
    bodyEl.appendChild(msg);
    scrollToBottom();
    return msg;
  }

  function appendTypingEl() {
    const bodyEl = document.getElementById("rojakAiBody");
    if (!bodyEl) return;

    const wrap = el("div", {
      class: "rojak-ai-msg rojak-ai-msg-bot",
      id: "rojakAiTyping"
    }, [
      el("div", { class: "rojak-ai-typing" }, [
        el("span"), el("span"), el("span")
      ])
    ]);

    bodyEl.appendChild(wrap);
    scrollToBottom();
  }

  function removeTypingEl() {
    const t = document.getElementById("rojakAiTyping");
    if (t && t.parentNode) t.parentNode.removeChild(t);
  }

  function scrollToBottom() {
    const bodyEl = document.getElementById("rojakAiBody");
    if (!bodyEl) return;
    requestAnimationFrame(() => {
      bodyEl.scrollTop = bodyEl.scrollHeight;
    });
  }

  function renderQuickSuggestions() {
    const bodyEl = document.getElementById("rojakAiBody");
    if (!bodyEl) return;
    if (state.history.length > 0) return;

    const wrap = el("div", { class: "rojak-ai-suggest" });
    QUICK_SUGGESTIONS.forEach(text => {
      wrap.appendChild(el("button", {
        class: "rojak-ai-chip",
        type: "button",
        text,
        onclick: () => {
          const input = document.getElementById("rojakAiInput");
          if (!input) return;

          // Auto-fill lalu langsung kirim
          input.value = text;
          autoGrow(input);
          sendMessage();
        }
      }));
    });
    bodyEl.appendChild(wrap);
  }

  function renderHistory() {
    const bodyEl = document.getElementById("rojakAiBody");
    if (!bodyEl) return;

    bodyEl.innerHTML = "";

    if (state.history.length === 0) {
      appendMessageEl(
        "assistant",
        "Halo! Saya Rojak AI, asisten Rojak DriveK1t.\n\nSaya bisa bantu cari rumus Excel, jelasin fungsi, atau pandu cara pakai DriveK1t. Mau tanya apa?",
        Date.now()
      );
      renderQuickSuggestions();
      return;
    }

    state.history.forEach(m => {
      appendMessageEl(m.role, m.content, m.ts);
    });
  }

  /* ---------- TEXTAREA ---------- */

  function autoGrow(ta) {
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, 100) + "px";
  }

  /* ---------- PANEL ---------- */

  function openPanel() {
    const panel = document.getElementById("rojakAiPanel");
    const input = document.getElementById("rojakAiInput");
    if (!panel) return;

    panel.classList.add("rojak-ai-open");
    state.open = true;

    state.scrollY = window.scrollY || window.pageYOffset || 0;
    document.body.classList.add("rojak-ai-no-scroll");

    const isDesktop = isDesktopPointer();

    setTimeout(() => {
      if (isDesktop && input) input.focus();
      scrollToBottom();
    }, 60);
  }

  function closePanel() {
    const panel = document.getElementById("rojakAiPanel");
    if (!panel) return;

    panel.classList.remove("rojak-ai-open");
    state.open = false;

    document.body.classList.remove("rojak-ai-no-scroll");

    const input = document.getElementById("rojakAiInput");
    if (input && document.activeElement === input) {
      input.blur();
    }

    if (state.scrollY) {
      window.scrollTo(0, state.scrollY);
    }
  }

  function togglePanel() {
    state.open ? closePanel() : openPanel();
  }

  async function prepareImage(file) {
    if (!file || !file.type || !/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      throw new Error("Pilih foto JPG, PNG, atau WebP.");
    }
    if (file.size > CONFIG.MAX_IMAGE_BYTES) throw new Error("Ukuran foto maksimal 8 MB.");

    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch (_) {
      throw new Error("Foto tidak dapat dibaca. Coba simpan sebagai JPG atau PNG.");
    }

    const maxSide = 1600;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();

    let dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    if (dataUrl.length > CONFIG.MAX_IMAGE_DATA_CHARS) {
      dataUrl = canvas.toDataURL("image/jpeg", 0.65);
    }
    if (dataUrl.length > CONFIG.MAX_IMAGE_DATA_CHARS) {
      throw new Error("Foto masih terlalu besar setelah diperkecil. Pilih foto lain.");
    }
    return dataUrl;
  }

  function setSelectedImage(dataUrl) {
    state.selectedImage = dataUrl || null;
    const preview = document.getElementById("rojakAiImagePreview");
    if (!preview) return;
    preview.innerHTML = "";
    preview.hidden = !state.selectedImage;
    if (state.selectedImage) {
      preview.appendChild(el("img", { src: state.selectedImage, alt: "Pratinjau foto" }));
      preview.appendChild(el("span", { text: "Foto siap dikirim" }));
      preview.appendChild(el("button", {
        type: "button", class: "rojak-ai-image-remove", text: "×",
        title: "Hapus foto", "aria-label": "Hapus foto",
        onclick: () => {
          setSelectedImage(null);
          const picker = document.getElementById("rojakAiImageInput");
          if (picker) picker.value = "";
        }
      }));
    }
  }

  /* ---------- SEND ---------- */

  async function sendMessage() {
    if (state.sending) return;

    const input = document.getElementById("rojakAiInput");
    if (!input) return;

    const text = (input.value || "").trim();
    const imageData = state.selectedImage;
    if (!text && !imageData) return;

    if (text.length > CONFIG.MAX_MESSAGE_LEN) {
      alert("Pesan terlalu panjang.");
      return;
    }

    stopTyping();

    const sugg = document.querySelector(".rojak-ai-suggest");
    if (sugg) sugg.remove();

    const ts = Date.now();
    appendMessageEl("user", text || "Tolong analisis foto ini.", ts, { image: imageData });

    const userContent = text || (imageData ? "Tolong analisis foto ini." : "");
    state.history.push({ role: "user", content: userContent, ts });
    // Persist the user's turn immediately so a reload or failed upstream request
    // does not silently discard the latest conversation context.
    saveHistory();

    input.value = "";
    autoGrow(input);
    setSelectedImage(null);
    const imagePicker = document.getElementById("rojakAiImageInput");
    if (imagePicker) imagePicker.value = "";

    state.sending = true;
    const sendBtn = document.getElementById("rojakAiSend");
    if (sendBtn) sendBtn.disabled = true;

    appendTypingEl();

    try {
      const payloadMessages = state.history
        .slice(-CONFIG.MAX_HISTORY)
        .map(m => ({ role: m.role, content: m.content }));
      if (imageData && payloadMessages.length) {
        const last = payloadMessages[payloadMessages.length - 1];
        last.content = [
          { type: "text", text: userContent },
          { type: "image_url", image_url: { url: imageData, detail: "high" } }
        ];
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 26000);

      let res;
      try {
        res = await fetch(CONFIG.API_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages: payloadMessages }),
          signal: controller.signal
        });
      } catch (fetchError) {
        if (fetchError?.name === "AbortError") {
          throw new Error("TIMEOUT");
        }
        throw fetchError;
      } finally {
        clearTimeout(timeoutId);
      }

      removeTypingEl();

      if (!res.ok) {
        let errMsg = "Maaf, Rojak AI sedang mengalami masalah. Coba lagi beberapa saat.";
        try {
          const j = await res.json();
          if (j && (j.error || j.message)) {
            errMsg = j.error || j.message;
          }
        } catch (_) {
          // Response bukan JSON — biasanya HTML error dari Vercel
          errMsg = "ERROR " + res.status + " — Response bukan JSON. Cek Vercel Logs.";
        }
        appendMessageEl("assistant", errMsg, Date.now(), { typewriter: true });
        return;
      }

      const data = await res.json();
      const reply = (data && data.reply) ? String(data.reply) : "Maaf, tidak ada balasan.";

      const replyTs = Date.now();
      state.history.push({ role: "assistant", content: reply, ts: replyTs });
      // Save the actual answer before animation; the typewriter is presentation only.
      saveHistory();
      appendMessageEl("assistant", reply, replyTs, { typewriter: true });

    } catch (err) {
      removeTypingEl();
      console.error("[Rojak AI] fetch error:", err);

      const errorMessage =
        err?.message === "TIMEOUT"
          ? "Rojak AI terlalu lama merespons. Coba kirim lagi."
          : "Tidak dapat terhubung ke Rojak AI. Periksa koneksi internet kamu.";

      appendMessageEl("assistant", errorMessage, Date.now(), {
        typewriter: true
      });
    } finally {
      state.sending = false;
      if (sendBtn) sendBtn.disabled = false;
    }
  }

  /* ---------- RESET ---------- */

  function performReset() {
    stopTyping();
    state.history = [];
    try { localStorage.removeItem(CONFIG.STORAGE_KEY); } catch (_) {}
    renderHistory();
  }

  function resetConversation() {
    if (window.RDKConfirm && typeof window.RDKConfirm.show === "function") {
      window.RDKConfirm.show({
        title: "Reset Percakapan?",
        message: "Semua riwayat chat dengan Rojak AI akan dihapus. Yakin ingin melanjutkan?",
        confirmText: "Ya, Reset",
        cancelText: "Batal",
        danger: true,
        onConfirm: function () {
          performReset();
        }
      });
      return;
    }

    if (confirm("Reset percakapan Rojak AI?")) {
      performReset();
    }
  }

  /* ---------- BUILD ---------- */

  function buildWidget() {
    const fabIcon = el("span", { class: "rojak-ai-fab-icon" });
    fabIcon.innerHTML = ICON_CHAT;
    fabIcon.appendChild(el("span", { class: "rojak-ai-fab-dot" }));

    const fab = el("button", {
      class: "rojak-ai-fab",
      type: "button",
      id: "rojakAiFab",
      title: "Chat dengan Rojak AI",
      "aria-label": "Buka Rojak AI"
    }, [
      fabIcon,
      el("span", { text: "Rojak AI" })
    ]);

    const panel = el("div", {
      class: "rojak-ai-panel",
      id: "rojakAiPanel",
      role: "dialog",
      "aria-label": "Rojak AI Chat"
    });

    const header = el("div", { class: "rojak-ai-header" }, [
      el("div", { class: "rojak-ai-header-left" }, [
        el("div", { class: "rojak-ai-avatar", text: "R" }),
        el("div", { class: "rojak-ai-title" }, [
          el("div", { class: "rojak-ai-title-name", text: "Rojak AI" }),
          el("div", { class: "rojak-ai-title-status" }, [
            el("span", { class: "rojak-ai-status-dot" }),
            el("span", { text: "Online" })
          ])
        ])
      ]),
      el("div", { class: "rojak-ai-header-actions" }, [
        el("button", {
          class: "rojak-ai-icon-button",
          type: "button",
          title: "Reset percakapan",
          "aria-label": "Reset percakapan",
          id: "rojakAiReset",
          html: ICON_RESET
        }),
        el("button", {
          class: "rojak-ai-icon-button",
          type: "button",
          title: "Tutup",
          "aria-label": "Tutup chat",
          id: "rojakAiClose",
          html: "×"
        })
      ])
    ]);

    const body = el("div", {
      class: "rojak-ai-body",
      id: "rojakAiBody"
    });

    const textarea = el("textarea", {
      class: "rojak-ai-textarea",
      id: "rojakAiInput",
      placeholder: "Tanya rumus Excel atau cara pakai DriveK1t...",
      rows: "1",
      maxlength: String(CONFIG.MAX_MESSAGE_LEN)
    });

    const sendBtn = el("button", {
      class: "rojak-ai-send",
      type: "button",
      id: "rojakAiSend",
      title: "Kirim",
      "aria-label": "Kirim pesan",
      html: ICON_SEND
    });

    const imagePicker = el("input", {
      type: "file", id: "rojakAiImageInput", accept: "image/jpeg,image/png,image/webp",
      class: "rojak-ai-image-input", "aria-label": "Pilih foto"
    });
    const imageButton = el("button", {
      class: "rojak-ai-image-button", type: "button", id: "rojakAiImageButton",
      title: "Kirim foto soal atau tabel Excel", "aria-label": "Pilih foto", html: ICON_IMAGE
    });
    const imagePreview = el("div", { class: "rojak-ai-image-preview", id: "rojakAiImagePreview" });
    imagePreview.hidden = true;

    const footer = el("div", { class: "rojak-ai-footer" }, [
      imagePreview,
      el("div", { class: "rojak-ai-input-row" }, [
        imageButton,
        imagePicker,
        textarea,
        sendBtn
      ]),
      el("div", {
        class: "rojak-ai-hint",
        text: "Kirim foto soal Excel atau tanyakan rumus. Rojak AI bisa salah, cek ulang hasilnya."
      })
    ]);

    panel.appendChild(header);
    panel.appendChild(body);
    panel.appendChild(footer);

    document.body.appendChild(fab);
    document.body.appendChild(panel);
  }

  /* ---------- INIT ---------- */

  function init() {
    if (document.getElementById("rojakAiFab")) return;

    buildWidget();
    loadHistory();
    renderHistory();

    const fab = document.getElementById("rojakAiFab");
    if (fab) fab.addEventListener("click", togglePanel);

    const closeBtn = document.getElementById("rojakAiClose");
    if (closeBtn) closeBtn.addEventListener("click", closePanel);

    const resetBtn = document.getElementById("rojakAiReset");
    if (resetBtn) resetBtn.addEventListener("click", resetConversation);

    const sendBtn = document.getElementById("rojakAiSend");
    if (sendBtn) sendBtn.addEventListener("click", sendMessage);

    const imageButton = document.getElementById("rojakAiImageButton");
    const imagePicker = document.getElementById("rojakAiImageInput");
    if (imageButton && imagePicker) {
      imageButton.addEventListener("click", () => imagePicker.click());
      imagePicker.addEventListener("change", async () => {
        const file = imagePicker.files && imagePicker.files[0];
        if (!file) return;
        try {
          const dataUrl = await prepareImage(file);
          setSelectedImage(dataUrl);
        } catch (error) {
          alert(error.message || "Foto tidak dapat diproses.");
          imagePicker.value = "";
        }
      });
    }

    const textarea = document.getElementById("rojakAiInput");
    if (textarea) {
      textarea.addEventListener("input", () => autoGrow(textarea));
      textarea.addEventListener("keydown", e => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          sendMessage();
        }
      });
    }

    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && state.open) closePanel();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

})();