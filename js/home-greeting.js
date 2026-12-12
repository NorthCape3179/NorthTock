(() => {
  const timeZone = "Asia/Shanghai";
  const localDate = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23"
  });
  const lunarDate = new Intl.DateTimeFormat("zh-CN-u-ca-chinese-nu-latn", {
    timeZone, month: "numeric", day: "numeric"
  });

  const solarHolidays = {
    "01-01": ["新年好！新一年的第一天，慢慢开始也很好。", "元旦快乐！愿今年多一些值得记住的小事。"],
    "05-01": ["五一快乐！忙了这么久，今天也给自己留点空闲。", "劳动节快乐。今天适合把步子放慢一点。"],
    "10-01": ["国庆快乐！出门看看，也可以在家过个轻松的白天。", "国庆快乐。天气好的话，就出去走一小段路。"],
    "12-24": ["平安夜快乐。今晚记得做一件让自己开心的小事。", "平安夜快乐！愿今晚有好吃的，也有好睡眠。"],
    "12-25": ["圣诞节快乐！愿你今天碰到一点小惊喜。", "圣诞快乐。给自己留一杯热饮的时间吧。"],
    "12-31": ["今年最后一天啦。辛苦了，明年见。", "跨年快乐。有些事留到下一年，也没关系。"]
  };

  const lunarHolidays = {
    eve: ["除夕快乐！今晚就好好吃顿饭，明天是新的一年。", "除夕快乐。给过去这一年，好好道个别。"],
    "1-1": ["春节快乐！愿新的一年平安，也多点好玩的事。", "新春快乐。今天记得给家人说一声新年好。"],
    "1-15": ["元宵节快乐！要不要吃碗热腾腾的汤圆？", "元宵快乐。今晚有空的话，记得抬头看看月亮。"],
    "5-5": ["端午安康。今天的粽子，你喜欢甜的还是咸的？", "端午安康。愿你今天有粽子，也有空闲。"],
    "8-15": ["中秋快乐。记得给想念的人发条消息，顺便看看月亮。", "中秋快乐！愿你今晚有月亮看，也有喜欢的月饼。"]
  };

  // Hong Kong Observatory conversion tables take precedence over differences between browser calendars.
  // https://www.hko.gov.hk/en/gts/time/calendar/text/files/T2027e.txt
  const verifiedLunarDates = {
    2026: { "02-16": "eve", "02-17": "1-1", "03-03": "1-15", "06-19": "5-5", "09-25": "8-15" },
    2027: { "02-05": "eve", "02-06": "1-1", "02-20": "1-15", "06-09": "5-5", "09-15": "8-15" },
    2028: { "01-25": "eve", "01-26": "1-1", "02-09": "1-15", "06-27": "5-5", "10-03": "8-15" },
    2029: { "02-12": "eve", "02-13": "1-1", "02-27": "1-15", "06-16": "5-5", "09-22": "8-15" },
    2030: { "02-02": "eve", "02-03": "1-1", "02-17": "1-15", "06-05": "5-5", "09-12": "8-15" }
  };

  const verses = [
    "行到水穷处，坐看云起时。",
    "明月松间照，清泉石上流。",
    "人闲桂花落，夜静春山空。",
    "采菊东篱下，悠然见南山。"
  ];

  const everyday = [
    "刚好路过的话，停一会儿也行。",
    "今天也给自己留一点发呆的时间。",
    "有些事，散个步回来就有头绪了。",
    "窗外天气怎么样？有空抬头看看。"
  ];

  function parts(formatter, now) {
    return Object.fromEntries(formatter.formatToParts(now).map(({ type, value }) => [type, value]));
  }

  function season(now, year, month, day) {
    const monthDay = `${month}-${day}`;
    const fixed = solarHolidays[monthDay];
    if (fixed) return fixed;
    const verified = verifiedLunarDates[year];
    if (verified) return lunarHolidays[verified[monthDay]] ?? null;
    if (lunarDate.resolvedOptions().calendar !== "chinese") return null;
    const lunar = parts(lunarDate, now);
    const holiday = lunarHolidays[`${lunar.month}-${lunar.day}`];
    if (holiday) return holiday;
    if (lunar.month === "12") {
      const tomorrow = parts(lunarDate, new Date(now.getTime() + 86_400_000));
      if (tomorrow.month === "1" && tomorrow.day === "1") return lunarHolidays.eve;
    }
    return null;
  }

  function partOfDay(hour) {
    if (hour < 5 || hour >= 22) return "night";
    if (hour < 11) return "morning";
    if (hour < 14) return "noon";
    if (hour < 18) return "afternoon";
    return "evening";
  }

  function timeMessages(name) {
    const address = name ? `，${name}` : "";
    return {
      morning: [`早上好${address}。今天慢慢来，先喝口水。`, "早安。想做的事很多，也可以从很小的一件开始。", "新的一天。早餐吃了没？"],
      noon: [`中午好${address}。忙归忙，午饭还是要吃。`, "都到午饭点了，先把自己喂饱吧。", "午安。可以什么都不想，歇一小会儿。"],
      afternoon: [`下午好${address}。坐久了的话，起来伸个懒腰吧。`, "午后适合翻几页书，也适合发一会儿呆。", "下午还有一段时间，想先做点什么？"],
      evening: [`晚上好${address}。今天过得怎么样？`, "天已经黑了，留一点时间做喜欢的事吧。", "忙完的话，去看看今晚的天。"],
      night: ["太晚啦，能留到明天的，就明天再做。晚安。", `夜深了${address}。今天就到这里吧。`, `晚安${address}。明早再来，也来得及。`]
    };
  }

  const pick = (messages) => messages[Math.floor(Math.random() * messages.length)];

  function mount(target, name, todos) {
    const byTime = timeMessages(name);
    let lastContext;
    function update() {
      const now = new Date();
      const { year, month, day, hour } = parts(localDate, now);
      const today = `${year}-${month}-${day}`;
      const period = partOfDay(Number(hour));
      const due = todos.filter((task) => task.status !== "COMPLETED" && task.deadline.slice(0, 10) === today).length;
      const context = `${today}/${period}/${due}`;
      if (context === lastContext) return;
      lastContext = context;

      const holiday = season(now, year, month, day);
      const choice = Math.random();
      const dueMessages = [
        `今天有 ${due} 件事到期。慢慢来，一件一件做。`,
        `今天的日历上有 ${due} 件事到期，忙完记得歇一歇。`,
        `今天有 ${due} 件事截止，先挑一件顺手的开始吧。`
      ];
      let pool = byTime[period];
      if (holiday) pool = holiday;
      else if (due && period !== "night" && choice < .19) pool = dueMessages;
      else if (choice >= .86) pool = verses;
      else if (choice >= .72 && period !== "night") pool = everyday;
      target.textContent = pick(pool);
    }

    update();
    window.setInterval(update, 60_000);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) update();
    });
    return update;
  }

  window.courseLinkGreeting = { mount };
})();
