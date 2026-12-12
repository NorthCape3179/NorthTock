(() => {
  const { localDay, dateKey, dayLabel, utcDay, monthDays, formatPlan, clock } = window.kelianDatePicker;
  const { onDay, nextOccurrence, isDone, completionButton } = window.kelianRepeat;
  const byId = (id) => document.getElementById(id);
  const kindLabels = { due: "截止", plan: "待做", instant: "定时", repeat: "循环", start: "开始", active: "进行中" };
  const kindClasses = { due: "agenda-due", plan: "in_progress", instant: "agenda-instant", repeat: "agenda-repeat", active: "agenda-active" };

  function scheduledEvents(task) {
    return [
      { task, time: task.deadline, kind: "due" },
      { task, time: task.plan_time, kind: "plan" },
      { task, time: task.instant_time, kind: "instant" }
    ];
  }

  function forDays(tasks, keys) {
    const today = localDay(new Date());
    const byDay = new Map(keys.map((key) => [key, []]));

    for (const task of tasks) {
      for (const event of scheduledEvents(task)) {
        if (event.time != null) byDay.get(localDay(new Date(event.time)))?.push(event);
      }
      if (task.completed) continue;
      const start = task.start_time == null ? null : localDay(new Date(task.start_time));
      const end = task.deadline == null ? today : localDay(new Date(task.deadline));
      const rules = task.repeat_schedule?.enabled ? task.repeat_schedule.rules : [];
      if (!start && !rules.length) continue;
      for (const [key, events] of byDay) {
        for (const rule of rules) {
          const time = onDay(rule, key);
          if (time != null) events.push({ task, rule, time, kind: "repeat" });
        }
        // Use local calendar dates so midnight and month boundaries stay aligned with the picker.
        if (!start || key < start || key > end) continue;
        const existing = events.find(entry => entry.task === task);
        const kind = key === start && (key !== today || task.status === "NOT_STARTED") ? "start" : "active";
        if (existing) {
          if (kind === "active" && (key !== today || task.status === "IN_PROGRESS")) existing.ongoing = true;
        } else {
          events.push({ task, kind, time: kind === "start" ? task.start_time : null });
        }
      }
    }
    for (const events of byDay.values()) events.sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity));
    return byDay;
  }

  function upcoming(tasks, today, tomorrow) {
    const byDay = new Map([[today, []]]);

    function add(entry) {
      if (entry.time == null) return;
      const key = localDay(new Date(entry.time));
      if (key < today) return;
      if (!byDay.has(key)) byDay.set(key, []);
      byDay.get(key).push(entry);
    }

    for (const task of tasks) {
      add({ task, time: task.start_time, kind: "start" });
      scheduledEvents(task).forEach(add);
      if (task.status === "IN_PROGRESS" && task.start_time != null && localDay(new Date(task.start_time)) < today) {
        byDay.get(today).push({ task, kind: "active" });
      }
      if (!task.repeat_schedule?.enabled) continue;
      for (const rule of task.repeat_schedule.rules) {
        add({ task, rule, time: onDay(rule, today), kind: "repeat" });
        add({ task, rule, time: nextOccurrence(rule, tomorrow), kind: "repeat" });
      }
    }
    return [...byDay].sort(([keyA], [keyB]) => keyA.localeCompare(keyB))
      .map(([key, events]) => [key, events.sort((a, b) =>
        (a.time ?? Number.MAX_SAFE_INTEGER) - (b.time ?? Number.MAX_SAFE_INTEGER))]);
  }

  function eventTime({ task, time, kind }) {
    if (kind === "active") return task.deadline == null
      ? deadlineStamp.format(task.start_time) + " 开始" : deadlineStamp.format(task.deadline) + " 截止";
    return kind === "plan" ? formatPlan(time, task.plan_precision, false) : clock(new Date(time));
  }

  function eventLabel(kind, done) {
    const label = document.createElement("span");
    label.className = "pill " + (done ? "completed" : kindClasses[kind] ?? "");
    label.textContent = kindLabels[kind];
    return label;
  }

  const deadlineStamp = new Intl.DateTimeFormat("zh-CN", {
    month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  });

  function stepCount(task) {
    const label = document.createElement("span");
    label.className = "step-count";
    label.textContent = "子任务 " + task.steps.filter(step => step.done).length + "/" + task.steps.length;
    return label;
  }

  function taskAside(task, dueLabelVisible = false, inlineDue = false) {
    const aside = document.createElement("span");
    aside.className = "task-aside";
    const group = document.createElement("span");
    group.className = "row-ratings";
    for (const [key, label] of [["difficulty", "难度"], ["urgency", "紧急程度"]]) {
      const score = document.createElement("span");
      score.className = key;
      score.setAttribute("role", "img");
      score.setAttribute("aria-label", label + task[key] + " 级，最高 5 级");
      for (let level = 1; level <= 5; level++) {
        const segment = document.createElement("span");
        if (level <= task[key]) segment.className = "filled";
        score.append(segment);
      }
      group.append(score);
    }
    aside.append(group);
    if (task.deadline != null && !inlineDue) {
      const due = document.createElement("time");
      due.className = "task-deadline" + (task.status === "OVERDUE" ? " overdue" : "");
      due.dateTime = new Date(task.deadline).toISOString();
      due.textContent = deadlineStamp.format(task.deadline) + (dueLabelVisible ? "" : " 截止");
      aside.append(due);
    }
    return aside;
  }

  function timelineRows(events, { openTask, completeOccurrence, projectName }) {
    const byTask = new Map();
    for (const entry of events) {
      if (!byTask.has(entry.task.id)) byTask.set(entry.task.id, []);
      byTask.get(entry.task.id).push(entry);
    }
    return [...byTask.values()].map((entries) => {
      const { task } = entries[0];
      const item = document.createElement("li");
      item.className = "timeline-task";
      const title = document.createElement("button");
      title.type = "button";
      title.className = "row-title";
      title.textContent = task.title;
      const heading = document.createElement("div");
      heading.className = "row-heading";
      heading.append(title);
      const project = projectName(task);
      if (project) {
        const projectLabel = document.createElement("span");
        projectLabel.className = "row-project";
        projectLabel.textContent = "项目 · " + project;
        heading.append(projectLabel);
      }
      const steps = document.createElement("div");
      const stacked = entries.length > 1;
      const hasDue = entries.some(entry => entry.kind === "due");
      steps.className = stacked ? "timeline-steps stacked" : "timeline-steps";
      for (const entry of entries) {
        const { rule, time, kind } = entry;
        const done = rule && isDone(task, rule, time);
        const step = document.createElement("div");
        step.className = "timeline-step step-" + kind;
        step.append(eventLabel(kind, done));
        if (time != null && (stacked || kind !== "due")) {
          const when = document.createElement("span");
          when.className = "timeline-step-time";
          when.textContent = eventTime(entry);
          step.append(when);
        }
        if (rule) step.append(completionButton(entry, completeOccurrence));
        steps.append(step);
      }
      const aside = taskAside(task, hasDue, stacked && hasDue);
      if (task.steps?.length) {
        const progress = stacked && (hasDue || task.deadline == null) ? aside : steps;
        progress.append(stepCount(task));
      }
      const body = document.createElement("div");
      body.className = "row-text";
      body.append(heading, steps);
      item.append(body, aside);
      item.addEventListener("click", (event) => {
        if (!event.target.closest(".occurrence-action")) openTask(task.id);
      });
      return item;
    });
  }

  function rows(events, { openTask, completeOccurrence }) {
    return events.map((entry) => {
      const { task, rule, time, kind } = entry;
      const done = rule ? isDone(task, rule, time) : task.completed;
      const item = document.createElement("li");
      item.className = rule ? "day-event has-action" : "day-event";
      const row = document.createElement("button");
      row.className = "task-row agenda-row";
      row.type = "button";
      const body = document.createElement("span");
      body.className = "row-text";
      const name = document.createElement("span");
      name.className = "row-title";
      name.textContent = task.title;
      const meta = document.createElement("span");
      meta.className = "row-deadline";
      meta.textContent = eventTime(entry) + (done ? " · 已完成" : "") + (entry.ongoing ? " · 进行中" : "");
      body.append(name, meta);
      row.append(body, eventLabel(kind, done));
      row.addEventListener("click", () => openTask(task.id));
      item.append(row);
      if (rule) item.append(completionButton(entry, completeOccurrence));
      return item;
    });
  }

  function mount({ openTask, newTask, completeOccurrence }) {
    const dates = byId("agenda-dates");
    const list = byId("agenda-events");
    const prev = byId("agenda-prev");
    const next = byId("agenda-next");
    let selected = localDay(new Date());
    let tasks = [];

    function renderDay(dayEvents) {
      const [year, month, day] = selected.split("-").map(Number);
      byId("agenda-day-label").textContent = dayLabel(year, month, day);
      byId("agenda-empty").hidden = dayEvents.length > 0;
      list.replaceChildren(...rows(dayEvents, { openTask, completeOccurrence }));
    }

    function render(current = tasks) {
      tasks = current;
      const [year, month] = selected.split("-").map(Number);
      const today = localDay(new Date());
      const days = monthDays(year, month);
      const byDay = forDays(tasks, days.filter(Boolean).map((day) => dateKey(year, month, day)));
      byId("agenda-month-label").textContent = year + "年" + month + "月";
      prev.disabled = year === 1 && month === 1;
      next.disabled = year === 9999 && month === 12;
      dates.replaceChildren(...days.map((day) => {
        if (!day) return document.createElement("span");
        const key = dateKey(year, month, day);
        const events = byDay.get(key) ?? [];
        const counts = { due: 0, plan: 0, instant: 0, repeat: 0, active: 0, start: 0 };
        for (const event of events) {
          counts[event.kind]++;
          if (event.ongoing) counts.active++;
        }
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = String(day);
        button.setAttribute("aria-pressed", String(key === selected));
        button.setAttribute("aria-label", dayLabel(year, month, day)
          + (counts.due ? "，" + counts.due + " 项截止" : "") + (counts.plan ? "，" + counts.plan + " 项待做" : "")
          + (counts.instant ? "，" + counts.instant + " 项定时提醒" : "")
          + (counts.start ? "，" + counts.start + " 项开始" : "")
          + (counts.active ? "，" + counts.active + " 项进行中" : "")
          + (counts.repeat ? "，" + counts.repeat + " 项循环提醒" : ""));
        if (key === today) button.setAttribute("aria-current", "date");
        button.classList.toggle("has-due", counts.due > 0);
        const marks = document.createElement("span");
        marks.className = "day-marks";
        marks.setAttribute("aria-hidden", "true");
        counts.active += counts.start;
        for (const kind of ["due", "plan", "instant", "repeat", "active"]) {
          if (!counts[kind]) continue;
          const mark = document.createElement("span");
          mark.className = kind + "-mark";
          marks.append(mark);
        }
        button.append(marks);
        button.addEventListener("click", () => {
          selected = key;
          dates.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
          button.setAttribute("aria-pressed", "true");
          renderDay(events);
        });
        return button;
      }));
      renderDay(byDay.get(selected) ?? []);
    }

    function browse(step) {
      const [year, month] = selected.split("-").map(Number);
      const date = utcDay(year, month + step, 1);
      selected = dateKey(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
      render();
    }

    prev.addEventListener("click", () => browse(-1));
    next.addEventListener("click", () => browse(1));
    byId("agenda-today").addEventListener("click", () => {
      selected = localDay(new Date());
      render();
    });
    byId("agenda-new").addEventListener("click", () => newTask(selected));
    return { render };
  }

  window.kelianAgenda = { mount, upcoming, timelineRows, taskAside, stepCount };
})();
