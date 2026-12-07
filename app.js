// StudentOS PC Web Companion — Instant QR + 6-Char Code + PeerJS WebRTC Bridge
(function () {
  const CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // Ambiguity-free characters (no 0/O or 1/I)
  let peer = null;
  let activeConn = null;
  let currentCode = "";
  let isPaused = false;

  // DOM Elements
  const pairingView = document.getElementById("pairingView");
  const workspaceView = document.getElementById("workspaceView");
  const qrContainer = document.getElementById("qrContainer");
  const tempCodeText = document.getElementById("tempCodeText");
  const statusBadge = document.getElementById("statusBadge");
  const statusText = document.getElementById("statusText");
  const connectedDeviceName = document.getElementById("connectedDeviceName");

  const btnNewCode = document.getElementById("btnNewCode");
  const btnCopyCode = document.getElementById("btnCopyCode");
  const btnSimulateConnect = document.getElementById("btnSimulateConnect");

  function generateCode(length = 6) {
    let result = "";
    const array = new Uint32Array(length);
    window.crypto.getRandomValues(array);
    for (let i = 0; i < length; i++) {
      result += CHARS[array[i] % CHARS.length];
    }
    return result;
  }

  function renderQrCode(payloadString) {
    if (!qrContainer) return;
    qrContainer.innerHTML = "";

    // Primary: Local QRCode.js library
    if (typeof QRCode !== "undefined") {
      try {
        new QRCode(qrContainer, {
          text: payloadString,
          width: 210,
          height: 210,
          colorDark: "#0F172A",
          colorLight: "#FFFFFF",
          correctLevel: QRCode.CorrectLevel.M
        });
        return;
      } catch (e) {
        console.warn("QRCode.js failed, using SVG/Image fallback:", e);
      }
    }

    // Fallback: Zero-dependency QR image if CDN script was blocked
    const img = document.createElement("img");
    img.src =
      "https://api.qrserver.com/v1/create-qr-code/?size=210x210&data=" +
      encodeURIComponent(payloadString);
    img.alt = "StudentOS Pairing QR Code";
    img.width = 210;
    img.height = 210;
    img.style.borderRadius = "12px";
    qrContainer.appendChild(img);
  }

  function setStatus(connected, label) {
    if (statusText) statusText.textContent = label;
    if (statusBadge) {
      statusBadge.classList.toggle("connected", connected);
    }
  }

  function showDashboard(deviceName) {
    if (connectedDeviceName) {
      connectedDeviceName.textContent = deviceName || "StudentOS Android";
    }
    if (pairingView) pairingView.classList.add("hidden");
    if (workspaceView) workspaceView.classList.remove("hidden");
    setStatus(true, "Connected • " + (deviceName || "Android Phone"));
  }

  function showPairingScreen() {
    if (workspaceView) workspaceView.classList.add("hidden");
    if (pairingView) pairingView.classList.remove("hidden");
    setStatus(false, "Waiting for phone (" + currentCode + ")");
  }

  function startNewPairingSession() {
    // Clean up previous PeerJS session
    if (activeConn) {
      try { activeConn.close(); } catch (e) {}
      activeConn = null;
    }
    if (peer) {
      try { peer.destroy(); } catch (e) {}
      peer = null;
    }

    // 1. Immediately generate & display new 6-char code and QR code (never waits on network)
    currentCode = generateCode(6);
    if (tempCodeText) {
      tempCodeText.textContent = currentCode;
    }

    const qrPayload = JSON.stringify({
      app: "StudentOS-PC",
      id: "pc-" + currentCode,
      name: "StudentOS Web PC (" + currentCode + ")",
      ip: "WebRTC",
      port: 443,
      code: currentCode,
      token: currentCode
    });

    renderQrCode(qrPayload);
    showPairingScreen();

    // 2. Open PeerJS listener on "studentos-pc-<CODE>"
    if (typeof Peer === "undefined") {
      setStatus(false, "Code ready: " + currentCode + " (Offline preview)");
      return;
    }

    const peerId = "studentos-pc-" + currentCode;
    peer = new Peer(peerId, {
      debug: 1,
      config: {
        iceServers: [
          { urls: "stun:stun.l.google.com:19302" },
          { urls: "stun:stun1.l.google.com:19302" }
        ]
      }
    });

    peer.on("open", function () {
      setStatus(false, "Ready to pair • Code: " + currentCode);
    });

    peer.on("connection", function (conn) {
      activeConn = conn;

      conn.on("open", function () {
        showDashboard("StudentOS Android");
      });

      conn.on("data", function (rawData) {
        handleIncomingMessage(rawData);
      });

      conn.on("close", function () {
        activeConn = null;
        showPairingScreen();
      });
    });

    peer.on("error", function (err) {
      console.warn("PeerJS notice:", err);
      if (err && err.type === "unavailable-id") {
        // Collision — generate another fresh code automatically
        startNewPairingSession();
      }
    });
  }

  function handleIncomingMessage(rawData) {
    if (isPaused) return;
    let msg = rawData;
    if (typeof rawData === "string") {
      try { msg = JSON.parse(rawData); } catch (e) { return; }
    }
    if (!msg || !msg.type) return;

    if (msg.type === "hello") {
      showDashboard(msg.device || "StudentOS Android");
    } else if (msg.type === "clipboard") {
      const box = document.getElementById("clipboardInput");
      if (box) box.value = msg.text || "";
    } else if (msg.type === "link") {
      const list = document.getElementById("receivedLinksList");
      if (list && msg.url) {
        const a = document.createElement("a");
        a.href = msg.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = msg.url;
        a.style.display = "block";
        a.style.marginTop = "6px";
        list.prepend(a);
      }
    } else if (msg.type === "file") {
      const list = document.getElementById("receivedFilesList");
      if (list && msg.data) {
        const link = document.createElement("a");
        link.href = "data:" + (msg.mime || "application/octet-stream") + ";base64," + msg.data;
        link.download = msg.name || "received_file";
        link.textContent = "⬇ Download " + (msg.name || "file");
        link.style.display = "block";
        link.style.marginTop = "8px";
        list.prepend(link);
      }
    } else if (msg.type === "presentation") {
      const slideLabel = document.getElementById("slideStatusText");
      if (slideLabel) {
        slideLabel.textContent = "Last Remote Command: " + msg.command;
      }
    }
  }

  function sendToPhone(obj) {
    if (activeConn && activeConn.open && !isPaused) {
      activeConn.send(JSON.stringify(obj));
    }
  }

  // Wire Buttons
  if (btnNewCode) {
    btnNewCode.addEventListener("click", startNewPairingSession);
  }

  if (btnCopyCode) {
    btnCopyCode.addEventListener("click", function () {
      if (!currentCode) return;
      navigator.clipboard?.writeText(currentCode);
      btnCopyCode.textContent = "Copied!";
      setTimeout(() => (btnCopyCode.textContent = "Copy Code"), 1500);
    });
  }

  if (btnSimulateConnect) {
    btnSimulateConnect.addEventListener("click", function () {
      showDashboard("Demo Preview Device");
    });
  }

  // Dashboard Actions (PC -> Phone)
  document.getElementById("btnSendClipboard")?.addEventListener("click", function () {
    const text = document.getElementById("clipboardInput")?.value || "";
    sendToPhone({ type: "clipboard", text });
  });

  document.getElementById("btnSendLink")?.addEventListener("click", function () {
    const url = document.getElementById("linkInput")?.value.trim() || "";
    if (url) sendToPhone({ type: "link", url });
  });

  document.getElementById("btnSendFile")?.addEventListener("click", function () {
    const fileInput = document.getElementById("pcFileInput");
    const file = fileInput?.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      const base64 = String(reader.result).split(",")[1] || "";
      sendToPhone({
        type: "file",
        name: file.name,
        mime: file.type || "application/octet-stream",
        size: file.size,
        data: base64
      });
    };
    reader.readAsDataURL(file);
  });

  document.getElementById("btnPauseSharing")?.addEventListener("click", function () {
    isPaused = !isPaused;
    this.textContent = isPaused ? "Resume Sharing" : "Pause Sharing";
  });

  document.getElementById("btnDisconnect")?.addEventListener("click", function () {
    startNewPairingSession();
  });

  // Start immediately on page load
  window.addEventListener("DOMContentLoaded", startNewPairingSession);
  if (document.readyState !== "loading") {
    startNewPairingSession();
  }
})();
