package cn.courselink.android;

import android.Manifest;
import android.content.ContentProviderOperation;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.pm.PackageManager;
import android.provider.CalendarContract;
import android.provider.CalendarContract.Calendars;
import android.provider.CalendarContract.Events;
import android.provider.CalendarContract.Reminders;
import org.json.JSONObject;

import java.io.IOException;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;

public final class SystemCalendar {
    private static final int REMINDER_MINUTES = 30;
    private static final int DAY_REMINDER_MINUTES = 24 * 60;
    private static final long EVENT_LENGTH = 15 * 60_000L;
    private static final String REPEAT_DURATION = "PT15M";

    public static final class Choice {
        public final long id;
        public final String label;

        Choice(long id, String label) {
            this.id = id;
            this.label = label;
        }

        @Override public String toString() {
            return label;
        }
    }

    private static final class Existing {
        final long id;
        final String key;
        final String title;
        final String description;
        final String zone;
        final long starts;
        final long ends;
        final String recurrence;
        final String duration;
        final String exdate;

        Existing(long id, String key, String title, String description, String zone, long starts, long ends,
                 String recurrence, String duration, String exdate) {
            this.id = id;
            this.key = key;
            this.title = title;
            this.description = description;
            this.zone = zone;
            this.starts = starts;
            this.ends = ends;
            this.recurrence = recurrence;
            this.duration = duration;
            this.exdate = exdate;
        }
    }

    private static final class ScheduledEvent {
        final String title;
        final String description;
        final long starts;
        final boolean completed;
        final boolean remindDayBefore;
        final boolean remindAtStart;
        final String recurrence;
        final String exdate;

        ScheduledEvent(String title, String description, long starts, boolean completed, boolean remindDayBefore) {
            this(title, description, starts, completed, remindDayBefore, false, null, null);
        }

        ScheduledEvent(String title, String description, long starts, boolean completed, boolean remindDayBefore,
                       boolean remindAtStart, String recurrence, String exdate) {
            this.title = title;
            this.description = description;
            this.starts = starts;
            this.completed = completed;
            this.remindDayBefore = remindDayBefore;
            this.remindAtStart = remindAtStart;
            this.recurrence = recurrence;
            this.exdate = exdate;
        }

        List<Integer> remindersAt(long now) {
            if (completed) return Collections.emptyList();
            if (recurrence != null) return Collections.singletonList(0);
            if (starts <= now) return Collections.emptyList();
            if (remindAtStart) return Collections.singletonList(0);
            return remindDayBefore ? Arrays.asList(REMINDER_MINUTES, DAY_REMINDER_MINUTES)
                : Collections.singletonList(REMINDER_MINUTES);
        }
    }

    public static boolean hasPermission(Context context) {
        return context.checkSelfPermission(Manifest.permission.READ_CALENDAR) == PackageManager.PERMISSION_GRANTED
            && context.checkSelfPermission(Manifest.permission.WRITE_CALENDAR) == PackageManager.PERMISSION_GRANTED;
    }

    public static List<Choice> choices(Context context) {
        var result = new ArrayList<Choice>();
        try (var cursor = context.getContentResolver().query(Calendars.CONTENT_URI,
            new String[]{Calendars._ID, Calendars.CALENDAR_DISPLAY_NAME, Calendars.ACCOUNT_NAME},
            Calendars.CALENDAR_ACCESS_LEVEL + ">=? AND " + Calendars.VISIBLE + "=1",
            new String[]{Integer.toString(Calendars.CAL_ACCESS_CONTRIBUTOR)}, Calendars.CALENDAR_DISPLAY_NAME)) {
            if (cursor == null) return result;
            while (cursor.moveToNext()) {
                String title = cursor.getString(1);
                String account = cursor.getString(2);
                String label = account == null || account.isEmpty() || account.equals(title) ? title : title + " · " + account;
                result.add(new Choice(cursor.getLong(0), label));
            }
        }
        return result;
    }

    public static int apply(Context context, long calendarId, String prefix, JSONObject snapshot) throws Exception {
        return apply(context, calendarId, prefix, snapshot, "课链");
    }

