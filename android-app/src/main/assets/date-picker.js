(() => {
  const pad = (value) => String(value).padStart(2, "0");
  const dateKey = (year, month, day) => [String(year).padStart(4, "0"), pad(month), pad(day)].join("-");
  const localDay = (date) => dateKey(date.getFullYear(), date.getMonth() + 1, date.getDate());
  const dayLabel = (year, month, day) => year + "年" + month + "月" + day + "日";
  const clock = (date) => pad(date.getHours()) + ":" + pad(date.getMinutes());
  const planHours = { day: "09:00", morning: "09:00", afternoon: "14:00", evening: "19:00" };
  const planLabels = { day: "当天", morning: "上午", afternoon: "下午", evening: "晚上" };
  const emptyLabels = { start_time: "选填", deadline: "选填", plan_time: "添加安排", instant_time: "到点提醒" };
  const shortDay = new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric" });

  function utcDay(year, month, day) {
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    return date;
  }

  function monthDays(year, month) {
    const offset = (utcDay(year, month, 1).getUTCDay() + 6) % 7;
    const count = utcDay(year, month + 1, 0).getUTCDate();
    return Array.from({ length: offset + count }, (_, index) => Math.max(0, index - offset + 1));
  }

  function formatPlan(epoch, precision, withDay = true) {
    const date = new Date(epoch);
    const time = planLabels[precision] ?? clock(date);
    return withDay ? shortDay.format(date) + (precision === "day" ? "" : " " + time) : time;
  }

  function mount(form, formatter) {
    const get = (id) => document.getElementById(id);
    const dialog = get("date-picker");
    const dates = get("picker-dates");
    const months = get("picker-months");
    const period = get("picker-period");
    const prev = get("picker-prev");
    const next = get("picker-next");
    const hour = get("picker-hour");
    const minute = get("picker-minute");
    const error = get("picker-error");
    const precisionGroup = get("picker-precision");
    const planHint = get("picker-plan-hint");
    const clear = get("picker-clear");
    const fields = new Map([...form.querySelectorAll("[data-time-field]")].map((button) => [button.dataset.timeField, button]));
    let trigger, selected, year, month;
    let choosingMonth = false;
    let precision = "time";

    function set(name, epoch, mode = "time") {
      const date = epoch == null ? null : new Date(epoch);
      const value = date ? localDay(date) + "T" + clock(date) : "";
      const field = form.elements[name];
      field.value = value;
      const time = fields.get(name).querySelector("time");
      if (date) time.dateTime = value;
      else time.removeAttribute("datetime");
      if (name === "plan_time") {
        form.elements.plan_precision.value = date ? mode : "";
        time.textContent = date ? (mode === "time" ? formatter.format(date) : formatPlan(date, mode)) : emptyLabels[name];
      } else {
        time.textContent = date ? formatter.format(date) : emptyLabels[name];
      }
      field.dispatchEvent(new Event("change"));
    }

    function defaultValue(name) {
      const now = Math.floor(Date.now() / 60_000) * 60_000;
      const start = new Date(form.elements.start_time.value).getTime();
      const deadline = new Date(form.elements.deadline.value).getTime();
      if (name === "plan_time") {
        const day = localDay(new Date(Number.isFinite(start) ? start : now));
        return day + "T09:00";
      }
      const hourMillis = 60 * 60_000;
      let value = now;
      if (name === "deadline") value = Math.max(now, Number.isFinite(start) ? start : now) + hourMillis;
      else if (name === "start_time" && Number.isFinite(deadline)) value = Math.min(now, deadline);
      else if (name === "instant_time") {
        const date = new Date(now);
        date.setHours(date.getHours() + 1, 0);
        value = date.getTime();
      }
      const date = new Date(value);
      return localDay(date) + "T" + clock(date);
    }

    function choice(label, pressed) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.setAttribute("aria-pressed", String(pressed));
      return button;
    }

    function render() {
      const today = localDay(new Date());
      period.textContent = choosingMonth ? year + "年" : year + "年" + month + "月";
      period.setAttribute("aria-expanded", String(choosingMonth));
      period.setAttribute("aria-label", period.textContent + (choosingMonth ? "，返回日期选择" : "，切换月份和年份"));
      prev.setAttribute("aria-label", choosingMonth ? "上一年" : "上个月");
      next.setAttribute("aria-label", choosingMonth ? "下一年" : "下个月");
      prev.disabled = year === 1 && (choosingMonth || month === 1);
      next.disabled = year === 9999 && (choosingMonth || month === 12);
      months.hidden = !choosingMonth;
      get("picker-days").hidden = choosingMonth;

      if (choosingMonth) {
        months.replaceChildren(...Array.from({ length: 12 }, (_, i) => {
          const number = i + 1;
          const button = choice(number + "月", number === month);
          button.addEventListener("click", () => {
            month = number;
            choosingMonth = false;
            render();
            period.focus();
          });
          return button;
        }));
        return;
      }

      dates.replaceChildren(...monthDays(year, month).map((day) => {
        if (!day) return document.createElement("span");
        const key = dateKey(year, month, day);
        const button = choice(String(day), key === selected);
        button.setAttribute("aria-label", dayLabel(year, month, day));
        if (key === today) button.setAttribute("aria-current", "date");
        button.addEventListener("click", () => {
          selected = key;
          dates.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
          button.setAttribute("aria-pressed", "true");
          error.hidden = true;
        });
        return button;
      }));
    }

    function browse(step) {
      if (choosingMonth) year += step;
      else {
        const nextMonth = utcDay(year, month + step, 1);
        year = nextMonth.getUTCFullYear();
        month = nextMonth.getUTCMonth() + 1;
      }
      render();
      if (document.activeElement === document.body) period.focus();
    }

    function selectDate(key) {
      selected = key;
      [year, month] = key.split("-").map(Number);
      choosingMonth = false;
      error.hidden = true;
      render();
    }

    function close() {
      if (!dialog.open) return false;
      dialog.close();
      return true;
    }

    function setPrecision(mode) {
      precision = mode;
      const coarse = mode !== "time";
      get("picker-time").hidden = coarse;
      planHint.hidden = !coarse;
      if (coarse) planHint.textContent = "系统日历按 " + planHours[mode] + " 安排，提前 30 分钟提醒。";
      for (const button of precisionGroup.querySelectorAll("[data-precision]")) {
        button.setAttribute("aria-pressed", String(button.dataset.precision === mode));
      }
      error.hidden = true;
    }

    for (const button of fields.values()) {
      button.addEventListener("click", () => {
        trigger = button;
        const name = trigger.dataset.timeField;
        const value = form.elements[name].value;
        const isPlan = name === "plan_time";
        const [date, time] = (value || defaultValue(name)).split("T");
        [hour.value, minute.value] = time.split(":");
        precisionGroup.hidden = !isPlan;
        clear.hidden = !value;
        setPrecision(isPlan ? form.elements.plan_precision.value || "day" : "time");
        get("picker-title").textContent = trigger.querySelector("span").textContent;
        selectDate(date);
        dialog.showModal();
      });
    }

    precisionGroup.addEventListener("click", (event) => {
      const button = event.target.closest("[data-precision]");
      if (button) setPrecision(button.dataset.precision);
    });
    clear.addEventListener("click", () => {
      set(trigger.dataset.timeField, null);
      close();
    });
    prev.addEventListener("click", () => browse(-1));
    next.addEventListener("click", () => browse(1));
    period.addEventListener("click", () => {
      choosingMonth = !choosingMonth;
      render();
    });
    for (const button of dialog.querySelectorAll("[data-day-offset]")) {
      button.addEventListener("click", () => {
        const date = new Date();
        date.setDate(date.getDate() + Number(button.dataset.dayOffset));
        selectDate(localDay(date));
      });
    }
    for (const input of [hour, minute]) {
      input.addEventListener("focus", () => input.select());
      input.addEventListener("input", () => { error.hidden = true; });
    }
    get("picker-cancel").addEventListener("click", close);
    get("picker-apply").addEventListener("click", () => {
      const valid = /^\d{1,2}$/;
      const invalid = !valid.test(hour.value) || Number(hour.value) > 23 ? hour
        : !valid.test(minute.value) || Number(minute.value) > 59 ? minute : null;
      if (precision === "time" && invalid) {
        error.textContent = "请输入有效的小时（0–23）和分钟（0–59）。";
        error.hidden = false;
        invalid.focus();
        return;
      }
      const time = planHours[precision] ?? (pad(hour.value) + ":" + pad(minute.value));
      const date = new Date(selected + "T" + time);
      if (!Number.isFinite(date.getTime()) || localDay(date) !== selected || clock(date) !== time) {
        error.textContent = "所选时间在当前时区不可用，请另选时间。";
        error.hidden = false;
        return;
      }
      set(trigger.dataset.timeField, date, precision);
      close();
    });
    return { set, close };
  }

  window.kelianDatePicker = { mount, localDay, dateKey, dayLabel, utcDay, monthDays, formatPlan, clock, planHours };
})();
