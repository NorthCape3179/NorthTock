(() => {
  const byId = (id) => document.getElementById(id);
  const weekdays = ["一", "二", "三", "四", "五", "六", "日"];
  const pad = (value) => String(value).padStart(2, "0");
  const clock = (rule) => pad(rule.hour) + ":" + pad(rule.minute);
  const signature = (rule) => [rule.frequency, rule.weekday, rule.month, rule.day, rule.hour, rule.minute].join("/");
  const when = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", weekday: "short" });

  function dateLabel(rule) {
    switch (rule.frequency) {
      case "weekly": return "每周" + weekdays[rule.weekday - 1];
      case "monthly": return "每月" + rule.day + "日";
      case "yearly": return "每年" + rule.month + "月" + rule.day + "日";
      default: return "每天";
    }
  }

  function onDay(rule, key) {
    const { utcDay, localDay } = window.kelianDatePicker;
    const [year, month, day] = key.split("-").map(Number);
    const weekday = (utcDay(year, month, day).getUTCDay() + 6) % 7 + 1;
    if (rule.frequency === "weekly" && rule.weekday !== weekday) return null;
    if (rule.frequency === "monthly" && rule.day !== day) return null;
    if (rule.frequency === "yearly" && (rule.month !== month || rule.day !== day)) return null;
    const time = new Date(key + "T" + clock(rule));
    if (localDay(time) !== key || time.getHours() !== rule.hour || time.getMinutes() !== rule.minute) return null;
    return time.getTime() >= rule.anchor ? time.getTime() : null;
  }

  function nextOccurrence(rule, from = Date.now()) {
    const { dateKey, localDay, utcDay } = window.kelianDatePicker;
    const first = new Date(Math.max(from, rule.anchor));
    const [year, month, day] = localDay(first).split("-").map(Number);
    const cursor = utcDay(year, month, day);
    while (cursor.getUTCFullYear() <= 9999) {
      const key = dateKey(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, cursor.getUTCDate());
      const time = onDay(rule, key);
      if (time != null) return time;
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    return null;
  }

  function isDone(task, rule, time) {
    return task.repeat_completed?.some((entry) => entry.rule_id === rule.id && entry.anchor === rule.anchor && entry.time === time)
      ?? false;
  }

  const occurrenceKey = ({ task, rule, time }) => [task.id, rule.id, time].join("-");

  function completionButton(entry, change) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "occurrence-action";
    button.dataset.occurrence = occurrenceKey(entry);
    const done = isDone(entry.task, entry.rule, entry.time);
    button.classList.toggle("is-done", done);
    button.textContent = done ? "撤销本次" : "完成本次";
    button.addEventListener("click", () => change(entry, !done));
    return button;
  }

  function mount(completeOccurrence) {
    const enabled = byId("repeat-enabled");
    const config = byId("repeat-config");
    const rows = byId("repeat-rules");
    const add = byId("repeat-add");
    const dialog = byId("repeat-editor");
    const hour = byId("repeat-hour");
    const minute = byId("repeat-minute");
    const error = byId("repeat-error");
    const remove = byId("repeat-remove");
    const apply = byId("repeat-apply");
    let saved = new Map();
    let rules = [];
    let nextId = 1;
    let draft;

    function renderRows() {
      config.hidden = !enabled.checked;
      rows.replaceChildren(...rules.map((rule) => {
        const row = document.createElement("li");
        const edit = document.createElement("button");
        edit.type = "button";
        edit.className = "repeat-rule";
        edit.dataset.rule = rule.id;
        edit.setAttribute("aria-haspopup", "dialog");
        const days = document.createElement("span");
        days.textContent = dateLabel(rule);
        const time = document.createElement("span");
        time.className = "repeat-rule-time";
        time.textContent = clock(rule);
        edit.append(days, time);
        row.append(edit);
        return row;
      }));
    }

    function render(schedule) {
      saved = new Map((schedule?.rules ?? []).map((rule) => [rule.id, rule]));
      rules = [...saved.values()];
      nextId = Math.max(0, ...saved.keys()) + 1;
      enabled.checked = Boolean(schedule?.enabled);
      renderRows();
    }

    function options(id, part, total, visible, caption, label = caption) {
      const group = byId(id);
      group.hidden = !visible;
      if (!visible) return;
      const controls = group.querySelector(".repeat-choice-grid");
      const matching = controls.children.length === total;
      if (!matching) {
        controls.replaceChildren(...Array.from({ length: total }, (_, index) => {
          const value = index + 1;
          const button = document.createElement("button");
          button.type = "button";
          button.dataset.part = part;
          button.dataset.value = value;
          button.textContent = caption(value);
          button.setAttribute("aria-label", label(value));
          return button;
        }));
      }
      for (const button of controls.children) {
        button.setAttribute("aria-pressed", String(Number(button.dataset.value) === draft[part]));
      }
    }

    function renderOptions() {
      const { frequency, month } = draft;
      const yearly = frequency === "yearly";
      const monthly = frequency === "monthly";
      const max = yearly ? new Date(Date.UTC(2000, month, 0)).getUTCDate() : 31;
      draft.day = Math.min(draft.day, max);
      for (const button of dialog.querySelectorAll('[data-part="frequency"]')) {
        button.setAttribute("aria-pressed", String(button.dataset.value === frequency));
      }
      options("repeat-week", "weekday", 7, frequency === "weekly", (number) => weekdays[number - 1],
        (number) => "周" + weekdays[number - 1]);
      options("repeat-month", "month", 12, yearly, (number) => number + "月");
      options("repeat-day", "day", max, monthly || yearly, String, (number) => number + "日");
      byId("repeat-date-hint").hidden = !(monthly && draft.day >= 29 || yearly && month === 2 && draft.day === 29);
    }

    function open(rule) {
      draft = {
        id: rule?.id ?? nextId,
        frequency: rule?.frequency ?? "daily",
        weekday: rule?.weekday || 1,
        month: rule?.month || 1,
        day: rule?.day || 1
      };
      hour.value = pad(rule?.hour ?? 9);
      minute.value = pad(rule?.minute ?? 0);
      byId("repeat-editor-title").textContent = rule ? "编辑提醒" : "添加提醒";
      remove.hidden = !rule;
      apply.textContent = rule ? "确定" : "添加";
      error.hidden = true;
      renderOptions();
      dialog.showModal();
      dialog.scrollTop = 0;
      dialog.querySelector('[data-part="frequency"][aria-pressed="true"]').focus({ preventScroll: true });
    }

    function close() {
      if (!dialog.open) return false;
      dialog.close();
      if (!rules.length) {
        enabled.checked = false;
        renderRows();
        enabled.focus({ preventScroll: true });
      }
      return true;
    }

    function read() {
      const now = Date.now();
      return { enabled: enabled.checked, rules: rules.map((rule) => {
        const previous = saved.get(rule.id);
        const keepAnchor = previous && signature(previous) === signature(rule);
        return { ...rule, anchor: keepAnchor ? previous.anchor : now };
      }) };
    }

    function detail(task) {
      const configured = task.repeat_schedule?.rules ?? [];
      const active = Boolean(task.repeat_schedule?.enabled);
      byId("detail-repeat").hidden = task.completed || !configured.length;
      byId("repeat-series-toggle").textContent = active ? "结束循环" : "恢复循环";
      byId("detail-repeat-rules").replaceChildren(...(task.completed ? [] : configured).map((rule) => {
        const item = document.createElement("li");
        const information = document.createElement("span");
        information.className = "row-text";
        const label = document.createElement("strong");
        label.textContent = dateLabel(rule) + " " + clock(rule);
        information.append(label);
        item.append(information);
        const time = active ? nextOccurrence(rule) : null;
        if (time != null) {
          const date = document.createElement("span");
          date.className = "row-deadline";
          date.textContent = when.format(time) + (isDone(task, rule, time) ? " · 已完成" : "");
          information.append(date);
          item.append(completionButton({ task, rule, time }, completeOccurrence));
        }
        return item;
      }));
    }

    enabled.addEventListener("change", () => {
      renderRows();
      if (enabled.checked && !rules.length) open();
    });
    add.addEventListener("click", () => open());
    rows.addEventListener("click", (event) => {
      const id = Number(event.target.closest("[data-rule]")?.dataset.rule);
      const rule = rules.find((item) => item.id === id);
      if (rule) open(rule);
    });
    dialog.addEventListener("click", (event) => {
      const choice = event.target.closest("[data-part]");
      if (!choice) return;
      const { part, value } = choice.dataset;
      draft[part] = part === "frequency" ? value : Number(value);
      error.hidden = true;
      renderOptions();
    });
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      close();
    });
    byId("repeat-cancel").addEventListener("click", close);

    function showError(message) {
      error.textContent = message;
      error.hidden = false;
    }

    for (const input of [hour, minute]) {
      input.addEventListener("focus", () => input.select());
      input.addEventListener("input", () => { error.hidden = true; });
    }
    apply.addEventListener("click", () => {
      const valid = /^\d{1,2}$/;
      const invalid = !valid.test(hour.value) || Number(hour.value) > 23 ? hour
        : !valid.test(minute.value) || Number(minute.value) > 59 ? minute : null;
      if (invalid) {
        showError("请输入有效的小时和分钟。");
        invalid.focus();
        return;
      }
      const { id, frequency, weekday, day, month } = draft;
      const rule = {
        id, frequency, hour: Number(hour.value), minute: Number(minute.value),
        weekday: frequency === "weekly" ? weekday : 0,
        day: frequency === "monthly" || frequency === "yearly" ? day : 0,
        month: frequency === "yearly" ? month : 0
      };
      if (rules.some((existing) => existing.id !== id && signature(existing) === signature(rule))) {
        showError("这条提醒已添加。");
        return;
      }
      const index = rules.findIndex((item) => item.id === id);
      if (index < 0) {
        rules.push(rule);
        nextId++;
      } else {
        rules[index] = rule;
      }
      close();
      renderRows();
      const focusTarget = index < 0 ? add : rows.querySelector('[data-rule="' + id + '"]');
      focusTarget.focus({ preventScroll: true });
    });
    remove.addEventListener("click", () => {
      rules = rules.filter((rule) => rule.id !== draft.id);
      close();
      renderRows();
      if (rules.length) add.focus({ preventScroll: true });
    });
    return { render, read, detail, close };
  }

  window.kelianRepeat = { mount, onDay, nextOccurrence, isDone, occurrenceKey, completionButton };
})();