    public static int apply(Context context, long calendarId, String prefix, JSONObject snapshot, String eventPrefix) throws Exception {
        if (!hasPermission(context)) throw new IOException("请先授予系统日历权限。");
        if (choices(context).stream().noneMatch(calendar -> calendar.id == calendarId)) {
            throw new IOException("所选日历已不可写，请重新选择日历。");
        }
        String zone = ZoneId.of(snapshot.getString("zone")).getId();
        var source = snapshot.getJSONArray("tasks");
        Map<String, ScheduledEvent> desired = new LinkedHashMap<>();
        var taskIds = new HashSet<Long>();
        for (int i = 0; i < source.length(); i++) {
            JSONObject task = source.getJSONObject(i);
            long taskId = task.getLong("id");
            String key = prefix + taskId;
            if (taskId < 1 || !taskIds.add(taskId)) throw new IOException("同步的任务数据无效。");
            String title = task.getString("title");
            String course = task.isNull("course_name") ? "" : task.optString("course_name");
            String contextLabel = course.isEmpty() ? "" : " · " + course;
            boolean completed = task.getBoolean("completed");
            if (!task.isNull("deadline_millis")) {
                desired.put(key, new ScheduledEvent(title, eventPrefix + "任务截止" + contextLabel,
                    task.getLong("deadline_millis"), completed, task.optBoolean("remind_day_before")));
            }
            if (!task.isNull("plan_millis")) {
                desired.put(key + "-plan", new ScheduledEvent("待做 · " + title, eventPrefix + "预计去做" + contextLabel,
                    task.getLong("plan_millis"), completed, false));
            }
            if (!task.isNull("instant_millis")) {
                desired.put(key + "-instant", new ScheduledEvent("定时 · " + title, eventPrefix + "定时提醒" + contextLabel,
                    task.getLong("instant_millis"), completed, false, true, null, null));
            }
            var repeatEvents = task.optJSONArray("repeat_events");
            if (!completed && repeatEvents != null) {
                for (int j = 0; j < repeatEvents.length(); j++) {
                    var repeat = repeatEvents.getJSONObject(j);
                    int ruleId = repeat.getInt("id");
                    String repeatKey = key + "-repeat-" + ruleId;
                    if (ruleId < 1 || desired.containsKey(repeatKey)) throw new IOException("循环提醒数据无效。");
                    desired.put(repeatKey, new ScheduledEvent("循环 · " + title, eventPrefix + "循环提醒" + contextLabel,
                        repeat.getLong("start_millis"), false, false, false, repeat.getString("rrule"),
                        repeat.optString("exdate", null)));
                }
            }
        }

        var resolver = context.getContentResolver();
        String owner = context.getPackageName();
        Map<String, List<Existing>> current = findEvents(resolver, calendarId, prefix, owner);
        long now = System.currentTimeMillis();
        for (var entry : desired.entrySet()) {
            if (Thread.currentThread().isInterrupted()) throw new InterruptedException();
            var matching = current.remove(entry.getKey());
            var previous = matching == null ? null : matching.get(0);
            var event = entry.getValue();
            syncEvent(resolver, calendarId, owner, entry.getKey(), previous, event, zone, now);
            if (matching != null) {
                for (int i = 1; i < matching.size(); i++) deleteEvent(resolver, matching.get(i), owner);
            }
        }
        for (var events : current.values()) {
            if (Thread.currentThread().isInterrupted()) throw new InterruptedException();
            for (Existing event : events) deleteEvent(resolver, event, owner);
        }
        return desired.size();
    }

    private static Map<String, List<Existing>> findEvents(ContentResolver resolver, long calendarId, String prefix, String owner)
        throws IOException {
        var result = new HashMap<String, List<Existing>>();
        var projection = new String[]{Events._ID, Events.CUSTOM_APP_URI, Events.TITLE, Events.DESCRIPTION,
            Events.EVENT_TIMEZONE, Events.DTSTART, Events.DTEND, Events.RRULE, Events.DURATION, Events.EXDATE};
        try (var cursor = resolver.query(Events.CONTENT_URI, projection,
            Events.CALENDAR_ID + "=? AND " + Events.CUSTOM_APP_PACKAGE + "=? AND " + Events.CUSTOM_APP_URI
                + " LIKE ? AND " + Events.DELETED + "=0",
            new String[]{Long.toString(calendarId), owner, prefix + "%"}, Events._ID + " ASC")) {
            if (cursor == null) throw new IOException("无法读取系统日历。");
            while (cursor.moveToNext()) {
                String key = cursor.getString(1);
                if (key == null || !key.startsWith(prefix)
                    || !key.substring(prefix.length()).matches("[0-9]+(-plan|-instant|-repeat-[0-9]+)?")) continue;
                var event = new Existing(cursor.getLong(0), key, cursor.getString(2), cursor.getString(3),
                    cursor.getString(4), cursor.getLong(5), cursor.getLong(6), cursor.getString(7), cursor.getString(8),
                    cursor.getString(9));
                result.computeIfAbsent(key, unused -> new ArrayList<>()).add(event);
            }
        }
        return result;
    }

