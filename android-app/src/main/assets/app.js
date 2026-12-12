(() => {
  const byId = (id) => document.getElementById(id);
  const bridge = window.KelianNative;
  const statuses = { PENDING: "待完成", NOT_STARTED: "未开始", IN_PROGRESS: "进行中", OVERDUE: "已逾期", COMPLETED: "已完成" };
  const stamp = new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const fullStamp = new Intl.DateTimeFormat("zh-CN", {
    year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  });
  const dayStamp = new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", weekday: "long" });
  const greetingDay = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit"
  });
  const screenIds = ["list", "projects", "project", "project-form", "agenda", "someday", "someday-detail", "detail", "form", "calendar", "review"];
  const tabs = new Map([["list", "home"], ["projects", "projects"], ["agenda", "agenda"], ["someday", "someday"]]);
  const form = byId("task-form");
  const photos = window.northTockPhotos;
  const taskPhotos = photos.editor(byId("task-photo-fields"));
  const projectForm = byId("project-form");
  const datePicker = window.kelianDatePicker.mount(form, fullStamp);
  const repeat = window.kelianRepeat.mount(completeOccurrence);
  const choiceSheet = window.kelianChoices.mount();
  const projectChoice = choiceSheet.bind(byId("project-choice"), "所属项目");
  const calendarChoice = choiceSheet.bind(byId("calendar-choice"), "接收日历");
  const sortChoice = choiceSheet.bind(byId("task-sort"), "任务排序", () => {
    if (filter === "timeline") filter = "all";
    renderHomeTasks();
  });
  const homeFilter = window.kelianChoices.dropdown(byId("home-filter"), (value) => {
    filter = value;
    renderHomeTasks();
  });
  sortChoice.set([
    { id: "due-first", name: "截止时间从早到晚" },
    { id: "due-last", name: "截止时间从晚到早" },
    { id: "urgency", name: "紧急程度从高到低" },
    { id: "difficulty", name: "难度从高到低" },
    { id: "newest", name: "最近新建优先" }
  ]);
  const agenda = window.kelianAgenda.mount({
    openTask,
    completeOccurrence,
    newTask: (day) => action(() => route("#plan/" + day))
  });
  const deletion = byId("delete-dialog");
  const someday = window.northTockSomeday.mount({ call, showFeedback,
    openDetail: (id) => action(() => route("#someday-item/" + id)),
    confirmDelete: (title) => {
      setText("delete-title", "删除「" + title + "」？");
      setText("delete-description", "这条随手记将被删除。");
      deletion.showModal();
    }
  });
  const editModeButton = byId("edit");
  const detailFields = [
    ["task-title-field", "task-edit-title-slot"],
    ["project-choice", "task-edit-project-slot"],
    ["steps-edit", "steps-edit-slot"],
    ["task-time-fields", "task-edit-times-slot"],
    ["task-repeat-fields", "task-edit-repeat-slot"],
    ["task-description-field", "task-edit-description-slot"],
    ["task-photo-fields", "task-edit-description-slot"],
    ["task-remark-field", "task-edit-notes-slot"],
    ["task-ratings-fields", "task-edit-ratings-slot"]
  ].map(([fieldId, destinationId]) => {
    const field = byId(fieldId);
    const origin = document.createComment("Task form location for " + fieldId);
    field.before(origin);
    return { field, origin, destination: byId(destinationId) };
  });
  const durationInputs = ["days", "hours", "minutes"].map(unit => byId("duration-" + unit));
  const durationError = byId("duration-error");
  const greetings = [];
  const calendarResults = new Map();
  let calendarAttempt = 0;
  let tasks = [];
  let projects = [];
  let taskSnapshot = "";
  let lastDay;
  let filter = "timeline";
  let durationEdited = false;
  let updatingDeadline = false;
  let editingTask = false;
  let screen = "list";
  let activeId = 0;
  let activeProject;
  let sourceNote;
  const planner = window.northPlanner.mount({
    call, action, openTask,
    edit: () => setTaskEditing(true),
    changeSteps(id, steps) {
      call("checklist", id, JSON.stringify(steps));
      refreshTasks();
      planner.detail(tasks.find(t => t.id === id));
    },
    postpone(id, field, oldTime, newTime, exact) {
      const attempt = ++calendarAttempt;
      call("postpone", id, field, oldTime, newTime, exact, attempt);
      calendarResults.set(id, { attempt, status: "syncing" });
      refreshTasks();
      renderDetail(tasks.find(t => t.id === id));
      showFeedback("已延至 " + fullStamp.format(newTime));
    }
  });
  let calendarState;
  let pendingFeedback;
  let feedbackTimer;

  function showFeedback(message = "", error = false) {
    const target = byId("feedback");
    window.clearTimeout(feedbackTimer);
    target.textContent = message;
    target.classList.toggle("error", error);
    target.hidden = !message;
    if (error) target.scrollIntoView({ block: "nearest" });
    else if (message) feedbackTimer = window.setTimeout(() => { target.hidden = true; }, 3200);
  }

  function call(method, ...args) {
    if (!bridge) throw new Error("请在安卓应用中打开 NorthTock。");
    const result = JSON.parse(bridge[method](...args));
    if (!result.ok) throw new Error(result.message);
    return result.data;
  }

  function action(operation) {
    try {
      operation();
    } catch (error) {
      showFeedback(error.message, true);
    }
  }

  function openTask(id) {
    action(() => route("#task/" + id));
  }

  function completeOccurrence(entry, done) {
    action(() => {
      const { task, rule, time } = entry;
      const focused = document.activeElement?.dataset.occurrence === window.kelianRepeat.occurrenceKey(entry);
      call("completeOccurrence", task.id, rule.id, rule.anchor, time, done);
      refreshTasks();
      if (screen === "list") renderList();
      else if (screen === "agenda") agenda.render(tasks);
      else if (screen === "detail") renderDetail(tasks.find((item) => item.id === activeId));
      if (focused) {
        const key = window.kelianRepeat.occurrenceKey(entry);
        document.querySelector('#' + screen + '-screen [data-occurrence="' + key + '"]')?.focus({ preventScroll: true });
      }
    });
  }

  function dateForGreeting(epoch) {
    const date = Object.fromEntries(greetingDay.formatToParts(epoch).map(({ type, value }) => [type, value]));
    return `${date.year}-${date.month}-${date.day}`;
  }

  function refreshTasks() {
    const latest = call("tasks");
    const fingerprint = JSON.stringify(latest);
    const today = new Date().toDateString();
    if (fingerprint === taskSnapshot && today === lastDay) return false;
    tasks = latest;
    taskSnapshot = fingerprint;
    lastDay = today;
    greetings.splice(0, greetings.length, ...tasks.filter((task) => task.deadline != null).map((task) => ({
      status: task.status, deadline: dateForGreeting(task.deadline)
    })));
    updateGreeting();
    return true;
  }

  function setText(id, value) {
    byId(id).textContent = value;
  }

  function setPill(pill, status) {
    pill.className = `pill ${status.toLowerCase()}`;
    pill.textContent = statuses[status];
  }

  function span(className, value) {
    const node = document.createElement("span");
    node.className = className;
    node.textContent = value;
    return node;
  }

  function renderList() {
    const today = Object.fromEntries(dayStamp.formatToParts(new Date()).map(({ type, value }) => [type, value]));
    setText("today", `${today.month}月${today.day}日`);
    setText("weekday", today.weekday);
    const pending = tasks.filter((task) => !task.completed);
    const overdue = pending.filter((task) => task.status === "OVERDUE").length;
    setText("pending-count", pending.length);
    setText("overdue-count", overdue);
    byId("overdue-metric").classList.toggle("has-overdue", overdue > 0);
    updateCoast();
    renderHomeTasks();
  }

  function renderTimeline(pending, searching) {
    const { localDay } = window.kelianDatePicker;
    const { upcoming, timelineRows } = window.kelianAgenda;
    const today = new Date();
    const tomorrow = new Date(today);
    tomorrow.setHours(0, 0, 0, 0);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const todayKey = localDay(today);
    const tomorrowKey = localDay(tomorrow);
    const scheduled = new Set();
    byId("timeline-days").replaceChildren(...upcoming(pending, todayKey, tomorrow.getTime()).map(([key, events]) => {
      const day = document.createElement("section");
      day.className = "timeline-day";
      const heading = document.createElement("h3");
      const date = document.createElement("time");
      date.dateTime = key;
      const [year, month, number] = key.split("-").map(Number);
      const relative = key === todayKey ? "今天" : key === tomorrowKey ? "明天" : "";
      if (key === todayKey) date.setAttribute("aria-current", "date");
      const shortDate = (year === today.getFullYear() ? "" : year + "年") + month + "月" + number + "日";
      date.textContent = relative || shortDate;
      const weekday = "周" + "日一二三四五六"[new Date(key + "T12:00").getDay()];
      if (key !== todayKey) date.append(span("day-caption", relative ? shortDate : weekday));
      if (events.length) heading.append(span("day-count", new Set(events.map(e => e.task.id)).size + " 项"));
      heading.prepend(date);
      day.append(heading);
      if (events.length) {
        for (const { task } of events) scheduled.add(task.id);
        const list = document.createElement("ul");
        list.className = "task-list";
        list.append(...timelineRows(events, { openTask, completeOccurrence, projectName }));
        day.append(list);
      } else {
        const empty = document.createElement("p");
        empty.className = "timeline-empty";
        empty.textContent = searching ? (pending.length ? "今天没有匹配的安排。" : "没有找到符合条件的待完成任务。")
          : "今天没有安排。";
        day.append(empty);
      }
      return day;
    }));
    const overdue = pending.filter((task) => task.status === "OVERDUE" && localDay(new Date(task.deadline)) < todayKey);
    const unscheduled = pending.filter((task) => !scheduled.has(task.id) && task.status !== "OVERDUE");
    for (const [group, items] of [["overdue", overdue], ["unscheduled", unscheduled]]) {
      byId("timeline-" + group).hidden = items.length === 0;
      byId("timeline-" + group + "-tasks").replaceChildren(...taskRows(items));
    }
  }

  const searchText = (value) => value.normalize("NFKC").toLocaleLowerCase().trim();

  function projectName(task) {
    return projects.find((project) => project.id === task.project_id)?.name;
  }

  function compareDeadline(a, b, direction = 1) {
    if (a.deadline == null || b.deadline == null) return (a.deadline == null) - (b.deadline == null);
    return direction * (a.deadline - b.deadline);
  }

  function compareTasks(a, b) {
    switch (sortChoice.value) {
      case "due-last": return compareDeadline(a, b, -1) || a.id - b.id;
      case "urgency": return b.urgency - a.urgency || compareDeadline(a, b) || a.id - b.id;
      case "difficulty": return b.difficulty - a.difficulty || compareDeadline(a, b) || a.id - b.id;
      case "newest": return b.id - a.id;
      default: return compareDeadline(a, b) || a.id - b.id;
    }
  }

  function renderHomeTasks() {
    const timeline = filter === "timeline";
    byId("pending-metric").setAttribute("aria-pressed", String(filter === "open"));
    byId("overdue-metric").setAttribute("aria-pressed", String(filter === "overdue"));
    const filtered = tasks.filter((task) => filter === "overdue"
      ? !task.completed && task.status === "OVERDUE"
      : filter === "all" || task.completed === (filter === "done"));
    const terms = searchText(byId("task-search").value).split(/\s+/).filter(Boolean);
    const visible = terms.length ? filtered.filter((task) => {
      const text = searchText([task.title, task.description, projectName(task)].filter(Boolean).join(" "));
      return terms.every((term) => text.includes(term));
    }) : filtered;
    homeFilter.set(filter);
    byId("home-timeline").hidden = !timeline;
    byId("home-task-list").hidden = timeline;
    if (timeline) {
      renderTimeline(visible, terms.length > 0);
      return;
    }
    byId("task-list").replaceChildren(...taskRows(visible.sort(compareTasks)));
    const empty = byId("empty-tasks");
    empty.hidden = visible.length > 0;
    empty.textContent = terms.length ? "没有找到符合条件的任务。"
      : filter === "overdue" ? "没有逾期的任务。"
      : filter === "open" ? "目前没有待完成的任务。" : filter === "done" ? "还没有已完成的任务。" : "还没有任务。";
  }

  function showSearch(open) {
    byId("task-search-panel").hidden = !open;
    byId("open-task-search").setAttribute("aria-expanded", String(open));
    const input = byId("task-search");
    if (open) input.focus();
    else {
      input.value = "";
      renderHomeTasks();
      byId("open-task-search").focus({ preventScroll: true });
    }
  }

  function taskRows(visible, showProject = true) {
    return visible.map((task) => {
      const item = document.createElement("li");
      const row = document.createElement("button");
      row.className = "task-row";
      row.type = "button";
      row.dataset.task = task.id;
      const project = showProject && projectName(task);
      const schedule = task.deadline != null ? ""
        : task.instant_time != null ? "定时 " + stamp.format(task.instant_time)
        : task.plan_time != null ? "待做 " + window.kelianDatePicker.formatPlan(task.plan_time, task.plan_precision)
        : task.start_time != null ? "开始 " + stamp.format(task.start_time) : "";
      const meta = span("row-deadline", schedule);
      meta.hidden = !meta.textContent;
      const title = span("row-title", task.title);
      const body = span("row-text", "");
      if (project) {
        const heading = span("row-heading", "");
        const label = span("row-project", "项目 · " + project);
        label.title = project;
        heading.append(title, label);
        body.append(heading);
      } else body.append(title);
      const pill = span("pill", "");
      setPill(pill, task.status);
      const status = span("task-status", "");
      status.append(pill, meta);
      if (task.steps?.length) status.append(window.kelianAgenda.stepCount(task));
      body.append(status);
      row.append(body, window.kelianAgenda.taskAside(task));
      item.append(row);
      return item;
    });
  }

  function projectTasks(project) {
    return tasks.filter((task) => task.project_id === project.id);
  }

  function renderProjects() {
    const rows = (archived) => projects.filter((project) => project.archived === archived).map((project) => {
      const assigned = projectTasks(project);
      const done = assigned.filter((task) => task.completed).length;
      const item = document.createElement("li");
      const row = document.createElement("button");
      row.type = "button";
      row.className = "task-row";
      const body = span("row-text", "");
      body.append(span("row-title", project.name));
      if (project.description) body.append(span("project-row-description", project.description));
      if (assigned.length) {
        const bar = document.createElement("progress");
        bar.max = assigned.length;
        bar.value = done;
        bar.setAttribute("aria-label", "完成进度");
        body.append(bar);
      }
      row.append(body, span("pill", assigned.length ? done + " / " + assigned.length : "暂无任务"));
      row.addEventListener("click", () => action(() => route("#project/" + project.id)));
      item.append(row);
      return item;
    });
    byId("project-list").replaceChildren(...rows(false));
    byId("archived-project-list").replaceChildren(...rows(true));
    byId("projects-empty").hidden = projects.some((project) => !project.archived);
    byId("archived-projects").hidden = !projects.some((project) => project.archived);
  }

  function renderProject(project) {
    const assigned = projectTasks(project);
    const completed = assigned.filter((task) => task.completed).length;
    const next = assigned.find((task) => !task.completed && task.deadline != null);
    setText("project-title", project.name);
    setText("project-description", project.description);
    byId("project-description").hidden = !project.description;
    byId("project-archived").hidden = !project.archived;
    setText("project-count", "已完成 " + completed + " / " + assigned.length);
    const progress = byId("project-progress");
    progress.max = assigned.length || 1;
    progress.value = completed;
    byId("project-next").hidden = !next;
    setText("project-next", next ? "下一项截止 " + stamp.format(next.deadline) + " · " + next.title : "");
    byId("project-tasks").replaceChildren(...taskRows(assigned, false));
    byId("project-tasks-empty").hidden = assigned.length > 0;
    textOrEmpty("project-note", project.note, "还没有项目笔记。");
    setText("archive-project", project.archived ? "恢复项目" : "归档项目");
    byId("new-project-task").hidden = project.archived;
  }

  function renderProjectForm(project) {
    setText("project-form-title", project ? "编辑项目" : "新建项目");
    for (const name of ["name", "description", "note"]) projectForm.elements[name].value = project?.[name] ?? "";
  }

  function textOrEmpty(id, value, empty) {
    const target = byId(id);
    target.textContent = value || empty;
    target.classList.toggle("muted", !value);
  }

  function setDetailTime(id, millis) {
    const time = byId(id);
    time.parentElement.hidden = millis == null;
    if (millis == null) return;
    time.dateTime = new Date(millis).toISOString();
    time.textContent = fullStamp.format(millis);
  }

  function renderDetail(task) {
    planner.detail(task);
    setText("detail-title", task.title);
    const project = projects.find((item) => item.id === task.project_id);
    setText("detail-project", project?.name ?? "");
    byId("detail-project").hidden = !project;
    setPill(byId("detail-status"), task.status);
    setDetailTime("detail-start", task.start_time);
    setDetailTime("detail-deadline", task.deadline);
    setDetailTime("detail-instant", task.instant_time);
    setDetailTime("detail-plan", task.plan_time);
    byId("detail-day-reminder").hidden = task.deadline == null || !task.remind_day_before || task.completed || task.status === "OVERDUE";
    repeat.detail(task);
    if (task.plan_time != null && task.plan_precision !== "time") {
      setText("detail-plan", window.kelianDatePicker.formatPlan(task.plan_time, task.plan_precision));
    }
    byId("schedule").hidden = !editingTask && [task.start_time, task.deadline, task.plan_time, task.instant_time].every((time) => time == null);
    byId("schedule").classList.toggle("overdue", task.status === "OVERDUE");
    if (editingTask) byId("detail-repeat").hidden = false;
    textOrEmpty("detail-description", task.description, "还没有填写任务内容。");
    photos.render(byId("task-detail-photos"), task.photos);
    setText("detail-remark", task.remark);
    byId("detail-notes").hidden = !editingTask && !task.remark;
    setText("detail-difficulty", `${task.difficulty} / 5 星`);
    setText("detail-urgency", `${task.urgency} / 5 星`);
    setText("complete", task.completed ? "撤销完成" : "标记完成");
    byId("complete").classList.toggle("primary", !task.completed);
    byId("complete").classList.toggle("secondary", task.completed);
    renderTaskCalendarResult(task);
  }

  function placeTaskFields(editing) {
    editingTask = editing;
    const controls = "input, textarea, select, button";
    for (const { field, origin, destination } of detailFields) {
      if (editing) {
        if (field.matches(controls)) field.setAttribute("form", form.id);
        for (const control of field.querySelectorAll(controls)) control.setAttribute("form", form.id);
        destination.append(field);
      } else {
        origin.after(field);
      }
    }
    byId("detail-screen").classList.toggle("is-editing", editing);
    editModeButton.textContent = editing ? "取消" : "编辑";
    editModeButton.setAttribute("aria-pressed", String(editing));
  }

  function setTaskEditing(editing) {
    const task = tasks.find((entry) => entry.id === activeId);
    if (!task || screen !== "detail" || editingTask === editing) return;
    placeTaskFields(editing);
    if (editing) renderForm(task);
    renderDetail(task);
  }

  function renderTaskCalendarResult(task) {
    const banner = byId("task-calendar-result");
    const next = byId("task-calendar-next");
    const result = calendarResults.get(task.id);
    banner.hidden = editingTask || !result;
    if (!result) return;

    const syncSucceeded = result.status === "synced";
    const repeatEnabled = Boolean(task.repeat_schedule?.enabled);
    const hasTimes = repeatEnabled || [task.deadline, task.plan_time, task.instant_time].some((time) => time != null);
    const now = Date.now();
    const advance = 30 * 60_000;
    const hasFutureReminder = repeatEnabled || task.instant_time > now || task.deadline > now + advance || task.plan_time > now + advance;
    const needsTime = !task.completed && !hasTimes && (syncSucceeded || result.status === "setup");
    const needsSettings = !needsTime && ["failed", "setup"].includes(result.status);
    let message;
    banner.dataset.state = "neutral";
    next.hidden = true;
    if (result.status === "syncing") {
      message = "任务已保存，正在更新系统日历…";
    } else if (needsTime) {
      message = syncSucceeded ? "已检查系统日历，此任务未设置提醒时间。" : "任务已保存，未设置提醒时间。";
      next.hidden = false;
      next.dataset.open = "edit";
      next.textContent = "添加时间";
    } else if (needsSettings) {
      message = "任务已保存，日历未更新。" + result.message;
      banner.dataset.state = "error";
      next.hidden = false;
      next.dataset.open = "calendar";
      next.textContent = "提醒设置";
    } else if (task.completed) {
      message = "已更新系统日历，已完成的任务没有提醒。";
      banner.dataset.state = "success";
    } else if (!hasFutureReminder) {
      message = "已更新系统日历，所设提醒时间已过。";
    } else {
      message = result.message;
      banner.dataset.state = "success";
    }
    setText("task-calendar-message", message);
  }

  function retryTaskCalendar(task) {
    const attempt = ++calendarAttempt;
    calendarResults.set(task.id, { attempt, status: "syncing" });
    renderTaskCalendarResult(task);
    bridge.retryTaskCalendar(task.id, attempt);
  }

  function renderForm(task, project, plannedDay) {
    const plannedStart = plannedDay ? new Date(plannedDay + "T09:00").getTime() : null;
    planner.initSteps(task);
    setText("form-title", sourceNote ? "随手记转任务" : task ? "编辑任务" : "新建任务");
    if (sourceNote) task = {title:sourceNote.title, description:sourceNote.note, photos:sourceNote.photos};
    byId("task-options").open = false;
    taskPhotos.set(task?.photos);
    form.elements.remind_day_before.checked = Boolean(task?.remind_day_before);
    repeat.render(task?.repeat_schedule);
    for (const name of ["title", "description", "remark"]) form.elements[name].value = task?.[name] ?? "";
    for (const name of ["difficulty", "urgency"]) form.elements[name].value = String(task?.[name] ?? 3);
    updateRatings();
    durationEdited = false;
    datePicker.set("start_time", task?.start_time);
    datePicker.set("deadline", task?.deadline);
    datePicker.set("instant_time", task?.instant_time);
    datePicker.set("plan_time", task?.plan_time ?? plannedStart, task?.plan_precision || "day");
    const projectId = task?.project_id ?? project?.id ?? 0;
    const choices = projects.filter((item) => !item.archived || item.id === projectId).map((item) =>
      ({ id: item.id, name: item.name, note: item.archived ? "已归档" : "" }));
    projectChoice.set([{ id: 0, name: "独立任务" }, ...choices], projectId);
  }

  function renderCalendar() {
    calendarState = call("calendar");
    const { permission, selected, enabled, message } = calendarState;
    const calendars = calendarState.calendars.map((item) => ({ ...item,
      name: item.name.replace(/^calendar_displayname_xiaomi(?=$| · )/, "小米日历") }));
    const selectedCalendar = calendars.find((item) => item.id === selected);
    const active = enabled && permission && Boolean(selectedCalendar);
    const indicator = byId("calendar-state");
    indicator.textContent = active ? "已开启" : "未开启";
    indicator.classList.toggle("completed", active);
    byId("calendar-permission").hidden = permission;
    byId("calendar-choice").hidden = !permission || !calendars.length || Boolean(selectedCalendar);
    byId("calendar-target").hidden = !permission || !selectedCalendar;
    setText("calendar-target-name", selectedCalendar?.name ?? "");
    byId("calendar-enable").hidden = !permission || !calendars.length || (enabled && Boolean(selectedCalendar));
    byId("calendar-actions").hidden = !enabled;
    byId("calendar-now").disabled = !permission || !selectedCalendar;
    calendarChoice.set(calendars, selectedCalendar?.id ?? calendarChoice.value);
    setText("calendar-status", !permission ? "使用前请授予日历权限。" : !calendars.length ? "系统中没有可写日历，请在手机日历中添加一个。"
      : message || (enabled ? "已开启。任务更新后会写入日历。" : "请选择接收提醒的日历。"));
  }

  function route(hash) {
    if (location.hash === hash) return;
    history.pushState({ from: location.hash }, "", hash);
    renderRoute();
  }

  function back() {
    if (photos.close() || planner.close()) return true;
    if (datePicker.close() || repeat.close() || choiceSheet.close() || homeFilter.close()) return true;
    if (deletion.open) {
      deletion.close();
      return true;
    }
    if (someday.close()) return true;
    if (editingTask) {
      setTaskEditing(false);
      return true;
    }
    if (screen === "list") {
      if (byId("task-search-panel").hidden) return false;
      showSearch(false);
      return true;
    }
    if (typeof history.state?.from === "string") history.back();
    else {
      history.replaceState(null, "", screen === "someday-detail" ? "#someday" : "#home");
      renderRoute();
    }
    return true;
  }

  function renderRoute() {
    const fromCalendar = screen === "calendar";
    planner.close();
    datePicker.close();
    repeat.close();
    choiceSheet.close();
    photos.close();
    homeFilter.close();
    if (deletion.open) deletion.close();
    someday.close();
    if (editingTask) placeTaskFields(false);
    projects = call("projects");
    refreshTasks();
    const match = /^#(task|edit)\/(\d+)$/.exec(location.hash);
    const task = match && tasks.find((entry) => entry.id === Number(match[2]));
    const projectRoute = /^#(project|edit-project|new)\/(\d+)$/.exec(location.hash);
    const project = projectRoute && projects.find((entry) => entry.id === Number(projectRoute[2]));
    const plannedDay = /^#plan\/(\d{4}-\d{2}-\d{2})$/.exec(location.hash)?.[1];
    const somedayId = /^#someday-item\/(\d+)$/.exec(location.hash)?.[1];
    const somedayItem = somedayId && someday.find(Number(somedayId));
    const noteId = /^#from-note\/(\d+)$/.exec(location.hash)?.[1];
    sourceNote = noteId ? someday.find(Number(noteId)) : null;
    activeId = task ? task.id : 0;
    activeProject = project;
    switch (location.hash) {
      case "#projects": screen = "projects"; break;
      case "#agenda": screen = "agenda"; break;
      case "#someday": screen = "someday"; break;
      case "#review": screen = "review"; break;
      case "#calendar": screen = "calendar"; break;
      case "#new-project": screen = "project-form"; break;
      case "#new": screen = "form"; break;
      default:
        if (somedayId) screen = somedayItem ? "someday-detail" : "someday";
        else if (task) screen = "detail";
        else if (project) screen = { project: "project", "edit-project": "project-form", new: "form" }[projectRoute[1]];
        else screen = plannedDay || sourceNote ? "form" : "list";
    }
    for (const id of screenIds) byId(`${id}-screen`).hidden = screen !== id;
    const tab = tabs.get(screen);
    byId("back").hidden = Boolean(tab);
    byId("review-link").hidden = !tab;
    byId("calendar-link").hidden = ["calendar", "form", "project-form", "someday-detail"].includes(screen);
    byId("bottom-nav").hidden = !tab;
    document.body.classList.toggle("with-tabs", Boolean(tab));
    for (const button of byId("bottom-nav").querySelectorAll("[data-tab]")) {
      if (button.dataset.tab === tab) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }
    showFeedback(pendingFeedback);
    pendingFeedback = undefined;
    if (screen === "detail") {
      renderDetail(task);
      if (match[1] === "edit") {
        history.replaceState(history.state, "", "#task/" + task.id);
        setTaskEditing(true);
      }
      if (fromCalendar && ["failed", "setup"].includes(calendarResults.get(task.id)?.status)) retryTaskCalendar(task);
    }
    else if (screen === "form") renderForm(task, project, plannedDay);
    else if (screen === "review") planner.review(tasks);
    else if (screen === "calendar") renderCalendar();
    else if (screen === "agenda") agenda.render(tasks);
    else if (screen === "someday") someday.refresh();
    else if (screen === "someday-detail") {
      someday.renderDetail(somedayItem);
      const linked = tasks.find(t => t.source_note === somedayItem.id);
      setText("convert-note", linked ? "查看关联任务 ›" : "转为任务");
      setText("note-status", linked ? linked.title : "保留原随手记和照片");
      byId("convert-note").onclick = () => action(() => {
        if (!byId("someday-form-actions").hidden) {
          showFeedback("请先保存随手记的修改。", true);
          return;
        }
        route(linked ? "#task/" + linked.id : "#from-note/" + somedayItem.id);
      });
    }
    else if (screen === "projects") renderProjects();
    else if (screen === "project") renderProject(project);
    else if (screen === "project-form") renderProjectForm(project);
    else renderList();
    window.scrollTo(0, 0);
  }

  window.openWidgetRoute = hash => {
    if (!/^#(task\/\d+|home|agenda|new)$/.test(hash)) return;
    if (editingTask || ["form", "project-form", "someday-detail"].includes(screen) || document.querySelector("dialog[open]")) {
      showFeedback("请先保存或退出当前编辑，再从小组件打开任务。", true);
      return;
    }
    if (location.hash === hash) return;
    action(() => route(hash));
  };
  window.kelianBack = back;
  window.kelianCalendarChanged = () => {
    if (screen === "calendar") action(renderCalendar);
  };
  window.kelianTaskCalendarResult = (id, attempt, status, message) => {
    if (calendarResults.get(id)?.attempt !== attempt) return;
    calendarResults.set(id, { attempt, status, message });
    if (screen === "detail" && activeId === id) renderTaskCalendarResult(tasks.find((task) => task.id === id));
  };
  const updateGreeting = window.courseLinkGreeting.mount(byId("greeting"), "", greetings);
  for (const field of form.querySelectorAll("[data-rating]")) {
    const title = field.querySelector("legend").textContent;
    const controls = field.querySelector(".rating-choices");
    for (const value of [1, 2, 3, 4, 5]) {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "radio";
      input.name = field.dataset.rating;
      input.value = value;
      input.setAttribute("aria-label", `${title} ${value} 星`);
      const caption = span("rating-value", "★");
      caption.setAttribute("aria-hidden", "true");
      label.append(input, caption);
      controls.append(label);
    }
    field.addEventListener("change", updateRatings);
  }
  function updateRatings() {
    for (const field of byId("task-ratings-fields").querySelectorAll("[data-rating]")) {
      const value = Number(form.elements[field.dataset.rating].value);
      for (const input of field.querySelectorAll("input")) {
        input.parentElement.classList.toggle("filled", Number(input.value) <= value);
      }
    }
  }
  window.addEventListener("popstate", () => action(renderRoute));
  byId("back").addEventListener("click", back);
  byId("home").addEventListener("click", () => {
    if (screen === "list") window.scrollTo(0, 0);
    else action(() => {
      history.replaceState(null, "", "#home");
      renderRoute();
    });
  });
  for (const [id, view] of [["pending-metric", "open"], ["overdue-metric", "overdue"]]) {
    byId(id).addEventListener("click", () => {
      filter = filter === view ? "timeline" : view;
      renderHomeTasks();
    });
  }
  byId("new-task").addEventListener("click", () => action(() => route("#new")));
  byId("show-note").onclick = () => action(() => {
    const id = tasks.find(t => t.id === activeId)?.source_note;
    if (id) route("#someday-item/" + id);
  });
  byId("review-link").onclick = () => action(() => route("#review"));
  byId("calendar-link").addEventListener("click", () => action(() => route("#calendar")));
  byId("task-calendar-next").addEventListener("click", (event) => action(() => {
    if (event.currentTarget.dataset.open === "edit") {
      setTaskEditing(true);
      byId("schedule").scrollIntoView({ block: "start" });
    } else route("#calendar");
  }));
  byId("bottom-nav").addEventListener("click", (event) => {
    const tab = event.target.closest("[data-tab]")?.dataset.tab;
    if (!tab || tab === tabs.get(screen)) return;
    action(() => {
      history.replaceState(null, "", "#" + tab);
      renderRoute();
    });
  });
  byId("new-project").addEventListener("click", () => action(() => route("#new-project")));
  byId("new-project-task").addEventListener("click", () => action(() => route("#new/" + activeProject.id)));
  byId("edit-project").addEventListener("click", () => action(() => route("#edit-project/" + activeProject.id)));
  byId("archive-project").addEventListener("click", () => action(() => {
    const archived = !activeProject.archived;
    call("archiveProject", activeProject.id, archived);
    pendingFeedback = archived ? "项目已归档。" : "项目已恢复。";
    renderRoute();
  }));
  byId("delete-project").addEventListener("click", () => {
    setText("delete-title", "删除「" + activeProject.name + "」？");
    setText("delete-description", "项目简介和笔记会一起删除。项目里的任务会保留在首页，成为独立任务。");
    deletion.showModal();
  });
  projectForm.addEventListener("submit", (event) => {
    event.preventDefault();
    action(() => {
      const input = Object.fromEntries(new FormData(projectForm));
      const id = call("saveProject", JSON.stringify({ ...input, id: activeProject?.id ?? 0 }));
      pendingFeedback = "项目已保存。";
      if (history.state?.from === "#project/" + id) history.back();
      else {
        history.replaceState(history.state, "", "#project/" + id);
        renderRoute();
      }
    });
  });
  byId("open-task-search").addEventListener("click", () => showSearch(byId("task-search-panel").hidden));
  byId("close-task-search").addEventListener("click", () => showSearch(false));
  byId("task-search").addEventListener("input", renderHomeTasks);
  for (const list of [byId("task-list"), byId("timeline-overdue-tasks"), byId("timeline-unscheduled-tasks"), byId("project-tasks")]) {
    list.addEventListener("click", (event) => {
      const row = event.target.closest("[data-task]");
      if (row) openTask(row.dataset.task);
    });
  }
  editModeButton.addEventListener("click", () => action(() => setTaskEditing(!editingTask)));
  byId("repeat-series-toggle").addEventListener("click", () => action(() => {
    const task = tasks.find((entry) => entry.id === activeId);
    const enabled = !task.repeat_schedule.enabled;
    call("enableRepeat", task.id, enabled);
    calendarResults.delete(task.id);
    refreshTasks();
    renderDetail(tasks.find((entry) => entry.id === activeId));
    showFeedback(enabled ? "已恢复循环。" : "循环已结束。");
  }));
  byId("complete").addEventListener("click", () => action(() => {
    const task = tasks.find((entry) => entry.id === activeId);
    call("complete", task.id, !task.completed);
    calendarResults.delete(task.id);
    refreshTasks();
    renderDetail(tasks.find((entry) => entry.id === activeId));
    showFeedback(task.completed ? "已撤销完成。" : "任务已标记完成。");
  }));
  byId("delete").addEventListener("click", () => {
    const task = tasks.find(t => t.id === activeId);
    setText("delete-title", "删除「" + task.title + "」？");
    setText("delete-description", "任务内容、子任务和备注会一起删除。" + (task.source_note ? "原随手记会保留。" : ""));
    deletion.showModal();
  });
  byId("cancel-delete").addEventListener("click", () => deletion.close());
  byId("confirm-delete").addEventListener("click", () => action(() => {
    deletion.close();
    if (screen === "someday-detail") {
      someday.remove();
      back();
      return;
    }
    if (screen === "project") {
      call("removeProject", activeProject.id);
      pendingFeedback = "项目已删除。";
      if (history.state?.from !== "#projects") {
        history.replaceState(null, "", "#projects");
        renderRoute();
        return;
      }
    } else {
      call("remove", activeId);
      calendarResults.delete(activeId);
      pendingFeedback = "任务已删除。";
    }
    back();
  }));
  function showDurationError(message = "", invalid = null) {
    durationError.textContent = message;
    durationError.hidden = !message;
    for (const input of durationInputs) {
      input.setAttribute("aria-invalid", String(Boolean(message) && (!invalid || invalid === input)));
    }
    return !message;
  }

  // Dates selected directly stay fixed until the user edits a duration field.
  function displayDuration() {
    showDurationError();
    const start = Date.parse(form.elements.start_time.value);
    const end = Date.parse(form.elements.deadline.value);
    const total = (end - start) / 60_000;
    const parts = [Math.floor(total / 1440), Math.floor(total / 60) % 24, total % 60];
    durationInputs.forEach((input, index) => {
      input.value = Number.isInteger(total) && total >= 0 ? String(parts[index]) : "";
    });
  }

  function setCalculatedDeadline(due) {
    updatingDeadline = true;
    try {
      datePicker.set("deadline", due);
    } finally {
      updatingDeadline = false;
    }
  }

  function updateDuration() {
    if (!durationEdited) return true;
    const parts = durationInputs.map(input => input.value.normalize("NFKC").trim());
    if (parts.every(value => !value)) {
      durationEdited = false;
      setCalculatedDeadline(null);
      return showDurationError();
    }
    const invalid = parts.findIndex(value => !/^\d*$/.test(value));
    if (invalid >= 0) return showDurationError("请填写非负整数。", durationInputs[invalid]);
    const [days, hours, minutes] = parts.map(Number);
    const start = Date.parse(form.elements.start_time.value);
    if (!Number.isFinite(start)) {
      setCalculatedDeadline(null);
      return showDurationError("请先添加开始时间。");
    }
    const due = start + ((days * 24 + hours) * 60 + minutes) * 60_000;
    if (!Number.isSafeInteger(due) || due > 253_402_300_799_000 || new Date(due).getFullYear() > 9999) {
      return showDurationError("计算出的截止时间超出可选范围。");
    }
    if (due !== Date.parse(form.elements.deadline.value)) setCalculatedDeadline(due);
    return showDurationError();
  }

  for (const input of durationInputs) {
    input.addEventListener("focus", () => input.select());
    input.addEventListener("input", () => {
      durationEdited = true;
      updateDuration();
    });
  }
  form.elements.start_time.addEventListener("change", () => {
    if (durationEdited) updateDuration();
    else displayDuration();
  });
  form.elements.deadline.addEventListener("change", () => {
    if (!updatingDeadline) {
      durationEdited = false;
      displayDuration();
    }
    const available = Boolean(form.elements.deadline.value);
    byId("deadline-reminder-option").hidden = !available;
    if (!available) form.elements.remind_day_before.checked = false;
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!taskPhotos.ready()) return;
    if (!updateDuration()) {
      durationInputs.find(input => input.getAttribute("aria-invalid") === "true")?.focus();
      return;
    }
    action(() => {
      const input = Object.fromEntries(new FormData(form));
      const [start, due, plan, instant] = ["start_time", "deadline", "plan_time", "instant_time"]
        .map((name) => input[name] ? new Date(input[name]).getTime() : null);
      if ([start, due, plan, instant].some((time) => time != null && !Number.isFinite(time))) {
        throw new Error("请检查填入的时间。");
      }
      if (start != null && due != null && due < start) throw new Error("截止时间应在开始时间之后或与其相同。");
      const attempt = ++calendarAttempt;
      const id = call("save", JSON.stringify({ ...input, steps: planner.readSteps(), source_note: sourceNote?.id, id: activeId, start_time: start, deadline: due,
        plan_time: plan, instant_time: instant, project_id: projectChoice.value, remind_day_before: form.elements.remind_day_before.checked,
        difficulty: Number(input.difficulty), urgency: Number(input.urgency), repeat_schedule: repeat.read(), photos: taskPhotos.read() }), attempt);
      calendarResults.set(id, { attempt, status: "syncing" });
      if (editingTask) {
        refreshTasks();
        setTaskEditing(false);
        return;
      }
      if (history.state?.from === `#task/${id}`) history.back();
      else {
        history.replaceState(history.state, "", `#task/${id}`);
        renderRoute();
      }
    });
  });
  byId("calendar-permission").addEventListener("click", () => bridge.requestCalendar());
  byId("calendar-enable").addEventListener("click", () => action(() => {
    call("setCalendar", calendarChoice.value, true);
    renderCalendar();
    showFeedback("已开启日历提醒。");
  }));
  byId("calendar-now").addEventListener("click", () => {
    bridge.updateCalendar();
    showFeedback("正在更新系统日历。");
  });
  byId("calendar-disable").addEventListener("click", () => action(() => {
    call("setCalendar", calendarState.selected, false);
    renderCalendar();
    showFeedback("已关闭自动更新。系统日历中已有日程会保留。");
  }));
  let appearance;
  function refreshAppearance() {
    appearance = call("display");
    document.documentElement.classList.toggle("dark", appearance.dark);
    document.documentElement.classList.toggle("still", !appearance.motion);
    byId("motion").checked = appearance.motion;
    for (const button of byId("theme-options").children) {
      button.setAttribute("aria-pressed", String(button.dataset.mode === appearance.mode));
    }
  }
  window.refreshAppearance = () => action(refreshAppearance);
  byId("theme-options").onclick = event => action(() => {
    if (!event.target.dataset.mode) return;
    call("setDisplay", event.target.dataset.mode, appearance.motion);
    refreshAppearance();
  });
  byId("motion").onchange = event => action(() => {
    call("setDisplay", appearance.mode, event.target.checked);
    refreshAppearance();
  });
  byId("pin-today").onclick = () => bridge.pinWidget(false);
  byId("pin-due").onclick = () => bridge.pinWidget(true);

  function updateCoast() {
    const now = new Date();
    const hour = now.getHours();
    const key = window.kelianDatePicker.localDay(now);
    const coast = byId("coast");
    coast.dataset.time = hour < 5 || hour >= 23 ? "late" : hour < 8 ? "dawn" : hour < 17 ? "day"
      : hour < 19 ? "dusk" : "night";
    const tomorrow = new Date(now);
    tomorrow.setHours(24,0,0,0);
    const events = window.kelianAgenda.upcoming(tasks.filter(t => !t.completed), key, +tomorrow)[0][1];
    const pending = new Set(), finished = new Set();
    for (const task of tasks) {
      if (task.completed && task.finished_at && window.kelianDatePicker.localDay(new Date(task.finished_at)) === key)
        finished.add(task.id);
    }
    for (const e of events) {
      if (e.rule && window.kelianRepeat.isDone(e.task, e.rule, e.time)) finished.add(e.task.id);
      else pending.add(e.task.id);
    }
    for (const id of pending) finished.delete(id);
    const ratio = finished.size / Math.max(1, finished.size + pending.size);
    byId("voyage").style.transform = "translate(" + Math.round(-9 + 59*ratio) + "px," + Math.round(-5*ratio) + "px)";
  }
  window.refreshAppearance();
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && screen === "list") action(() => { refreshTasks(); renderList(); });
  });
  window.setInterval(() => { if (!document.hidden && screen === "list") updateCoast(); }, 60000);
  action(renderRoute);
  window.setInterval(() => {
    if (!document.hidden && (screen === "list" || screen === "detail" || screen === "project" || screen === "agenda")) {
      action(() => {
        if (!refreshTasks()) return;
        if (screen === "list") renderList();
        else if (screen === "project") renderProject(activeProject);
        else if (screen === "agenda") agenda.render(tasks);
        else {
          const task = tasks.find((entry) => entry.id === activeId);
          if (task) renderDetail(task);
        }
      });
    }
  }, 10_000);
})();
