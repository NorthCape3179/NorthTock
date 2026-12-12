(() => {
  const limit = (value, min, max) => Math.min(max, Math.max(min, value));
  const holdDelay = 420;
  const wrapAngle = (angle) => (angle + 540) % 360 - 180;
  const radians = (angle) => angle * Math.PI / 180;
  const dimensions = (entry) => ({ width: entry.width ?? entry.radius * 2, height: entry.height ?? entry.radius * 2 });

  function boundsOf(entries) {
    const bounds = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
    for (const entry of entries) {
      const { x, y, angle = 0 } = entry;
      const { width, height } = dimensions(entry);
      const sine = Math.abs(Math.sin(radians(angle)));
      const cosine = Math.abs(Math.cos(radians(angle)));
      const halfWidth = (cosine * width + sine * height) / 2;
      const halfHeight = (sine * width + cosine * height) / 2;
      bounds.left = Math.min(bounds.left, x - halfWidth);
      bounds.right = Math.max(bounds.right, x + halfWidth);
      bounds.top = Math.min(bounds.top, y - halfHeight);
      bounds.bottom = Math.max(bounds.bottom, y + halfHeight);
    }
    return entries.length ? bounds : null;
  }

  function mount(orbit, world, { smaller, larger, overview, onDrop, onRotate }) {
    const itemSelector = "[data-map-item]";
    const pointers = new Map();
    let camera = { x: 0, y: 0, scale: 1 };
    let size = { width: 0, height: 0 };
    let bounds;
    let layoutKey = "";
    let needsFit = true;
    let dragStart;
    let holdTimer;
    let held;
    let placed = new Map();
    let dragging = false;
    let suppressClick = false;
    let selectedId;
    let rotation;
    const handle = onRotate ? document.createElement("button") : null;
    if (handle) {
      handle.type = "button";
      handle.className = "someday-rotation-handle";
      handle.textContent = "↻";
      handle.setAttribute("aria-label", "旋转便签");
      handle.hidden = true;
      orbit.append(handle);
    }

    function setItemTransform(button, entry, x = 0, y = 0, angle = entry.angle ?? 0) {
      button.style.transform = `translate(${x}px, ${y}px) rotate(${angle}deg)`;
    }

    function paintHandle() {
      if (!handle) return;
      const entry = placed.get(selectedId);
      const blocked = !entry || held || dragging || !size.width || !size.height;
      if (blocked) {
        handle.hidden = true;
        return;
      }
      const angle = radians(rotation?.angle ?? entry.angle);
      const centerX = camera.x + entry.x * camera.scale;
      const centerY = camera.y + entry.y * camera.scale;
      const reach = entry.height * camera.scale / 2 + 25;
      handle.hidden = centerX < 0 || centerX > size.width || centerY < 0 || centerY > size.height;
      handle.style.left = limit(centerX + Math.sin(angle) * reach, 22, size.width - 22) + "px";
      handle.style.top = limit(centerY - Math.cos(angle) * reach, 22, size.height - 22) + "px";
    }

    function fitScale() {
      return Math.min(1.12, Math.max(1, size.width - 32) / (bounds.right - bounds.left),
        Math.max(1, size.height - 32) / (bounds.bottom - bounds.top));
    }

    function paint() {
      const { width, height } = size;
      const { scale } = camera;
      if (bounds && width && height) {
        camera.x = limit(camera.x, 40 - bounds.right * scale, width - 40 - bounds.left * scale);
        camera.y = limit(camera.y, 40 - bounds.bottom * scale, height - 40 - bounds.top * scale);
      }
      const { x, y } = camera;
      world.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
      paintHandle();
    }

    function fit(showEntireMap) {
      if (!bounds || !size.width || !size.height) return;
      const overviewScale = fitScale();
      const scale = showEntireMap || world.childElementCount <= 6 ? overviewScale : Math.max(.84, overviewScale);
      camera = {
        x: (size.width - (bounds.left + bounds.right) * scale) / 2,
        y: (size.height - (bounds.top + bounds.bottom) * scale) / 2,
        scale
      };
      needsFit = false;
      paint();
    }

    function resize() {
      const width = orbit.clientWidth;
      const height = orbit.clientHeight;
      if (!width || !height) return;
      camera.x += (width - size.width) / 2;
      camera.y += (height - size.height) / 2;
      size = { width, height };
      if (needsFit) fit(false);
      else paint();
    }

    function transform(from, to, factor = 1) {
      if (!bounds || !size.width || !size.height) return;
      const scale = limit(camera.scale * factor, Math.min(.46, fitScale()), 2.6);
      const ratio = scale / camera.scale;
      camera = { x: to.x - (from.x - camera.x) * ratio, y: to.y - (from.y - camera.y) * ratio, scale };
      paint();
    }

    function point(event) {
      const rect = orbit.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }

    function gesture() {
      const [first, second] = pointers.values();
      if (!second) return { center: first, distance: 0 };
      return {
        center: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
        distance: Math.hypot(second.x - first.x, second.y - first.y)
      };
    }

    function startDragging() {
      clearTimeout(holdTimer);
      dragging = true;
      suppressClick = true;
      orbit.classList.add("is-dragging");
      paintHandle();
      for (const id of pointers.keys()) orbit.setPointerCapture(id);
    }

    function releaseBall() {
      clearTimeout(holdTimer);
      const ball = held;
      held = undefined;
      if (!ball) return;
      ball.button.classList.remove("is-held");
      setItemTransform(ball.button, ball.entry);
      paintHandle();
      return ball;
    }

    orbit.addEventListener("pointerdown", (event) => {
      if (!bounds || event.button !== 0) return;
      if (!pointers.size) {
        suppressClick = false;
        dragStart = point(event);
        const button = event.target.closest(itemSelector);
        const entry = button && placed.get(Number(button.dataset.id));
        const pointerId = event.pointerId;
        if (entry) holdTimer = window.setTimeout(() => {
          const from = pointers.get(pointerId);
          if (!from || !button.isConnected) return;
          held = { button, entry, pointerId, from, dx: 0, dy: 0 };
          if (handle) selectedId = entry.item.id;
          suppressClick = true;
          button.classList.add("is-held");
          paintHandle();
          orbit.setPointerCapture(pointerId);
        }, holdDelay);
        else {
          selectedId = undefined;
          paintHandle();
        }
      }
      pointers.set(event.pointerId, point(event));
      if (pointers.size > 1) {
        releaseBall();
        startDragging();
      }
    });

    orbit.addEventListener("pointermove", (event) => {
      if (!pointers.has(event.pointerId)) return;
      const before = gesture();
      pointers.set(event.pointerId, point(event));
      const after = gesture();
      if (held?.pointerId === event.pointerId) {
        held.dx = (after.center.x - held.from.x) / camera.scale;
        held.dy = (after.center.y - held.from.y) / camera.scale;
        setItemTransform(held.button, held.entry, held.dx, held.dy);
        return;
      }
      if (!dragging) {
        if (Math.hypot(after.center.x - dragStart.x, after.center.y - dragStart.y) < 6) return;
        startDragging();
      }
      transform(before.center, after.center, before.distance > 0 ? after.distance / before.distance : 1);
    });

    function stop(event) {
      if (held?.pointerId === event.pointerId) releaseBall();
      if (!pointers.delete(event.pointerId) || pointers.size > 0) return;
      clearTimeout(holdTimer);
      dragging = false;
      orbit.classList.remove("is-dragging");
      paintHandle();
    }

    orbit.addEventListener("pointerup", (event) => {
      if (held?.pointerId === event.pointerId) {
        const { entry, dx, dy } = releaseBall();
        stop(event);
        if (Math.hypot(dx, dy) * camera.scale > 2) onDrop(entry.item.id, { x: entry.x + dx, y: entry.y + dy });
        return;
      }
      const button = !dragging && pointers.has(event.pointerId) && event.pointerType === "touch"
        ? event.target.closest(itemSelector) : null;
      stop(event);
      if (!button || document.elementFromPoint(event.clientX, event.clientY)?.closest(itemSelector) !== button) return;
      // A WebView can suppress the click after a pan even when the next touch is a tap.
      suppressClick = true;
      button.click();
    });
    orbit.addEventListener("pointercancel", stop);
    orbit.addEventListener("contextmenu", (event) => {
      if (event.target.closest(itemSelector) || held) event.preventDefault();
    });
    orbit.addEventListener("pointerleave", (event) => {
      if (!dragging && event.pointerType === "mouse") stop(event);
    });
    orbit.addEventListener("click", (event) => {
      if (suppressClick && event.target !== handle && event.detail !== 0) {
        event.preventDefault();
        event.stopPropagation();
      }
    }, true);

    if (handle) {
      function bearing(entry, event) {
        const at = point(event);
        return Math.atan2(at.y - camera.y - entry.y * camera.scale, at.x - camera.x - entry.x * camera.scale) * 180 / Math.PI;
      }

      handle.addEventListener("pointerdown", (event) => {
        const entry = placed.get(selectedId);
        if (!entry || event.button !== 0 || rotation) return;
        event.stopPropagation();
        const button = world.querySelector('[data-id="' + selectedId + '"]');
        rotation = { entry, button, angle: entry.angle, pointerId: event.pointerId, bearing: bearing(entry, event) };
        handle.setPointerCapture(event.pointerId);
      });
      handle.addEventListener("pointermove", (event) => {
        if (rotation?.pointerId !== event.pointerId) return;
        const { entry, button } = rotation;
        rotation.angle = Math.round(wrapAngle(entry.angle + bearing(entry, event) - rotation.bearing));
        setItemTransform(button, entry, 0, 0, rotation.angle);
        paintHandle();
      });
      handle.addEventListener("pointerup", (event) => {
        if (rotation?.pointerId !== event.pointerId) return;
        const { entry, button, angle } = rotation;
        rotation = undefined;
        setItemTransform(button, entry);
        paintHandle();
        onRotate(entry.item.id, angle === entry.angle ? wrapAngle(angle + 15) : angle);
      });
      handle.addEventListener("lostpointercapture", () => {
        if (!rotation) return;
        setItemTransform(rotation.button, rotation.entry);
        rotation = undefined;
        paintHandle();
      });
      handle.addEventListener("click", (event) => {
        if (event.detail !== 0) return;
        const entry = placed.get(selectedId);
        if (entry) onRotate(entry.item.id, wrapAngle(entry.angle + 15));
      });
    }
    orbit.addEventListener("wheel", (event) => {
      if (!bounds) return;
      event.preventDefault();
      const anchor = point(event);
      transform(anchor, anchor, event.deltaY < 0 ? 1.15 : 1 / 1.15);
    }, { passive: false });

    function zoom(factor) {
      const center = { x: size.width / 2, y: size.height / 2 };
      transform(center, center, factor);
    }

    smaller.addEventListener("click", () => zoom(1 / 1.25));
    larger.addEventListener("click", () => zoom(1.25));
    overview.addEventListener("click", () => fit(true));
    orbit.addEventListener("keydown", (event) => {
      const offsets = { ArrowLeft: [48, 0], ArrowRight: [-48, 0], ArrowUp: [0, 48], ArrowDown: [0, -48] };
      const movement = offsets[event.key];
      if (!movement || event.target !== orbit || !bounds) return;
      event.preventDefault();
      transform({ x: 0, y: 0 }, { x: movement[0], y: movement[1] });
    });
    orbit.addEventListener("focusin", (event) => {
      if (!event.target.matches(itemSelector + ":focus-visible")) return;
      const bubble = event.target.getBoundingClientRect();
      const view = orbit.getBoundingClientRect();
      const dx = bubble.left < view.left ? view.left - bubble.left
        : bubble.right > view.right ? view.right - bubble.right : 0;
      const dy = bubble.top < view.top ? view.top - bubble.top
        : bubble.bottom > view.bottom ? view.bottom - bubble.bottom : 0;
      if (dx || dy) transform({ x: 0, y: 0 }, { x: dx, y: dy });
    });
    new ResizeObserver(resize).observe(orbit);

    return {
      render(entries, itemButton) {
        releaseBall();
        placed = new Map(entries.map((entry) => [entry.item.id, entry]));
        const key = entries.map(({ item }) => item.id).join(",");
        if (key !== layoutKey) needsFit = true;
        layoutKey = key;
        bounds = boundsOf(entries);
        world.replaceChildren(...entries.map((entry) => {
          const { item, radius, x, y } = entry;
          const { width, height } = dimensions(entry);
          const button = itemButton(item);
          button.dataset.id = String(item.id);
          button.dataset.mapItem = "";
          button.classList.toggle("is-small", radius < 64);
          button.style.left = (x - width / 2) + "px";
          button.style.top = (y - height / 2) + "px";
          button.style.width = width + "px";
          button.style.height = height + "px";
          button.style.zIndex = String(entry.stack ?? 0);
          setItemTransform(button, entry);
          return button;
        }));
        smaller.disabled = larger.disabled = overview.disabled = !bounds;
        resize();
      }
    };
  }

  window.northTockSomedayMap = { mount };
})();
