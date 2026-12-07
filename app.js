// StudentOS — Connect Mobile with PC Web Companion (Complete Updated app.js)
(function () {
  const CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // Ambiguity-free characters (no 0/O or 1/I)
  let peer = null;
  let activeConn = null;
  let currentCode = "";
  let currentPayloadJson = "";
  let isPaused = false;
  let slideNumber = 1;

  // Exact DOM references from index.html
  const pairingView = document.getElementById("pairingView");
  const workspaceView = document.getElementById("workspaceView");
  const connectionPill = document.getElementById("connectionPill");
  const connectionStatusText = document.getElementById("connectionStatusText");

  const qrcodeBox = document.getElementById("qrcode");
  const pcNameInput = document.getElementById("pcNameInput");
  const btnRegenerate = document.getElementById("btnRegenerate");
  const tempCodeDisplay = document.getElementById("tempCodeDisplay");
  const rawPayloadPreview = document.getElementById("rawPayloadPreview");
  const btnCopyPayload = document.getElementById("btnCopyPayload");
  const btnSimulatePhoneConnect = document.getElementById("btnSimulatePhoneConnect");

  // Workspace elements
  const connectedDeviceTitle = document.getElementById("connectedDeviceTitle");
  const privacyStatusDesc = document.getElementById("privacyStatusDesc");
  const btnPauseSharing = document.getElementById("btnPauseSharing");
  const btnQuickDisconnect = document.getElementById("btnQuickDisconnect");

  const pcFileInput = document.getElementById("pcFileInput");
  const peerBridgeStatus = document.getElementById("peerBridgeStatus");
  const transferHistoryList = document.getElementById("transferHistoryList");

  const clipboardTextarea = document.getElementById("clipboardTextarea");
  const btnSendClipboard = document.getElementById("btnSendClipboard");
  const btnReadPcClipboard = document.getElementById("btnReadPcClipboard");
  const clipboardFeedback = document.getElementById("clipboardFeedback");

  const linkShareInput = document.getElementById("linkShareInput");
  const btnSendLink = document.getElementById("btnSendLink");
  const sharedLinksList = document.getElementById("sharedLinksList");

  const slideCommandBadge = document.getElementById("slideCommandBadge");

  function generateCode(length = 6) {
    let raw = "";
    const buf = new Uint32Array(length);
    window.crypto.getRandomValues(buf);
    for (let i = 0; i < length; i++) {
      raw += CHARS[buf[i] % CHARS.length];
    }
    return raw;
  }

  function formatDisplayCode(code) {
    return code.slice(0, 3) + "-" + code.slice(3);
  }

  function renderQr(text) {
    if (!qrcodeBox) return;
    qrcodeBox.innerHTML = "";

    if (typeof QRCode !== "undefined") {
      try {
        new QRCode(qrcodeBox, {
          text: text,
          width: 200,
          height: 200,
          colorDark: "#0F172A",
          colorLight: "#FFFFFF",
          correctLevel: QRCode.CorrectLevel.M
        });
        return;
      } catch (e) {
        console.warn("QRCode.js fallback triggered:", e);
      }
    }

    // Zero-dependency fallback image if CDN script was blocked
    const img = document.createElement("img");
    img.src = "https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=" + encodeURIComponent(text);
    img.alt = "StudentOS QR Code";
    img.width = 200;
    img.height = 200;
    qrcodeBox.appendChild(img);
  }

  function setStatusPill(isOnline, text) {
    if (connectionStatusText) connectionStatusText.textContent = text;
    if (connectionPill) {
      connectionPill.classList.toggle("status-online", isOnline);
      connectionPill.classList.toggle("status-offline", !isOnline);
    }
  }

  function switchToDashboard(deviceName) {
    if (connectedDeviceTitle) {
      connectedDeviceTitle.textContent = "Connected to " + (deviceName || "StudentOS Android");
    }
    if (pairingView) pairingView.classList.add("hidden");
    if (workspaceView) workspaceView.classList.remove("hidden");
    setStatusPill(true, "Connected • " + (deviceName || "Android Phone"));
    if (peerBridgeStatus) {
      peerBridgeStatus.textContent = "Live WebRTC session active (" + currentCode + ")";
    }
  }

  function switchToPairing() {
    if (workspaceView) workspaceView.classList.add("hidden");
    if (pairingView) pairingView.classList.remove("hidden");
    setStatusPill(false, "Connecting Signaling • Code: " + formatDisplayCode(currentCode));
  }

  function generateNewSession() {
    if (activeConn) {
      try { activeConn.close(); } catch (e) {}
      activeConn = null;
    }
    if (peer) {
      try { peer.destroy(); } catch (e) {}
      peer = null;
    }

    currentCode = generateCode(6);
    const pcName = (pcNameInput?.value || "DESKTOP-STUDENTOS").trim();

    if (tempCodeDisplay) {
      tempCodeDisplay.textContent = formatDisplayCode(currentCode);
    }

    const payloadObj = {
      app: "StudentOS-PC",
      id: "pc-" + currentCode,
      name: pcName,
      ip: "WebRTC",
      port: 443,
      code: currentCode,
      token: currentCode
    };
    currentPayloadJson = JSON.stringify(payloadObj, null, 2);

    if (rawPayloadPreview) {
      rawPayloadPreview.textContent = currentPayloadJson;
    }

    renderQr(JSON.stringify(payloadObj));
    switchToPairing();

    if (typeof Peer === "undefined") {
      setStatusPill(false, "PeerJS Script Blocked • Code: " + formatDisplayCode(currentCode));
      return;
    }

    const peerId = "studentos-pc-" + currentCode;
    peer = new Peer(peerId, {
      host: "0.peerjs.com",
      port: 443,
      path: "/",
      secure: true,
      debug: 1,
      config: {
        iceServers: [
          { urls: "stun:stun.l.google.com:19302" },
          { urls: "stun:stun1.l.google.com:19302" },
          { urls: "stun:global.stun.twilio.com:3478" }
        ]
      }
    });

    peer.on("open", function () {
      setStatusPill(false, "Waiting for Phone • Code: " + formatDisplayCode(currentCode));
    });

    peer.on("connection", function (conn) {
      activeConn = conn;

      conn.on("open", function () {
        switchToDashboard("StudentOS Android");
      });

      conn.on("data", function (data) {
        handleIncomingData(data);
      });

      conn.on("close", function () {
        activeConn = null;
        generateNewSession();
      });
    });

    peer.on("disconnected", function () {
      setStatusPill(false, "Reconnecting Signaling...");
      try { peer.reconnect(); } catch (e) {}
    });

    peer.on("error", function (err) {
      console.warn("PeerJS error:", err);
      if (err && err.type === "unavailable-id") {
        generateNewSession();
      } else {
        setStatusPill(false, "Signaling Blocked (" + (err?.type || "network") + ")");
      }
    });
  }

  function handleIncomingData(rawData) {
    if (isPaused) return;
    let msg = rawData;
    if (typeof rawData === "string") {
      try { msg = JSON.parse(rawData); } catch (e) { return; }
    }
    if (!msg || !msg.type) return;

    if (msg.type === "hello") {
      switchToDashboard(msg.device || "StudentOS Android");
    } else if (msg.type === "clipboard") {
      if (clipboardTextarea) clipboardTextarea.value = msg.text || "";
      if (clipboardFeedback) clipboardFeedback.textContent = "Received text from phone clipboard!";
    } else if (msg.type === "link" && msg.url) {
      addSharedLinkItem(msg.url, "From Phone");
    } else if (msg.type === "file" && msg.data) {
      addFileHistoryItem(msg.name || "received_file", "From Phone", msg.mime, msg.data);
    } else if (msg.type === "presentation") {
      window.simulateSlideCommand(msg.command || "Slide Command");
    }
  }

  function sendToPhone(obj) {
    if (activeConn && activeConn.open && !isPaused) {
      activeConn.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }

  function addFileHistoryItem(name, direction, mime, base64Data) {
    if (!transferHistoryList) return;
    const li = document.createElement("li");
    if (base64Data) {
      const a = document.createElement("a");
      a.href = "data:" + (mime || "application/octet-stream") + ";base64," + base64Data;
      a.download = name;
      a.textContent = "⬇ " + name + " (" + direction + " — Click to Save)";
      li.appendChild(a);
    } else {
      li.textContent = "⬆ " + name + " (" + direction + ")";
    }
    transferHistoryList.prepend(li);
  }

  function addSharedLinkItem(url, source) {
    if (!sharedLinksList) return;
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = url + " (" + source + ")";
    li.appendChild(a);
    sharedLinksList.prepend(li);
  }

  // Presentation Remote Receiver
  window.simulateSlideCommand = function (cmd) {
    if (cmd.includes("Prev") && slideNumber > 1) slideNumber--;
    if (cmd.includes("Next")) slideNumber++;
    if (slideCommandBadge) {
      slideCommandBadge.textContent = "Slide " + slideNumber + " • " + cmd;
    }
  };

  // Wire Pairing Controls
  btnRegenerate?.addEventListener("click", generateNewSession);
  pcNameInput?.addEventListener("change", generateNewSession);

  btnCopyPayload?.addEventListener("click", function () {
    navigator.clipboard?.writeText(currentPayloadJson);
    btnCopyPayload.textContent = "Copied!";
    setTimeout(() => (btnCopyPayload.textContent = "Copy JSON"), 1500);
  });

  btnSimulatePhoneConnect?.addEventListener("click", function () {
    switchToDashboard("Test Phone (Preview)");
  });

  // Wire Workspace Controls
  btnPauseSharing?.addEventListener("click", function () {
    isPaused = !isPaused;
    btnPauseSharing.textContent = isPaused ? "Resume Sharing" : "Pause Sharing";
    if (privacyStatusDesc) {
      privacyStatusDesc.textContent = isPaused
        ? "Sharing is paused. Nothing is sent or received."
        : "Session active & encrypted. You control what is shared.";
    }
  });

  btnQuickDisconnect?.addEventListener("click", function () {
    generateNewSession();
  });

  pcFileInput?.addEventListener("change", function () {
    const files = Array.from(pcFileInput.files || []);
    files.forEach((file) => {
      const reader = new FileReader();
      reader.onload = function () {
        const b64 = String(reader.result).split(",")[1] || "";
        const sent = sendToPhone({
          type: "file",
          name: file.name,
          mime: file.type || "application/octet-stream",
          size: file.size,
          data: b64
        });
        addFileHistoryItem(file.name, sent ? "Sent to Phone" : "Queued (Test Mode)", null, null);
      };
      reader.readAsDataURL(file);
    });
  });

  btnSendClipboard?.addEventListener("click", function () {
    const text = clipboardTextarea?.value || "";
    if (!text.trim()) return;
    const sent = sendToPhone({ type: "clipboard", text });
    if (clipboardFeedback) {
      clipboardFeedback.textContent = sent ? "Sent to phone clipboard!" : "Preview mode: text ready to send.";
    }
  });

  btnReadPcClipboard?.addEventListener("click", async function () {
    try {
      const clip = await navigator.clipboard.readText();
      if (clipboardTextarea) clipboardTextarea.value = clip;
      if (clipboardFeedback) clipboardFeedback.textContent = "Pasted from PC clipboard.";
    } catch (e) {
      if (clipboardFeedback) clipboardFeedback.textContent = "Browser blocked clipboard read — paste with Ctrl+V.";
    }
  });

  btnSendLink?.addEventListener("click", function () {
    const url = linkShareInput?.value.trim() || "";
    if (!url) return;
    const sent = sendToPhone({ type: "link", url });
    addSharedLinkItem(url, sent ? "Sent to Phone" : "Preview Mode");
    linkShareInput.value = "";
  });

  // Boot immediately
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", generateNewSession);
  } else {
    generateNewSession();
  }
})();
