(() => {
  const byId = (id) => document.getElementById(id);
  const limit = (value) => Math.min(1, Math.max(0, value));
  const hex = (rgb) => "#" + rgb.map((value) => value.toString(16).padStart(2, "0")).join("");
  const rgb = (color) => [1, 3, 5].map((offset) => parseInt(color.slice(offset, offset + 2), 16));

  function fromHsv(hue, saturation, brightness) {
    return [5, 3, 1].map((offset) => {
      const step = (offset + hue / 60) % 6;
      return Math.round(255 * brightness * (1 - saturation * Math.max(0, Math.min(step, 4 - step, 1))));
    });
  }

  function toHsv(color) {
    const [r, g, b] = rgb(color).map((value) => value / 255);
    const brightness = Math.max(r, g, b);
    const spread = brightness - Math.min(r, g, b);
    if (!spread) return { hue: 0, saturation: 0, brightness };
    const sector = brightness === r ? (g - b) / spread : brightness === g ? 2 + (b - r) / spread : 4 + (r - g) / spread;
    return { hue: (sector * 60 + 360) % 360, saturation: spread / brightness, brightness };
  }

  function randomColor() {
    return hex(fromHsv(Math.random() * 360, .48 + Math.random() * .28, .72 + Math.random() * .18));
  }

  function itemColor(item) {
    return item.bubble_color || hex(fromHsv((item.id * 137.508) % 360, .53, .83));
  }

  function paint(element, color) {
    const channels = rgb(color);
    const { hue, saturation, brightness } = toHsv(color);
    const tint = fromHsv((hue + 45) % 360, saturation * .7, .82 + brightness * .16);
    const reflection = fromHsv((hue + 322) % 360, saturation * .48, .98);
    const pearl = [246, 249, 253];
    const mix = (tone, strength) => hex(tone.map((value, i) => Math.round(pearl[i] * (1 - strength) + value * strength)));
    element.style.setProperty("--bubble-surface", mix(channels, .35));
    element.style.setProperty("--bubble-shade", mix(tint, .66));
    element.style.setProperty("--bubble-reflection", mix(reflection, .74));
    element.style.setProperty("--bubble-rim", mix(tint, .86));
  }

  function mount(onChange, prefix = "someday") {
    const settings = byId(prefix + "-color-settings");
    const board = byId(prefix + "-color-board");
    const cursor = byId(prefix + "-color-cursor");
    const hueInput = byId(prefix + "-hue");
    const swatch = byId(prefix + "-color-preview");
    const components = ["red", "green", "blue"].map((component) => byId(prefix + "-" + component));
    let hue, saturation, brightness, selected, pointer;

    function render() {
      const channels = rgb(selected);
      board.style.setProperty("--picker-hue", hex(fromHsv(hue, 1, 1)));
      cursor.style.left = saturation * 100 + "%";
      cursor.style.top = (1 - brightness) * 100 + "%";
      components.forEach((element, i) => { element.textContent = channels[i]; });
      paint(swatch, selected);
    }

    function set(color) {
      ({ hue, saturation, brightness } = toHsv(color));
      selected = color;
      hueInput.value = String(Math.min(359, Math.round(hue)));
      settings.open = false;
      render();
    }

    function update() {
      selected = hex(fromHsv(hue, saturation, brightness));
      render();
      onChange?.();
    }

    function aim(event) {
      const rect = board.getBoundingClientRect();
      saturation = limit((event.clientX - rect.left) / rect.width);
      brightness = 1 - limit((event.clientY - rect.top) / rect.height);
      update();
    }

    board.addEventListener("pointerdown", (event) => {
      if (pointer != null || event.button !== 0) return;
      pointer = event.pointerId;
      board.setPointerCapture(pointer);
      aim(event);
    });
    board.addEventListener("pointermove", (event) => {
      if (event.pointerId === pointer) aim(event);
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      board.addEventListener(type, (event) => {
        if (event.pointerId === pointer) pointer = undefined;
      });
    }
    board.addEventListener("keydown", (event) => {
      const offsets = { ArrowLeft: [-.02, 0], ArrowRight: [.02, 0], ArrowUp: [0, .02], ArrowDown: [0, -.02] };
      const move = offsets[event.key];
      if (!move) return;
      event.preventDefault();
      saturation = limit(saturation + move[0]);
      brightness = limit(brightness + move[1]);
      update();
    });
    hueInput.addEventListener("input", () => {
      hue = Number(hueInput.value);
      update();
    });
    return { set, get value() { return selected; } };
  }

  window.northTockSomedayColors = { mount, itemColor, randomColor, paint };
})();
