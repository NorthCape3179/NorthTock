package cn.courselink.app;

import android.content.Context;
import android.content.SharedPreferences;
import cn.courselink.android.SystemCalendar;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.ZoneId;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;

final class LocalCalendar {
    private static final ExecutorService WRITER = Executors.newSingleThreadExecutor();
    private final Context context;
    private final TaskStore tasks;
    private final SharedPreferences settings;

    static final class Update {
        final String status;
        final String message;

        Update(String status, String message) {
            this.status = status;
            this.message = message;
        }
    }

    LocalCalendar(Context context, TaskStore tasks) {
        this.context = context.getApplicationContext();
        this.tasks = tasks;
        settings = this.context.getSharedPreferences("local-calendar", Context.MODE_PRIVATE);
    }

    JSONObject state() throws JSONException {
        boolean allowed = SystemCalendar.hasPermission(context);
        var options = new JSONArray();
        if (allowed) {
            for (var calendar : SystemCalendar.choices(context)) {
                options.put(new JSONObject().put("id", calendar.id).put("name", calendar.label));
            }
        }
        return new JSONObject().put("permission", allowed).put("calendars", options)
            .put("selected", settings.getLong("calendar", -1)).put("enabled", settings.getBoolean("enabled", false))
            .put("message", settings.getString("message", "")).put("last_sync", settings.getLong("last_sync", 0));
    }

    void set(long id, boolean enabled, Runnable changed) {
        long previous = settings.getLong("calendar", -1);
        if (enabled) {
            if (!SystemCalendar.hasPermission(context)) throw new IllegalArgumentException("请先授权系统日历。");
            var available = SystemCalendar.choices(context);
            if (available.stream().noneMatch(entry -> entry.id == id)) throw new IllegalArgumentException("请选择一个可写日历。");
            if (previous != -1 && previous != id && available.stream().anyMatch(entry -> entry.id == previous)) {
                throw new IllegalArgumentException("请继续使用原来的日历，以便更新已建立的日程。");
            }
        }
        var edit = settings.edit().putBoolean("enabled", enabled).remove("message");
        if (enabled) {
            edit.putLong("calendar", id);
            if (!settings.contains("source")) edit.putString("source", UUID.randomUUID().toString());
        }
        edit.apply();
        update(changed);
    }

    void update(Runnable changed) {
        if (!settings.getBoolean("enabled", false)) return;
        updateWithResult(result -> changed.run());
    }

    void updateWithResult(Consumer<Update> changed) {
        WRITER.execute(() -> changed.accept(writeCalendar()));
    }

    private Update writeCalendar() {
        if (!SystemCalendar.hasPermission(context)) {
            return new Update("setup", "请授权 NorthTock 访问系统日历。");
        }
        if (!settings.getBoolean("enabled", false)) {
            return new Update("setup", "请在提醒设置中开启日历提醒。");
        }
        long id = settings.getLong("calendar", -1);
        if (id < 0) return new Update("setup", "请选择接收提醒的日历。");
        try {
            var zone = ZoneId.systemDefault();
            var snapshot = new JSONObject().put("zone", zone.getId()).put("tasks", tasks.calendarTasks(zone));
            String prefix = "kelian-calendar://local/" + settings.getString("source", "") + "/";
            int count = SystemCalendar.apply(context, id, prefix, snapshot, "NorthTock · ");
            settings.edit().putLong("last_sync", System.currentTimeMillis())
                .putString("message", "已更新系统日历，共 " + count + " 条日程。").apply();
            return new Update("synced", "已更新系统日历。");
        } catch (Exception error) {
            String message = error.getMessage();
            boolean readable = message != null && !message.isEmpty() && Character.UnicodeScript.of(message.codePointAt(0))
                == Character.UnicodeScript.HAN;
            String reason = readable ? message : "系统日历暂未更新，请确认日历及权限后重试。";
            settings.edit().putString("message", reason).apply();
            return new Update("failed", reason);
        }
    }
}
