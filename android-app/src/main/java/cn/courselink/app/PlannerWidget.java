package cn.courselink.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Bundle;
import android.widget.RemoteViews;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Locale;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public abstract class PlannerWidget extends AppWidgetProvider {
    public static final class Today extends PlannerWidget {}
    public static final class Due extends PlannerWidget {}
    private static final java.util.concurrent.ExecutorService WORK = Executors.newSingleThreadExecutor();
    private static final DateTimeFormatter CLOCK = DateTimeFormatter.ofPattern("HH:mm", Locale.CHINA);
    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("M/d HH:mm", Locale.CHINA);

    static boolean dark(Context context) {
        String mode = context.getSharedPreferences("display", 0).getString("mode","auto");
        return mode.equals("dark") || mode.equals("auto") &&
            (context.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    @Override public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (AppWidgetManager.ACTION_APPWIDGET_UPDATE.equals(action)
            || AppWidgetManager.ACTION_APPWIDGET_OPTIONS_CHANGED.equals(action)
            || Intent.ACTION_DATE_CHANGED.equals(action) || Intent.ACTION_TIMEZONE_CHANGED.equals(action)
            || Intent.ACTION_TIME_CHANGED.equals(action) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            var pending = goAsync();
            WORK.execute(() -> {
                try { update(context, this instanceof Due); }
                finally { pending.finish(); }
            });
        } else super.onReceive(context, intent);
    }

    static void refresh(Context context) {
        var app = context.getApplicationContext();
        WORK.execute(() -> {
            update(app, false);
            update(app, true);
        });
    }

    static ComponentName provider(Context context, boolean due) {
        return new ComponentName(context, due ? Due.class : Today.class);
    }

    private static void update(Context context, boolean due) {
        try {
            var manager = AppWidgetManager.getInstance(context);
            int[] ids = manager.getAppWidgetIds(provider(context, due));
            if (ids.length == 0) return;
            var tasks = TaskStore.open(context).tasks();
            for (int id : ids) {
                manager.updateAppWidget(id, build(context, due, manager.getAppWidgetOptions(id), tasks));
            }
        } catch (Exception error) {
            android.util.Log.w("NorthTock", "Widget refresh failed", error);
        }
    }

    private static PendingIntent link(Context context, String route) {
        var intent = new Intent(context, MainActivity.class).setAction("cn.courselink.app.WIDGET")
            .setData(Uri.parse("northtock://widget/" + route))
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static final class Entry {
        long id, time;
        String title, when;
        boolean urgent;
        Entry(JSONObject task, long time, String when, boolean urgent) throws JSONException {
            id = task.getLong("id");
            title = task.getString("title");
            this.time = time;
            this.when = when;
            this.urgent = urgent;
        }
    }

    private static Entry today(JSONObject task, ZoneId zone, LocalDate day) throws JSONException {
        Entry entry = null, start = null;
        String[] fields = {"deadline", "plan_time", "instant_time", "start_time"};
        String[] labels = {"截止", "待做", "定时", "开始"};
        for (int i=0; i<fields.length; i++) {
            if (task.isNull(fields[i])) continue;
            long time = task.getLong(fields[i]);
            var date = Instant.ofEpochMilli(time).atZone(zone);
            if (!day.equals(date.toLocalDate())) continue;
            String text = CLOCK.format(date) + " " + labels[i];
            if (i == 1) {
                switch(task.optString("plan_precision")) {
                    case "day": text = "今天待做"; break;
                    case "morning": text = "上午待做"; break;
                    case "afternoon": text = "下午待做"; break;
                    case "evening": text = "晚上待做"; break;
                }
            }
            if (i == 3) {
                start = new Entry(task, time, text, false);
                continue;
            }
            if (entry == null || time < entry.time) entry = new Entry(task, time, text, i == 0);
            if (i == 0) return entry;
        }
        var repeat = task.getJSONObject("repeat_schedule");
        if (repeat.optBoolean("enabled")) {
            var rules = repeat.getJSONArray("rules");
            var completed = task.getJSONArray("repeat_completed");
            for (int i=0; i<rules.length(); i++) {
                var rule = rules.getJSONObject(i);
                var date = day.atTime(rule.getInt("hour"), rule.getInt("minute")).atZone(zone);
                long time = date.toInstant().toEpochMilli();
                if (!RepeatSchedule.matchesOccurrence(rule, time, zone)) continue;
                boolean checked = false;
                for (int j=0; j<completed.length(); j++) {
                    var done = completed.getJSONObject(j);
                    if (done.getLong("time")==time && done.getLong("anchor")==rule.getLong("anchor")
                        && done.getInt("rule_id")==rule.getInt("id")) { checked = true; break; }
                }
                if (!checked && (entry == null || entry.time > time))
                    entry = new Entry(task, time, CLOCK.format(date)+" 循环", false);
            }
        }
        if (entry == null && start != null) return start;
        if (entry == null && task.getString("status").equals("IN_PROGRESS"))
            entry = new Entry(task, Long.MAX_VALUE, "进行中", false);
        return entry;
    }

    static RemoteViews build(Context context, boolean due, Bundle options, JSONArray tasks) throws JSONException {
        var zone = ZoneId.systemDefault();
        var day = LocalDate.now(zone);
        var list = new ArrayList<Entry>();
        long now = System.currentTimeMillis();
        for (int i=0; i<tasks.length(); i++) {
            var task = tasks.getJSONObject(i);
            if (task.getBoolean("completed")) continue;
            if (due) {
                if (task.isNull("deadline")) continue;
                long time = task.getLong("deadline");
                var date = Instant.ofEpochMilli(time).atZone(zone);
                boolean isToday = date.toLocalDate().equals(day);
                String when = isToday ? "今天 " + CLOCK.format(date) : DATE.format(date);
                list.add(new Entry(task, time, time < now ? "逾期 " + DATE.format(date) : when, time < now || isToday));
            } else {
                var item = today(task, zone, day);
                if (item != null) list.add(item);
            }
        }
        list.sort(Comparator.comparingLong(e -> e.time));
        boolean night = dark(context);
        int ink = night ? 0xffeaf2ff : 0xff192d49;
        int blue = night ? 0xff94bcff : 0xff2465d3;
        int muted = night ? 0xffb5c8e3 : 0xff526b8e;
        int red = night ? 0xffff998d : 0xffbe463b;
        var view = new RemoteViews(context.getPackageName(), R.layout.planner_widget);
        view.setInt(R.id.board, "setBackgroundResource", night ? R.drawable.widget_night : R.drawable.widget_day);
        view.setTextColor(R.id.heading, ink);
        view.setTextColor(R.id.add, blue);
        view.setTextViewText(R.id.heading, (due ? "近期截止" : "今日任务") + "  ·  " + list.size());
        view.setOnClickPendingIntent(R.id.board, link(context, "home"));
        view.setOnClickPendingIntent(R.id.add, link(context, "new"));
        view.removeAllViews(R.id.items);
        int height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 150);
        int capacity = Math.max(1, Math.min(7, (height - 48) / 32));
        for (int i=0; i<Math.max(1, Math.min(capacity, list.size())); i++) {
            var row = new RemoteViews(context.getPackageName(), R.layout.planner_row);
            Entry e = list.isEmpty() ? null : list.get(i);
            boolean urgent = e != null && e.urgent;
            row.setTextColor(R.id.dot, urgent ? red : blue);
            row.setTextColor(R.id.name, ink);
            row.setTextColor(R.id.when, urgent ? red : muted);
            row.setTextViewText(R.id.name, e == null ? (due ? "暂无待截止任务" : "今天没有待办") : e.title);
            row.setTextViewText(R.id.when, e == null ? "" : e.when);
            row.setOnClickPendingIntent(R.id.row, link(context, e == null ? "home" : "task/" + e.id));
            view.addView(R.id.items, row);
        }
        return view;
    }
}
