(() => {
  "use strict";

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const uid = () => "mff-" + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  const DB_NAME = "my-free-form-db";
  const DB_VERSION = 1;
  const STORE = "boards";
  const NOTE_COLORS = ["yellow", "pink", "mint", "lavender", "blue", "peach"];

  const els = {
    shell: $("#appShell"), sidebar: $("#sidebar"), boardList: $("#boardList"),
    boardCount: $("#boardCount"), boardTitle: $("#boardTitle"), breadcrumbTitle: $("#breadcrumbTitle"),
    boardEmoji: $("#boardEmoji"), itemCount: $("#itemCount"), saveStatus: $("#saveStatus"),
    viewport: $("#canvasViewport"), world: $("#canvasWorld"), items: $("#itemsLayer"),
    connections: $("#connectionLayer"), drawings: $("#drawingLayer"), canvasHint: $("#canvasHint"),
    fileInput: $("#fileInput"), toastRegion: $("#toastRegion"), modal: $("#modalBackdrop"),
    modalTitle: $("#modalTitle"), modalSymbol: $("#modalSymbol"), modalContent: $("#modalContent"),
    modalActions: $("#modalActions"), searchOverlay: $("#searchOverlay"), searchInput: $("#searchInput"),
    searchResults: $("#searchResults"), zoomValue: $("#zoomValue"), inspector: $("#inspector")
  };

  let db = null;
  let boards = [];
  let board = null;
  let selectedId = null;
  let activeTool = "select";
  let drawStyle = "pen";
  let activeDrawChoice = "pen";
  let eraserGesture = null;
  const DRAW_STYLES = {
    pen: { label: "Pen", color: "#6558d8", width: 3, opacity: 0.96, linecap: "round" },
    marker: { label: "Marker", color: "#f2c34f", width: 17, opacity: 0.34, linecap: "round", blend: "multiply" },
    pencil: { label: "Pencil", color: "#625f69", width: 2.6, opacity: 0.72, linecap: "round", dash: "1.2 1.1" },
    fineliner: { label: "Fineliner", color: "#29263f", width: 1.5, opacity: 0.98, linecap: "round" }
  };
  let panX = 0, panY = 0, scale = 1;
  let isSpaceDown = false;
  let draggingItem = null;
  let panGesture = null;
  let drawingGesture = null;
  let pinchGesture = null;
  let activePointers = new Map();
  let connectSource = null;
  let objectUrls = new Map();
  let saveTimer = null;
  let history = [];
  let future = [];
  let lastBoardCenter = null;
  let paletteIndex = 0;

  function openDatabase() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) return reject(new Error("IndexedDB is not available in this browser."));
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE)) database.createObjectStore(STORE, { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not open local storage."));
    });
  }

  function dbOperation(mode, action) {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const store = transaction.objectStore(STORE);
      const request = action(store);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Storage operation failed."));
      transaction.onabort = () => reject(transaction.error || new Error("Storage transaction aborted."));
    });
  }

  function clone(value) {
    if (typeof structuredClone === "function") return structuredClone(value);
    return JSON.parse(JSON.stringify(value));
  }

  function starterBoard() {
    return {
      id: uid(), name: "Creative space", emoji: "✳", starred: true,
      createdAt: Date.now(), updatedAt: Date.now(),
      connections: [],
      items: [
        { id: uid(), type: "note", color: "yellow", x: -175, y: -105, content: "Start messy. Great ideas rarely arrive in a straight line." },
        { id: uid(), type: "note", color: "mint", x: 120, y: -28, content: "Drop in images, videos, PDFs, links, or any file. Everything has a place here." },
        { id: uid(), type: "text", x: 8, y: 178, content: "MAKE ROOM FOR\nWHAT'S NEXT", width: 320 },
        { id: uid(), type: "shape", shape: "circle", x: -155, y: 190 }
      ]
    };
  }

  function setSaveState(state) {
    els.saveStatus.classList.toggle("saving", state === "saving");
    els.saveStatus.innerHTML = state === "saving" ? "<i></i> Saving…" : "<i></i> All changes saved";
  }

  async function saveBoardNow() {
    if (!db || !board) return;
    clearTimeout(saveTimer);
    board.updatedAt = Date.now();
    setSaveState("saving");
    const current = board;
    try {
      await dbOperation("readwrite", store => store.put(current));
      const index = boards.findIndex(entry => entry.id === current.id);
      if (index >= 0) boards[index] = current;
      else boards.unshift(current);
      renderBoardList();
      setSaveState("saved");
    } catch (error) {
      console.error(error);
      setSaveState("saved");
      toast("Couldn't save locally. Check this browser's storage permissions.");
    }
  }

  function queueSave() {
    setSaveState("saving");
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveBoardNow, 350);
  }

  function pushHistory() {
    if (!board) return;
    history.push(clone(board));
    if (history.length > 40) history.shift();
    future = [];
    updateHistoryButtons();
  }

  function updateHistoryButtons() {
    $("#undoButton").disabled = history.length === 0;
    $("#redoButton").disabled = future.length === 0;
  }

  function restoreHistory(target, source) {
    if (!target.length || !board) return;
    source.push(clone(board));
    board = target.pop();
    selectedId = null;
    queueSave();
    renderBoard();
    updateHistoryButtons();
  }

  function toast(message) {
    const node = document.createElement("div");
    node.className = "toast";
    node.textContent = message;
    els.toastRegion.appendChild(node);
    setTimeout(() => node.remove(), 2800);
  }

  function showModal(title, content, actions, symbol) {
    els.modalTitle.textContent = title;
    els.modalSymbol.textContent = symbol || "✳";
    els.modalContent.innerHTML = content || "";
    els.modalActions.innerHTML = actions || "";
    els.modal.hidden = false;
  }

  function closeModal() { els.modal.hidden = true; }

  function renderBoardList() {
    els.boardList.replaceChildren();
    const sorted = boards.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    sorted.forEach(entry => {
      const button = document.createElement("button");
      button.className = "board-list-item" + (board && entry.id === board.id ? " active" : "");
      button.type = "button";
      const emoji = document.createElement("span");
      emoji.className = "board-mini-emoji";
      emoji.textContent = entry.emoji || "✳";
      const name = document.createElement("span");
      name.className = "board-mini-name";
      name.textContent = entry.name || "Untitled board";
      const dots = document.createElement("span");
      dots.className = "board-mini-dots";
      dots.textContent = "•••";
      button.append(emoji, name, dots);
      button.addEventListener("click", () => switchBoard(entry.id));
      els.boardList.appendChild(button);
    });
    els.boardCount.textContent = String(boards.length);
  }

  function setActiveTool(tool) {
    activeTool = tool;
    $(".tool-button[data-tool]").forEach(button => button.classList.toggle("selected", button.dataset.tool === tool));
    $("#drawButton").classList.toggle("selected", tool === "draw" || tool === "eraser");
    $("#connectorButton").classList.toggle("selected", tool === "connector");
    els.viewport.classList.toggle("tool-hand", tool === "hand");
    els.viewport.classList.toggle("tool-draw", tool === "draw");
    els.viewport.classList.toggle("tool-eraser", tool === "eraser");
    const cursor = $("#eraserCursor");
    if (cursor && tool !== "eraser") cursor.classList.remove("visible");
    connectSource = null;
    if (tool === "connector") toast("Choose one object, then another to connect them.");
  }

  function positionCanvas() {
    els.world.style.transform = "translate(" + panX + "px," + panY + "px) scale(" + scale + ")";
    els.viewport.style.backgroundPosition = panX + "px " + panY + "px";
    els.viewport.style.backgroundSize = (22 * scale) + "px " + (22 * scale) + "px";
    els.zoomValue.textContent = Math.round(scale * 100) + "%";
  }

  function screenToWorld(clientX, clientY) {
    const rect = els.viewport.getBoundingClientRect();
    return { x: (clientX - rect.left - panX) / scale, y: (clientY - rect.top - panY) / scale };
  }

  function centerOnItem(item) {
    if (!item) return;
    const width = item.width || (item.type === "note" ? 208 : item.type === "file" ? 244 : 285);
    const height = item.type === "note" ? 157 : item.type === "file" ? 130 : 90;
    panX = els.viewport.clientWidth / 2 - (item.x + width / 2) * scale;
    panY = els.viewport.clientHeight / 2 - (item.y + height / 2) * scale;
    positionCanvas();
  }

  function worldCenter() {
    const rect = els.viewport.getBoundingClientRect();
    return screenToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2);
  }

  function clearObjectUrls() {
    objectUrls.forEach(url => URL.revokeObjectURL(url));
    objectUrls.clear();
  }

  function makeActionButton(symbol, label, action) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = symbol;
    button.title = label;
    button.setAttribute("aria-label", label);
    button.dataset.itemAction = action;
    return button;
  }

  function addItemActions(wrapper, item) {
    const actions = document.createElement("div");
    actions.className = "item-actions";
    actions.append(
      makeActionButton("◌", "Change color", "palette"),
      makeActionButton("⧉", "Duplicate", "duplicate"),
      makeActionButton("↓", "Download", "download"),
      makeActionButton("×", "Delete", "delete")
    );
    if (item.type !== "note") actions.querySelector('[data-item-action="palette"]').remove();
    if (item.type !== "file" && item.type !== "note") actions.querySelector('[data-item-action="download"]').remove();
    wrapper.appendChild(actions);
  }

  function createFileUrl(item) {
    if (!item.fileBlob) return "";
    if (!objectUrls.has(item.id)) objectUrls.set(item.id, URL.createObjectURL(item.fileBlob));
    return objectUrls.get(item.id);
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
    const units = ["B", "KB", "MB", "GB"];
    const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 3);
    return (bytes / Math.pow(1024, exponent)).toFixed(exponent ? 1 : 0) + " " + units[exponent];
  }

  function renderOneItem(item) {
    if (item.type === "drawing") {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      const d = item.points.map((point, index) => (index ? "L" : "M") + (point.x + 10000) + " " + (point.y + 10000)).join(" ");
      path.setAttribute("d", d);
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", item.color || "#7767dd");
      path.setAttribute("stroke-width", item.strokeWidth || 3);
      path.setAttribute("stroke-opacity", item.strokeOpacity == null ? 1 : item.strokeOpacity);
      path.setAttribute("stroke-linecap", item.linecap || "round");
      path.setAttribute("stroke-linejoin", "round");
      if (item.dash) path.setAttribute("stroke-dasharray", item.dash);
      if (item.blend) path.style.mixBlendMode = item.blend;
      path.dataset.id = item.id;
      els.drawings.appendChild(path);
      return;
    }

    const wrapper = document.createElement("div");
    wrapper.className = "canvas-item";
    wrapper.dataset.id = item.id;
    wrapper.style.left = (item.x || 0) + "px";
    wrapper.style.top = (item.y || 0) + "px";
    if (item.type === "note") {
      wrapper.classList.add("note-card", item.color || "yellow");
      const meta = document.createElement("div");
      meta.className = "note-meta";
      meta.innerHTML = '<span class="note-pin"></span><span>QUICK NOTE</span>';
      const body = document.createElement("div");
      body.className = "note-body";
      body.contentEditable = "true";
      body.spellcheck = true;
      body.dataset.editable = "content";
      body.textContent = item.content || "";
      const footer = document.createElement("div");
      footer.className = "note-footer";
      footer.innerHTML = "<span>my freeform</span><span>✦</span>";
      wrapper.append(meta, body, footer);
    } else if (item.type === "text") {
      wrapper.classList.add("text-card");
      wrapper.style.width = (item.width || 285) + "px";
      const text = document.createElement("div");
      text.className = "text-content";
      text.contentEditable = "true";
      text.spellcheck = true;
      text.dataset.editable = "content";
      text.textContent = item.content || "";
      wrapper.appendChild(text);
    } else if (item.type === "shape") {
      wrapper.classList.add("shape-card", item.shape || "rounded");
      const visual = document.createElement("div");
      visual.className = "shape-visual";
      wrapper.appendChild(visual);
    } else if (item.type === "file") {
      wrapper.classList.add("file-card");
      const top = document.createElement("div");
      top.className = "file-topline";
      const icon = document.createElement("div");
      const kind = item.mediaKind || "file";
      icon.className = "file-type-icon " + (kind === "image" ? "image" : kind === "video" ? "video" : kind === "audio" ? "audio" : kind === "pdf" ? "pdf" : "");
      icon.textContent = kind === "image" ? "▧" : kind === "video" ? "▷" : kind === "audio" ? "♫" : kind === "pdf" ? "PDF" : "↧";
      const name = document.createElement("div");
      name.className = "file-name";
      const strong = document.createElement("strong");
      strong.textContent = item.name || "Untitled file";
      strong.title = item.name || "";
      const small = document.createElement("small");
      small.textContent = formatBytes(item.size || (item.fileBlob && item.fileBlob.size) || 0);
      name.append(strong, small);
      const download = makeActionButton("↓", "Download file", "download");
      download.classList.add("file-download");
      top.append(icon, name, download);
      wrapper.appendChild(top);
      const url = createFileUrl(item);
      if (url && kind === "image") {
        const preview = document.createElement("img");
        preview.className = "file-preview";
        preview.alt = item.name || "Uploaded image";
        preview.src = url;
        wrapper.appendChild(preview);
      } else if (url && kind === "video") {
        const preview = document.createElement("video");
        preview.className = "file-preview video-preview";
        preview.src = url;
        preview.controls = true;
        preview.preload = "metadata";
        wrapper.appendChild(preview);
      } else if (url && kind === "audio") {
        const preview = document.createElement("audio");
        preview.controls = true;
        preview.src = url;
        preview.style.cssText = "width:100%;margin-top:12px;height:34px";
        wrapper.appendChild(preview);
      } else if (url && kind === "pdf") {
        const preview = document.createElement("iframe");
        preview.className = "file-preview pdf-preview";
        preview.src = url;
        preview.title = item.name || "PDF preview";
        wrapper.appendChild(preview);
      }
      const caption = document.createElement("div");
      caption.className = "file-caption";
      caption.innerHTML = "<span>ADDED TO CANVAS</span><span>↗</span>";
      wrapper.appendChild(caption);
    }

    const grab = document.createElement("div");
    grab.className = "item-grab";
    grab.innerHTML = "<span>••••</span>";
    wrapper.appendChild(grab);
    addItemActions(wrapper, item);
    if (selectedId === item.id) wrapper.classList.add("selected");
    els.items.appendChild(wrapper);
  }

  function renderConnections() {
    $$("path.connector-path", els.connections).forEach(path => path.remove());
    if (!board) return;
    (board.connections || []).forEach(connection => {
      const from = board.items.find(item => item.id === connection.from);
      const to = board.items.find(item => item.id === connection.to);
      if (!from || !to) return;
      const widthA = from.width || (from.type === "note" ? 208 : from.type === "file" ? 244 : 138);
      const widthB = to.width || (to.type === "note" ? 208 : to.type === "file" ? 244 : 138);
      const x1 = from.x + widthA / 2 + 10000;
      const y1 = from.y + 55 + 10000;
      const x2 = to.x + widthB / 2 + 10000;
      const y2 = to.y + 55 + 10000;
      const curve = Math.max(50, Math.abs(x2 - x1) * .34);
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("class", "connector-path");
      path.setAttribute("d", "M " + x1 + " " + y1 + " C " + (x1 + curve) + " " + y1 + ", " + (x2 - curve) + " " + y2 + ", " + x2 + " " + y2);
      els.connections.appendChild(path);
    });
  }

  function renderBoard() {
    if (!board) return;
    clearObjectUrls();
    els.boardTitle.value = board.name || "Untitled board";
    els.breadcrumbTitle.textContent = board.name || "Untitled board";
    els.boardEmoji.textContent = board.emoji || "✳";
    els.items.replaceChildren();
    els.drawings.replaceChildren();
    (board.items || []).forEach(renderOneItem);
    renderConnections();
    els.canvasHint.classList.toggle("hidden", board.items.length > 0);
    els.itemCount.textContent = board.items.length + (board.items.length === 1 ? " object" : " objects");
    renderBoardList();
    updateHistoryButtons();
    positionCanvas();
  }

  function selectItem(id) {
    selectedId = id;
    $$(".canvas-item", els.items).forEach(node => node.classList.toggle("selected", node.dataset.id === id));
  }

  function addItem(item) {
    if (!board) return;
    pushHistory();
    board.items.push(item);
    selectedId = item.id;
    renderBoard();
    queueSave();
    const node = $('.canvas-item[data-id="' + item.id + '"]', els.items);
    if (node) node.classList.add("selected");
  }

  function addNote() {
    const center = worldCenter();
    const count = board.items.filter(item => item.type === "note").length;
    const offset = (count % 4) * 24;
    addItem({ id: uid(), type: "note", color: NOTE_COLORS[count % NOTE_COLORS.length], x: center.x - 104 + offset, y: center.y - 78 + offset, content: "" });
    setActiveTool("select");
    setTimeout(() => {
      const body = $('.canvas-item.selected .note-body', els.items);
      if (body) body.focus();
    }, 60);
  }

  function addText() {
    const center = worldCenter();
    addItem({ id: uid(), type: "text", x: center.x - 142, y: center.y - 30, content: "", width: 285 });
    setActiveTool("select");
    setTimeout(() => {
      const text = $('.canvas-item.selected .text-content', els.items);
      if (text) text.focus();
    }, 60);
  }

  function addShape() {
    const center = worldCenter();
    const shapes = ["rounded", "circle", "diamond", "star"];
    const count = board.items.filter(item => item.type === "shape").length;
    const shape = shapes[count % shapes.length];
    addItem({ id: uid(), type: "shape", shape, x: center.x - 69 + count * 18, y: center.y - 55 + count * 16 });
    setActiveTool("select");
  }

  function addFiles(files, atPoint) {
    if (!files || !files.length || !board) return;
    const center = atPoint || worldCenter();
    const accepted = Array.from(files);
    pushHistory();
    accepted.forEach((file, index) => {
      let mediaKind = "file";
      if (file.type.startsWith("image/")) mediaKind = "image";
      else if (file.type.startsWith("video/")) mediaKind = "video";
      else if (file.type.startsWith("audio/")) mediaKind = "audio";
      else if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) mediaKind = "pdf";
      const offset = index * 26;
      board.items.push({
        id: uid(), type: "file", mediaKind, name: file.name, mimeType: file.type || "application/octet-stream",
        size: file.size, fileBlob: file, x: center.x - 122 + offset, y: center.y - 52 + offset
      });
    });
    selectedId = board.items[board.items.length - 1].id;
    renderBoard();
    queueSave();
    toast(accepted.length + (accepted.length === 1 ? " file added to your canvas" : " files added to your canvas"));
  }

  function duplicateItem(id) {
    const original = board.items.find(item => item.id === id);
    if (!original) return;
    pushHistory();
    const copy = clone(original);
    copy.id = uid();
    copy.x += 28; copy.y += 28;
    board.items.push(copy);
    selectedId = copy.id;
    renderBoard();
    queueSave();
  }

  function deleteItem(id) {
    pushHistory();
    board.items = board.items.filter(item => item.id !== id);
    board.connections = (board.connections || []).filter(link => link.from !== id && link.to !== id);
    if (selectedId === id) selectedId = null;
    renderBoard();
    queueSave();
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename || "download";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function downloadItem(id) {
    const item = board.items.find(entry => entry.id === id);
    if (!item) return;
    if (item.type === "file" && item.fileBlob) {
      downloadBlob(item.fileBlob, item.name || "my-free-form-file");
    } else if (item.type === "note") {
      downloadBlob(new Blob([item.content || ""], { type: "text/plain;charset=utf-8" }), "my-free-form-note.txt");
    }
  }

  function itemAction(action, id) {
    if (action === "delete") deleteItem(id);
    if (action === "duplicate") duplicateItem(id);
    if (action === "download") downloadItem(id);
    if (action === "palette") {
      const item = board.items.find(entry => entry.id === id);
      if (!item) return;
      pushHistory();
      const index = NOTE_COLORS.indexOf(item.color);
      item.color = NOTE_COLORS[(index + 1) % NOTE_COLORS.length];
      renderBoard();
      queueSave();
    }
  }

  function renderBoardAfterPosition() {
    const node = draggingItem && $('.canvas-item[data-id="' + draggingItem.id + '"]', els.items);
    if (node) {
      const item = board.items.find(entry => entry.id === draggingItem.id);
      if (item) { node.style.left = item.x + "px"; node.style.top = item.y + "px"; }
    }
    renderConnections();
  }

  function connectObjects(id) {
    if (!connectSource) {
      connectSource = id;
      selectItem(id);
      toast("Now choose the object to connect to.");
      return;
    }
    if (connectSource === id) {
      connectSource = null;
      selectItem(id);
      setActiveTool("select");
      return;
    }
    pushHistory();
    board.connections = board.connections || [];
    board.connections.push({ id: uid(), from: connectSource, to: id });
    connectSource = null;
    setActiveTool("select");
    renderConnections();
    queueSave();
    toast("Connection added");
  }

  function applyDrawingStyle(path, style) {
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", style.color);
    path.setAttribute("stroke-width", style.width);
    path.setAttribute("stroke-opacity", style.opacity);
    path.setAttribute("stroke-linecap", style.linecap || "round");
    path.setAttribute("stroke-linejoin", "round");
    if (style.dash) path.setAttribute("stroke-dasharray", style.dash);
    if (style.blend) path.style.mixBlendMode = style.blend;
  }

  function updateDrawingPreview() {
    if (!drawingGesture || drawingGesture.points.length < 2) return;
    const d = drawingGesture.points.map((point, index) => (index ? "L" : "M") + (point.x + 10000) + " " + (point.y + 10000)).join(" ");
    drawingGesture.path.setAttribute("d", d);
  }

  function finishDrawing() {
    if (!drawingGesture) return;
    const gesture = drawingGesture;
    drawingGesture = null;
    if (gesture.points.length > 1) {
      pushHistory();
      const style = gesture.style;
      board.items.push({
        id: uid(), type: "drawing", x: 0, y: 0, points: gesture.points,
        tool: gesture.tool, color: style.color, strokeWidth: style.width,
        strokeOpacity: style.opacity, linecap: style.linecap, dash: style.dash || null,
        blend: style.blend || null
      });
      queueSave();
    }
    renderBoard();
  }

  function renderDrawingsOnly() {
    els.drawings.replaceChildren();
    board.items.filter(item => item.type === "drawing").forEach(renderOneItem);
  }

  function distanceToSegment(point, start, end) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    if (!lengthSquared) return Math.hypot(point.x - start.x, point.y - start.y);
    const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
    const closestX = start.x + t * dx;
    const closestY = start.y + t * dy;
    return Math.hypot(point.x - closestX, point.y - closestY);
  }

  function updateEraserCursor(event) {
    const cursor = $("#eraserCursor");
    if (!cursor || activeTool !== "eraser") return;
    const rect = els.viewport.getBoundingClientRect();
    cursor.style.left = (event.clientX - rect.left) + "px";
    cursor.style.top = (event.clientY - rect.top) + "px";
    cursor.classList.add("visible");
  }

  function eraseAt(clientX, clientY) {
    const center = screenToWorld(clientX, clientY);
    const baseRadius = 14 / scale;
    let changed = false;
    const nextItems = [];

    board.items.forEach(item => {
      if (item.type !== "drawing" || !Array.isArray(item.points) || item.points.length < 2) {
        nextItems.push(item);
        return;
      }

      let localChanged = false;
      const fragments = [];
      let fragment = [];
      for (let index = 1; index < item.points.length; index++) {
        const start = item.points[index - 1];
        const end = item.points[index];
        const radius = baseRadius + (item.strokeWidth || 3) / 2;
        if (distanceToSegment(center, start, end) <= radius) {
          localChanged = true;
          if (fragment.length > 1) fragments.push(fragment);
          fragment = [];
        } else {
          if (!fragment.length) fragment.push(start);
          fragment.push(end);
        }
      }

      if (!localChanged) {
        nextItems.push(item);
        return;
      }

      changed = true;
      if (fragment.length > 1) fragments.push(fragment);
      fragments.forEach(points => nextItems.push({ ...item, id: uid(), points }));
    });

    if (!changed) return false;
    if (!eraserGesture.changed) pushHistory();
    eraserGesture.changed = true;
    board.items = nextItems;
    renderDrawingsOnly();
    els.itemCount.textContent = board.items.length + (board.items.length === 1 ? " object" : " objects");
    return true;
  }

  function updateDrawToolLabel() {
    const label = $("#drawToolName");
    if (label) label.textContent = activeDrawChoice === "eraser" ? "Eraser" : DRAW_STYLES[drawStyle].label;
    document.querySelectorAll("[data-draw-tool]").forEach(button => button.classList.toggle("active", button.dataset.drawTool === activeDrawChoice));
    document.querySelectorAll("[data-draw-choice]").forEach(button => button.classList.toggle("active", button.dataset.drawChoice === activeDrawChoice));
  }

  function closeDrawingMenu() {
    const menu = $("#drawingToolsMenu");
    const toggle = $("#drawToolsToggle");
    if (menu) menu.hidden = true;
    if (toggle) toggle.setAttribute("aria-expanded", "false");
  }

  function setDrawStyle(style) {
    if (style !== "eraser" && !DRAW_STYLES[style]) return;
    activeDrawChoice = style;
    if (style !== "eraser") drawStyle = style;
    updateDrawToolLabel();
    setActiveTool(style === "eraser" ? "eraser" : "draw");
    closeDrawingMenu();
    toast(style === "eraser" ? "Eraser ready — swipe over drawn strokes." : DRAW_STYLES[style].label + " ready.");
  }

  function showDrawingToolsModal() {
    const options = [["pen", "Pen", "Everyday ink"], ["marker", "Marker", "Soft highlight"], ["pencil", "Pencil", "Graphite sketch"], ["fineliner", "Gel Pen", "Smooth ink"], ["eraser", "Eraser", "Erase drawn strokes"]];
    const markup = '<p>Choose a tool to draw on your canvas.</p><div class="draw-picker-grid">' +
      options.map(option => '<button class="draw-picker-option" data-draw-choice="' + option[0] + '"><span class="draw-tool-sample ' + option[0] + '">' + (option[0] === "eraser" ? "⌫" : "") + '</span><span><strong>' + option[1] + '</strong><small>' + option[2] + '</small></span></button>').join("") +
      '</div>';
    showModal("Drawing tools", markup, '<button id="closeDrawPicker" class="primary">Done</button>', "✎");
    $("#closeDrawPicker").addEventListener("click", closeModal);
    document.querySelectorAll("[data-draw-choice]").forEach(button => button.addEventListener("click", () => { setDrawStyle(button.dataset.drawChoice); closeModal(); }));
  }

  function onPointerDown(event) {
    if (event.pointerType === "mouse" && event.button !== 0 && event.button !== 1) return;
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY, type: event.pointerType });

    if (activePointers.size >= 2 && Array.from(activePointers.values()).every(point => point.type !== "mouse")) {
      const points = Array.from(activePointers.values());
      const midpoint = { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 };
      pinchGesture = { distance: Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y), scale, anchor: screenToWorld(midpoint.x, midpoint.y) };
      draggingItem = null; panGesture = null;
      if (drawingGesture) finishDrawing();
      if (eraserGesture) {
        const gesture = eraserGesture;
        eraserGesture = null;
        if (gesture.changed) queueSave();
      }
      for (const pointerId of activePointers.keys()) { try { els.viewport.setPointerCapture(pointerId); } catch (error) { /* Optional pointer capture. */ } }
      return;
    }

    if (activeTool === "eraser") {
      eraserGesture = { changed: false };
      updateEraserCursor(event);
      eraseAt(event.clientX, event.clientY);
      try { els.viewport.setPointerCapture(event.pointerId); } catch (error) { /* Optional pointer capture. */ }
      event.preventDefault();
      return;
    }

    if (activeTool === "draw") {
      const point = screenToWorld(event.clientX, event.clientY);
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      const style = { ...DRAW_STYLES[drawStyle] };
      applyDrawingStyle(path, style);
      els.drawings.appendChild(path);
      drawingGesture = { points: [point], path, style, tool: drawStyle };
      try { els.viewport.setPointerCapture(event.pointerId); } catch (error) { /* Optional pointer capture. */ }
      event.preventDefault();
      return;
    }

    const itemNode = event.target.closest(".canvas-item");
    if (itemNode) {
      const id = itemNode.dataset.id;
      if (activeTool === "connector") { connectObjects(id); event.preventDefault(); return; }
      selectItem(id);
      if (activeTool === "hand" || isSpaceDown) {
        panGesture = { x: event.clientX, y: event.clientY, panX, panY };
        els.viewport.classList.add("panning");
        try { els.viewport.setPointerCapture(event.pointerId); } catch (error) { /* Optional pointer capture. */ }
        event.preventDefault();
        return;
      }
      if (event.target.closest("button, video, audio, iframe, a, [contenteditable='true']")) return;
      const item = board.items.find(entry => entry.id === id);
      if (!item || item.type === "drawing") return;
      pushHistory();
      draggingItem = { id, startX: event.clientX, startY: event.clientY, originX: item.x, originY: item.y };
      try { els.viewport.setPointerCapture(event.pointerId); } catch (error) { /* Optional pointer capture. */ }
      event.preventDefault();
      return;
    }

    selectedId = null;
    $$(".canvas-item.selected", els.items).forEach(node => node.classList.remove("selected"));
    if (activeTool === "hand" || isSpaceDown || event.button === 1 || event.target === els.viewport || event.target === els.world || event.target === els.items) {
      panGesture = { x: event.clientX, y: event.clientY, panX, panY };
      els.viewport.classList.add("panning");
      try { els.viewport.setPointerCapture(event.pointerId); } catch (error) { /* Optional pointer capture. */ }
      event.preventDefault();
    }
  }

  function onPointerMove(event) {
    if (activePointers.has(event.pointerId)) activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY, type: event.pointerType });
    if (activeTool === "eraser") updateEraserCursor(event);
    if (pinchGesture && activePointers.size >= 2) {
      const points = Array.from(activePointers.values()).slice(0, 2);
      const midpoint = { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 };
      const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
      const nextScale = Math.max(.25, Math.min(2.5, pinchGesture.scale * (distance / Math.max(1, pinchGesture.distance))));
      const rect = els.viewport.getBoundingClientRect();
      scale = nextScale;
      panX = midpoint.x - rect.left - pinchGesture.anchor.x * scale;
      panY = midpoint.y - rect.top - pinchGesture.anchor.y * scale;
      positionCanvas();
      return;
    }
    if (eraserGesture) {
      eraseAt(event.clientX, event.clientY);
      event.preventDefault();
      return;
    }
    if (draggingItem) {
      const item = board.items.find(entry => entry.id === draggingItem.id);
      if (!item) return;
      item.x = draggingItem.originX + (event.clientX - draggingItem.startX) / scale;
      item.y = draggingItem.originY + (event.clientY - draggingItem.startY) / scale;
      renderBoardAfterPosition();
      event.preventDefault();
    } else if (panGesture) {
      panX = panGesture.panX + event.clientX - panGesture.x;
      panY = panGesture.panY + event.clientY - panGesture.y;
      positionCanvas();
      event.preventDefault();
    } else if (drawingGesture) {
      const point = screenToWorld(event.clientX, event.clientY);
      const previous = drawingGesture.points[drawingGesture.points.length - 1];
      if (Math.hypot(point.x - previous.x, point.y - previous.y) > 2.2) {
        drawingGesture.points.push(point);
        updateDrawingPreview();
      }
      event.preventDefault();
    }
  }

  function onPointerUp(event) {
    activePointers.delete(event.pointerId);
    if (eraserGesture) {
      const gesture = eraserGesture;
      eraserGesture = null;
      if (gesture.changed) queueSave();
      return;
    }
    if (pinchGesture) {
      if (activePointers.size < 2) pinchGesture = null;
      return;
    }
    if (draggingItem) {
      draggingItem = null;
      queueSave();
    }
    if (panGesture) {
      panGesture = null;
      els.viewport.classList.remove("panning");
    }
    if (drawingGesture) finishDrawing();
  }

  function zoomAt(clientX, clientY, multiplier) {
    const point = screenToWorld(clientX, clientY);
    const nextScale = Math.max(.25, Math.min(2.5, scale * multiplier));
    const rect = els.viewport.getBoundingClientRect();
    scale = nextScale;
    panX = clientX - rect.left - point.x * scale;
    panY = clientY - rect.top - point.y * scale;
    positionCanvas();
  }

  function fitAll() {
    if (!board || !board.items.length) { scale = 1; panX = els.viewport.clientWidth / 2; panY = els.viewport.clientHeight / 2; positionCanvas(); return; }
    const visible = board.items.filter(item => item.type !== "drawing");
    if (!visible.length) return;
    const left = Math.min(...visible.map(item => item.x));
    const top = Math.min(...visible.map(item => item.y));
    const right = Math.max(...visible.map(item => item.x + (item.width || (item.type === "note" ? 208 : item.type === "file" ? 244 : 285))));
    const bottom = Math.max(...visible.map(item => item.y + (item.type === "note" ? 157 : item.type === "file" ? 170 : 110)));
    const padding = 95;
    const width = Math.max(1, right - left + padding * 2);
    const height = Math.max(1, bottom - top + padding * 2);
    scale = Math.max(.3, Math.min(1.35, Math.min(els.viewport.clientWidth / width, els.viewport.clientHeight / height)));
    panX = (els.viewport.clientWidth - (left + right) * scale) / 2;
    panY = (els.viewport.clientHeight - (top + bottom) * scale) / 2;
    positionCanvas();
  }

  async function readAsDataURL(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error("Could not read file."));
      reader.readAsDataURL(blob);
    });
  }

  async function exportBoard() {
    if (!board) return;
    toast("Preparing your complete board file…");
    try {
      const data = clone(board);
      for (const item of data.items) {
        if (item.fileBlob) {
          item.fileData = await readAsDataURL(item.fileBlob);
          delete item.fileBlob;
        }
      }
      const payload = { format: "my-free-form", version: 1, exportedAt: new Date().toISOString(), board: data };
      const safeName = (board.name || "my-free-form").trim().replace(/[^a-z0-9-_]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "my-free-form";
      downloadBlob(new Blob([JSON.stringify(payload)], { type: "application/vnd.myfreeform+json" }), safeName + ".mff");
      toast("Board exported — files and media are included.");
    } catch (error) {
      console.error(error);
      toast("Export failed. The board may contain files that exceed browser memory limits.");
    }
  }

  function readFileAsText(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || "").replace(/^\\uFEFF/, ""));
      reader.onerror = () => reject(reader.error || new Error("Could not read the selected file."));
      reader.readAsText(file, "UTF-8");
    });
  }

  function dataUrlToBlob(dataUrl) {
    const comma = dataUrl.indexOf(",");
    if (!/^data:/i.test(dataUrl) || comma < 0) throw new Error("An attachment in this board is invalid.");
    const header = dataUrl.slice(0, comma);
    const body = dataUrl.slice(comma + 1);
    const mimeMatch = header.match(/^data:([^;,]+)/i);
    const mime = mimeMatch ? mimeMatch[1] : "application/octet-stream";
    if (/;base64/i.test(header)) {
      const binary = atob(body.replace(/\\s/g, ""));
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
      return new Blob([bytes], { type: mime });
    }
    return new Blob([decodeURIComponent(body)], { type: mime });
  }

  async function importBoardFile(file) {
    try {
      if (!file) return;
      const rawText = await readFileAsText(file);
      const parsed = JSON.parse(rawText);
      if (!parsed || parsed.format !== "my-free-form" || !parsed.board || !Array.isArray(parsed.board.items)) {
        throw new Error("The selected file is not a supported My Free Form export.");
      }
      const imported = clone(parsed.board);
      imported.id = uid();
      imported.name = (imported.name || "Imported board") + " (imported)";
      imported.updatedAt = Date.now();
      imported.createdAt = Date.now();
      imported.connections = Array.isArray(imported.connections) ? imported.connections : [];
      imported.items = imported.items.map(item => {
        if (!item || typeof item !== "object") throw new Error("The board contains an invalid item.");
        if (item.fileData) {
          item.fileBlob = dataUrlToBlob(item.fileData);
          item.size = item.fileBlob.size;
          delete item.fileData;
        }
        return item;
      });
      await dbOperation("readwrite", store => store.put(imported));
      boards.unshift(imported);
      switchBoard(imported.id);
      toast("Board imported with its attachments.");
    } catch (error) {
      console.error("My Free Form import failed:", error);
      toast(error instanceof SyntaxError
        ? "This .mff file couldn't be read. Make sure it is the original, unmodified export."
        : (error.message || "Couldn't import this .mff board."));
    }
  }

  function createBoard(name) {
    const created = { id: uid(), name: name || "Untitled board", emoji: "✳", createdAt: Date.now(), updatedAt: Date.now(), items: [], connections: [] };
    dbOperation("readwrite", store => store.put(created)).then(() => {
      boards.unshift(created);
      switchBoard(created.id);
      closeModal();
      toast("Your new board is ready.");
    }).catch(error => { console.error(error); toast("Couldn't create a board in local storage."); });
  }

  function openNewBoardDialog() {
    showModal("A fresh canvas", '<p>Give this board a name. You can add anything to it later.</p><input id="newBoardNameInput" class="modal-input" maxlength="60" value="Untitled board" aria-label="New board name">', '<button id="cancelNewBoard">Not now</button><button class="primary" id="confirmNewBoard">Create board</button>', "＋");
    $("#cancelNewBoard").addEventListener("click", closeModal);
    $("#confirmNewBoard").addEventListener("click", () => createBoard($("#newBoardNameInput").value.trim() || "Untitled board"));
    $("#newBoardNameInput").focus();
    $("#newBoardNameInput").select();
    $("#newBoardNameInput").addEventListener("keydown", event => { if (event.key === "Enter") $("#confirmNewBoard").click(); });
  }

  function switchBoard(id) {
    const next = boards.find(entry => entry.id === id);
    if (!next) return;
    clearTimeout(saveTimer);
    clearObjectUrls();
    board = next;
    selectedId = null;
    history = []; future = [];
    panX = els.viewport.clientWidth / 2 - 180;
    panY = els.viewport.clientHeight / 2 - 120;
    scale = 1;
    renderBoard();
    els.sidebar.classList.remove("open");
  }

  function showStorageInfo() {
    showModal("Your space, your files", '<p>My Free Form currently saves boards and uploaded files inside this browser using IndexedDB. Nothing is uploaded to a cloud account.</p><div class="modal-note">To move a board to another device or keep a backup, choose <b>Export</b>. The .mff file includes notes, positions, drawings, connections and uploaded attachments. Open it on another device with Import.</div><p>Browser storage can be cleared by device cleanup or browser settings, so keep an export of anything important.</p>', '<button class="primary" id="storageOkay">Got it</button>', "◈");
    $("#storageOkay").addEventListener("click", closeModal);
  }

  function showShareInfo() {
    showModal("Share your canvas", '<p>Live multi-person editing and cloud share links need a hosted sync service. This version keeps your work private in this browser.</p><div class="modal-note">You can still share the complete board: export it as a <b>.mff</b> file and send that file to someone. They can import it into their own My Free Form workspace.</div>', '<button id="shareClose">Close</button><button class="primary" id="shareExport">Export board</button>', "↗");
    $("#shareClose").addEventListener("click", closeModal);
    $("#shareExport").addEventListener("click", () => { closeModal(); exportBoard(); });
  }

  function showBoardMenu() {
    showModal("Board options", '<p>Keep your workspace tidy, or bring an existing board into this one.</p><div class="modal-note">The board file format keeps the canvas layout and uploaded files together.</div>', '<button id="boardImport">Import .mff</button><button id="boardDuplicate">Duplicate board</button><button class="primary" id="boardDone">Done</button>', "•••");
    $("#boardDone").addEventListener("click", closeModal);
    $("#boardImport").addEventListener("click", () => { closeModal(); chooseImportFile(); });
    $("#boardDuplicate").addEventListener("click", () => {
      const copy = clone(board);
      copy.id = uid(); copy.name = (copy.name || "Board") + " copy"; copy.createdAt = Date.now(); copy.updatedAt = Date.now();
      dbOperation("readwrite", store => store.put(copy)).then(() => {
        boards.unshift(copy); switchBoard(copy.id); closeModal(); toast("Board duplicated.");
      }).catch(error => { console.error(error); toast("Couldn't duplicate this board."); });
    });
  }

  function chooseImportFile() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".mff,.json,application/json,application/vnd.myfreeform+json";
    input.addEventListener("change", () => { if (input.files && input.files[0]) importBoardFile(input.files[0]); });
    input.click();
  }

  function autoArrange() {
    const contentItems = board.items.filter(item => item.type !== "drawing");
    if (contentItems.length < 2) { toast("Add a few more objects to tidy up."); return; }
    pushHistory();
    const center = worldCenter();
    const columns = Math.max(1, Math.min(3, Math.ceil(Math.sqrt(contentItems.length))));
    const gapX = 285, gapY = 220;
    contentItems.forEach((item, index) => {
      const column = index % columns;
      const row = Math.floor(index / columns);
      item.x = center.x - (columns * gapX) / 2 + column * gapX;
      item.y = center.y - Math.ceil(contentItems.length / columns) * gapY / 2 + row * gapY;
    });
    renderBoard();
    queueSave();
    toast("Your ideas have a little more breathing room.");
  }

  function toggleFocus() {
    els.shell.classList.toggle("focus-mode");
    const focused = els.shell.classList.contains("focus-mode");
    $("#focusButton").classList.toggle("selected", focused);
    setTimeout(() => { positionCanvas(); }, 100);
  }

  function runSearch(query) {
    const value = query.trim().toLowerCase();
    els.searchResults.replaceChildren();
    if (!value) {
      const empty = document.createElement("div");
      empty.className = "search-empty";
      empty.textContent = "Type to search notes and file names.";
      els.searchResults.appendChild(empty);
      return;
    }
    const matches = board.items.filter(item => ((item.content || "") + " " + (item.name || "")).toLowerCase().includes(value)).slice(0, 12);
    if (!matches.length) {
      const empty = document.createElement("div");
      empty.className = "search-empty";
      empty.textContent = "No matches on this board.";
      els.searchResults.appendChild(empty);
      return;
    }
    matches.forEach(item => {
      const button = document.createElement("button");
      button.className = "search-result";
      const icon = document.createElement("span");
      icon.className = "search-result-icon";
      icon.textContent = item.type === "file" ? "↧" : item.type === "note" ? "▰" : item.type === "text" ? "T" : "◇";
      const copy = document.createElement("span");
      const title = document.createElement("strong");
      title.textContent = item.name || (item.content || "Untitled").split("\n")[0].slice(0, 55);
      const detail = document.createElement("small");
      detail.textContent = item.type === "file" ? item.name : item.type === "note" ? "Sticky note" : item.type === "text" ? "Text block" : "Canvas object";
      copy.append(title, detail);
      button.append(icon, copy);
      button.addEventListener("click", () => {
        closeSearch();
        selectedId = item.id;
        renderBoard();
        centerOnItem(item);
      });
      els.searchResults.appendChild(button);
    });
  }

  function openSearch() {
    els.searchOverlay.hidden = false;
    els.searchInput.value = "";
    runSearch("");
    setTimeout(() => els.searchInput.focus(), 30);
  }
  function closeSearch() { els.searchOverlay.hidden = true; }

  function openQuickColor() {
    paletteIndex = (paletteIndex + 1) % 4;
    const colors = ["#fbfbfe", "#fffafd", "#f6fbff", "#fbfff9"];
    els.viewport.style.backgroundColor = colors[paletteIndex];
    toast("Canvas mood changed.");
  }

  function bindEvents() {
    $("#newBoardButton").addEventListener("click", openNewBoardDialog);
    $("#newBoardSide").addEventListener("click", openNewBoardDialog);
    $("#addNoteButton").addEventListener("click", addNote);
    $("#quickAddNote").addEventListener("click", addNote);
    $("#hintAddNote").addEventListener("click", addNote);
    $("#addTextButton").addEventListener("click", addText);
    $("#quickAddText").addEventListener("click", addText);
    $("#addShapeButton").addEventListener("click", addShape);
    $("#quickAddUpload").addEventListener("click", () => els.fileInput.click());
    $("#uploadButton").addEventListener("click", () => els.fileInput.click());
    els.fileInput.addEventListener("change", event => { addFiles(event.target.files); event.target.value = ""; });
    $("#connectorButton").addEventListener("click", () => setActiveTool(activeTool === "connector" ? "select" : "connector"));
    $("#drawButton").addEventListener("click", () => {
      if (activeTool === "draw") setActiveTool("select");
      else if (activeTool === "eraser" || activeDrawChoice === "eraser") setDrawStyle(drawStyle);
      else setActiveTool("draw");
    });
    $("#drawToolsToggle").addEventListener("click", () => {
      const menu = $("#drawingToolsMenu");
      menu.hidden = !menu.hidden;
      $("#drawToolsToggle").setAttribute("aria-expanded", String(!menu.hidden));
      updateDrawToolLabel();
    });
    document.querySelectorAll("[data-draw-tool]").forEach(button => button.addEventListener("click", () => setDrawStyle(button.dataset.drawTool)));
    document.addEventListener("pointerdown", event => { if (!event.target.closest(".draw-tool-wrap")) closeDrawingMenu(); });
    els.viewport.addEventListener("pointerleave", () => { if (!eraserGesture) $("#eraserCursor").classList.remove("visible"); });
    $$("[data-tool]").forEach(button => button.addEventListener("click", () => setActiveTool(button.dataset.tool)));
    $("#zoomInButton").addEventListener("click", () => zoomAt(els.viewport.getBoundingClientRect().left + els.viewport.clientWidth / 2, els.viewport.getBoundingClientRect().top + els.viewport.clientHeight / 2, 1.18));
    $("#zoomOutButton").addEventListener("click", () => zoomAt(els.viewport.getBoundingClientRect().left + els.viewport.clientWidth / 2, els.viewport.getBoundingClientRect().top + els.viewport.clientHeight / 2, .84));
    $("#fitButton").addEventListener("click", fitAll);
    $("#quickColorButton").addEventListener("click", openQuickColor);
    $("#arrangeButton").addEventListener("click", autoArrange);
    $("#focusButton").addEventListener("click", toggleFocus);
    $("#boardMenuButton").addEventListener("click", showBoardMenu);
    $("#shareButton").addEventListener("click", showShareInfo);
    $("#exportButton").addEventListener("click", exportBoard);
    $("#storageInfo").addEventListener("click", showStorageInfo);
    $("#workspaceSwitcher").addEventListener("click", showStorageInfo);
    $("#settingsButton").addEventListener("click", showStorageInfo);
    $("#menuToggle").addEventListener("click", () => els.sidebar.classList.toggle("open"));
    $("#closeInspector").addEventListener("click", () => els.inspector.style.display = "none");
    $("#searchButton").addEventListener("click", openSearch);
    $("#searchInput").addEventListener("input", event => runSearch(event.target.value));
    $("#modalClose").addEventListener("click", closeModal);
    els.modal.addEventListener("click", event => { if (event.target === els.modal) closeModal(); });
    $("#undoButton").addEventListener("click", () => restoreHistory(history, future));
    $("#redoButton").addEventListener("click", () => restoreHistory(future, history));
    $("#boardTitle").addEventListener("input", event => {
      board.name = event.target.value;
      els.breadcrumbTitle.textContent = board.name || "Untitled board";
      renderBoardList();
      queueSave();
    });

    els.items.addEventListener("pointerdown", event => {
      const actionButton = event.target.closest("[data-item-action]");
      if (actionButton) {
        event.preventDefault(); event.stopPropagation();
        const wrapper = actionButton.closest(".canvas-item");
        itemAction(actionButton.dataset.itemAction, wrapper.dataset.id);
      }
    });
    els.items.addEventListener("input", event => {
      const editable = event.target.closest("[data-editable='content']");
      if (!editable) return;
      const wrapper = editable.closest(".canvas-item");
      const item = board.items.find(entry => entry.id === wrapper.dataset.id);
      if (item) { item.content = editable.innerText.replace(/\r/g, ""); queueSave(); }
    });
    els.items.addEventListener("keydown", event => {
      if (event.key === "Escape" && event.target.matches("[contenteditable='true']")) event.target.blur();
      if (event.key === "Enter" && !event.shiftKey && event.target.closest(".text-content")) { event.preventDefault(); event.target.blur(); }
    });

    els.viewport.addEventListener("pointerdown", onPointerDown);
    els.viewport.addEventListener("pointermove", onPointerMove);
    els.viewport.addEventListener("pointerup", onPointerUp);
    els.viewport.addEventListener("pointercancel", onPointerUp);
    els.viewport.addEventListener("wheel", event => {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) zoomAt(event.clientX, event.clientY, Math.exp(-event.deltaY * .002));
      else {
        panX -= event.deltaX;
        panY -= event.deltaY;
        positionCanvas();
      }
    }, { passive: false });

    ["dragenter", "dragover"].forEach(name => els.viewport.addEventListener(name, event => {
      event.preventDefault();
      $("#dropOverlay").classList.add("visible");
      els.viewport.classList.add("drag-over");
    }));
    ["dragleave", "drop"].forEach(name => els.viewport.addEventListener(name, event => {
      event.preventDefault();
      if (name === "drop") {
        const point = screenToWorld(event.clientX, event.clientY);
        if (event.dataTransfer && event.dataTransfer.files.length) addFiles(event.dataTransfer.files, point);
      }
      $("#dropOverlay").classList.remove("visible");
      els.viewport.classList.remove("drag-over");
    }));

    $$(".mobile-add-bar [data-mobile-tool]").forEach(button => button.addEventListener("click", () => {
      const action = button.dataset.mobileTool;
      if (action === "note") addNote();
      if (action === "text") addText();
      if (action === "upload") els.fileInput.click();
      if (action === "shape") addShape();
      if (action === "draw") showDrawingToolsModal();
      if (action === "more") showBoardMenu();
    }));

    document.addEventListener("keydown", event => {
      const editing = event.target.matches("input,textarea,[contenteditable='true']");
      if (event.code === "Space" && !editing) { isSpaceDown = true; event.preventDefault(); }
      if (event.key === "Escape") { closeModal(); closeSearch(); els.sidebar.classList.remove("open"); }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); openSearch(); }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") { event.preventDefault(); saveBoardNow(); }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z" && !editing) {
        event.preventDefault();
        if (event.shiftKey) restoreHistory(future, history); else restoreHistory(history, future);
      }
      if (!editing && !event.metaKey && !event.ctrlKey) {
        if (event.key.toLowerCase() === "e") setDrawStyle("eraser");
        if (event.key.toLowerCase() === "n") addNote();
        if (event.key.toLowerCase() === "t") addText();
        if (event.key.toLowerCase() === "v") setActiveTool("select");
        if (event.key.toLowerCase() === "h") setActiveTool("hand");
        if (event.key === "Delete" || event.key === "Backspace") { if (selectedId) deleteItem(selectedId); }
      }
    });
    document.addEventListener("keyup", event => { if (event.code === "Space") { isSpaceDown = false; els.viewport.classList.remove("panning"); } });
    window.addEventListener("blur", () => { isSpaceDown = false; panGesture = null; draggingItem = null; pinchGesture = null; activePointers.clear(); els.viewport.classList.remove("panning"); });
    window.addEventListener("resize", () => positionCanvas());
  }

  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(error => console.info("Offline cache is unavailable:", error)));
  }

  async function init() {
    bindEvents();
    try {
      db = await openDatabase();
      boards = await dbOperation("readonly", store => store.getAll());
      if (!boards.length) {
        const first = starterBoard();
        await dbOperation("readwrite", store => store.put(first));
        boards = [first];
      }
      const initial = boards.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
      switchBoard(initial.id);
      setActiveTool("select");
      updateDrawToolLabel();
      setSaveState("saved");
    } catch (error) {
      console.error(error);
      showModal("Local storage is unavailable", '<p>My Free Form needs browser storage to keep your boards and uploaded files between visits. Enable site data and IndexedDB in your browser settings, then reload this page.</p>', '<button class="primary" id="storageReload">Reload</button>', "◈");
      $("#storageReload").addEventListener("click", () => location.reload());
    }
  }

  init();
})();