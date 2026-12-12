(() => {
  function mount() {
    const dialog = document.getElementById("choice-sheet");
    const title = document.getElementById("choice-title");
    const list = document.getElementById("choice-options");
    let current;

    function close() {
      if (!dialog.open) return false;
      current.button.setAttribute("aria-expanded", "false");
      dialog.close();
      current = null;
      return true;
    }

    function render() {
      const { items, value, select, onChange } = current;
      list.replaceChildren(...items.map((item) => {
        const row = document.createElement("li");
        const option = document.createElement("button");
        option.type = "button";
        option.className = "choice-option";
        option.setAttribute("aria-pressed", String(item.id === value));
        const name = document.createElement("span");
        name.className = "choice-name";
        name.textContent = item.name;
        if (item.note) {
          const note = document.createElement("span");
          note.className = "choice-note";
          note.textContent = item.note;
          name.append(note);
        }
        option.append(name);
        option.addEventListener("click", () => {
          select(item);
          close();
          onChange?.(item.id);
        });
        row.append(option);
        return row;
      }));
    }

    function bind(button, heading, onChange) {
      const label = button.querySelector(".field-value");
      const field = {
        button,
        onChange,
        items: [],
        value: null,
        select(item) {
          field.value = item?.id ?? null;
          label.textContent = item ? item.name + (item.note ? " · " + item.note : "") : "";
          button.disabled = !item;
        },
        set(items, value = field.value) {
          field.items = items;
          field.select(items.find((item) => item.id === value) ?? items[0]);
          if (current === field) {
            if (items.length) render();
            else close();
          }
        }
      };
      button.setAttribute("aria-expanded", "false");
      button.addEventListener("click", () => {
        current = field;
        title.textContent = heading;
        render();
        button.setAttribute("aria-expanded", "true");
        dialog.showModal();
        const selected = list.querySelector('[aria-pressed="true"]');
        selected?.focus({ preventScroll: true });
        selected?.scrollIntoView({ block: "nearest" });
      });
      return field;
    }

    document.getElementById("choice-cancel").addEventListener("click", close);
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      close();
    });
    return { bind, close };
  }

  function dropdown(details, onChange) {
    const summary = details.querySelector("summary");
    const label = summary.querySelector("[data-dropdown-value]");
    let value;

    function set(id) {
      value = id;
      for (const option of details.querySelectorAll("[data-option]")) {
        const selected = option.dataset.option === value;
        option.setAttribute("aria-pressed", String(selected));
        if (selected) {
          label.textContent = option.textContent;
          summary.setAttribute("aria-label", summary.dataset.dropdownLabel + "：" + option.textContent);
        }
      }
    }

    function close() {
      if (!details.open) return false;
      details.open = false;
      return true;
    }

    details.addEventListener("click", (event) => {
      const id = event.target.closest("[data-option]")?.dataset.option;
      if (!id) return;
      close();
      summary.focus({ preventScroll: true });
      if (id !== value) onChange(id);
    });
    details.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && close()) summary.focus();
    });
    document.addEventListener("pointerdown", (event) => {
      if (!details.contains(event.target)) close();
    });
    return { set, close };
  }

  window.kelianChoices = { mount, dropdown };
})();