    private static void syncEvent(ContentResolver resolver, long calendar, String owner, String key, Existing old,
                                  ScheduledEvent event, String zone, long now) throws Exception {
        long end = event.starts + (event.remindAtStart ? 0 : EVENT_LENGTH);
        boolean recurring = event.recurrence != null;
        var reminderMinutes = event.remindersAt(now);
        var values = new ContentValues();
        values.put(Events.TITLE, event.title);
        values.put(Events.DESCRIPTION, event.description);
        values.put(Events.DTSTART, event.starts);
        if (recurring) {
            values.put(Events.RRULE, event.recurrence);
            values.put(Events.DURATION, REPEAT_DURATION);
            values.put(Events.EXDATE, event.exdate);
        } else {
            values.put(Events.DTEND, end);
        }
        values.put(Events.EVENT_TIMEZONE, zone);
        var operations = new ArrayList<ContentProviderOperation>();
        if (old == null) {
            values.put(Events.CALENDAR_ID, calendar);
            values.put(Events.CUSTOM_APP_PACKAGE, owner);
            values.put(Events.CUSTOM_APP_URI, key);
            values.put(Events.AVAILABILITY, Events.AVAILABILITY_FREE);
            operations.add(ContentProviderOperation.newInsert(Events.CONTENT_URI).withValues(values).build());
            for (int minutes : reminderMinutes) {
                operations.add(reminder(minutes).withValueBackReference(Reminders.EVENT_ID, 0).build());
            }
        } else {
            boolean scheduleChanged = recurring ? !Objects.equals(old.recurrence, event.recurrence)
                || !Objects.equals(old.duration, REPEAT_DURATION) || !Objects.equals(old.exdate, event.exdate) : old.ends != end;
            if (!Objects.equals(old.title, event.title) || !Objects.equals(old.description, event.description)
                || !Objects.equals(old.zone, zone) || old.starts != event.starts || scheduleChanged) {
                operations.add(ContentProviderOperation.newUpdate(ContentUris.withAppendedId(Events.CONTENT_URI, old.id))
                    .withValues(values).withExpectedCount(1).build());
            }
            var missing = new LinkedHashSet<>(reminderMinutes);
            try (var cursor = resolver.query(Reminders.CONTENT_URI, new String[]{Reminders._ID, Reminders.MINUTES, Reminders.METHOD},
                Reminders.EVENT_ID + "=?", new String[]{Long.toString(old.id)}, null)) {
                if (cursor == null) throw new IOException("无法读取日程提醒。");
                while (cursor.moveToNext()) {
                    if (cursor.getInt(2) == Reminders.METHOD_ALERT && missing.remove(cursor.getInt(1))) continue;
                    operations.add(ContentProviderOperation.newDelete(
                        ContentUris.withAppendedId(Reminders.CONTENT_URI, cursor.getLong(0))).build());
                }
            }
            for (int minutes : missing) operations.add(reminder(minutes).withValue(Reminders.EVENT_ID, old.id).build());
        }
        if (!operations.isEmpty()) resolver.applyBatch(CalendarContract.AUTHORITY, operations);
    }

    private static ContentProviderOperation.Builder reminder(int minutes) {
        return ContentProviderOperation.newInsert(Reminders.CONTENT_URI)
            .withValue(Reminders.MINUTES, minutes).withValue(Reminders.METHOD, Reminders.METHOD_ALERT);
    }

    private static void deleteEvent(ContentResolver resolver, Existing event, String owner) {
        resolver.delete(Events.CONTENT_URI,
            Events._ID + "=? AND " + Events.CUSTOM_APP_URI + "=? AND " + Events.CUSTOM_APP_PACKAGE + "=?",
            new String[]{Long.toString(event.id), event.key, owner});
    }
}
