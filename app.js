let sessionState = {
    connected: false,
    paused: false,
    peer: null,
    activeConn: null,
    peerId: "",
    token: "",
    tempCode: "",
    slideNumber: 1,
    transferCancelled: false
  };
  
  function generateRandomToken(length) {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let out = "";
    for (let i = 0; i < length; i++) {
      out += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return out;
  }
  
  // 1. Initialize Free PeerJS Node (Uses public PeerJS signaling server at $0 cost)
  function initPeerBridge() {
    if (sessionState.peer) {
      sessionState.peer.destroy();
    }
  
    const rawCode = generateRandomToken(6);
    sessionState.tempCode = rawCode.slice(0, 3) + "-" + rawCode.slice(3);
    sessionState.token = generateRandomToken(12);
    // Deterministic Peer ID so phone can connect via QR OR by typing the 6-char code!
    const deterministicPeerId = "studentos-pc-" + rawCode.toLowerCase();
  
    const peer = new Peer(deterministicPeerId, { debug: 1 });
    sessionState.peer = peer;
  
    peer.on("open", (id) => {
      sessionState.peerId = id;
      renderQrAndPayload(rawCode, id);
      setBridgeStatus("Ready • Scan QR or enter code " + sessionState.tempCode + " on phone");
    });
  
    // Fires automatically when your Android phone connects!
    peer.on("connection", (conn) => {
      sessionState.activeConn = conn;
      setupDataChannel(conn);
    });
  
    peer.on("error", (err) => {
      console.warn("PeerJS notice:", err);
      setBridgeStatus("Bridge notice: " + err.type + " (Click Refresh if needed)");
    });
  }
  
  function renderQrAndPayload(rawCode, peerId) {
    const pcName = (document.getElementById("pcNameInput").value || "DESKTOP-STUDENTOS").trim();
  
    // Matches Android ConnectPcEngine.parseQrPayload() + includes peerId for live WebRTC
    const payload = {
      app: "StudentOS-PC",
      id: peerId,
      peerId: peerId,
      name: pcName,
      ip: window.location.hostname || "web-bridge",
      port: 8999,
      token: sessionState.token,
      code: rawCode
    };
  
    document.getElementById("tempCodeDisplay").textContent = sessionState.tempCode;
    document.getElementById("rawPayloadPreview").textContent = JSON.stringify(payload, null, 2);
  
    const qrContainer = document.getElementById("qrcode");
    qrContainer.innerHTML = "";
    new QRCode(qrContainer, {
      text: JSON.stringify(payload),
      width: 152,
      height: 152,
      colorDark: "#0f172a",
      colorLight: "#ffffff",
      correctLevel: QRCode.CorrectLevel.M
    });
  }
  
  // 2. Handle Live Incoming & Outgoing Data Over WebRTC
  function setupDataChannel(conn) {
    conn.on("open", () => {
      sessionState.connected = true;
      sessionState.paused = false;
      updateConnectionUI();
      setBridgeStatus("Live WebRTC tunnel open with Android phone!");
      conn.send({
        type: "HANDSHAKE_ACK",
        pcName: (document.getElementById("pcNameInput").value || "DESKTOP-STUDENTOS").trim()
      });
    });
  
    conn.on("data", (packet) => {
      if (!packet || sessionState.paused) return;
  
      if (packet.type === "CLIPBOARD") {
        document.getElementById("clipboardTextarea").value = packet.text || "";
        document.getElementById("clipboardFeedback").textContent =
          "Received text from phone (" + (packet.text || "").length + " chars)!";
      } else if (packet.type === "LINK") {
        addSharedLinkItem(packet.url, "Received from Phone");
      } else if (packet.type === "SLIDE_CMD") {
        applySlideCommand(packet.action || "Next Slide");
      } else if (packet.type === "FILE") {
        receiveFileFromPhone(packet.fileName, packet.mimeType, packet.data);
      }
    });
  
    conn.on("close", () => {
      sessionState.connected = false;
      sessionState.activeConn = null;
      updateConnectionUI();
      initPeerBridge();
    });
  }
  
  function receiveFileFromPhone(fileName, mimeType, arrayBuffer) {
    const blob = new Blob([arrayBuffer], { type: mimeType || "application/octet-stream" });
    const downloadUrl = URL.createObjectURL(blob);
  
    const li = document.createElement("li");
    li.innerHTML = `
      <span><strong>Mobile → PC:</strong> ${fileName}</span>
      <a href="${downloadUrl}" download="${fileName}" class="btn btn-primary btn-sm">Download</a>
    `;
    document.getElementById("transferHistoryList").prepend(li);
  }
  
  function setBridgeStatus(msg) {
    const el = document.getElementById("peerBridgeStatus");
    if (el) el.textContent = msg;
  }
  
  function updateConnectionUI() {
    const pill = document.getElementById("connectionPill");
    const statusText = document.getElementById("connectionStatusText");
    const pairingView = document.getElementById("pairingView");
    const workspaceView = document.getElementById("workspaceView");
  
    if (!sessionState.connected) {
      pill.className = "status-pill status-offline";
      statusText.textContent = "Waiting for Phone";
      pairingView.classList.remove("hidden");
      workspaceView.classList.add("hidden");
      return;
    }
  
    pairingView.classList.add("hidden");
    workspaceView.classList.remove("hidden");
  
    if (sessionState.paused) {
      pill.className = "status-pill status-paused";
      statusText.textContent = "Sharing Paused";
      document.getElementById("privacyStatusDesc").textContent = "All file, clipboard, and link sharing is paused.";
      document.getElementById("btnPauseSharing").textContent = "Resume Sharing";
    } else {
      pill.className = "status-pill status-online";
      statusText.textContent = "Connected • Android Phone";
      document.getElementById("privacyStatusDesc").textContent = "Live encrypted peer-to-peer session active.";
      document.getElementById("btnPauseSharing").textContent = "Pause Sharing";
    }
  }
  
  function ensureActiveSession() {
    if (!sessionState.connected) return false;
    if (sessionState.paused) {
      alert("Sharing is paused. Click 'Resume Sharing' first.");
      return false;
    }
    return true;
  }
  
  // Button Event Wiring
  document.getElementById("btnRegenerate").addEventListener("click", initPeerBridge);
  
  document.getElementById("btnCopyPayload").addEventListener("click", () => {
    navigator.clipboard.writeText(document.getElementById("rawPayloadPreview").textContent);
    alert("QR JSON payload copied!");
  });
  
  document.getElementById("btnSimulatePhoneConnect").addEventListener("click", () => {
    sessionState.connected = true;
    sessionState.paused = false;
    updateConnectionUI();
  });
  
  document.getElementById("btnPauseSharing").addEventListener("click", () => {
    sessionState.paused = !sessionState.paused;
    if (sessionState.activeConn && sessionState.activeConn.open) {
      sessionState.activeConn.send({ type: "PRIVACY_PAUSE", paused: sessionState.paused });
    }
    updateConnectionUI();
  });
  
  document.getElementById("btnQuickDisconnect").addEventListener("click", () => {
    if (confirm("Disconnect from your Android phone immediately?")) {
      if (sessionState.activeConn) sessionState.activeConn.close();
      sessionState.connected = false;
      sessionState.paused = false;
      updateConnectionUI();
      initPeerBridge();
    }
  });
  
  // Send Real Files from PC -> Mobile
  document.getElementById("pcFileInput").addEventListener("change", async (e) => {
    if (!ensureActiveSession()) return;
    const files = Array.from(e.target.files);
    if (!files.length) return;
  
    const box = document.getElementById("transferProgressBox");
    box.classList.remove("hidden");
  
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      document.getElementById("transferFileName").textContent = `PC → Mobile: ${file.name}`;
      document.getElementById("transferPercent").textContent = "50%";
      document.getElementById("transferFill").style.width = "50%";
  
      if (sessionState.activeConn && sessionState.activeConn.open) {
        const buffer = await file.arrayBuffer();
        sessionState.activeConn.send({
          type: "FILE",
          fileName: file.name,
          mimeType: file.type,
          data: buffer
        });
      }
  
      document.getElementById("transferPercent").textContent = "100%";
      document.getElementById("transferFill").style.width = "100%";
  
      const li = document.createElement("li");
      li.innerHTML = `<span><strong>PC → Mobile:</strong> ${file.name}</span><span style="color:#059669;font-weight:700;">Sent ✓</span>`;
      document.getElementById("transferHistoryList").prepend(li);
    }
  
    setTimeout(() => box.classList.add("hidden"), 600);
    e.target.value = "";
  });
  
  // Two-Way Clipboard Sync
  document.getElementById("btnSendClipboard").addEventListener("click", () => {
    if (!ensureActiveSession()) return;
    const text = document.getElementById("clipboardTextarea").value.trim();
    if (!text) return;
  
    if (sessionState.activeConn && sessionState.activeConn.open) {
      sessionState.activeConn.send({ type: "CLIPBOARD", text });
    }
    document.getElementById("clipboardFeedback").textContent = `Sent ${text.length} characters to phone.`;
  });
  
  document.getElementById("btnReadPcClipboard").addEventListener("click", async () => {
    try {
      const text = await navigator.clipboard.readText();
      document.getElementById("clipboardTextarea").value = text;
      document.getElementById("clipboardFeedback").textContent = "Pasted text from PC clipboard.";
    } catch {
      document.getElementById("clipboardFeedback").textContent = "Press Ctrl+V inside the box to paste manually.";
    }
  });
  
  // Instant Link Sharing
  document.getElementById("btnSendLink").addEventListener("click", () => {
    if (!ensureActiveSession()) return;
    let url = document.getElementById("linkShareInput").value.trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) url = "https://" + url;
  
    if (sessionState.activeConn && sessionState.activeConn.open) {
      sessionState.activeConn.send({ type: "LINK", url });
    }
    addSharedLinkItem(url, "Sent to Phone");
    document.getElementById("linkShareInput").value = "";
  });
  
  function addSharedLinkItem(url, badgeText) {
    const li = document.createElement("li");
    li.innerHTML = `<a href="${url}" target="_blank" rel="noopener">${url}</a><span style="color:#2563eb;font-weight:600;">${badgeText}</span>`;
    document.getElementById("sharedLinksList").prepend(li);
  }
  
  // Presentation Remote Receiver
  function simulateSlideCommand(action) {
    if (!ensureActiveSession()) return;
    applySlideCommand(action);
  }
  
  function applySlideCommand(action) {
    if (action.includes("Next")) sessionState.slideNumber++;
    if (action.includes("Previous") && sessionState.slideNumber > 1) sessionState.slideNumber--;
    document.getElementById("slideCommandBadge").textContent = `Slide ${sessionState.slideNumber} • ${action}`;
  }
  
  // Start Free PeerJS Bridge on Load
  initPeerBridge();