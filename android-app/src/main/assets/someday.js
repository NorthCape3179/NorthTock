(() => {
  const byId = (id) => document.getElementById(id);
  const states = [
    { id: "open", label: "未开始", style: "pending" },
    { id: "doing", label: "进行中", style: "in_progress" },
    { id: "done", label: "已完成", style: "completed" },
    { id: "dropped", label: "不再做", style: "someday-dropped" }
  ];
  const stateOf = (item) => states.find((state) => state.id === item.status);
  const ratingOf = (item) => item?.want_rating ?? 3;
  const stars = (rating) => "★".repeat(rating) + "☆".repeat(5 - rating);

  function mount({ call, openDetail, showFeedback, confirmDelete }) {
    const dialog = byId("someday-editor");
    const form = byId("someday-form");
    const inline = byId("someday-inline");
    const save = byId("someday-save");
    const cancel = byId("someday-cancel");
    const error = byId("someday-error");
    const filterControl = window.kelianChoices.dropdown(byId("someday-filters"), (value) => {
      filter = value;
      render();
    });
    const appearanceControl = window.kelianChoices.dropdown(byId("someday-appearance"), (value) => {
      try {
        appearance = call("setSomedayAppearance", value);
        render();
      } catch (failure) {
        showFeedback(failure.message, true);
      }
    });
    const picker = byId("someday-states");
    const ratingPicker = byId("someday-rating");
    const layout = window.northTockSomedayLayout;
    const colors = window.northTockSomedayColors;
    const photos = window.northTockPhotos;
    const photoEditor = photos.editor(byId("someday-photo-fields"), updateDraft);
    const wallStyle = byId("someday-wall-style");
    const wallSurface = byId("someday-wall");
    const angleInput = byId("wall-angle");
    const angleOutput = byId("wall-angle-value");
    const colorPicker = colors.mount(updateDraft);
    const paperPicker = colors.mount(updateDraft, "wall-paper");
    const map = window.northTockSomedayMap.mount(byId("someday-map"), byId("someday-items"), {
      smaller: byId("someday-zoom-out"), larger: byId("someday-zoom-in"), overview: byId("someday-map-fit"),
      onDrop: moveBall
    });
    const wallMap = window.northTockSomedayMap.mount(byId("someday-wall-map"), byId("someday-wall-items"), {
      smaller: byId("wall-zoom-out"), larger: byId("wall-zoom-in"), overview: byId("wall-map-fit"),
      onDrop: placeNote, onRotate: (id, angle) => placeNote(id, { angle })
    });
    let filter = "active";
    let appearance;
    let selected = "open";
    let rating = 3;
    let active;
    let detail;
    let items = [];
    let placements = [];
    let initialPaperColor;
    let wallFontRequested = false;

    const fastenerOf = (item) => item.wall_fastener ?? (item.id % 2 ? "pin" : "tape");
    const paperColorOf = (item) => item.wall_color ?? colors.itemColor(item);

    function buttons(container, options, select) {
      container.replaceChildren(...options.map(({ id, label }) => {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.state = id;
        button.textContent = label;
        if (container === ratingPicker) button.setAttribute("aria-label", id + " 星");
        button.addEventListener("click", () => select(id));
        return button;
      }));
    }

    function markSelected(container, value) {
      for (const button of container.querySelectorAll("[data-state]")) {
        button.setAttribute("aria-pressed", String(button.dataset.state === value));
      }
    }

    function showRating() {
      markSelected(ratingPicker, String(rating));
      for (const button of ratingPicker.children) {
        const filled = Number(button.dataset.state) <= rating;
        button.classList.toggle("is-filled", filled);
        button.textContent = filled ? "★" : "☆";
      }
    }

    function label(className, text) {
      const element = document.createElement("span");
      element.className = className;
      element.textContent = text;
      return element;
    }

    function itemButton(item, className) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = className;
      colors.paint(button, colors.itemColor(item));
      button.setAttribute("aria-label", item.title + "，" + stateOf(item).label + "，想做 " + ratingOf(item) + " 星");
      button.addEventListener("click", () => openDetail(item.id));
      return button;
    }

    function addSummary(button, item, prefix) {
      const cover = photos.cover(item.photos);
      if (cover) {
        button.classList.add("has-photo");
        button.append(cover);
      }
      button.append(label(prefix + "-title", item.title));
      if (item.note) button.append(label(prefix + "-note", item.note));
    }

    function ratingLabel(item, className) {
      const element = label(className, stars(ratingOf(item)));
      element.setAttribute("aria-hidden", "true");
      return element;
    }

    function bubble(item) {
      const button = itemButton(item, "someday-bubble");
      addSummary(button, item, "bubble");
      button.append(ratingLabel(item, "bubble-rating"));
      return button;
    }

    function stickyNote(item) {
      const button = itemButton(item, "someday-wall-note");
      colors.paint(button, paperColorOf(item));
      button.dataset.fastener = fastenerOf(item);
      addSummary(button, item, "wall");
      const doodle = label("wall-doodle", ["✧", "♡", "☼"][item.id % 3]);
      doodle.setAttribute("aria-hidden", "true");
      button.append(doodle, itemMeta(item, "wall-note-footer", "wall-rating"));
      return button;
    }

    function itemMeta(item, className, ratingClass) {
      const footer = label(className, "");
      const state = stateOf(item);
      footer.append(label("pill " + state.style, state.label), ratingLabel(item, ratingClass));
      return footer;
    }

    function listRow(item) {
      const row = document.createElement("li");
      const button = itemButton(item, "task-row someday-list-row");
      const dot = label("someday-list-dot", "");
      dot.setAttribute("aria-hidden", "true");
      const body = label("row-text", "");
      addSummary(body, item, "someday-list");
      button.append(dot, body, itemMeta(item, "someday-list-meta", "someday-list-rating"));
      row.append(button);
      return row;
    }

    function matches(status) {
      return filter === "all" || (filter === "active" ? status === "open" || status === "doing" : status === filter);
    }

    function render() {
      const visible = placements.filter(({ item }) => matches(item.status));
      filterControl.set(filter);
      const wall = appearance === "wall";
      const list = appearance === "list";
      appearanceControl.set(appearance);
      byId("someday-board").hidden = wall || list;
      byId("someday-wall").hidden = !wall;
      byId("someday-list").hidden = !list;
      byId("someday-bubble-tools").hidden = wall || list;
      byId("someday-wall-tools").hidden = !wall;
      if (wall) renderWall();
      else if (list) byId("someday-list-items").replaceChildren(...visible.map(({ item }) => listRow(item)));
      else map.render(visible, bubble);
      const empty = byId(wall ? "someday-wall-empty" : list ? "someday-list-empty" : "someday-empty");
      empty.hidden = visible.length > 0;
      empty.textContent = items.length ? "这个状态下还没有事项。" : "还没有随手记。";
    }

    function refresh() {
      appearance ??= call("somedayAppearance");
      saveLayout(layout.arrange(call("somedayItems")));
    }

    function saveLayout(entries) {
      const positions = layout.changes(entries);
      if (positions.length) call("saveSomedayPositions", JSON.stringify(positions));
      items = entries.map(({ item, x, y }) => ({ ...item, map_x: x, map_y: y }));
      placements = entries;
      render();
    }

    function moveBall(id, target) {
      try {
        saveLayout(layout.arrange(items, id, target));
      } catch (failure) {
        showFeedback(failure.message, true);
      }
    }

    function renderWall() {
      if (!wallFontRequested && document.fonts && !document.fonts.check('16px "WenKai Notes"', "便签")) {
        wallFontRequested = true;
        document.fonts.load('16px "WenKai Notes"', "便签").catch(() => []).then(() => {
          if (appearance === "wall" && wallSurface.getClientRects().length) renderWall();
        });
        return;
      }
      const measurement = document.createElement("div");
      measurement.className = "someday-wall-measure";
      measurement.inert = true;
      wallSurface.append(measurement);
      try {
        const notes = new Map(items.map((item) => {
          const note = stickyNote(item);
          note.style.width = Math.max(layout.wallWidth(item), photos.list(item.photos).length ? 156 : 0) + "px";
          measurement.append(note);
          return [item.id, note];
        }));
        const sizes = new Map([...notes].map(([id, note]) => [id, {
          width: Math.ceil(note.getBoundingClientRect().width), height: Math.ceil(note.getBoundingClientRect().height)
        }]));
        const entries = layout.arrangeWall(items, sizes);
        const positions = layout.wallChanges(entries);
        if (positions.length) {
          call("saveSomedayWallPositions", JSON.stringify(positions));
          items = entries.map(({ item, x, y }) => ({ ...item, wall_x: x, wall_y: y }));
        }
        wallMap.render(entries.filter(({ item }) => matches(item.status)), (item) => notes.get(item.id));
      } finally {
        measurement.remove();
      }
    }

    function placeNote(id, placement) {
      try {
        const stack = call("placeSomedayWallNote", JSON.stringify({ id, ...placement }));
        items = items.map((item) => item.id !== id ? item : {
          ...item, wall_x: placement.x ?? item.wall_x, wall_y: placement.y ?? item.wall_y,
          wall_angle: placement.angle ?? item.wall_angle, wall_stack: stack
        });
        renderWall();
      } catch (failure) {
        showFeedback(failure.message, true);
      }
    }

    function find(id) {
      return call("somedayItems").find((item) => item.id === id);
    }

    function renderDetail(item) {
      detail = item;
      inline.append(form);
      populate(item);
    }

    function updateDraft() {
      const isInline = form.parentElement === inline;
      angleOutput.textContent = angleInput.value + "°";
      const dirty = isInline && (form.elements.title.value !== active.title || form.elements.note.value !== active.note
        || selected !== active.status || rating !== ratingOf(active) || colorPicker.value !== colors.itemColor(active)
        || paperPicker.value !== paperColorOf(active) || Number(angleInput.value) !== layout.wallAngle(active)
        || form.elements.wallFastener.value !== fastenerOf(active) || photoEditor.read().join() !== photos.list(active.photos).join());
      cancel.hidden = isInline;
      save.textContent = isInline ? "保存修改" : "保存";
      byId("someday-form-actions").hidden = isInline && !dirty;
    }

    function populate(item) {
      active = item;
      photoEditor.set(item?.photos);
      selected = item?.status ?? "open";
      rating = ratingOf(item);
      colorPicker.set(item ? colors.itemColor(item) : colors.randomColor());
      initialPaperColor = item ? paperColorOf(item) : colorPicker.value;
      paperPicker.set(initialPaperColor);
      angleInput.value = String(item ? layout.wallAngle(item) : 0);
      form.elements.wallFastener.value = item ? fastenerOf(item) : "pin";
      wallStyle.open = Boolean(item && appearance === "wall");
      form.elements.title.value = item?.title ?? "";
      form.elements.note.value = item?.note ?? "";
      error.hidden = true;
      markSelected(picker, selected);
      showRating();
      updateDraft();
    }

    function openNew() {
      dialog.append(form);
      populate();
      dialog.showModal();
    }

    function close() {
      if (appearanceControl.close() || filterControl.close()) return true;
      if (!dialog.open) return false;
      dialog.close();
      return true;
    }

    function remove() {
      call("deleteSomeday", detail.id);
    }

    buttons(picker, states, (value) => {
      selected = value;
      markSelected(picker, selected);
      updateDraft();
    });
    buttons(ratingPicker, Array.from({ length: 5 }, (_, i) => ({ id: String(i + 1), label: "☆" })), (value) => {
      rating = Number(value);
      showRating();
      updateDraft();
    });
    byId("someday-new").addEventListener("click", openNew);
    byId("someday-cancel").addEventListener("click", close);
    byId("someday-delete").addEventListener("click", () => confirmDelete(detail.title));
    form.addEventListener("input", updateDraft);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!photoEditor.ready()) return;
      try {
        const data = Object.fromEntries(new FormData(form));
        const item = { title: data.title, note: data.note, id: active?.id ?? 0, status: selected,
          want_rating: rating, bubble_color: colorPicker.value, photos: photoEditor.read() };
        const wall_style = {};
        const angle = Number(angleInput.value);
        if (!active || angle !== layout.wallAngle(active)) wall_style.angle = angle;
        if (!active || data.wallFastener !== fastenerOf(active)) wall_style.fastener = data.wallFastener;
        if (paperPicker.value !== initialPaperColor) wall_style.color = paperPicker.value;
        let positions;
        if (active && rating !== ratingOf(active)) {
          const updated = call("somedayItems").map((entry) => entry.id === item.id ? { ...entry, want_rating: rating } : entry);
          positions = layout.changes(layout.arrange(updated, item.id));
        }
        const id = call("saveSomeday", JSON.stringify({ ...item, positions, wall_style }));
        if (!active && !matches(selected)) filter = selected;
        close();
        if (active) renderDetail(find(id));
        else refresh();
      } catch (failure) {
        if (!dialog.open && form.parentElement !== inline) {
          showFeedback(failure.message, true);
          return;
        }
        error.textContent = failure.message;
        error.hidden = false;
      }
    });
    return { refresh, find, renderDetail, close, remove };
  }

  window.northTockSomeday = { mount };
})();
