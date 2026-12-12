(() => {
  const el = id => document.getElementById(id);
  const { localDay, clock } = window.kelianDatePicker;
  const fmt = new Intl.DateTimeFormat("zh-CN", {year:"numeric", month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit", hourCycle:"h23"});
  const pad = n => String(n).padStart(2, "0");
  function node(tag, text, className) {
    const item = document.createElement(tag);
    item.textContent = text;
    if (className) item.className = className;
    return item;
  }
  function select(id, key, value) {
    for (const b of el(id).querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset[key] === String(value)));
  }

  function mount({ call, action, openTask, changeSteps, edit, postpone }) {
    const rows = el("step-inputs");
    let current, field, days, newTime;
    let period = "week", offset = 0, reviewTasks = [], delays = [];

    function appendStep(step = {}) {
      const row = node("div", "", "step-row");
      const done = document.createElement("input");
      done.type = "checkbox";
      done.checked = Boolean(step.done);
      done.setAttribute("aria-label","完成此步骤");
      const input = document.createElement("input");
      input.type = "text";
      input.placeholder = "子任务内容";
      input.maxLength = 160;
      input.value = step.title || "";
      input.autocomplete = "off";
      input.setAttribute("aria-label", "子任务内容");
      input.enterKeyHint = "next";
      input.addEventListener("keydown", e => {
        if (e.key === "Enter" && !e.isComposing) {
          e.preventDefault();
          if (input.value.trim()) (row.nextElementSibling?.querySelector('[type=text]') ?? appendStep()).focus();
        }
      });
      const remove = node("button", "×", "quiet");
      remove.type = "button";
      remove.setAttribute("aria-label", "移除子任务");
      remove.addEventListener("click", () => row.remove());
      row.append(done, input, remove);
      rows.append(row);
      return input;
    }
    el("step-add").onclick = () => appendStep().focus();
    el("edit-steps").onclick = () => {
      edit();
      const input = rows.children.length ? rows.querySelector('[type=text]') : appendStep();
      input.focus();
      input.scrollIntoView({ block:"center" });
    };
    function initSteps(task) {
      rows.replaceChildren();
      for (const step of task?.steps ?? []) appendStep(step);
    }
    function readSteps() {
      return [...rows.children].map(row => ({
        title: row.querySelector('[type=text]').value.trim(),
        done: row.querySelector('[type=checkbox]').checked
      })).filter(step => step.title);
    }
    function detail(task) {
      current = task;
      const steps = task.steps || [];
      const count = steps.filter(s => s.done).length;
      el("steps-count").textContent = steps.length ? count + " / " + steps.length : "";
      el("edit-steps").textContent = steps.length ? "编辑" : "＋ 添加";
      const bar = el("steps-progress");
      bar.hidden = !steps.length;
      bar.max = steps.length || 1;
      bar.value = count;
      el("steps-list").replaceChildren(...steps.map((s,i) => {
        const row = node("label","","step-row");
        const input = document.createElement("input");
        input.type = "checkbox";
        input.checked = s.done;
        input.onchange = () => action(() => {
          const done = input.checked;
          input.checked = s.done;
          changeSteps(task.id, steps.map((v,j) => j === i ? {...v, done} : v));
        });
        row.append(input,node("span",s.title));
        return row;
      }));
      el("show-note").hidden = !task.source_note;
      el("defer-task").hidden = task.completed || !fields.some(([name]) => task[name] != null);
    }

    const fields = [["deadline","截止时间"], ["plan_time","预计去做"], ["instant_time","定时提醒"]];
    const sheet = el("defer-sheet");
    function chooseField(name) {
      field = name;
      select("defer-fields","field",field);
      el("defer-before").textContent = "原时间  " + delayLabel(current[field], false);
      setDays(1);
    }
    function setDays(value) {
      days = value;
      select("defer-days","days",days);
      el("defer-custom").hidden = days !== 0;
      if (days) {
        const date = new Date(current[field]);
        const base = new Date(Math.max(Date.now(), current[field]));
        base.setDate(base.getDate()+days);
        base.setHours(date.getHours(), date.getMinutes(), 0, 0);
        el("defer-input").value = localDay(base) + "T" + clock(base);
      }
      previewDelay();
    }
    function delayLabel(value, exact) {
      return field === "plan_time" && !exact && current.plan_precision !== "time"
        ? window.kelianDatePicker.formatPlan(value, current.plan_precision) : fmt.format(value);
    }
    function previewDelay() {
      newTime = Date.parse(el("defer-input").value);
      const valid = newTime > Math.max(Date.now(),current[field]) && newTime <= 253402300799000;
      el("defer-save").disabled = !valid;
      el("defer-result").textContent = valid ? "延至  " + delayLabel(newTime, days === 0) : "请选择晚于原时间的未来时间";
    }
    el("defer-task").onclick = () => {
      const available = fields.filter(([name]) => current[name] != null);
      el("defer-fields").replaceChildren(...available.map(([key,label]) => {
        const button = node("button",label);
        button.type = "button";
        button.dataset.field = key;
        button.onclick = () => chooseField(key);
        return button;
      }));
      chooseField(available[0][0]);
      sheet.showModal();
    };
    el("defer-days").onclick = e => {
      if (e.target.dataset.days != null) setDays(Number(e.target.dataset.days));
    };
    el("defer-input").oninput = previewDelay;
    el("defer-cancel").onclick = () => sheet.close();
    el("defer-save").onclick = () => {
      previewDelay();
      if (el("defer-save").disabled) return;
      const previous = current[field];
      sheet.close();
      action(() => postpone(current.id, field, previous, newTime, days === 0));
    };

    function review(tasks) {
      reviewTasks = tasks;
      delays = call("delays");
      draw();
    }
    function draw() {
      const week = period === "week";
      const start = new Date();
      start.setHours(0,0,0,0);
      if (week) start.setDate(start.getDate() - (start.getDay()+6)%7 + offset*7);
      else start.setMonth(start.getMonth()+offset,1);
      const end = new Date(start);
      if (week) end.setDate(end.getDate()+7);
      else end.setMonth(end.getMonth()+1);
      const last = new Date(+end-1);
      const asDay = d => (d.getMonth()+1) + "月" + d.getDate() + "日";
      select("review-period","period",period);
      el("review-label").textContent = week ? asDay(start)+" – "+asDay(last) : start.getFullYear()+"年"+(start.getMonth()+1)+"月";
      el("review-current").textContent = week ? "回到本周" : "回到本月";
      el("review-current").hidden = !offset;
      el("review-next").disabled = !offset;
      const inside = t => t != null && t >= start && t < end;
      const done = reviewTasks.filter(t => t.completed && inside(t.finished_at)).sort((a,b) => b.finished_at-a.finished_at);
      const timed = done.filter(t => t.finished_due != null);
      const onTime = timed.filter(t => t.finished_at <= t.finished_due).length;
      el("review-total").textContent = done.length;
      el("review-delays").textContent = delays.filter(inside).length;
      el("review-rate").textContent = timed.length ? Math.round(onTime*100/timed.length)+"%" : "—";
      el("review-note").textContent = (timed.length ? timed.length+" 项有截止时间，按时完成 "+onTime+" 项。" : "本期没有可计算按时率的任务。")
        + "仅统计升级后有记录且未删除的任务，撤销完成会移除完成记录。";
      const counts = Array(week ? 7 : last.getDate()).fill(0);
      for (const t of done) {
        const d = new Date(t.finished_at);
        counts[week ? (d.getDay()+6)%7 : d.getDate()-1]++;
      }
      const peak = Math.max(...counts,1);
      const chart = el("review-chart");
      chart.replaceChildren(...counts.map((count,i) => {
        const col = node("div","");
        const title = week ? "一二三四五六日"[i] : i+1;
        const date = new Date(start);
        date.setDate(start.getDate()+i);
        col.setAttribute("aria-label", asDay(date)+"完成"+count+"项");
        if (localDay(date) === localDay(new Date())) col.className = "today";
        const bar = node("i","");
        bar.style.height = (count/peak*76+3)+"px";
        col.append(node("small",count || ""), bar, node("small", week || i%5===0 ? title : ""));
        return col;
      }));
      el("review-empty").hidden = !!done.length;
      el("review-list").replaceChildren(...done.map(task => {
        const item = node("li","");
        const button = node("button","","task-row");
        const date = new Date(task.finished_at);
        const label = task.finished_due == null ? "已完成" : task.finished_at <= task.finished_due ? "按时" : "超时";
        const text = node("span","","row-text");
        text.append(node("span",task.title,"row-title"),node("span",asDay(date)+" "+clock(date),"row-deadline"));
        button.append(text,node("span",label,"pill "+(label === "超时" ? "overdue" : "completed")));
        button.onclick = () => openTask(task.id);
        item.append(button);
        return item;
      }));
    }
    el("review-period").onclick = e => {
      if (!e.target.dataset.period) return;
      period = e.target.dataset.period;
      offset = 0;
      draw();
    };
    el("review-prev").onclick = () => { --offset; draw(); };
    el("review-next").onclick = () => { if (offset < 0) ++offset; draw(); };
    el("review-current").onclick = () => { offset = 0; draw(); };
    return {initSteps, readSteps, detail, review, close() {
      if (!sheet.open) return false;
      sheet.close();
      return true;
    }};
  }
  window.northPlanner = { mount };
})();
